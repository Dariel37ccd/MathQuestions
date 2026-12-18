const express = require('express');
const multer = require('multer');
const { query, transaction } = require('./db');
const { AppError, asyncHandler, required, optionalText, dateValue } = require('./http');
const { requireAuth, requireMinRole, audit, assertCourseAccess } = require('./middleware');
const { extractQuestions } = require('./importers');

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });

async function assertAssessmentAccess(id, user, client = { query }) {
  const result = await client.query(
    `SELECT e.* FROM evaluaciones e
     LEFT JOIN cursos c ON c.id = e.curso_id
     WHERE e.id = $1 AND e.eliminado_en IS NULL
       AND ($2 = 'ADMINISTRADOR' OR e.creado_por = $3
            OR EXISTS (SELECT 1 FROM curso_docentes cd WHERE cd.curso_id = e.curso_id AND cd.usuario_id = $3))`,
    [id, user.role, user.id]
  );
  if (!result.rows[0]) throw new AppError(403, 'No tienes acceso a esta evaluación');
  return result.rows[0];
}

async function assertStudentAccess(id, user, client = { query }) {
  const result = await client.query(
    `SELECT e.* FROM evaluaciones e
     WHERE e.id = $1 AND e.eliminado_en IS NULL AND e.estado = 'PUBLICADA'
       AND (e.apertura_en IS NULL OR e.apertura_en <= NOW())
       AND (e.cierre_en IS NULL OR e.cierre_en > NOW())
       AND (e.curso_id IS NULL OR EXISTS (
         SELECT 1 FROM matriculas m WHERE m.curso_id = e.curso_id AND m.estudiante_id = $2 AND m.estado = 'ACTIVA'
       ))`,
    [id, user.id]
  );
  if (!result.rows[0]) throw new AppError(403, 'Esta evaluación no está disponible para ti');
  return result.rows[0];
}

function summary(row) {
  return {
    id: row.id,
    courseId: row.curso_id,
    courseName: row.curso_nombre || '',
    type: row.tipo,
    title: row.titulo,
    description: row.descripcion,
    status: row.estado,
    opensAt: row.apertura_en,
    closesAt: row.cierre_en,
    minutes: row.duracion_minutos,
    topic: row.tema || '',
    questionCount: Number(row.preguntas_count || row.question_count || 0),
    curso: 'all'
  };
}

const VISUALS = ['NUMEROS', 'fresa', 'manzana', 'sandia', 'naranja', 'banana'];
const MAX_VISUAL_NUMBER = 20;

/** Pregunta "de videojuego": el docente solo escribe números; el juego los dibuja como frutas o números. */
function validateVisualQuestion(item, index, puntos) {
  const n = index + 1;
  const visual = String(item.visual);
  if (!VISUALS.includes(visual)) throw new AppError(400, `Pregunta ${n}: elige frutas o números`);
  const enunciado = String(item.enunciado ?? '').replace(/[xX*]/g, '×').replace(/[\/:]/g, '÷').replace(/−/g, '-').replace(/\s+/g, ' ').trim();
  if (!/^\d{1,2}( ?[+\-×÷] ?\d{1,2})*$/.test(enunciado) || !/[+\-×÷]/.test(enunciado)) {
    throw new AppError(400, `Pregunta ${n}: escribe solo números y signos, por ejemplo 2 + 1`);
  }
  if ((enunciado.match(/\d+/g) || []).some(x => Number(x) > MAX_VISUAL_NUMBER)) {
    throw new AppError(400, `Pregunta ${n}: usa números hasta ${MAX_VISUAL_NUMBER} para que las frutas se vean bien`);
  }
  const rawOptions = item.opciones || item.options;
  if (!Array.isArray(rawOptions) || rawOptions.length !== 4) throw new AppError(400, `Pregunta ${n}: escribe las 4 respuestas (A, B, C y D)`);
  const byLabel = new Map();
  for (const option of rawOptions) {
    const label = String(option?.etiqueta || option?.label || '').toUpperCase();
    const text = String(option?.texto ?? option?.text ?? '').trim();
    if (!['A', 'B', 'C', 'D'].includes(label) || byLabel.has(label)) throw new AppError(400, `Pregunta ${n}: opciones no válidas`);
    if (!/^-?\d{1,3}$/.test(text)) throw new AppError(400, `Pregunta ${n}: la respuesta ${label} debe ser solo un número`);
    byLabel.set(label, String(Number(text)));
  }
  if (new Set(byLabel.values()).size !== 4) throw new AppError(400, `Pregunta ${n}: las 4 respuestas deben ser distintas`);
  const answer = String(item.respuestaCorrecta || item.correct || '').toUpperCase();
  if (!byLabel.has(answer)) throw new AppError(400, `Pregunta ${n}: marca cuál respuesta es la correcta`);
  return {
    enunciado, tipo: 'OPCION_MULTIPLE', puntos, explicacion: '', visual,
    opciones: ['A', 'B', 'C', 'D'].map(label => ({ etiqueta: label, texto: byLabel.get(label) })),
    respuesta: answer
  };
}

function validateQuestions(input) {
  if (!Array.isArray(input) || !input.length || input.length > 200) {
    throw new AppError(400, 'Incluye entre 1 y 200 preguntas');
  }
  return input.map((item, index) => {
    if (item?.visual) {
      const points = Number(item.puntos ?? 1);
      if (!Number.isFinite(points) || points <= 0 || points > 100) throw new AppError(400, 'Puntos no válidos');
      return validateVisualQuestion(item, index, points);
    }
    const enunciado = required(item?.enunciado, `Enunciado de la pregunta ${index + 1}`, 2000);
    const tipo = item.tipo === 'NUMERICA' ? 'NUMERICA' : 'OPCION_MULTIPLE';
    const puntos = Number(item.puntos ?? 1);
    if (!Number.isFinite(puntos) || puntos <= 0 || puntos > 100) throw new AppError(400, 'Puntos no válidos');
    if (tipo === 'NUMERICA') {
      const answer = String(item.respuestaCorrecta ?? item.respuesta ?? '').trim();
      if (!answer || answer.length > 120) throw new AppError(400, `Falta la respuesta de la pregunta ${index + 1}`);
      return { enunciado, tipo, puntos, explicacion: optionalText(item.explicacion, 'Explicación', 1000), opciones: [], respuesta: answer };
    }
    const rawOptions = item.opciones || item.options;
    if (!Array.isArray(rawOptions) || rawOptions.length !== 4) throw new AppError(400, `La pregunta ${index + 1} debe tener opciones A, B, C y D`);
    const byLabel = new Map();
    for (const option of rawOptions) {
      const label = String(option?.etiqueta || option?.label || '').toUpperCase();
      const text = required(option?.texto ?? option?.text, `Opción ${label}`, 500);
      if (!['A', 'B', 'C', 'D'].includes(label) || byLabel.has(label)) throw new AppError(400, `Opciones no válidas en la pregunta ${index + 1}`);
      byLabel.set(label, text);
    }
    const answer = String(item.respuestaCorrecta || item.correct || '').toUpperCase();
    if (!['A', 'B', 'C', 'D'].includes(answer) || !byLabel.has(answer)) {
      throw new AppError(400, `La pregunta ${index + 1} debe indicar una respuesta correcta A, B, C o D`);
    }
    return {
      enunciado, tipo, puntos,
      explicacion: optionalText(item.explicacion, 'Explicación', 1000),
      opciones: ['A', 'B', 'C', 'D'].map(label => ({ etiqueta: label, texto: byLabel.get(label) })),
      respuesta: answer
    };
  });
}

async function saveQuestions(client, evaluationId, courseId, userId, questions, startOrder = 1) {
  for (let index = 0; index < questions.length; index++) {
    const item = questions[index];
    const inserted = await client.query(
      `INSERT INTO preguntas (curso_id, tipo, enunciado, explicacion, visual, creado_por)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [courseId, item.tipo, item.enunciado, item.explicacion, item.visual || null, userId]
    );
    const questionId = inserted.rows[0].id;
    await client.query(
      'INSERT INTO evaluacion_preguntas (evaluacion_id, pregunta_id, orden, puntos) VALUES ($1, $2, $3, $4)',
      [evaluationId, questionId, startOrder + index, item.puntos]
    );
    if (item.tipo === 'NUMERICA') {
      await client.query('INSERT INTO respuestas_correctas (pregunta_id, valor) VALUES ($1, $2)', [questionId, item.respuesta]);
    } else {
      const optionIds = {};
      for (const option of item.opciones) {
        const result = await client.query(
          'INSERT INTO opciones (pregunta_id, etiqueta, texto, orden) VALUES ($1, $2, $3, $4) RETURNING id',
          [questionId, option.etiqueta, option.texto, option.etiqueta.charCodeAt(0) - 65]
        );
        optionIds[option.etiqueta] = result.rows[0].id;
      }
      await client.query('INSERT INTO respuestas_correctas (pregunta_id, opcion_id) VALUES ($1, $2)', [questionId, optionIds[item.respuesta]]);
    }
  }
}

async function teacherDetail(id, user) {
  const evaluation = await assertAssessmentAccess(id, user);
  const questions = await query(
    `SELECT p.id, p.tipo, p.enunciado, p.explicacion, p.visual, ep.orden, ep.puntos,
            rc.opcion_id AS respuesta_id, rc.valor AS respuesta_valor
     FROM evaluacion_preguntas ep JOIN preguntas p ON p.id = ep.pregunta_id
     LEFT JOIN respuestas_correctas rc ON rc.pregunta_id = p.id
     WHERE ep.evaluacion_id = $1 ORDER BY ep.orden`,
    [id]
  );
  const options = await query(
    `SELECT o.id, o.pregunta_id, o.etiqueta, o.texto
     FROM opciones o JOIN evaluacion_preguntas ep ON ep.pregunta_id = o.pregunta_id
     WHERE ep.evaluacion_id = $1 ORDER BY o.orden`,
    [id]
  );
  return {
    ...summary({ ...evaluation, preguntas_count: questions.rowCount }),
    questions: questions.rows.map(question => {
      const list = options.rows.filter(option => option.pregunta_id === question.id);
      const correct = list.find(option => option.id === question.respuesta_id);
      return {
        id: question.id,
        enunciado: question.enunciado,
        explicacion: question.explicacion,
        visual: question.visual || '',
        tipo: question.tipo,
        puntos: Number(question.puntos),
        opciones: list.map(option => ({ id: option.id, etiqueta: option.etiqueta, texto: option.texto })),
        respuestaCorrecta: question.tipo === 'NUMERICA' ? question.respuesta_valor : correct?.etiqueta || ''
      };
    })
  };
}

async function studentDetail(id, user) {
  const evaluation = await assertStudentAccess(id, user);
  const questions = await query(
    `SELECT p.id, p.tipo, p.enunciado, p.visual, ep.orden, ep.puntos
     FROM evaluacion_preguntas ep JOIN preguntas p ON p.id = ep.pregunta_id
     WHERE ep.evaluacion_id = $1 ORDER BY ep.orden`,
    [id]
  );
  const options = await query(
    `SELECT o.id, o.pregunta_id, o.etiqueta, o.texto
     FROM opciones o JOIN evaluacion_preguntas ep ON ep.pregunta_id = o.pregunta_id
     WHERE ep.evaluacion_id = $1 ORDER BY o.orden`,
    [id]
  );
  return {
    ...summary({ ...evaluation, preguntas_count: questions.rowCount }),
    questions: questions.rows.map(question => ({
      id: question.id,
      enunciado: question.enunciado,
      visual: question.visual || '',
      tipo: question.tipo,
      puntos: Number(question.puntos),
      opciones: options.rows.filter(option => option.pregunta_id === question.id)
        .map(option => ({ id: option.id, etiqueta: option.etiqueta, texto: option.texto }))
    }))
  };
}

const TEMAS = ['suma', 'resta', 'multiplicacion', 'division'];
/** Un NIVEL es de una operación y no lleva tiempo, fechas ni descripción. */
function levelFields(body, type, current = null) {
  if (type !== 'NIVEL') return null;
  const tema = body.tema === undefined ? current?.tema : body.tema;
  if (!TEMAS.includes(tema)) throw new AppError(400, 'Elige si el nivel es de suma, resta, multiplicación o división');
  return { tema, minutes: 0, opens: null, closes: null, description: '' };
}

function validateDates(body, current = null) {
  const opens = body.aperturaEn === undefined ? current?.apertura_en || null : dateValue(body.aperturaEn, 'Apertura');
  const closes = body.cierreEn === undefined ? current?.cierre_en || null : dateValue(body.cierreEn, 'Cierre');
  if (opens && closes && closes <= opens) throw new AppError(400, 'El cierre debe ser posterior a la apertura');
  const minutes = body.duracionMinutos === undefined ? current?.duracion_minutos || 0 : Number(body.duracionMinutos);
  if (!Number.isInteger(minutes) || minutes < 0 || minutes > 180) throw new AppError(400, 'Duración no válida');
  return { opens, closes, minutes };
}

function router(app) {
  app.get('/api/docente/plantilla', requireMinRole('DOCENTE'), asyncHandler(async (req, res) => {
    const { Document, Packer, Paragraph, TextRun, HeadingLevel } = require('docx');
    const example = [
      'PREGUNTA 1: 2 + 1', 'FRUTA: fresa', 'A) 1', 'B) 2', 'C) 3', 'D) 4', 'RESPUESTA: C', '',
      'PREGUNTA 2: 5 - 2', 'FRUTA: manzana', 'A) 1', 'B) 2', 'C) 3', 'D) 4', 'RESPUESTA: C'
    ];
    const doc = new Document({
      styles: { default: { document: { run: { font: 'Arial', size: 22 } } } },
      sections: [{
        properties: {},
        children: [
          new Paragraph({ text: 'MathQuest · Plantilla de preguntas', heading: HeadingLevel.TITLE, spacing: { after: 240 } }),
          new Paragraph({ text: 'Escribe solo números en cada pregunta. En FRUTA puedes poner fresa, manzana, sandía, naranja, banana o números. Las respuestas son solo números.', spacing: { after: 240 } }),
          ...example.map(line => new Paragraph({
            children: [new TextRun({ text: line, bold: line.startsWith('PREGUNTA') || line.startsWith('RESPUESTA:'), color: line.startsWith('PREGUNTA') ? 'B91C1C' : '111111' })],
            spacing: { after: 80 }
          }))
        ]
      }]
    });
    const buffer = await Packer.toBuffer(doc);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    res.setHeader('Content-Disposition', 'attachment; filename="MathQuest-plantilla.docx"');
    res.send(buffer);
  }));

  app.post('/api/docente/importar', requireMinRole('DOCENTE'), upload.single('archivo'), asyncHandler(async (req, res) => {
    res.json(await extractQuestions(req.file));
  }));

  app.get('/api/docente/evaluaciones', requireMinRole('DOCENTE'), asyncHandler(async (req, res) => {
    const rows = await query(
      `SELECT e.*, c.nombre AS curso_nombre,
         (SELECT COUNT(*) FROM evaluacion_preguntas ep WHERE ep.evaluacion_id = e.id) AS preguntas_count
       FROM evaluaciones e LEFT JOIN cursos c ON c.id = e.curso_id
       WHERE e.eliminado_en IS NULL
         AND ($1 = 'ADMINISTRADOR' OR e.creado_por = $2 OR EXISTS (
           SELECT 1 FROM curso_docentes cd WHERE cd.curso_id = e.curso_id AND cd.usuario_id = $2))
       ORDER BY e.creado_en DESC LIMIT 200`,
      [req.user.role, req.user.id]
    );
    res.json({ evaluations: rows.rows.map(summary) });
  }));

  app.get('/api/docente/evaluaciones/:id', requireMinRole('DOCENTE'), asyncHandler(async (req, res) => {
    res.json({ evaluation: await teacherDetail(req.params.id, req.user) });
  }));

  app.post('/api/docente/evaluaciones', requireMinRole('DOCENTE'), asyncHandler(async (req, res) => {
    const body = req.body || {};
    const title = required(body.titulo, 'Título', 140);
    const type = body.tipo === 'NIVEL' ? 'NIVEL' : 'EXAMEN';
    const courseId = body.cursoId || null;
    if (courseId) await assertCourseAccess(courseId, req.user);
    const questions = validateQuestions(body.preguntas);
    const level = levelFields(body, type);
    const dates = level || validateDates(body);
    const evaluation = await transaction(async client => {
      const inserted = await client.query(
        `INSERT INTO evaluaciones (curso_id, tipo, titulo, descripcion, duracion_minutos, apertura_en, cierre_en, creado_por, tema)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
        [courseId, type, title, level ? '' : optionalText(body.descripcion, 'Descripción', 1000), dates.minutes, dates.opens, dates.closes, req.user.id, level?.tema || null]
      );
      await saveQuestions(client, inserted.rows[0].id, courseId, req.user.id, questions);
      await audit(client, req.user.id, 'CREAR_EVALUACION', 'evaluacion', inserted.rows[0].id, { tipo: type });
      return inserted.rows[0];
    });
    res.status(201).json({ evaluation: await teacherDetail(evaluation.id, req.user) });
  }));

  app.put('/api/docente/evaluaciones/:id', requireMinRole('DOCENTE'), asyncHandler(async (req, res) => {
    const current = await assertAssessmentAccess(req.params.id, req.user);
    if (current.estado !== 'BORRADOR') throw new AppError(409, 'Solo se editan las evaluaciones en borrador');
    const body = req.body || {};
    const questions = validateQuestions(body.preguntas);
    const courseId = body.cursoId === undefined ? current.curso_id : body.cursoId || null;
    const type = body.tipo === undefined ? current.tipo : body.tipo === 'NIVEL' ? 'NIVEL' : 'EXAMEN';
    const level = levelFields(body, type, current);
    const dates = level || validateDates(body, current);
    if (courseId) await assertCourseAccess(courseId, req.user);
    await transaction(async client => {
      await client.query(
        `UPDATE evaluaciones SET curso_id = $2, tipo = $3, titulo = $4, descripcion = $5, duracion_minutos = $6,
           apertura_en = $7, cierre_en = $8, tema = $9, actualizado_en = NOW() WHERE id = $1`,
        [current.id, courseId, type, required(body.titulo, 'Título', 140), level ? '' : optionalText(body.descripcion, 'Descripción', 1000), dates.minutes, dates.opens, dates.closes, level?.tema || null]
      );
      await client.query('DELETE FROM evaluacion_preguntas WHERE evaluacion_id = $1', [current.id]);
      await saveQuestions(client, current.id, courseId, req.user.id, questions);
      await audit(client, req.user.id, 'EDITAR_EVALUACION', 'evaluacion', current.id, { cursoId: courseId, tipo: type });
    });
    res.json({ evaluation: await teacherDetail(current.id, req.user) });
  }));

  app.post('/api/docente/evaluaciones/:id/publicar', requireMinRole('DOCENTE'), asyncHandler(async (req, res) => {
    const evaluation = await assertAssessmentAccess(req.params.id, req.user);
    const count = await query('SELECT COUNT(*) FROM evaluacion_preguntas WHERE evaluacion_id = $1', [evaluation.id]);
    if (!Number(count.rows[0].count)) throw new AppError(400, 'Agrega al menos una pregunta antes de publicar');
    await query("UPDATE evaluaciones SET estado = 'PUBLICADA', publicado_en = NOW(), actualizado_en = NOW() WHERE id = $1", [evaluation.id]);
    await audit(null, req.user.id, 'PUBLICAR_EVALUACION', 'evaluacion', evaluation.id, {});
    res.json({ ok: true });
  }));

  app.post('/api/docente/evaluaciones/:id/archivar', requireMinRole('DOCENTE'), asyncHandler(async (req, res) => {
    const evaluation = await assertAssessmentAccess(req.params.id, req.user);
    await query("UPDATE evaluaciones SET estado = 'ARCHIVADA', actualizado_en = NOW() WHERE id = $1", [evaluation.id]);
    await audit(null, req.user.id, 'ARCHIVAR_EVALUACION', 'evaluacion', evaluation.id, {});
    res.json({ ok: true });
  }));

  app.delete('/api/docente/evaluaciones/:id', requireMinRole('DOCENTE'), asyncHandler(async (req, res) => {
    const evaluation = await assertAssessmentAccess(req.params.id, req.user);
    if (req.body?.confirmacion !== 'ELIMINAR') throw new AppError(400, 'Falta la confirmación de eliminación');
    await query('UPDATE evaluaciones SET eliminado_en = NOW() WHERE id = $1', [evaluation.id]);
    await audit(null, req.user.id, 'ELIMINAR_EVALUACION', 'evaluacion', evaluation.id, {});
    res.json({ ok: true });
  }));

  app.get('/api/docente/banco-preguntas', requireMinRole('DOCENTE'), asyncHandler(async (req, res) => {
    const rows = await query(
      `SELECT p.id, p.enunciado, p.tipo, p.explicacion, p.visual, c.nombre AS curso_nombre,
              rc.opcion_id, rc.valor AS respuesta_valor
       FROM preguntas p LEFT JOIN cursos c ON c.id = p.curso_id
       LEFT JOIN respuestas_correctas rc ON rc.pregunta_id = p.id
       WHERE p.eliminado_en IS NULL AND (p.creado_por = $1 OR EXISTS (
         SELECT 1 FROM curso_docentes cd WHERE cd.curso_id = p.curso_id AND cd.usuario_id = $1))
       ORDER BY p.creado_en DESC LIMIT 200`,
      [req.user.id]
    );
    res.json({ questions: rows.rows });
  }));

  app.post('/api/docente/evaluaciones/:id/duplicar', requireMinRole('DOCENTE'), asyncHandler(async (req, res) => {
    const source = await teacherDetail(req.params.id, req.user);
    const targetCourseId = req.body?.cursoId || null;
    if (targetCourseId) await assertCourseAccess(targetCourseId, req.user);
    const copy = await transaction(async client => {
      const inserted = await client.query(
        `INSERT INTO evaluaciones (curso_id, tipo, titulo, descripcion, duracion_minutos, creado_por, duplicado_de, tema)
         VALUES ($1, $2, $3, $4, 0, $5, $6, $7) RETURNING *`,
        [targetCourseId, source.type, `Copia de ${source.title}`.slice(0, 140), source.description, req.user.id, source.id, source.topic || null]
      );
      await saveQuestions(client, inserted.rows[0].id, targetCourseId, req.user.id, validateQuestions(source.questions));
      await audit(client, req.user.id, 'DUPLICAR_EVALUACION', 'evaluacion', inserted.rows[0].id, { origen: source.id });
      return inserted.rows[0];
    });
    res.status(201).json({ evaluation: await teacherDetail(copy.id, req.user) });
  }));

  app.get('/api/docente/banco-preguntas/:id', requireMinRole('DOCENTE'), asyncHandler(async (req, res) => {
    const found = await query(
      `SELECT p.* FROM preguntas p WHERE p.id = $1 AND p.eliminado_en IS NULL
         AND ($2 = 'ADMINISTRADOR' OR p.creado_por = $3 OR EXISTS (
           SELECT 1 FROM curso_docentes cd WHERE cd.curso_id = p.curso_id AND cd.usuario_id = $3))`,
      [req.params.id, req.user.role, req.user.id]
    );
    if (!found.rows[0]) throw new AppError(403, 'Pregunta no disponible');
    const question = found.rows[0];
    const options = await query('SELECT id, etiqueta, texto FROM opciones WHERE pregunta_id = $1 ORDER BY orden', [question.id]);
    const correct = await query('SELECT opcion_id, valor FROM respuestas_correctas WHERE pregunta_id = $1', [question.id]);
    res.json({
      question: {
        id: question.id,
        enunciado: question.enunciado,
        explicacion: question.explicacion,
        visual: question.visual || '',
        tipo: question.tipo,
        opciones: options.rows,
        respuestaCorrecta: question.tipo === 'NUMERICA'
          ? correct.rows[0]?.valor
          : options.rows.find(option => option.id === correct.rows[0]?.opcion_id)?.etiqueta || ''
      }
    });
  }));

  app.post('/api/docente/evaluaciones/:id/preguntas', requireMinRole('DOCENTE'), asyncHandler(async (req, res) => {
    const evaluation = await assertAssessmentAccess(req.params.id, req.user);
    if (evaluation.estado !== 'BORRADOR') throw new AppError(409, 'La evaluación ya no es un borrador');
    const source = await query(
      `SELECT p.* FROM preguntas p WHERE p.id = $1 AND p.eliminado_en IS NULL
         AND ($2 = 'ADMINISTRADOR' OR p.creado_por = $3 OR EXISTS (
           SELECT 1 FROM curso_docentes cd WHERE cd.curso_id = p.curso_id AND cd.usuario_id = $3))`,
      [req.body?.preguntaId, req.user.role, req.user.id]
    );
    if (!source.rows[0]) throw new AppError(403, 'Pregunta no disponible');
    const question = source.rows[0];
    const options = await query('SELECT etiqueta, texto FROM opciones WHERE pregunta_id = $1 ORDER BY orden', [question.id]);
    const correct = await query('SELECT opcion_id, valor FROM respuestas_correctas WHERE pregunta_id = $1', [question.id]);
    const answer = question.tipo === 'NUMERICA'
      ? correct.rows[0]?.valor
      : (await query('SELECT etiqueta FROM opciones WHERE id = $1', [correct.rows[0]?.opcion_id])).rows[0]?.etiqueta;
    await transaction(async client => {
      const order = await client.query('SELECT COALESCE(MAX(orden), 0) + 1 AS next FROM evaluacion_preguntas WHERE evaluacion_id = $1', [evaluation.id]);
      await saveQuestions(client, evaluation.id, evaluation.curso_id, req.user.id, [{
        enunciado: question.enunciado,
        explicacion: question.explicacion,
        visual: question.visual || '',
        tipo: question.tipo,
        puntos: 1,
        opciones: options.rows,
        respuesta: answer
      }], Number(order.rows[0].next));
      await audit(client, req.user.id, 'REUTILIZAR_PREGUNTA', 'evaluacion', evaluation.id, { pregunta: question.id });
    });
    res.json({ evaluation: await teacherDetail(evaluation.id, req.user) });
  }));

  app.get('/api/estudiante/evaluaciones', requireAuth, asyncHandler(async (req, res) => {
    const rows = await query(
      `SELECT e.*, c.nombre AS curso_nombre,
         (SELECT COUNT(*) FROM evaluacion_preguntas ep WHERE ep.evaluacion_id = e.id) AS preguntas_count
       FROM evaluaciones e LEFT JOIN cursos c ON c.id = e.curso_id
       WHERE e.eliminado_en IS NULL AND e.estado = 'PUBLICADA'
         AND (e.apertura_en IS NULL OR e.apertura_en <= NOW())
         AND (e.cierre_en IS NULL OR e.cierre_en > NOW())
         AND (e.curso_id IS NULL OR EXISTS (
           SELECT 1 FROM matriculas m WHERE m.curso_id = e.curso_id AND m.estudiante_id = $1 AND m.estado = 'ACTIVA'))
       ORDER BY e.publicado_en DESC LIMIT 100`,
      [req.user.id]
    );
    res.json({ evaluations: rows.rows.map(summary) });
  }));

  app.get('/api/estudiante/evaluaciones/:id', requireAuth, asyncHandler(async (req, res) => {
    res.json({ evaluation: await studentDetail(req.params.id, req.user) });
  }));

  app.post('/api/estudiante/evaluaciones/:id/intentos', requireAuth, asyncHandler(async (req, res) => {
    const evaluation = await assertStudentAccess(req.params.id, req.user);
    const existing = await query(
      "SELECT * FROM intentos WHERE evaluacion_id = $1 AND estudiante_id = $2 AND estado = 'EN_CURSO' ORDER BY iniciado_en DESC LIMIT 1",
      [evaluation.id, req.user.id]
    );
    const attempt = existing.rows[0] || (await query(
      'INSERT INTO intentos (estudiante_id, evaluacion_id, curso_id) VALUES ($1, $2, $3) RETURNING *',
      [req.user.id, evaluation.id, evaluation.curso_id]
    )).rows[0];
    res.json({ intentoId: attempt.id, startedAt: attempt.iniciado_en, evaluation: await studentDetail(evaluation.id, req.user) });
  }));

  app.post('/api/estudiante/intentos/:id/entregar', requireAuth, asyncHandler(async (req, res) => {
    const answers = req.body?.respuestas;
    if (!Array.isArray(answers) || answers.length > 200) throw new AppError(400, 'Respuestas no válidas');
    const result = await transaction(async client => {
      const attemptResult = await client.query(
        `SELECT i.*, e.cierre_en, e.duracion_minutos, e.creado_por FROM intentos i
         JOIN evaluaciones e ON e.id = i.evaluacion_id
         WHERE i.id = $1 AND i.estudiante_id = $2 FOR UPDATE OF i`,
        [req.params.id, req.user.id]
      );
      const attempt = attemptResult.rows[0];
      if (!attempt) throw new AppError(404, 'Intento no encontrado');
      if (attempt.estado === 'ENTREGADO') throw new AppError(409, 'Esta prueba ya fue entregada');
      const access = await client.query(
        `SELECT e.id FROM evaluaciones e
         WHERE e.id = $1 AND e.eliminado_en IS NULL AND e.estado = 'PUBLICADA'
           AND (e.apertura_en IS NULL OR e.apertura_en <= NOW())
           AND (e.cierre_en IS NULL OR e.cierre_en > NOW())
           AND (e.curso_id IS NULL OR EXISTS (
             SELECT 1 FROM matriculas m WHERE m.curso_id = e.curso_id AND m.estudiante_id = $2 AND m.estado = 'ACTIVA'
           ))`,
        [attempt.evaluacion_id, req.user.id]
      );
      if (!access.rowCount) throw new AppError(409, 'La evaluación ya no está disponible para ti');
      const durationDeadline = attempt.duracion_minutos > 0
        ? new Date(attempt.iniciado_en.getTime() + attempt.duracion_minutos * 60000)
        : null;
      const deadline = [attempt.cierre_en, durationDeadline].filter(Boolean).sort((a, b) => new Date(a) - new Date(b))[0];
      if (deadline && new Date() > new Date(deadline.getTime() + 10000)) throw new AppError(409, 'El tiempo de la prueba terminó');
      const questions = await client.query(
        `SELECT ep.pregunta_id, ep.puntos, p.tipo, rc.opcion_id, rc.valor
         FROM evaluacion_preguntas ep JOIN preguntas p ON p.id = ep.pregunta_id
         JOIN respuestas_correctas rc ON rc.pregunta_id = p.id
         WHERE ep.evaluacion_id = $1`,
        [attempt.evaluacion_id]
      );
      const answerMap = new Map();
      for (const answer of answers) {
        if (!answer || typeof answer !== 'object' || typeof answer.preguntaId !== 'string') throw new AppError(400, 'Respuestas no válidas');
        if (answerMap.has(answer.preguntaId)) throw new AppError(400, 'Hay respuestas duplicadas');
        answerMap.set(answer.preguntaId, answer);
      }
      let score = 0;
      let total = 0;
      let correct = 0;
      for (const question of questions.rows) {
        total += Number(question.puntos);
        const answer = answerMap.get(question.pregunta_id) || {};
        let isCorrect = false;
        let optionId = null;
        let value = '';
        if (question.tipo === 'NUMERICA') {
          value = String(answer.respuesta ?? '').trim().slice(0, 120);
          isCorrect = value.toLocaleLowerCase('es') === String(question.valor).trim().toLocaleLowerCase('es');
        } else {
          optionId = answer.opcionId || null;
          if (optionId) {
            const valid = await client.query('SELECT 1 FROM opciones WHERE id = $1 AND pregunta_id = $2', [optionId, question.pregunta_id]);
            if (!valid.rowCount) throw new AppError(400, 'Una opción no pertenece a la pregunta');
          }
          isCorrect = optionId === question.opcion_id;
        }
        if (isCorrect) { score += Number(question.puntos); correct++; }
        await client.query(
          `INSERT INTO intento_respuestas (intento_id, pregunta_id, opcion_id, respuesta, es_correcta, puntos_obtenidos)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [attempt.id, question.pregunta_id, optionId, value, isCorrect, isCorrect ? question.puntos : 0]
        );
      }
      const percentage = total ? Math.round(score / total * 10000) / 100 : 0;
      await client.query(
        `UPDATE intentos SET estado = 'ENTREGADO', puntaje = $2, total_puntos = $3, porcentaje = $4, entregado_en = NOW() WHERE id = $1`,
        [attempt.id, score, total, percentage]
      );
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`${req.user.id}:${attempt.evaluacion_id}`]);
      const previous = await client.query(
        'SELECT id FROM calificaciones WHERE estudiante_id = $1 AND evaluacion_id = $2 AND eliminado_en IS NULL',
        [req.user.id, attempt.evaluacion_id]
      );
      const firstCompletion = !(await client.query(
        'SELECT 1 FROM calificaciones WHERE estudiante_id = $1 AND evaluacion_id = $2 LIMIT 1',
        [req.user.id, attempt.evaluacion_id]
      )).rowCount;
      if (previous.rows[0]) {
        await client.query(
          'UPDATE calificaciones SET intento_id = $2, puntaje = $3, total_puntos = $4, porcentaje = $5, actualizado_en = NOW(), aviso_borrado_en = NULL WHERE id = $1',
          [previous.rows[0].id, attempt.id, score, total, percentage]
        );
      } else {
        await client.query(
          `INSERT INTO calificaciones (estudiante_id, evaluacion_id, curso_id, intento_id, puntaje, total_puntos, porcentaje)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [req.user.id, attempt.evaluacion_id, attempt.curso_id, attempt.id, score, total, percentage]
        );
        if (firstCompletion) {
          const recipients = attempt.curso_id
            ? await client.query('SELECT usuario_id FROM curso_docentes WHERE curso_id = $1', [attempt.curso_id])
            : { rows: [{ usuario_id: attempt.creado_por }] };
          const evaluation = await client.query('SELECT titulo FROM evaluaciones WHERE id = $1', [attempt.evaluacion_id]);
          for (const recipient of recipients.rows) {
            await client.query(
              `INSERT INTO notificaciones (usuario_id, tipo, titulo, mensaje, evaluacion_id)
               VALUES ($1, 'PRIMER_COMPLETO', $2, $3, $4)`,
              [recipient.usuario_id, 'Primera evaluación completada', `${req.user.nombres} ${req.user.apellidos} completó “${evaluation.rows[0].titulo}” con ${percentage}%.`, attempt.evaluacion_id]
            );
          }
        }
      }
      return { correct, total: questions.rowCount, score, totalPoints: total, percentage, grade: Math.round(percentage) / 10 };
    });
    res.json({ result });
  }));

  app.get('/api/estudiante/mis-notas', requireAuth, asyncHandler(async (req, res) => {
    const rows = await query(
      `SELECT ca.*, e.titulo, e.tipo, c.nombre AS curso_nombre
       FROM calificaciones ca JOIN evaluaciones e ON e.id = ca.evaluacion_id
       LEFT JOIN cursos c ON c.id = ca.curso_id
       WHERE ca.estudiante_id = $1 AND ca.eliminado_en IS NULL ORDER BY ca.actualizado_en DESC`,
      [req.user.id]
    );
    res.json({ grades: rows.rows });
  }));
}

module.exports = { router, summary, teacherDetail, studentDetail, validateQuestions };
