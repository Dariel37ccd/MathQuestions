'use strict';
/**
 * Pruebas de integración de seguridad (roles, último administrador, restablecimientos…).
 *
 * Se ejecutan contra una base de datos DESECHABLE. Por seguridad el script se niega a
 * correr si TEST_DATABASE_URL no existe o si el nombre de la base no contiene "test",
 * porque al empezar BORRA y recrea el esquema.
 *
 *   TEST_DATABASE_URL=postgresql://usuario@localhost:5432/mathquest_test npm test
 *
 * Ninguna contraseña está escrita aquí: cada ejecución genera claves aleatorias.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const dbUrl = process.env.TEST_DATABASE_URL;
if (!dbUrl || !/test/i.test(new URL(dbUrl).pathname)) {
  console.log('SALTADO: define TEST_DATABASE_URL apuntando a una base cuyo nombre contenga "test".');
  process.exit(0);
}

// Configuración de prueba (antes de cargar el servidor). dotenv no pisa variables ya definidas.
process.env.DATABASE_URL = dbUrl;
process.env.NODE_ENV = 'test';
process.env.CSRF_SECRET = crypto.randomBytes(32).toString('hex');
process.env.BCRYPT_ROUNDS = '4';
process.env.APP_ORIGIN = 'http://127.0.0.1';
process.env.INSTITUTION_DOMAIN = 'donbosco.edu.ec';
process.env.ADMIN_EMAIL = 'admin.prueba1@donbosco.edu.ec';
process.env.SMTP_HOST = '';
process.env.COOKIE_SECURE = 'false';
const SETUP_TOKEN = require('node:crypto').randomBytes(24).toString('hex');
process.env.SETUP_TOKEN = SETUP_TOKEN;

const bcrypt = require('bcryptjs');
const { pool } = require('../src/db');
const app = require('../server');

const rand = (n = 10) => crypto.randomBytes(n).toString('base64url');
let server;
let base;

/** Cliente HTTP mínimo con jar de cookies y cabecera CSRF. */
class Client {
  constructor() { this.cookies = new Map(); this.csrf = null; }
  async raw(method, url, body) {
    const headers = { cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ') };
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (method !== 'GET') {
      if (!this.cookies.has('mathquest_csrf')) {
        const first = await fetch(`${base}/api/auth/csrf`, { headers: { cookie: headers.cookie } });
        this.store(first);
        headers.cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
      }
      headers['x-csrf-token'] = this.cookies.get('mathquest_csrf');
    }
    const res = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    this.store(res);
    const type = res.headers.get('content-type') || '';
    const data = type.includes('json') ? await res.json() : await res.text();
    return { status: res.status, data };
  }
  store(res) {
    for (const line of res.headers.getSetCookie()) {
      const [pair] = line.split(';');
      const i = pair.indexOf('=');
      const k = pair.slice(0, i); const v = pair.slice(i + 1);
      if (/Max-Age=0|Expires=Thu, 01 Jan 1970/i.test(line)) this.cookies.delete(k); else this.cookies.set(k, v);
    }
  }
  get(url) { return this.raw('GET', url); }
  post(url, body = {}) { return this.raw('POST', url, body); }
  put(url, body = {}) { return this.raw('PUT', url, body); }
  del(url, body = {}) { return this.raw('DELETE', url, body); }
  async login(email, password) { return this.post('/api/auth/acceso', { email, password }); }
}

async function createUser(email, password, { rol, nombres = 'Nombre', apellidos = 'Apellido', estado = 'ACTIVA' } = {}) {
  const hash = await bcrypt.hash(password, 4);
  const r = await pool.query(
    `INSERT INTO usuarios (email, nombres, apellidos, password_hash, estado, verificado_en)
     VALUES ($1,$2,$3,$4,$5::estado_cuenta, CASE WHEN $6 THEN NOW() END) RETURNING id`,
    [email, nombres, apellidos, hash, estado, estado === 'ACTIVA']
  );
  if (rol) await pool.query('INSERT INTO correos_autorizados (email, rol) VALUES ($1,$2)', [email, rol]);
  return r.rows[0].id;
}

const pw = { admin: rand(16), admin2: rand(16), doc: rand(16), doc2: rand(16), est: '1234', est2: '4321' };
const mail = {
  admin: 'admin.prueba1@donbosco.edu.ec', admin2: 'admin.prueba2@donbosco.edu.ec',
  doc: 'docente.uno1@donbosco.edu.ec', doc2: 'docente.dos2@donbosco.edu.ec',
  est: 'alumno.uno3@donbosco.edu.ec', est2: 'alumno.dos4@donbosco.edu.ec'
};

test.before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await pool.query(fs.readFileSync(path.join(__dirname, '..', 'sql', '01_esquema.sql'), 'utf8'));
  await new Promise(resolve => { server = app.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
  await createUser(mail.admin, pw.admin, { rol: 'ADMINISTRADOR' });
  await createUser(mail.doc, pw.doc, { rol: 'DOCENTE' });
  await createUser(mail.doc2, pw.doc2, { rol: 'DOCENTE' });
  await createUser(mail.est, pw.est);
  await createUser(mail.est2, pw.est2);
});

test.after(async () => {
  await new Promise(resolve => server.close(resolve));
  await pool.end();
});

test('1. Un ESTUDIANTE NO puede entrar a rutas de docente ni de administrador (403)', async () => {
  const c = new Client();
  assert.equal((await c.login(mail.est, pw.est)).status, 200);
  const prohibidas = [
    ['GET', '/api/docente/evaluaciones'], ['GET', '/api/docente/estudiantes'], ['GET', '/api/docente/plantilla'],
    ['GET', '/api/docente/banco-preguntas'], ['GET', '/api/docente/notificaciones'],
    ['POST', '/api/cursos'], ['GET', '/api/estudiantes'],
    ['GET', '/api/admin/resumen'], ['GET', '/api/admin/correos-autorizados'], ['GET', '/api/admin/estudiantes'],
    ['GET', '/api/admin/auditoria'], ['GET', '/api/admin/cursos'], ['GET', '/api/admin/pendientes'],
    ['POST', '/api/admin/correos-autorizados', { email: 'x.y1@donbosco.edu.ec', rol: 'DOCENTE' }]
  ];
  for (const [method, url, body] of prohibidas) {
    const r = await c.raw(method, url, method === 'GET' ? undefined : (body || {}));
    assert.equal(r.status, 403, `${method} ${url} debía dar 403 y dio ${r.status}`);
  }
  // Sin sesión: 401
  assert.equal((await new Client().get('/api/admin/resumen')).status, 401);
});

test('2. Un DOCENTE NO entra a rutas de administrador, pero sí a las de docente', async () => {
  const c = new Client();
  assert.equal((await c.login(mail.doc, pw.doc)).status, 200);
  assert.equal((await c.get('/api/admin/resumen')).status, 403);
  assert.equal((await c.get('/api/admin/auditoria')).status, 403);
  assert.equal((await c.get('/api/docente/evaluaciones')).status, 200);
});

test('3. El ADMINISTRADOR entra a todo y recibe el resumen', async () => {
  const c = new Client();
  assert.equal((await c.login(mail.admin, pw.admin)).status, 200);
  const r = await c.get('/api/admin/resumen');
  assert.equal(r.status, 200);
  for (const k of ['cursos', 'estudiantes', 'matriculados', 'docentes', 'notas']) assert.ok(k in r.data.summary, `falta ${k}`);
  assert.equal((await c.get('/api/docente/evaluaciones')).status, 200);
});

test('4. NO se puede quitar al último administrador (ni por borrado ni degradando el rol)', async () => {
  const admin = new Client();
  await admin.login(mail.admin, pw.admin);
  const list = (await admin.get('/api/admin/correos-autorizados')).data.entries;
  const self = list.find(e => e.email === mail.admin);

  // a) borrar
  let r = await admin.del(`/api/admin/correos-autorizados/${self.id}`, { password: pw.admin, confirmacion: 'RETIRAR' });
  assert.equal(r.status, 409, 'borrar al único admin debe dar 409');

  // b) degradar a DOCENTE re-enviando el correo con otro rol
  r = await admin.post('/api/admin/correos-autorizados', { email: mail.admin, rol: 'DOCENTE', password: pw.admin });
  assert.equal(r.status, 409, 'degradar al único admin debe dar 409');
  const still = await pool.query("SELECT rol, activo FROM correos_autorizados WHERE email = $1", [mail.admin]);
  assert.equal(still.rows[0].rol, 'ADMINISTRADOR');
  assert.equal(still.rows[0].activo, true);

  // c) con la contraseña incorrecta no se agrega otro admin
  r = await admin.post('/api/admin/correos-autorizados', { email: mail.admin2, rol: 'ADMINISTRADOR', password: 'incorrecta-incorrecta' });
  assert.equal(r.status, 400);

  // d) con un segundo admin activo, ya se puede quitar uno; el último vuelve a estar protegido
  await createUser(mail.admin2, pw.admin2, { rol: 'ADMINISTRADOR' });
  const list2 = (await admin.get('/api/admin/correos-autorizados')).data.entries;
  const second = list2.find(e => e.email === mail.admin2);
  r = await admin.del(`/api/admin/correos-autorizados/${second.id}`, { password: pw.admin, confirmacion: 'RETIRAR' });
  assert.equal(r.status, 200);
  r = await admin.del(`/api/admin/correos-autorizados/${self.id}`, { password: pw.admin, confirmacion: 'RETIRAR' });
  assert.equal(r.status, 409);

  // e) todo quedó en la auditoría
  const aud = await pool.query("SELECT accion FROM auditoria WHERE accion = 'QUITAR_ADMINISTRADOR'");
  assert.equal(aud.rowCount, 1);
});

test('5. Quitar un correo de la lista corta el acceso de docente DE INMEDIATO', async () => {
  const admin = new Client(); await admin.login(mail.admin, pw.admin);
  const doc = new Client(); await doc.login(mail.doc2, pw.doc2);
  assert.equal((await doc.get('/api/docente/evaluaciones')).status, 200);
  const entry = (await admin.get('/api/admin/correos-autorizados')).data.entries.find(e => e.email === mail.doc2);
  const r = await admin.del(`/api/admin/correos-autorizados/${entry.id}`, { password: pw.admin, confirmacion: 'RETIRAR' });
  assert.equal(r.status, 200);
  assert.equal((await doc.get('/api/docente/evaluaciones')).status, 403, 'la misma sesión debe perder el rol al instante');
  // se vuelve a autorizar para las demás pruebas
  await admin.post('/api/admin/correos-autorizados', { email: mail.doc2, rol: 'DOCENTE' });
});

test('6. Registro: avisa si el correo ya existe; el estudiante queda activo al registrarse', async () => {
  const a = new Client(); const b = new Client();
  const nuevo = 'nuevo.alumno55@donbosco.edu.ec';
  const r1 = await a.post('/api/auth/registro', { email: nuevo, password: '2468', nombres: 'Ana', apellidos: 'Nuevo' });
  const r2 = await b.post('/api/auth/registro', { email: mail.est, password: '2468', nombres: 'Ana', apellidos: 'Nuevo' });
  assert.equal(r1.status, 202); assert.equal(r2.status, 409);
  assert.equal(r2.data.code, 'CORREO_REPETIDO');
  // el estudiante entra al instante, sin esperar activación
  assert.equal((await new Client().login(nuevo, '2468')).status, 200);
  // dominio ajeno
  const bad = await a.post('/api/auth/registro', { email: 'otro.persona1@gmail.com', password: '2468', nombres: 'A', apellidos: 'B' });
  assert.equal(bad.status, 400);
  // formato inválido
  const bad2 = await a.post('/api/auth/registro', { email: 'sinpunto@donbosco.edu.ec', password: '2468', nombres: 'A', apellidos: 'B' });
  assert.equal(bad2.status, 400);
  // un docente exige 12 caracteres
  const bad3 = await a.post('/api/auth/registro', { email: 'docente.dos2@donbosco.edu.ec', password: '123456', nombres: 'A', apellidos: 'B' });
  assert.equal(bad3.status, 400);
});

test('7. Bloqueo temporal tras varios intentos fallidos; no revela si el correo existe', async () => {
  const c = new Client();
  const miss = await c.login('fantasma.nadie9@donbosco.edu.ec', 'zzzzzzzz');
  const wrong = await c.login(mail.est2, 'mal-mal');
  assert.equal(miss.status, 401); assert.equal(wrong.status, 401);
  assert.equal(miss.data.error, wrong.data.error, 'mismo mensaje para correo inexistente y clave errónea');
  for (let i = 0; i < 5; i++) await c.login(mail.est2, `mal-${i}-mal`);
  const locked = await c.login(mail.est2, pw.est2); // clave correcta pero bloqueada
  assert.equal(locked.status, 401);
  await pool.query('UPDATE usuarios SET bloqueado_hasta = NULL, intentos_fallidos = 0 WHERE email = $1', [mail.est2]);
});

test('8. Matrícula, rutas del docente solo para SUS cursos y restablecimiento de clave', async () => {
  const doc = new Client(); await doc.login(mail.doc, pw.doc);
  const doc2 = new Client(); await doc2.login(mail.doc2, pw.doc2);
  const est = new Client(); await est.login(mail.est, pw.est);

  const created = await doc.post('/api/cursos', { nombre: 'Tercero B Matemáticas vespertina', modo: 'CLAVE', clave: 'abcd', publico: true });
  assert.equal(created.status, 201);
  const curso = created.data.course;
  assert.match(curso.code, /^MATE-[A-Z0-9]+$/);
  assert.equal(JSON.stringify(created.data).includes('clave_hash'), false);

  // clave del curso incorrecta / correcta
  assert.equal((await est.post('/api/cursos/unirse', { codigo: curso.code, clave: 'mala' })).status, 403);
  const joined = await est.post('/api/cursos/unirse', { codigo: curso.code, clave: 'abcd' });
  assert.equal(joined.status, 200); assert.equal(joined.data.enrolled, true);
  // clave de máximo 4 letras o números; y los cursos se buscan/unen por nombre (id), no por código
  assert.equal((await doc.post('/api/cursos', { nombre: 'Curso largo', modo: 'CLAVE', clave: 'abcde' })).status, 400);
  const found = await est.get('/api/cursos?q=' + encodeURIComponent('matemáticas vesp'));
  assert.ok(found.data.courses.some(c => c.id === curso.id));
  assert.equal((await est.post('/api/cursos/unirse', { cursoId: curso.id, clave: 'abcd' })).status, 200);

  // otro docente no ve ese curso ni sus estudiantes
  assert.equal((await doc2.get(`/api/cursos/${curso.id}/estudiantes`)).status, 403);
  const lista = await doc2.get('/api/docente/estudiantes');
  assert.equal(lista.data.students.length, 0);

  // el otro docente NO puede restablecer ni desbloquear a un estudiante ajeno
  const estId = (await pool.query('SELECT id FROM usuarios WHERE email = $1', [mail.est])).rows[0].id;
  assert.equal((await doc2.post(`/api/docente/estudiantes/${estId}/restablecer`, { modo: 'TEMPORAL' })).status, 403);
  assert.equal((await doc2.post(`/api/docente/estudiantes/${estId}/desbloquear`)).status, 403);

  // nueva clave escrita dos veces: si no coinciden, se rechaza
  let r = await doc.post(`/api/docente/estudiantes/${estId}/restablecer`, { modo: 'NUEVA', nueva: '9999', confirmar: '9998' });
  assert.equal(r.status, 400);
  // nueva clave correcta
  r = await doc.post(`/api/docente/estudiantes/${estId}/restablecer`, { modo: 'NUEVA', nueva: '9999', confirmar: '9999' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(JSON.stringify(r.data).includes('9999'), false, 'la respuesta no debe repetir la clave');
  // la sesión anterior del niño murió y debe cambiarla al entrar
  assert.equal((await est.get('/api/cursos/mios')).status, 401);
  const e2 = new Client();
  const login = await e2.login(mail.est, '9999');
  assert.equal(login.status, 200);
  assert.equal((await e2.get('/api/cursos/mios')).status, 403, 'bloqueado hasta cambiar la clave');
  assert.equal((await e2.get('/api/cursos/mios')).data.code, 'CAMBIO_OBLIGATORIO');
  const ch = await e2.post('/api/auth/cambiar-clave', { actual: '9999', nueva: '9999', confirmar: '9999' });
  assert.equal(ch.status, 400, 'la clave nueva debe ser distinta de la temporal');
  const ch2 = await e2.post('/api/auth/cambiar-clave', { actual: '9999', nueva: '7531', confirmar: '7531' });
  assert.equal(ch2.status, 200);
  assert.equal((await e2.get('/api/cursos/mios')).status, 200);

  // clave temporal de un solo uso
  r = await doc.post(`/api/docente/estudiantes/${estId}/restablecer`, { modo: 'TEMPORAL' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.ok(r.data.resetToken || r.data.temporary);
  const e3 = new Client();
  assert.equal((await e3.login(mail.est, '7531')).status, 401, 'la clave vieja ya no sirve');
  // la clave temporal en sí nunca queda en la auditoría
  const aud = await pool.query("SELECT detalles::text AS d FROM auditoria WHERE accion = 'RESTABLECER_CLAVE'");
  assert.equal(aud.rowCount, 2);
  for (const row of aud.rows) assert.equal(row.d.includes(r.data.temporary || 'NO_EXISTE'), false);
  // el token de un solo uso sirve una vez
  if (r.data.resetToken) {
    const t1 = await new Client().post('/api/auth/restablecer-temporal', { token: r.data.resetToken, nueva: '2222', confirmar: '2222' });
    assert.equal(t1.status, 200, JSON.stringify(t1.data));
    const t2 = await new Client().post('/api/auth/restablecer-temporal', { token: r.data.resetToken, nueva: '3333', confirmar: '3333' });
    assert.equal(t2.status, 400);
  }
});

test('9. ESCALADA: un docente matriculado como "estudiante" NO puede ser restablecido por otro docente', async () => {
  const doc = new Client(); await doc.login(mail.doc, pw.doc);
  const doc2 = new Client(); await doc2.login(mail.doc2, pw.doc2);
  const cursoDoc = (await doc.get('/api/cursos/mios')).data.courses[0];
  // doc2 intenta matricularse como alumno en el curso de doc
  await doc2.post('/api/cursos/unirse', { codigo: cursoDoc.code, clave: 'abcd' });
  const doc2Id = (await pool.query('SELECT id FROM usuarios WHERE email = $1', [mail.doc2])).rows[0].id;
  let m = await pool.query("SELECT 1 FROM matriculas WHERE estudiante_id = $1", [doc2Id]);
  assert.equal(m.rowCount, 0, 'un docente no debería poder matricularse como estudiante');
  // Defensa en profundidad: aunque la matrícula existiera (insertada a mano), el otro docente no puede tocarlo.
  await pool.query("INSERT INTO matriculas (curso_id, estudiante_id, estado) VALUES ($1,$2,'ACTIVA')", [cursoDoc.id, doc2Id]);
  m = await pool.query("SELECT 1 FROM matriculas WHERE estudiante_id = $1", [doc2Id]);
  // Aunque la matrícula existiera, doc no debe poder tocar a otro docente:
  const r = await doc.post(`/api/docente/estudiantes/${doc2Id}/restablecer`, { modo: 'NUEVA', nueva: '1111', confirmar: '1111' });
  assert.equal(r.status, 403, `un docente no puede restablecer a otro docente (matrícula=${m.rowCount})`);
  assert.equal((await doc.post(`/api/docente/estudiantes/${doc2Id}/desbloquear`)).status, 403);
  await pool.query('DELETE FROM matriculas WHERE estudiante_id = $1', [doc2Id]);
});

test('9b. Una clave temporal VENCIDA ya no sirve para entrar', async () => {
  const email = 'alumno.cinco7@donbosco.edu.ec';
  await createUser(email, '1357');
  await pool.query("UPDATE usuarios SET debe_cambiar_clave = TRUE, clave_temporal_expira_en = NOW() - INTERVAL '1 minute' WHERE email = $1", [email]);
  assert.equal((await new Client().login(email, '1357')).status, 401);
  await pool.query("UPDATE usuarios SET clave_temporal_expira_en = NOW() + INTERVAL '1 hour' WHERE email = $1", [email]);
  assert.equal((await new Client().login(email, '1357')).status, 200);
});

test('9c. Un docente con clave corta (<12) debe cambiarla al entrar', async () => {
  const email = 'docente.corto6@donbosco.edu.ec';
  await createUser(email, 'corta1', { rol: 'DOCENTE' });
  const c = new Client();
  const r = await c.login(email, 'corta1');
  assert.equal(r.status, 200);
  assert.equal((await c.get('/api/docente/evaluaciones')).data.code, 'CAMBIO_OBLIGATORIO');
});

test('10. Un estudiante expulsado NO puede volver a entrar borrando su matrícula', async () => {
  const doc = new Client(); await doc.login(mail.doc, pw.doc);
  const est = new Client(); await est.login(mail.est2, pw.est2);
  const curso = (await doc.get('/api/cursos/mios')).data.courses[0];
  assert.equal((await est.post('/api/cursos/unirse', { codigo: curso.code, clave: 'abcd' })).status, 200);
  const rows = (await doc.get(`/api/cursos/${curso.id}/estudiantes`)).data.students;
  const mine = rows.find(s => s.email === mail.est2);
  assert.equal((await doc.post(`/api/cursos/${curso.id}/matriculas/${mine.matricula_id}`, { accion: 'EXPULSAR' })).status, 200);
  await est.post(`/api/cursos/${curso.id}/salir`, {});
  const again = await est.post('/api/cursos/unirse', { codigo: curso.code, clave: 'abcd' });
  assert.equal(again.status, 403, 'seguía expulsado');
});

test('11. La respuesta correcta NUNCA viaja al navegador del niño', async () => {
  const doc = new Client(); await doc.login(mail.doc, pw.doc);
  const est = new Client(); await est.login(mail.est, '2222').catch(() => {});
  // el estudiante 1 ya cambió su clave en pruebas previas; usamos uno limpio
  const limpio = 'alumno.tres8@donbosco.edu.ec';
  await createUser(limpio, '5555');
  const curso = (await doc.get('/api/cursos/mios')).data.courses[0];
  const s = new Client(); await s.login(limpio, '5555');
  await s.post('/api/cursos/unirse', { codigo: curso.code, clave: 'abcd' });
  const ev = await doc.post('/api/docente/evaluaciones', {
    titulo: 'Sumas', tipo: 'EXAMEN', cursoId: curso.id, duracionMinutos: 20,
    preguntas: [{ enunciado: '2 + 3', opciones: [{ etiqueta: 'A', texto: '4' }, { etiqueta: 'B', texto: '5' }, { etiqueta: 'C', texto: '6' }, { etiqueta: 'D', texto: '7' }], respuestaCorrecta: 'B' }]
  });
  assert.equal(ev.status, 201, JSON.stringify(ev.data));
  const id = ev.data.evaluation.id;
  assert.equal((await doc.post(`/api/docente/evaluaciones/${id}/publicar`)).status, 200);

  const detalle = await s.get(`/api/estudiante/evaluaciones/${id}`);
  assert.equal(detalle.status, 200);
  const txt = JSON.stringify(detalle.data);
  assert.equal(/respuestaCorrecta|es_correcta|opcion_id|correct/i.test(txt), false, 'se filtró información de la respuesta');
  const lista = JSON.stringify((await s.get('/api/estudiante/evaluaciones')).data);
  assert.equal(/respuestaCorrecta|correct/i.test(lista), false);

  const intento = await s.post(`/api/estudiante/evaluaciones/${id}/intentos`);
  assert.equal(intento.status, 200);
  assert.equal(/respuestaCorrecta|correct/i.test(JSON.stringify(intento.data)), false);
  const q = intento.data.evaluation.questions[0];
  const opB = q.opciones.find(o => o.etiqueta === 'B');
  const fin = await s.post(`/api/estudiante/intentos/${intento.data.intentoId}/entregar`, { respuestas: [{ preguntaId: q.id, opcionId: opB.id }] });
  assert.equal(fin.status, 200, JSON.stringify(fin.data));
  assert.equal(fin.data.result.percentage, 100);

  // el docente recibe la alerta de primer completado, con el resultado
  const notis = (await doc.get('/api/docente/notificaciones')).data.notifications;
  assert.ok(notis.some(n => n.mensaje.includes('100%')), 'falta la alerta al docente');

  // el docente sí ve la respuesta correcta al editar
  const det = await doc.get(`/api/docente/evaluaciones/${id}`);
  assert.equal(det.data.evaluation.questions[0].respuestaCorrecta, 'B');

  // un docente ajeno no ve la evaluación
  const doc2 = new Client(); await doc2.login(mail.doc2, pw.doc2);
  assert.equal((await doc2.get(`/api/docente/evaluaciones/${id}`)).status, 403);
});

test('11b. Retención: marca de descarga, aviso previo al docente y borrado automático', async () => {
  const { runRetention } = require('../src/retention');
  const doc = new Client(); await doc.login(mail.doc, pw.doc);
  const curso = (await doc.get('/api/cursos/mios')).data.courses[0];
  const notas = async () => (await doc.get(`/api/docente/cursos/${curso.id}/notas`)).data.grades;
  let lista = await notas();
  assert.ok(lista.length >= 1, 'debe haber una nota del test anterior');
  assert.equal(lista[0].descargada, false, 'al inicio está sin descargar');
  // nota con 5,5 meses de antigüedad -> entra en la ventana de aviso (30 días antes de los 6 meses)
  await pool.query("UPDATE calificaciones SET actualizado_en = NOW() - INTERVAL '5 months 15 days' WHERE curso_id = $1", [curso.id]);
  let r = await runRetention();
  assert.ok(r.avisados >= 1 && r.borradas === 0, JSON.stringify(r));
  const avisos = (await doc.get('/api/docente/notificaciones')).data.notifications.filter(n => n.tipo === 'RETENCION');
  assert.equal(avisos.length, 1);
  assert.match(avisos[0].mensaje, /AÚN NO/);
  // no se duplica el aviso al volver a correr
  await runRetention();
  assert.equal((await doc.get('/api/docente/notificaciones')).data.notifications.filter(n => n.tipo === 'RETENCION').length, 1);
  assert.equal((await notas()).length, lista.length, 'todavía no se borra nada');
  // el docente descarga el CSV -> queda marcada
  assert.equal((await doc.get(`/api/docente/cursos/${curso.id}/notas/csv`)).status, 200);
  assert.equal((await notas()).every(n => n.descargada), true);
  // un docente ajeno no puede marcar notas de este curso
  const doc2 = new Client(); await doc2.login(mail.doc2, pw.doc2);
  assert.equal((await doc2.post(`/api/docente/cursos/${curso.id}/notas/marcar-descargadas`)).status, 403);
  // pasan los 6 meses -> borrado definitivo con auditoría sin datos personales
  await pool.query("UPDATE calificaciones SET actualizado_en = NOW() - INTERVAL '7 months' WHERE curso_id = $1", [curso.id]);
  r = await runRetention();
  assert.equal(r.borradas, 0, 'con el aviso recién enviado no se borra todavía (mínimo 7 días)');
  assert.equal((await notas()).length, lista.length);
  await pool.query("UPDATE calificaciones SET aviso_borrado_en = NOW() - INTERVAL '8 days' WHERE curso_id = $1", [curso.id]);
  r = await runRetention();
  assert.ok(r.borradas >= 1, JSON.stringify(r));
  assert.equal((await notas()).length, 0);
  const left = await pool.query('SELECT COUNT(*)::int AS n FROM calificaciones WHERE curso_id = $1', [curso.id]);
  assert.equal(left.rows[0].n, 0);
  const aud = await pool.query("SELECT detalles FROM auditoria WHERE accion = 'PURGA_AUTOMATICA'");
  assert.ok(aud.rowCount >= 1);
  assert.deepEqual(Object.keys(aud.rows[0].detalles).sort(), ['borradas', 'meses']);
});

test('12. Importación: se detecta cuando falta la opción o la respuesta', async () => {
  const { parseQuestionText } = require('../src/importers');
  assert.throws(() => parseQuestionText('PREGUNTA 1: 2 + 2\nA) 3\nB) 4\nC) 5\nRESPUESTA: B'), (e) => e.status === 422 && e.details.errors.some(x => /opción D/.test(x)));
  assert.throws(() => parseQuestionText('PREGUNTA 1: 2 + 2\nA) 3\nB) 4\nC) 5\nD) 6'), (e) => e.details.errors.some(x => /respuesta/i.test(x)));
  const ok = parseQuestionText('1. 2 + 2\nA) 3\nB) 4\nC) 5\nD) 6\nRespuesta: B) 4');
  assert.equal(ok.questions[0].respuestaCorrecta, 'B');
  assert.equal(ok.questions[0].enunciado, '2 + 2');
  const v = require('../src/assessments').validateQuestions;
  assert.throws(() => v([{ visual: 'fresa', enunciado: '¿Cuánto es 2 + 2?', opciones: ok.questions[0].opciones, respuestaCorrecta: 'B' }]));
  assert.equal(v([{ visual: 'fresa', enunciado: '2 + 2', opciones: ok.questions[0].opciones, respuestaCorrecta: 'B' }])[0].visual, 'fresa');
});

test('13. Quien nunca fue autorizado no puede darse rol de docente enviando datos propios', async () => {
  const est = new Client();
  await createUser('alumno.cuatro9@donbosco.edu.ec', '6666');
  await est.login('alumno.cuatro9@donbosco.edu.ec', '6666');
  const r = await est.post('/api/cursos', { nombre: 'x', rol: 'ADMINISTRADOR', role: 'ADMINISTRADOR' });
  assert.equal(r.status, 403);
  const s = await est.get('/api/auth/sesion');
  assert.equal(s.data.user.role, 'ESTUDIANTE');
});

test('14. El progreso del estudiante se guarda y se recupera (y es solo suyo)', async () => {
  const a = new Client(); await a.login('alumno.tres8@donbosco.edu.ec', '5555');
  const data = { player: { score: 42, badges: ['a'] }, progress: { suma: { n1: 3 } } };
  assert.equal((await a.post('/api/progreso', { data })).status, 200);
  assert.deepEqual((await a.get('/api/progreso')).data.data, data);
  // el formato antiguo (correo como texto) se rechaza en vez de guardarse mal
  assert.equal((await a.post('/api/progreso', { data: 'alumno.tres8@donbosco.edu.ec' })).status, 400);
  const b = new Client(); await b.login('alumno.cuatro9@donbosco.edu.ec', '6666');
  assert.equal((await b.get('/api/progreso')).data.data, null, 'no debe ver el progreso de otro niño');
});

test('15. Primera configuración por navegador: protegida, de un solo uso y sin contraseñas fijas', async () => {
  const c = new Client();
  // con el administrador ya activo, la página está cerrada
  assert.equal((await c.get('/api/setup/estado')).data.available, false);
  assert.equal((await c.post('/api/setup/admin', { token: SETUP_TOKEN, password: rand(16), confirmar: 'x' })).status, 404);

  // simulamos una instalación sin administrador
  await pool.query('DELETE FROM usuarios WHERE email = $1', [mail.admin]).catch(() => {});
  await pool.query("UPDATE usuarios SET eliminado_en = NOW() WHERE email = $1", [mail.admin]);
  assert.equal((await c.get('/api/setup/estado')).data.available, true);

  const nueva = rand(16);
  assert.equal((await c.post('/api/setup/admin', { token: 'codigo-equivocado-codigo-equivocado', password: nueva, confirmar: nueva })).status, 403);
  assert.equal((await c.post('/api/setup/admin', { token: SETUP_TOKEN, password: 'corta', confirmar: 'corta' })).status, 400);
  assert.equal((await c.post('/api/setup/admin', { token: SETUP_TOKEN, password: nueva, confirmar: nueva + 'x' })).status, 400);
  const ok = await c.post('/api/setup/admin', { token: SETUP_TOKEN, password: nueva, confirmar: nueva });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));

  // la contraseña quedó solo como hash, y ya puede entrar como administrador
  const row = (await pool.query('SELECT password_hash FROM usuarios WHERE email = $1', [mail.admin])).rows[0];
  assert.match(row.password_hash, /^\$2[aby]\$/);
  const adm = new Client();
  assert.equal((await adm.login(mail.admin, nueva)).status, 200);
  assert.equal((await adm.get('/api/admin/resumen')).status, 200);

  // y la página se cerró sola
  assert.equal((await c.get('/api/setup/estado')).data.available, false);
  assert.equal((await c.post('/api/setup/admin', { token: SETUP_TOKEN, password: nueva, confirmar: nueva })).status, 404);
});

test('16. Un borrador se puede guardar otra vez y luego publicar', async () => {
  const doc = new Client(); await doc.login(mail.doc, pw.doc);
  const op = [1, 2, 3, 4].map((n, i) => ({ etiqueta: 'ABCD'[i], texto: String(n) }));
  const preguntas = [{ visual: 'fresa', enunciado: '1 + 1', opciones: op, respuestaCorrecta: 'B' }];
  const created = await doc.post('/api/docente/evaluaciones', { titulo: 'Borrador doble', tipo: 'EXAMEN', preguntas });
  assert.equal(created.status, 201);
  const id = created.data.evaluation.id;
  const again = await doc.put('/api/docente/evaluaciones/' + id, { titulo: 'Borrador doble 2', tipo: 'EXAMEN', preguntas });
  assert.equal(again.status, 200);
  assert.equal((await doc.post(`/api/docente/evaluaciones/${id}/publicar`, {})).status, 200);
});

test('17. Un nivel lleva operación, sin tiempo ni descripción, y el estudiante lo ve en su tema', async () => {
  const doc = new Client(); await doc.login(mail.doc, pw.doc);
  const op = [1, 2, 3, 4].map((n, i) => ({ etiqueta: 'ABCD'[i], texto: String(n) }));
  const preguntas = [{ visual: 'manzana', enunciado: '1 + 1', opciones: op, respuestaCorrecta: 'B' }];
  assert.equal((await doc.post('/api/docente/evaluaciones', { titulo: 'Sin operación', tipo: 'NIVEL', preguntas })).status, 400);
  const created = await doc.post('/api/docente/evaluaciones', { titulo: 'Sumas fáciles', tipo: 'NIVEL', tema: 'suma', descripcion: 'x', duracionMinutos: 30, aperturaEn: '2030-01-01T00:00:00Z', preguntas });
  assert.equal(created.status, 201);
  assert.equal(created.data.evaluation.topic, 'suma');
  assert.equal(created.data.evaluation.minutes, 0);
  assert.equal(created.data.evaluation.opensAt, null);
  const id = created.data.evaluation.id;
  assert.equal((await doc.post(`/api/docente/evaluaciones/${id}/publicar`, {})).status, 200);
  await createUser('nivel.alumno1@donbosco.edu.ec', '1234', { rol: 'ESTUDIANTE' });
  const est = new Client(); await est.login('nivel.alumno1@donbosco.edu.ec', '1234');
  const lr = await est.get('/api/niveles');
  const levels = lr.data.levels;
  assert.ok(levels.some(l => l.id === id && l.topic === 'suma'));
  // invitado (sin cuenta): ve el nivel general, no recibe la respuesta correcta y se corrige sin guardar
  const guest = new Client();
  assert.ok((await guest.get('/api/niveles')).data.levels.some(l => l.id === id));
  const play = await guest.get(`/api/niveles/${id}/jugar`);
  assert.equal(play.status, 200);
  assert.equal(JSON.stringify(play.data).includes('respuesta'), false);
  const q = play.data.questions[0];
  const right = q.opciones.find(o => o.texto === '2');
  const graded = await guest.post(`/api/niveles/${id}/corregir`, { respuestas: [{ preguntaId: q.id, opcionId: right.id }] });
  assert.equal(graded.data.result.correct, 1);
});

