const { query, transaction } = require('./db');
const { AppError, asyncHandler, required } = require('./http');
const { requireMinRole, audit } = require('./middleware');
const { verifyPassword, hashPassword, passwordProblem } = require('./security');
const { validInstitutionalEmail } = require('./auth-service');
const config = require('./config');

async function verifyActorPassword(user, password) {
  const result = await query('SELECT password_hash FROM usuarios WHERE id = $1', [user.id]);
  if (typeof password !== 'string' || !await verifyPassword(password, result.rows[0].password_hash)) {
    throw new AppError(400, 'La contraseña del administrador no es correcta');
  }
}

/** Cuenta administradores ACTIVOS (cuenta verificada) distintos de `excludeId`. */
async function otherActiveAdmins(client, excludeId) {
  const result = await client.query(
    `SELECT COUNT(*) AS total FROM correos_autorizados ca JOIN usuarios u ON u.email = ca.email
     WHERE ca.activo AND ca.rol = 'ADMINISTRADOR' AND ca.id <> $1
       AND u.estado = 'ACTIVA' AND u.verificado_en IS NOT NULL AND u.eliminado_en IS NULL`,
    [excludeId]
  );
  return Number(result.rows[0].total);
}

function router(app) {
  // El administrador crea la cuenta completa: queda activa al instante.
  app.post('/api/admin/cuentas', requireMinRole('ADMINISTRADOR'), asyncHandler(async (req, res) => {
    const email = required(req.body?.email, 'Correo', 254).toLowerCase();
    const nombres = required(req.body?.nombres, 'Nombres', 80);
    const apellidos = required(req.body?.apellidos, 'Apellidos', 80);
    const role = 'DOCENTE'; // por aquí solo se crean profesores; los estudiantes se registran en el juego
    if (!validInstitutionalEmail(email, config.domain)) throw new AppError(400, 'Correo institucional no válido');
    const problem = passwordProblem(req.body?.clave, true);
    if (problem) throw new AppError(400, problem);
    const hash = await hashPassword(req.body.clave);
    await transaction(async client => {
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended('mathquest:allowlist', 0))");
      const allowed = await client.query('SELECT rol FROM correos_autorizados WHERE email = $1 AND activo', [email]);
      if (allowed.rows[0] && allowed.rows[0].rol !== role) {
        throw new AppError(409, `Ese correo ya está autorizado como ${allowed.rows[0].rol}. Elige ese rol.`);
      }
      const user = await client.query(
        `INSERT INTO usuarios (email, nombres, apellidos, password_hash, estado, verificado_en)
         VALUES ($1, $2, $3, $4, 'ACTIVA', NOW()) ON CONFLICT (email) DO NOTHING RETURNING id`,
        [email, nombres, apellidos, hash]
      );
      if (!user.rows[0]) throw new AppError(409, '⚠️ Ya existe una cuenta con ese correo');
      await client.query(
        `INSERT INTO correos_autorizados (email, rol, activo, creado_por) VALUES ($1, $2, TRUE, $3)
         ON CONFLICT (email) DO UPDATE SET rol = $2, activo = TRUE, actualizado_en = NOW()`,
        [email, role, req.user.id]
      );
      await audit(client, req.user.id, 'CREAR_CUENTA', 'usuario', user.rows[0].id, { email, rol: role });
    });
    res.status(201).json({ ok: true });
  }));

  // Aprueba de una vez a los ESTUDIANTES pendientes (docentes y administradores van uno por uno).
  app.post('/api/admin/pendientes/aprobar-estudiantes', requireMinRole('ADMINISTRADOR'), asyncHandler(async (req, res) => {
    const result = await query(
      `UPDATE usuarios u SET estado = 'ACTIVA', verificado_en = NOW(), actualizado_en = NOW()
       WHERE u.estado = 'PENDIENTE' AND u.eliminado_en IS NULL
         AND NOT EXISTS (SELECT 1 FROM correos_autorizados ca WHERE ca.email = u.email AND ca.activo AND ca.rol <> 'ESTUDIANTE')
       RETURNING u.id`
    );
    await audit(null, req.user.id, 'APROBAR_TODOS_ESTUDIANTES', 'usuario', null, { total: result.rowCount });
    res.json({ total: result.rowCount });
  }));

  app.get('/api/admin/resumen', requireMinRole('ADMINISTRADOR'), asyncHandler(async (req, res) => {
    const result = await query(
      `SELECT
        (SELECT COUNT(*) FROM cursos WHERE eliminado_en IS NULL) AS cursos,
        (SELECT COUNT(*) FROM usuarios u WHERE u.estado = 'ACTIVA' AND u.verificado_en IS NOT NULL AND u.eliminado_en IS NULL
          AND NOT EXISTS (SELECT 1 FROM correos_autorizados ca WHERE ca.email = u.email AND ca.activo AND ca.rol <> 'ESTUDIANTE')) AS estudiantes,
        (SELECT COUNT(DISTINCT estudiante_id) FROM matriculas WHERE estado = 'ACTIVA') AS matriculados,
        (SELECT COUNT(*) FROM correos_autorizados ca JOIN usuarios u ON u.email = ca.email
          WHERE ca.activo AND ca.rol = 'DOCENTE' AND u.estado = 'ACTIVA' AND u.verificado_en IS NOT NULL AND u.eliminado_en IS NULL) AS docentes,
        (SELECT COUNT(*) FROM calificaciones WHERE eliminado_en IS NULL) AS notas,
        (SELECT COUNT(*) FROM usuarios WHERE estado = 'PENDIENTE' AND eliminado_en IS NULL) AS pendientes`
    );
    const row = result.rows[0];
    res.json({ summary: Object.fromEntries(Object.entries(row).map(([key, value]) => [key, Number(value)])) });
  }));

  app.get('/api/admin/correos-autorizados', requireMinRole('ADMINISTRADOR'), asyncHandler(async (req, res) => {
    const result = await query(
      `SELECT ca.id, ca.email, ca.rol, ca.activo, ca.creado_en,
              u.nombres, u.apellidos, u.estado, u.verificado_en,
              CASE WHEN ca.activo AND u.estado = 'ACTIVA' AND u.verificado_en IS NOT NULL THEN 'ACTIVO'
                   WHEN ca.activo THEN 'PENDIENTE' ELSE 'RETIRADO' END AS estado
       FROM correos_autorizados ca LEFT JOIN usuarios u ON u.email = ca.email
       ORDER BY ca.rol, ca.email`
    );
    res.json({ entries: result.rows });
  }));

  app.post('/api/admin/correos-autorizados', requireMinRole('ADMINISTRADOR'), asyncHandler(async (req, res) => {
    const email = required(req.body?.email, 'Correo', 254).toLowerCase();
    const role = req.body?.rol;
    if (!['DOCENTE', 'ADMINISTRADOR'].includes(role)) throw new AppError(400, 'Rol no válido');
    if (!validInstitutionalEmail(email, config.domain)) throw new AppError(400, 'Correo institucional no válido');
    // Dar o QUITAR el rol de administrador exige la contraseña de quien ejecuta la acción.
    const previous = await query('SELECT rol, activo FROM correos_autorizados WHERE email = $1', [email]);
    const wasAdmin = Boolean(previous.rows[0]?.activo && previous.rows[0].rol === 'ADMINISTRADOR');
    if (role === 'ADMINISTRADOR' || wasAdmin) await verifyActorPassword(req.user, req.body?.password);
    const result = await transaction(async client => {
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended('mathquest:allowlist', 0))");
      const current = await client.query('SELECT * FROM correos_autorizados WHERE email = $1 FOR UPDATE', [email]);
      const before = current.rows[0];
      // Degradar a un administrador (ADMINISTRADOR -> DOCENTE) cuenta como "quitarlo":
      // nunca puede dejar el sistema sin administradores activos.
      if (before?.activo && before.rol === 'ADMINISTRADOR' && role !== 'ADMINISTRADOR'
          && await otherActiveAdmins(client, before.id) < 1) {
        throw new AppError(409, 'No se puede quitar al último administrador activo');
      }
      const inserted = await client.query(
        `INSERT INTO correos_autorizados (email, rol, activo, creado_por)
         VALUES ($1, $2, TRUE, $3)
         ON CONFLICT (email) DO UPDATE SET rol = $2, activo = TRUE, actualizado_en = NOW()
         RETURNING *`,
        [email, role, req.user.id]
      );
      const changed = before?.activo && before.rol !== role;
      const action = changed ? 'CAMBIO_ROL' : role === 'ADMINISTRADOR' ? 'AGREGAR_ADMINISTRADOR' : 'AGREGAR_DOCENTE';
      await audit(client, req.user.id, action, 'correo_autorizado', inserted.rows[0].id,
        { email, rol: role, ...(changed ? { anterior: before.rol } : {}) });
      return inserted.rows[0];
    });
    res.status(201).json({ entry: result });
  }));

  app.delete('/api/admin/correos-autorizados/:id', requireMinRole('ADMINISTRADOR'), asyncHandler(async (req, res) => {
    await verifyActorPassword(req.user, req.body?.password);
    if (req.body?.confirmacion !== 'RETIRAR') throw new AppError(400, 'Escribe RETIRAR para confirmar');
    const result = await transaction(async client => {
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended('mathquest:allowlist', 0))");
      const target = await client.query('SELECT * FROM correos_autorizados WHERE id = $1 FOR UPDATE', [req.params.id]);
      if (!target.rows[0]) throw new AppError(404, 'Correo no encontrado');
      const entry = target.rows[0];
      if (!entry.activo) return { removed: false, entry };
      if (entry.rol === 'ADMINISTRADOR' && await otherActiveAdmins(client, entry.id) < 1) {
        throw new AppError(409, 'No se puede retirar al último administrador activo');
      }
      await client.query('UPDATE correos_autorizados SET activo = FALSE, actualizado_en = NOW() WHERE id = $1', [entry.id]);
      await audit(client, req.user.id, entry.rol === 'ADMINISTRADOR' ? 'QUITAR_ADMINISTRADOR' : 'QUITAR_DOCENTE', 'correo_autorizado', entry.id, { email: entry.email, rol: entry.rol });
      return { removed: true, entry };
    });
    res.json({ ok: true, removed: result.removed });
  }));

  app.get('/api/admin/cursos', requireMinRole('ADMINISTRADOR'), asyncHandler(async (req, res) => {
    const result = await query(
      `SELECT c.*, STRING_AGG(u.nombres || ' ' || u.apellidos, ', ') AS docentes,
         (SELECT COUNT(*) FROM matriculas m WHERE m.curso_id = c.id AND m.estado = 'ACTIVA')::int AS count
       FROM cursos c LEFT JOIN curso_docentes cd ON cd.curso_id = c.id
       LEFT JOIN usuarios u ON u.id = cd.usuario_id
       WHERE c.eliminado_en IS NULL GROUP BY c.id ORDER BY c.nombre`
    );
    res.json({ courses: result.rows.map(row => ({
      id: row.id, code: row.codigo, name: row.nombre, public: row.publico,
      mode: row.modo_matricula, enrollmentMode: row.modo_matricula,
      enrollmentOpen: row.matricula_abierta, teacherName: row.docentes,
      teachers: row.docentes, students: row.count,
      archived: Boolean(row.archivado_en)
    })) });
  }));

  app.get('/api/admin/auditoria', requireMinRole('ADMINISTRADOR'), asyncHandler(async (req, res) => {
    const result = await query(
      `SELECT a.id, a.accion, a.entidad, a.entidad_id, a.detalles, a.creado_en,
              actor.email AS ejecutado_por, actor.nombres, actor.apellidos
       FROM auditoria a LEFT JOIN usuarios actor ON actor.id = a.usuario_id
       ORDER BY a.creado_en DESC LIMIT 300`
    );
    res.json({ entries: result.rows });
  }));
}

module.exports = { router };
