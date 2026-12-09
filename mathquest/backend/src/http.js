class AppError extends Error {
  constructor(status, message, code = 'ERROR', details = null) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function asyncHandler(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

function required(value, name, max = 200) {
  if (typeof value !== 'string' || !value.trim()) throw new AppError(400, `${name} es obligatorio`);
  if (value.length > max) throw new AppError(400, `${name} es demasiado largo`);
  return value.trim();
}

function optionalText(value, name, max = 2000) {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw new AppError(400, `${name} no es válido`);
  if (value.length > max) throw new AppError(400, `${name} es demasiado largo`);
  return value.trim();
}

function boolean(value, name) {
  if (typeof value !== 'boolean') throw new AppError(400, `${name} debe ser verdadero o falso`);
  return value;
}

function dateValue(value, name, optional = true) {
  if ((value === undefined || value === null || value === '') && optional) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new AppError(400, `${name} no es una fecha válida`);
  return date;
}

function normalizeEmail(value) {
  const email = required(value, 'El correo', 254).toLowerCase();
  return email;
}

function publicError(error) {
  if (error instanceof AppError) return { error: error.message, code: error.code, ...(error.details ? { details: error.details } : {}) };
  if (error.code === '23505') return { error: 'Ya existe un registro con esos datos', code: 'DUPLICADO' };
  if (error.code === '23503') return { error: 'No se encontró un registro relacionado', code: 'NO_ENCONTRADO' };
  if (error.code === '23514') return { error: 'Los datos no cumplen una regla de seguridad', code: 'DATOS_INVALIDOS' };
  return { error: 'No se pudo completar la operación', code: 'INTERNO' };
}

module.exports = {
  AppError, asyncHandler, required, optionalText, boolean, dateValue,
  normalizeEmail, publicError
};
