const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const config = require('./config');
const { AppError } = require('./http');

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

function hashPassword(password) {
  return bcrypt.hash(password, config.bcryptRounds);
}

function verifyPassword(password, hash) {
  return bcrypt.compare(password, hash);
}

function passwordProblem(password, elevated) {
  if (typeof password !== 'string') return 'La contraseña es obligatoria';
  const bytes = Buffer.byteLength(password, 'utf8');
  if (bytes > 72) return 'La contraseña no puede superar 72 bytes';
  if (elevated) {
    if (password.length < 12) return 'Docentes y administradores necesitan al menos 12 caracteres';
  } else if (password.length < 4) {
    return 'La clave del estudiante debe tener al menos 4 caracteres';
  }
  if (/[\u0000-\u001f\u007f]/.test(password)) return 'La contraseña no puede contener caracteres de control';
  return null;
}

function csrfToken() {
  const nonce = randomToken(32);
  const signature = crypto.createHmac('sha256', config.csrfSecret).update(nonce).digest('base64url');
  return `${nonce}.${signature}`;
}

function validCsrf(token) {
  if (typeof token !== 'string' || token.length > 200) return false;
  const [nonce, signature] = token.split('.');
  if (!nonce || !signature) return false;
  const expected = crypto.createHmac('sha256', config.csrfSecret).update(nonce).digest('base64url');
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(b);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function temporaryPassword() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(10);
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join('');
}

function courseCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(5);
  return `MATE-${Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join('')}`;
}

module.exports = {
  sha256, randomToken, hashPassword, verifyPassword, passwordProblem,
  csrfToken, validCsrf, safeEqual, temporaryPassword, courseCode
};
