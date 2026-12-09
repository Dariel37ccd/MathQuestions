/* ============================================================
   MATHQUESTIONS – audio.js
   Tres canales independientes:
     · Música de fondo (sintetizada, con interruptor y volumen propios)
     · Voz de Don Bosco (interruptor propio; la reproduce voice.js)
     · Efectos de sonido (comparten volumen con las voces)
   El panel de ajustes está siempre accesible (botón abajo a la izquierda).
============================================================ */
'use strict';

const Sound = (() => {
  let ctx = null, music = null, sfx = null, timer = null, beat = 0, ducked = false;
  const listeners = [];
  const saved = (() => { try { return JSON.parse(localStorage.getItem('mq_audio')) || {}; } catch (e) { return {}; } })();
  const old = typeof saved.vol === 'number';                    // formato anterior: un solo volumen y un solo silencio
  const S = {
    musicOn: typeof saved.musicOn === 'boolean' ? saved.musicOn : !(old && saved.muted),
    musicVol: typeof saved.musicVol === 'number' ? saved.musicVol : (old ? saved.vol : 0.6),
    voiceOn: typeof saved.voiceOn === 'boolean' ? saved.voiceOn : !(old && saved.muted),
    fxVol: typeof saved.fxVol === 'number' ? saved.fxVol : (old ? saved.vol : 0.8)
  };

  // Escala pentatónica de Do mayor: suena alegre y relajada
  const SCALE = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33];
  const MELODY = [0, 2, 4, 2, 3, 4, 5, 4, 2, 3, 2, 0, 1, 2, 3, 2];
  const BASS = [130.81, 110.0, 98.0, 110.0];

  const persist = () => { try { localStorage.setItem('mq_audio', JSON.stringify(S)); } catch (e) { /* sin almacenamiento */ } };
  function apply() {
    if (ctx) {
      // Mientras habla Don Bosco la música baja a ~30% para que se entienda su voz
      music.gain.setTargetAtTime(S.musicOn ? 0.22 * S.musicVol * 1.6 * (ducked ? 0.3 : 1) : 0, ctx.currentTime, ducked ? 0.12 : 0.4);
      sfx.gain.setTargetAtTime(0.7 * S.fxVol * 1.25, ctx.currentTime, 0.05);
    }
    updateUI();
    listeners.forEach(fn => { try { fn(S); } catch (e) { /* un oyente roto no frena el audio */ } });
  }

  function ensure() {
    if (ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    music = ctx.createGain(); music.connect(ctx.destination);
    sfx = ctx.createGain(); sfx.connect(ctx.destination);
    apply();
  }

  function tone(freq, when, dur, type, dest, peak = 0.5) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(peak, when + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    o.connect(g); g.connect(dest);
    o.start(when); o.stop(when + dur + 0.05);
  }

  function tick() {
    if (!ctx || ctx.state !== 'running' || !S.musicOn || S.musicVol === 0) return;
    const t = ctx.currentTime + 0.05;
    const n = MELODY[beat % MELODY.length];
    tone(SCALE[n], t, 1.1, 'triangle', music, 0.5);
    if (beat % 4 === 0) tone(BASS[(beat / 4) % BASS.length | 0], t, 2.4, 'sine', music, 0.45);
    beat++;
  }

  function startMusic() {
    ensure();
    if (!ctx) return;
    if (ctx.state === 'suspended') ctx.resume();
    if (!timer) timer = setInterval(tick, 833); // ~72 pulsos por minuto
  }

  const fxOff = () => S.fxVol === 0;

  function play(kind) {
    if (fxOff()) return;
    ensure(); if (!ctx) return;
    if (ctx.state === 'suspended') ctx.resume();
    const t = ctx.currentTime + 0.01;
    if (kind === 'ok')    { tone(659, t, 0.25, 'sine', sfx, 0.6); tone(880, t + 0.12, 0.35, 'sine', sfx, 0.6); }
    if (kind === 'again') { tone(330, t, 0.3, 'sine', sfx, 0.35); }       // suave, sin castigo
    if (kind === 'click') { tone(520, t, 0.08, 'triangle', sfx, 0.3); }
    if (kind === 'star')  { [523, 659, 784, 1046].forEach((f, i) => tone(f, t + i * 0.12, 0.4, 'sine', sfx, 0.5)); }
  }

  /** Jingle de bienvenida: campanitas alegres que suben y cierran en acorde (~4 s). */
  function bell(freq, when, dur, peak) {
    tone(freq, when, dur, 'sine', sfx, peak);
    tone(freq * 2, when, dur * 0.6, 'sine', sfx, peak * 0.25);
  }
  function jingle() {
    if (fxOff()) return;
    ensure(); if (!ctx) return;
    if (ctx.state === 'suspended') ctx.resume();
    const t0 = ctx.currentTime + 0.05;
    const seq = [[523.25, 0], [659.25, .18], [783.99, .36], [1046.5, .54], [987.77, .95], [880, 1.13], [783.99, 1.31], [880, 1.75], [987.77, 1.93], [1046.5, 2.35]];
    seq.forEach(([f, t]) => bell(f, t0 + t, 0.9, 0.55));
    [523.25, 659.25, 783.99, 1046.5].forEach(f => bell(f, t0 + 2.8, 1.6, 0.4));
    tone(130.81, t0 + 2.8, 1.6, 'triangle', sfx, 0.35);
  }

  /* ---------- Panel de ajustes (siempre disponible) ---------- */
  const $id = id => document.getElementById(id);
  function updateUI() {
    const open = $id('audio-open');
    if (!open) return;
    const anySound = S.musicOn || S.voiceOn || S.fxVol > 0;
    open.classList.toggle('is-off', !anySound);              // el icono cambia solo (altavoz con ondas / altavoz tachado)
    $id('a-voice').checked = S.voiceOn;
    $id('a-music-on').checked = S.musicOn;
    $id('a-music-vol').value = Math.round(S.musicVol * 100);
    $id('a-fx-vol').value = Math.round(S.fxVol * 100);
    $id('a-music-vol').style.setProperty('--v', S.musicVol); $id('a-fx-vol').style.setProperty('--v', S.fxVol);   // relleno verde del deslizador
    $id('a-music-vol').disabled = !S.musicOn;
    $id('row-voice').classList.toggle('is-off', !S.voiceOn);
    $id('row-music').classList.toggle('is-off', !S.musicOn);
    $id('row-music-vol').classList.toggle('is-off', !S.musicOn || S.musicVol === 0);
    $id('row-fx-vol').classList.toggle('is-off', S.fxVol === 0);
    $id('a-voice-ico').setAttribute('aria-pressed', String(S.voiceOn)); $id('a-music-ico').setAttribute('aria-pressed', String(S.musicOn));
    $id('a-voice-state').textContent = S.voiceOn ? 'Activada' : 'Silenciada';
    $id('a-music-state').textContent = S.musicOn ? 'Activada' : 'Silenciada';
  }

  function init() {
    const panel = $id('audio-panel'), open = $id('audio-open');
    const toggle = force => {
      const show = typeof force === 'boolean' ? force : panel.hidden;
      panel.hidden = !show; open.setAttribute('aria-expanded', String(show));
    };
    open.addEventListener('click', e => { e.stopPropagation(); startMusic(); toggle(); });
    panel.addEventListener('click', e => e.stopPropagation());
    document.addEventListener('click', () => toggle(false));
    document.addEventListener('keydown', e => { if (e.key === 'Escape') toggle(false); });
    $id('a-close').addEventListener('click', () => toggle(false));

    // Los iconos también son botones: tocarlos activa o silencia
    $id('a-voice-ico').addEventListener('click', () => $id('a-voice').click());
    $id('a-music-ico').addEventListener('click', () => $id('a-music-on').click());
    $id('a-voice').addEventListener('change', e => { S.voiceOn = e.target.checked; persist(); apply(); });
    $id('a-music-on').addEventListener('change', e => { S.musicOn = e.target.checked; persist(); if (S.musicOn) startMusic(); apply(); });
    $id('a-music-vol').addEventListener('input', e => { S.musicVol = e.target.value / 100; persist(); startMusic(); apply(); });
    $id('a-fx-vol').addEventListener('input', e => { S.fxVol = e.target.value / 100; persist(); apply(); });
    $id('a-fx-vol').addEventListener('change', () => play('ok'));   // pequeña muestra al soltar el control

    // Los navegadores exigen un gesto del usuario para iniciar audio
    const first = () => { ensure(); if (ctx && ctx.state === 'suspended') ctx.resume(); document.removeEventListener('pointerdown', first); };
    document.addEventListener('pointerdown', first);
    updateUI();
  }

  return {
    init, play, jingle, startMusic,
    duck: on => { if (ducked === on) return; ducked = on; if (ctx) apply(); },
    voiceOn: () => S.voiceOn, fxVol: () => S.fxVol, settings: () => ({ ...S }),
    onChange: fn => listeners.push(fn)
  };
})();
