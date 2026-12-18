'use strict';

(() => {
  const state = {
    user: null, csrf: null, view: 'cursos', authMode: 'login', courses: [], evaluations: [],
    students: [], grades: [], reports: null, notifications: [], editor: null, editorWarning: '',
    selectedCourse: '', search: '', allowlist: [], audit: [], pending: [], summary: {}
  };
  const app = document.querySelector('#app');
  const modalRoot = document.querySelector('#modal-root');
  const toastNode = document.querySelector('#toast');
  let toastTimer;

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  const fmt = value => value ? new Date(value).toLocaleString('es-EC') : '—';
  const pad2 = n => String(n).padStart(2, '0');
  // Fecha del servidor -> "18/12/2026 08:30" (lo que el docente escribe y lee)
  const localDate = value => {
    if (!value) return '';
    const d = new Date(value);
    return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  };
  // Lo escrito ("18/12/2026 08:30", "18-12-2026 8:30", "2026-12-18 08:30" o solo la fecha) -> Date o null
  function parseDateTime(text, endOfDay = false) {
    const raw = String(text || '').trim();
    if (!raw) return null;
    let m = raw.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})(?:[ T,]+(\d{1,2})(?:[:h.](\d{2}))?)?$/);
    let y, mo, d, h, mi, hasTime;
    if (m) { d = +m[1]; mo = +m[2]; y = +m[3]; hasTime = m[4] !== undefined; h = +(m[4] ?? 0); mi = +(m[5] ?? 0); }
    else {
      m = raw.match(/^(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})(?:[ T,]+(\d{1,2})(?:[:h.](\d{2}))?)?$/);
      if (!m) return undefined;
      y = +m[1]; mo = +m[2]; d = +m[3]; hasTime = m[4] !== undefined; h = +(m[4] ?? 0); mi = +(m[5] ?? 0);
    }
    if (!hasTime && endOfDay) { h = 23; mi = 59; }
    const date = new Date(y, mo - 1, d, h, mi);
    if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d || h > 23 || mi > 59) return undefined;
    return date;
  }
  const longDate = date => date.toLocaleString('es-EC', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const pickerValue = text => { const d = parseDateTime(text); return d ? `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}` : ''; };

  function toast(message) {
    toastNode.textContent = message;
    toastNode.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastNode.classList.remove('show'), 3500);
  }

  function openModal(html, wide = false) {
    modalRoot.innerHTML = `<div class="modal-back"><section class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true">${html}</section></div>`;
    $('.modal-back').addEventListener('click', event => { if (event.target.classList.contains('modal-back')) closeModal(); });
    return $('.modal');
  }

  function closeModal() { modalRoot.innerHTML = ''; }
  const modalHead = title => `<div class="modal-head"><h2>${esc(title)}</h2><button class="x" type="button" data-close aria-label="Cerrar">✕</button></div>`;
  const bindClose = root => $$('[data-close]', root).forEach(button => button.addEventListener('click', closeModal));

  async function ensureCsrf() {
    if (state.csrf) return state.csrf;
    const response = await fetch('/api/auth/csrf', { credentials: 'same-origin' });
    const data = await response.json();
    state.csrf = data.csrf;
    return state.csrf;
  }

  async function api(path, options = {}) {
    const method = options.method || 'GET';
    const headers = { ...(options.headers || {}) };
    if (options.body && !(options.body instanceof FormData)) headers['Content-Type'] = 'application/json';
    if (method !== 'GET') headers['X-CSRF-Token'] = await ensureCsrf();
    let response = await fetch(path, {
      method, headers, credentials: 'same-origin',
      body: options.body instanceof FormData ? options.body : options.body ? JSON.stringify(options.body) : undefined
    });
    if (response.status === 403 && (await response.clone().json()).code === 'CSRF') {
      state.csrf = null;
      headers['X-CSRF-Token'] = await ensureCsrf();
      response = await fetch(path, {
        method, headers, credentials: 'same-origin',
        body: options.body instanceof FormData ? options.body : options.body ? JSON.stringify(options.body) : undefined
      });
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (response.status === 401 && !path.startsWith('/api/auth/')) showLogin();
      const error = new Error(data.error || 'No se pudo completar la operación');
      error.details = data.details;
      throw error;
    }
    return data;
  }

  function showLogin(message = '') {
    state.user = null;
    app.innerHTML = `<div class="login-page"><div class="login-card">
      <h1>MathQuest <span class="muted">· Don Bosco</span></h1>
      <p class="lead">Panel de docentes y administradores. El administrador entra por este mismo panel.</p>
      ${message ? `<div class="notice">${esc(message)}</div>` : ''}
      <div class="tabs"><button type="button" data-auth="login" class="${state.authMode === 'login' ? 'active' : ''}">Iniciar sesión</button><button type="button" data-auth="registro" class="${state.authMode === 'registro' ? 'active' : ''}">Crear cuenta</button></div>
      <form id="auth-form">
        <label>Correo institucional<input name="email" type="email" autocomplete="username" placeholder="apellido.nombre@donbosco.edu.ec" required></label>
        <label>Contraseña<input name="password" type="password" autocomplete="${state.authMode === 'login' ? 'current-password' : 'new-password'}" minlength="4" required></label>
        ${state.authMode === 'registro' ? '<p class="small muted">Docentes y administradores: mínimo 12 caracteres. Estudiantes: mínimo 4. Docentes: un administrador debe aprobar la cuenta.</p>' : ''}
        <p class="error" id="auth-error" role="alert"></p>
        <button class="btn primary" style="width:100%" type="submit">${state.authMode === 'login' ? 'Entrar al panel' : 'Registrarme'}</button>
      </form>
      <p class="small muted" style="margin-top:16px">¿Eres estudiante? <a href="/index.html">Entra al juego aquí</a>.</p>
    </div></div>`;
    $$('[data-auth]').forEach(button => button.addEventListener('click', () => { state.authMode = button.dataset.auth; showLogin(); }));
    $('#auth-form').addEventListener('submit', async event => {
      event.preventDefault();
      const form = new FormData(event.target);
      const body = Object.fromEntries(form.entries());
      const error = $('#auth-error');
      error.textContent = '';
      const button = $('button[type=submit]', event.target);
      button.disabled = true;
      try {
        if (state.authMode === 'registro') {
          const result = await api('/api/auth/registro', { method: 'POST', body });
          showLogin(result.message + (result.manualActivation ? ' Como el correo no está configurado, el administrador debe activar la cuenta.' : ''));
          return;
        }
        const result = await api('/api/auth/acceso', { method: 'POST', body });
        if (result.user.role === 'ESTUDIANTE') { location.href = '/index.html'; return; }
        state.user = result.user;
        if (result.user.role === 'ADMINISTRADOR') state.view = 'resumen';   // el administrador empieza en su Resumen
        renderShell();
        if (result.user.mustChangePassword) changePasswordModal(true);
      } catch (err) { error.textContent = err.message; }
      finally { button.disabled = false; }
    });
  }

  function navItems() {
    const items = [
      ['cursos', 'Cursos'], ['evaluaciones', 'Niveles y pruebas'], ['notas', 'Notas'],
      ['reportes', 'Reportes'], ['banco', 'Banco de preguntas'], ['soporte', 'Soporte'],
      ['notificaciones', 'Avisos']
    ];
    if (state.user.role === 'ADMINISTRADOR') items.unshift(
      ['resumen', 'Resumen'], ['docentes', 'Docentes'], ['administradores', 'Administradores'],
      ['estudiantes', 'Todos los estudiantes'], ['admin-cursos', 'Todos los cursos'],
      ['pendientes', 'Pendientes'], ['auditoria', 'Auditoría']
    );
    return items;
  }

  // Títulos de grupo del menú lateral (solo visuales).
  function navGroupTitle(id) {
    const first = state.user.role === 'ADMINISTRADOR' ? 'resumen' : 'cursos';
    if (id === first) return `<span class="nav-group">${state.user.role === 'ADMINISTRADOR' ? 'Administración' : 'Docencia'}</span>`;
    if (id === 'cursos' && state.user.role === 'ADMINISTRADOR') return '<span class="nav-group">Docencia</span>';
    return '';
  }

  function renderShell() {
    app.innerHTML = `<header class="topbar">
      <a class="brand" href="/panel.html">Math<span>Quest</span></a>
      <nav class="nav" aria-label="Panel">${navItems().map(([id, label]) => `${navGroupTitle(id)}<button type="button" data-view="${id}" class="${state.view === id ? 'active' : ''}">${label}</button>`).join('')}</nav>
      <div class="userbox"><span class="avatar">${state.user.role === 'ADMINISTRADOR' ? '🛡️' : '👩‍🏫'}</span><span class="name">${esc(state.user.nombres)}<br><small>${state.user.role === 'ADMINISTRADOR' ? 'Administrador' : 'Docente'}</small></span><button class="btn ghost small" id="logout" type="button">Salir</button></div>
    </header><main id="panel-main"></main>`;
    $$('[data-view]').forEach(button => button.addEventListener('click', () => { state.view = button.dataset.view; state.editor = null; renderView(); }));
    $('#logout').addEventListener('click', async () => { try { await api('/api/auth/salir', { method: 'POST', body: {} }); } catch (e) { /* igual se sale */ }
      state.user = null; location.href = '/?inicio=1'; });
    renderView();
  }

  async function renderView() {
    $$('[data-view]').forEach(button => button.classList.toggle('active', button.dataset.view === state.view));
    const main = $('#panel-main');
    if (!main) return;
    main.innerHTML = '<p class="empty">Cargando…</p>';
    try {
      const views = {
        cursos: renderCourses, evaluaciones: renderEvaluations, notas: renderGrades, reportes: renderReports,
        banco: renderBank, soporte: renderSupport, notificaciones: renderNotifications, resumen: renderSummary,
        docentes: renderTeachers, administradores: renderTeachers, estudiantes: renderAllStudents,
        'admin-cursos': renderAdminCourses, pendientes: renderPending, auditoria: renderAudit
      };
      await views[state.view]();
    } catch (error) { main.innerHTML = `<div class="error">${esc(error.message)}</div>`; }
  }

  const pageHead = (title, subtitle, actions = '') => `<div class="page-head"><div><h1>${esc(title)}</h1><p>${esc(subtitle)}</p></div><div class="row">${actions}</div></div>`;
  const courseOptions = (selected = '') => `<option value="">Todos los cursos</option>${state.courses.map(course => `<option value="${esc(course.id)}" ${course.id === selected ? 'selected' : ''}>${esc(course.name)} (${esc(course.code)})</option>`).join('')}`;

  async function loadCourses() {
    if (state.user.role === 'ADMINISTRADOR') {
      const data = await api('/api/admin/cursos');
      state.courses = data.courses.map(course => ({ ...course, id: course.id, name: course.name, code: course.code }));
    } else state.courses = (await api('/api/cursos/mios')).courses;
  }

  /* Cursos y matrículas */
  async function renderCourses() {
    await loadCourses();
    const main = $('#panel-main');
    const canManage = state.user.role !== 'ESTUDIANTE';
    main.innerHTML = pageHead('Mis cursos', 'Crea cursos, controla la matrícula y atiende a tus estudiantes.', canManage ? '<button class="btn primary" id="new-course">➕ Nuevo curso</button>' : '') +
      (state.courses.length ? `<div class="course-grid">${state.courses.map(course => `<article class="course"><span class="badge ${course.archived ? 'amber' : 'green'}">${course.archived ? 'Archivado' : 'Activo'}</span><h3 style="margin-top:10px">${esc(course.name)}</h3><p class="small muted">${esc(course.teachers || course.teacherName || '')}</p><p class="small">${course.enrollmentMode === 'APROBACION' || course.mode === 'APROBACION' ? '✋ Con aprobación' : course.enrollmentMode === 'CLAVE' || course.mode === 'CLAVE' ? '🔑 Con contraseña' : '🟢 Libre'} · ${course.count ?? course.students ?? 0} estudiantes</p><div class="actions"><button class="btn ghost small" data-course-students="${esc(course.id)}">Estudiantes</button>${canManage ? `<button class="btn ghost small" data-edit-course="${esc(course.id)}">Editar</button><button class="btn ghost small" data-archive-course="${esc(course.id)}">Archivar</button><button class="btn danger small" data-delete-course="${esc(course.id)}">Eliminar</button>` : ''}</div></article>`).join('')}</div>` : '<div class="card empty">Todavía no hay cursos. Crea el primero con su nombre.</div>');
    if (canManage) $('#new-course').addEventListener('click', () => courseModal());
    $$('[data-edit-course]').forEach(button => button.addEventListener('click', () => courseModal(button.dataset.editCourse)));
    $$('[data-archive-course]').forEach(button => button.addEventListener('click', () => archiveCourse(button.dataset.archiveCourse)));
    $$('[data-delete-course]').forEach(button => button.addEventListener('click', () => deleteCourse(button.dataset.deleteCourse)));
    $$('[data-course-students]').forEach(button => button.addEventListener('click', () => courseStudentsModal(button.dataset.courseStudents)));
  }

  function courseModal(id = '') {
    const course = state.courses.find(item => item.id === id);
    const mode = course?.enrollmentMode || course?.mode || 'LIBRE';
    const root = openModal(`${modalHead(course ? 'Editar curso' : 'Nuevo curso')}<form id="course-form">
      <label>Nombre del curso<input name="nombre" maxlength="120" value="${esc(course?.name || '')}" placeholder="Tercero B, Matemáticas" required></label>
      <p class="small muted">Los estudiantes buscan el curso por este nombre.</p>
      <label class="check"><input type="checkbox" id="course-has-pass" ${mode === 'CLAVE' ? 'checked' : ''}> 🔑 Poner contraseña al curso</label>
      <div id="course-pass-wrap" class="${mode === 'CLAVE' ? '' : 'hidden'}"><label>Contraseña (máximo 4 letras o números)<input name="clave" id="course-pass" maxlength="4" pattern="[A-Za-z0-9]{1,4}" autocomplete="off" inputmode="text" placeholder="${course?.passSet ? 'Vacío = conservar la actual' : 'Ej: 4821'}" style="max-width:160px;font-size:1.3rem;letter-spacing:4px;text-align:center"></label></div>
      <label class="check"><input type="checkbox" id="course-approval" ${mode === 'APROBACION' ? 'checked' : ''}> ✋ Debo aprobar a cada estudiante que pida entrar</label>
      <label class="check"><input type="checkbox" name="matriculaAbierta" ${course?.enrollmentOpen === false ? '' : 'checked'}> Matrícula abierta</label>
      <p class="error" id="course-error"></p><div class="modal-actions"><button type="button" class="btn ghost" data-close>Cancelar</button><button type="submit" class="btn primary">Guardar curso</button></div></form>`);
    bindClose(root);
    const hasPass = $('#course-has-pass'), approval = $('#course-approval');
    hasPass.addEventListener('change', () => { $('#course-pass-wrap').classList.toggle('hidden', !hasPass.checked); if (hasPass.checked) approval.checked = false; });
    approval.addEventListener('change', () => { if (approval.checked) { hasPass.checked = false; $('#course-pass-wrap').classList.add('hidden'); } });
    $('#course-pass').addEventListener('input', event => { event.target.value = event.target.value.replace(/[^A-Za-z0-9]/g, '').slice(0, 4); });
    $('#course-form').addEventListener('submit', async event => {
      event.preventDefault();
      const form = new FormData(event.target);
      const modo = hasPass.checked ? 'CLAVE' : approval.checked ? 'APROBACION' : 'LIBRE';
      const body = { nombre: form.get('nombre'), modo, clave: hasPass.checked ? form.get('clave') : '', publico: true, matriculaAbierta: form.has('matriculaAbierta') };
      try {
        await api(id ? `/api/cursos/${id}` : '/api/cursos', { method: id ? 'PUT' : 'POST', body });
        closeModal(); toast('Curso guardado'); renderView();
      } catch (error) { $('#course-error').textContent = error.message; }
    });
  }

  async function archiveCourse(id) {
    if (!confirm('¿Archivar este curso? Se cerrará la matrícula.')) return;
    try { await api(`/api/cursos/${id}/archivar`, { method: 'POST', body: {} }); toast('Curso archivado'); renderView(); }
    catch (error) { toast(error.message); }
  }

  async function deleteCourse(id) {
    const course = state.courses.find(item => item.id === id);
    const root = openModal(`${modalHead('Eliminar curso')}<p>Se eliminará <b>${esc(course.name)}</b> de forma lógica. Esta acción no se puede deshacer desde el panel.</p><label>Escribe el nombre del curso (<b>${esc(course.name)}</b>) para confirmar<input id="delete-code" autocomplete="off"></label><p class="error" id="delete-error"></p><div class="modal-actions"><button class="btn ghost" data-close>Cancelar</button><button class="btn danger" id="confirm-delete">Eliminar definitivamente</button></div>`);
    bindClose(root);
    $('#confirm-delete').addEventListener('click', async () => {
      try { await api(`/api/cursos/${id}`, { method: 'DELETE', body: { confirmacion: $('#delete-code').value.trim() } }); closeModal(); toast('Curso eliminado'); renderView(); }
      catch (error) { $('#delete-error').textContent = error.message; }
    });
  }

  async function courseStudentsModal(id) {
    const data = await api(`/api/cursos/${id}/estudiantes`);
    const root = openModal(`${modalHead('Estudiantes del curso')}<form id="enroll-search" class="toolbar"><label class="grow">Buscar estudiante para matricular<input name="q" minlength="3" required placeholder="Correo, nombre o apellido"></label><button class="btn primary">Buscar</button></form><div id="enroll-results"></div><div class="toolbar"><label>Matrícula masiva (CSV con columna email)<input type="file" id="csv-file" accept=".csv,text/csv"></label><button class="btn ghost" id="csv-upload">Subir CSV</button></div><p class="small muted">Solo se matriculan correos que ya tengan una cuenta activa.</p><div class="table-wrap"><table><thead><tr><th>Estudiante</th><th>Estado</th><th>Promedio</th><th>Acciones</th></tr></thead><tbody>${data.students.length ? data.students.map(student => `<tr><td>${esc(student.apellidos)}, ${esc(student.nombres)}<br><small>${esc(student.email)}</small></td><td><span class="badge ${student.estado_matricula === 'ACTIVA' ? 'green' : student.estado_matricula === 'PENDIENTE' ? 'amber' : 'red'}">${esc(student.estado_matricula)}</span></td><td>${student.promedio == null ? '—' : esc(student.promedio) + '%'}</td><td><div class="actions">${student.estado_matricula === 'PENDIENTE' ? `<button class="btn primary small" data-approve="${esc(student.matricula_id)}">Aprobar</button><button class="btn ghost small" data-reject="${esc(student.matricula_id)}">Rechazar</button>` : ''}${student.estado_matricula === 'ACTIVA' ? `<button class="btn warn small" data-expel="${esc(student.matricula_id)}">Expulsar</button><button class="btn ghost small" data-unlock="${esc(student.id)}">Desbloquear</button><button class="btn ghost small" data-reset="${esc(student.id)}">Restablecer clave</button>` : ''}</div></td></tr>`).join('') : '<tr><td colspan="4" class="empty">No hay solicitudes ni estudiantes.</td></tr>'}</tbody></table></div>`, true);
    bindClose(root);
    $('#enroll-search').addEventListener('submit', async event => {
      event.preventDefault();
      const box = $('#enroll-results');
      try {
        const found = await api(`/api/cursos/${id}/buscar?q=${encodeURIComponent(new FormData(event.target).get('q'))}`);
        box.innerHTML = found.students.length
          ? `<div class="table-wrap"><table><tbody>${found.students.map(s => `<tr><td><b>${esc(s.apellidos)}, ${esc(s.nombres)}</b><br><small>${esc(s.email)}</small></td><td><button type="button" class="btn primary small" data-enroll="${esc(s.id)}">➕ Matricular</button></td></tr>`).join('')}</tbody></table></div>`
          : '<p class="empty">No hay estudiantes para agregar con ese dato. Puede que ya esté en el curso o que aún no tenga cuenta.</p>';
        $$('[data-enroll]', box).forEach(button => button.addEventListener('click', async () => {
          try { await api(`/api/cursos/${id}/matricular`, { method: 'POST', body: { estudianteId: button.dataset.enroll } }); toast('Estudiante matriculado'); courseStudentsModal(id); }
          catch (error) { toast(error.message); }
        }));
      } catch (error) { box.innerHTML = `<p class="error">${esc(error.message)}</p>`; }
    });
    $('#csv-upload').addEventListener('click', async () => {
      const file = $('#csv-file').files[0];
      if (!file) return toast('Selecciona un CSV');
      const body = new FormData(); body.append('archivo', file);
      try { const result = await api(`/api/cursos/${id}/matriculas/csv`, { method: 'POST', body }); toast(`${result.added} agregados; ${result.skipped.length} omitidos`); courseStudentsModal(id); }
      catch (error) { toast(error.message); }
    });
    $$('[data-approve]').forEach(button => button.addEventListener('click', () => enrollmentAction(id, button.dataset.approve, 'APROBAR')));
    $$('[data-reject]').forEach(button => button.addEventListener('click', () => enrollmentAction(id, button.dataset.reject, 'RECHAZAR')));
    $$('[data-expel]').forEach(button => button.addEventListener('click', () => enrollmentAction(id, button.dataset.expel, 'EXPULSAR')));
    $$('[data-unlock]').forEach(button => button.addEventListener('click', () => unlockStudent(button.dataset.unlock, 'docente')));
    $$('[data-reset]').forEach(button => button.addEventListener('click', () => resetStudentModal(button.dataset.reset, 'docente')));
  }

  async function enrollmentAction(courseId, enrollmentId, action) {
    try { await api(`/api/cursos/${courseId}/matriculas/${enrollmentId}`, { method: 'POST', body: { accion: action } }); closeModal(); toast('Matrícula actualizada'); }
    catch (error) { toast(error.message); }
  }

  /* Evaluaciones, importación y banco */
  async function renderEvaluations() {
    await loadCourses();
    const [evaluations, notifications] = await Promise.all([api('/api/docente/evaluaciones'), api('/api/docente/notificaciones')]);
    state.evaluations = evaluations.evaluations;
    state.notifications = notifications.notifications;
    $('#panel-main').innerHTML = pageHead('Niveles y pruebas', 'Arma las preguntas como se ven en el videojuego, míralas antes de publicar o súbelas desde un documento Word.', '<button class="btn primary" id="new-evaluation">➕ Nueva evaluación</button>') +
      importCard() +
      (state.evaluations.length ? `<div class="table-wrap"><table><thead><tr><th>Título</th><th>Curso</th><th>Tipo</th><th>Preguntas</th><th>Estado</th><th>Acciones</th></tr></thead><tbody>${state.evaluations.map(item => `<tr><td><b>${esc(item.title)}</b><br><small class="muted">${item.opensAt || item.closesAt ? `${fmt(item.opensAt)} → ${fmt(item.closesAt)}` : 'Sin fechas'}</small></td><td>${esc(item.courseName || 'Todos')}</td><td>${item.type === 'NIVEL' ? `Nivel${item.topic ? ' · ' + esc(TEMAS_ES[item.topic] || item.topic) : ''}` : 'Examen'}</td><td>${item.questionCount}</td><td><span class="badge ${item.status === 'PUBLICADA' ? 'green' : item.status === 'BORRADOR' ? 'amber' : ''}">${esc(item.status)}</span></td><td><div class="actions"><button class="btn ghost small" data-preview-eval="${esc(item.id)}">👁 Ver</button><button class="btn ghost small" data-edit-eval="${esc(item.id)}">Editar</button><button class="btn ghost small" data-duplicate="${esc(item.id)}">Duplicar</button>${item.status === 'BORRADOR' ? `<button class="btn primary small" data-publish="${esc(item.id)}">Publicar</button>` : `<button class="btn warn small" data-archive-eval="${esc(item.id)}">Archivar</button>`}<button class="btn danger small" data-delete-eval="${esc(item.id)}">Eliminar</button></div></td></tr>`).join('')}</tbody></table></div>` : '<div class="card empty">Aún no hay niveles ni pruebas.</div>');
    $('#new-evaluation').addEventListener('click', () => newEditor());
    $('#sample-preview').innerHTML = questionPreviewHtml(normalizeQuestion({ enunciado: '2 + 1', visual: 'fresa', respuestaCorrecta: 'C', opciones: [1, 2, 3, 4].map((n, i) => ({ etiqueta: 'ABCD'[i], texto: String(n) })) }));
    $('#import-file').addEventListener('change', async event => {
      const file = event.target.files[0];
      if (!file) return;
      const body = new FormData(); body.append('archivo', file);
      try {
        const result = await api('/api/docente/importar', { method: 'POST', body });
        state.editorWarning = [result.warning, ...(result.warnings || []).slice(0, 6)].filter(Boolean).join(' · ') || 'Revisa cada pregunta antes de guardar.';
        state.editor = { id: '', title: file.name.replace(/\.[^.]+$/, ''), type: 'EXAMEN', topic: '', courseId: '', description: '', durationMinutes: 0, opensAt: '', closesAt: '', questions: result.questions.map(normalizeQuestion) };
        renderEditor();
      } catch (error) {
        $('#import-error').textContent = error.message + (error.details?.errors ? ': ' + error.details.errors.join(' · ') : '');
      }
    });
    $$('[data-import-tab]').forEach(button => button.addEventListener('click', () => {
      $$('[data-import-tab]').forEach(b => b.classList.toggle('active', b === button));
      $('#import-pane-upload').classList.toggle('hidden', button.dataset.importTab !== 'upload');
      $('#import-pane-sample').classList.toggle('hidden', button.dataset.importTab !== 'sample');
    }));
    $$('[data-preview-eval]').forEach(button => button.addEventListener('click', async () => {
      try { const data = await api(`/api/docente/evaluaciones/${button.dataset.previewEval}`); previewModal(data.evaluation.questions.map(normalizeQuestion), data.evaluation.title); }
      catch (error) { toast(error.message); }
    }));
    $$('[data-edit-eval]').forEach(button => button.addEventListener('click', () => editEvaluation(button.dataset.editEval)));
    $$('[data-duplicate]').forEach(button => button.addEventListener('click', () => duplicateModal(button.dataset.duplicate)));
    $$('[data-publish]').forEach(button => button.addEventListener('click', () => setEvaluationStatus(button.dataset.publish, 'publicar')));
    $$('[data-archive-eval]').forEach(button => button.addEventListener('click', () => setEvaluationStatus(button.dataset.archiveEval, 'archivar')));
    $$('[data-delete-eval]').forEach(button => button.addEventListener('click', () => deleteEvaluation(button.dataset.deleteEval)));
  }

  const TEMAS_ES = { suma: '➕ Suma', resta: '➖ Resta', multiplicacion: '✖️ Multiplicación', division: '➗ División' };
  const FRUIT_LIST = window.MQVisual ? MQVisual.FRUITS : [];

  /* Qué se ve en la pestaña "Cómo debe verse" (no hay que descargar nada) */
  function importCard() {
    const line = (text, cls = '') => `<div class="doc-line ${cls}">${esc(text)}</div>`;
    return `<div class="card" id="import-card"><div class="tabs"><button type="button" class="active" data-import-tab="upload">📤 Subir documento</button><button type="button" data-import-tab="sample">👀 Cómo debe verse</button></div>
      <div class="notice">⚠️ <b>Ojo con el Word:</b> solo se pueden importar preguntas con <b>números</b> (por ejemplo 2 + 1). Las preguntas de <b>figuras</b> (círculos, triángulos…), de "cuál es el más grande" o de texto no se pueden hacer en el juego: quítalas del documento o escríbelas de nuevo con números.</div>
      <div id="import-pane-upload"><label>Importar un documento Word (.docx) o PDF<input type="file" id="import-file" accept=".docx,.pdf"></label>
      <p class="small muted">Después de subirlo verás cada pregunta en el editor y podrás corregirla antes de guardar.</p><p class="error" id="import-error"></p></div>
      <div id="import-pane-sample" class="hidden"><p class="small">Así debe verse tu documento de Word. Solo escribes <b>números</b>; el videojuego los dibuja como frutas.</p>
        <div class="doc-page">${line('PREGUNTA 1: 2 + 1', 'q')}${line('FRUTA: fresa', 'f')}${line('A) 1')}${line('B) 2')}${line('C) 3')}${line('D) 4')}${line('RESPUESTA: C', 'r')}<div class="doc-gap"></div>
        ${line('PREGUNTA 2: 5 - 2', 'q')}${line('FRUTA: banana', 'f')}${line('A) 1')}${line('B) 2')}${line('C) 3')}${line('D) 4')}${line('RESPUESTA: C', 'r')}</div>
        <ul class="small"><li>En <b>FRUTA</b> escribe fresa, manzana, sandía, naranja, banana o números. Si no la pones, se usan números.</li><li>Las respuestas son <b>solo números</b>; en el juego aparecen con la fruta al lado.</li><li>No hace falta escribir explicaciones.</li></ul>
        <p class="small muted">Así lo verá el estudiante:</p><div class="preview-card" id="sample-preview"></div></div></div>`;
  }

  function normalizeQuestion(question) {
    const opciones = ['A', 'B', 'C', 'D'].map((etiqueta, index) => {
      const found = (question.opciones || []).find(o => String(o.etiqueta).toUpperCase() === etiqueta) || (question.opciones || [])[index];
      return { etiqueta, texto: String(found?.texto ?? '') };
    });
    return { id: question.id, enunciado: question.enunciado || '', visual: question.visual || 'NUMEROS', puntos: question.puntos || 1, respuestaCorrecta: question.respuestaCorrecta || 'A', opciones };
  }

  function newEditor(question = null) {
    state.editorWarning = '';
    state.editor = { id: '', title: '', type: 'NIVEL', topic: '', courseId: '', description: '', durationMinutes: 0, opensAt: '', closesAt: '', questions: [question ? normalizeQuestion(question) : blankQuestion()] };
    renderEditor();
  }

  function blankQuestion() {
    return { enunciado: '', visual: 'fresa', puntos: 1, respuestaCorrecta: 'A', opciones: ['A', 'B', 'C', 'D'].map(etiqueta => ({ etiqueta, texto: '' })) };
  }

  async function editEvaluation(id) {
    const data = await api(`/api/docente/evaluaciones/${id}`);
    const item = data.evaluation;
    state.editorWarning = '';
    state.editor = { ...item, topic: item.topic || '', durationMinutes: item.minutes || 0, opensAt: localDate(item.opensAt), closesAt: localDate(item.closesAt), questions: item.questions.map(normalizeQuestion) };
    renderEditor();
  }

  /* Vista previa: igual que en el videojuego */
  function questionPreviewHtml(question, { showCorrect = false } = {}) {
    const visual = question.visual;
    const options = question.opciones.map(option => `<button type="button" class="pv-opt ${showCorrect && option.etiqueta === question.respuestaCorrecta ? 'correct' : ''}">${MQVisual.optionHtml(option.texto === '' ? '…' : option.texto, visual)}${showCorrect && option.etiqueta === question.respuestaCorrecta ? ' <span class="pv-ok">✔</span>' : ''}</button>`).join('');
    return `<p class="pv-title">¿Cuánto es?</p>${MQVisual.equationHtml(question.enunciado || '?', visual)}<div class="pv-options">${options}</div>`;
  }

  function previewModal(questions, title = '') {
    let index = 0;
    const root = openModal(`${modalHead('Así se ve en el videojuego' + (title ? ` · ${esc(title)}` : ''))}<div class="preview-card" id="pv-card"></div><div class="modal-actions"><button class="btn ghost" id="pv-prev">← Anterior</button><span class="small muted" id="pv-count"></span><button class="btn primary" id="pv-next">Siguiente →</button></div><p class="small muted">Lo marcado en verde es la respuesta correcta (el estudiante no lo ve).</p>`);
    bindClose(root);
    const draw = () => {
      $('#pv-card').innerHTML = questions.length ? questionPreviewHtml(questions[index], { showCorrect: true }) : '<p class="empty">Esta evaluación todavía no tiene preguntas.</p>';
      $('#pv-count').textContent = questions.length ? `Pregunta ${index + 1} de ${questions.length}` : '';
      $('#pv-prev').disabled = index === 0; $('#pv-next').disabled = index >= questions.length - 1;
    };
    $('#pv-prev').addEventListener('click', () => { index--; draw(); });
    $('#pv-next').addEventListener('click', () => { index++; draw(); });
    draw();
  }

  function dateField(field, label, value, hint) {
    return `<label>${label}<span class="dt-row"><input data-editor="${field}" data-datetext="${field}" value="${esc(value || '')}" placeholder="dd/mm/aaaa hh:mm" autocomplete="off" inputmode="numeric"><input class="dt-pick" type="datetime-local" data-picker="${field}" value="${esc(pickerValue(value))}" title="Elegir en el calendario"></span><small class="muted" id="dt-note-${field}">${hint}</small></label>`;
  }

  function dateNote(field, text) {
    const note = $(`#dt-note-${field}`);
    if (!note) return;
    const date = parseDateTime(text, field === 'closesAt');
    note.classList.toggle('bad', date === undefined);
    note.textContent = !String(text || '').trim() ? 'Escríbela así: 18/12/2026 08:30 (vacío = sin fecha)' : date === undefined ? 'No entiendo esa fecha. Usa 18/12/2026 08:30' : `✔ ${longDate(date)}`;
  }

  function renderEditor() {
    const editor = state.editor;
    $('#panel-main').innerHTML = pageHead(editor.id ? 'Editar evaluación' : 'Nueva evaluación', 'Escribe solo números: el videojuego los muestra como frutas o como números.', '<button class="btn ghost" id="back-evaluations">← Volver</button>') +
      (state.editorWarning ? `<div class="notice">${esc(state.editorWarning)}</div>` : '') +
      `<div class="card"><div class="editor-meta"><label>Título<input data-editor="title" value="${esc(editor.title)}" maxlength="140"></label><label>Tipo<select data-editor="type"><option value="NIVEL" ${editor.type === 'NIVEL' ? 'selected' : ''}>Nivel</option><option value="EXAMEN" ${editor.type === 'EXAMEN' ? 'selected' : ''}>Examen</option></select></label><label>Curso<select data-editor="courseId"><option value="">Todos los cursos</option>${state.courses.map(course => `<option value="${esc(course.id)}" ${editor.courseId === course.id ? 'selected' : ''}>${esc(course.name)}</option>`).join('')}</select></label></div>
      ${editor.type === 'NIVEL' ? `<label>Operación del nivel<select data-editor="topic"><option value="">Elige la operación…</option>${Object.entries(TEMAS_ES).map(([key, name]) => `<option value="${key}" ${editor.topic === key ? 'selected' : ''}>${name}</option>`).join('')}</select></label><p class="small muted">Los niveles no llevan tiempo, fechas ni descripción. Aparecen dentro del tema (Sumas, Restas…) para jugar cuando quieran.</p></div>` : `<label>Descripción<input data-editor="description" value="${esc(editor.description || '')}" maxlength="1000"></label>
      <div class="row"><label>Duración (minutos, 0 = sin límite)<input data-editor="durationMinutes" type="number" min="0" max="180" value="${esc(editor.durationMinutes || 0)}"></label>${dateField('opensAt', 'Apertura (fecha y hora)', editor.opensAt, 'Escríbela así: 18/12/2026 08:30 (vacío = sin fecha)')}${dateField('closesAt', 'Cierre (fecha y hora)', editor.closesAt, 'Escríbela así: 18/12/2026 08:30 (vacío = sin fecha)')}</div></div>`}
      <div id="questions">${editor.questions.map((question, index) => questionEditor(question, index)).join('')}</div>
      <button class="btn ghost" id="add-question">➕ Agregar pregunta</button>
      <div class="editor-actions"><button class="btn ghost" id="preview-all">👁 Vista previa</button><button class="btn primary" id="save-draft">Guardar borrador</button>${editor.id ? '<button class="btn primary" id="publish-draft">Guardar y publicar</button>' : ''}<button class="btn ghost" id="back-evaluations-2">Cancelar</button></div>`;
    $('#back-evaluations').addEventListener('click', backToEvaluations);
    $('#back-evaluations-2').addEventListener('click', backToEvaluations);
    $('#add-question').addEventListener('click', () => { editor.questions.push(blankQuestion()); renderEditor(); });
    $('#preview-all').addEventListener('click', () => previewModal(editor.questions, editor.title));
    $$('[data-editor]').forEach(input => input.addEventListener('input', () => {
      editor[input.dataset.editor] = input.type === 'number' ? Number(input.value) : input.value;
      if (input.dataset.editor === 'type') { renderEditor(); return; }
      if (input.dataset.datetext) { dateNote(input.dataset.datetext, input.value); const pick = $(`[data-picker="${input.dataset.datetext}"]`); if (pick) pick.value = pickerValue(input.value); }
    }));
    $$('[data-picker]').forEach(picker => picker.addEventListener('input', () => {
      if (!picker.value) return;
      const [d, t] = picker.value.split('T'); const [y, m, day] = d.split('-');
      const text = `${day}/${m}/${y} ${t}`; const field = picker.dataset.picker;
      editor[field] = text; $(`[data-datetext="${field}"]`).value = text; dateNote(field, text);
    }));
    $$('[data-qfield]').forEach(input => input.addEventListener('input', () => {
      const [index, field, optionIndex] = input.dataset.qfield.split('.');
      const question = editor.questions[index];
      if (field === 'enunciado') { input.value = input.value.replace(/[^0-9+\-−×÷xX*\/ ]/g, ''); question.enunciado = input.value; }
      else if (field === 'opcion') { input.value = input.value.replace(/[^0-9\-]/g, '').slice(0, 3); question.opciones[Number(optionIndex)].texto = input.value; }
      else question[field] = input.value;
      if (field === 'visual') { renderEditor(); return; }
      $(`#qprev-${index}`).innerHTML = questionPreviewHtml(question);
    }));
    $$('[data-qmode]').forEach(radio => radio.addEventListener('change', () => {
      const question = editor.questions[Number(radio.dataset.qmode)];
      question.visual = radio.value === 'NUMEROS' ? 'NUMEROS' : (FRUIT_LIST.some(f => f.id === question.visual) ? question.visual : 'fresa');
      renderEditor();
    }));
    $$('[data-qcorrect]').forEach(radio => radio.addEventListener('change', () => {
      const [index, label] = radio.dataset.qcorrect.split('.');
      editor.questions[Number(index)].respuestaCorrecta = label;
      $(`#qprev-${index}`).innerHTML = questionPreviewHtml(editor.questions[Number(index)]);
    }));
    $$('[data-remove-q]').forEach(button => button.addEventListener('click', () => { editor.questions.splice(Number(button.dataset.removeQ), 1); if (!editor.questions.length) editor.questions.push(blankQuestion()); renderEditor(); }));
    $('#save-draft').addEventListener('click', () => saveEditor(false));
    $('#publish-draft')?.addEventListener('click', () => saveEditor(true));
    if (editor.type !== 'NIVEL') ['opensAt', 'closesAt'].forEach(field => dateNote(field, editor[field]));
  }

  function questionEditor(question, index) {
    const useFruit = question.visual !== 'NUMEROS';
    return `<section class="question-editor"><div class="qhead"><h3>Pregunta ${index + 1}</h3><button class="btn danger small" type="button" data-remove-q="${index}">Quitar</button></div>
      <div class="mode-row"><span class="mode-label">Hacer con:</span>
        <label class="mode-pick ${useFruit ? 'on' : ''}"><input type="radio" name="mode-${index}" value="FRUTAS" data-qmode="${index}" ${useFruit ? 'checked' : ''}> 🍓 Frutas</label>
        <label class="mode-pick ${useFruit ? '' : 'on'}"><input type="radio" name="mode-${index}" value="NUMEROS" data-qmode="${index}" ${useFruit ? '' : 'checked'}> 🔢 Números</label>
        ${useFruit ? `<select data-qfield="${index}.visual" aria-label="Fruta">${FRUIT_LIST.map(f => `<option value="${f.id}" ${question.visual === f.id ? 'selected' : ''}>${f.emoji} ${f.name}</option>`).join('')}</select>` : ''}</div>
      <label>Pregunta (solo números y signos + − × ÷)<input data-qfield="${index}.enunciado" value="${esc(question.enunciado)}" maxlength="40" inputmode="text" placeholder="Ej: 2 + 1" autocomplete="off"></label>
      <p class="small muted" style="margin:0 0 6px">Marca con el círculo cuál es la respuesta correcta. Escribe solo números.</p>
      <div class="options-grid">${question.opciones.map((option, optionIndex) => `<label class="opt-edit"><input type="radio" name="correct-${index}" data-qcorrect="${index}.${option.etiqueta}" ${question.respuestaCorrecta === option.etiqueta ? 'checked' : ''} title="Respuesta correcta"><input data-qfield="${index}.opcion.${optionIndex}" value="${esc(option.texto)}" maxlength="3" inputmode="numeric" placeholder="Número" autocomplete="off"></label>`).join('')}</div>
      <div class="preview-card small-card" id="qprev-${index}">${questionPreviewHtml(question)}</div></section>`;
  }

  function backToEvaluations() { state.editor = null; state.view = 'evaluaciones'; renderView(); }

  async function saveEditor(publish) {
    const editor = state.editor;
    try {
      const isLevel = editor.type === 'NIVEL';
      if (isLevel && !editor.topic) throw new Error('Elige si el nivel es de suma, resta, multiplicación o división');
      const opens = isLevel ? null : parseDateTime(editor.opensAt), closes = isLevel ? null : parseDateTime(editor.closesAt, true);
      if (opens === undefined) throw new Error('La fecha de apertura no se entiende. Escríbela así: 18/12/2026 08:30');
      if (closes === undefined) throw new Error('La fecha de cierre no se entiende. Escríbela así: 18/12/2026 08:30');
      const body = { titulo: editor.title, tipo: editor.type, tema: isLevel ? editor.topic : undefined, cursoId: editor.courseId || null, descripcion: isLevel ? '' : editor.description, duracionMinutos: isLevel ? 0 : editor.durationMinutes, aperturaEn: opens ? opens.toISOString() : null, cierreEn: closes ? closes.toISOString() : null, preguntas: editor.questions.map(q => ({ enunciado: q.enunciado, visual: q.visual, puntos: q.puntos || 1, respuestaCorrecta: q.respuestaCorrecta, opciones: q.opciones })) };
      const result = await api(editor.id ? `/api/docente/evaluaciones/${editor.id}` : '/api/docente/evaluaciones', { method: editor.id ? 'PUT' : 'POST', body });
      editor.id = result.evaluation.id;
      if (publish) await api(`/api/docente/evaluaciones/${editor.id}/publicar`, { method: 'POST', body: {} });
      toast(publish ? 'Evaluación publicada' : 'Borrador guardado');
      if (publish) backToEvaluations(); else renderEditor();
    } catch (error) { toast(error.message); }
  }

  async function setEvaluationStatus(id, action) {
    try { await api(`/api/docente/evaluaciones/${id}/${action}`, { method: 'POST', body: {} }); toast('Estado actualizado'); renderView(); }
    catch (error) { toast(error.message); }
  }

  async function deleteEvaluation(id) {
    const root = openModal(`${modalHead('Eliminar evaluación')}<p>Esta acción es lógica y queda auditada.</p><label>Escribe ELIMINAR para confirmar<input id="eval-delete-confirm"></label><p class="error" id="eval-delete-error"></p><div class="modal-actions"><button class="btn ghost" data-close>Cancelar</button><button class="btn danger" id="eval-delete">Eliminar</button></div>`);
    bindClose(root);
    $('#eval-delete').addEventListener('click', async () => {
      try { await api(`/api/docente/evaluaciones/${id}`, { method: 'DELETE', body: { confirmacion: $('#eval-delete-confirm').value } }); closeModal(); toast('Evaluación eliminada'); renderView(); }
      catch (error) { $('#eval-delete-error').textContent = error.message; }
    });
  }

  function duplicateModal(id) {
    const root = openModal(`${modalHead('Duplicar evaluación')}<form id="duplicate-form"><label>Curso de destino<select name="cursoId"><option value="">Todos los cursos</option>${state.courses.map(course => `<option value="${esc(course.id)}">${esc(course.name)}</option>`).join('')}</select></label><p class="small muted">Se copian las preguntas y sus respuestas al nuevo borrador.</p><p class="error" id="duplicate-error"></p><div class="modal-actions"><button type="button" class="btn ghost" data-close>Cancelar</button><button class="btn primary">Duplicar</button></div></form>`);
    bindClose(root);
    $('#duplicate-form').addEventListener('submit', async event => {
      event.preventDefault();
      try { await api(`/api/docente/evaluaciones/${id}/duplicar`, { method: 'POST', body: { cursoId: new FormData(event.target).get('cursoId') || null } }); closeModal(); toast('Borrador duplicado'); renderView(); }
      catch (error) { $('#duplicate-error').textContent = error.message; }
    });
  }

  async function renderBank() {
    const data = await api('/api/docente/banco-preguntas');
    $('#panel-main').innerHTML = pageHead('Banco de preguntas', 'Reutiliza preguntas en nuevos niveles o exámenes.') + (data.questions.length ? `<div class="table-wrap"><table><thead><tr><th>Pregunta</th><th>Curso</th><th>Hecha con</th><th></th></tr></thead><tbody>${data.questions.map(question => `<tr><td>${esc(question.enunciado)}</td><td>${esc(question.curso_nombre || 'General')}</td><td>${window.MQVisual && MQVisual.emojiOf(question.visual) ? MQVisual.emojiOf(question.visual) + ' Frutas' : 'Números'}</td><td><button class="btn ghost small" data-use-question="${esc(question.id)}">Usar en borrador</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="card empty">El banco se llena al guardar preguntas.</div>');
    $$('[data-use-question]').forEach(button => button.addEventListener('click', async () => {
      const detail = await api(`/api/docente/banco-preguntas/${button.dataset.useQuestion}`);
      newEditor({ ...detail.question, puntos: 1 });
      toast('Pregunta cargada en un nuevo borrador');
    }));
  }

  /* Notas, reportes y avisos */
  async function renderGrades() {
    await loadCourses();
    if (!state.selectedCourse && state.courses.length) state.selectedCourse = state.courses[0].id;
    const main = $('#panel-main');
    main.innerHTML = pageHead('Notas acumulativas', 'Descarga tus notas: se borran solas pasados unos meses (te avisamos antes).') + `<div class="card"><div class="toolbar"><label>Curso<select id="grades-course">${courseOptions(state.selectedCourse)}</select></label><button class="btn ghost" id="copy-grades">Copiar datos</button><a class="btn ghost" id="csv-grades" href="#">Exportar CSV</a><a class="btn ghost" id="pdf-grades" href="#">Exportar PDF</a><a class="btn primary" href="https://aulavirtual.donbosco.edu.ec/" target="_blank" rel="noopener noreferrer">Subir al aula virtual ↗</a></div><div id="grades-table"></div></div>`;
    $('#grades-course').addEventListener('change', event => { state.selectedCourse = event.target.value; loadGradesTable(); });
    $('#copy-grades').addEventListener('click', async () => {
      const lines = [['Apellidos', 'Nombres', 'Evaluación', 'Porcentaje'], ...state.grades.map(row => [row.apellidos, row.nombres, row.titulo, row.porcentaje])];
      await navigator.clipboard.writeText(lines.map(line => line.join('\t')).join('\n'));
      try { await api(`/api/docente/cursos/${state.selectedCourse}/notas/marcar-descargadas`, { method: 'POST' }); } catch (e) { /* no crítico */ }
      toast('Notas copiadas'); loadGradesTable();
    });
    $('#csv-grades').addEventListener('click', event => { if (state.selectedCourse) { event.currentTarget.href = `/api/docente/cursos/${state.selectedCourse}/notas/csv`; setTimeout(loadGradesTable, 1500); } else toast('Selecciona un curso'); });
    $('#pdf-grades').addEventListener('click', event => { if (state.selectedCourse) { event.currentTarget.href = `/api/docente/cursos/${state.selectedCourse}/notas/pdf`; setTimeout(loadGradesTable, 1500); } else toast('Selecciona un curso'); });
    await loadGradesTable();
  }

  async function loadGradesTable() {
    const target = $('#grades-table');
    if (!state.selectedCourse) { target.innerHTML = '<p class="empty">Selecciona un curso para ver sus notas.</p>'; return; }
    const data = await api(`/api/docente/cursos/${state.selectedCourse}/notas`);
    state.grades = data.grades;
    const pending = data.grades.filter(row => !row.descargada).length;
    const banner = data.grades.length ? `<div class="card ${pending ? 'warn-box' : ''}" style="margin-bottom:12px"><b>${pending ? `⚠ ${pending} nota(s) sin descargar.` : '✔ Todas las notas están descargadas.'}</b> Las notas se borran solas a los ${esc(data.retencion.meses)} meses (te avisamos ${esc(data.retencion.avisoDias)} días antes). Exporta CSV/PDF para guardarlas.</div>` : '';
    target.innerHTML = banner + (data.grades.length ? `<div class="table-wrap"><table><thead><tr><th>Estudiante</th><th>Evaluación</th><th>Puntaje</th><th>Porcentaje</th><th>Actualizado</th><th>Descarga</th><th>Se borra el</th><th></th></tr></thead><tbody>${data.grades.map(row => `<tr><td>${esc(row.apellidos)}, ${esc(row.nombres)}</td><td>${esc(row.titulo)}</td><td>${esc(row.puntaje)}/${esc(row.total_puntos)}</td><td><b>${esc(row.porcentaje)}%</b></td><td>${fmt(row.actualizado_en)}</td><td><span class="badge ${row.descargada ? 'green' : 'amber'}">${row.descargada ? 'Descargada' : 'Sin descargar'}</span></td><td>${fmt(row.se_borra_en)}</td><td><button class="btn danger small" data-delete-grade="${esc(row.id)}">Borrar</button></td></tr>`).join('')}</tbody></table></div>` : '<p class="empty">No hay notas registradas para este curso.</p>');
    $$('[data-delete-grade]').forEach(button => button.addEventListener('click', () => deleteGrade(button.dataset.deleteGrade)));
  }

  async function deleteGrade(id) {
    const root = openModal(`${modalHead('Borrar nota')}<p>La nota se ocultará de los reportes. La acción queda auditada.</p><label>Escribe BORRAR para confirmar<input id="grade-confirm"></label><p class="error" id="grade-error"></p><div class="modal-actions"><button class="btn ghost" data-close>Cancelar</button><button class="btn danger" id="grade-delete">Borrar nota</button></div>`);
    bindClose(root);
    $('#grade-delete').addEventListener('click', async () => {
      try { await api(`/api/docente/calificaciones/${id}`, { method: 'DELETE', body: { confirmacion: $('#grade-confirm').value } }); closeModal(); toast('Nota borrada'); loadGradesTable(); }
      catch (error) { $('#grade-error').textContent = error.message; }
    });
  }

  async function renderReports() {
    await loadCourses();
    $('#panel-main').innerHTML = pageHead('Reportes del curso', 'Preguntas más falladas y semáforo de cada estudiante.') + `<div class="card"><label>Curso<select id="report-course">${courseOptions(state.selectedCourse)}</select></label></div><div id="report-content"><p class="empty">Selecciona un curso.</p></div>`;
    $('#report-course').addEventListener('change', async event => { state.selectedCourse = event.target.value; await loadReports(); });
    if (state.selectedCourse) await loadReports();
  }

  async function loadReports() {
    const data = await api(`/api/docente/cursos/${state.selectedCourse}/reportes`);
    state.reports = data;
    $('#report-content').innerHTML = `<div class="grid two"><div class="card"><h2>Semáforo del curso</h2><div class="table-wrap"><table><thead><tr><th>Estudiante</th><th>Promedio</th><th>Estado</th></tr></thead><tbody>${data.students.map(student => `<tr><td>${esc(student.apellidos)}, ${esc(student.nombres)}</td><td>${student.promedio == null ? '—' : esc(student.promedio) + '%'}</td><td><span class="semaforo ${esc(student.status)}"></span>${student.status === 'ROJO_SIN_ENTRAR' ? 'No ha entrado' : student.status === 'VERDE' ? 'Verde' : student.status === 'AMARILLO' ? 'Amarillo' : 'Rojo'}</td></tr>`).join('')}</tbody></table></div></div><div class="card"><h2>Preguntas más falladas</h2>${data.failed.length ? `<ol>${data.failed.map(question => `<li style="margin-bottom:12px">${esc(question.enunciado)}<br><span class="badge red">${esc(question.falladas)} falladas</span></li>`).join('')}</ol>` : '<p class="empty">No hay errores registrados.</p>'}</div></div>`;
  }

  async function renderNotifications() {
    const data = await api('/api/docente/notificaciones');
    state.notifications = data.notifications;
    $('#panel-main').innerHTML = pageHead('Avisos', 'Primera vez que un estudiante completa un nivel o prueba, y notas próximas a borrarse.') + (state.notifications.length ? `<div class="grid">${state.notifications.map(item => `<article class="card ${item.leida_en ? '' : 'notice'}"><div class="row" style="display:flex;justify-content:space-between;align-items:flex-start;gap:16px"><div><h3>${esc(item.titulo)}</h3><p>${esc(item.mensaje)}</p><small class="muted">${fmt(item.creado_en)}</small></div>${item.leida_en ? '' : `<button class="btn ghost small" style="flex:none" data-read="${esc(item.id)}">Marcar leído</button>`}</div></article>`).join('')}</div>` : '<div class="card empty">No hay avisos nuevos.</div>');
    $$('[data-read]').forEach(button => button.addEventListener('click', async () => { await api(`/api/docente/notificaciones/${button.dataset.read}/leida`, { method: 'POST', body: {} }); renderNotifications(); }));
  }

  /* Soporte de cuentas */
  async function renderSupport() {
    await loadCourses();
    $('#panel-main').innerHTML = pageHead('Soporte de estudiantes', 'Busca por nombre, apellido, correo o curso. Solo ves estudiantes de tus cursos.') + `<div class="card"><form id="support-search" class="toolbar"><label class="grow">Buscar estudiante<input name="q" value="${esc(state.search)}" placeholder="Nombre, apellido o correo"></label><label>Curso<select name="cursoId">${courseOptions(state.selectedCourse)}</select></label><button class="btn primary">Buscar</button></form><div id="support-results"></div></div>`;
    $('#support-search').addEventListener('submit', async event => {
      event.preventDefault();
      const form = new FormData(event.target);
      state.search = form.get('q'); state.selectedCourse = form.get('cursoId');
      const data = await api(`/api/docente/estudiantes?q=${encodeURIComponent(state.search)}&cursoId=${encodeURIComponent(state.selectedCourse)}`);
      state.students = data.students;
      renderStudentTable('#support-results', 'docente');
    });
  }

  function accountState(student) {
    if (student.estado === 'BLOQUEADA') return ['Suspendida', 'red'];
    if (student.estado === 'PENDIENTE') return ['Pendiente', 'amber'];
    if (student.bloqueado_hasta && new Date(student.bloqueado_hasta) > new Date()) return ['Bloqueada por intentos', 'red'];
    if (student.debe_cambiar_clave) return ['Cambio de clave', 'amber'];
    return ['Activa', 'green'];
  }

  function lastSeen(student) {
    if (student.en_linea) return '<span class="badge green">🟢 En línea</span>';
    const date = student.ultima_actividad || student.ultimo_acceso;
    if (!date) return 'Nunca se ha conectado';
    const min = Math.max(1, Math.floor((Date.now() - new Date(date)) / 60000));
    const ago = min < 60 ? `${min} min` : min < 1440 ? `${Math.floor(min / 60)} h` : `${Math.floor(min / 1440)} días`;
    return `Hace ${ago}<br><small>${fmt(date)}</small>`;
  }

  function renderStudentTable(selector, prefix) {
    const target = $(selector);
    target.innerHTML = state.students.length ? `<div class="table-wrap"><table><thead><tr><th>Estudiante</th><th>Cursos</th><th>Estado</th><th>Conexión</th><th>Acciones</th></tr></thead><tbody>${state.students.map(student => `<tr><td><b>${esc(student.apellidos)}, ${esc(student.nombres)}</b><br><small>${esc(student.email)}</small></td><td>${esc(student.cursos || '—')}</td><td><span class="badge ${accountState(student)[1]}">${accountState(student)[0]}</span></td><td>${lastSeen(student)}</td><td><div class="actions"><button class="btn ghost small" data-unlock="${esc(student.id)}">Desbloquear</button><button class="btn ghost small" data-reset="${esc(student.id)}">Restablecer clave</button>${prefix !== 'admin' ? '' : student.estado === 'BLOQUEADA' ? `<button class="btn primary small" data-state="reactivar" data-id="${esc(student.id)}">Reactivar</button>` : `<button class="btn danger small" data-state="suspender" data-id="${esc(student.id)}">Suspender</button>`}</div></td></tr>`).join('')}</tbody></table></div>` : '<p class="empty">No se encontraron estudiantes.</p>';
    $$('[data-unlock]', target).forEach(button => button.addEventListener('click', () => unlockStudent(button.dataset.unlock, prefix)));
    $$('[data-state]', target).forEach(button => button.addEventListener('click', async () => {
      const action = button.dataset.state;
      if (!confirm(action === 'suspender' ? '¿Suspender esta cuenta? No podrá entrar hasta que la reactives.' : '¿Reactivar esta cuenta?')) return;
      try {
        await api(`/api/admin/estudiantes/${button.dataset.id}/${action}`, { method: 'POST', body: {} });
        const student = state.students.find(x => x.id === button.dataset.id);
        student.estado = action === 'suspender' ? 'BLOQUEADA' : 'ACTIVA';
        if (action === 'suspender') student.en_linea = false;
        toast(action === 'suspender' ? 'Cuenta suspendida' : 'Cuenta reactivada'); renderStudentTable(selector, prefix);
      } catch (error) { toast(error.message); }
    }));
    $$('[data-reset]', target).forEach(button => button.addEventListener('click', () => resetStudentModal(button.dataset.reset, prefix)));
  }

  async function unlockStudent(id, prefix) {
    try { await api(`/api/${prefix}/estudiantes/${id}/desbloquear`, { method: 'POST', body: {} }); toast('Cuenta desbloqueada'); if (state.view === 'soporte' || state.view === 'estudiantes') renderView(); }
    catch (error) { toast(error.message); }
  }

  function resetStudentModal(id, prefix) {
    const root = openModal(`${modalHead('Restablecer contraseña')}<form id="reset-form"><label>Método<select name="modo"><option value="NUEVA">Escribir la nueva dos veces</option><option value="TEMPORAL">Generar clave temporal de un solo uso</option></select></label><div id="new-password-fields"><div class="row"><label>Nueva clave<input name="nueva" type="password" minlength="4" autocomplete="new-password"></label><label>Repetir clave<input name="confirmar" type="password" minlength="4" autocomplete="new-password"></label></div></div><p class="small muted">La persona estará obligada a cambiar la clave al entrar. La clave solo se guarda cifrada; una clave temporal se muestra una única vez, al generarla, y vence en 24 horas.</p><p class="error" id="reset-error"></p><div class="modal-actions"><button type="button" class="btn ghost" data-close>Cancelar</button><button class="btn primary">Restablecer</button></div></form>`);
    bindClose(root);
    $('select[name=modo]', root).addEventListener('change', event => { $('#new-password-fields').classList.toggle('hidden', event.target.value !== 'NUEVA'); $$('input', $('#new-password-fields')).forEach(input => { input.required = event.target.value === 'NUEVA'; }); });
    $('#new-password-fields').classList.add('hidden');
    $('#reset-form').addEventListener('submit', async event => {
      event.preventDefault();
      const form = new FormData(event.target);
      try {
        const result = await api(`/api/${prefix}/estudiantes/${id}/restablecer`, { method: 'POST', body: Object.fromEntries(form.entries()) });
        if (result.temporary) {
          root.innerHTML = `${modalHead('Clave temporal generada')}<div class="notice">Copia esta clave ahora. No volverá a mostrarse.</div><p style="font-size:24px;letter-spacing:.12em"><b>${esc(result.temporary)}</b></p><p class="small">Enlace de un solo uso (24 horas):</p><input readonly value="${esc(result.resetUrl)}"><p class="small muted">La clave temporal solo permite entrar y cambiar la contraseña.</p><div class="modal-actions"><button class="btn primary" data-close>Ya la guardé</button></div>`;
          bindClose(root);
        } else { closeModal(); toast('Contraseña restablecida. El estudiante debe cambiarla al entrar.'); }
      } catch (error) { $('#reset-error').textContent = error.message; }
    });
  }

  /* Administración */
  async function renderSummary() {
    const data = await api('/api/admin/resumen');
    state.summary = data.summary;
    if (data.alerts.length) toast('🚨 Hay intentos repetidos con correos ya registrados');
    $('#panel-main').innerHTML = pageHead('Resumen administrativo', 'Estado general de MathQuest.') + (data.alerts.length ? `<div class="notice" role="alert"><b>🚨 Alguien insiste en crear una cuenta con un correo ya registrado (últimos 7 días):</b><br>${data.alerts.map(x => `${esc(x.email)}: ${x.veces} intentos, el último ${fmt(x.ultima)}`).join('<br>')}</div>` : '') + `<div class="grid four">${[['Cursos', data.summary.cursos], ['Estudiantes', data.summary.estudiantes], ['Matriculados', data.summary.matriculados], ['Docentes activos', data.summary.docentes], ['Notas registradas', data.summary.notas], ['Cuentas pendientes', data.summary.pendientes]].map(([label, value]) => `<div class="stat"><b>${value}</b><span>${label}</span></div>`).join('')}</div><div class="card"><h2>Accesos rápidos</h2><div class="row"><button class="btn ghost" data-view="docentes">Gestionar docentes</button><button class="btn ghost" data-view="estudiantes">Buscar estudiantes</button><button class="btn ghost" data-view="admin-cursos">Ver todos los cursos</button><button class="btn ghost" data-view="auditoria">Revisar auditoría</button></div></div>`;
    $$('[data-view]', $('#panel-main')).forEach(button => button.addEventListener('click', () => { state.view = button.dataset.view; renderView(); }));
  }

  async function renderTeachers() {
    const data = await api('/api/admin/correos-autorizados');
    state.allowlist = data.entries;
    const role = state.view === 'administradores' ? 'ADMINISTRADOR' : 'DOCENTE';
    const entries = state.allowlist.filter(entry => entry.rol === role);
    $('#panel-main').innerHTML = pageHead(role === 'ADMINISTRADOR' ? 'Administradores' : 'Docentes autorizados', 'Los roles se recalculan en el servidor en cada petición.') + `<div class="grid two"><div class="card"><h2>Agregar correo</h2><form id="allowlist-form"><label>Correo institucional<input name="email" type="email" required placeholder="apellido.nombre@donbosco.edu.ec"></label><label>Rol<select name="rol"><option value="DOCENTE" ${role === 'DOCENTE' ? 'selected' : ''}>Docente</option><option value="ADMINISTRADOR" ${role === 'ADMINISTRADOR' ? 'selected' : ''}>Administrador</option></select></label><label id="admin-password-wrap" class="${role === 'ADMINISTRADOR' ? '' : 'hidden'}">Tu contraseña de administrador<input name="password" type="password" autocomplete="current-password"></label><p class="error" id="allowlist-error"></p><button class="btn primary">Agregar autorización</button></form></div><div class="card"><h2>Reglas</h2><p>Las cuentas creadas aquí quedan activas; las demás se aprueban en Pendientes.</p><p>No se puede retirar al último administrador activo.</p><p>Agregar o quitar administradores exige tu contraseña y queda auditado.</p></div></div><div class="table-wrap"><table><thead><tr><th>Correo</th><th>Rol</th><th>Estado</th><th>Acciones</th></tr></thead><tbody>${entries.map(entry => `<tr><td>${esc(entry.email)}<br><small>${esc([entry.nombres, entry.apellidos].filter(Boolean).join(' ') || 'Cuenta aún no registrada')}</small></td><td>${esc(entry.rol)}</td><td><span class="badge ${entry.estado === 'ACTIVO' ? 'green' : entry.estado === 'PENDIENTE' ? 'amber' : 'red'}">${esc(entry.estado)}</span></td><td>${entry.activo ? `<button class="btn danger small" data-remove-allow="${esc(entry.id)}">Retirar</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`;
    if (role === 'DOCENTE') addCreateTeacherForm();
    $('#allowlist-form').addEventListener('submit', async event => {
      event.preventDefault();
      const body = Object.fromEntries(new FormData(event.target).entries());
      try { await api('/api/admin/correos-autorizados', { method: 'POST', body }); toast('Correo autorizado'); event.target.reset(); renderTeachers(); }
      catch (error) { $('#allowlist-error').textContent = error.message; }
    });
    $('select[name=rol]').addEventListener('change', event => { $('#admin-password-wrap').classList.toggle('hidden', event.target.value !== 'ADMINISTRADOR'); });
    $$('[data-remove-allow]').forEach(button => button.addEventListener('click', () => removeAllowlistModal(button.dataset.removeAllow)));
  }

  /* En Docentes, el formulario principal crea la cuenta completa. El de "solo autorizar"
     queda plegado, para profesores que ya tienen cuenta. */
  function addCreateTeacherForm() {
    const old = $('#allowlist-form'), card = old.parentElement;
    card.querySelector('h2').textContent = 'Crear profesor';
    const more = document.createElement('details');
    more.innerHTML = '<summary class="small muted">¿Ya tiene cuenta? Solo darle permiso</summary>';
    more.style.marginTop = '16px';
    old.before(more); more.appendChild(old);
    more.insertAdjacentHTML('beforebegin', `<form id="create-teacher-form" autocomplete="off"><label>Correo institucional<input name="email" type="email" required placeholder="apellido.nombre@donbosco.edu.ec"></label><p class="small muted">El nombre se toma del correo (apellido.nombre@...).</p><label>Contraseña que usará (mínimo 12 caracteres)<input name="clave" type="text" minlength="12" required autocomplete="off"></label><p class="error" id="create-teacher-error" role="alert"></p><button class="btn primary">Crear profesor</button></form>`);
    $('#create-teacher-form').addEventListener('submit', async event => {
      event.preventDefault();
      $('#create-teacher-error').textContent = '';
      try {
        await api('/api/admin/cuentas', { method: 'POST', body: Object.fromEntries(new FormData(event.target).entries()) });
        toast('Profesor creado y activo'); renderTeachers();
      } catch (error) { $('#create-teacher-error').textContent = error.message; }
    });
  }

  function removeAllowlistModal(id) {
    const entry = state.allowlist.find(item => item.id === id);
    const root = openModal(`${modalHead('Retirar autorización')}<p>Se retirará <b>${esc(entry.email)}</b>. Perderá inmediatamente los permisos de ${esc(entry.rol)} y quedará como Estudiante.</p><form id="remove-allow-form"><label>Tu contraseña de administrador<input name="password" type="password" autocomplete="current-password" required></label><label>Escribe RETIRAR para confirmar<input name="confirmacion" value="RETIRAR" readonly></label><p class="error" id="remove-allow-error"></p><div class="modal-actions"><button type="button" class="btn ghost" data-close>Cancelar</button><button class="btn danger">Retirar acceso</button></div></form>`);
    bindClose(root);
    $('#remove-allow-form').addEventListener('submit', async event => {
      event.preventDefault();
      try { await api(`/api/admin/correos-autorizados/${id}`, { method: 'DELETE', body: Object.fromEntries(new FormData(event.target).entries()) }); closeModal(); toast('Autorización retirada'); renderTeachers(); }
      catch (error) { $('#remove-allow-error').textContent = error.message; }
    });
  }

  async function renderAllStudents() {
    await loadCourses();
    $('#panel-main').innerHTML = pageHead('Todos los estudiantes', 'Busca por nombre, apellido, correo o curso.') + `<div class="card"><form id="all-students-search" class="toolbar"><label class="grow">Buscar<input name="q" value="${esc(state.search)}"></label><label>Curso<select name="cursoId">${courseOptions(state.selectedCourse)}</select></label><button class="btn primary">Buscar</button></form><div id="all-students-results"></div></div>`;
    setTimeout(() => $('#all-students-search')?.requestSubmit(), 0);
    $('#all-students-search').addEventListener('submit', async event => {
      event.preventDefault();
      const form = new FormData(event.target);
      state.search = form.get('q'); state.selectedCourse = form.get('cursoId');
      const data = await api(`/api/admin/estudiantes?q=${encodeURIComponent(state.search)}&cursoId=${encodeURIComponent(state.selectedCourse)}`);
      state.students = data.students;
      renderStudentTable('#all-students-results', 'admin');
    });
  }

  async function renderAdminCourses() {
    const data = await api('/api/admin/cursos');
    state.courses = data.courses;
    $('#panel-main').innerHTML = pageHead('Todos los cursos', 'Docentes asignados, estado y matrículas.') + `<div class="table-wrap"><table><thead><tr><th>Curso</th><th>Código</th><th>Docentes</th><th>Estudiantes</th><th>Estado</th><th>Acciones</th></tr></thead><tbody>${data.courses.map(course => `<tr><td>${esc(course.name)}</td><td><code>${esc(course.code)}</code></td><td>${esc(course.teachers || '—')}</td><td>${course.students}</td><td>${course.archived ? 'Archivado' : 'Activo'}</td><td><div class="actions"><button class="btn ghost small" data-admin-archive="${esc(course.id)}">Archivar</button><button class="btn danger small" data-admin-delete="${esc(course.id)}">Eliminar</button></div></td></tr>`).join('')}</tbody></table></div>`;
    $$('[data-admin-archive]').forEach(button => button.addEventListener('click', () => archiveCourse(button.dataset.adminArchive)));
    $$('[data-admin-delete]').forEach(button => button.addEventListener('click', () => deleteCourse(button.dataset.adminDelete)));
  }

  async function renderPending() {
    const data = await api('/api/admin/pendientes');
    state.pending = data.users;
    $('#panel-main').innerHTML = pageHead('Cuentas pendientes', 'Activa manualmente cuando el correo no esté configurado o el enlace haya fallado.') +
      `<div class="table-wrap"><table><thead><tr><th>Correo</th><th>Nombre</th><th>Rol</th><th>Fecha</th><th></th></tr></thead><tbody>${data.users.map(user => `<tr><td>${esc(user.email)}</td><td>${esc(user.nombres)} ${esc(user.apellidos)}</td><td>${esc(user.rol)}</td><td>${fmt(user.creado_en)}</td><td><button class="btn primary small" data-activate="${esc(user.id)}">Activar cuenta</button></td></tr>`).join('')}</tbody></table></div>`;
    $$('[data-activate]').forEach(button => button.addEventListener('click', async () => { await api(`/api/admin/estudiantes/${button.dataset.activate}/activar`, { method: 'POST', body: {} }); toast('Cuenta activada'); renderPending(); }));
  }

  async function renderAudit() {
    const data = await api('/api/admin/auditoria');
    state.audit = data.entries;
    $('#panel-main').innerHTML = pageHead('Auditoría', 'Quién, qué y cuándo. Nunca contiene contraseñas.') + `<div class="table-wrap"><table><thead><tr><th>Fecha</th><th>Ejecutado por</th><th>Acción</th><th>Entidad</th><th>Detalles</th></tr></thead><tbody>${data.entries.map(entry => `<tr><td>${fmt(entry.creado_en)}</td><td>${esc(entry.ejecutado_por || 'Sistema')}</td><td><b>${esc(entry.accion)}</b></td><td>${esc(entry.entidad)}<br><small>${esc(entry.entidad_id || '')}</small></td><td><code>${esc(JSON.stringify(entry.detalles))}</code></td></tr>`).join('')}</tbody></table></div>`;
  }

  function changePasswordModal(forced = false) {
    const root = openModal(`${modalHead('Cambiar contraseña')}${forced ? '<div class="notice">Debes cambiar la clave temporal antes de continuar.</div>' : ''}<form id="change-password-form"><label>Contraseña actual<input name="actual" type="password" autocomplete="current-password" required></label><div class="row"><label>Nueva contraseña<input name="nueva" type="password" minlength="${state.user.role === 'ESTUDIANTE' ? 4 : 12}" autocomplete="new-password" required></label><label>Repetir nueva<input name="confirmar" type="password" minlength="${state.user.role === 'ESTUDIANTE' ? 4 : 12}" autocomplete="new-password" required></label></div><p class="error" id="change-password-error"></p><div class="modal-actions">${forced ? '' : '<button type="button" class="btn ghost" data-close>Cancelar</button>'}<button class="btn primary">Cambiar contraseña</button></div></form>`);
    bindClose(root);
    if (forced) $$('[data-close]', root).forEach(button => button.classList.add('hidden'));
    $('#change-password-form').addEventListener('submit', async event => {
      event.preventDefault();
      try { await api('/api/auth/cambiar-clave', { method: 'POST', body: Object.fromEntries(new FormData(event.target).entries()) }); state.user.mustChangePassword = false; closeModal(); toast('Contraseña actualizada'); if (forced) renderView(); }
      catch (error) { $('#change-password-error').textContent = error.message; }
    });
  }

  async function boot() {
    const resetMatch = location.hash.match(/^#restablecer=(.+)$/);
    if (resetMatch) {
      state.authMode = 'login';
      app.innerHTML = '<div class="login-page"><div class="login-card"><h1>Nueva contraseña</h1><p class="lead">El enlace es de un solo uso y vence en 24 horas.</p><form id="temporary-reset"><div class="row"><label>Nueva contraseña<input name="nueva" type="password" minlength="4" required></label><label>Repetir<input name="confirmar" type="password" minlength="4" required></label></div><p class="error" id="temporary-error"></p><button class="btn primary" style="width:100%">Guardar contraseña</button></form></div></div>';
      $('#temporary-reset').addEventListener('submit', async event => {
        event.preventDefault();
        const body = { token: decodeURIComponent(resetMatch[1]), ...Object.fromEntries(new FormData(event.target).entries()) };
        try { await api('/api/auth/restablecer-temporal', { method: 'POST', body }); location.hash = ''; location.href = '/panel.html'; }
        catch (error) { $('#temporary-error').textContent = error.message; }
      });
      return;
    }
    try {
      const response = await fetch('/api/auth/sesion', { credentials: 'same-origin' });
      if (response.ok) {
        const data = await response.json();
        state.user = data.user; state.csrf = data.csrf || null; if (data.user.role === 'ADMINISTRADOR') state.view = 'resumen';
        if (state.user.role === 'ESTUDIANTE') { location.href = '/index.html'; return; }
        renderShell();
        if (state.user.mustChangePassword) changePasswordModal(true);
        return;
      }
    } catch { /* sin sesión */ }
    showLogin();
  }

  boot();
})();
