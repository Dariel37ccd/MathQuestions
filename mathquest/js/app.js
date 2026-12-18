/* ============================================================
   MATHQUESTIONS – app.js
   Pantallas y flujo: Splash → Login (Estudiante / Profesor / Invitado) →
   Lobby estilo PhET → Tema → Clase de Don Bosco → Práctica →
   Pruebas en modo quiosco → Panel docente.
============================================================ */
'use strict';

const CFG = window.MQ_CONFIG;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

/* ---------- Estado global ---------- */
const S = {
  role: null,            // 'student' | 'teacher' | null
  guest: false,
  user: null,            // { email, nombre, apellido, curso }
  player: { score: 0, badges: [] },
  progress: {},          // { suma: { stars: {1:3, 2:2} } }
  topic: null, session: null,
  courses: [],           // cursos en los que está inscrito el estudiante
  tab: 'temas', filter: { op: 'all', age: 'all' },
  tTab: 'notas', draft: null, loginMode: 'login'
};

const BADGES = [
  { id: 'first',  icon: '⭐', name: 'Primera respuesta' },
  { id: 'garden5', icon: '🌼', name: 'Jardín florido (5 seguidas)' },
  { id: 'star3',  icon: '🌟', name: 'Tres estrellas' },
  { id: 'help',   icon: '💡', name: 'Pidió ayuda a Don Bosco' },
  { id: 'suma',   icon: '➕', name: 'Maestro de las sumas' },
  { id: 'resta',  icon: '➖', name: 'Maestro de las restas' },
  { id: 'multiplicacion', icon: '✖️', name: 'Maestro de la multiplicación' },
  { id: 'division', icon: '➗', name: 'Maestro de la división' }
];

/* ---------- Utilidades de interfaz ---------- */
let keepVoice = '';   // clave que ya está sonando y debe continuar en la pantalla siguiente
function show(name) {
  if (!(keepVoice && Voice.isSaying(keepVoice))) Voice.stop();
  keepVoice = '';
  $$('.screen').forEach(s => s.classList.toggle('active', s.id === 'screen-' + name));
  window.scrollTo(0, 0);
}

let toastTimer;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}

function modal(html, { dismiss = true, cls = '' } = {}) {
  const root = $('#modal-root');
  root.innerHTML = `<div class="modal-back"><div class="modal ${cls}" role="dialog" aria-modal="true">${html}</div></div>`;
  const back = root.firstElementChild;
  const api = { el: back, close() { Voice.stop(); root.innerHTML = ''; } };
  if (dismiss) back.addEventListener('click', e => { if (e.target === back) api.close(); });
  return api;
}

const BRAND = `<button class="brand" data-act="home" aria-label="Inicio"><span class="logo-mark">+</span><span class="brand-name">Math<b>Questions</b></span></button>`;

function topbar(nav, active) {
  const who = S.role === 'teacher'
    ? `<span class="who-chip"><span class="avatar">👩‍🏫</span>${esc(S.user.email)}</span>`
    : `<span class="who-chip"><span class="avatar">${S.guest ? '🎈' : '🧒'}</span>${esc(S.guest ? 'Invitado' : S.user.nombre)}</span>`;
  return `<header class="topbar">${BRAND}
    <nav class="nav" aria-label="Secciones">${nav.map(n => `<button class="nav-btn ${n.id === active ? 'active' : ''}" data-nav="${n.id}">${n.label}</button>`).join('')}</nav>
    <div class="who">${who}${S.user && !S.guest ? '<button class="btn btn-ghost btn-sm" data-act="password">🔑 Cambiar contraseña</button>' : ''}<button class="btn btn-ghost btn-sm" data-act="logout">Salir</button></div></header>`;
}

/* ---------- Voz de Don Bosco ---------- */
const lineOf = keys => [].concat(keys).map(k => Voice.line(k)).join(' ');
const speak = (keys, partial = false) => { if (!Voice.isSaying(keys)) return Voice.say(keys, lineOf(keys), partial); };
/** Para botones: avisa si la voz está apagada. */
function hear(keys) {
  if (!Sound.voiceOn()) { toast('La voz de Don Bosco está apagada. Actívala en 🔊.'); return; }
  speak(keys);
}
const sayBtn = key => `<button type="button" class="btn btn-ghost btn-sm say-btn" data-say="${key}">🔊 Escuchar</button>`;
const roleExplain = key => `<div class="role-explain"><p>${esc(Voice.line(key))}</p>${sayBtn(key)}</div>`;
/** Números y signos: suenan solo cuando el niño los toca (o se detiene sobre una opción). */
function bindTokens(root) {
  root.addEventListener('click', e => {
    const t = e.target.closest('[data-n],[data-w]'); if (!t || !root.contains(t)) return;
    const key = t.dataset.w || ('n_' + t.dataset.n);
    if (!Sound.voiceOn()) { toast('La voz de Don Bosco está apagada. Actívala en 🔊.'); return; }
    Voice.say(key, Voice.line(key));
  });
  root.addEventListener('keydown', e => {
    const t = e.target.closest('.seg[data-n]');
    if (t && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); t.click(); }
  });
}
const bindSay = root => $$('[data-say]', root).forEach(b => b.addEventListener('click', () => hear(b.dataset.say)));
const durLabel = m => !m ? 'Tiempo ilimitado' : m === 60 ? '1 hora' : m === 120 ? '2 horas' : `${m} minutos`;

/* ---------- Selector de fruta (representación visual de los números) ---------- */
/** Barra para elegir con qué fruta se cuentan los números. `compacto` = una línea sin título. */
function fruitBar(compact = false) {
  const cur = FruitPref.get();
  const chips = [`<button type="button" class="chipbtn ${cur === 'mixed' ? 'on' : ''}" data-fruit="mixed">🧺 Variadas</button>`]
    .concat(FRUITS.map(f => `<button type="button" class="chipbtn ${cur === f.id ? 'on' : ''}" data-fruit="${f.id}" title="Contar con ${f.label.toLowerCase()}">${f.e}</button>`)).join('');
  return `<div class="fruit-bar ${compact ? 'compact' : ''}"><span class="fb-label">🍎 Cuenta con:</span><div class="chip-row">${chips}</div></div>`;
}
/** Pinta la barra en todos los contenedores .fruit-bar y devuelve el id elegido. */
function paintFruitBars() {
  const cur = FruitPref.get();
  $$('.fruit-bar').forEach(bar => $$('[data-fruit]', bar).forEach(b => b.classList.toggle('on', b.dataset.fruit === cur)));
}
/** Repinta la sesión actual con la fruta recién elegida (los números se transforman al instante). */
function bindFruitBar(root, onPick) {
  $$('.fruit-bar', root).forEach(bar => bar.addEventListener('click', e => {
    const b = e.target.closest('[data-fruit]'); if (!b) return;
    Sound.play('click'); FruitPref.set(b.dataset.fruit); paintFruitBars();
    if (onPick) onPick();
    const f = FruitPref.fruit();
    toast(f ? `${f.e} Ahora cuentas con ${f.label.toLowerCase()}.` : '🧺 Ahora cuentas con frutas variadas.');
  }));
}

/* ---------- Tecla Enter: hace lo mismo que el botón principal de la pantalla ---------- */
document.addEventListener('keydown', e => {
  if (e.key !== 'Enter' || e.isComposing || e.repeat) return;
  const t = e.target, tag = t.tagName, root = $('#modal-root');
  const ok = b => b && !b.disabled && b.offsetParent !== null;
  const press = b => { if (!ok(b)) return false; e.preventDefault(); b.click(); return true; };
  // Con una ventana abierta, Enter acepta su botón principal (aunque el foco siga en el botón que la abrió)
  if (root.children.length) { if (!root.contains(t) || tag === 'INPUT') press($('#modal-root .modal-actions .btn-primary')); return; }
  if (['BUTTON', 'A', 'SELECT', 'TEXTAREA'].includes(tag) || (tag === 'INPUT' && t.form)) return;   // esos ya lo manejan solos
  const scr = $('.screen.active'); if (!scr) return;
  if (scr.id === 'screen-splash') { press($('#sp-start')); return; }
  if (scr.id === 'screen-play') { press($('#qnext')); return; }
  if (scr.id === 'screen-result') { press($('#r-next')) || press($('#r-home')) || press($('#r-back')); return; }
  if (scr.id === 'screen-tutorial') { press($('#bp-next')); return; }
});

/* ---------- Frases y biografía de Don Bosco ---------- */
const quote = (i, cls = '') => `<blockquote class="dbquote ${cls}"><p>“${esc(CFG.FRASES[i])}”</p><cite>— Don Bosco</cite></blockquote>`;

function openBio() {
  Sound.play('click');
  const keys = ['bio_1', 'bio_2', 'bio_3', 'bio_4', 'bio_5', 'bio_6', 'bio_7'];
  let i = 0;
  const m = modal(`<div class="bio">
      <div class="bio-art" id="bio-mascot"></div>
      <div><h2>Don Bosco</h2>
        <p class="bio-text" id="bio-text" aria-live="polite"></p>
        <div class="bio-dots" id="bio-dots" aria-hidden="true"></div></div></div>
    <div class="modal-actions"><button class="btn btn-ghost" id="bio-prev">← Atrás</button>
      <button class="btn btn-ghost" id="bio-hear">🔊 Escuchar</button>
      <button class="btn btn-primary" id="bio-next">Siguiente →</button></div>`, { cls: 'wide' });
  const mm = Mascot.mount($('#bio-mascot'));
  const go = n => {
    i = n;
    $('#bio-text').textContent = Voice.line(keys[i]);
    $('#bio-dots').innerHTML = keys.map((_, j) => `<span class="${j === i ? 'on' : ''}"></span>`).join('');
    $('#bio-prev').disabled = i === 0;
    $('#bio-next').textContent = i === keys.length - 1 ? 'Cerrar ✓' : 'Siguiente →';
    mm.mood('talk', 2500); speak(keys[i]);
  };
  $('#bio-prev').addEventListener('click', () => go(Math.max(0, i - 1)));
  $('#bio-hear').addEventListener('click', () => hear(keys[i]));
  $('#bio-next').addEventListener('click', () => { if (i === keys.length - 1) m.close(); else go(i + 1); });
  go(0);
}

/** Don Bosco abre su biografía al tocarlo (o con el botón). En el juego solo el botón, porque tocarlo allí da ayuda. */
function bioChip(host, { tapOpens = true, mascot = null } = {}) {
  if (tapOpens && mascot) mascot.onTap(openBio);
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'bio-chip'; b.innerHTML = '📖 Conoce a Don Bosco';
  b.addEventListener('click', openBio);
  host.appendChild(b);
}

function bindChrome(root) {
  $$('[data-act="home"]', root).forEach(b => b.addEventListener('click', goHome));
  $$('[data-act="password"]', root).forEach(b => b.addEventListener('click', () => studentPasswordChange(() => {}, false)));
  $$('[data-act="logout"]', root).forEach(b => b.addEventListener('click', logout));
  bindSay(root);
}

function goHome() {
  Sound.play('click');
  if (S.role === 'teacher') location.href = '/panel.html';
  else if (S.role === 'student') renderLobby();
  else renderWelcome();
}

async function logout() {
  await Store.logout();
  Object.assign(S, { role: null, guest: false, user: null, player: { score: 0, badges: [] }, progress: {}, topic: null, session: null, tab: 'temas', tTab: 'notas', draft: null });
  renderWelcome();
}

/* ---------- Progreso ---------- */
const stars = (t, id) => (S.progress[t] && S.progress[t].stars && S.progress[t].stars[id]) || 0;
const levelOpen = (t, id) => {
  if (S.guest) return true;
  const L = topicById(t).levels, i = L.findIndex(l => l.id === id);
  return i <= 0 || stars(t, L[i - 1].id) > 0;
};
const topicDone = t => topicById(t).levels.filter(l => !l.custom).every(l => stars(t, l.id) > 0);   // los niveles extra de profesores no bloquean el siguiente tema
const wasDone = t => topicDone(t) || (S.player.badges || []).includes(t);   // la insignia recuerda el tema aunque reinicies el progreso
const topicOpen = t => S.guest || t === 'suma' || t === 'resta'
  || (t === 'multiplicacion' && wasDone('suma')) || (t === 'division' && wasDone('multiplicacion'));
const doneCount = t => topicById(t).levels.filter(l => stars(t, l.id) > 0).length;

let lastOfflineToast = 0;
function save() {
  if (S.guest || S.role !== 'student') return;           // el invitado nunca guarda
  Store.saveProgress({ player: S.player, progress: S.progress }).then(r => {
    // Sin internet el juego sigue: el progreso queda en este dispositivo y se envía solo al volver la conexión.
    if (r && !r.ok && r.network && Date.now() - lastOfflineToast > 60000) {
      lastOfflineToast = Date.now();
      toast('Sin internet: tu progreso se guardará cuando vuelva la conexión.');
    }
  });
}

function award(id) {
  if (S.player.badges.includes(id)) return;
  S.player.badges.push(id);
  const b = BADGES.find(x => x.id === id);
  if (b) { toast(`${b.icon} ¡Nueva insignia: ${b.name}!`); Sound.play('star'); }
}

/* ============================================================
   1. BIENVENIDA: Estudiante / Profesor / Invitado
============================================================ */
/** Pone la foto de Don Bosco con estudiantes como fondo de pantalla completo (si no carga, queda un degradado verde). */
function wallpaper(el) {
  el.classList.add('wallpaper');
  const u = CFG.LOGIN_BG_URL;
  if (u) el.style.setProperty('--wall', `url("${u}")`);
}

let introSaid = false;
function renderWelcome() {
  const el = $('#screen-welcome'); wallpaper(el);
  el.innerHTML = `
    <header class="topbar simple">${BRAND}<span class="tag">${esc(CFG.MOTTO)}</span></header>
    <section class="stage center">
      <div class="w-hero"><div class="stage-mascot" id="w-mascot"></div></div>
      <div class="stage-main">
        <p class="inst-badge">💚 ${esc(CFG.MOTTO)}</p>
        <h1>¡Aprende matemáticas con <span class="hl">Don Bosco</span>!</h1>
        <p class="lead">Cuenta, dibuja y resuelve. Primero con objetos de tu escuela, luego con barras y al final con números.</p>
        <div class="login-stack row" role="group" aria-label="Elige cómo entrar">
          <button class="login-card" id="go-student"><span class="lc-icon">🧒</span><span class="lc-text"><span class="lc-title">Soy estudiante</span><span class="lc-sub">Entra con tu correo del colegio</span></span></button>
          <button class="login-card" id="go-teacher"><span class="lc-icon">🧑‍🏫</span><span class="lc-text"><span class="lc-title">Soy profesor</span><span class="lc-sub">Notas y pruebas de tu curso</span></span></button>
          <button class="login-card guest" id="go-guest"><span class="lc-icon">🎈</span><span class="lc-text"><span class="lc-title">Entrar como invitado</span><span class="lc-sub">Juega ya, sin registrarte</span></span></button>
        </div>
        ${quote(3, 'big')}
      </div>
    </section>
    <footer class="foot">${esc(CFG.APP_NAME)} · ${esc(CFG.MOTTO)}</footer>`;
  bindChrome(el);
  const m = Mascot.mount($('#w-mascot'));
  m.mood('cheer', 1600); m.say(Voice.line('bienvenida'), 6000);
  bioChip($('#w-mascot'), { mascot: m });
  $('#go-student').addEventListener('click', () => { Sound.play('click'); renderStudentLogin(); });
  $('#go-teacher').addEventListener('click', () => { Sound.play('click'); renderTeacherLogin(); });
  $('#go-guest').addEventListener('click', guestNotice);
  // Al pasar el cursor (o enfocar con el teclado) cada rol suena su explicación; al hacer clic sigue sonando
  [['go-student', 'rol_estudiante'], ['go-teacher', 'rol_profesor'], ['go-guest', 'rol_invitado']].forEach(([id, key]) => {
    const b = $('#' + id); let h, mine = false;
    const enter = () => { clearTimeout(h); h = setTimeout(() => { mine = true; speak(key); }, 350); };
    const leave = () => { clearTimeout(h); if (mine && Voice.isSaying(key)) Voice.stop(); mine = false; };
    b.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') enter(); });
    b.addEventListener('pointerleave', leave);
    b.addEventListener('focus', enter); b.addEventListener('blur', leave);
    b.addEventListener('click', () => { clearTimeout(h); mine = false; if (Voice.isSaying(key)) keepVoice = key; });
  });
  show('welcome');
  speak(introSaid ? 'elige_rol' : ['bienvenida', 'elige_rol'], true); introSaid = true;
}

/* ============================================================
   0. PANTALLA DE CARGA: "Bienvenido a MathQuestions"
   Números y símbolos flotando + jingle. Un toque inicia el audio
   (los navegadores no permiten sonido sin un gesto del usuario).
============================================================ */
function renderSplash() {
  const el = $('#screen-splash');
  const SYM = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '+', '−', '×', '÷', '=', '0', '+', '×'];
  const COL = ['g', 'b', 'o', 'g', 'b'];
  const floaters = Array.from({ length: 22 }, (_, i) => {
    const sym = SYM[i % SYM.length], size = rnd(38, 78);
    return `<span class="fl ${COL[i % COL.length]}" style="left:${rnd(2, 94)}%;--s:${size}px;--d:${(rnd(60, 110) / 10).toFixed(1)}s;--delay:${-rnd(0, 90) / 10}s;--sway:${rnd(-40, 40)}px">${sym}</span>`;
  }).join('');
  const letters = (txt, base) => [...txt].map((c, i) => `<span class="lt" style="--i:${base + i}">${c === ' ' ? '&nbsp;' : esc(c)}</span>`).join('');
  el.innerHTML = `
    <div class="splash-bg"></div><div class="floaters" aria-hidden="true">${floaters}</div>
    <div class="splash-center">
      <div class="splash-mascot" id="sp-mascot"></div>
      <h1 class="splash-title" aria-label="Bienvenido a ${esc(CFG.APP_NAME)}">
        <span class="sp-line sp-small">${letters('Bienvenido a', 0)}</span>
        <span class="sp-line sp-big">${letters(CFG.APP_NAME, 12)}</span>
      </h1>
      <p class="splash-sub">Aprende matemáticas jugando</p>
      <p class="splash-quote">“${esc(CFG.FRASES[0])}”</p>
      <div class="splash-load" aria-hidden="true"><div id="sp-bar"></div></div>
      <button class="btn btn-primary btn-lg" id="sp-start">▶ Toca para empezar</button>
    </div>`;
  const m = Mascot.mount($('#sp-mascot'));
  let started = false, done = false;
  const finish = () => {
    if (done) return; done = true;
    el.classList.add('leaving');
    setTimeout(() => { Sound.startMusic(); renderWelcome(); el.classList.remove('leaving', 'playing'); }, 600);
  };
  const start = () => {
    if (started) return; started = true;
    el.classList.add('playing');
    $('#sp-start').classList.add('hidden');
    Sound.jingle();
    m.mood('cheer', 2600);
    $('#sp-bar').style.transition = 'width 3.8s cubic-bezier(.4,0,.2,1)'; $('#sp-bar').style.width = '100%';
    setTimeout(finish, 4600);
  };
  $('#sp-start').addEventListener('click', start);
  show('splash');
}

function guestNotice() {
  Sound.play('click');
  const m = modal(`
    <div class="modal-icon">🎈</div><h2>Entrar como invitado</h2>
    <p>Podrás jugar y practicar de inmediato.</p>
    <p class="warn-box"><b>Tu progreso no se guardará.</b> Si cierras la página, empezarás de nuevo. Podrás jugar los niveles generales de tu profesor, pero no sus pruebas.</p>
    ${sayBtn('rol_invitado')}
    <div class="modal-actions"><button class="btn btn-ghost" id="g-no">Volver</button><button class="btn btn-primary" id="g-ok">Entendido, ¡a jugar!</button></div>`);
  bindSay(m.el); speak('rol_invitado');
  $('#g-no').addEventListener('click', m.close);
  $('#g-ok').addEventListener('click', () => {
    m.close(); S.role = 'student'; S.guest = true;
    S.user = { email: '', nombre: 'Invitado', apellido: '', curso: '' };
    S.player = { score: 0, badges: [] }; S.progress = {};
    renderLobby();
  });
}

/* ---------- Login y registro estudiante ---------- */
function renderStudentLogin() {
  const el = $('#screen-student'); wallpaper(el);
  const registering = S.loginMode === 'registro';
  el.innerHTML = `
    <header class="topbar simple">${BRAND}<button class="btn btn-ghost btn-sm" id="back">← Volver</button></header>
    <section class="form-page split"><div class="split-form">
      <form class="form-card" id="f-student" novalidate>
        <div class="form-head"><span class="lc-icon">🧒</span><h2>${registering ? 'Crear cuenta de estudiante' : 'Entrar como estudiante'}</h2>
          <p class="inst-badge small">💚 ${esc(CFG.MOTTO)}</p>${roleExplain('rol_estudiante')}</div>
        <div class="tabs"><button type="button" class="${!registering ? 'active' : ''}" data-login-mode="login">Entrar</button><button type="button" class="${registering ? 'active' : ''}" data-login-mode="registro">Crear cuenta</button></div>
        <label>Correo institucional<input id="s-email" type="email" autocomplete="username" placeholder="nombre@${esc(CFG.INSTITUTION_DOMAIN)}" required></label>
        <label>Contraseña<input id="s-pass" type="password" autocomplete="${registering ? 'new-password' : 'current-password'}" minlength="4" placeholder="${registering ? 'Mínimo 4 caracteres' : 'Tu contraseña'}" required></label>
        ${registering ? `<p class="hint">Tu nombre sale de tu correo (apellido.nombre). Al crear tu cuenta ya puedes entrar. Guarda bien tu contraseña.</p>` : '<p class="hint">Entra directo a practicar. Después puedes unirte a los cursos de tus profesores en <b>Mis cursos</b>.</p>'}
        <p class="form-error" id="s-err" role="alert"></p>
        <button class="btn btn-primary btn-lg" type="submit" id="s-go">${registering ? 'Crear mi cuenta' : '¡Entrar!'}</button>
      </form></div>
    </section>`;
  bindChrome(el);
  $('#back').addEventListener('click', renderWelcome);
  $$('[data-login-mode]').forEach(button => button.addEventListener('click', () => { S.loginMode = button.dataset.loginMode; renderStudentLogin(); }));
  $('#f-student').addEventListener('submit', async e => {
    e.preventDefault();
    const v = id => { const el = $(id); return el ? el.value.trim() : ''; };
    const data = { email: v('#s-email'), password: $('#s-pass').value };
    const err = $('#s-err');
    if (!data.email || !data.password) { err.textContent = 'Escribe tu correo y tu contraseña.'; return; }
    err.textContent = ''; $('#s-go').disabled = true; $('#s-go').textContent = S.loginMode === 'registro' ? 'Registrando…' : 'Entrando…';
    if (S.loginMode === 'registro') {
      const r = await Store.registerStudent(data);
      $('#s-go').disabled = false; $('#s-go').textContent = 'Crear mi cuenta';
      if (!r.ok) {
        err.textContent = r.error;
        if (/ya existe una cuenta/i.test(r.error)) {
          const m = modal(`<div class="modal-icon">⚠️</div><h2>Esta cuenta ya está creada</h2><p>Ya hay una cuenta con ese correo. Inicia sesión; si olvidaste tu clave, pide ayuda a tu profesor.</p><div class="modal-actions"><button class="btn btn-primary" id="dup-ok">Ir a iniciar sesión</button></div>`);
          $('#dup-ok').addEventListener('click', () => { m.close(); S.loginMode = 'login'; renderStudentLogin(); });
        }
        return;
      }
      S.loginMode = 'login'; renderStudentLogin();
      toast(r.active ? '✅ Cuenta creada. ¡Ya puedes entrar!' : r.manualActivation ? 'Cuenta registrada. Pide al administrador que la active.' : 'Cuenta registrada. Revisa tu correo y abre el enlace de activación.');
      return;
    }
    const r = await Store.authStudent(data);
    $('#s-go').disabled = false; $('#s-go').textContent = '¡Entrar!';
    if (!r.ok) {
      if (r.redirect) { location.href = r.redirect; return; }
      err.textContent = r.error; return;
    }
    S.role = 'student'; S.guest = false; S.user = r.student; S.courses = r.courses || [];
    const enter = async () => {
      const saved = await Store.loadProgress();
      S.player = (saved && saved.player) || { score: 0, badges: [] };
      S.player.badges = S.player.badges || [];
      S.progress = (saved && saved.progress) || {};
      save(); Sound.play('ok'); renderLobby();
    };
    if (r.student.mustChangePassword) studentPasswordChange(enter); else enter();
  });
  show('student');
  speak('rol_estudiante');
}

function studentPasswordChange(done, forced = true) {
  const m = modal(`<div class="modal-icon">🔑</div><h2>Cambia tu contraseña</h2><p>${forced ? 'Tu cuenta tiene una clave temporal. Debes cambiarla antes de jugar.' : 'Escribe tu clave actual y la nueva.'}</p>
    <label>Clave temporal o actual<input id="sp-actual" type="password" autocomplete="current-password"></label>
    <div class="row2"><label>Nueva clave<input id="sp-nueva" type="password" minlength="4" autocomplete="new-password"></label><label>Repetir clave<input id="sp-repetir" type="password" minlength="4" autocomplete="new-password"></label></div>
    <p class="form-error" id="sp-error" role="alert"></p><div class="modal-actions">${forced ? '' : '<button class="btn btn-ghost" id="sp-cancel">Cancelar</button>'}<button class="btn btn-primary" id="sp-go">${forced ? 'Guardar y entrar' : 'Guardar'}</button></div>`, { dismiss: !forced });
  if (!forced) $('#sp-cancel').addEventListener('click', () => m.close());
  $('#sp-go').addEventListener('click', async () => {
    const actual = $('#sp-actual').value, nueva = $('#sp-nueva').value, confirmar = $('#sp-repetir').value;
    const r = await Store.changePassword({ actual, nueva, confirmar });
    if (!r.ok) { $('#sp-error').textContent = r.error; return; }
    S.user.mustChangePassword = false; m.close(); toast('Contraseña actualizada'); done();
  });
}

/* ---------- Login profesor ---------- */
function renderTeacherLogin() {
  const el = $('#screen-teacher-login'); wallpaper(el);
  el.innerHTML = `
    <header class="topbar simple">${BRAND}<button class="btn btn-ghost btn-sm" id="back">← Volver</button></header>
    <section class="form-page split"><div class="split-form">
      <form class="form-card" id="f-teacher" novalidate>
        <div class="form-head"><span class="lc-icon">🧑‍🏫</span><h2>Entrar como profesor</h2>
          <p class="inst-badge small">💚 ${esc(CFG.MOTTO)}</p>${roleExplain('rol_profesor')}</div>
        <label>Correo institucional<input id="t-email" type="email" autocomplete="username" placeholder="apellido.nombre@${esc(CFG.INSTITUTION_DOMAIN)}" required></label>
        <label>Contraseña<input id="t-pass" type="password" autocomplete="current-password" minlength="12" required></label>
        <p class="hint">¿Eres administrador? Entra aquí con tu correo autorizado. Verás las mismas herramientas y las opciones administrativas.</p>
        <p class="form-error" id="t-err" role="alert"></p>
        <button class="btn btn-primary btn-lg" type="submit" id="t-go">Entrar al panel</button>
      </form></div>
    </section>`;
  bindChrome(el);
  $('#back').addEventListener('click', renderWelcome);
  $('#f-teacher').addEventListener('submit', async e => {
    e.preventDefault();
    const err = $('#t-err');
    const email = $('#t-email').value.trim(), password = $('#t-pass').value;
    if (!email || !password) { err.textContent = 'Escribe tu correo y tu contraseña.'; return; }
    $('#t-go').disabled = true;
    const r = await Store.authTeacher({ email, password });
    $('#t-go').disabled = false;
    if (!r.ok) { err.textContent = r.error; return; }
    location.href = r.redirect || '/panel.html';
  });
  show('teacher-login');
  speak('rol_profesor');
}

/* ============================================================
   2. LOBBY (portada estilo PhET: cabecera, hero, filtros, tarjetas)
============================================================ */
/** Miniatura de cada tema, dibujada con la fruta que el niño eligió (variadas → manzana). */
const thumbFruit = () => (FruitPref.fruit() || fruitById('manzana')).e;
function thumbScene(id) {
  const f = thumbFruit();
  const T = { suma: `${f}${f}<i>➕</i>${f}${f}${f}`, resta: `${f}${f}${f}${f}<i>➖</i>${f}`,
              multiplicacion: `📦📦📦<i>✖️</i>${f}${f}`, division: `${f}${f}${f}${f}<i>➗</i>🧒🧒` };
  return T[id];
}
const THUMBS = { get suma() { return thumbScene('suma'); }, get resta() { return thumbScene('resta'); },
  get multiplicacion() { return thumbScene('multiplicacion'); }, get division() { return thumbScene('division'); } };
const NAV = [{ id: 'temas', label: 'Temas' }, { id: 'cursos', label: 'Mis cursos' }, { id: 'pruebas', label: 'Pruebas' }, { id: 'logros', label: 'Logros' }];

let levelsAt = 0;
/** Trae los niveles creados por profesores (con caché corto) y los suma a los temas. */
async function refreshLevels(force = false) {
  if (!force && Date.now() - levelsAt < 20000) return;
  levelsAt = Date.now();
  try { S.teacherLevels = (await Store.listLevels()) || []; } catch (e) { S.teacherLevels = S.teacherLevels || []; }
}

async function renderLobby() {
  await refreshLevels(true);
  if (!S.guest) { try { S.courses = await Store.listMyCourses(); } catch (e) { S.courses = S.courses || []; } }
  const el = $('#screen-lobby');
  const nav = S.guest ? NAV.filter(n => n.id !== 'cursos') : NAV;
  if (S.guest && S.tab === 'cursos') S.tab = 'temas';
  el.innerHTML = `${topbar(nav, S.tab)}
    <section class="hero">
      <div class="hero-text">
        <h1>Matemáticas interactivas para jugar y aprender</h1>
        <p>${S.guest ? 'Estás de invitado: practica cuando quieras. Tu progreso no se guardará.' : `¡Hola, ${esc(S.user.nombre)}! Elige un tema y sigue aprendiendo con Don Bosco. No necesitas ningún curso para practicar.`}</p>
        <div class="hero-stats"><span class="pill">🏆 <b id="h-score">${S.player.score || 0}</b> puntos</span><span class="pill">⭐ <b>${totalStars()}</b> estrellas</span>${S.guest ? '' : `<span class="pill">🎒 ${S.courses.length ? esc(S.courses[0].name) + (S.courses.length > 1 ? ' +' + (S.courses.length - 1) : '') : 'Sin cursos aún'}</span><button class="pill link-pill" data-nav="cursos">➕ Unirme a un curso</button>`}</div>
      </div>
      <div class="hero-mascot" id="hero-mascot"></div>
    </section>
    <div class="container" id="lobby-body"></div>
    <footer class="foot">${quote(2)}</footer>`;
  bindChrome(el);
  $$('[data-nav]', el).forEach(b => b.addEventListener('click', () => { S.tab = b.dataset.nav; Sound.play('click'); renderLobby(); }));
  const m = Mascot.mount($('#hero-mascot'));
  m.garden(Math.min(8, Math.floor(totalStars() / 2)));
  m.say(S.guest ? '¡Bienvenido, amigo!' : '¡Qué alegría verte!', 3500);
  bioChip($('#hero-mascot'), { mascot: m });
  if (S.tab === 'temas') lobbyTemas();
  if (S.tab === 'cursos') lobbyCursos();
  if (S.tab === 'pruebas') lobbyPruebas();
  if (S.tab === 'logros') lobbyLogros();
  show('lobby');
}

const totalStars = () => TOPICS.reduce((n, t) => n + t.levels.reduce((m, l) => m + stars(t.id, l.id), 0), 0);

function lobbyTemas() {
  const body = $('#lobby-body');
  const ops = [['all', 'Todos'], ...TOPICS.map(t => [t.id, t.name])];
  const ages = [['all', 'Todas las edades'], ['5-6', '5–6 años'], ['7-8', '7–8 años']];
  const list = TOPICS.filter(t => (S.filter.op === 'all' || t.id === S.filter.op)
    && (S.filter.age === 'all' || (S.filter.age === '5-6' ? t.ages[0] <= 6 : t.ages[1] >= 7)));
  body.innerHTML = `
    <div class="filters" role="group" aria-label="Filtros">
      <div class="chip-row">${ops.map(([id, l]) => `<button class="fchip ${S.filter.op === id ? 'on' : ''}" data-op="${id}">${l}</button>`).join('')}</div>
      <div class="chip-row">${ages.map(([id, l]) => `<button class="fchip alt ${S.filter.age === id ? 'on' : ''}" data-age="${id}">${l}</button>`).join('')}</div>
    </div>
    <div class="sim-grid">${list.map(t => {
      const open = topicOpen(t.id), done = doneCount(t.id), pct = Math.round(done / t.levels.length * 100);
      return `<article class="sim-card ${open ? '' : 'locked'}" data-topic="${t.id}" tabindex="0" role="button" aria-label="${esc(t.name)}${open ? '' : ' (bloqueado)'}" style="--c:${t.color}">
        <div class="sim-thumb"><span class="thumb-scene">${THUMBS[t.id]}</span>${open ? '' : '<span class="lock">🔒</span>'}</div>
        <div class="sim-body"><h3>${t.icon} ${esc(t.name)}</h3><p>${esc(t.blurb)}</p>
          <div class="chips"><span class="chip age">${t.ages[0]}–${t.ages[1]} años</span>${['C', 'P', 'A'].map(s => `<span class="chip ${STAGES[s].cls}">${STAGES[s].name}</span>`).join('')}</div>
          <div class="progress"><div style="width:${pct}%"></div></div><small>${open ? `${done}/${t.levels.length} niveles` : topicLockHint(t.id)}</small>
        </div></article>`;
    }).join('') || '<p class="empty">No hay temas con ese filtro.</p>'}</div>`;
  $$('[data-op]', body).forEach(b => b.addEventListener('click', () => { S.filter.op = b.dataset.op; lobbyTemas(); }));
  $$('[data-age]', body).forEach(b => b.addEventListener('click', () => { S.filter.age = b.dataset.age; lobbyTemas(); }));
  $$('.sim-card', body).forEach(c => {
    const go = () => { const id = c.dataset.topic; if (!topicOpen(id)) { toast(topicLockHint(id)); return; } Sound.play('click'); renderTopic(id); };
    c.addEventListener('click', go); c.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
  });
}
const topicLockHint = id => id === 'multiplicacion' ? 'Termina las sumas para abrirla' : 'Termina la multiplicación para abrirla';

async function lobbyPruebas() {
  const body = $('#lobby-body');
  if (S.guest) { body.innerHTML = `<p class="empty">🔒 Las pruebas del profesor son solo para estudiantes con cuenta.<br>Sal y entra con tu correo del colegio.</p>`; return; }
  body.innerHTML = '<p class="empty">Buscando pruebas…</p>';
  const [allExams, results] = await Promise.all([Store.listExams(), Store.myResults()]);
  const exams = allExams.filter(e => e.type !== 'NIVEL');
  if (!exams.length) { body.innerHTML = '<p class="empty">📭 Tu profesor aún no ha publicado pruebas para tus cursos.</p>'; return; }
  body.innerHTML = `<div class="exam-list">${exams.map(exam => {
    const result = results.find(item => item.examId === exam.id);
    return `<article class="exam-card"><div><h3>📝 ${esc(exam.title)}</h3><p>${exam.questionCount} preguntas · ⏱ ${durLabel(exam.minutes)} · ${exam.courseName || 'Todos los cursos'}${exam.description ? '<br>' + esc(exam.description) : ''}</p></div>
      ${result ? `<div class="exam-done">Entregada<br><b>Nota ${result.grade.toFixed(1)}/10</b><small>${result.percentage}% de aciertos</small></div>` : `<button class="btn btn-primary" data-exam="${exam.id}">Empezar</button>`}</article>`;
  }).join('')}</div>`;
  $$('[data-exam]', body).forEach(button => button.addEventListener('click', () => examIntro(exams.find(exam => exam.id === button.dataset.exam))));
}
const fmtTime = sec => (sec == null ? '—' : `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`);

/* ---------- Mis cursos: buscar el curso por su nombre y unirse ---------- */
async function lobbyCursos() {
  const body = $('#lobby-body');
  body.innerHTML = '<p class="empty">Cargando cursos…</p>';
  const mine = await Store.listMyCourses();
  S.courses = mine;
  body.innerHTML = `
    <div class="courses-hero">
      <h1>Mis cursos</h1>
      <p class="t-lead">Practicas lo que quieras aunque no tengas ningún curso. Aquí buscas el curso de tu profesor y te unes.</p>
      <form class="join-card" id="f-join" novalidate>
        <h3>🔎 Buscar mi curso por nombre</h3>
        <label>Nombre del curso<input id="j-name" maxlength="60" placeholder="Ej. Tercero B" autocomplete="off"></label>
        <p class="form-error" id="j-err" role="alert"></p>
        <div id="j-results"></div>
      </form>
    </div>
    <h2 class="sec-title">Cursos en los que estás (${mine.length})</h2>
    ${mine.length ? `<div class="course-grid">${mine.map(c => courseCard(c, true)).join('')}</div>` : '<p class="empty">Aún no te uniste a ningún curso. Escribe arriba el nombre del curso de tu profesor.</p>'}`;
  bindCourseCards(body);

  const results = $('#j-results');
  let timer = null, seq = 0;
  const search = async () => {
    const q = $('#j-name').value.trim();
    const mySeq = ++seq;
    if (q.length < 2) { results.innerHTML = '<p class="hint">Escribe al menos 2 letras del nombre.</p>'; return; }
    const found = (await Store.browseCourses(q)).filter(c => !c.enrolled);
    if (mySeq !== seq) return;
    results.innerHTML = found.length
      ? `<div class="course-grid">${found.map(c => courseCard(c, false)).join('')}</div>`
      : '<p class="hint">No encontré ese curso. Revisa cómo se escribe o pregúntale a tu profesor.</p>';
    $$('[data-open-join]', results).forEach(b => b.addEventListener('click', () => {
      const course = found.find(c => String(c.id) === b.dataset.openJoin);
      if (course.access === 'pass') askCoursePassword(course); else doJoin(course, '');
    }));
  };
  $('#j-name').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(search, 300); });
  $('#f-join').addEventListener('submit', e => { e.preventDefault(); search(); });
  search();

  function askCoursePassword(course) {
    const m = modal(`<div class="modal-icon">🔑</div><h2>${esc(course.name)}</h2><p>Escribe la contraseña que te dio tu profesor (hasta 4 letras o números).</p>
      <input id="cp-pass" maxlength="4" autocomplete="off" style="font-size:1.6rem;text-align:center;letter-spacing:6px;max-width:180px"><p class="form-error" id="cp-err" role="alert"></p>
      <div class="modal-actions"><button class="btn btn-ghost" id="cp-no">Cancelar</button><button class="btn btn-primary" id="cp-go">Unirme</button></div>`);
    $('#cp-no').addEventListener('click', m.close);
    $('#cp-pass').focus();
    const go = async () => { const r = await doJoin(course, $('#cp-pass').value, true); if (r && !r.ok) $('#cp-err').textContent = r.error; else if (r) m.close(); };
    $('#cp-go').addEventListener('click', go);
    $('#cp-pass').addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
  }
  async function doJoin(course, password, inModal = false) {
    const r = await Store.joinCourse(course.id, password);
    if (!r.ok) { if (!inModal) $('#j-err').textContent = r.error; return r; }
    toast(r.pending ? '⏳ Solicitud enviada. Tu profesor debe aprobarla.' : `✅ Te uniste a “${course.name}”`);
    Sound.play('ok'); lobbyCursos();
    return r;
  }
}
function courseCard(c, enrolled) {
  const kind = c.access === 'pass' ? 'Con contraseña' : c.access === 'approval' ? 'Con aprobación' : 'Libre';
  return `<article class="course-card ${c.access === 'pass' ? 'locked-course' : ''}">
    <div class="cc-top"><span class="cc-icon">${c.access === 'pass' ? '🔒' : '🌐'}</span><h3>${esc(c.name)}</h3></div>
    <p class="cc-meta">${kind}${c.teacherName ? ' · 👩‍🏫 ' + esc(c.teacherName) : ''}</p>
    ${enrolled
      ? `<div class="cc-actions"><button class="btn btn-ghost btn-sm" data-leave="${c.id}">Salir</button></div>`
      : `<div class="cc-actions"><button type="button" class="btn btn-primary btn-sm" data-open-join="${esc(c.id)}">${c.access === 'pass' ? 'Unirme con contraseña' : 'Unirme'}</button></div>`}</article>`;
}
function bindCourseCards(body) {
  $$('[data-leave]', body).forEach(b => b.addEventListener('click', async () => { await Store.leaveCourse(b.dataset.leave); toast('Saliste del curso'); lobbyCursos(); }));
}

function lobbyLogros() {
  $('#lobby-body').innerHTML = `<div class="badge-grid">${BADGES.map(b => {
    const got = S.player.badges.includes(b.id);
    return `<div class="badge ${got ? 'got' : ''}"><span>${got ? b.icon : '🔒'}</span><b>${esc(b.name)}</b></div>`;
  }).join('')}</div>${S.guest ? '<p class="empty">Como invitado tus insignias no se guardan.</p>' : ''}`;
}

/* ============================================================
   3. PÁGINA DE TEMA (como la página de una simulación PhET)
============================================================ */
async function renderTopic(id) {
  await refreshLevels(true);
  const t = topicById(id); S.topic = t;
  const el = $('#screen-topic');
  el.innerHTML = `${topbar(NAV, '')}
    <div class="container">
      <p class="crumbs"><button class="link" id="crumb">Temas</button> › ${esc(t.name)}</p>
      <section class="topic-head" style="--c:${t.color}">
        <div class="topic-art"><span class="thumb-scene big">${THUMBS[t.id]}</span></div>
        <div><h1>${t.icon} ${esc(t.name)}</h1><p>${esc(t.blurb)}</p>
          <div class="chips"><span class="chip age">${t.ages[0]}–${t.ages[1]} años</span>${['C', 'P', 'A'].map(s => `<span class="chip ${STAGES[s].cls}">${STAGES[s].name}</span>`).join('')}</div>
          <button class="btn btn-primary" id="class-btn">👨‍🏫 Clase con Don Bosco</button></div>
      </section>
      ${fruitBar()}
      <h2 class="sec-title">Niveles</h2>
      <ol class="levels">${t.levels.map((l, idx) => {
        const open = levelOpen(t.id, l.id), s = stars(t.id, l.id);
        return `<li class="level ${open ? '' : 'locked'}"><span class="lv-n">${idx + 1}</span>
          <div class="lv-info"><span class="chip ${STAGES[l.stage].cls}">${STAGES[l.stage].name}</span><b>${esc(l.desc)}</b>${l.custom ? '<span class="chip st-t">👩‍🏫 Nivel del profe</span>' : ''}</div>
          <span class="lv-stars" aria-label="${s} estrellas">${[1, 2, 3].map(i => i <= s ? '★' : '☆').join('')}</span>
          <button class="btn ${open ? 'btn-primary' : 'btn-ghost'} btn-sm" data-lv="${l.id}" ${open ? '' : 'disabled'}>${open ? (s ? 'Repetir' : 'Jugar') : '🔒'}</button></li>`;
      }).join('')}</ol>
      ${(S.teacherLevels || []).filter(l => l.topic === t.id).length ? `<h2 class="sec-title">👩‍🏫 Niveles de tu profesor</h2>
      <ol class="levels">${(S.teacherLevels || []).filter(l => l.topic === t.id).map((l, idx) => `<li class="level"><span class="lv-n">${idx + 1}</span>
        <div class="lv-info"><b>${esc(l.title)}</b>${l.courseName ? `<span class="chip st-t">${esc(l.courseName)}</span>` : ''}</div>
        <span class="lv-stars">${l.percentage == null ? '' : `${Math.round(l.percentage)}%`}</span>
        <button class="btn btn-primary btn-sm" data-teacher-level="${esc(l.id)}">${l.percentage == null ? 'Jugar' : 'Repetir'}</button></li>`).join('')}</ol>` : ''}
      ${Object.keys((S.progress[t.id] && S.progress[t.id].stars) || {}).length ? `<div class="cta-center"><button class="btn btn-ghost" id="reset-topic">🧹 Borrar mi progreso de ${esc(t.name)} y practicar de nuevo</button></div>` : ''}
      ${quote(1)}
    </div>`;
  bindChrome(el);
  bindFruitBar(el, () => renderTopic(id));   // cambiar la fruta redibuja la miniatura al instante
  if ($('#reset-topic')) $('#reset-topic').addEventListener('click', () => resetTopic(t));
  $$('[data-nav]', el).forEach(b => b.addEventListener('click', () => { S.tab = b.dataset.nav; renderLobby(); }));
  $('#crumb').addEventListener('click', () => { S.tab = 'temas'; renderLobby(); });
  $('#class-btn').addEventListener('click', () => renderTutorial(t, () => renderTopic(id)));
  $$('[data-teacher-level]', el).forEach(b => b.addEventListener('click', async () => {
    const level = S.teacherLevels.find(l => l.id === b.dataset.teacherLevel);
    b.disabled = true; Sound.play('click');
    let r;
    if (S.guest) {
      // Invitado: se juega sin guardar nada
      const g = await Store.guestLevelPlay(level.id);
      r = g.ok ? { ok: true, intentoId: null, startedAt: new Date().toISOString(), evaluation: { questions: g.questions, minutes: 0 } } : g;
    } else r = await Store.startExamAttempt(level.id);
    b.disabled = false;
    if (!r.ok) { toast(r.error); return; }
    startExam({ id: level.id, title: level.title, minutes: 0, isLevel: true, topicId: t.id, guest: S.guest }, r);
  }));
  $$('[data-lv]', el).forEach(b => b.addEventListener('click', () => {
    Sound.play('click');
    const lv = t.levels.find(l => l.id === +b.dataset.lv);
    const first = !S.progress[t.id] && !S.guest;
    S.progress[t.id] = S.progress[t.id] || { stars: {} };
    if (first && lv.id === 1) renderTutorial(t, () => startLevel(t, lv)); else startLevel(t, lv);
  }));
  show('topic');
}

/** Borra estrellas y avance de un tema para practicar de nuevo. Conserva puntos e insignias (el siguiente tema no se vuelve a bloquear). */
function resetTopic(t) {
  const m = modal(`<div class="modal-icon">🧹</div><h2>¿Borrar tu progreso de ${esc(t.name)}?</h2>
    <p>Volverás a empezar los niveles de <b>${esc(t.name.toLowerCase())}</b> con <b>ejercicios nuevos</b> (nunca los mismos de antes). Tus puntos y tus insignias se quedan contigo.</p>
    <div class="modal-actions"><button class="btn btn-ghost" id="z-no">Mejor no</button><button class="btn btn-primary" id="z-yes">Sí, borrar y practicar</button></div>`);
  $('#z-no').addEventListener('click', m.close);
  $('#z-yes').addEventListener('click', () => {
    m.close();
    S.progress[t.id] = { stars: {} };
    save(); toast('🧹 Listo: tu progreso de ' + t.name + ' se borró. ¡A practicar con ejercicios nuevos!');
    renderTopic(t.id);
  });
}

/* ============================================================
   4. TUTORIAL: Don Bosco como maestro frente a la pizarra
============================================================ */
function boardPlayer(steps, onFinish) {
  // Devuelve { html, bind(root, mascot) } para usarlo en pantalla o en ventana
  let i = 0;
  const html = `<div class="board-frame"><div class="board">
      <div class="board-vis" id="bp-vis"></div><p class="board-say" id="bp-say"></p></div></div>
    <div class="board-ctrl"><button class="btn btn-ghost" id="bp-prev">← Antes</button><span id="bp-dots" class="dots"></span><button class="btn btn-primary" id="bp-next">Siguiente →</button></div>`;
  function bind(root, mascot) {
    const paint = () => {
      const s = steps[i];
      $('#bp-vis', root).innerHTML = s.vis; $('#bp-say', root).textContent = s.say;
      $('#bp-dots', root).innerHTML = steps.map((_, k) => `<i class="${k <= i ? 'on' : ''}"></i>`).join('');
      $('#bp-prev', root).disabled = i === 0;
      $('#bp-next', root).textContent = i === steps.length - 1 ? '¡Entendido!' : 'Siguiente →';
      if (mascot) { mascot.mood(i === steps.length - 1 ? 'cheer' : 'talk', 1800); }
      Sound.play('click');
    };
    $('#bp-prev', root).addEventListener('click', () => { if (i > 0) { i--; paint(); } });
    $('#bp-next', root).addEventListener('click', () => { if (i < steps.length - 1) { i++; paint(); } else onFinish(); });
    paint();
  }
  return { html, bind };
}

function renderTutorial(topic, then) {
  const el = $('#screen-tutorial');
  const q = topic.sample();
  const bp = boardPlayer(explain(q), then);
  el.innerHTML = `<header class="topbar simple">${BRAND}<button class="btn btn-ghost btn-sm" id="skip">Saltar clase →</button></header>
    <section class="classroom"><div class="class-title"><h1>Clase de ${esc(topic.name.toLowerCase())}</h1><p>Aula salesiana · Don Bosco enseña paso a paso</p></div>
      <div class="class-grid"><div id="t-mascot" class="t-mascot"></div><div class="board-wrap">${bp.html}</div></div></section>`;
  bindChrome(el);
  const m = Mascot.mount($('#t-mascot'));
  bp.bind(el, m); bindTokens(el);
  $('#skip').addEventListener('click', then);
  show('tutorial');
}

/* ============================================================
   5. PRÁCTICA GUIADA
============================================================ */
const PRAISE = ['¡Muy bien!', '¡Excelente!', '¡Así se hace!', '¡Qué bien cuentas!', '¡Perfecto!', '¡Sigue así!'];
const RETRY = ['¡Casi! Inténtalo otra vez.', 'No pasa nada, mira con calma.', 'Cuenta de nuevo, tú puedes.'];

const lastPlayed = {};   // ejercicios del último intento por tema y nivel

/** Misma estructura, reglas y dificultad del nivel, pero con números aleatorios distintos a los del intento anterior. */
function startLevel(topic, level) {
  const key = topic.id + ':' + level.id;
  // Nunca se repite una operación dentro del nivel; además se evitan las del intento anterior
  const qs = uniqueQuestions(level.make, level.count, lastPlayed[key] || []);
  lastPlayed[key] = qs.map(opKey);
  S.session = { mode: 'practice', topic, level, qs, i: 0, firstTry: 0, wrong: 0, streak: 0, points: 0, locked: false };
  renderPlay();
}

function renderPlay() {
  const ss = S.session, el = $('#screen-play');
  el.innerHTML = `
    <header class="play-top"><button class="btn btn-ghost btn-sm" id="quit" aria-label="Salir del nivel">✕</button><button class="btn btn-ghost btn-sm" id="bio-btn" title="Conoce a Don Bosco">📖</button><button class="btn btn-ghost btn-sm" id="restart" title="Empezar de nuevo con números diferentes">🔄 Reiniciar</button>
      <div class="pbar" role="progressbar" aria-valuemin="0" aria-valuemax="${ss.qs.length}"><div id="pfill"></div></div>
      <span class="chip ${STAGES[ss.level.stage].cls}">${STAGES[ss.level.stage].name}</span><span class="pill">🏆 <b id="p-pts">0</b></span></header>
    <section class="play-grid">
      <aside class="play-side"><div id="p-mascot"></div><button class="btn btn-ghost btn-sm" id="hear">🔊 Escuchar</button><button class="btn btn-ghost btn-sm" id="help">💡 Pídele ayuda a Don Bosco</button>${ss.level.stage === 'C' ? fruitBar(true) : ''}</aside>
      <div class="qcard" id="qcard"><p class="qtext" id="qtext"></p><div class="qvis" id="qvis"></div>
        <div class="options" id="options"></div>
        <div class="qfoot"><p class="qmsg" id="qmsg" aria-live="polite"></p><button class="btn btn-primary btn-lg hidden" id="qnext">Siguiente →</button></div></div>
    </section>`;
  ss.mascot = Mascot.mount($('#p-mascot'));
  ss.mascot.onTap(openHelp);
  $('#help').addEventListener('click', openHelp);
  $('#hear').addEventListener('click', () => { const q = ss.qs[ss.i]; hear(Voice.introKeys(q)); });
  bindTokens($('#qcard'));
  // Cambiar la fruta vuelve a dibujar el número actual con la nueva fruta, sin reiniciar el nivel
  bindFruitBar(el, () => { ss.qs.forEach(FruitPref.applyTo); if (!ss.locked) showQuestion(); });
  $('#quit').addEventListener('click', () => {
    const m = modal(`<h2>¿Salir del nivel?</h2><p>Perderás lo que llevas en este nivel.</p><div class="modal-actions"><button class="btn btn-ghost" id="k-no">Seguir jugando</button><button class="btn btn-primary" id="k-yes">Salir</button></div>`);
    $('#k-no').addEventListener('click', m.close); $('#k-yes').addEventListener('click', () => { m.close(); renderTopic(ss.topic.id); });
  });
  $('#bio-btn').addEventListener('click', openBio);
  $('#restart').addEventListener('click', () => {
    const m = modal(`<div class="modal-icon">🔄</div><h2>¿Reiniciar el nivel?</h2><p>Tendrás el mismo nivel y las mismas reglas, pero con <b>números nuevos</b>.</p><div class="modal-actions"><button class="btn btn-ghost" id="k-no">Seguir</button><button class="btn btn-primary" id="k-yes">Reiniciar</button></div>`);
    $('#k-no').addEventListener('click', m.close); $('#k-yes').addEventListener('click', () => { m.close(); startLevel(ss.topic, ss.level); });
  });
  $('#qnext').addEventListener('click', nextQuestion);
  show('play');
  showQuestion();
}

function showQuestion() {
  const ss = S.session, q = ss.qs[ss.i];
  ss.locked = false; ss.tries = 0; ss.hinted = false;
  $('#pfill').style.width = `${ss.i / ss.qs.length * 100}%`;
  $('#qtext').textContent = problemText(q);
  $('#qvis').innerHTML = visual(q, false);
  $('#qmsg').textContent = ''; $('#qnext').classList.add('hidden');
  const box = $('#options');
  box.innerHTML = makeOptions(q).map(o => `<button class="opt" data-v="${o}">${o}</button>`).join('');
  $$('.opt', box).forEach(b => {
    b.addEventListener('click', () => answer(b, +b.dataset.v));
    // al detenerse sobre una opción, Don Bosco dice ese número (si el niño hace clic, responde y se corta)
    let h; b.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse' && +b.dataset.v <= 100 && Sound.voiceOn()) h = setTimeout(() => Voice.say('n_' + b.dataset.v, ''), 450); });
    b.addEventListener('pointerleave', () => clearTimeout(h)); b.addEventListener('click', () => clearTimeout(h));
  });
  ss.mascot.mood('idle'); ss.mascot.say(`${STAGES[q.stage].hint}. ¡Tú puedes!`, 3000);
  // Don Bosco lee el problema; en la primera pregunta de cada nivel explica con calma cómo resolverlo
  const qk = Voice.introKeys(q), ek = Voice.explainKey(q);
  speak(ss.i === 0 ? [...qk, ek] : qk);
}

function answer(btn, value) {
  const ss = S.session, q = ss.qs[ss.i];
  if (ss.locked) return;
  if (value === q.answer) {
    ss.locked = true;
    btn.classList.add('right');
    $$('.opt').forEach(b => b.disabled = true);
    $('#qvis').innerHTML = visual(q, true);
    if (ss.tries === 0) {
      ss.firstTry++; ss.streak++; ss.points += 10 + (ss.streak >= 3 ? 5 : 0);
      award('first'); if (ss.streak >= 5) award('garden5');
    } else { ss.streak = 0; ss.points += 3; }
    ss.mascot.garden(ss.streak);
    ss.mascot.mood('cheer', 1800);
    const pk = rnd(1, 3), praise = Voice.line('ok_' + pk) || PRAISE[0];
    ss.mascot.say(praise, 2200); speak('ok_' + pk);
    $('#qmsg').textContent = `${praise} ${equation(q, true)}`;
    $('#p-pts').textContent = ss.points;
    Sound.play('ok');
    const nx = $('#qnext'); nx.classList.remove('hidden'); nx.textContent = ss.i === ss.qs.length - 1 ? 'Terminar ✓' : 'Siguiente →'; nx.focus();
  } else {
    ss.tries++; ss.wrong++;
    btn.classList.add('again'); btn.disabled = true;
    ss.mascot.mood('think', 2200);
    const rk = rnd(1, 2); ss.mascot.say(Voice.line('retry_' + rk), 2600); speak('retry_' + rk);
    $('#qmsg').textContent = ss.tries >= 2 ? '💡 Toca a Don Bosco para ver cómo se resuelve.' : 'Inténtalo otra vez.';
    if (ss.tries >= 2) ss.mascot.el.classList.add('wants-help');
    Sound.play('again');
  }
}

function openHelp() {
  const ss = S.session; if (!ss || ss.mode !== 'practice') return;
  const q = ss.qs[ss.i];
  ss.mascot.el.classList.remove('wants-help'); award('help');
  const bp = boardPlayer(explain(q), () => m.close());
  const m = modal(`<h2>Don Bosco te explica</h2>${bp.html}<div class="cta-center">${sayBtn(Voice.explainKey(q))}</div>`, { cls: 'wide' });
  bp.bind(m.el, null); bindSay(m.el); bindTokens(m.el); speak(Voice.explainKey(q));
  ss.mascot.mood('talk', 2000);
}

function nextQuestion() {
  const ss = S.session;
  if (ss.i < ss.qs.length - 1) { ss.i++; showQuestion(); } else finishLevel();
}

function finishLevel() {
  const ss = S.session, t = ss.topic, lv = ss.level;
  const ratio = ss.firstTry / ss.qs.length;
  const st = ratio >= 0.9 ? 3 : ratio >= 0.7 ? 2 : ratio >= 0.5 ? 1 : 0;   // menos de la mitad a la primera: hay que reintentar
  const bonus = st * 20;
  S.progress[t.id] = S.progress[t.id] || { stars: {} };
  const prev = S.progress[t.id].stars[lv.id] || 0;
  if (st > 0) S.progress[t.id].stars[lv.id] = Math.max(prev, st);
  S.player.score = (S.player.score || 0) + ss.points + bonus;
  if (st === 3) award('star3');
  if (topicDone(t.id)) award(t.id);
  save();
  renderResult({ st, bonus });
}

function renderResult({ st, bonus }) {
  const ss = S.session, t = ss.topic, lv = ss.level, el = $('#screen-result');
  const passed = st > 0;
  const next = passed && t.levels[t.levels.findIndex(l => l.id === lv.id) + 1];
  el.innerHTML = `<section class="result">
    <div class="r-stars" aria-label="${st} estrellas">${[1, 2, 3].map(i => `<span class="${i <= st ? 'on' : ''}">★</span>`).join('')}</div>
    <h1>${st === 3 ? '¡Nivel perfecto!' : passed ? '¡Nivel completado!' : '¡Casi lo logras!'}</h1>
    <div id="r-mascot" class="r-mascot"></div>
    <div class="r-stats"><span class="pill">🎯 ${ss.firstTry}/${ss.qs.length} a la primera</span><span class="pill">🏆 +${ss.points + bonus} puntos</span>${S.guest ? '<span class="pill warn">Invitado: no se guarda</span>' : ''}</div>
    <p class="r-note">${passed ? 'Puedes reiniciar el nivel: tendrás las mismas reglas con números nuevos.' : 'Para pasar, acierta la mitad o más a la primera. Reinicia el nivel: tendrás las mismas reglas con números nuevos.'}</p>
    ${quote(passed ? 2 : 0)}
    <div class="r-actions">${next ? '<button class="btn btn-primary btn-lg" id="r-next">Siguiente nivel →</button>' : ''}
      <button class="btn ${passed ? 'btn-ghost' : 'btn-primary btn-lg'}" id="r-again">🔄 Reiniciar nivel (números nuevos)</button><button class="btn btn-ghost" id="r-back">Volver al tema</button>${topicDone(t.id) ? `<button class="btn btn-ghost" id="r-reset">🧹 Borrar mi progreso de ${esc(t.name)}</button>` : ''}</div></section>`;
  const m = Mascot.mount($('#r-mascot')); m.onTap(openBio);
  if (passed) { m.mood('cheer'); m.garden(8); m.say(st === 3 ? '¡Estoy muy orgulloso de ti!' : '¡Buen trabajo, sigue practicando!'); Sound.play('star'); }
  else { m.mood('think'); m.say('No te preocupes, ¡lo intentamos otra vez con otros números!'); }
  speak(passed ? 'fin_bien' : 'fin_reintenta');
  if (next) $('#r-next').addEventListener('click', () => startLevel(t, next));
  $('#r-again').addEventListener('click', () => startLevel(t, lv));
  $('#r-back').addEventListener('click', () => renderTopic(t.id));
  if ($('#r-reset')) $('#r-reset').addEventListener('click', () => resetTopic(t));
  show('result');
}

/* ============================================================
   6. PRUEBAS EN MODO QUIOSCO (bloqueo de salida y de copia)
============================================================ */
const Kiosk = (() => {
  let on = false, last = 0, cb = null;
  const fsOk = () => !!document.documentElement.requestFullscreen;
  const block = e => { if (on) e.preventDefault(); };
  const violation = reason => {
    if (!on) return;
    const now = Date.now(); if (now - last < 1500) return; last = now;
    $('#exam-cover').classList.remove('hidden'); $('#exam-cover-msg').textContent = reason;
    cb && cb(reason);
  };
  const handlers = {
    vis: () => { if (document.hidden) violation('Saliste de la pantalla de la prueba.'); },
    blur: () => setTimeout(() => { if (on && !document.hasFocus()) violation('Cambiaste de ventana durante la prueba.'); }, 250),
    fs: () => { if (on && fsOk() && !document.fullscreenElement) violation('Saliste de la pantalla completa.'); },
    key: e => {
      if (!on) return;
      if (e.key === 'PrintScreen') { violation('Se detectó un intento de captura de pantalla.'); try { navigator.clipboard.writeText(' ').catch(() => {}); } catch (x) { /* nada */ } }
      const k = e.key.toLowerCase();
      if (((e.ctrlKey || e.metaKey) && ['c', 'x', 'v', 'p', 's', 'u', 'a'].includes(k)) || e.key === 'F12'
        || ((e.ctrlKey || e.metaKey) && e.shiftKey && ['i', 'j', 'c', 's'].includes(k))) e.preventDefault();
    },
    unload: e => { if (on) { e.preventDefault(); e.returnValue = ''; } }
  };
  function enter(onViolation) {
    on = true; cb = onViolation; last = Date.now();
    document.body.classList.add('exam-mode');
    if (fsOk()) document.documentElement.requestFullscreen().catch(() => {});
    document.addEventListener('visibilitychange', handlers.vis);
    window.addEventListener('blur', handlers.blur);
    document.addEventListener('fullscreenchange', handlers.fs);
    document.addEventListener('keydown', handlers.key, true);
    window.addEventListener('beforeunload', handlers.unload);
    ['contextmenu', 'copy', 'cut', 'paste', 'dragstart', 'selectstart'].forEach(ev => document.addEventListener(ev, block));
  }
  function exit() {
    on = false; cb = null;
    document.body.classList.remove('exam-mode'); $('#exam-cover').classList.add('hidden');
    document.removeEventListener('visibilitychange', handlers.vis);
    window.removeEventListener('blur', handlers.blur);
    document.removeEventListener('fullscreenchange', handlers.fs);
    document.removeEventListener('keydown', handlers.key, true);
    window.removeEventListener('beforeunload', handlers.unload);
    ['contextmenu', 'copy', 'cut', 'paste', 'dragstart', 'selectstart'].forEach(ev => document.removeEventListener(ev, block));
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  }
  $('#exam-cover-btn').addEventListener('click', () => {
    if (fsOk() && !document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
    $('#exam-cover').classList.add('hidden');
  });
  return { enter, exit };
})();

function examIntro(exam) {
  Sound.play('click');
  const m = modal(`<div class="modal-icon">📝</div><h2>${esc(exam.title)}</h2>
    <p>${exam.questionCount} preguntas · ⏱ ${durLabel(exam.minutes)} · una sola oportunidad.</p>
    ${exam.minutes > 0 ? '<p class="small">Cuando se acabe el tiempo la prueba se cierra sola y ya no podrás responder.</p>' : ''}
    <ul class="rules"><li>La prueba se abre en <b>pantalla completa</b>.</li><li>No cambies de ventana ni salgas de la pantalla.</li><li>No se puede copiar, pegar ni capturar la pantalla.</li>
      <li>Con <b>${CFG.EXAM_MAX_VIOLATIONS} faltas</b> la prueba se entrega sola.</li><li>Don Bosco no da ayudas durante la prueba.</li></ul>
    <div class="modal-actions"><button class="btn btn-ghost" id="e-no">Ahora no</button><button class="btn btn-primary" id="e-go">Empezar prueba</button></div>`, { dismiss: false });
  speak('prueba_inicio');
  $('#e-no').addEventListener('click', m.close);
  $('#e-go').addEventListener('click', async () => {
    $('#e-go').disabled = true; $('#e-go').textContent = 'Preparando…';
    const r = await Store.startExamAttempt(exam.id);
    if (!r.ok) { $('#e-go').disabled = false; $('#e-go').textContent = 'Empezar prueba'; toast(r.error); return; }
    m.close(); startExam(exam, r);
  });
}

function startExam(exam, attempt) {
  const evaluation = attempt.evaluation;
  const questions = evaluation.questions.map(question => ({
    id: question.id, text: question.enunciado, type: question.tipo, visual: question.visual || '', options: question.opciones || []
  }));
  const startedAt = new Date(attempt.startedAt).getTime();
  const deadlines = [];
  if (evaluation.minutes > 0) deadlines.push(startedAt + evaluation.minutes * 60000);
  if (evaluation.closesAt) deadlines.push(new Date(evaluation.closesAt).getTime());
  const deadline = deadlines.length ? Math.min(...deadlines) : null;
  const ss = S.session = {
    mode: 'exam', exam, intentoId: attempt.intentoId, qs: questions, i: 0,
    answers: new Map(), violations: 0, selected: null, deadline, t0: startedAt, done: false
  };
  if (!exam.isLevel) Kiosk.enter(reason => {
    ss.violations++;
    toast(`Falta ${ss.violations} de ${CFG.EXAM_MAX_VIOLATIONS}`);
    if (ss.violations >= CFG.EXAM_MAX_VIOLATIONS) finishExam(true, false);
  });
  const el = $('#screen-play');
  el.innerHTML = `<header class="play-top">${exam.isLevel ? '<button class="btn btn-ghost btn-sm" id="lv-quit" aria-label="Salir del nivel">✕</button>' : ''}<span class="pill">${exam.isLevel ? '⭐' : '📝'} ${esc(exam.title)}</span>
      <div class="pbar"><div id="pfill"></div></div><span class="pill" id="e-count"></span>${exam.isLevel ? '' : '<span class="pill timer" id="e-timer"></span>'}</header>
    <section class="play-grid exam"><div class="qcard" id="qcard"><p class="qtext" id="qtext"></p><div class="qvis"><div class="eq" id="qeq"></div></div>
      <div class="options" id="options"></div><div class="qfoot"><button class="btn btn-primary btn-lg" id="qnext" disabled>Siguiente →</button></div></div></section>`;
  $('#qnext').addEventListener('click', examNext);
  if (exam.isLevel) {
    $('#lv-quit').addEventListener('click', () => {
      const m = modal(`<h2>¿Salir del nivel?</h2><p>Perderás lo que llevas en este nivel.</p><div class="modal-actions"><button class="btn btn-ghost" id="k-no">Seguir jugando</button><button class="btn btn-primary" id="k-yes">Salir</button></div>`);
      $('#k-no').addEventListener('click', m.close);
      $('#k-yes').addEventListener('click', () => { m.close(); ss.done = true; renderTopic(exam.topicId); });
    });
    show('play'); showExamQuestion(); return;
  }
  const tick = () => {
    if (!deadline) { $('#e-timer').textContent = `⏱ ${fmtTime(Math.round((Date.now() - ss.t0) / 1000))}`; return; }
    const left = Math.max(0, Math.round((deadline - Date.now()) / 1000));
    const h = Math.floor(left / 3600), mm = Math.floor(left % 3600 / 60), sc = left % 60;
    $('#e-timer').textContent = `⏱ ${h ? h + ':' + String(mm).padStart(2, '0') : mm}:${String(sc).padStart(2, '0')}`;
    $('#e-timer').classList.toggle('low', left <= 60);
    if (left <= 0) finishExam(false, true);
  };
  ss.timer = setInterval(tick, 500); tick();
  show('play'); showExamQuestion();
}

function showExamQuestion() {
  const ss = S.session, question = ss.qs[ss.i];
  ss.selected = null;
  $('#pfill').style.width = `${ss.i / ss.qs.length * 100}%`;
  $('#e-count').textContent = `${ss.i + 1} / ${ss.qs.length}`;
  const visual = question.visual && window.MQVisual ? question.visual : '';
  $('#qtext').textContent = visual ? '¿Cuánto es?' : question.text;
  $('#qeq').innerHTML = visual ? MQVisual.equationHtml(question.text, visual) : '';
  $('#qnext').disabled = true; $('#qnext').textContent = ss.i === ss.qs.length - 1 ? 'Entregar ✓' : 'Siguiente →';
  const box = $('#options');
  if (question.options.length) {
    box.innerHTML = question.options.map(option => `<button class="opt" data-option-id="${esc(option.id)}" data-label="${esc(option.etiqueta)}">${visual ? MQVisual.optionHtml(option.texto, visual) : `<b>${esc(option.etiqueta)}.</b> ${esc(option.texto)}`}</button>`).join('');
    $$('.opt', box).forEach(button => button.addEventListener('click', () => {
      $$('.opt', box).forEach(item => item.classList.remove('picked')); button.classList.add('picked');
      ss.answers.set(question.id, { preguntaId: question.id, opcionId: button.dataset.optionId });
      ss.selected = button.dataset.label; $('#qnext').disabled = false; Sound.play('click');
    }));
  } else {
    box.innerHTML = `<input class="answer-input" id="e-input" inputmode="numeric" autocomplete="off" placeholder="Tu respuesta" />`;
    $('#e-input').addEventListener('input', event => {
      const value = event.target.value.trim();
      ss.selected = value;
      if (value) ss.answers.set(question.id, { preguntaId: question.id, respuesta: value });
      else ss.answers.delete(question.id);
      $('#qnext').disabled = !value;
    });
    $('#e-input').focus();
  }
}

function examNext() {
  const ss = S.session;
  if (ss.i < ss.qs.length - 1) { ss.i++; showExamQuestion(); } else finishExam(false, false);
}

async function finishExam(auto, timeout) {
  const ss = S.session; if (!ss || ss.done) return; ss.done = true;
  clearInterval(ss.timer); Kiosk.exit(); $('#modal-root').innerHTML = '';
  const seconds = ss.exam.minutes > 0 ? Math.min(Math.max(0, Math.round((Date.now() - ss.t0) / 1000)), ss.exam.minutes * 60) : Math.max(0, Math.round((Date.now() - ss.t0) / 1000));
  const respuestas = ss.qs.map(question => ss.answers.get(question.id) || { preguntaId: question.id });
  const submitted = ss.exam.guest ? await Store.gradeGuestLevel(ss.exam.id, respuestas) : await Store.submitExamAttempt(ss.intentoId, respuestas);
  const el = $('#screen-result');
  if (!submitted.ok) {
    el.innerHTML = `<section class="result exam-result"><h1>No se pudo entregar</h1><div class="notice">${esc(submitted.error)}</div><p>Vuelve a “Pruebas” para ver si quedó registrada. Si el tiempo terminó, consulta con tu profesor.</p><div class="r-actions"><button class="btn btn-primary btn-lg" id="r-home">Volver a pruebas</button></div></section>`;
    $('#r-home').addEventListener('click', () => { S.tab = 'pruebas'; renderLobby(); });
    show('result'); return;
  }
  const result = submitted.result;
  const good = result.percentage >= 70;
  if (ss.exam.isLevel) {
    el.innerHTML = `<section class="result exam-result"><h1>${good ? '¡Nivel superado!' : '¡Sigue practicando!'}</h1>
      <div id="r-mascot" class="r-mascot"></div>
      <div class="stat-grid"><div class="stat good"><span class="stat-ic">✅</span><b>${result.correct}</b><small>Correctas de ${result.total}</small></div><div class="stat bad"><span class="stat-ic">❌</span><b>${result.total - result.correct}</b><small>Por repasar</small></div></div>
      <div class="r-actions"><button class="btn btn-ghost btn-lg" id="r-again">Jugar otra vez</button><button class="btn btn-primary btn-lg" id="r-home">Volver al tema</button></div></section>`;
    const m = Mascot.mount($('#r-mascot')); m.mood(good ? 'cheer' : 'think'); m.say(good ? '¡Muy bien hecho!' : '¡Tú puedes, inténtalo otra vez!');
    speak(good ? 'fin_bien' : 'fin_reintenta');
    $('#r-home').addEventListener('click', () => renderTopic(ss.exam.topicId));
    $('#r-again').addEventListener('click', () => renderTopic(ss.exam.topicId));
    levelsAt = 0; show('result'); return;
  }
  el.innerHTML = `<section class="result exam-result"><h1>Prueba entregada</h1>
    <div class="grade-badge ${good ? 'ok' : 'low'}" aria-label="Calificación final"><small>Calificación final</small><b>${result.grade.toFixed(1)}</b><span>sobre 10 · ${result.percentage}%</span></div>
    <div id="r-mascot" class="r-mascot"></div>
    <div class="stat-grid">
      <div class="stat good"><span class="stat-ic">✅</span><b>${result.correct}</b><small>Correctas de ${result.total}</small></div>
      <div class="stat bad"><span class="stat-ic">❌</span><b>${result.total - result.correct}</b><small>Errores o sin responder</small></div>
      <div class="stat time"><span class="stat-ic">⏱</span><b>${fmtTime(seconds)}</b><small>Tiempo empleado</small></div>
    </div>
    <div class="r-stats">${auto ? '<span class="pill warn">Entrega automática por faltas</span>' : ''}${timeout ? '<span class="pill warn">Se acabó el tiempo</span>' : ''}${ss.violations ? `<span class="pill warn">Faltas: ${ss.violations}</span>` : ''}</div>
    <div class="r-actions"><button class="btn btn-primary btn-lg" id="r-home">Volver al inicio</button></div></section>`;
  const m = Mascot.mount($('#r-mascot')); m.mood(good ? 'cheer' : 'think'); m.say(good ? '¡Muy buen trabajo!' : '¡Gracias por tu esfuerzo, sigue practicando!');
  if (timeout) speak('prueba_fin'); else speak(good ? 'fin_bien' : 'fin_reintenta');
  $('#r-home').addEventListener('click', () => { S.tab = 'pruebas'; renderLobby(); });
  show('result');
}

/* ---------- Arranque ---------- */
window.addEventListener('mq:logout', () => {
  if (S.role !== 'student' || S.guest) return;
  Object.assign(S, { role: null, guest: false, user: null, player: { score: 0, badges: [] }, progress: {}, topic: null, session: null, tab: 'temas' });
  renderWelcome();
  toast('Tu sesión terminó. Vuelve a entrar.');
});
Sound.init();
refreshLevels();
if (new URLSearchParams(location.search).has('inicio')) { history.replaceState(null, '', location.pathname); renderWelcome(); } else renderSplash();

/* Señal de "estoy conectado" para que el profesor vea quién está en línea. */
setInterval(() => {
  if (S.user && !S.guest && !document.hidden) fetch('/api/auth/sesion', { credentials: 'same-origin' }).catch(() => {});
}, 60000);
