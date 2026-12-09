'use strict';
/**
 * Configuración local guiada (para probar en tu computador).
 * Pregunta los datos de PostgreSQL (la clave se escribe sin mostrarse), crea la base si no existe
 * y genera backend/.env con secretos aleatorios. No escribe ninguna contraseña de administrador:
 * esa la creas tú justo después, con setup-admin.cjs (se guarda solo cifrada).
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const readline = require('node:readline');
const { Client } = require('pg');

const envPath = path.join(__dirname, '..', '.env');
const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });

function ask(question, { def = '', hidden = false } = {}) {
  return new Promise(resolve => {
    const suffix = def ? ` [${def}]` : '';
    if (hidden) {
      rl._writeToOutput = (s) => { if (s.includes(question)) process.stdout.write(s); else if (/[\r\n]/.test(s)) process.stdout.write(s); };
    }
    rl.question(`${question}${suffix}: `, answer => {
      if (hidden) rl._writeToOutput = (s) => process.stdout.write(s);
      resolve(answer.trim() || def);
    });
  });
}

async function main() {
  if (fs.existsSync(envPath)) {
    console.log('Ya existe backend/.env; no se modifica. (Bórralo si quieres volver a configurarlo.)');
    return;
  }
  console.log('\n=== Configuración local de MathQuest ===\n');
  const host = await ask('Servidor de PostgreSQL', { def: 'localhost' });
  const port = await ask('Puerto', { def: '5432' });
  const user = await ask('Usuario de PostgreSQL', { def: 'postgres' });
  const password = await ask('Contraseña de PostgreSQL (no se muestra)', { hidden: true });
  const dbName = await ask('Nombre de la base de datos', { def: 'mathquest' });
  const adminEmail = (await ask('Correo del administrador', { def: 'cuenca.dariel3937@donbosco.edu.ec' })).toLowerCase();
  if (!/^[a-z0-9]+(\.[a-z0-9]+)+@donbosco\.edu\.ec$/.test(adminEmail)) throw new Error('El correo del administrador no tiene el formato apellido.nombre@donbosco.edu.ec');
  if (!/^[A-Za-z0-9_]+$/.test(dbName)) throw new Error('El nombre de la base solo puede tener letras, números y guion bajo');

  const admin = new Client({ host, port: Number(port), user, password, database: 'postgres' });
  try { await admin.connect(); }
  catch (e) { throw new Error(`No se pudo conectar a PostgreSQL (${e.message}). Revisa que esté encendido y que usuario/clave sean correctos.`); }
  const exists = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]);
  if (!exists.rowCount) { await admin.query(`CREATE DATABASE "${dbName}"`); console.log(`Base "${dbName}" creada.`); }
  else console.log(`La base "${dbName}" ya existía; se usa.`);
  await admin.end();

  // Crea las tablas en la base (si aún no existen).
  const db = new Client({ host, port: Number(port), user, password, database: dbName });
  await db.connect();
  const has = await db.query("SELECT to_regclass('public.usuarios') AS t");
  if (!has.rows[0].t) {
    await db.query(fs.readFileSync(path.join(__dirname, '..', 'sql', '01_esquema.sql'), 'utf8'));
    console.log('Tablas de MathQuest creadas.');
  }
  await db.end();

  const url = `postgresql://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${host}:${port}/${dbName}`;
  fs.writeFileSync(envPath, [
    '# Generado por local-setup.cjs. NO lo compartas ni lo subas a GitHub.',
    'NODE_ENV=development', 'PORT=3000', 'APP_ORIGIN=http://localhost:3000',
    `DATABASE_URL=${url}`,
    `CSRF_SECRET=${crypto.randomBytes(32).toString('hex')}`,
    'INSTITUTION_DOMAIN=donbosco.edu.ec', `ADMIN_EMAIL=${adminEmail}`,
    'AUTO_MIGRATE=true', ''
  ].join('\n'), { mode: 0o600 });

  console.log('\n✔ Base de datos y configuración listas.');
  console.log('A continuación crearás la contraseña de tu cuenta de administrador.\n');
}

main().catch(e => { console.error('\nERROR:', e.message); process.exitCode = 1; }).finally(() => rl.close());
