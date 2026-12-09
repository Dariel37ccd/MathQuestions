/* ============================================================
   MATHQUESTIONS – mascot.js
   Don Bosco: asistente animado. Reemplaza la "racha" numérica:
   con cada acierto se alegra y aparecen niños y flores a su alrededor.
   (Ilustración propia en SVG, sin imágenes externas.)
============================================================ */
'use strict';

const Mascot = (() => {
  let uidN = 0;
  const SVG = `
<svg class="db-svg" viewBox="0 0 200 270" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Don Bosco">
  <defs>
    <radialGradient id="dbHalo" cx="50%" cy="45%" r="50%"><stop offset="0" stop-color="#FFD9A0" stop-opacity=".9"/><stop offset=".6" stop-color="#F2B66B" stop-opacity=".35"/><stop offset="1" stop-color="#F2B66B" stop-opacity="0"/></radialGradient>
    <radialGradient id="dbSkin" cx="45%" cy="36%" r="75%"><stop offset="0" stop-color="#FBD2A8"/><stop offset=".55" stop-color="#EDAA78"/><stop offset="1" stop-color="#D4875A"/></radialGradient>
    <linearGradient id="dbCassock" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3C4252"/><stop offset=".45" stop-color="#23242C"/><stop offset="1" stop-color="#141318"/></linearGradient>
    <linearGradient id="dbHair" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3A3436"/><stop offset=".5" stop-color="#1B1819"/><stop offset="1" stop-color="#0B0A0A"/></linearGradient>
    <radialGradient id="dbIris" cx="40%" cy="35%" r="70%"><stop offset="0" stop-color="#8A5530"/><stop offset="1" stop-color="#34200F"/></radialGradient>
    <radialGradient id="dbBlush" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#E5735F" stop-opacity=".6"/><stop offset="1" stop-color="#E5735F" stop-opacity="0"/></radialGradient>
    <filter id="dbBlur" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="3"/></filter>
  </defs>
  <circle cx="100" cy="105" r="90" fill="url(#dbHalo)"/>
  <ellipse cx="100" cy="262" rx="66" ry="7" fill="rgba(74,44,23,.18)"/>
  <!-- brazos -->
  <g class="arm arm-l"><path d="M60 160 Q32 194 46 228" stroke="url(#dbCassock)" stroke-width="25" stroke-linecap="round" fill="none"/>
    <path d="M52 166 Q40 190 46 214" stroke="#5b6478" stroke-width="2" fill="none" opacity=".55" stroke-linecap="round"/>
    <circle cx="46" cy="232" r="11.5" fill="url(#dbSkin)"/><path d="M41 236 q5 4 10 0" stroke="#C07A50" stroke-width="1.6" fill="none" stroke-linecap="round"/></g>
  <g class="arm arm-r"><path d="M140 160 Q168 194 154 228" stroke="url(#dbCassock)" stroke-width="25" stroke-linecap="round" fill="none"/>
    <path d="M148 166 Q160 190 154 214" stroke="#5b6478" stroke-width="2" fill="none" opacity=".55" stroke-linecap="round"/>
    <circle cx="154" cy="232" r="11.5" fill="url(#dbSkin)"/><path d="M149 236 q5 4 10 0" stroke="#C07A50" stroke-width="1.6" fill="none" stroke-linecap="round"/></g>
  <!-- sotana negra con brillos azulados -->
  <path d="M34 262 C38 205 44 170 56 154 Q100 128 144 154 C156 170 162 205 166 262 Z" fill="url(#dbCassock)"/>
  <path d="M70 160 Q62 210 58 258 M130 160 Q138 210 142 258 M100 152 L100 262" stroke="#5b6478" stroke-width="2" fill="none" opacity=".5" stroke-linecap="round"/>
  <path d="M60 158 Q80 146 94 154 M118 156 Q134 150 146 160" stroke="#6D7A96" stroke-width="3" fill="none" opacity=".55" stroke-linecap="round"/>
  <g fill="#566079"><circle cx="100" cy="176" r="2.2"/><circle cx="100" cy="196" r="2.2"/><circle cx="100" cy="216" r="2.2"/><circle cx="100" cy="236" r="2.2"/></g>
  <!-- cuello ancho, sombra y alzacuello blanco -->
  <path d="M86 126 L86 148 Q100 158 114 148 L114 126 Z" fill="url(#dbSkin)"/>
  <ellipse cx="100" cy="137" rx="17" ry="8" fill="#B8714A" opacity=".5" filter="url(#dbBlur)"/>
  <path d="M83 143 Q100 156 117 143 L114 155 L100 164 L86 155 Z" fill="#FFFDF6"/>
  <path d="M86 153 L100 162 L114 153" stroke="#D9D2C4" stroke-width="1.5" fill="none"/>
  <!-- cabeza: mandíbula llena, pómulos marcados -->
  <ellipse cx="59" cy="99" rx="7" ry="12" fill="#E39F6E"/><ellipse cx="141" cy="99" rx="7" ry="12" fill="#E39F6E"/>
  <path d="M60 96 C58 52 142 52 140 96 C142 128 124 146 100 146 C76 146 58 128 60 96 Z" fill="url(#dbSkin)"/>
  <path d="M68 122 Q74 140 100 143 Q126 140 132 122" stroke="#C0794F" stroke-width="2" fill="none" opacity=".45" stroke-linecap="round"/>
  <ellipse cx="100" cy="138" rx="24" ry="7" fill="#B8714A" opacity=".3" filter="url(#dbBlur)"/>
  <!-- cabello NEGRO ondulado, peinado hacia un lado -->
  <path d="M57 104 C46 58 72 36 102 36 C134 36 156 58 143 104 C142 84 137 72 128 66 C122 72 114 62 106 68 C98 60 88 70 80 64 C72 68 68 76 66 86 C62 90 59 96 57 104 Z" fill="url(#dbHair)"/>
  <path d="M57 100 C55 108 57 114 60 118 C60 110 62 104 65 98 Z M143 100 C145 108 143 114 140 118 C140 110 138 104 135 98 Z" fill="#0F0D0E"/>
  <path d="M70 50 Q84 42 100 43 M104 42 Q124 42 136 56 M64 66 Q70 56 82 56 M118 58 Q130 58 136 68 M88 52 Q96 48 106 50" stroke="#5A5254" stroke-width="2" fill="none" stroke-linecap="round" opacity=".75"/>
  <!-- arrugas de la frente -->
  <path d="M78 72 Q100 66 122 72 M82 78 Q100 73 118 78" stroke="#C0794F" stroke-width="1.5" fill="none" opacity=".6" stroke-linecap="round"/>
  <!-- cejas gruesas y oscuras -->
  <path class="brow brow-l" d="M70 85 Q83 76 97 85" stroke="#1E1613" stroke-width="4.6" fill="none" stroke-linecap="round"/>
  <path class="brow brow-r" d="M103 85 Q117 76 130 85" stroke="#1E1613" stroke-width="4.6" fill="none" stroke-linecap="round"/>
  <path d="M97 80 l2 6 M103 80 l-2 6" stroke="#C0794F" stroke-width="1.3" opacity=".6" stroke-linecap="round"/>
  <!-- ojos marrones, párpados marcados -->
  <g class="eyes">
    <ellipse cx="84" cy="95" rx="7.2" ry="4.8" fill="#FFF8EE"/><ellipse cx="116" cy="95" rx="7.2" ry="4.8" fill="#FFF8EE"/>
    <circle cx="84.5" cy="95.5" r="4.2" fill="url(#dbIris)"/><circle cx="116.5" cy="95.5" r="4.2" fill="url(#dbIris)"/>
    <circle cx="84.5" cy="95.5" r="1.9" fill="#150A05"/><circle cx="116.5" cy="95.5" r="1.9" fill="#150A05"/>
    <circle cx="86.2" cy="93.8" r="1.4" fill="#fff"/><circle cx="118.2" cy="93.8" r="1.4" fill="#fff"/>
    <path d="M75.5 94 Q84 87 93 94 M107 94 Q116 87 124.5 94" stroke="#2B1A12" stroke-width="2.6" fill="none" stroke-linecap="round"/>
    <path d="M77 101 Q84 105 91 101 M109 101 Q116 105 123 101" stroke="#C0794F" stroke-width="1.5" fill="none" opacity=".65" stroke-linecap="round"/>
  </g>
  <path class="eyes-happy" d="M76 96 Q84 87 92 96 M108 96 Q116 87 124 96" stroke="#2B1A12" stroke-width="3.2" fill="none" stroke-linecap="round"/>
  <path d="M70 94 l-5 -2 M70 98 l-6 1 M130 94 l5 -2 M130 98 l6 1" stroke="#C0794F" stroke-width="1.4" stroke-linecap="round" opacity=".75"/>
  <!-- mejillas cálidas, nariz definida y pliegues -->
  <circle cx="74" cy="111" r="10" fill="url(#dbBlush)"/><circle cx="126" cy="111" r="10" fill="url(#dbBlush)"/>
  <path d="M100 92 Q95 108 94 112 Q100 117 106 112 Q106 108 102 96" fill="#E7A06F" opacity=".7"/>
  <path d="M97 90 Q92 106 93 111 M103 92 Q101 104 103 109" stroke="#B9704A" stroke-width="1.6" fill="none" opacity=".5" stroke-linecap="round"/>
  <path d="M93.5 112.5 q-3 1 -4 -1.5 M106.5 112.5 q3 1 4 -1.5" stroke="#A9623F" stroke-width="1.6" fill="none" stroke-linecap="round"/>
  <path d="M86 108 Q80 122 87 130 M114 108 Q120 122 113 130" stroke="#C0794F" stroke-width="1.8" fill="none" opacity=".6" stroke-linecap="round"/>
  <!-- bocas: sonrisa serena, labios suaves -->
  <g class="mouth m-smile"><path d="M87 121 Q100 128 114 119" stroke="#8E3E30" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M92 127 Q101 131 110 126" stroke="#D98068" stroke-width="2.2" fill="none" stroke-linecap="round" opacity=".7"/></g>
  <g class="mouth m-open"><path d="M84 117 Q100 146 117 116 Q100 123 84 117 Z" fill="#6E2424"/><path d="M86 118 Q100 124 115 118 Q100 121 86 118 Z" fill="#FFF8EE"/><path d="M92 131 Q100 138 109 130 Q100 126 92 131 Z" fill="#D9676C"/></g>
  <path class="mouth m-soft" d="M91 123 Q101 127 111 122" stroke="#8E3E30" stroke-width="3" fill="none" stroke-linecap="round"/>
</svg>`;

  function mount(root, opts = {}) {
    root.innerHTML = `<div class="mascot" data-mood="idle">
      <div class="bubble" aria-live="polite"></div>
      <div class="db-wrap">${SVG.replace(/db(Halo|Skin|Cassock|Hair|Iris|Blush|Blur)/g, 'db$1' + (++uidN))}<div class="garden" aria-hidden="true"></div></div>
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
