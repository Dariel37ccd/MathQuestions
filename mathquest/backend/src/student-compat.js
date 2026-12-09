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

  app.get('/api/niveles', asyncHandler(async (req, res) => {
    res.json({ levels: [] });
  }));
}

module.exports = { router };
