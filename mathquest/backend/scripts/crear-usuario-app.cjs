'use strict';
// Crea un usuario de PostgreSQL "mathquest_app" con permisos SOLO de lectura/escritura de datos
// (sin poder borrar tablas ni crear nada). Recomendado en producción.
// Necesita DATABASE_URL de un usuario con permisos de administración (el actual de .env).
// La contraseña nueva se pide oculta y se guarda solo en backend/.env.app (archivo ignorado por git).
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const { Pool } = require('pg');

const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
function askHidden(q) {
  return new Promise(res => {
    const w = rl._writeToOutput; rl._writeToOutput = () => {};
    rl.question(q, a => { rl._writeToOutput = w; process.stdout.write('\n'); res(a); });
  });
}

(async () => {
  if (!process.stdin.isTTY) throw new Error('Ejecuta este script desde una terminal interactiva');
  const pass = await askHidden('Contraseña nueva para el usuario mathquest_app (mín. 16, no se mostrará): ');
  const again = await askHidden('Repítela: ');
  rl.close();
  if (pass.length < 16) throw new Error('Debe tener al menos 16 caracteres');
  if (pass !== again) throw new Error('No coinciden');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: true } : false });
  const db = (await pool.query('SELECT current_database() AS d')).rows[0].d;
  const lit = pass.replace(/'/g, "''");
  const exists = (await pool.query("SELECT 1 FROM pg_roles WHERE rolname = 'mathquest_app'")).rowCount;
  await pool.query(`${exists ? 'ALTER' : 'CREATE'} ROLE mathquest_app LOGIN PASSWORD '${lit}' NOSUPERUSER NOCREATEDB NOCREATEROLE`);
  await pool.query(`GRANT CONNECT ON DATABASE "${db.replace(/"/g, '""')}" TO mathquest_app`);
  await pool.query('GRANT USAGE ON SCHEMA public TO mathquest_app');
  await pool.query('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO mathquest_app');
  await pool.query('GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO mathquest_app');
  await pool.query('ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO mathquest_app');
  await pool.end();
  const u = new URL(process.env.DATABASE_URL);
  u.username = 'mathquest_app'; u.password = pass;
  fs.writeFileSync(path.join(__dirname, '..', '.env.app'), `# Pega esta línea en .env (reemplaza DATABASE_URL) y pon AUTO_MIGRATE=false\nDATABASE_URL=${u.toString()}\n`, { mode: 0o600 });
  console.log('Usuario mathquest_app creado. La línea nueva de DATABASE_URL quedó en backend/.env.app.');
  console.log('Cópiala a .env, borra .env.app y pon AUTO_MIGRATE=false (este usuario no puede cambiar tablas).');
  console.log('Para actualizar tablas en el futuro, usa el usuario administrador un momento (npm run migrate).');
})().catch(e => { console.error(e.message); process.exit(1); });
