const mammoth = require('mammoth');
const pdfParse = require('pdf-parse');
const { AppError } = require('./http');

const FRUIT_EMOJI = { '🍓': 'fresa', '🍎': 'manzana', '🍏': 'manzana', '🍉': 'sandia', '🍊': 'naranja', '🍌': 'banana' };
const FRUIT_WORDS = [
  ['fresa', /fresa/], ['manzana', /manzana/], ['sandia', /sandia/], ['naranja', /naranja/], ['banana', /banana|platano/], ['NUMEROS', /numero/]
];

function plain(text) {
  return String(text).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

/** Cuenta los dibujos (emojis) seguidos: "⭐ ⭐ + ⭐" -> "2 + 1". */
function emojiLineToNumbers(line) {
  const out = [];
  let run = 0, kind = '', mixed = false;
  const flush = () => { if (run) { out.push(String(run)); run = 0; } };
  for (const token of line.split(/\s+/).filter(Boolean)) {
    const pics = token.match(/\p{Extended_Pictographic}/gu);
    if (pics && token.replace(/\p{Extended_Pictographic}|\uFE0F|\u200D/gu, '') === '') {
      // Solo se cuentan dibujos iguales (🍓🍓🍓); figuras distintas no son una operación con números.
      if (new Set(pics).size > 1 || (kind && kind !== pics[0])) mixed = true;
      kind = pics[0]; run += pics.length;
    } else { flush(); kind = ''; out.push(token); }
  }
  flush();
  return mixed ? '' : out.join(' ');
}

function splitBlocks(normalized) {
  const marks = [...normalized.matchAll(/^\s*PREGUNTA\s*\d*\s*[:.\-)]?\s*/gim)];
  if (marks.length) {
    return marks.map((m, i) => normalized.slice(m.index + m[0].length, marks[i + 1]?.index));
  }
  // Sin la palabra PREGUNTA: cada bloque termina en su línea "Respuesta: …".
  const blocks = [];
  let current = [];
  for (const raw of normalized.split('\n')) {
    current.push(raw);
    if (/^\s*(?:RESPUESTA\s*CORRECTA|RESPUESTA|CORRECTA)\s*:/i.test(raw)) { blocks.push(current.join('\n')); current = []; }
  }
  return blocks.filter(b => b.trim());
}

function parseQuestionText(text) {
  const normalized = String(text || '').replace(/\r/g, '').replace(/^\uFEFF/, '');
  const blocks = splitBlocks(normalized);
  if (!blocks.length) {
    throw new AppError(400, 'No encontré preguntas. Cada una debe tener números (por ejemplo 2 + 1), las opciones A) B) C) D) y la línea RESPUESTA: C. Mira la pestaña “Cómo debe verse”.');
  }
  const questions = [];
  const errors = [];

  blocks.forEach((block, index) => {
    const n = index + 1;
    const questionLines = [];
    const options = new Map();
    const warnings = [];
    let answer = '';
    let fruit = '';
    let seenEmoji = '';
    let mode = 'question';
    let first = true;

    for (const raw of block.split('\n')) {
      let line = raw.trim();
      if (!line) continue;
      if (first && mode === 'question') line = line.replace(/^\d+\s*[.)\-:]\s*/, '');
      first = false;
      const option = line.match(/^([A-D])\s*[)\.:\-]\s*(.+)$/i);
      const answerLine = line.match(/^(?:RESPUESTA\s*CORRECTA|RESPUESTA|CORRECTA)\s*:\s*(.+)$/i);
      const fruitLine = line.match(/^(?:FRUTA|FRUTAS|HACER\s*CON|USAR)\s*:\s*(.+)$/i);
      const explanationLine = line.match(/^(?:EXPLICACION|EXPLICACIÓN)\s*:/i);
      if (option) {
        mode = 'options';
        const label = option[1].toUpperCase();
        if (options.has(label)) errors.push(`Pregunta ${n}: la opción ${label} está repetida`);
        const digits = option[2].match(/-?\d+/);
        if (!digits) errors.push(`Pregunta ${n}: la opción ${label} debe ser un número`);
        else options.set(label, String(Number(digits[0])));
      } else if (answerLine) {
        mode = 'answer';
        const match = answerLine[1].trim().match(/^([A-D])(?![A-Za-z])/i);
        answer = match ? match[1].toUpperCase() : '';
        if (!answer) errors.push(`Pregunta ${n}: RESPUESTA debe ser A, B, C o D`);
      } else if (fruitLine) {
        const word = plain(fruitLine[1]);
        const found = FRUIT_WORDS.find(([, re]) => re.test(word));
        if (found) fruit = found[0];
        else warnings.push(`Pregunta ${n}: no conozco la fruta “${fruitLine[1].trim()}”. Usa fresa, manzana, sandía, naranja o banana`);
      } else if (explanationLine) {
        mode = 'explanation'; // la explicación ya no se usa
      } else if (mode === 'question') {
        for (const pic of line.match(/\p{Extended_Pictographic}/gu) || []) if (FRUIT_EMOJI[pic] && !seenEmoji) seenEmoji = FRUIT_EMOJI[pic];
        const converted = emojiLineToNumbers(line).replace(/[=?¿]+\s*$/g, '').replace(/^[¿]+/, '').trim();
        if (/^[\d\s+\-−×÷xX*/:]+$/.test(converted) && /\d/.test(converted)) questionLines.push(converted);
        else warnings.push(`Pregunta ${n}: ignoré la línea “${line.slice(0, 50)}” (solo se usan números)`);
      } else if (mode !== 'explanation') {
        warnings.push(`Pregunta ${n}: revisa la línea “${line.slice(0, 60)}”`);
      }
    }

    if (!questionLines.length) errors.push(`Pregunta ${n}: no encontré una operación con números (por ejemplo 2 + 1). Las preguntas de figuras o de texto no se pueden importar: quítala o escríbela con números`);
    for (const label of ['A', 'B', 'C', 'D']) {
      if (!options.has(label)) errors.push(`Pregunta ${n}: falta la opción ${label}`);
    }
    if (!answer) errors.push(`Pregunta ${n}: falta la línea RESPUESTA: A, B, C o D`);
    questions.push({
      numero: n,
      enunciado: questionLines.join(' ').trim(),
      visual: fruit || seenEmoji || 'NUMEROS',
      opciones: ['A', 'B', 'C', 'D'].map(label => ({ etiqueta: label, texto: options.get(label) || '' })),
      respuestaCorrecta: answer,
      puntos: 1,
      warnings
    });
  });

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
