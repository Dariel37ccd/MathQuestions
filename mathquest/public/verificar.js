'use strict';

(async () => {
  const message = document.querySelector('#verify-message');
  const token = location.hash.match(/^#token=(.+)$/)?.[1];
  if (!token) {
    message.className = 'error';
    message.textContent = 'El enlace no contiene un token válido. Solicita uno nuevo desde el panel.';
    return;
  }
  try {
    const csrfResponse = await fetch('/api/auth/csrf', { credentials: 'same-origin' });
    const { csrf } = await csrfResponse.json();
    const response = await fetch('/api/auth/verificar', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify({ token: decodeURIComponent(token) })
    });
    const data = await response.json();
    if (!response.ok) {
      message.className = 'error';
      message.textContent = data.error || 'No se pudo verificar la cuenta.';
      return;
    }
    message.className = 'lead';
    message.textContent = `Cuenta activada correctamente. Te llevaremos a ${data.user.role === 'ESTUDIANTE' ? 'el juego' : 'tu panel'}…`;
    setTimeout(() => { location.href = data.redirect || '/'; }, 900);
  } catch {
    message.className = 'error';
    message.textContent = 'No hay conexión con el servidor. Revisa tu internet e inténtalo otra vez.';
  }
})();
