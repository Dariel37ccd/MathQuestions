/* MathQuest · cómo se dibuja una pregunta en el videojuego.
   Lo usan el juego (pantalla de la prueba) y el panel del docente (vista previa),
   así lo que el profesor ve es exactamente lo que verá el estudiante. */
(function () {
  const FRUITS = [
    { id: 'fresa', emoji: '🍓', name: 'Fresas' },
    { id: 'manzana', emoji: '🍎', name: 'Manzanas' },
    { id: 'sandia', emoji: '🍉', name: 'Sandías' },
    { id: 'naranja', emoji: '🍊', name: 'Naranjas' },
    { id: 'banana', emoji: '🍌', name: 'Bananas' }
  ];
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const emojiOf = id => (FRUITS.find(f => f.id === id) || {}).emoji || '';

  function injectStyle() {
    if (document.getElementById('mqv-style')) return;
    const style = document.createElement('style');
    style.id = 'mqv-style';
    style.textContent = `
      .mqv-eq{display:flex;flex-wrap:wrap;justify-content:center;align-items:center;gap:10px 14px;font-family:inherit}
      .mqv-grp{display:inline-flex;flex-wrap:wrap;justify-content:center;max-width:210px;font-size:2.1rem;line-height:1.15;background:rgba(255,255,255,.55);border:2px dashed #d9c7a3;border-radius:16px;padding:6px 10px}
      .mqv-num{font-weight:900;font-size:3rem;color:#4a2c17;background:rgba(255,255,255,.55);border:2px dashed #d9c7a3;border-radius:16px;padding:2px 16px}
      .mqv-op{font-weight:900;font-size:2.4rem;color:#4a2c17}
      .mqv-ask{font-weight:900;font-size:2.4rem;color:#c2410c}
      .mqv-opt b{font-size:1.5rem}.mqv-opt .mqv-f{margin-left:6px}`;
    document.head.appendChild(style);
  }

  /** "2 + 1" + "fresa" -> 🍓🍓 + 🍓 ;  con "NUMEROS" -> 2 + 1 */
  function equationHtml(text, visual) {
    injectStyle();
    const emoji = emojiOf(visual);
    const tokens = String(text || '').match(/\d+|[+\-−×÷]/g) || [];
    const parts = tokens.map(token => {
      if (/^\d+$/.test(token)) {
        return emoji ? `<span class="mqv-grp" aria-label="${esc(token)}">${emoji.repeat(Math.min(Number(token), 30))}</span>` : `<span class="mqv-num">${esc(token)}</span>`;
      }
      return `<span class="mqv-op">${esc(token === '-' ? '−' : token)}</span>`;
    });
    return `<div class="mqv-eq">${parts.join('')}<span class="mqv-op">=</span><span class="mqv-ask">?</span></div>`;
  }

  /** Respuesta: solo el número, con la fruta al lado (ej. 5🍌). */
  function optionHtml(text, visual) {
    injectStyle();
    const emoji = emojiOf(visual);
    return `<span class="mqv-opt"><b>${esc(text)}</b>${emoji ? `<span class="mqv-f">${emoji}</span>` : ''}</span>`;
  }

  window.MQVisual = { FRUITS, emojiOf, equationHtml, optionHtml, esc };
})();
