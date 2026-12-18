const { query } = require('./db');
const { AppError, asyncHandler } = require('./http');
const { requireAuth, requireMinRole } = require('./middleware');

function router(app) {
  app.get('/api/progreso', requireAuth, asyncHandler(async (req, res) => {
    const result = await query('SELECT datos FROM progreso WHERE usuario_id = $1', [req.user.id]);
    res.json({ data: result.rows[0]?.datos || null });
  }));

  app.post('/api/progreso', requireAuth, asyncHandler(async (req, res) => {
    const data = req.body?.data;
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new AppError(400, 'Progreso no válido');
    if (JSON.stringify(data).length > 100000) throw new AppError(413, 'El progreso es demasiado grande');
    const score = Number.isInteger(data?.player?.score) && data.player.score >= 0 ? data.player.score : 0;
    await query(
      `INSERT INTO progreso (usuario_id, datos, puntaje) VALUES ($1, $2::jsonb, $3)
       ON CONFLICT (usuario_id) DO UPDATE SET datos = $2::jsonb, puntaje = $3, actualizado_en = NOW()`,
      [req.user.id, JSON.stringify(data), score]
    );
    res.json({ ok: true });
  }));

  app.get('/api/estudiantes', requireMinRole('DOCENTE'), asyncHandler(async (req, res) => {
    const result = await query(
      `SELECT DISTINCT u.id, u.email, u.nombres AS nombre, u.apellidos AS apellido,
              COALESCE(p.puntaje, 0) AS score
       FROM usuarios u JOIN matriculas m ON m.estudiante_id = u.id AND m.estado = 'ACTIVA'
       JOIN curso_docentes cd ON cd.curso_id = m.curso_id
       LEFT JOIN progreso p ON p.usuario_id = u.id
       WHERE cd.usuario_id = $1 OR $2 = 'ADMINISTRADOR' ORDER BY u.apellidos LIMIT 500`,
      [req.user.id, req.user.role]
    );
    res.json({ students: result.rows });
  }));

  // Niveles creados por el profesor (publicados) a los que el estudiante tiene acceso, por operación.
  app.get('/api/niveles', asyncHandler(async (req, res) => {
    if (!req.user || req.user.role !== 'ESTUDIANTE') return res.json({ levels: [] });
    const rows = await query(
      `SELECT e.id, e.titulo, e.tema, c.nombre AS curso_nombre,
         (SELECT COUNT(*) FROM evaluacion_preguntas ep WHERE ep.evaluacion_id = e.id)::int AS preguntas,
         (SELECT k.porcentaje FROM calificaciones k WHERE k.evaluacion_id = e.id AND k.estudiante_id = $1 AND k.eliminado_en IS NULL LIMIT 1) AS porcentaje
       FROM evaluaciones e LEFT JOIN cursos c ON c.id = e.curso_id
       WHERE e.eliminado_en IS NULL AND e.estado = 'PUBLICADA' AND e.tipo = 'NIVEL' AND e.tema IS NOT NULL
         AND (e.curso_id IS NULL OR EXISTS (
           SELECT 1 FROM matriculas m WHERE m.curso_id = e.curso_id AND m.estudiante_id = $1 AND m.estado = 'ACTIVA'))
       ORDER BY e.publicado_en LIMIT 200`,
      [req.user.id]
    );
    res.json({ levels: rows.rows.map(r => ({ id: r.id, title: r.titulo, topic: r.tema, courseName: r.curso_nombre || '', questionCount: r.preguntas, percentage: r.porcentaje == null ? null : Number(r.porcentaje) })) });
  }));
}

module.exports = { router };
