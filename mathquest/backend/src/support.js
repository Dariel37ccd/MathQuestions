const { query, transaction } = require('./db');
const { AppError, asyncHandler, required, optionalText } = require('./http');
const { requireAuth, requireMinRole, audit } = require('./middleware');
const { hashPassword, verifyPassword, passwordProblem, randomToken, sha256, temporaryPassword } = require('./security');
const config = require('./config');

/**
 * Comprueba que `actor` puede dar soporte (desbloquear / restablecer clave) a la cuenta `userId`.
 *  - Docente: solo a ESTUDIANTES con matrícula ACTIVA en alguno de SUS cursos.
 *  - Administrador: a estudiantes y docentes, nunca a otro administrador
 *    (los administradores cambian su propia clave con "Cambiar contraseña").
 * Devuelve la fila del usuario con su rol calculado en el servidor (`rol`).
 */
async function assertStudentSupport(userId, actor, client = { query }) {
  const result = await client.query(
    `SELECT u.*, COALESCE(ca.rol, 'ESTUDIANTE') AS rol
     FROM usuarios u LEFT JOIN correos_autorizados ca ON ca.email = u.email AND ca.activo = TRUE
     WHERE u.id = $1 AND u.eliminado_en IS NULL
       AND ($2 = 'ADMINISTRADOR' OR EXISTS (
         SELECT 1 FROM matriculas m JOIN curso_docentes cd ON cd.curso_id = m.curso_id
         WHERE m.estudiante_id = u.id AND m.estado = 'ACTIVA' AND cd.usuario_id = $3))`,
    [userId, actor.role, actor.id]
  );
  const target = result.rows[0];
  if (!target) throw new AppError(403, 'Solo puedes apoyar a estudiantes de tus cursos');
  if (target.id === actor.id) throw new AppError(403, 'Cambia tu propia contraseña desde tu perfil');
  if (target.rol === 'ADMINISTRADOR') throw new AppError(403, 'No se puede restablecer la clave de un administrador desde aquí');
  if (target.rol === 'DOCENTE' && actor.role !== 'ADMINISTRADOR') {
    throw new AppError(403, 'Solo puedes apoyar a estudiantes de tus cursos');
  }
  return target;
}

function supportRouter(app) {
  app.get('/api/docente/estudiantes', requireMinRole('DOCENTE'), asyncHandler(async (req, res) => {
    const search = optionalText(req.query.q, 'Búsqueda', 120);
    const courseId = req.query.cursoId || null;
    if (courseId) {
      const access = await query('SELECT 1 FROM curso_docentes WHERE curso_id = $1 AND usuario_id = $2', [courseId, req.user.id]);
      if (!access.rowCount && req.user.role !== 'ADMINISTRADOR') throw new AppError(403, 'Curso no asignado');
    }
    const rows = await query(
      `SELECT DISTINCT u.id, u.email, u.nombres, u.apellidos, u.estado, u.ultimo_acceso,
              u.bloqueado_hasta, u.debe_cambiar_clave, u.ultima_actividad,
              (u.ultima_actividad > NOW() - INTERVAL '2 minutes' AND EXISTS (SELECT 1 FROM sesiones s
                WHERE s.usuario_id = u.id AND s.revocada_en IS NULL AND s.expira_en > NOW())) AS en_linea,
              STRING_AGG(DISTINCT c.nombre, ', ') AS cursos
       FROM usuarios u
       JOIN matriculas m ON m.estudiante_id = u.id AND m.estado = 'ACTIVA'
       JOIN curso_docentes cd ON cd.curso_id = m.curso_id
       JOIN cursos c ON c.id = m.curso_id AND c.eliminado_en IS NULL
       WHERE ($1 = 'ADMINISTRADOR' OR cd.usuario_id = $2)
         AND ($3::uuid IS NULL OR m.curso_id = $3)
         AND ($4 = '' OR u.nombres ILIKE '%' || $4 || '%' OR u.apellidos ILIKE '%' || $4 || '%' OR u.email ILIKE '%' || $4 || '%')
       GROUP BY u.id ORDER BY u.apellidos, u.nombres LIMIT 300`,
      [req.user.role, req.user.id, courseId, search]
    );
    res.json({ students: rows.rows });
  }));

  for (const prefix of ['docente', 'admin']) {
    const role = prefix === 'admin' ? 'ADMINISTRADOR' : 'DOCENTE';
    app.post(`/api/${prefix}/estudiantes/:id/desbloquear`, requireMinRole(role), asyncHandler(async (req, res) => {
      const student = await assertStudentSupport(req.params.id, req.user);
      await query('UPDATE usuarios SET intentos_fallidos = 0, bloqueado_hasta = NULL WHERE id = $1', [student.id]);
      await audit(null, req.user.id, 'DESBLOQUEAR_ESTUDIANTE', 'usuario', student.id, {});
      res.json({ ok: true });
    }));

    app.post(`/api/${prefix}/estudiantes/:id/restablecer`, requireMinRole(role), asyncHandler(async (req, res) => {
      const student = await assertStudentSupport(req.params.id, req.user);
      const mode = req.body?.modo;
      if (!['NUEVA', 'TEMPORAL'].includes(mode)) throw new AppError(400, 'Elige nueva clave o clave temporal');
      let passwordHash;
      let temporary;
      let resetToken;
      if (mode === 'NUEVA') {
        if (req.body.nueva !== req.body.confirmar) throw new AppError(400, 'Las dos contraseñas nuevas no coinciden');
        const problem = passwordProblem(req.body.nueva, student.rol !== 'ESTUDIANTE');
        if (problem) throw new AppError(400, problem);
        passwordHash = await hashPassword(req.body.nueva);
      } else {
        temporary = temporaryPassword();
        passwordHash = await hashPassword(temporary);
        resetToken = randomToken(32);
      }
      await transaction(async client => {
        await client.query(
          `UPDATE usuarios SET password_hash = $2, debe_cambiar_clave = TRUE,
             clave_temporal_expira_en = NOW() + INTERVAL '24 hours',
             intentos_fallidos = 0, bloqueado_hasta = NULL, actualizado_en = NOW() WHERE id = $1`,
          [student.id, passwordHash]
        );
        if (resetToken) {
          await client.query(
            `INSERT INTO tokens_restablecimiento (usuario_id, token_hash, nueva_clave_hash, expira_en, creado_por)
             VALUES ($1, $2, $3, NOW() + INTERVAL '24 hours', $4)`,
            [student.id, sha256(resetToken), passwordHash, req.user.id]
          );
        }
        await client.query('UPDATE sesiones SET revocada_en = NOW() WHERE usuario_id = $1', [student.id]);
        await audit(client, req.user.id, 'RESTABLECER_CLAVE', 'usuario', student.id, { modo: mode });
      });
      res.json({
        ok: true,
        ...(temporary ? { temporary, resetToken, resetUrl: `${config.appOrigin}/panel.html#restablecer=${resetToken}` } : {}),
        message: 'La clave sirve 24 horas y la persona deberá cambiarla al entrar. Entrégala en persona y no la anotes.'
      });
    }));
  }

  for (const [accion, estado] of [['suspender', 'BLOQUEADA'], ['reactivar', 'ACTIVA']]) {
    app.post(`/api/admin/estudiantes/:id/${accion}`, requireMinRole('ADMINISTRADOR'), asyncHandler(async (req, res) => {
      const student = await assertStudentSupport(req.params.id, req.user);
      if (student.rol !== 'ESTUDIANTE') throw new AppError(403, 'Solo se pueden suspender cuentas de estudiantes');
      await transaction(async client => {
        await client.query(
          `UPDATE usuarios SET estado = $2, verificado_en = COALESCE(verificado_en, NOW()),
             intentos_fallidos = 0, bloqueado_hasta = NULL, actualizado_en = NOW() WHERE id = $1`,
          [student.id, estado]
        );
        if (estado === 'BLOQUEADA') await client.query('UPDATE sesiones SET revocada_en = NOW() WHERE usuario_id = $1', [student.id]);
        await audit(client, req.user.id, `${accion.toUpperCase()}_CUENTA`, 'usuario', student.id, {});
      });
      res.json({ ok: true });
    }));
  }

  app.get('/api/admin/estudiantes', requireMinRole('ADMINISTRADOR'), asyncHandler(async (req, res) => {
    const search = optionalText(req.query.q, 'Búsqueda', 120);
    const courseId = req.query.cursoId || null;
    const rows = await query(
      `SELECT u.id, u.email, u.nombres, u.apellidos, u.estado, u.verificado_en,
              u.ultimo_acceso, u.bloqueado_hasta, u.debe_cambiar_clave, u.ultima_actividad,
              (u.ultima_actividad > NOW() - INTERVAL '2 minutes' AND EXISTS (SELECT 1 FROM sesiones s
                WHERE s.usuario_id = u.id AND s.revocada_en IS NULL AND s.expira_en > NOW())) AS en_linea,
              STRING_AGG(DISTINCT c.nombre, ', ') AS cursos
       FROM usuarios u LEFT JOIN matriculas m ON m.estudiante_id = u.id AND m.estado = 'ACTIVA'
       LEFT JOIN cursos c ON c.id = m.curso_id AND c.eliminado_en IS NULL
       WHERE u.eliminado_en IS NULL AND u.verificado_en IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM correos_autorizados ca WHERE ca.email = u.email AND ca.activo AND ca.rol <> 'ESTUDIANTE')
         AND ($1::uuid IS NULL OR m.curso_id = $1)
         AND ($2 = '' OR u.nombres ILIKE '%' || $2 || '%' OR u.apellidos ILIKE '%' || $2 || '%' OR u.email ILIKE '%' || $2 || '%')
       GROUP BY u.id ORDER BY u.apellidos, u.nombres LIMIT 500`,
      [courseId, search]
    );
    res.json({ students: rows.rows });
  }));

  app.get('/api/admin/pendientes', requireMinRole('ADMINISTRADOR'), asyncHandler(async (req, res) => {
    const rows = await query(
      `SELECT u.id, u.email, u.nombres, u.apellidos, u.estado, u.creado_en,
              COALESCE(ca.rol, 'ESTUDIANTE') AS rol
       FROM usuarios u LEFT JOIN correos_autorizados ca ON ca.email = u.email AND ca.activo = TRUE
       WHERE u.eliminado_en IS NULL AND (u.estado = 'PENDIENTE' OR u.verificado_en IS NULL)
       ORDER BY u.creado_en LIMIT 300`
    );
res.json({ users: rows.rows });
  }));

  app.post('/api/admin/estudiantes/:id/activar', requireMinRole('ADMINISTRADOR'), asyncHandler(async (req, res) => {
    const result = await query(
      `UPDATE usuarios SET estado = 'ACTIVA', verificado_en = NOW(), actualizado_en = NOW()
       WHERE id = $1 AND eliminado_en IS NULL RETURNING id, email`,
      [req.params.id]
    );
    if (!result.rowCount) throw new AppError(404, 'Cuenta no encontrada');
    await audit(null, req.user.id, 'ACTIVAR_CUENTA_MANUAL', 'usuario', result.rows[0].id, { email: result.rows[0].email });
    res.json({ ok: true });
  }));
}

module.exports = { router: supportRouter, assertStudentSupport };
