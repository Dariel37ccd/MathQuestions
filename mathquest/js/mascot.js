/* ============================================================
   MATHQUESTIONS – mascot.js
   Don Bosco: asistente animado. Reemplaza la "racha" numérica:
   con cada acierto se alegra y aparecen niños y flores a su alrededor.
   (Imagen 2D en assets/don-bosco-*.png)
============================================================ */
'use strict';

const Mascot = (() => {
  const IMG = '<div class="db-svg db-fig" role="img" aria-label="Don Bosco"><div class="p p-quieto"><img class="" src="assets/don-bosco-quieto.png" width="360" height="592" alt="" draggable="false" /><svg class="db-blink" viewBox="0 0 360 592" aria-hidden="true" stroke="#3a2015" stroke-width="4" stroke-linecap="round" fill="none"><ellipse cx="148" cy="132" rx="14" ry="17" fill="#fdc99d" stroke="none"/><path d="M138 134 Q148 142 158 134"/><ellipse cx="212" cy="132" rx="14" ry="17" fill="#fdc99d" stroke="none"/><path d="M202 134 Q212 142 222 134"/></svg></div><div class="p p-saluda"><img class="" src="assets/don-bosco-saluda.png" width="360" height="592" alt="" draggable="false" /><img class="db-wave" src="assets/don-bosco-mano.png" width="360" height="592" alt="" draggable="false" /><svg class="db-blink" viewBox="0 0 360 592" aria-hidden="true" stroke="#3a2015" stroke-width="4" stroke-linecap="round" fill="none"><ellipse cx="148" cy="132" rx="14" ry="17" fill="#fdc99d" stroke="none"/><path d="M138 134 Q148 142 158 134"/><ellipse cx="212" cy="132" rx="14" ry="17" fill="#fdc99d" stroke="none"/><path d="M202 134 Q212 142 222 134"/></svg></div><div class="p p-bien"><img class="" src="assets/don-bosco-bien.png" width="360" height="592" alt="" draggable="false" /></div><div class="p p-explica"><img src="assets/don-bosco-explica.png" width="542" height="592" alt="" draggable="false" /><svg class="db-blink" viewBox="0 0 542 592" aria-hidden="true" stroke="#3a2015" stroke-width="4" stroke-linecap="round" fill="none"><ellipse cx="238" cy="127" rx="14" ry="17" fill="#ffc896" stroke="none"/><path d="M228 129 q10 8 20 0"/><ellipse cx="299" cy="127" rx="14" ry="17" fill="#ffc896" stroke="none"/><path d="M289 129 q10 8 20 0"/></svg></div><div class="p p-celebra"><img class="" src="assets/don-bosco-celebra.png" width="360" height="592" alt="" draggable="false" /></div></div>';

  function mount(root, opts = {}) {
    root.innerHTML = `<div class="mascot" data-mood="idle">
      <div class="bubble" aria-live="polite"></div>
      <div class="db-wrap">${IMG}<div class="garden" aria-hidden="true"></div></div>
    </div>`;
    const el = root.querySelector('.mascot'), bubble = el.querySelector('.bubble'), garden = el.querySelector('.garden');
    let moodTimer = null, speakTimer = null, shown = 0;
    const FLOWERS = ['🌼', '🧒', '🌸', '👧', '🌻', '🧒', '🌷', '👧'];

    const api = {
      el,
      mood(m, ms = 0) {
        clearTimeout(moodTimer);
        el.dataset.mood = m;
        if (ms) moodTimer = setTimeout(() => { el.dataset.mood = 'idle'; }, ms);
      },
      say(text, ms = 0) {
        clearTimeout(speakTimer);
        bubble.textContent = text;
        bubble.classList.toggle('show', !!text);
        if (ms) speakTimer = setTimeout(() => bubble.classList.remove('show'), ms);
      },
      /** Jardín de reacciones: más aciertos seguidos = más niños y flores. */
      garden(n) {
        n = Math.min(n, FLOWERS.length);
        if (n < shown) { garden.innerHTML = ''; shown = 0; }
        for (; shown < n; shown++) {
          const s = document.createElement('span');
          s.className = 'bloom'; s.textContent = FLOWERS[shown];
          s.style.setProperty('--i', shown);
          garden.appendChild(s);
        }
      },
      onTap(fn) { el.querySelector('.db-wrap').addEventListener('click', fn); el.classList.add('tappable'); }
    };
    return api;
  }

  return { mount };
})();
