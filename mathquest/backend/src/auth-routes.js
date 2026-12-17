const config = require('./config');
const { query, transaction } = require('./db');
const { AppError, asyncHandler, normalizeEmail } = require('./http');
const { randomToken, sha256, hashPassword, verifyPassword, passwordProblem, csrfToken } = require('./security');
const { validInstitutionalEmail, roleForEmail, publicUser, createSession, revokeSession, register, verify } = require('./auth-service');
const mailer = require('./mailer');

const SESSION_COOKIE = 'mathquest_session';
const CSRF_COOKIE = 'mathquest_csrf';
const dummyHash = require('bcryptjs').hashSync(randomToken(32), config.bcryptRounds);

function cookieOptions(maxAge) {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
    path: '/',
    maxAge
  };
}

function setSessionCookies(res, session) {
  res.cookie(SESSION_COOKIE, session.token, cookieOptions(config.sessionDays * 86400000));
  res.cookie(CSRF_COOKIE, session.csrf, cookieOptions(config.sessionDays * 86400000));
}

function clearSessionCookies(res) {
  res.clearCookie(SESSION_COOKIE, cookieOptions());
  res.clearCookie(CSRF_COOKIE, cookieOptions());
}

function router(app) {
  app.get('/api/auth/csrf', asyncHandler(async (req, res) => {
    const csrf = csrfToken();
    res.cookie(CSRF_COOKIE, csrf, cookieOptions(config.sessionDays * 86400000));
    res.json({ csrf });
  }));

  app.post('/api/auth/registro', asyncHandler(async (req, res) => {
    const { email, password, nombres, apellidos } = req.body || {};
    const result = await register({ email, password, nombres, apellidos }, config.domain);
    res.status(202).json({
      // Mensaje único: no revela si el correo ya tenía cuenta.
      message: result.active ? 'Cuenta creada. Ya puedes iniciar sesión.' : 'Si el correo es válido, te enviamos un enlace para activar la cuenta (vence en 24 horas y sirve una sola vez). Si ya tenías cuenta, solo inicia sesión.',
      pending: result.pending,
      active: Boolean(result.active),
      manualActivation: result.pending && !mailer.configured
    });
  }));

  app.post('/api/auth/verificar', asyncHandler(async (req, res) => {
    const result = await verify((req.body || {}).token);
    setSessionCookies(res, result.session);
    res.json({ user: result.user, redirect: result.user.role === 'ESTUDIANTE' ? '/index.html' : '/panel.html' });
  }));

  app.post('/api/auth/acceso', asyncHandler(async (req, res) => {
    const email = normalizeEmail((req.body || {}).email);
    const password = (req.body || {}).password;
    if (!validInstitutionalEmail(email, config.domain) || typeof password !== 'string' || !password) {
      throw new AppError(401, 'Correo o contraseña incorrectos', 'CREDENCIALES');
    }
    const result = await query(
      `SELECT u.*, COALESCE(ca.rol, 'ESTUDIANTE') AS rol
       FROM usuarios u LEFT JOIN correos_autorizados ca ON ca.email = u.email AND ca.activo = TRUE
       WHERE u.email = $1 AND u.eliminado_en IS NULL`,
      [email]
    );
    const user = result.rows[0];
    const passwordOk = await verifyPassword(password, user?.password_hash || dummyHash);
    const lockedMessage = 'Cuenta bloqueada por varios intentos fallidos. Pide a tu profesor o al administrador que la desbloquee.';
    if (!user || !passwordOk) {
      if (user && (!user.bloqueado_hasta || user.bloqueado_hasta <= new Date())) {
        const attempts = user.intentos_fallidos + 1;
        const locked = attempts >= config.maxLoginAttempts;
        await query(
          `UPDATE usuarios SET intentos_fallidos = $2,
             bloqueado_hasta = CASE WHEN $3 THEN NOW() + ($4 || ' minutes')::interval ELSE bloqueado_hasta END
           WHERE id = $1`,
          [user.id, locked ? 0 : attempts, locked, String(config.lockMinutes)]
        );
        if (locked) throw new AppError(401, lockedMessage, 'CUENTA_BLOQUEADA');
      } else if (user) throw new AppError(401, lockedMessage, 'CUENTA_BLOQUEADA');
      throw new AppError(401, 'Correo o contraseña incorrectos. Inténtalo de nuevo más tarde si superaste los intentos', 'CREDENCIALES');
    }
    // Una clave temporal vencida ya no sirve (se responde igual que una clave incorrecta).
    if (user.debe_cambiar_clave && user.clave_temporal_expira_en && user.clave_temporal_expira_en < new Date()) {
      throw new AppError(401, 'Correo o contraseña incorrectos. Pide un nuevo restablecimiento si tu clave temporal venció', 'CREDENCIALES');
    }
    if (user.estado === 'BLOQUEADA') {
      throw new AppError(401, 'Tu cuenta está suspendida. Habla con el administrador para reactivarla.', 'CUENTA_SUSPENDIDA');
    }
    if (user.estado !== 'ACTIVA' || !user.verificado_en) {
      throw new AppError(401, 'Correo o contraseña incorrectos, o la cuenta aún requiere activación', 'CREDENCIALES');
    }
    if (user.bloqueado_hasta && user.bloqueado_hasta > new Date()) {
      throw new AppError(401, lockedMessage, 'CUENTA_BLOQUEADA');
    }
    // Docentes y administradores necesitan >= 12 caracteres. Si su clave quedó de antes (p. ej. la
    // crearon como estudiantes) y es más corta, se les obliga a cambiarla ahora.
    const weakElevated = user.rol !== 'ESTUDIANTE' && password.length < 12;
    user.debe_cambiar_clave = user.debe_cambiar_clave || weakElevated;
    await query(
      `UPDATE usuarios SET intentos_fallidos = 0, bloqueado_hasta = NULL, ultimo_acceso = NOW(),
         debe_cambiar_clave = $2 WHERE id = $1`,
      [user.id, user.debe_cambiar_clave]
    );
    const session = await createSession(user.id);
    setSessionCookies(res, session);
    res.json({
      user: publicUser({ ...user, ultimo_acceso: new Date() }),
      redirect: user.debe_cambiar_clave ? '#cambiar-clave' : user.rol === 'ESTUDIANTE' ? '/index.html' : '/panel.html'
    });
  }));

  app.get('/api/auth/sesion', asyncHandler(async (req, res) => {
    if (!req.user) return res.status(401).json({ error: 'No hay sesión activa' });
    res.json({ user: req.user, csrf: req.csrf });
  }));

  app.post('/api/auth/salir', asyncHandler(async (req, res) => {
    await revokeSession(req.cookies?.[SESSION_COOKIE]);
    clearSessionCookies(res);
    res.json({ ok: true });
  }));

  app.post('/api/auth/cambiar-clave', asyncHandler(async (req, res) => {
    if (!req.user) throw new AppError(401, 'No hay sesión activa');
    const { actual, nueva, confirmar } = req.body || {};
    if (nueva !== confirmar) throw new AppError(400, 'Las dos contraseñas nuevas no coinciden');
    const problem = passwordProblem(nueva, req.user.role !== 'ESTUDIANTE');
    if (problem) throw new AppError(400, problem);
    if (nueva === actual) throw new AppError(400, 'La contraseña nueva debe ser distinta de la actual');
    const found = await query('SELECT password_hash FROM usuarios WHERE id = $1', [req.user.id]);
    if (!await verifyPassword(actual || '', found.rows[0].password_hash)) {
      throw new AppError(400, 'La contraseña actual no es correcta');
    }
    await transaction(async (client) => {
      await client.query(
        'UPDATE usuarios SET password_hash = $2, debe_cambiar_clave = FALSE, clave_temporal_expira_en = NULL, actualizado_en = NOW() WHERE id = $1',
        [req.user.id, await hashPassword(nueva)]
      );
      await client.query(
        'UPDATE sesiones SET revocada_en = NOW() WHERE usuario_id = $1 AND token_hash <> $2',
        [req.user.id, sha256(req.cookies[SESSION_COOKIE])]
      );
      await client.query(
        `INSERT INTO auditoria (usuario_id, accion, entidad, entidad_id, detalles)
         VALUES ($1::uuid, 'CAMBIO_CLAVE', 'usuario', $1::text, '{}'::jsonb)`,
        [req.user.id]
      );
    });
    res.json({ ok: true });
  }));
}

module.exports = { router, SESSION_COOKIE, CSRF_COOKIE, cookieOptions };
