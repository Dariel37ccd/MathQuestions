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

  // Un correo = una sola cuenta: si ya existe, se avisa y NO se cambia la contraseña guardada.
  const existing = await query('SELECT id FROM usuarios WHERE email = $1', [email]);
  if (existing.rows[0]) await rejectDuplicate(existing.rows[0].id, email);

  const { hashPassword } = require('./security');
  const passwordHash = await hashPassword(password);
  await transaction(async client => {
    const result = await client.query(
      // Los estudiantes entran al instante; docentes y administradores sí necesitan aprobación.
      `INSERT INTO usuarios (email, nombres, apellidos, password_hash, estado, verificado_en)
       VALUES ($1, $2, $3, $4, $5, CASE WHEN $6 THEN NULL ELSE NOW() END) ON CONFLICT (email) DO NOTHING RETURNING id`,
      [email, nombres.trim(), apellidos.trim(), passwordHash, elevated ? 'PENDIENTE' : 'ACTIVA', elevated]
    );
    if (!result.rows[0]) throw new AppError(409, DUPLICATE_MESSAGE, 'CORREO_REPETIDO');
    if (!elevated) return;
    const token = await issueVerification(result.rows[0].id, client);
    const mailer = require('./mailer');
    if (mailer.configured) await mailer.sendVerification(email, token);
  });
  return elevated ? { pending: true } : { pending: false, active: true };
}

const DUPLICATE_MESSAGE = '⚠️ Ya existe una cuenta con este correo. Inicia sesión o pide ayuda a tu profesor.';

/** Deja constancia del intento (la ve el administrador en Pendientes) y avisa a quien se registra. */
async function rejectDuplicate(userId, email) {
  await query(
    `INSERT INTO auditoria (usuario_id, accion, entidad, entidad_id, detalles)
     VALUES (NULL, 'REGISTRO_DUPLICADO', 'usuario', $1, $2::jsonb)`,
    [String(userId), JSON.stringify({ email })]
  );
  throw new AppError(409, DUPLICATE_MESSAGE, 'CORREO_REPETIDO');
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
