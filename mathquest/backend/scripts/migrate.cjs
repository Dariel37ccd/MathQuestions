'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { pool } = require('../src/db');

async function main() {
  const file = path.join(__dirname, '..', 'sql', '01_esquema.sql');
  const sql = fs.readFileSync(file, 'utf8');
  await pool.query(sql);
  console.log('Esquema de MathQuest aplicado correctamente.');
}

main()
  .catch((error) => { console.error('No se pudo aplicar el esquema:', error.message); process.exitCode = 1; })
  .finally(() => pool.end());
