const { Pool } = require('pg');
const config = require('./config');
const { withRetry, isReadOnlySql } = require('./retry');

const pool = new Pool({
  connectionString: config.databaseUrl,
  ssl: config.dbSsl ? { rejectUnauthorized: true } : false,
  max: config.dbPoolMax,
  keepAlive: true,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
  statement_timeout: 15000
});

pool.on('error', (error) => console.error('Error inesperado de PostgreSQL:', error.code || error.name));

async function query(text, params = []) {
  // Una lectura que falla por un corte de red pasajero se reintenta; las escrituras no.
  if (isReadOnlySql(text)) return withRetry(() => pool.query(text, params));
  return pool.query(text, params);
}

async function transaction(callback) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

module.exports = { pool, query, transaction };
