const mammoth = require('mammoth');
const pdfParse = require('pdf-parse');
const { AppError } = require('./http');

function parseQuestionText(text) {
  const normalized = String(text || '').replace(/\r/g, '').replace(/^\uFEFF/, '');
  const starts = [...normalized.matchAll(/^\s*(?:PREGUNTA\s*\d*\s*:?)\s*/gim)];
  if (!starts.length) throw new AppError(400, 'No se encontraron preguntas. Usa la plantilla descargable');
  const questions = [];
  const errors = [];

  for (let index = 0; index < starts.length; index++) {
    const block = normalized.slice(starts[index].index + starts[index][0].length, starts[index + 1]?.index);
    const lines = block.split('\n');
    const questionLines = [];
    const options = new Map();
    const warnings = [];
    let answer = '';
    let explanation = '';
    let mode = 'question';

    for (const raw of lines) {
      const line = raw.trim();
      if (!line) continue;
      const option = line.match(/^([A-D])\s*[\)\.:\-]\s*(.+)$/i);
      const answerLine = line.match(/^(?:RESPUESTA\s*CORRECTA|RESPUESTA|CORRECTA)\s*:\s*(.+)$/i);
      const explanationLine = line.match(/^(?:EXPLICACION|EXPLICACIÓN)\s*:\s*(.+)$/i);
      if (option) {
        mode = 'options';
        const label = option[1].toUpperCase();
        if (options.has(label)) errors.push(`Pregunta ${index + 1}: la opción ${label} está repetida`);
        options.set(label, option[2].trim());
      } else if (answerLine) {
        mode = 'answer';
        const match = answerLine[1].trim().match(/^([A-D])(?:\b|[\)\.:\-])/i);
        answer = match ? match[1].toUpperCase() : '';
        if (!answer) errors.push(`Pregunta ${index + 1}: RESPUESTA debe ser A, B, C o D`);
      } else if (explanationLine) {
        mode = 'explanation';
        explanation = explanationLine[1].trim();
      } else if (mode === 'question') questionLines.push(line);
      else if (mode === 'explanation') explanation += ` ${line}`;
      else warnings.push(`Pregunta ${index + 1}: revisa la línea “${line.slice(0, 60)}”`);
    }

    if (!questionLines.length) errors.push(`Pregunta ${index + 1}: falta el enunciado`);
    for (const label of ['A', 'B', 'C', 'D']) {
      if (!options.has(label)) errors.push(`Pregunta ${index + 1}: falta la opción ${label}`);
    }
    if (!answer) errors.push(`Pregunta ${index + 1}: falta la respuesta indicada`);
    questions.push({
      numero: index + 1,
      enunciado: questionLines.join(' ').trim(),
      explicacion: explanation.trim(),
      opciones: ['A', 'B', 'C', 'D'].map(label => ({ etiqueta: label, texto: options.get(label) || '' })),
      respuestaCorrecta: answer,
      puntos: 1,
      warnings
    });
  }

  if (questions.length > 200) errors.push('El máximo es de 200 preguntas por archivo');
  if (errors.length) {
    throw new AppError(422, 'El archivo necesita correcciones', 'IMPORTE_INVALIDO', { errors, questions });
  }
  return { questions, warnings: questions.flatMap(q => q.warnings) };
}

async function extractQuestions(file) {
  if (!file) throw new AppError(400, 'Adjunta un archivo .docx o .pdf');
  const name = String(file.originalname || '').toLowerCase();
  if (name.endsWith('.docx')) {
    const result = await mammoth.extractRawText({ buffer: file.buffer });
    return { ...parseQuestionText(result.value), format: 'DOCX', warning: '' };
  }
  if (name.endsWith('.pdf')) {
    const result = await pdfParse(file.buffer);
    const text = String(result.text || '').trim();
    if (text.replace(/\s/g, '').length < 30) {
      throw new AppError(422, 'El PDF parece escaneado o no tiene texto seleccionable. Usa DOCX o conviértelo con OCR y revisa el resultado', 'PDF_SIN_TEXTO');
    }
    return {
      ...parseQuestionText(text),
      format: 'PDF',
      warning: 'Los PDF con fórmulas, tablas o escaneos pueden requerir ajuste manual. Revisa la vista previa antes de publicar.'
    };
  }
  throw new AppError(400, 'Solo se aceptan archivos .docx y .pdf');
}

module.exports = { extractQuestions, parseQuestionText };
