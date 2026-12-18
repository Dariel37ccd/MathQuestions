'use strict';

const path = require('node:path');
const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const config = require('./src/config');
const { pool } = require('./src/db');
const { publicError } = require('./src/http');
const { loadSession, requireAuth, requirePasswordReady, csrfProtection } = require('./src/middleware');
const limiters = require('./src/rate-limit');
const authRoutes = require('./src/auth-routes');
const courses = require('./src/courses');
const assessments = require('./src/assessments');
const support = require('./src/support');
const admin = require('./src/admin');
const grades = require('./src/grades');
const studentCompat = require('./src/student-compat');
const publicLevels = require('./src/public-levels');
const setup = require('./src/setup');
const { createSession, publicUser, roleForEmail } = require('./src/auth-service');
const { hashPassword, sha256, passwordProblem } = require('./src/security');

const app = express();
const root = path.join(__dirname, '..');

app.disable('x-powered-by');
if (process.env.TRUST_PROXY === 'true') app.set('trust proxy', 1);
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      imgSrc: ["'self'", 'data:', 'https:'],
      fontSrc: ["'self'", 'data:', 'https://fonts.gstatic.com'],
      mediaSrc: ["'self'", 'blob:'],
      connectSrc: ["'self'"],
      frameAncestors: ["'none'"],
      objectSrc: ["'none'"],
      baseUri: ["'self'"]
    }
  },
  crossOriginResourcePolicy: { policy: 'same-origin' }
}));
app.use(helmet.referrerPolicy({ policy: 'no-referrer' }));
app.use((req, res, next) => {
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

app.get(['/', '/index.html'], (req, res) => res.sendFile(path.join(root, 'index.html')));
app.get('/style.css', (req, res) => res.sendFile(path.join(root, 'style.css')));
app.get('/robots.txt', (req, res) => res.sendFile(path.join(root, 'robots.txt')));
app.use('/js', express.static(path.join(root, 'js'), { index: false }));
app.use('/assets', express.static(path.join(root, 'assets'), { index: false }));
app.use(express.static(path.join(root, 'public'), { index: false }));

app.get('/api/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ ok: true, service: 'mathquest-backend' });
  } catch {
    res.status(503).json({ ok: false, error: 'Base de datos no disponible' });
  }
});

app.use('/api', limiters.general);
app.use('/api', loadSession);
app.use('/api', csrfProtection);
app.post('/api/auth/acceso', limiters.login, (req, res, next) => next());
app.post('/api/auth/registro', limiters.registration, (req, res, next) => next());
authRoutes.router(app);

app.post('/api/auth/restablecer-temporal', limiters.registration, async (req, res, next) => {
  try {
    const { token, nueva, confirmar } = req.body || {};
    if (nueva !== confirmar) return res.status(400).json({ error: 'Las dos contraseñas nuevas no coinciden' });
    if (typeof token !== 'string' || token.length > 200) return res.status(400).json({ error: 'Enlace no válido' });
    const result = await pool.connect();
    try {
      await result.query('BEGIN');
      const found = await result.query(
        `SELECT t.id, t.usuario_id, u.email FROM tokens_restablecimiento t
         JOIN usuarios u ON u.id = t.usuario_id
         WHERE t.token_hash = $1 AND t.usado_en IS NULL AND t.expira_en > NOW() AND u.eliminado_en IS NULL
         FOR UPDATE OF t`,
        [sha256(token)]
      );
      if (!found.rows[0]) throw new Error('TOKEN_INVALIDO');
      const user = found.rows[0];
      const role = await roleForEmail(user.email, result);
      const problem = passwordProblem(nueva, role !== 'ESTUDIANTE');
      if (problem) throw new Error(problem);
      await result.query(
        'UPDATE usuarios SET password_hash = $2, debe_cambiar_clave = FALSE, clave_temporal_expira_en = NULL, intentos_fallidos = 0, bloqueado_hasta = NULL WHERE id = $1',
        [user.usuario_id, await hashPassword(nueva)]
      );
      await result.query('UPDATE tokens_restablecimiento SET usado_en = NOW() WHERE usuario_id = $1 AND usado_en IS NULL', [user.usuario_id]);
      await result.query('UPDATE sesiones SET revocada_en = NOW() WHERE usuario_id = $1', [user.usuario_id]);
      const session = await createSession(user.usuario_id, result);
      await result.query('COMMIT');
      res.cookie('mathquest_session', session.token, authRoutes.cookieOptions(config.sessionDays * 86400000));
      res.cookie('mathquest_csrf', session.csrf, authRoutes.cookieOptions(config.sessionDays * 86400000));
      const current = await pool.query('SELECT * FROM usuarios WHERE id = $1', [user.usuario_id]);
      res.json({ user: publicUser({ ...current.rows[0], rol: role }) });
    } catch (error) {
      await result.query('ROLLBACK');
      if (error.message === 'TOKEN_INVALIDO') return res.status(400).json({ error: 'El enlace venció o ya fue usado' });
      if (error.message.includes('caracteres') || error.message.includes('bytes') || error.message.includes('control')) {
        return res.status(400).json({ error: error.message });
      }
      throw error;
    } finally {
      result.release();
    }
  } catch (error) {
    next(error);
  }
});

// Primera configuración del administrador (solo si SETUP_TOKEN existe y aún no hay administrador activo)
setup.router(app);

// Niveles del profesor: también los ven los invitados (sin cuenta)
publicLevels.router(app);

app.use('/api', requireAuth, requirePasswordReady);
courses.router(app);
assessments.router(app);
support.router(app);
admin.router(app);
grades.router(app);
studentCompat.router(app);

app.use('/api', (req, res) => res.status(404).json({ error: 'Ruta no encontrada' }));
app.use((error, req, res, next) => {
  if (error.name === 'MulterError') {
    return res.status(413).json({ error: 'El archivo supera el tamaño permitido' });
  }
  if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON no válido' });
  console.error(`[${req.method} ${req.path}]`, error.code || error.name || 'ERROR', process.env.MQ_DEBUG ? error.stack : '');
  const body = publicError(error);
  res.status(error.status || 500).json(body);
});

/**
 * Al arrancar: si la base está vacía crea las tablas solas (así no hace falta una terminal en la nube)
 * y aplica ajustes pequeños e idempotentes para bases creadas con versiones anteriores.
 */
async function ensureSchema() {
  if (!config.autoMigrate) return;
  const exists = await pool.query("SELECT to_regclass('public.usuarios') AS t");
  if (!exists.rows[0].t) {
    const sql = require('node:fs').readFileSync(path.join(__dirname, 'sql', '01_esquema.sql'), 'utf8');
    await pool.query(sql);
    console.log('Base vacía: tablas de MathQuest creadas.');
  } else {
    await pool.query('ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS clave_temporal_expira_en TIMESTAMPTZ');
    await pool.query('ALTER TABLE calificaciones ADD COLUMN IF NOT EXISTS exportada_en TIMESTAMPTZ');
    await pool.query('ALTER TABLE calificaciones ADD COLUMN IF NOT EXISTS aviso_borrado_en TIMESTAMPTZ');
    await pool.query('CREATE INDEX IF NOT EXISTS idx_calificaciones_retencion ON calificaciones (actualizado_en) WHERE eliminado_en IS NULL');
    await pool.query('CREATE INDEX IF NOT EXISTS idx_intentos_limpieza ON intentos (iniciado_en)');
    await pool.query('ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS ultima_actividad TIMESTAMPTZ');
    await pool.query('ALTER TABLE preguntas ADD COLUMN IF NOT EXISTS visual TEXT');
    await pool.query('ALTER TABLE evaluaciones ADD COLUMN IF NOT EXISTS tema TEXT');
    // Estudiantes que quedaron esperando activación con la versión anterior.
    await pool.query(`UPDATE usuarios u SET estado = 'ACTIVA', verificado_en = NOW()
      WHERE u.estado = 'PENDIENTE' AND u.eliminado_en IS NULL
        AND NOT EXISTS (SELECT 1 FROM correos_autorizados ca WHERE ca.email = u.email AND ca.activo AND ca.rol <> 'ESTUDIANTE')`);
  }
}

if (require.main === module) {
  require('./src/retry').withRetry(ensureSchema, { retries: 5, delayMs: 3000 })
    .then(() => {
      app.listen(config.port, () => console.log(`MathQuest disponible en ${config.appOrigin}`));
      require('./src/retention').start();
    })
    .catch(error => { console.error('No se pudo preparar la base de datos:', error.message); process.exit(1); });
}

module.exports = app;
