const express = require('express');
const PDFDocument = require('pdfkit');
const { query } = require('./db');
const { AppError, asyncHandler } = require('./http');
const config = require('./config');
const { requireAuth, requireMinRole, assertCourseAccess, audit } = require('./middleware');

function csvCell(value) {
  let text = String(value ?? '');
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

async function courseGrades(courseId) {
  return query(
    `SELECT ca.id, u.apellidos, u.nombres, u.email, e.titulo, e.tipo,
            ca.puntaje, ca.total_puntos, ca.porcentaje, ca.actualizado_en, ca.exportada_en,
            (ca.exportada_en IS NOT NULL AND ca.exportada_en >= ca.actualizado_en) AS descargada,
            (ca.actualizado_en + make_interval(months => ${Number(config.retentionMonths)})) AS se_borra_en
     FROM calificaciones ca JOIN usuarios u ON u.id = ca.estudiante_id
     JOIN evaluaciones e ON e.id = ca.evaluacion_id
     WHERE ca.curso_id = $1 AND ca.eliminado_en IS NULL
     ORDER BY u.apellidos, u.nombres, e.titulo`,
    [courseId]
  );
}

async function markDownloaded(courseId) {
  await query(
    `UPDATE calificaciones SET exportada_en = NOW()
     WHERE curso_id = $1 AND eliminado_en IS NULL`,
    [courseId]
  );
}

function router(app) {
  app.get('/api/docente/cursos/:id/notas', requireMinRole('DOCENTE'), asyncHandler(async (req, res) => {
    const course = await assertCourseAccess(req.params.id, req.user);
    const result = await courseGrades(course.id);
    res.json({ grades: result.rows, retencion: { meses: config.retentionMonths, avisoDias: config.retentionWarnDays } });
  }));

  app.delete('/api/docente/calificaciones/:id', requireMinRole('DOCENTE'), asyncHandler(async (req, res) => {
    if (req.body?.confirmacion !== 'BORRAR') throw new AppError(400, 'Falta la confirmación de borrado');
    const found = await query('SELECT * FROM calificaciones WHERE id = $1 AND eliminado_en IS NULL', [req.params.id]);
    if (!found.rows[0]) throw new AppError(404, 'Nota no encontrada');
    await assertCourseAccess(found.rows[0].curso_id, req.user);
    await query('UPDATE calificaciones SET eliminado_en = NOW(), eliminado_por = $2 WHERE id = $1', [req.params.id, req.user.id]);
    await audit(null, req.user.id, 'BORRAR_NOTA', 'calificacion', req.params.id, {});
    res.json({ ok: true });
  }));

  // Para "Copiar datos" (el navegador copia al portapapeles; aquí solo se registra)
  app.post('/api/docente/cursos/:id/notas/marcar-descargadas', requireMinRole('DOCENTE'), asyncHandler(async (req, res) => {
    const course = await assertCourseAccess(req.params.id, req.user);
    await markDownloaded(course.id);
    res.json({ ok: true });
  }));

  app.get('/api/docente/cursos/:id/notas/csv', requireMinRole('DOCENTE'), asyncHandler(async (req, res) => {
    const course = await assertCourseAccess(req.params.id, req.user);
    const result = await courseGrades(course.id);
    await markDownloaded(course.id);
    const lines = [['Apellidos', 'Nombres', 'Correo', 'Evaluación', 'Tipo', 'Puntaje', 'Total', 'Porcentaje', 'Actualizado']];
    for (const row of result.rows) lines.push([row.apellidos, row.nombres, row.email, row.titulo, row.tipo, row.puntaje, row.total_puntos, row.porcentaje, row.actualizado_en?.toISOString?.() || '']);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="notas-${course.codigo}.csv"`);
    res.send('\uFEFF' + lines.map(line => line.map(csvCell).join(',')).join('\r\n'));
  }));

  app.get('/api/docente/cursos/:id/notas/pdf', requireMinRole('DOCENTE'), asyncHandler(async (req, res) => {
    const course = await assertCourseAccess(req.params.id, req.user);
    const result = await courseGrades(course.id);
    await markDownloaded(course.id);
    const doc = new PDFDocument({ margin: 40, size: 'A4' });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="notas-${course.codigo}.pdf"`);
    doc.pipe(res);
    doc.fontSize(18).fillColor('#111111').text(`MathQuest · Notas de ${course.nombre}`, { align: 'center' });
    doc.moveDown(0.5).fontSize(9).fillColor('#444444').text(`Curso ${course.codigo} · Generado el ${new Date().toLocaleString('es-EC')}`);
    doc.moveDown();
    if (!result.rowCount) doc.fontSize(11).text('Todavía no hay notas registradas.');
    for (const row of result.rows) {
      if (doc.y > 740) doc.addPage();
      doc.fillColor('#111111').fontSize(10).text(`${row.apellidos}, ${row.nombres}`);
      doc.fillColor('#444444').fontSize(9).text(`${row.titulo} · ${row.puntaje}/${row.total_puntos} · ${row.porcentaje}%`);
      doc.moveDown(0.35);
    }
    doc.end();
  }));

  app.get('/api/docente/cursos/:id/reportes', requireMinRole('DOCENTE'), asyncHandler(async (req, res) => {
    const course = await assertCourseAccess(req.params.id, req.user);
    const failed = await query(
      `SELECT p.id, p.enunciado, COUNT(*) AS falladas, COUNT(DISTINCT i.id) AS intentos
       FROM intento_respuestas ir JOIN intentos i ON i.id = ir.intento_id
       JOIN preguntas p ON p.id = ir.pregunta_id
       WHERE i.curso_id = $1 AND i.estado = 'ENTREGADO' AND NOT ir.es_correcta
       GROUP BY p.id, p.enunciado ORDER BY falladas DESC LIMIT 20`,
      [course.id]
    );
    const traffic = await query(
      `SELECT u.id, u.nombres, u.apellidos, u.email, u.ultimo_acceso,
              ROUND(AVG(ca.porcentaje), 2) AS promedio,
              COUNT(DISTINCT i.id) FILTER (WHERE i.estado = 'ENTREGADO') AS entregas
       FROM matriculas m JOIN usuarios u ON u.id = m.estudiante_id
       LEFT JOIN calificaciones ca ON ca.estudiante_id = u.id AND ca.curso_id = m.curso_id AND ca.eliminado_en IS NULL
       LEFT JOIN intentos i ON i.estudiante_id = u.id AND i.curso_id = m.curso_id
       WHERE m.curso_id = $1 AND m.estado = 'ACTIVA'
       GROUP BY u.id ORDER BY u.apellidos, u.nombres`,
      [course.id]
    );
    res.json({
      failed: failed.rows,
      students: traffic.rows.map(row => ({
        ...row,
        status: !row.ultimo_acceso ? 'ROJO_SIN_ENTRAR' : row.promedio === null ? 'ROJO' : Number(row.promedio) >= 70 ? 'VERDE' : Number(row.promedio) >= 50 ? 'AMARILLO' : 'ROJO'
      }))
    });
  }));

  app.get('/api/docente/notificaciones', requireMinRole('DOCENTE'), asyncHandler(async (req, res) => {
    const result = await query(
      'SELECT id, tipo, titulo, mensaje, leida_en, creado_en FROM notificaciones WHERE usuario_id = $1 ORDER BY creado_en DESC LIMIT 100',
      [req.user.id]
    );
    res.json({ notifications: result.rows });
  }));

  app.post('/api/docente/notificaciones/:id/leida', requireMinRole('DOCENTE'), asyncHandler(async (req, res) => {
    await query('UPDATE notificaciones SET leida_en = NOW() WHERE id = $1 AND usuario_id = $2', [req.params.id, req.user.id]);
    res.json({ ok: true });
  }));
}

module.exports = { router, courseGrades };
