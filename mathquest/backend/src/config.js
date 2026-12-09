const path = require('node:path');
const crypto = require('node:crypto');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const production = process.env.NODE_ENV === 'production';
const ephemeralSecret = crypto.randomBytes(32).toString('hex');

const config = {
  env: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || 3000),
  appOrigin: process.env.APP_ORIGIN || `http://localhost:${process.env.PORT || 3000}`,
  domain: (process.env.INSTITUTION_DOMAIN || 'donbosco.edu.ec').toLowerCase(),
  adminEmail: (process.env.ADMIN_EMAIL || '').toLowerCase(),
  databaseUrl: process.env.DATABASE_URL || '',
  // En la nube (Neon, Supabase, Railway...) la conexión va cifrada: se activa con DB_SSL=true o con sslmode en la URL.
  dbSsl: process.env.DB_SSL === 'true' || /[?&]sslmode=(require|verify-ca|verify-full)/i.test(process.env.DATABASE_URL || ''),
  dbPoolMax: Math.max(2, Number(process.env.DB_POOL_MAX || 10)),
  csrfSecret: process.env.CSRF_SECRET || (production ? '' : ephemeralSecret),
  cookieSecure: process.env.COOKIE_SECURE
    ? process.env.COOKIE_SECURE === 'true'
    : production,
  sessionDays: Number(process.env.SESSION_DAYS || 1),
  bcryptRounds: Number(process.env.BCRYPT_ROUNDS || 12),
  maxLoginAttempts: Number(process.env.MAX_LOGIN_ATTEMPTS || 5),
  lockMinutes: Number(process.env.LOCK_MINUTES || 15),
  mail: {
    host: process.env.SMTP_HOST || '',
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === 'true',
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.MAIL_FROM || ''
  },
  retentionMonths: Math.max(1, Number(process.env.RETENTION_MONTHS || 6)),
  retentionWarnDays: Math.max(1, Number(process.env.RETENTION_WARN_DAYS || 30)),
  setupToken: process.env.SETUP_TOKEN || '',
  autoMigrate: process.env.AUTO_MIGRATE !== 'false',
  uploadLimit: Number(process.env.UPLOAD_LIMIT_MB || 5)
};

if (!config.databaseUrl) throw new Error('Falta DATABASE_URL en el archivo .env');
if (!config.csrfSecret || config.csrfSecret.length < 32) {
  throw new Error('CSRF_SECRET debe tener al menos 32 caracteres');
}
if (production && !config.mail.host) {
  console.warn('AVISO: SMTP no configurado. El administrador deberá activar cuentas manualmente.');
}

module.exports = Object.freeze(config);
