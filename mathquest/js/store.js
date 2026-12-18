/* ============================================================
   MATHQUESTIONS – store.js
   Acceso al backend con cookies httpOnly y protección CSRF.
   No guarda contraseñas, roles ni respuestas correctas.
============================================================ */
'use strict';

const Store = (() => {
  const C = window.MQ_CONFIG;
  const BASE = C.API_URL || '/api';
  let csrf = null;
  const session = { user: null };

  async function refreshCsrf() {
    const response = await fetch(`${BASE}/auth/csrf`, { credentials: 'same-origin' });
    const data = await response.json();
    csrf = data.csrf;
    return csrf;
  }

  async function apiRaw(path, method = 'GET', body = null) {
    const headers = {};
    if (body && !(body instanceof FormData)) headers['Content-Type'] = 'application/json';
    if (method !== 'GET') headers['X-CSRF-Token'] = csrf || await refreshCsrf();
    let response = await fetch(BASE + path, {
      method, headers, credentials: 'same-origin',
      body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined
    });
    if (response.status === 403) {
      const problem = await response.clone().json();
      if (problem.code === 'CSRF') {
        headers['X-CSRF-Token'] = await refreshCsrf();
        response = await fetch(BASE + path, {
          method, headers, credentials: 'same-origin',
          body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined
        });
      }
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (response.status === 401 && !path.startsWith('/auth/')) {
        session.user = null;
        window.dispatchEvent(new CustomEvent('mq:logout'));
      }
      return { ok: false, status: response.status, error: data.error || 'No se pudo completar la operación', code: data.code };
    }
    return { ok: true, ...data };
  }

  // Si falla la red (internet caído, servidor dormido), no se rompe el juego: se devuelve un error claro.
  async function api(path, method = 'GET', body = null) {
    try {
      return await apiRaw(path, method, body);
    } catch (error) {
      return { ok: false, status: 0, network: true, error: 'Sin conexión con el servidor. Revisa tu internet e inténtalo de nuevo.' };
    }
  }

  function mapCourse(course) {
    return {
      id: course.id, code: course.code, name: course.name, grade: course.grade || '',
      access: course.access || (course.enrollmentMode === 'CLAVE' ? 'pass' : 'open'),
      teacherName: course.teacherName || '', count: course.count, enrolled: !!course.enrolled,
      needsPassword: !!course.needsPassword
    };
  }

  async function registerStudent({ email, password }) {
    // El nombre lo saca el servidor del correo (apellido.nombre@...).
    const result = await api('/auth/registro', 'POST', { email: email.trim().toLowerCase(), password });
    return result;
  }

  async function authStudent({ email, password }) {
    const result = await api('/auth/acceso', 'POST', { email: email.trim().toLowerCase(), password });
    if (!result.ok) return result;
    if (result.user.role !== 'ESTUDIANTE') {
      return { ok: false, error: 'Esta cuenta ingresa por el panel de docentes.', redirect: result.redirect || '/panel.html' };
    }
    session.user = result.user;
    await refreshCsrf();
    const courses = (await listMyCourses()).map(mapCourse);
    return {
      ok: true, redirect: result.user.mustChangePassword ? '#cambiar-clave' : null,
      student: {
        email: result.user.email, nombre: result.user.nombre, apellido: result.user.apellido,
        curso: courses[0]?.grade || '', mustChangePassword: result.user.mustChangePassword
      },
      courses
    };
  }

  async function authTeacher({ email, password }) {
    const result = await api('/auth/acceso', 'POST', { email: email.trim().toLowerCase(), password });
    if (!result.ok) return result;
    if (result.user.role === 'ESTUDIANTE') return { ok: false, error: 'Esta cuenta es de estudiante. Ingresa desde “Soy estudiante”.' };
    await refreshCsrf();
    return { ok: true, teacher: { email: result.user.email, role: result.user.role }, redirect: result.redirect || '/panel.html' };
  }

  async function logout() {
    await api('/auth/salir', 'POST', {});
    csrf = null;
    session.user = null;
  }

  async function changePassword({ actual, nueva, confirmar }) {
    return api('/auth/cambiar-clave', 'POST', { actual, nueva, confirmar });
  }

  async function listMyCourses() {
    const result = await api('/cursos/mios');
    return result.ok ? result.courses : [];
  }

  async function browseCourses(query) {
    const result = await api('/cursos' + (typeof query === 'string' && query && !query.includes('@') ? `?q=${encodeURIComponent(query)}` : ''));
    return result.ok ? result.courses : [];
  }

  async function findCourseByCode(code) {
    const result = await api(`/cursos/codigo/${encodeURIComponent(code.trim().toUpperCase())}`);
    if (!result.ok) return result;
    return { ok: true, course: mapCourse({ ...result.course, needsPassword: result.course.needsPassword || result.course.enrollmentMode === 'CLAVE' }) };
  }

  async function joinCourse(courseId, password) {
    const result = await api('/cursos/unirse', 'POST', { cursoId: courseId, clave: password || '' });
    if (!result.ok) return result;
    return {
      ...result,
      course: result.course ? mapCourse(result.course) : null,
      message: result.pending ? 'Tu solicitud está pendiente de aprobación.' : result.message
    };
  }

  async function leaveCourse(id) {
    const result = await api(`/cursos/${encodeURIComponent(id)}/salir`, 'POST', {});
    return result.ok ? { ok: true } : result;
  }

  /* Progreso del juego: si no hay conexión, se guarda en este dispositivo y se envía solo al volver el internet.
     Solo se reenvía a la MISMA cuenta que lo generó (se guarda el id, no el correo). */
  const PENDING_KEY = 'mq_progreso_pendiente';
  const readPending = () => { try { return JSON.parse(localStorage.getItem(PENDING_KEY) || 'null'); } catch { return null; } };
  const writePending = value => { try { value ? localStorage.setItem(PENDING_KEY, JSON.stringify(value)) : localStorage.removeItem(PENDING_KEY); } catch { /* sin almacenamiento: no pasa nada */ } };

  async function saveProgress(data) {
    const uid = session.user && session.user.id;
    const result = await api('/progreso', 'POST', { data });
    if (result.ok) {
      const pending = readPending();
      if (pending && pending.uid === uid) writePending(null);
      return result;
    }
    if (uid && (result.network || result.status >= 500)) writePending({ uid, data, at: Date.now() });
    return result;
  }

  async function flushPending() {
    const pending = readPending();
    const uid = session.user && session.user.id;
    if (!pending || !uid || pending.uid !== uid) return false;
    const result = await api('/progreso', 'POST', { data: pending.data });
    if (result.ok) { writePending(null); return true; }
    return false;
  }
  window.addEventListener('online', () => { flushPending(); });
  setInterval(() => { flushPending(); }, 30000);

  async function loadProgress() {
    const pending = readPending();
    const uid = session.user && session.user.id;
    const result = await api('/progreso');
    // Si quedó progreso sin enviar de esta misma cuenta, es más nuevo que el del servidor.
    if (pending && uid && pending.uid === uid) { flushPending(); return pending.data; }
    return result.ok ? result.data : null;
  }

  async function listLevels() {
    const result = await api('/niveles');
    return result.ok ? result.levels : [];
  }

  async function listExams() {
    const result = await api('/estudiante/evaluaciones');
    if (!result.ok) return [];
    return result.evaluations.map(item => ({
      id: item.id, title: item.title, description: item.description, courseId: item.courseId,
      courseName: item.courseName, type: item.type, minutes: item.minutes,
      opensAt: item.opensAt, closesAt: item.closesAt, questionCount: item.questionCount
    }));
  }

  async function myResults() {
    const result = await api('/estudiante/mis-notas');
    if (!result.ok) return [];
    return result.grades.map(row => ({
      examId: row.evaluacion_id, title: row.titulo, percentage: Number(row.porcentaje),
      grade: Number(row.porcentaje) / 10, score: Number(row.puntaje), totalPoints: Number(row.total_puntos),
      timeout: false, updatedAt: row.actualizado_en
    }));
  }

  async function startExamAttempt(examId) {
    const result = await api(`/estudiante/evaluaciones/${encodeURIComponent(examId)}/intentos`, 'POST', {});
    return result.ok ? result : result;
  }

  async function submitExamAttempt(intentoId, respuestas) {
    return api(`/estudiante/intentos/${encodeURIComponent(intentoId)}/entregar`, 'POST', { respuestas });
  }

  async function guestLevel(id) {
    return api(`/niveles/${encodeURIComponent(id)}/jugar`);
  }

  async function gradeGuestLevel(id, respuestas) {
    return api(`/niveles/${encodeURIComponent(id)}/corregir`, 'POST', { respuestas });
  }

  return {
    guestLevelPlay: guestLevel, gradeGuestLevel,
    registerStudent, authStudent, authTeacher, logout, changePassword,
    listMyCourses, browseCourses, findCourseByCode, joinCourse, leaveCourse,
    saveProgress, loadProgress, listLevels, listExams, myResults,
    startExamAttempt, submitExamAttempt
  };
})();
