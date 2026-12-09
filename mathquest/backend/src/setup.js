'use strict';
/**
 * Primera configuración del administrador desde el NAVEGADOR (alternativa a `npm run setup:admin`
 * para quien publica en la nube y no tiene una terminal a mano).
 *
 * Seguridad:
 *  - Solo existe si SETUP_TOKEN (≥ 24 caracteres, secreto) está definido en el servidor.
 *  - Se apaga SOLA en cuanto la cuenta ADMIN_EMAIL está activa y verificada.
 *  - La contraseña la escribe la persona en el navegador; solo se guarda su hash. Nunca se muestra ni se registra.
 *  - Límite de intentos y comparación del código en tiempo constante.
 */
const crypto = require('node:crypto');
const config = require('./config');
const { query, transaction } = require('./db');
const { AppError, asyncHandler } = require('./http');
const { audit } = require('./middleware');
const { hashPassword, passwordProblem, sha256 } = require('./security');
const limiters = require('./rate-limit');

const enabled = () => config.setupToken.length >= 24 && Boolean(config.adminEmail);

async function adminAlreadyActive(client = { query }) {
  const r = await client.query(
    `SELECT 1 FROM usuarios WHERE email = $1 AND estado = 'ACTIVA' AND verificado_en IS NOT NULL AND eliminado_en IS NULL`,
    [config.adminEmail]
  );
  return r.rowCount > 0;
}

/** "cuenca.dariel3937@..." -> { apellidos: "Cuenca", nombres: "Dariel" } */
function namesFromEmail(email) {
  const [last = 'Administrador', first = 'MathQuest'] = email.split('@')[0].replace(/[0-9]+/g, '').split('.');
  const cap = s => (s ? s[0].toUpperCase() + s.slice(1) : s);
  return { apellidos: cap(last) || 'Administrador', nombres: cap(first) || 'MathQuest' };
}

function router(app) {
  app.get('/api/setup/estado', asyncHandler(async (req, res) => {
    const available = enabled() && !(await adminAlreadyActive());
    res.json({ available, email: available ? config.adminEmail : null });
  }));

  app.post('/api/setup/admin', limiters.setup, asyncHandler(async (req, res) => {
    if (!enabled() || await adminAlreadyActive()) throw new AppError(404, 'Ruta no encontrada');
    const { token = '', password = '', confirmar = '' } = req.body || {};
    const a = Buffer.from(sha256(String(token)));
    const b = Buffer.from(sha256(config.setupToken));
    if (!crypto.timingSafeEqual(a, b)) throw new AppError(403, 'El código de configuración no es correcto');
    const problem = passwordProblem(password, true);
    if (problem) throw new AppError(400, problem);
    if (password !== confirmar) throw new AppError(400, 'Las dos contraseñas no coinciden');

    const hash = await hashPassword(password);
    const { nombres, apellidos } = namesFromEmail(config.adminEmail);
    await transaction(async client => {
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended('mathquest:setup', 0))");
      if (await adminAlreadyActive(client)) throw new AppError(404, 'Ruta no encontrada');
      await client.query(
        `INSERT INTO correos_autorizados (email, rol, activo) VALUES ($1, 'ADMINISTRADOR', TRUE)
         ON CONFLICT (email) DO UPDATE SET rol = 'ADMINISTRADOR', activo = TRUE, actualizado_en = NOW()`,
        [config.adminEmail]
      );
      const user = await client.query(
        `INSERT INTO usuarios (email, nombres, apellidos, password_hash, estado, verificado_en)
         VALUES ($1, $2, $3, $4, 'ACTIVA', NOW())
         ON CONFLICT (email) DO UPDATE SET password_hash = $4, estado = 'ACTIVA', verificado_en = NOW(),
           eliminado_en = NULL, debe_cambiar_clave = FALSE, clave_temporal_expira_en = NULL,
           intentos_fallidos = 0, bloqueado_hasta = NULL, actualizado_en = NOW()
         RETURNING id`,
        [config.adminEmail, nombres, apellidos, hash]
      );
      await audit(client, user.rows[0].id, 'SETUP_ADMINISTRADOR', 'usuario', user.rows[0].id, { via: 'navegador' });
    });
    res.json({ ok: true, message: 'Administrador configurado. Ya puedes iniciar sesión en el panel.' });
  }));
}

module.exports = { router };
