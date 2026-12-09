/* ============================================================
   MATHQUESTIONS – content.js
   Temas, niveles progresivos (método CPA: Concreto → Pictórico →
   Abstracto), generadores de preguntas y explicaciones paso a paso.
============================================================ */
'use strict';

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rnd = (a, b) => Math.floor(Math.random() * (b - a + 1)) + a;
const pick = arr => arr[Math.floor(Math.random() * arr.length)];
const shuffle = arr => { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = rnd(0, i); [a[i], a[j]] = [a[j], a[i]]; } return a; };

const STAGES = {
  C: { name: 'Concreto',  hint: 'Cuenta objetos', cls: 'st-c' },
  P: { name: 'Pictórico', hint: 'Mira las barras', cls: 'st-p' },
  A: { name: 'Abstracto', hint: 'Usa los números', cls: 'st-a' }
};

/* Frutas: son las que representan los números en la práctica.
   El niño puede elegir una o dejar "variadas" (sale una distinta en cada ejercicio). */
const FRUITS = [
  { id: 'manzana',  e: '🍎', n: 'manzanas',   label: 'Manzana',  f: 1 },
  { id: 'platano',  e: '🍌', n: 'bananas',    label: 'Banana',   f: 1 },
  { id: 'fresa',    e: '🍓', n: 'fresas',     label: 'Fresa',    f: 1 },
  { id: 'naranja',  e: '🍊', n: 'naranjas',   label: 'Naranja',  f: 1 },
  { id: 'pera',     e: '🍐', n: 'peras',      label: 'Pera',     f: 1 },
  { id: 'sandia',   e: '🍉', n: 'sandías',    label: 'Sandía',   f: 1 },
  { id: 'uva',      e: '🍇', n: 'uvas',       label: 'Uva',      f: 1 },
  { id: 'cereza',   e: '🍒', n: 'cerezas',    label: 'Cereza',   f: 1 },
  { id: 'kiwi',     e: '🥝', n: 'kiwis',      label: 'Kiwi',     f: 0 },
  { id: 'pina',     e: '🍍', n: 'piñas',      label: 'Piña',     f: 1 },
  { id: 'durazno',  e: '🍑', n: 'duraznos',   label: 'Durazno',  f: 0 },
  { id: 'mango',    e: '🥭', n: 'mangos',     label: 'Mango',    f: 0 }
];
const fruitById = id => FRUITS.find(f => f.id === id) || null;

/** Preferencia de fruta del estudiante (se guarda en este navegador). 'mixed' = frutas variadas. */
const FruitPref = (() => {
  const KEY = 'mq_fruit';
  let id = (() => { try { return localStorage.getItem(KEY) || 'mixed'; } catch (e) { return 'mixed'; } })();
  if (id !== 'mixed' && !fruitById(id)) id = 'mixed';
  return {
    get: () => id,
    fruit: () => (id === 'mixed' ? null : fruitById(id)),
    /** Objeto que representa a un ejercicio del concreto. */
    item: () => (id === 'mixed' ? pick(FRUITS) : fruitById(id)),
    set(newId) { id = newId === 'mixed' || fruitById(newId) ? newId : 'mixed'; try { localStorage.setItem(KEY, id); } catch (e) { /* sin almacenamiento */ } },
    /** Cambió la fruta: los ejercicios que ya usan objetos toman la fruta elegida. */
    applyTo(q) { if (q && q.stage === 'C') q.item = id === 'mixed' ? (fruitById(q.item && q.item.id) ? q.item : pick(FRUITS)) : fruitById(id); return q; }
  };
})();

// Objetos cotidianos de la escuela (se usan solo como alternativa; la práctica va con frutas)
const ITEMS = [
  { e: '✏️', n: 'lápices' }, { e: '🍎', n: 'manzanas', f: 1 }, { e: '📒', n: 'cuadernos' },
  { e: '⚽', n: 'pelotas', f: 1 }, { e: '🍪', n: 'galletas', f: 1 }, { e: '🎒', n: 'mochilas', f: 1 },
  { e: '🖍️', n: 'crayones' }, { e: '🍌', n: 'bananas', f: 1 }
];

/* ---------- Generadores por operación ---------- */
// En la etapa concreta el número se dibuja con la fruta que el niño eligió.
const mk = (topic, op, a, b, answer, stage) => ({ topic, op, a, b, answer, stage, item: stage === 'C' ? FruitPref.item() : pick(ITEMS) });

const gen = {
  add: (stage, lo, hi) => () => { const s = rnd(lo, hi), a = rnd(1, s - 1); return mk('suma', '+', a, s - a, s, stage); },
  addNoCarry: () => { const a = rnd(11, 39), room = 9 - (a % 10); const b = room > 0 ? rnd(1, room) : 10; return mk('suma', '+', a, b, a + b, 'A'); },
  sub: (stage, lo, hi) => () => { const a = rnd(lo, hi), b = rnd(1, a - 1); return mk('resta', '-', a, b, a - b, stage); },
  subNoBorrow: () => { const a = rnd(21, 49), u = a % 10; const b = u > 0 ? rnd(1, u) : 10; return mk('resta', '-', a, b, a - b, 'A'); },
  mul: (stage, tables, maxG) => () => { const t = pick(tables), g = rnd(1, maxG); return mk('multiplicacion', '×', g, t, g * t, stage); },
  div: (stage, tables, maxQ) => () => { const k = pick(tables), q = rnd(1, maxQ); return mk('division', '÷', k * q, k, q, stage); }
};

/* ---------- Temas y niveles (6 por tema, saltos pequeños) ---------- */
const TOPICS = [
  {
    id: 'suma', name: 'Sumas', icon: '➕', ages: [5, 8], color: '#2F9E58',
    blurb: 'Juntar cantidades para saber cuántos hay en total.',
    sample: () => mk('suma', '+', 3, 2, 5, 'C'),
    levels: [
      { id: 1, stage: 'C', desc: 'Junta objetos hasta 5',        count: 5, make: gen.add('C', 2, 5) },
      { id: 2, stage: 'C', desc: 'Junta objetos hasta 10',       count: 5, make: gen.add('C', 6, 10) },
      { id: 3, stage: 'P', desc: 'Barras de suma hasta 10',      count: 5, make: gen.add('P', 4, 10) },
      { id: 4, stage: 'P', desc: 'Barras de suma hasta 20',      count: 5, make: gen.add('P', 11, 20) },
      { id: 5, stage: 'A', desc: 'Sumas con números hasta 20',   count: 6, make: gen.add('A', 5, 20) },
      { id: 6, stage: 'A', desc: 'Sumas hasta 50 sin llevar',    count: 6, make: gen.addNoCarry }
    ]
  },
  {
    id: 'resta', name: 'Restas', icon: '➖', ages: [5, 8], color: '#8B5A2B',
    blurb: 'Quitar para descubrir cuánto nos queda.',
    sample: () => mk('resta', '-', 5, 2, 3, 'C'),
    levels: [
      { id: 1, stage: 'C', desc: 'Quita objetos hasta 5',        count: 5, make: gen.sub('C', 2, 5) },
      { id: 2, stage: 'C', desc: 'Quita objetos hasta 10',       count: 5, make: gen.sub('C', 6, 10) },
      { id: 3, stage: 'P', desc: 'Barras de resta hasta 10',     count: 5, make: gen.sub('P', 4, 10) },
      { id: 4, stage: 'P', desc: 'Barras de resta hasta 20',     count: 5, make: gen.sub('P', 11, 20) },
      { id: 5, stage: 'A', desc: 'Restas con números hasta 20',  count: 6, make: gen.sub('A', 5, 20) },
      { id: 6, stage: 'A', desc: 'Restas hasta 50 sin prestar',  count: 6, make: gen.subNoBorrow }
    ]
  },
  {
    id: 'multiplicacion', name: 'Multiplicación', icon: '✖️', ages: [6, 8], color: '#C28A4D',
    blurb: 'Sumar grupos iguales de forma rápida.',
    sample: () => mk('multiplicacion', '×', 3, 2, 6, 'C'),
    levels: [
      { id: 1, stage: 'C', desc: 'Grupos de 2 (hasta 5 grupos)', count: 5, make: gen.mul('C', [2], 5) },
      { id: 2, stage: 'C', desc: 'Grupos de 5 y de 10',          count: 5, make: gen.mul('C', [5, 10], 4) },
      { id: 3, stage: 'P', desc: 'Barras: tablas del 2, 5 y 10', count: 5, make: gen.mul('P', [2, 5, 10], 6) },
      { id: 4, stage: 'P', desc: 'Barras: tablas del 3 y 4',     count: 5, make: gen.mul('P', [3, 4], 6) },
      { id: 5, stage: 'A', desc: 'Tablas del 2, 5 y 10',         count: 6, make: gen.mul('A', [2, 5, 10], 10) },
      { id: 6, stage: 'A', desc: 'Tablas del 2 al 5 y el 10',    count: 6, make: gen.mul('A', [2, 3, 4, 5, 10], 10) }
    ]
  },
  {
    id: 'division', name: 'División', icon: '➗', ages: [7, 8], color: '#5CC27A',
    blurb: 'Repartir en partes iguales, sin que sobre nada.',
    sample: () => mk('division', '÷', 6, 2, 3, 'C'),
    levels: [
      { id: 1, stage: 'C', desc: 'Reparte entre 2 amigos',       count: 5, make: gen.div('C', [2], 5) },
      { id: 2, stage: 'C', desc: 'Reparte entre 2 o 5 amigos',   count: 5, make: gen.div('C', [2, 5], 4) },
      { id: 3, stage: 'P', desc: 'Barras: ÷ 2, 5 y 10',          count: 5, make: gen.div('P', [2, 5, 10], 5) },
      { id: 4, stage: 'P', desc: 'Barras: ÷ 3 y 4',              count: 5, make: gen.div('P', [3, 4], 6) },
      { id: 5, stage: 'A', desc: 'Divisiones de 2, 5 y 10',      count: 6, make: gen.div('A', [2, 5, 10], 10) },
      { id: 6, stage: 'A', desc: 'Divisiones del 2 al 5 y 10',   count: 6, make: gen.div('A', [2, 3, 4, 5, 10], 10) }
    ]
  }
];
const topicById = id => TOPICS.find(t => t.id === id);

/* ---------- Prueba al azar (profesor): frutas o números ---------- */
const RANDOM_COUNTS = [5, 10, 15, 20, 30, 50];
const RANDOM_OPS = [
  { id: 'suma', icon: '➕', name: 'Sumas' }, { id: 'resta', icon: '➖', name: 'Restas' },
  { id: 'multiplicacion', icon: '✖️', name: 'Multiplicación' }, { id: 'division', icon: '➗', name: 'División' }
];
/** Generador de una operación según el modo. Frutas = con objetos (hasta 20); Números = cifras estándar. */
function randomMaker(mode, op) {
  const A = mode === 'numeros', st = A ? 'A' : 'C';
  const T = A ? [2, 3, 4, 5, 6, 7, 8, 9, 10] : [2, 3, 4, 5];
  if (op === 'suma') return gen.add(st, A ? 5 : 2, A ? 30 : 20);
  if (op === 'resta') return gen.sub(st, A ? 5 : 2, A ? 30 : 20);
  if (op === 'multiplicacion') return gen.mul(st, T, A ? 10 : 5);
  return gen.div(st, T, A ? 10 : 5);
}
/** Cuántos ejercicios distintos permite una configuración (para avisar si pide demasiados). */
const randomCapacity = cfg => cfg.ops.reduce((n, op) => n + poolSize(randomMaker(cfg.mode, op)), 0);

/** Reparte `count` entre las operaciones y genera ejercicios únicos; si una operación se queda corta, las otras completan. */
function randomQuestions(cfg, used) {
  const fruits = cfg.mode === 'frutas' ? (cfg.fruits === 'varied' || !cfg.fruits.length ? FRUITS : FRUITS.filter(f => cfg.fruits.includes(f.id))) : null;
  const per = {}; cfg.ops.forEach((op, i) => per[op] = Math.floor(cfg.count / cfg.ops.length) + (i < cfg.count % cfg.ops.length ? 1 : 0));
  const made = [];
  const run = (op, n) => uniqueQuestions(randomMaker(cfg.mode, op), n, [], used).forEach(q => made.push(q));
  cfg.ops.forEach(op => run(op, per[op]));
  for (let guard = 0; made.length < cfg.count && guard < 6; guard++) cfg.ops.forEach(op => { if (made.length < cfg.count) run(op, cfg.count - made.length); });
  return made.slice(0, cfg.count).map(q => {
    q.stage = fruits ? 'C' : 'A';
    // En una prueba manda la fruta que configuró el profesor (la preferencia del niño es solo para practicar).
    if (fruits) q.item = pick(fruits);
    const e = fruits ? q.item.e : '', rep = n => e.repeat(n);
    const display = !fruits ? equation(q)
      : q.op === '+' ? `${rep(q.a)} + ${rep(q.b)} = ?`
      : q.op === '-' ? `${rep(q.a)} − ${rep(q.b)} = ?`
      : q.op === '×' ? `${q.a} ${q.a === 1 ? 'caja' : 'cajas'} de ${rep(q.b)} = ?`
      : `${rep(q.a)} ÷ ${q.b} = ?`;
    return { kind: 'auto', q, text: fruits ? problemText(q) : '¿Cuánto es?', display, answer: String(q.answer), options: makeOptions(q).map(String) };
  });
}

/* ---------- Texto del problema (situaciones de la escuela) ---------- */
// "1 banana" y no "1 bananas": con cantidad 1 usamos el singular de la fruta.
const qty = (item, n) => (n === 1 && item.label ? item.label.toLowerCase() : item.n);
function problemText(q) {
  const n = q.item.n, cuantos = q.item.f ? 'Cuántas' : 'Cuántos';
  if (q.stage === 'A') return '¿Cuánto es?';
  if (q.op === '+') return `En el aula hay ${q.a} ${qty(q.item, q.a)} y ${q.b === 1 ? 'llega' : 'llegan'} ${q.b} ${qty(q.item, q.b)} más. ¿${cuantos} ${n} hay en total?`;
  if (q.op === '-') return `Había ${q.a} ${qty(q.item, q.a)} sobre la mesa y se ${q.b === 1 ? 'lleva' : 'llevan'} ${q.b} ${qty(q.item, q.b)}. ¿${cuantos} ${n} quedan?`;
  if (q.op === '×') return `Hay ${q.a} ${q.a === 1 ? 'caja' : 'cajas'} con ${q.b} ${n} cada una. ¿${cuantos} ${n} hay en total?`;
  return `Hay ${q.a} ${n} para repartir entre ${q.b} niños en partes iguales. ¿${cuantos} le tocan a cada niño?`;
}
const equation = (q, withAnswer) => `${q.a} ${q.op} ${q.b} = ${withAnswer ? q.answer : '?'}`;

/* ---------- Representaciones visuales ---------- */
const grp = (e, n, extra = '') => `<span class="grp ${extra}">${Array.from({ length: n }, () => `<span class="obj">${e}</span>`).join('')}</span>`;
const isNum = v => /^\d+$/.test(String(v)) && +v <= 100;
// Los números de las barras se pueden tocar para que Don Bosco los diga
const seg = (flex, label, cls) => `<div class="seg ${cls}" style="flex:${flex}"${isNum(label) ? ` data-n="${label}" role="button" tabindex="0" title="Toca para escuchar"` : ''}>${label}</div>`;
const OPW = { '+': 'w_mas', '-': 'w_menos', '×': 'w_por', '÷': 'w_entre' };
/** Número o signo que se puede tocar (suena su grabación). */
const tok = (v, cls = '') => isNum(v) ? `<button type="button" class="tok ${cls}" data-n="${v}" aria-label="Escuchar ${v}">${v}</button>` : `<span class="tok-q">${v}</span>`;
const tokOp = op => `<button type="button" class="tok op" data-w="${OPW[op] || ''}" aria-label="Escuchar el signo">${op}</button>`;
const tokEq = (q, reveal) => `${tok(q.a)}${tokOp(q.op)}${tok(q.b)}<span class="tok-eq">=</span>${tok(reveal ? q.answer : '?', 'ans')}`;
const tokRow = q => `<div class="tok-row" aria-label="Toca un número o un signo para escucharlo"><span class="tok-hint">👆 Toca para escuchar</span>${tokEq(q, false)}</div>`;
const blocks = (n, cls) => `<span class="blocks">${Array.from({ length: n }, () => `<i class="${cls}"></i>`).join('')}</span>`;

function visConcrete(q, reveal) {
  const e = q.item.e;
  if (q.op === '+') return `<div class="vis-row">${grp(e, q.a)}<span class="vis-op">+</span>${grp(e, q.b)}<span class="vis-op">=</span><span class="vis-q">${reveal ? q.answer : '?'}</span></div>`;
  if (q.op === '-') {
    const keep = Array.from({ length: q.a - q.b }, () => `<span class="obj">${e}</span>`).join('');
    const gone = Array.from({ length: q.b }, () => `<span class="obj gone">${e}</span>`).join('');
    return `<div class="vis-row"><span class="grp">${keep}${gone}</span><span class="vis-op">=</span><span class="vis-q">${reveal ? q.answer : '?'}</span></div>`;
  }
  if (q.op === '×') {
    const boxes = Array.from({ length: q.a }, () => `<span class="box">📦<span class="box-in">${grp(e, q.b, 'small')}</span></span>`).join('');
    return `<div class="vis-row">${boxes}<span class="vis-op">=</span><span class="vis-q">${reveal ? q.answer : '?'}</span></div>`;
  }
  const kids = Array.from({ length: q.b }, (_, i) => `<span class="kid">🧒<span class="plate">${reveal ? grp(e, q.answer, 'small') : '🍽️'}</span></span>`).join('');
  return `<div class="vis-col"><div class="pool">${grp(e, q.a, 'small')}</div><div class="vis-row">${kids}</div></div>`;
}

function visPictorial(q, reveal) {
  const ans = reveal ? q.answer : '?';
  let rows;
  if (q.op === '+') rows = `<div class="bar-row">${seg(q.a, q.a, 'g1')}${seg(q.b, q.b, 'g2')}</div>
    <div class="bar-label">juntamos</div><div class="bar-row">${seg(1, ans, 'tot')}</div>`;
  else if (q.op === '-') rows = `<div class="bar-row">${seg(1, q.a, 'tot')}</div>
    <div class="bar-label">quitamos ${q.b}</div><div class="bar-row">${seg(q.a - q.b, ans, 'g1')}${seg(q.b, q.b, 'gone-seg')}</div>`;
  else if (q.op === '×') rows = `<div class="bar-row">${Array.from({ length: q.a }, () => seg(1, q.b, 'g1')).join('')}</div>
    <div class="bar-label">${q.a} ${q.a === 1 ? 'grupo' : 'grupos'} de ${q.b}</div><div class="bar-row">${seg(1, ans, 'tot')}</div>`;
  else rows = `<div class="bar-row">${seg(1, q.a, 'tot')}</div>
    <div class="bar-label">repartimos en ${q.b} partes iguales</div><div class="bar-row">${Array.from({ length: q.b }, () => seg(1, ans, 'g1')).join('')}</div>`;
  return `<div class="bar-model">${rows}</div>`;
}

const visAbstract = (q, reveal) => `<div class="eq tapeq">${tokEq(q, reveal)}</div>`;
const visual = (q, reveal) => q.stage === 'C' ? visConcrete(q, reveal) + tokRow(q) : q.stage === 'P' ? visPictorial(q, reveal) + tokRow(q) : visAbstract(q, reveal);

/* ---------- Explicación paso a paso de Don Bosco (siempre C → P → A) ---------- */
function explain(q) {
  const n = q.item.n, c = { ...q, stage: 'C' }, p = { ...q, stage: 'P' }, a = { ...q, stage: 'A' };
  const S = (say, vis) => ({ say, vis });
  if (q.op === '+') return [
    S(`Empecemos con ${q.a} ${qty(q.item, q.a)}. ${q.a === 1 ? 'Vamos a contar.' : 'Vamos a contarlos juntos.'}`, `<div class="vis-row">${grp(q.item.e, q.a)}</div>`),
    S(`${q.b === 1 ? 'Ahora llega' : 'Ahora llegan'} ${q.b} más. ¡${q.b === 1 ? 'Se une' : 'Se unen'} al grupo!`, `<div class="vis-row">${grp(q.item.e, q.a)}<span class="vis-op">+</span>${grp(q.item.e, q.b)}</div>`),
    S(`Contamos todos juntos: ${q.answer}.`, visConcrete(c, true)),
    S(`Lo dibujamos con barras: una barra de ${q.a} y otra de ${q.b} forman una barra de ${q.answer}.`, visPictorial(p, true)),
    S(`Y con números se escribe así.`, visAbstract(a, true))
  ];
  if (q.op === '-') return [
    S(`Empezamos con ${q.a} ${qty(q.item, q.a)}.`, `<div class="vis-row">${grp(q.item.e, q.a)}</div>`),
    S(`Se ${q.b === 1 ? 'lleva' : 'llevan'} ${q.b}. ¡${q.b === 1 ? 'Lo tachamos' : 'Los tachamos'}!`, visConcrete({ ...c }, false).replace('vis-q">?', 'vis-q">…')),
    S(`Los que no están tachados son los que quedan: ${q.answer}.`, visConcrete(c, true)),
    S(`En barras: de la barra de ${q.a} quitamos ${q.b} y queda ${q.answer}.`, visPictorial(p, true)),
    S(`Con números se escribe así.`, visAbstract(a, true))
  ];
  if (q.op === '×') return [
    S(`Tenemos ${q.a} ${q.a === 1 ? 'caja' : 'cajas'}. En cada caja hay ${q.b} ${n}.`, visConcrete(c, false)),
    S(`Contamos de a ${q.b}: ${Array.from({ length: q.a }, (_, i) => q.b * (i + 1)).join(', ')}.`, visConcrete(c, true)),
    S(`En barras: ${q.a === 1 ? '1 grupo' : q.a + ' grupos iguales'} de ${q.b} forman ${q.answer}.`, visPictorial(p, true)),
    S(`Multiplicar es sumar grupos iguales. Se escribe así.`, visAbstract(a, true))
  ];
  return [
    S(`Tenemos ${q.a} ${n} para repartir entre ${q.b} niños.`, visConcrete(c, false)),
    S(`Damos uno a cada niño, una y otra vez, hasta que no sobre nada. A cada uno le tocan ${q.answer}.`, visConcrete(c, true)),
    S(`En barras: la barra de ${q.a} se parte en ${q.b} partes iguales de ${q.answer}.`, visPictorial(p, true)),
    S(`Dividir es repartir en partes iguales. Se escribe así.`, visAbstract(a, true))
  ];
}

/* ---------- Opciones de respuesta (3 en C y P, 4 en A) ---------- */
function makeOptions(q) {
  const need = q.stage === 'A' ? 4 : 3;
  const set = new Set([q.answer]);
  const near = [1, -1, 2, -2, 3, 10, -10];
  const confuse = q.op === '+' ? q.a - q.b : q.op === '-' ? q.a + q.b : q.op === '×' ? q.a + q.b : q.a - q.b;
  if (confuse > 0 && confuse !== q.answer) set.add(confuse);
  let guard = 0;
  while (set.size < need && guard++ < 60) {
    const v = q.answer + pick(near);
    if (v >= 0 && v !== q.answer) set.add(v);
  }
  return shuffle([...set]);
}

/* ---------- Ejercicios únicos: nunca se repite una operación dentro del mismo nivel o prueba ---------- */
/** Clave de una operación. 2+3 y 3+2 (o 2×3 y 3×2) cuentan como la misma. */
const opKey = q => (q.op === '+' || q.op === '×')
  ? Math.min(q.a, q.b) + q.op + Math.max(q.a, q.b)
  : q.a + q.op + q.b;

/** Genera hasta `count` ejercicios distintos entre sí (y distintos de `used`).
 *  `avoid` = claves del intento anterior: se evitan mientras existan otras opciones. */
function uniqueQuestions(make, count, avoid = [], used = new Set()) {
  const out = []; let guard = 0;
  while (out.length < count && guard++ < 900) {
    const q = make(), k = opKey(q);
    if (used.has(k)) continue;                       // jamás repite dentro del mismo nivel o prueba
    if (guard < 350 && avoid.includes(k)) continue;  // intenta no repetir el intento anterior
    used.add(k); out.push(q);
  }
  return out;
}
/** Cuántos ejercicios distintos puede dar una regla (muestreo). */
const poolSize = make => { const s = new Set(); for (let i = 0; i < 1500; i++) s.add(opKey(make())); return s.size; };

/* ---------- Pruebas: arma las preguntas de un examen para un alumno ---------- */
/** "2+2", "5 - 3", "3x4", "6÷2" escrito por el profesor en el enunciado → { a, op, b } para dibujarlo con frutas. */
function parseExpr(t) {
  const m = String(t || '').replace(/[×xX·]/g, 'x').replace(/[÷:]/g, '/').match(/(\d{1,2})\s*([+\-x/])\s*(\d{1,2})/);
  if (!m) return null;
  const a = +m[1], b = +m[3], op = { '+': '+', '-': '-', 'x': '×', '/': '÷' }[m[2]];
  if (!a || !b || a > 20 || b > 20) return null;
  if (op === '-' && b > a) return null;
  if (op === '×' && a * b > 40) return null;
  if (op === '÷' && (b > a || a % b)) return null;
  return { a, op, b };
}
const exprResult = e => e ? ({ '+': e.a + e.b, '-': e.a - e.b, '×': e.a * e.b, '÷': e.a / e.b }[e.op]) : null;

function buildExamQuestions(exam) {
  const out = [], used = new Set();     // `used` evita repetir operaciones en TODA la prueba
  exam.items.forEach(it => {
    if (it.kind === 'auto') {
      const lv = topicById(it.topic).levels[it.level - 1];
      uniqueQuestions(lv.make, it.count, [], used).forEach(q => { q.stage = 'A'; out.push({ kind: 'auto', q, text: '¿Cuánto es?', display: equation(q), answer: String(q.answer), options: makeOptions(q).map(String) }); });
    } else if (it.kind === 'random') {
      randomQuestions(it, used).forEach(x => out.push(x));
    } else {
      const wrong = (it.wrong || []).filter(Boolean);
      const f = it.fruit ? fruitById(it.fruit) : null;      // modo frutas: la pregunta y las opciones se dibujan con frutas
      const expr = f ? (it.expr || parseExpr(it.text)) : null;
      const draw = it.draw ? (fruitById(it.draw.fruit) || f) : null;
      const n = it.draw ? it.draw.count : 0;
      const display = f
        ? (expr ? visConcrete({ stage: 'C', op: expr.op, a: expr.a, b: expr.b, answer: exprResult(expr), item: f }, false)
          : n ? grp(f.e, n) + '<span class="vis-op">=</span><span class="vis-q">?</span>' : '')
        : (draw && n ? draw.e.repeat(n) : '');
      out.push({ kind: 'manual', text: it.text, display, answer: String(it.answer),
                 options: wrong.length ? shuffle([String(it.answer), ...wrong]) : null,
                 fruit: f ? f.e : '', fruitName: f ? f.n : '' });
    }
  });
  return shuffle(out);
}


/* ============================================================
   Niveles creados por profesores (se suman a los 6 de cada tema)
   def = { id, n, topic, desc, stage, count, min, max, tables, maxG }
============================================================ */
TOPICS.forEach(t => { t.base = t.levels.slice(); });

const LevelRules = {
  // Devuelve un texto con el error, o '' si el nivel es válido.
  validate(d, deep = false) {
    const T = ['suma', 'resta', 'multiplicacion', 'division'];
    if (!T.includes(d.topic)) return 'Elige una operación.';
    if (!['C', 'P', 'A'].includes(d.stage)) return 'Elige la etapa (concreto, pictórico o abstracto).';
    if (!d.desc || d.desc.trim().length < 3) return 'Escribe una descripción corta del nivel.';
    if (!(d.count >= 3 && d.count <= 10)) return 'Los ejercicios por nivel deben ser entre 3 y 10.';
    if (d.topic === 'suma' || d.topic === 'resta') {
      if (!(Number.isInteger(d.min) && Number.isInteger(d.max))) return 'Escribe números enteros en el rango.';
      if (d.min < 2) return 'El número menor debe ser 2 o más.';
      if (d.max <= d.min) return 'El número mayor debe ser más grande que el menor.';
      const cap = { C: 10, P: 30, A: 100 }[d.stage];
      if (d.max > cap) return `En la etapa ${STAGES[d.stage].name.toLowerCase()} el número mayor puede llegar hasta ${cap}.`;
    } else {
      if (!Array.isArray(d.tables) || !d.tables.length || d.tables.some(x => !(x >= 2 && x <= 10))) return 'Elige al menos una tabla entre el 2 y el 10.';
      if (!(Number.isInteger(d.maxG) && d.maxG >= 1 && d.maxG <= 10)) return 'Los grupos van de 1 a 10.';
      const big = Math.max(...d.tables) * d.maxG;
      const cap = { C: 20, P: 50, A: 100 }[d.stage];
      if (big > cap) return `En la etapa ${STAGES[d.stage].name.toLowerCase()} el resultado más grande puede ser ${cap}. Ahora llega a ${big}.`;
      if (d.stage === 'C' && (d.topic === 'multiplicacion' ? d.maxG > 5 : Math.max(...d.tables) > 5)) return 'Con objetos (concreto) usa hasta 5 cajas o 5 amigos.';
    }
    if (deep) {
      const pool = poolSize(LevelRules.makeFor(d));
      if (pool < d.count) return `Con ese rango solo hay ${pool} ejercicios distintos y pediste ${d.count}. Amplía el rango o baja la cantidad (los ejercicios no se repiten).`;
    }
    return '';
  },
  makeFor(d) {
    if (d.topic === 'suma') return gen.add(d.stage, d.min, d.max);
    if (d.topic === 'resta') return gen.sub(d.stage, d.min, d.max);
    if (d.topic === 'multiplicacion') return gen.mul(d.stage, d.tables, d.maxG);
    return gen.div(d.stage, d.tables, d.maxG);
  },
  toLevel(d) {
    return { id: 100 + d.n, stage: d.stage, desc: d.desc, count: d.count, make: LevelRules.makeFor(d), custom: true, defId: d.id };
  }
};

/** Reemplaza los niveles de los profesores en cada tema (los 6 base no cambian). */
function applyCustomLevels(defs) {
  TOPICS.forEach(t => {
    const mine = (defs || []).filter(d => d.topic === t.id && !LevelRules.validate(d)).sort((a, b) => a.n - b.n);
    t.levels = t.base.concat(mine.map(LevelRules.toLevel));
  });
}
