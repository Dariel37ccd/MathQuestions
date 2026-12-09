/* ============================================================
   MATHQUESTIONS – voice.js
   Voz de Don Bosco. Reproduce GRABACIONES (assets/voz/<clave>.mp3) y
   arma las preguntas uniendo clips cortos (números, "más", "menos"...).
   Las frases están en js/guion.js. Si falta una grabación NO se usa voz
   robótica: solo se acepta una voz neuronal "natural" del navegador
   (p. ej. las "Natural/Online" de Microsoft Edge); si no hay, se queda
   en silencio y el texto sigue visible en pantalla.
============================================================ */
'use strict';

const Voice = (() => {
  const C = window.MQ_CONFIG;
  const BASE = C.VOICE_PATH || 'assets/voz/', EXT = C.VOICE_EXT || '.mp3';
  const cache = new Map();            // clave -> Promise<Audio | null>
  let token = 0, cancelCurrent = null, warned = false, nowKey = '';

  const canSpeak = () => Sound.voiceOn() && Sound.fxVol() > 0;
  const wait = ms => new Promise(r => setTimeout(r, ms));

  function load(key) {
    if (!cache.has(key)) cache.set(key, new Promise(res => {
      const a = new Audio(); a.preload = 'auto';
      const done = v => { clearTimeout(t); res(v); };
      const t = setTimeout(() => done(null), 6000);
      a.addEventListener('canplay', () => done(a), { once: true });
      a.addEventListener('error', () => done(null), { once: true });
      a.src = BASE + encodeURIComponent(key) + EXT;
    }));
    return cache.get(key);
  }

  function playOne(a) {
    return new Promise(resolve => {
      const end = () => { a.removeEventListener('ended', end); a.removeEventListener('error', end); cancelCurrent = null; resolve(); };
      a.addEventListener('ended', end); a.addEventListener('error', end);
      cancelCurrent = () => { a.pause(); end(); };
      a.currentTime = 0; a.volume = Sound.fxVol();
      a.play().catch(end);                 // sin gesto previo del usuario el navegador lo rechaza: se ignora
    });
  }

  function naturalVoice() {
    if (!('speechSynthesis' in window)) return null;
    const vs = speechSynthesis.getVoices().filter(v => /^es/i.test(v.lang));
    return vs.find(v => /natural|online|neural/i.test(v.name)) || null;
  }
  function speakNatural(text) {
    const v = text && naturalVoice();
    if (!v) return Promise.resolve(false);
    return new Promise(res => {
      const u = new SpeechSynthesisUtterance(text);
      u.voice = v; u.lang = v.lang; u.rate = 0.9; u.pitch = 1; u.volume = Sound.fxVol();
      u.onend = () => res(true); u.onerror = () => res(false);
      cancelCurrent = () => { speechSynthesis.cancel(); res(true); };
      speechSynthesis.cancel(); speechSynthesis.speak(u);
    });
  }

  function stop() {
    token++; nowKey = ''; Sound.duck(false);
    if (cancelCurrent) cancelCurrent();
    if ('speechSynthesis' in window) speechSynthesis.cancel();
  }

  /** Dice una o varias claves seguidas. `fallbackText` solo se usa con una voz natural si faltan grabaciones. */
  async function say(keys, fallbackText, partial = false) {
    keys = [].concat(keys);
    stop();
    const my = token; nowKey = keys.join('+');
    if (!canSpeak()) return false;
    const clips = await Promise.all(keys.map(load));
    if (my !== token) return false;
    // `partial`: reproduce las grabaciones que existan (p. ej. solo la bienvenida) y salta las que falten
    const play = partial ? clips.filter(Boolean) : clips;
    if (play.length && play.every(Boolean)) {
      Sound.duck(true);
      try {
        for (const a of play) {
          if (my !== token || !canSpeak()) return false;
          await playOne(a);
          if (my !== token) return false;
          await wait(60);
        }
      } finally { if (my === token) { Sound.duck(false); nowKey = ''; } }
      return true;
    }
    if (!warned) { warned = true; console.info('[Voice] Faltan grabaciones en ' + BASE + ' (ver README: tools/generar_voz.py). Sin voz natural, Don Bosco queda en silencio.'); }
    Sound.duck(true);
    const ok = await speakNatural(fallbackText);
    if (my === token) { Sound.duck(false); nowKey = ''; }
    return my === token && ok;
  }

  /* ---------- Claves para ejercicios (todas gramaticalmente seguras) ---------- */
  const STAGE = { C: 'p_cuenta', P: 'p_barras', A: 'p_numeros' };
  const num = n => 'n_' + Math.min(100, Math.max(0, n));

  function problemKeys(q) {
    const hint = STAGE[q.stage];
    if (q.op === '+') return [hint, 'p_suma', num(q.a), 'w_mas', num(q.b), 'p_cuanto_total'];
    if (q.op === '-') return [hint, 'p_resta', num(q.a), 'w_menos', num(q.b), 'p_cuanto_queda'];
    if (q.op === '×') return [hint, 'p_mul', num(q.a), 'w_por', num(q.b), 'p_cuanto_total'];
    return [hint, 'p_div', num(q.a), 'w_entre', num(q.b), 'p_cuanto_toca'];
  }
  /** Solo frases (sin números): los números y signos suenan cuando el niño los toca. */
  function introKeys(q) {
    const k = problemKeys(q);
    return [k[0], k[1], k[k.length - 1]];
  }
  const explainKey = q => `ex_${q.topic}_${q.stage}`;

  /** Texto equivalente, solo para la voz natural de respaldo y para los lectores de pantalla. */
  function problemText(q) {
    const G = window.MQ_GUION, n = x => G['n_' + Math.min(100, x)];
    return problemKeys(q).map(k => (k.startsWith('n_') ? n(+k.slice(2)) : G[k])).join(' ');
  }

  return { say, stop, problemKeys, introKeys, isSaying: k => nowKey === [].concat(k).join('+'), explainKey, problemText, line: k => window.MQ_GUION[k] };
})();

// Si el profesor o el niño apaga la voz, se corta lo que esté sonando
Sound.onChange(s => { if (!s.voiceOn || s.fxVol === 0) Voice.stop(); });
