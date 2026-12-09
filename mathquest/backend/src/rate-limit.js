const { rateLimit } = require('express-rate-limit');

const general = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 600,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Demasiadas solicitudes. Espera unos minutos.' }
});

const login = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 12,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => `${req.ip}:${String(req.body?.email || '').toLowerCase()}`,
  message: { error: 'Demasiados intentos. Espera 15 minutos.' }
});

const registration = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 8,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Demasiados registros desde este equipo. Inténtalo más tarde.' }
});

const imports = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Demasiadas importaciones. Inténtalo más tarde.' }
});

// Freno a adivinar la clave de un curso: 15 intentos por cuenta cada 15 minutos.
const joinCourse = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 15,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => `${req.user?.id || req.ip}`,
  message: { error: 'Demasiados intentos con la clave del curso. Espera unos minutos.' }
});

// Primera configuración del administrador: 10 intentos por hora y por IP.
const setup = rateLimit({
  windowMs: 60 * 60 * 1000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false,
  message: { error: 'Demasiados intentos. Espera una hora.' }
});

module.exports = { general, login, registration, imports, joinCourse, setup };
