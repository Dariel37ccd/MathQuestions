const { query } = require('./db');
const { AppError, asyncHandler } = require('./http');

const OPEN_LEVEL = `e.eliminado_en IS NULL AND e.estado = 'PUBLICADA' AND e.tipo = 'NIVEL' AND e.tema IS NOT NULL`;

/**
 * Niveles del profesor.
 *  - Estudiante con cuenta: los suyos (de sus cursos) y los generales, con su porcentaje.
 *  - Invitado (sin cuenta): solo los generales ("Todos los cursos"), que se juegan sin guardar nada.
 */
function router(app) {
  app.get('/api/niveles', asyncHandler(async (req, res) => {
    if (req.user && req.user.role !== 'ESTUDIANTE') return res.json({ levels: [] });
    const userId = req.user?.id || null;
    const rows = await query(
      `SELECT e.id, e.titulo, e.tema, c.nombre AS curso_nombre,
         (SELECT COUNT(*) FROM evaluacion_preguntas ep WHERE ep.evaluacion_id = e.id)::int AS preguntas,
         (SELECT k.porcentaje FROM calificaciones k WHERE k.evaluacion_id = e.id AND k.estudiante_id = $1 AND k.eliminado_en IS NULL LIMIT 1) AS porcentaje
       FROM evaluaciones e LEFT JOIN cursos c ON c.id = e.curso_id
       WHERE ${OPEN_LEVEL}
         AND (e.curso_id IS NULL OR ($1::uuid IS NOT NULL AND EXISTS (
           SELECT 1 FROM matriculas m WHERE m.curso_id = e.curso_id AND m.estudiante_id = $1 AND m.estado = 'ACTIVA')))
       ORDER BY e.publicado_en LIMIT 200`,
      [userId]
    );
    res.json({ levels: rows.rows.map(r => ({ id: r.id, title: r.titulo, topic: r.tema, courseName: r.curso_nombre || '', questionCount: r.preguntas, percentage: r.porcentaje == null ? null : Number(r.porcentaje), guestOk: !r.curso_nombre })) });
  }));

  async function publicLevel(id) {
    const found = await query(
      `SELECT e.id, e.titulo FROM evaluaciones e WHERE ${OPEN_LEVEL} AND e.curso_id IS NULL AND e.id::text = $1`,
      [String(id)]
    );
    if (!found.rows[0]) throw new AppError(404, 'Ese nivel no está disponible');
    return found.rows[0];
  }

  // Preguntas de un nivel general, sin respuestas correctas (para invitados).
  app.get('/api/niveles/:id/jugar', asyncHandler(async (req, res) => {
    const level = await publicLevel(req.params.id);
    const questions = await query(
      `SELECT p.id, p.enunciado, p.visual FROM evaluacion_preguntas ep JOIN preguntas p ON p.id = ep.pregunta_id
       WHERE ep.evaluacion_id = $1 ORDER BY ep.orden`, [level.id]);
    const options = await query(
      `SELECT o.id, o.pregunta_id, o.etiqueta, o.texto FROM opciones o JOIN evaluacion_preguntas ep ON ep.pregunta_id = o.pregunta_id
       WHERE ep.evaluacion_id = $1 ORDER BY o.orden`, [level.id]);
    res.json({
      title: level.titulo,
      questions: questions.rows.map(q => ({
        id: q.id, enunciado: q.enunciado, visual: q.visual || '', tipo: 'OPCION_MULTIPLE',
        opciones: options.rows.filter(o => o.pregunta_id === q.id).map(o => ({ id: o.id, etiqueta: o.etiqueta, texto: o.texto }))
      }))
    });
  }));

  // Corrige un nivel general para un invitado. No guarda nada.
  app.post('/api/niveles/:id/corregir', asyncHandler(async (req, res) => {
    const level = await publicLevel(req.params.id);
    const answers = req.body?.respuestas;
    if (!Array.isArray(answers) || answers.length > 200) throw new AppError(400, 'Respuestas no válidas');
    const correctRows = await query(
      `SELECT ep.pregunta_id, rc.opcion_id FROM evaluacion_preguntas ep JOIN respuestas_correctas rc ON rc.pregunta_id = ep.pregunta_id
       WHERE ep.evaluacion_id = $1`, [level.id]);
    const chosen = new Map(answers.filter(a => a && typeof a.preguntaId === 'string').map(a => [a.preguntaId, a.opcionId]));
    const total = correctRows.rowCount;
    const correct = correctRows.rows.filter(r => chosen.get(r.pregunta_id) === r.opcion_id).length;
    const percentage = total ? Math.round(correct / total * 10000) / 100 : 0;
    res.json({ result: { correct, total, percentage, grade: Math.round(percentage) / 10 } });
  }));
}

module.exports = { router };
