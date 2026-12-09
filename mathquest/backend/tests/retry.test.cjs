'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { withRetry, isTransient, isReadOnlySql } = require('../src/retry');

const noSleep = { sleep: async () => {} };

test('reintenta un corte de red pasajero y luego funciona', async () => {
  let calls = 0;
  const result = await withRetry(async () => { calls++; if (calls < 3) { const e = new Error('x'); e.code = 'ECONNRESET'; throw e; } return 'ok'; }, { retries: 2, ...noSleep });
  assert.equal(result, 'ok'); assert.equal(calls, 3);
});

test('no reintenta errores que no son de red (por ejemplo, SQL inválido)', async () => {
  let calls = 0;
  await assert.rejects(withRetry(async () => { calls++; const e = new Error('sintaxis'); e.code = '42601'; throw e; }, { retries: 2, ...noSleep }));
  assert.equal(calls, 1);
});

test('se rinde después de los reintentos permitidos', async () => {
  let calls = 0;
  await assert.rejects(withRetry(async () => { calls++; throw new Error('Connection terminated unexpectedly'); }, { retries: 2, ...noSleep }));
  assert.equal(calls, 3);
});

test('solo las lecturas se reintentan solas', () => {
  assert.equal(isReadOnlySql('SELECT 1'), true);
  assert.equal(isReadOnlySql('WITH x AS (SELECT 1) SELECT * FROM x'), true);
  assert.equal(isReadOnlySql('INSERT INTO t VALUES (1)'), false);
  assert.equal(isReadOnlySql('WITH x AS (DELETE FROM t RETURNING *) SELECT * FROM x'), false);
  assert.equal(isTransient({ code: '57P01' }), true);
});
