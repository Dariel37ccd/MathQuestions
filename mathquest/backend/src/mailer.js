const nodemailer = require('nodemailer');
const config = require('./config');

const configured = Boolean(config.mail.host && config.mail.from);
const transport = configured
  ? nodemailer.createTransport({
      host: config.mail.host,
      port: config.mail.port,
      secure: config.mail.secure,
      auth: config.mail.user ? { user: config.mail.user, pass: config.mail.pass } : undefined
    })
  : null;

async function sendVerification(email, token) {
  if (!configured) return false;
  const link = `${config.appOrigin}/verificar.html#token=${encodeURIComponent(token)}`;
  await transport.sendMail({
    from: config.mail.from,
    to: email,
    subject: 'Activa tu cuenta de MathQuest',
    text: `Hola. Activa tu cuenta abriendo este enlace. Caduca en 24 horas y solo sirve una vez:\n\n${link}\n\nSi no solicitaste esta cuenta, ignora este mensaje.`
  });
  return true;
}

module.exports = { configured, sendVerification };
