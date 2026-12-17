const config = require('./config');
const { query } = require('./db');
const { AppError } = require('./http');
const { sha256, safeEqual, validCsrf } = require('./security');
const { SESSION_COOKIE, CSRF_COOKIE } = require('./auth-routes');

const ROLE_RANK = { ESTUDIANTE: 1, DOCENTE: 2, ADMINISTRADOR: 3 };

async function loadSession(req, res, next) {
  req.csrf = null;
  const token = req.cookies?.[SESSION_COOKIE];
  if (!token || typeof token !== 'string' || token.length > 200) return next();
  req.csrf = req.cookies?.[CSRF_COOKIE] || null;
  try {
    const result = await query(
      `SELECT s.token_hash, s.ultimo_uso, u.id, u.email, u.nombres, u.apellidos, u.estado,
              u.verificado_en, u.debe_cambiar_clave, u.eliminado_en, u.ultima_actividad,
              COALESCE(ca.rol, 'ESTUDIANTE') AS rol
       FROM sesiones s
       JOIN usuarios u ON u.id = s.usuario_id
       LEFT JOIN correos_autorizados ca ON ca.email = u.email AND ca.activo = TRUE
       WHERE s.token_hash = $1 AND s.revocada_en IS NULL AND s.expira_en > NOW()`,
      [sha256(token)]
    );
    const row = result.rows[0];
    if (row && row.estado === 'ACTIVA' && row.verificado_en && !row.eliminado_en) {
      req.user = {
        id: row.id,
        email: row.email,
        nombres: row.nombres,
        apellidos: row.apellidos,
        role: row.rol,
        mustChangePassword: row.debe_cambiar_clave
      };
      req.sessionTokenHash = row.token_hash;
      if (Date.now() - new Date(row.ultima_actividad || 0).getTime() > 30000) {
        query('UPDATE usuarios SET ultima_actividad = NOW() WHERE id = $1', [row.id]).catch(() => {});
      }
      if (Date.now() - new Date(row.ultimo_uso || 0).getTime() > 300000) {
        query('UPDATE sesiones SET ultimo_uso = NOW() WHERE token_hash = $1', [row.token_hash]).catch(() => {});
      }
    }
  } catch (error) {
    next(error);
    return;
  }
  next();
}

function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Inicia sesión para continuar' });
  next();
}

function requireMinRole(role) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Inicia sesión para continuar' });
    if (ROLE_RANK[req.user.role] < ROLE_RANK[role]) {
      return res.status(403).json({ error: 'No tienes permiso para esta acción' });
    }
    next();
  };
}

function requirePasswordReady(req, res, next) {
  if (req.user?.mustChangePassword) {
    return res.status(403).json({ error: 'Debes cambiar la contraseña temporal antes de continuar', code: 'CAMBIO_OBLIGATORIO' });
  }
  next();
}

function csrfProtection(req, res, next) {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();
  const cookie = req.cookies?.[CSRF_COOKIE];
  const header = req.headers['x-csrf-token'];
  if (typeof cookie !== 'string' || typeof header !== 'string' || !validCsrf(cookie) || !safeEqual(cookie, header)) {
    return res.status(403).json({ error: 'Protección CSRF: actualiza la página e inténtalo otra vez', code: 'CSRF' });
  }
  const origin = req.headers.origin;
  if (origin) {
    try {
      if (new URL(origin).origin !== new URL(config.appOrigin).origin) {
        return res.status(403).json({ error: 'Origen no permitido', code: 'ORIGEN' });
      }
    } catch {
      return res.status(403).json({ error: 'Origen no válido', code: 'ORIGEN' });
    }
  }
  next();
}

async function audit(client, userId, action, entity, entityId, details = {}) {
  const db = client || { query };
  await db.query(
    `INSERT INTO auditoria (usuario_id, accion, entidad, entidad_id, detalles)
     VALUES ($1, $2, $3, $4, $5::jsonb)`,
    [userId || null, action, entity, entityId ? String(entityId) : null, JSON.stringify(details)]
  );
}

async function assertCourseAccess(courseId, user, client = { query }) {
  if (user.role === 'ADMINISTRADOR') {
    const found = await client.query('SELECT * FROM cursos WHERE id = $1 AND eliminado_en IS NULL', [courseId]);
    if (!found.rows[0]) throw new AppError(404, 'Curso no encontrado');
    return found.rows[0];
  }
  const found = await client.query(
    `SELECT c.* FROM cursos c JOIN curso_docentes cd ON cd.curso_id = c.id
     WHERE c.id = $1 AND cd.usuario_id = $2 AND c.eliminado_en IS NULL`,
    [courseId, user.id]
  );
  if (!found.rows[0]) throw new AppError(403, 'Este curso no está asignado a ti');
  return found.rows[0];
}

module.exports = {
  loadSession, requireAuth, requireMinRole, requirePasswordReady,
  csrfProtection, audit, assertCourseAccess, ROLE_RANK
};
