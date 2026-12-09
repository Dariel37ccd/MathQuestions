/* Primera configuración del administrador (se desactiva sola cuando ya existe). */
(() => {
  const card = document.getElementById('card');
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let csrf = null;

  async function getCsrf() {
    const r = await fetch('/api/auth/csrf', { credentials: 'same-origin' });
    csrf = (await r.json()).csrf;
  }

  async function init() {
    let estado;
    try { estado = await (await fetch('/api/setup/estado', { credentials: 'same-origin' })).json(); }
    catch { card.innerHTML = '<h1>Sin conexión</h1><p class="lead">No se pudo contactar al servidor.</p>'; return; }
    if (!estado.available) {
      card.innerHTML = `<h1>Configuración cerrada</h1>
        <p class="lead">Esta página ya no está disponible: el administrador ya fue configurado o la opción no está activada en el servidor.</p>
        <a class="btn primary" style="width:100%" href="/panel.html">Ir al panel</a>`;
      return;
    }
    await getCsrf();
    card.innerHTML = `<h1>Configurar administrador</h1>
      <p class="lead">Cuenta: <b>${esc(estado.email)}</b><br>Crea tu contraseña (mínimo 12 caracteres). Solo tú la conocerás: se guarda cifrada y nadie puede verla.</p>
      <form id="f">
        <label>Código de configuración (SETUP_TOKEN)<input name="token" type="password" autocomplete="off" required></label>
        <label>Contraseña nueva<input name="password" type="password" autocomplete="new-password" minlength="12" required></label>
        <label>Repite la contraseña<input name="confirmar" type="password" autocomplete="new-password" minlength="12" required></label>
        <p class="error" id="err" role="alert"></p>
        <button class="btn primary" style="width:100%" type="submit">Crear administrador</button>
      </form>`;
    document.getElementById('f').addEventListener('submit', async e => {
      e.preventDefault();
      const err = document.getElementById('err'); err.textContent = '';
      const btn = e.target.querySelector('button'); btn.disabled = true;
      try {
        const r = await fetch('/api/setup/admin', {
          method: 'POST', credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
          body: JSON.stringify(Object.fromEntries(new FormData(e.target)))
        });
        const data = await r.json();
        if (!r.ok) throw new Error(data.error || 'No se pudo configurar');
        card.innerHTML = `<h1>¡Listo!</h1><p class="lead">${esc(data.message)}</p>
          <p class="notice small">Por seguridad, borra la variable <b>SETUP_TOKEN</b> del servidor.</p>
          <a class="btn primary" style="width:100%" href="/panel.html">Entrar al panel</a>`;
      } catch (error) { err.textContent = error.message; btn.disabled = false; }
    });
  }
  init();
})();
