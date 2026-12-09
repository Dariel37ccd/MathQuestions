const { query, transaction } = require('./db');
const { AppError, normalizeEmail } = require('./http');
const { randomToken, sha256, csrfToken } = require('./security');

function validInstitutionalEmail(email, domain) {
  const escaped = domain.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^[a-z0-9]+(?:\\.[a-z0-9]+)+@${escaped}$`, 'i').test(email);
}

async function roleForEmail(email, client = { query }) {
  const result = await client.query(
    'SELECT rol FROM correos_autorizados WHERE email = $1 AND activo = TRUE',
    [email]
  );
  return result.rows[0]?.rol || 'ESTUDIANTE';
}

function publicUser(row) {
  return {
    id: row.id,
    email: row.email,
    nombres: row.nombres,
    apellidos: row.apellidos,
    nombre: row.nombres,
    apellido: row.apellidos,
    role: row.rol,
    mustChangePassword: row.debe_cambiar_clave,
    lastLogin: row.ultimo_acceso
  };
}

async function createSession(userId, client = { query }) {
  const token = randomToken(32);
  const csrf = csrfToken();
  const days = Number(process.env.SESSION_DAYS || 1);
  await client.query(
    `INSERT INTO sesiones (usuario_id, token_hash, csrf_hash, expira_en)
     VALUES ($1, $2, $3, NOW() + ($4 || ' days')::interval)`,
    [userId, sha256(token), sha256(csrf), String(days)]
  );
  return { token, csrf };
}

async function revokeSession(token) {
  if (!token) return;
  await query('UPDATE sesiones SET revocada_en = NOW() WHERE token_hash = $1', [sha256(token)]);
}

async function issueVerification(userId, client) {
  const token = randomToken(32);
  await client.query(
    `INSERT INTO tokens_verificacion (usuario_id, token_hash, expira_en)
     VALUES ($1, $2, NOW() + INTERVAL '24 hours')`,
    [userId, sha256(token)]
  );
  await client.query(
    'UPDATE tokens_verificacion SET usado_en = NOW() WHERE usuario_id = $1 AND token_hash <> $2 AND usado_en IS NULL',
    [userId, sha256(token)]
  );
  return token;
}

async function register({ email, password, nombres, apellidos }, domain) {
  email = normalizeEmail(email);
  if (!validInstitutionalEmail(email, domain)) {
    throw new AppError(400, 'Usa un correo institucional válido del colegio', 'CORREO_INVALIDO');
  }
  const elevated = (await roleForEmail(email)) !== 'ESTUDIANTE';
  const { passwordProblem } = require('./security');
  const problem = passwordProblem(password, elevated);
  if (problem) throw new AppError(400, problem, 'CLAVE_INVALIDA');
  if (typeof nombres !== 'string' || typeof apellidos !== 'string' || !nombres.trim() || !apellidos.trim()) {
    throw new AppError(400, 'Escribe tu nombre y apellido');
  }
  if (nombres.length > 80 || apellidos.length > 80) throw new AppError(400, 'El nombre o apellido es demasiado largo');

  const existing = await query('SELECT id, estado FROM usuarios WHERE email = $1 AND eliminado_en IS NULL', [email]);
  // Cuenta ya activa: no se toca nada y la respuesta es IDÉNTICA a la de un registro nuevo,
  // para que nadie pueda averiguar qué correos existen.
  if (existing.rows[0]?.estado === 'ACTIVA') return { pending: true };

  const { hashPassword } = require('./security');
  const passwordHash = await hashPassword(password);
  await transaction(async client => {
    let user = existing.rows[0];
    if (!user) {
      const result = await client.query(
        `INSERT INTO usuarios (email, nombres, apellidos, password_hash, estado)
         VALUES ($1, $2, $3, $4, 'PENDIENTE') RETURNING id, estado`,
        [email, nombres.trim(), apellidos.trim(), passwordHash]
      );
      user = result.rows[0];
    } else {
      // Cuenta aún sin verificar: gana el ÚLTIMO registro. Así, si alguien se adelantó escribiendo
      // el correo de otra persona, la clave que quedará al activar es la de quien recibe el correo.
      await client.query(
        'UPDATE usuarios SET password_hash = $2, nombres = $3, apellidos = $4, actualizado_en = NOW() WHERE id = $1',
        [user.id, passwordHash, nombres.trim(), apellidos.trim()]
      );
    }
    const token = await issueVerification(user.id, client);
    const mailer = require('./mailer');
    if (mailer.configured) await mailer.sendVerification(email, token);
  });
  return { pending: true };
}

async function verify(token) {
  if (typeof token !== 'string' || token.length > 200) {
    throw new AppError(400, 'El enlace de activación no es válido', 'TOKEN_INVALIDO');
  }
  return transaction(async (client) => {
    const found = await client.query(
      `SELECT t.id, t.usuario_id, u.email, u.nombres, u.apellidos, u.estado,
              u.debe_cambiar_clave, u.ultimo_acceso
       FROM tokens_verificacion t JOIN usuarios u ON u.id = t.usuario_id
       WHERE t.token_hash = $1 AND t.usado_en IS NULL AND t.expira_en > NOW()
       FOR UPDATE OF t`,
      [sha256(token)]
    );
    if (!found.rows[0]) throw new AppError(400, 'El enlace venció o ya fue usado', 'TOKEN_INVALIDO');
    const user = found.rows[0];
    if (user.estado === 'BLOQUEADA') throw new AppError(403, 'La cuenta está bloqueada; pide apoyo al administrador');
    await client.query('UPDATE tokens_verificacion SET usado_en = NOW() WHERE id = $1', [user.id]);
    await client.query(
      `UPDATE usuarios SET estado = 'ACTIVA', verificado_en = COALESCE(verificado_en, NOW()),
       ultimo_acceso = NOW() WHERE id = $1`,
      [user.usuario_id]
    );
    const role = await roleForEmail(user.email, client);
    const session = await createSession(user.usuario_id, client);
    return { session, user: publicUser({ ...user, rol: role, estado: 'ACTIVA' }) };
  });
}

module.exports = { validInstitutionalEmail, roleForEmail, publicUser, createSession, revokeSession, register, verify };
