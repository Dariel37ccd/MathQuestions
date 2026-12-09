'use strict';
// Reintentos para fallos de red pasajeros con la base en la nube (arranque en frío, cortes breves).

const TRANSIENT_CODES = new Set(['ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'EPIPE', 'ENOTFOUND', 'EAI_AGAIN',
  '57P01', '57P02', '57P03', '08000', '08003', '08006', '08001', '08004']);

function isTransient(error) {
  if (!error) return false;
  if (TRANSIENT_CODES.has(error.code)) return true;
  return /connection terminated|timeout expired|Connection terminated unexpectedly|server closed the connection/i.test(error.message || '');
}

// Solo las lecturas (SELECT/WITH) se reintentan solas: repetir una escritura podría duplicarla.
function isReadOnlySql(text) {
  return /^\s*(select|with)\b/i.test(String(text)) && !/\b(insert|update|delete)\b/i.test(String(text));
}

async function withRetry(fn, { retries = 2, delayMs = 400, sleep = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  let attempt = 0;
  for (;;) {
    try { return await fn(); }
    catch (error) {
      if (attempt >= retries || !isTransient(error)) throw error;
      attempt += 1;
      await sleep(delayMs * attempt);
    }
  }
}

module.exports = { isTransient, isReadOnlySql, withRetry };
