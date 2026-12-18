const express = require('express');
const multer = require('multer');
const bcrypt = require('bcryptjs');
const { parse } = require('csv-parse/sync');
const { query, transaction } = require('./db');
const { AppError, asyncHandler, required, optionalText, boolean } = require('./http');
const { courseCode, hashPassword, verifyPassword } = require('./security');
const { requireAuth, requireMinRole, audit, assertCourseAccess } = require('./middleware');
const limiters = require('./rate-limit');

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024, files: 1 } });

function courseView(row, extra = {}) {
  return {
    id: row.id,
    code: row.codigo,
    name: row.nombre,
    grade: row.nombre,
    access: row.modo_matricula === 'CLAVE' ? 'pass' : row.modo_matricula === 'APROBACION' ? 'approval' : 'open',
    enrollmentMode: row.modo_matricula,
    public: row.publico,
    enrollmentOpen: row.matricula_abierta,
    archived: Boolean(row.archivado_en),
    passSet: Boolean(row.clave_hash),
    teacherName: row.docentes || '',
    enrolled: false,
    ...extra
  };
}

async function findCourse(id) {
  const result = await query(
    `SELECT c.*, STRING_AGG(u.nombres || ' ' || u.apellidos, ', ') AS docentes
     FROM cursos c LEFT JOIN curso_docentes cd ON cd.curso_id = c.id
     LEFT JOIN usuarios u ON u.id = cd.usuario_id
     WHERE c.id = $1 AND c.eliminado_en IS NULL GROUP BY c.id`,
    [id]
  );
  if (!result.rows[0]) throw new AppError(404, 'Curso no encontrado');
  return result.rows[0];
}

async function generateUniqueCode() {
  for (let i = 0; i < 8; i++) {
    const code = courseCode();
    const exists = await query('SELECT 1 FROM cursos WHERE codigo = $1', [code]);
    if (!exists.rowCount) return code;
  }
  throw new AppError(500, 'No se pudo generar un código de curso');
}

async function validateMode(body, current = null) {
  const mode = body.modo || body.enrollmentMode || current?.modo_matricula || 'LIBRE';
  if (!['LIBRE', 'CLAVE', 'APROBACION'].includes(mode)) throw new AppError(400, 'Modo de matrícula no válido');
  const password = body.clave ?? body.password;
  let hash = current?.clave_hash || null;
  if (mode === 'CLAVE') {
    if (password !== undefined && password !== '') {
      if (typeof password !== 'string' || !/^[A-Za-z0-9]{1,4}$/.test(password)) {
        throw new AppError(400, 'La contraseña del curso puede tener como máximo 4 letras o números');
      }
      hash = await hashPassword(password);
    } else if (!hash) throw new AppError(400, 'Escribe la clave del curso');
  } else hash = null;
  return { mode, hash };
}

function router(app) {
  app.get('/api/cursos/mios', requireAuth, asyncHandler(async (req, res) => {
    let rows;
    if (req.user.role !== 'ESTUDIANTE') {
      rows = await query(
        `SELECT c.*, STRING_AGG(u.nombres || ' ' || u.apellidos, ', ') AS docentes,
           (SELECT COUNT(*) FROM matriculas m WHERE m.curso_id = c.id AND m.estado = 'ACTIVA')::int AS count
         FROM cursos c JOIN curso_docentes cd ON cd.curso_id = c.id
         JOIN usuarios u ON u.id = cd.usuario_id
         WHERE cd.usuario_id = $1 AND c.eliminado_en IS NULL
         GROUP BY c.id ORDER BY c.creado_en DESC`,
        [req.user.id]
      ).then(r => r.rows);
    } else {
      rows = await query(
        `SELECT c.*, STRING_AGG(u.nombres || ' ' || u.apellidos, ', ') AS docentes,
           (SELECT COUNT(*) FROM matriculas m WHERE m.curso_id = c.id AND m.estado = 'ACTIVA')::int AS count
         FROM cursos c JOIN matriculas m ON m.curso_id = c.id AND m.estudiante_id = $1 AND m.estado = 'ACTIVA'
         LEFT JOIN curso_docentes cd ON cd.curso_id = c.id
         LEFT JOIN usuarios u ON u.id = cd.usuario_id
         WHERE c.eliminado_en IS NULL GROUP BY c.id ORDER BY c.nombre`,
        [req.user.id]
      ).then(r => r.rows);
    }
    res.json({ courses: rows.map(row => courseView(row, { enrolled: req.user.role === 'ESTUDIANTE' })) });
  }));

  app.get('/api/cursos', requireAuth, asyncHandler(async (req, res) => {
    const search = optionalText(req.query.q, 'Búsqueda', 120);
    const result = await query(
      `SELECT c.*, STRING_AGG(u.nombres || ' ' || u.apellidos, ', ') AS docentes,
         (SELECT COUNT(*) FROM matriculas m WHERE m.curso_id = c.id AND m.estado = 'ACTIVA')::int AS count,
         EXISTS(SELECT 1 FROM matriculas m WHERE m.curso_id = c.id AND m.estudiante_id = $1 AND m.estado = 'ACTIVA') AS enrolled
       FROM cursos c LEFT JOIN curso_docentes cd ON cd.curso_id = c.id
       LEFT JOIN usuarios u ON u.id = cd.usuario_id
       LEFT JOIN matriculas propia ON propia.curso_id = c.id AND propia.estudiante_id = $1
       WHERE c.eliminado_en IS NULL AND c.matricula_abierta = TRUE AND c.archivado_en IS NULL
         AND ($2 = '' OR c.nombre ILIKE '%' || $2 || '%')
       GROUP BY c.id ORDER BY c.nombre LIMIT 100`,
      [req.user.id, search]
    );
    res.json({ courses: result.rows.map(row => courseView(row, { enrolled: row.enrolled })) });
  }));

  app.get('/api/cursos/codigo/:codigo', requireAuth, asyncHandler(async (req, res) => {
    const code = required(req.params.codigo, 'Código', 12).toUpperCase();
    const result = await query(
      `SELECT c.*, STRING_AGG(u.nombres || ' ' || u.apellidos, ', ') AS docentes
       FROM cursos c LEFT JOIN curso_docentes cd ON cd.curso_id = c.id
       LEFT JOIN usuarios u ON u.id = cd.usuario_id
       WHERE c.codigo = $1 AND c.eliminado_en IS NULL GROUP BY c.id`,
      [code]
    );
    if (!result.rows[0]) throw new AppError(404, 'No encontramos un curso con ese código');
    res.json({ course: courseView(result.rows[0], { needsPassword: result.rows[0].modo_matricula === 'CLAVE' }) });
  }));

  app.post('/api/cursos/unirse', requireAuth, limiters.joinCourse, asyncHandler(async (req, res) => {
    // Solo las cuentas de ESTUDIANTE se matriculan: así un docente nunca queda como "alumno"
    // de otro docente (lo que permitiría restablecerle la clave).
    if (req.user.role !== 'ESTUDIANTE') throw new AppError(403, 'Solo los estudiantes se matriculan en cursos');
    const password = req.body?.clave || '';
    const course = req.body?.cursoId
      ? await query('SELECT * FROM cursos WHERE id::text = $1 AND eliminado_en IS NULL', [String(req.body.cursoId)]).then(r => r.rows[0])
      : await query('SELECT * FROM cursos WHERE codigo = $1 AND eliminado_en IS NULL', [required(req.body?.codigo, 'Curso', 12).toUpperCase()]).then(r => r.rows[0]);
    if (!course) throw new AppError(404, 'No encontramos ese curso');
    if (!course.matricula_abierta) throw new AppError(403, 'La matrícula de este curso está cerrada');
    const existing = await query('SELECT * FROM matriculas WHERE curso_id = $1 AND estudiante_id = $2', [course.id, req.user.id]).then(r => r.rows[0]);
    if (existing?.estado === 'ACTIVA') return res.json({ enrolled: true, course: courseView(course, { enrolled: true }) });
    if (existing?.estado === 'EXPULSADA') throw new AppError(403, 'Tu docente retiró tu matrícula. Pídele que la reactive');
    if (existing?.estado === 'PENDIENTE') return res.json({ enrolled: false, pending: true, message: 'Tu solicitud está pendiente de aprobación' });
    if (course.modo_matricula === 'CLAVE') {
      if (typeof password !== 'string' || !await verifyPassword(password, course.clave_hash)) {
        throw new AppError(403, 'La contraseña del curso no es correcta');
      }
    }
    const status = course.modo_matricula === 'APROBACION' ? 'PENDIENTE' : 'ACTIVA';
    await transaction(async client => {
      await client.query(
        `INSERT INTO matriculas (curso_id, estudiante_id, estado) VALUES ($1, $2, $3)
         ON CONFLICT (curso_id, estudiante_id) DO UPDATE SET estado = $3, solicitado_en = NOW(), respondido_en = NULL`,
        [course.id, req.user.id, status]
      );
      await audit(client, req.user.id, status === 'PENDIENTE' ? 'SOLICITUD_MATRICULA' : 'MATRICULA', 'curso', course.id, { codigo: course.codigo });
    });
    res.json({
      enrolled: status === 'ACTIVA',
      pending: status === 'PENDIENTE',
      message: status === 'PENDIENTE' ? 'Solicitud enviada. Tu docente debe aprobarla.' : 'Te matriculaste correctamente',
      course: courseView(course, { enrolled: status === 'ACTIVA' })
    });
  }));

  app.get('/api/cursos/:id', requireAuth, asyncHandler(async (req, res) => {
    if (req.user.role === 'ESTUDIANTE') {
      const enrolled = await query("SELECT 1 FROM matriculas WHERE curso_id = $1 AND estudiante_id = $2 AND estado = 'ACTIVA'", [req.params.id, req.user.id]);
      if (!enrolled.rowCount) throw new AppError(403, 'No estás matriculado en este curso');
    } else await assertCourseAccess(req.params.id, req.user);
    res.json({ course: courseView(await findCourse(req.params.id)) });
  }));

  app.post('/api/cursos', requireMinRole('DOCENTE'), asyncHandler(async (req, res) => {
    const name = required(req.body?.nombre, 'Nombre del curso', 120);
    const isPublic = req.body?.publico === undefined ? false : boolean(req.body.publico, 'Público');
    const modeInfo = await validateMode(req.body || {});
    const code = await generateUniqueCode();
    const course = await transaction(async client => {
      const result = await client.query(
        `INSERT INTO cursos (codigo, nombre, publico, modo_matricula, clave_hash, creado_por)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
        [code, name, isPublic, modeInfo.mode, modeInfo.hash, req.user.id]
      );
      await client.query('INSERT INTO curso_docentes (curso_id, usuario_id) VALUES ($1, $2)', [result.rows[0].id, req.user.id]);
      await audit(client, req.user.id, 'CREAR_CURSO', 'curso', result.rows[0].id, { codigo: code, nombre: name });
      return result.rows[0];
    });
    res.status(201).json({ course: courseView(course) });
  }));

  app.put('/api/cursos/:id', requireMinRole('DOCENTE'), asyncHandler(async (req, res) => {
    const current = await assertCourseAccess(req.params.id, req.user);
    const name = req.body?.nombre === undefined ? current.nombre : required(req.body.nombre, 'Nombre', 120);
    const isPublic = req.body?.publico === undefined ? current.publico : boolean(req.body.publico, 'Público');
    const open = req.body?.matriculaAbierta === undefined ? current.matricula_abierta : boolean(req.body.matriculaAbierta, 'Matrícula abierta');
    const modeInfo = await validateMode(req.body || {}, current);
    const result = await query(
      'UPDATE cursos SET nombre = $2, publico = $3, modo_matricula = $4, clave_hash = $5, matricula_abierta = $6, actualizado_en = NOW() WHERE id = $1 RETURNING *',
      [current.id, name, isPublic, modeInfo.mode, modeInfo.hash, open]
    );
    await audit(null, req.user.id, 'EDITAR_CURSO', 'curso', current.id, { modo: modeInfo.mode, publico: isPublic, matriculaAbierta: open });
    res.json({ course: courseView(result.rows[0]) });
  }));

  app.post('/api/cursos/:id/archivar', requireMinRole('DOCENTE'), asyncHandler(async (req, res) => {
    const course = await assertCourseAccess(req.params.id, req.user);
    await query('UPDATE cursos SET archivado_en = NOW(), matricula_abierta = FALSE, actualizado_en = NOW() WHERE id = $1', [course.id]);
    await audit(null, req.user.id, 'ARCHIVAR_CURSO', 'curso', course.id, {});
    res.json({ ok: true });
  }));

  app.delete('/api/cursos/:id', requireMinRole('DOCENTE'), asyncHandler(async (req, res) => {
    const course = await assertCourseAccess(req.params.id, req.user);
    const typed = String(req.body?.confirmacion ?? '').trim().toLowerCase();
    if (typed !== course.codigo.toLowerCase() && typed !== course.nombre.trim().toLowerCase()) throw new AppError(400, 'Escribe el nombre del curso tal como aparece para confirmar');
    await transaction(async client => {
      await client.query('UPDATE cursos SET eliminado_en = NOW(), matricula_abierta = FALSE WHERE id = $1', [course.id]);
      await audit(client, req.user.id, 'ELIMINAR_CURSO', 'curso', course.id, { codigo: course.codigo });
    });
    res.json({ ok: true });
  }));

  app.get('/api/cursos/:id/estudiantes', requireMinRole('DOCENTE'), asyncHandler(async (req, res) => {
    await assertCourseAccess(req.params.id, req.user);
    const status = req.query.estado;
    const result = await query(
      `SELECT u.id, u.email, u.nombres, u.apellidos, u.ultimo_acceso, u.estado,
              m.id AS matricula_id, m.estado AS estado_matricula, m.solicitado_en,
              ROUND(AVG(ca.porcentaje) FILTER (WHERE ca.eliminado_en IS NULL), 2) AS promedio
       FROM matriculas m JOIN usuarios u ON u.id = m.estudiante_id
       LEFT JOIN calificaciones ca ON ca.estudiante_id = u.id AND ca.curso_id = m.curso_id AND ca.eliminado_en IS NULL
       WHERE m.curso_id = $1 AND ($2::text IS NULL OR m.estado::text = $2)
       GROUP BY u.id, m.id ORDER BY u.apellidos, u.nombres`,
      [req.params.id, status || null]
    );
    res.json({ students: result.rows });
  }));

  // El docente del curso busca un estudiante (por correo o nombre) y lo matricula él mismo.
  const SOLO_ESTUDIANTES = `u.estado = 'ACTIVA' AND u.eliminado_en IS NULL
    AND NOT EXISTS (SELECT 1 FROM correos_autorizados ca WHERE ca.email = u.email AND ca.activo AND ca.rol <> 'ESTUDIANTE')`;

  app.get('/api/cursos/:id/buscar', requireMinRole('DOCENTE'), asyncHandler(async (req, res) => {
    const course = await assertCourseAccess(req.params.id, req.user);
    const search = optionalText(req.query.q, 'Búsqueda', 120).trim();
    if (search.length < 3) throw new AppError(400, 'Escribe al menos 3 letras del correo, nombre o apellido');
    const result = await query(
      `SELECT u.id, u.email, u.nombres, u.apellidos FROM usuarios u
       WHERE ${SOLO_ESTUDIANTES}
         AND POSITION(LOWER($2) IN LOWER(u.email || ' ' || u.nombres || ' ' || u.apellidos || ' ' || u.nombres)) > 0
         AND NOT EXISTS (SELECT 1 FROM matriculas m WHERE m.curso_id = $1 AND m.estudiante_id = u.id AND m.estado = 'ACTIVA')
       ORDER BY u.apellidos, u.nombres LIMIT 20`,
      [course.id, search]
    );
    res.json({ students: result.rows });
  }));

  app.post('/api/cursos/:id/matricular', requireMinRole('DOCENTE'), asyncHandler(async (req, res) => {
    const course = await assertCourseAccess(req.params.id, req.user);
    const studentId = required(req.body?.estudianteId, 'Estudiante', 40);
    const found = await query(`SELECT u.id FROM usuarios u WHERE u.id = $1 AND ${SOLO_ESTUDIANTES}`, [studentId]);
    if (!found.rows[0]) throw new AppError(404, 'Estudiante no encontrado');
    await query(
      `INSERT INTO matriculas (curso_id, estudiante_id, estado, respondido_en, respondido_por)
       VALUES ($1, $2, 'ACTIVA', NOW(), $3)
       ON CONFLICT (curso_id, estudiante_id) DO UPDATE
         SET estado = 'ACTIVA', respondido_en = NOW(), respondido_por = $3, actualizado_en = NOW()`,
      [course.id, studentId, req.user.id]
    );
    await audit(null, req.user.id, 'MATRICULA_POR_DOCENTE', 'curso', course.id, { estudiante: studentId });
    res.json({ ok: true });
  }));

  app.post('/api/cursos/:id/matriculas/:matriculaId', requireMinRole('DOCENTE'), asyncHandler(async (req, res) => {
    const course = await assertCourseAccess(req.params.id, req.user);
    const action = req.body?.accion;
    if (!['APROBAR', 'RECHAZAR', 'EXPULSAR'].includes(action)) throw new AppError(400, 'Acción no válida');
    const status = action === 'APROBAR' ? 'ACTIVA' : action === 'RECHAZAR' ? 'RECHAZADA' : 'EXPULSADA';
    const result = await query(
      'UPDATE matriculas SET estado = $3, respondido_en = NOW(), respondido_por = $4, actualizado_en = NOW() WHERE id = $1 AND curso_id = $2 RETURNING *',
      [req.params.matriculaId, course.id, status, req.user.id]
    );
    if (!result.rowCount) throw new AppError(404, 'Matrícula no encontrada');
    await audit(null, req.user.id, action === 'EXPULSAR' ? 'EXPULSAR_ESTUDIANTE' : 'RESOLVER_MATRICULA', 'matricula', result.rows[0].id, { estado: status });
    res.json({ ok: true });
  }));

  app.post('/api/cursos/:id/salir', requireAuth, asyncHandler(async (req, res) => {
    // Solo se retira una matrícula propia ACTIVA o PENDIENTE; una EXPULSADA se conserva para que no pueda volver sola.
    await query("DELETE FROM matriculas WHERE curso_id = $1 AND estudiante_id = $2 AND estado IN ('ACTIVA', 'PENDIENTE')", [req.params.id, req.user.id]);
    res.json({ ok: true });
  }));

  app.post('/api/cursos/:id/matriculas/csv', requireMinRole('DOCENTE'), upload.single('archivo'), asyncHandler(async (req, res) => {
    const course = await assertCourseAccess(req.params.id, req.user);
    if (!req.file) throw new AppError(400, 'Adjunta un archivo CSV con una columna email');
    let records;
    try {
      records = parse(req.file.buffer.toString('utf8'), { columns: true, skip_empty_lines: true, trim: true });
    } catch {
      throw new AppError(400, 'El CSV no tiene un formato válido');
    }
    if (!records.length || records.length > 1000) throw new AppError(400, 'El CSV debe contener entre 1 y 1000 correos');
    let added = 0;
    const skipped = [];
    for (const record of records) {
      const email = String(record.email || '').trim().toLowerCase();
      const user = await query(
        `SELECT u.id FROM usuarios u
         WHERE u.email = $1 AND u.estado = 'ACTIVA' AND u.eliminado_en IS NULL
           AND NOT EXISTS (SELECT 1 FROM correos_autorizados ca WHERE ca.email = u.email AND ca.activo AND ca.rol <> 'ESTUDIANTE')`,
        [email]
      ).then(r => r.rows[0]);
      if (!user) { skipped.push(email || '(vacío)'); continue; }
      const status = course.modo_matricula === 'APROBACION' ? 'PENDIENTE' : 'ACTIVA';
      const inserted = await query(
        `INSERT INTO matriculas (curso_id, estudiante_id, estado) VALUES ($1, $2, $3)
         ON CONFLICT (curso_id, estudiante_id) DO UPDATE SET estado = EXCLUDED.estado, actualizado_en = NOW()
         WHERE matriculas.estado <> 'EXPULSADA'
         RETURNING id, (xmax = 0) AS inserted`,
        [course.id, user.id, status]
      );
      if (inserted.rows[0]?.inserted) added++;
    }
    await audit(null, req.user.id, 'MATRICULA_MASIVA', 'curso', course.id, { agregados: added, omitidos: skipped.length });
    res.json({ added, skipped, message: 'Solo se matriculan correos con cuenta ya activa' });
  }));
}

module.exports = { router, courseView, findCourse };
