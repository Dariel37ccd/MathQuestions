'use strict';

const readline = require('node:readline');
const { query, transaction } = require('../src/db');
const { hashPassword, passwordProblem } = require('../src/security');
const { validInstitutionalEmail } = require('../src/auth-service');
const config = require('../src/config');

const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });

function askHidden(question) {
  return new Promise((resolve) => {
    const originalWrite = rl._writeToOutput;
    rl._writeToOutput = () => {};
    rl.question(question, (answer) => {
      rl._writeToOutput = originalWrite;
      process.stdout.write('\n');
      resolve(answer);
    });
  });
}

async function main() {
  const email = config.adminEmail;
  if (!validInstitutionalEmail(email, config.domain)) {
    throw new Error('Define ADMIN_EMAIL con un correo institucional válido en .env');
  }
  const existing = await query('SELECT id FROM usuarios WHERE email = $1', [email]);
  if (existing.rowCount) {
    console.log('La cuenta ya existe. No se sobrescribió nada.');
    return;
  }
  if (!process.stdin.isTTY) throw new Error('Ejecuta este script desde una terminal interactiva');
  const password = await askHidden('Nueva contraseña del administrador (no se mostrará): ');
  const confirmation = await askHidden('Repite la contraseña: ');
  const problem = passwordProblem(password, true);
  if (problem) throw new Error(problem);
  if (password !== confirmation) throw new Error('Las contraseñas no coinciden');
  const passwordHash = await hashPassword(password);
  await transaction(async (client) => {
    const result = await client.query(
      `INSERT INTO usuarios (email, nombres, apellidos, password_hash, estado, verificado_en, ultimo_acceso)
       VALUES ($1, 'Administrador', 'MathQuest', $2, 'ACTIVA', NOW(), NOW()) RETURNING id`,
      [email, passwordHash]
    );
    await client.query(
      `INSERT INTO correos_autorizados (email, rol, activo, creado_por)
       VALUES ($1, 'ADMINISTRADOR', TRUE, $2)
       ON CONFLICT (email) DO UPDATE SET rol = 'ADMINISTRADOR', activo = TRUE, actualizado_en = NOW()`,
      [email, result.rows[0].id]
    );
    await client.query(
      `INSERT INTO auditoria (usuario_id, accion, entidad, entidad_id, detalles)
       VALUES ($1::uuid, 'SETUP_ADMINISTRADOR', 'usuario', $1::text, '{}'::jsonb)`,
      [result.rows[0].id]
    );
  });
  console.log('Administrador inicial creado y verificado. Ya puede iniciar sesión en /panel.html');
}

main()
  .catch((error) => { console.error(error.message); process.exitCode = 1; })
  .finally(() => { rl.close(); require('../src/db').pool.end(); });
