'use strict';
// Respaldo y restauración de la base de datos de MathQuest.
//   node scripts/respaldo.cjs             -> crea un respaldo en respaldos/ (conserva los últimos 14)
//   node scripts/respaldo.cjs restaurar   -> elige un respaldo y lo restaura (pide confirmación)
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');
const { spawnSync } = require('node:child_process');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const KEEP = Number(process.env.BACKUP_KEEP || 14);
const dir = path.join(__dirname, '..', '..', 'respaldos');
const url = process.env.DATABASE_URL;
if (!url) { console.error('Falta DATABASE_URL en backend/.env'); process.exit(1); }
const u = new URL(url);
const dbName = decodeURIComponent(u.pathname.slice(1));

function findTool(name) {
  const exe = process.platform === 'win32' ? `${name}.exe` : name;
  const probe = spawnSync(exe, ['--version'], { encoding: 'utf8' });
  if (!probe.error && probe.status === 0) return exe;
  if (process.platform === 'win32') {
    const root = 'C:\\Program Files\\PostgreSQL';
    if (fs.existsSync(root)) {
      const versions = fs.readdirSync(root).sort((a, b) => Number(b) - Number(a));
      for (const v of versions) {
        const candidate = path.join(root, v, 'bin', exe);
        if (fs.existsSync(candidate)) return candidate;
      }
    }
  }
  console.error(`No encontré ${name}. Se instala junto con PostgreSQL (carpeta bin).`);
  process.exit(1);
}

function connArgs() {
  const args = ['-h', u.hostname, '-p', u.port || '5432', '-U', decodeURIComponent(u.username), '-d', dbName];
  return args;
}
const env = { ...process.env, PGPASSWORD: decodeURIComponent(u.password || '') };
if (process.env.DB_SSL === 'true') env.PGSSLMODE = 'require';

function backup() {
  fs.mkdirSync(dir, { recursive: true });
  const d = new Date();
  const pad = n => String(n).padStart(2, '0');
  const name = `mathquest_${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}.dump`;
  const file = path.join(dir, name);
  const r = spawnSync(findTool('pg_dump'), [...connArgs(), '-Fc', '-f', file], { env, encoding: 'utf8' });
  if (r.status !== 0) { try { fs.unlinkSync(file); } catch {} console.error('El respaldo falló:', (r.stderr || '').trim()); process.exit(1); }
  const all = fs.readdirSync(dir).filter(f => f.endsWith('.dump')).sort();
  for (const old of all.slice(0, Math.max(0, all.length - KEEP))) fs.unlinkSync(path.join(dir, old));
  console.log(`Respaldo creado: respaldos/${name} (${(fs.statSync(file).size / 1024).toFixed(0)} KB). Se conservan los últimos ${KEEP}.`);
  console.log('Consejo: copia la carpeta "respaldos" a una USB o a tu nube; si se daña el PC, también se pierde aquí.');
}

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const lines = rl[Symbol.asyncIterator]();
async function ask(q) {
  process.stdout.write(q);
  const { value } = await lines.next();
  return (value || '').trim();
}

async function restore() {
  const all = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => f.endsWith('.dump')).sort().reverse() : [];
  if (!all.length) { console.log('No hay respaldos en la carpeta "respaldos".'); return; }
  all.slice(0, 15).forEach((f, i) => console.log(`  ${i + 1}) ${f}`));
  const n = Number(await ask('Número del respaldo a restaurar (Enter para cancelar): '));
  if (!n || !all[n - 1]) { console.log('Cancelado.'); return; }
  console.log('\nATENCIÓN: esto REEMPLAZA todos los datos actuales por los del respaldo.');
  if ((await ask('Escribe RESTAURAR para continuar: ')) !== 'RESTAURAR') { console.log('Cancelado.'); return; }
  const r = spawnSync(findTool('pg_restore'), [...connArgs(), '--clean', '--if-exists', '--no-owner', path.join(dir, all[n - 1])], { env, encoding: 'utf8' });
  if (r.status !== 0 && /error/i.test(r.stderr || '')) { console.error('La restauración terminó con errores:\n' + r.stderr); process.exit(1); }
  console.log('Restauración completa. Reinicia MathQuest.');
}

(process.argv[2] === 'restaurar' ? restore() : Promise.resolve(backup())).then(() => rl.close()).catch(e => { console.error(e.message); process.exit(1); });
