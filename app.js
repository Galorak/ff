/* FlashCards — app estático, dados no localStorage */
(() => {
'use strict';

const KEY = 'ff-data-v1';
const CLEAR_AFTER = 2;           // acertos necessários (em sessões futuras) para tirar um card da lista de erros
const COLORS = ['#58cc02','#1cb0f6','#ce82ff','#ff9600','#ff4b4b','#ffc800','#2bdcd0','#8b5cf6'];

const $ = (s, el = document) => el.querySelector(s);
const app = $('#app');
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const plural = (n, s, p) => `${n} ${n === 1 ? s : p}`;

/* ---------- dados ---------- */
let db = load();

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) { const d = JSON.parse(raw); if (d && Array.isArray(d.decks) && Array.isArray(d.cards)) return normalizeDb(d); }
  } catch (e) { /* ignora */ }
  return seed();
}
function normalizeDb(d) {
  d.settings = Object.assign({ mode: 'flip', dir: 'front', limit: 20, theme: '' }, d.settings || {});
  d.cards.forEach(c => { c.stats = c.stats || { right: 0, wrong: 0 }; c.mistake = c.mistake || 0; });
  return d;
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(db)); }
  catch (e) { toast('Não foi possível salvar (armazenamento cheio ou bloqueado).'); }
}
function seed() {
  const abc = { id: uid(), name: 'Abecedário', emoji: '🔤', color: '#58cc02', mono: false, created: Date.now() };
  const prog = { id: uid(), name: 'Programação', emoji: '💻', color: '#1cb0f6', mono: true, created: Date.now() + 1 };
  const words = ['Abelha','Bola','Casa','Dado','Elefante','Faca','Gato','Hipopótamo','Igreja','Jacaré','Kiwi','Leão','Macaco','Navio','Ovo','Pato','Queijo','Rato','Sapo','Tatu','Uva','Vaca','Wi-fi','Xícara','Yoga','Zebra'];
  const cards = words.map(w => ({ front: w[0], back: w }));
  const progCards = [
    ['O que significa HTML?', 'HyperText Markup Language'],
    ['Palavra-chave JS para uma variável que não pode ser reatribuída', 'const'],
    ['Complexidade da busca binária', 'O(log n)'],
    ['Comando git para criar um branch e já mudar para ele', 'git checkout -b nome'],
    ['Método de array JS que cria um novo array transformando cada item', 'map'],
    ['Código HTTP para "Não encontrado"', '404'],
    ['O que significa SQL?', 'Structured Query Language'],
    ['Operador JS de igualdade estrita', '==='],
    ['Estrutura de dados LIFO', 'Pilha (stack)'],
    ['Como imprimir no console em Python', 'print()'],
  ];
  const mk = (deckId, front, back) => ({ id: uid(), deckId, front, back, stats: { right: 0, wrong: 0 }, mistake: 0, created: Date.now() });
  return normalizeDb({
    decks: [abc, prog],
    cards: [...cards.map(c => mk(abc.id, c.front, c.back)), ...progCards.map(([f, b]) => mk(prog.id, f, b))],
    settings: {}
  });
}

const deckById = id => db.decks.find(d => d.id === id);
const cardsOf = id => db.cards.filter(c => c.deckId === id);
const errorsOf = id => db.cards.filter(c => c.mistake > 0 && (!id || c.deckId === id));
const mastered = cs => cs.filter(c => c.stats.right > 0 && c.mistake === 0).length;

/* ---------- tema ---------- */
function applyTheme() {
  const t = db.settings.theme;
  if (t) document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme;
}
$('#btn-theme').onclick = () => {
  const dark = db.settings.theme ? db.settings.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  db.settings.theme = dark ? 'light' : 'dark'; save(); applyTheme();
};
applyTheme();

/* ---------- UI helpers ---------- */
let toastT;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, 2600);
}
function openModal(html, onMount) {
  $('#modal-body').innerHTML = html; $('#modal').hidden = false;
  onMount && onMount($('#modal-body'));
  const f = $('#modal-body [autofocus]'); f && f.focus();
}
function closeModal() { $('#modal').hidden = true; $('#modal-body').innerHTML = ''; }
$('#modal').addEventListener('mousedown', e => { if (e.target.id === 'modal') closeModal(); });
function confirmBox(title, text, okLabel, onOk) {
  openModal(`<h3>${esc(title)}</h3><p>${esc(text)}</p>
    <div class="row"><button class="btn ghost" data-x>Cancelar</button><button class="btn red" data-ok>${esc(okLabel)}</button></div>`,
    m => { m.querySelector('[data-x]').onclick = closeModal; m.querySelector('[data-ok]').onclick = () => { closeModal(); onOk(); }; });
}

/* ---------- roteamento ---------- */
let view = { name: 'home' };
function go(name, params = {}) { view = { name, ...params }; render(); window.scrollTo(0, 0); }
document.addEventListener('click', e => { const n = e.target.closest('[data-nav]'); if (n) go(n.dataset.nav); });
function render() {
  document.body.classList.toggle('in-study', view.name === 'study');
  if (view.name === 'home') renderHome();
  else if (view.name === 'deck') renderDeck();
  else if (view.name === 'study') renderStudy();
  else if (view.name === 'result') renderResult();
}

/* ---------- home ---------- */
function renderHome() {
  const errs = errorsOf();
  const total = db.cards.length;
  app.innerHTML = `
    <h1>Suas coleções</h1>
    <p class="sub">${plural(db.decks.length, 'coleção', 'coleções')} · ${plural(total, 'card', 'cards')}</p>
    ${errs.length ? `
      <div class="review-banner pop">
        <div class="big">${errs.length}</div>
        <div class="txt"><strong>${errs.length === 1 ? 'Card para revisar' : 'Cards para revisar'}</strong>
        <span>Erros de todas as coleções. Acerte ${CLEAR_AFTER}× para tirar da lista.</span></div>
        <button class="btn red" id="rev-all">Revisar</button>
      </div>` : ''}
    <h2>Coleções</h2>
    <div class="decks">
      ${db.decks.map(d => {
        const cs = cardsOf(d.id), e = cs.filter(c => c.mistake > 0).length, m = mastered(cs);
        const pct = cs.length ? Math.round(m / cs.length * 100) : 0;
        return `<button class="deck" style="--deck:${esc(d.color)}" data-deck="${d.id}">
          <div class="emoji">${esc(d.emoji || '📚')}</div>
          <div class="name">${esc(d.name)}</div>
          <div class="meta"><span>${plural(cs.length, 'card', 'cards')}</span>${e ? `<span class="err">● ${e} ${e === 1 ? 'erro' : 'erros'}</span>` : ''}<span>${pct}% dominado</span></div>
          <div class="bar"><i style="width:${pct}%"></i></div>
        </button>`;
      }).join('')}
      <button class="deck add" id="new-deck"><span class="plus">+</span>Nova coleção</button>
    </div>
    ${db.decks.length > 1 && total ? `
      <h2>Misturar</h2>
      <div class="row"><button class="btn ghost" id="mix">Estudar todas as coleções juntas</button></div>` : ''}
  `;
  app.querySelectorAll('[data-deck]').forEach(b => b.onclick = () => go('deck', { deckId: b.dataset.deck }));
  $('#new-deck').onclick = () => editDeck();
  const ra = $('#rev-all'); if (ra) ra.onclick = () => startSession({ cards: errs, review: true, title: 'Revisão de erros' });
  const mx = $('#mix'); if (mx) mx.onclick = () => startSession({ cards: db.cards, title: 'Todas as coleções' });
}

/* ---------- coleção ---------- */
function renderDeck() {
  const d = deckById(view.deckId); if (!d) return go('home');
  const cs = cardsOf(d.id), errs = cs.filter(c => c.mistake > 0);
  const s = db.settings, q = (view.q || '').toLowerCase();
  const list = q ? cs.filter(c => (c.front + ' ' + c.back).toLowerCase().includes(q)) : cs;
  const seg = (key, opts) => `<div class="seg" data-seg="${key}">${opts.map(([v, l]) => `<button data-v="${v}" class="${String(s[key]) === String(v) ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  app.innerHTML = `
    <button class="back-link" data-nav="home">← Coleções</button>
    <div class="deck-head" style="--deck:${esc(d.color)}">
      <div class="emoji">${esc(d.emoji || '📚')}</div>
      <div style="flex:1;min-width:0"><h1>${esc(d.name)}</h1>
        <div class="sub" style="margin:0">${plural(cs.length, 'card', 'cards')} · ${mastered(cs)} dominados${errs.length ? ` · <span style="color:var(--red);font-weight:800">${errs.length} com erro</span>` : ''}</div></div>
      <button class="icon-btn" id="edit-deck" title="Editar coleção" aria-label="Editar coleção">✎</button>
    </div>

    <div class="study-box">
      <div class="opts">
        <div class="opt"><label>Modo</label>${seg('mode', [['flip', 'Virar carta'], ['type', 'Digitar']])}</div>
        <div class="opt"><label>Perguntar</label>${seg('dir', [['front', 'Frente'], ['back', 'Verso'], ['mix', 'Misto']])}</div>
        <div class="opt"><label>Quantidade</label>${seg('limit', [[10, '10'], [20, '20'], [0, 'Todos']])}</div>
      </div>
      <div class="row">
        <button class="btn" id="start" ${cs.length ? '' : 'disabled'}>Começar</button>
        ${errs.length ? `<button class="btn red" id="rev">Revisar erros (${errs.length})</button>` : ''}
      </div>
    </div>

    <div class="row" style="margin:24px 0 12px">
      <h2 style="margin:0">Cards</h2><span class="spacer"></span>
      <button class="btn ghost small" id="bulk">Adicionar vários</button>
      <button class="btn blue small" id="add">+ Card</button>
    </div>
    ${cs.length > 6 ? `<input class="search" id="q" placeholder="Buscar card…" value="${esc(view.q || '')}">` : ''}
    <div class="card-list">
      ${list.length ? list.map(c => `
        <div class="card-row ${c.mistake ? 'wrong' : ''}">
          <div class="f ${d.mono ? 'mono' : ''}">${esc(c.front)}${c.mistake ? `<br><span class="tag">errou · faltam ${c.mistake}</span>` : ''}</div>
          <div class="b ${d.mono ? 'mono' : ''}">${esc(c.back)}</div>
          <div class="acts"><button data-edit="${c.id}" title="Editar" aria-label="Editar">✎</button><button data-del="${c.id}" title="Excluir" aria-label="Excluir">🗑</button></div>
        </div>`).join('') : `<div class="empty">${cs.length ? 'Nada encontrado.' : 'Nenhum card ainda. Crie o primeiro!'}</div>`}
    </div>
  `;
  app.querySelectorAll('[data-seg]').forEach(sg => sg.querySelectorAll('button').forEach(b => b.onclick = () => {
    const k = sg.dataset.seg; db.settings[k] = k === 'limit' ? Number(b.dataset.v) : b.dataset.v; save(); renderDeck();
  }));
  $('#edit-deck').onclick = () => editDeck(d);
  $('#start').onclick = () => startSession({ cards: cs, title: d.name });
  const rv = $('#rev'); if (rv) rv.onclick = () => startSession({ cards: errs, review: true, title: d.name + ' · erros' });
  $('#add').onclick = () => editCard(d);
  $('#bulk').onclick = () => bulkAdd(d);
  const qi = $('#q'); if (qi) qi.oninput = () => { view.q = qi.value; const pos = qi.selectionStart; renderDeck(); const n = $('#q'); n.focus(); n.setSelectionRange(pos, pos); };
  app.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => editCard(d, db.cards.find(c => c.id === b.dataset.edit)));
  app.querySelectorAll('[data-del]').forEach(b => b.onclick = () => {
    const c = db.cards.find(x => x.id === b.dataset.del);
    confirmBox('Excluir card?', `"${c.front}" será apagado.`, 'Excluir', () => { db.cards = db.cards.filter(x => x !== c); save(); renderDeck(); });
  });
}

function editDeck(d) {
  const isNew = !d;
  d = d || { id: uid(), name: '', emoji: '📚', color: COLORS[db.decks.length % COLORS.length], mono: false, created: Date.now() };
  let color = d.color;
  openModal(`
    <h3>${isNew ? 'Nova coleção' : 'Editar coleção'}</h3>
    <div class="field"><label>Nome</label><input id="dn" value="${esc(d.name)}" maxlength="60" placeholder="Ex.: Inglês, Capitais, JavaScript" autofocus></div>
    <div class="field"><label>Emoji</label><input id="de" value="${esc(d.emoji)}" maxlength="4" style="width:90px;font-size:22px;text-align:center"></div>
    <div class="field"><label>Cor</label><div class="swatches">${COLORS.map(c => `<button type="button" style="--c:${c}" data-c="${c}" class="${c === color ? 'on' : ''}" aria-label="Cor ${c}"></button>`).join('')}</div></div>
    <div class="field"><label><input type="checkbox" id="dm" ${d.mono ? 'checked' : ''} style="width:auto;margin-right:6px">Fonte de código (bom para programação)</label></div>
    <div class="row">
      ${isNew ? '' : '<button class="btn ghost danger" data-del>Excluir</button><span class="spacer"></span>'}
      <button class="btn ghost" data-x>Cancelar</button><button class="btn" data-ok>Salvar</button>
    </div>`, m => {
      m.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { color = b.dataset.c; m.querySelectorAll('[data-c]').forEach(x => x.classList.toggle('on', x === b)); });
      m.querySelector('[data-x]').onclick = closeModal;
      const del = m.querySelector('[data-del]');
      if (del) del.onclick = () => confirmBox('Excluir coleção?', `"${d.name}" e seus ${cardsOf(d.id).length} cards serão apagados para sempre.`, 'Excluir tudo', () => {
        db.decks = db.decks.filter(x => x.id !== d.id); db.cards = db.cards.filter(c => c.deckId !== d.id); save(); go('home');
      });
      const ok = () => {
        const name = m.querySelector('#dn').value.trim();
        if (!name) { m.querySelector('#dn').classList.add('shake'); setTimeout(() => m.querySelector('#dn')?.classList.remove('shake'), 400); return; }
        Object.assign(d, { name, emoji: m.querySelector('#de').value.trim() || '📚', color, mono: m.querySelector('#dm').checked });
        if (isNew) db.decks.push(d);
        save(); closeModal(); go('deck', { deckId: d.id });
      };
      m.querySelector('[data-ok]').onclick = ok;
      m.querySelector('#dn').onkeydown = e => { if (e.key === 'Enter') ok(); };
    });
}

function editCard(d, c) {
  const isNew = !c;
  openModal(`
    <h3>${isNew ? 'Novo card' : 'Editar card'} · ${esc(d.name)}</h3>
    <div class="field"><label>Frente (pergunta)</label><textarea id="cf" class="${d.mono ? 'mono' : ''}" autofocus>${esc(c?.front)}</textarea></div>
    <div class="field"><label>Verso (resposta)</label><textarea id="cb" class="${d.mono ? 'mono' : ''}">${esc(c?.back)}</textarea>
      <div class="help">No modo "Digitar", respostas alternativas podem ser separadas por <b>|</b> — ex.: <code>pilha | stack</code></div></div>
    <div class="row">
      ${isNew ? '<label style="font-size:13px;font-weight:700;color:var(--muted);margin-right:auto"><input type="checkbox" id="more" checked> criar outro</label>' : ''}
      <button class="btn ghost" data-x>Cancelar</button><button class="btn" data-ok>Salvar</button>
    </div>`, m => {
      m.querySelector('[data-x]').onclick = closeModal;
      const ok = () => {
        const front = m.querySelector('#cf').value.trim(), back = m.querySelector('#cb').value.trim();
        if (!front || !back) { toast('Preencha frente e verso.'); return; }
        if (isNew) db.cards.push({ id: uid(), deckId: d.id, front, back, stats: { right: 0, wrong: 0 }, mistake: 0, created: Date.now() });
        else Object.assign(c, { front, back });
        save(); renderDeck();
        if (isNew && m.querySelector('#more').checked) { m.querySelector('#cf').value = ''; m.querySelector('#cb').value = ''; m.querySelector('#cf').focus(); toast('Card criado!'); }
        else closeModal();
      };
      m.querySelector('[data-ok]').onclick = ok;
      m.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) ok(); });
    });
}

function bulkAdd(d) {
  openModal(`
    <h3>Adicionar vários · ${esc(d.name)}</h3>
    <div class="field"><label>Um card por linha</label>
      <textarea id="bt" style="min-height:200px" class="${d.mono ? 'mono' : ''}" placeholder="frente ; verso\nA ; Abelha\nB ; Bola" autofocus></textarea>
      <div class="help">Separe frente e verso com <b>;</b> ou com TAB (colar direto do Excel/Planilhas funciona).</div></div>
    <div class="row"><button class="btn ghost" data-x>Cancelar</button><button class="btn" data-ok>Adicionar</button></div>`, m => {
      m.querySelector('[data-x]').onclick = closeModal;
      m.querySelector('[data-ok]').onclick = () => {
        let n = 0;
        m.querySelector('#bt').value.split(/\r?\n/).forEach(line => {
          const i = line.includes('\t') ? line.indexOf('\t') : line.indexOf(';');
          if (i < 0) return;
          const front = line.slice(0, i).trim(), back = line.slice(i + 1).trim();
          if (!front || !back) return;
          db.cards.push({ id: uid(), deckId: d.id, front, back, stats: { right: 0, wrong: 0 }, mistake: 0, created: Date.now() }); n++;
        });
        save(); closeModal(); renderDeck(); toast(n ? `${plural(n, 'card adicionado', 'cards adicionados')}!` : 'Nenhuma linha válida encontrada.');
      };
    });
}

/* ---------- backup ---------- */
$('#btn-backup').onclick = () => {
  openModal(`
    <h3>Backup</h3>
    <p class="sub">Seus cards ficam salvos neste navegador. Exporte um arquivo para guardar ou levar para outro aparelho.</p>
    <div class="row" style="justify-content:flex-start;margin-bottom:18px">
      <button class="btn blue" data-exp>Exportar (.json)</button>
      <label class="btn ghost" style="cursor:pointer">Importar<input type="file" accept=".json,application/json" hidden data-imp></label>
    </div>
    <div class="row" style="justify-content:space-between">
      <button class="btn ghost danger small" data-reset>Apagar tudo</button>
      <button class="btn ghost" data-x>Fechar</button>
    </div>`, m => {
      m.querySelector('[data-x]').onclick = closeModal;
      m.querySelector('[data-exp]').onclick = () => {
        const blob = new Blob([JSON.stringify(db, null, 2)], { type: 'application/json' });
        const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
        a.download = `flashcards-${new Date().toISOString().slice(0, 10)}.json`; a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      };
      m.querySelector('[data-imp]').onchange = e => {
        const f = e.target.files[0]; if (!f) return;
        f.text().then(t => {
          const data = JSON.parse(t);
          if (!Array.isArray(data.decks) || !Array.isArray(data.cards)) throw new Error('formato');
          openModal(`<h3>Importar</h3><p>O arquivo tem ${plural(data.decks.length, 'coleção', 'coleções')} e ${plural(data.cards.length, 'card', 'cards')}.</p>
            <div class="row"><button class="btn ghost" data-x>Cancelar</button><button class="btn blue" data-merge>Juntar com os atuais</button><button class="btn red" data-rep>Substituir tudo</button></div>`, m2 => {
              m2.querySelector('[data-x]').onclick = closeModal;
              m2.querySelector('[data-rep]').onclick = () => { db = normalizeDb(data); save(); closeModal(); go('home'); toast('Backup restaurado!'); };
              m2.querySelector('[data-merge]').onclick = () => {
                const ids = new Set(db.decks.map(d => d.id)), cids = new Set(db.cards.map(c => c.id));
                data.decks.forEach(d => { if (!ids.has(d.id)) db.decks.push(d); });
                data.cards.forEach(c => { if (!cids.has(c.id)) db.cards.push(c); });
                db = normalizeDb(db); save(); closeModal(); go('home'); toast('Importado!');
              };
            });
        }).catch(() => toast('Arquivo inválido.'));
      };
      m.querySelector('[data-reset]').onclick = () => confirmBox('Apagar tudo?', 'Todas as coleções e cards serão apagados deste navegador. Exporte um backup antes se quiser guardar.', 'Apagar tudo', () => {
        db = normalizeDb({ decks: [], cards: [], settings: { theme: db.settings.theme } }); save(); go('home');
      });
    });
};

/* ---------- sessão de estudo ---------- */
let S = null;

function startSession({ cards, review = false, title }) {
  if (!cards.length) return toast('Sem cards para estudar.');
  const st = db.settings;
  let pool = shuffle([...cards]);
  if (!review) {
    // prioriza cards com erro e cards nunca vistos
    pool.sort((a, b) => (b.mistake > 0) - (a.mistake > 0) || (a.stats.right + a.stats.wrong) - (b.stats.right + b.stats.wrong));
    if (st.limit) pool = pool.slice(0, st.limit);
    pool = shuffle(pool);
  }
  S = {
    title, review, mode: st.mode, from: view,
    queue: pool.map(c => ({ id: c.id, dir: st.dir === 'mix' ? (Math.random() < .5 ? 'front' : 'back') : st.dir, again: false })),
    total: pool.length, done: 0, firstTryRight: 0, combo: 0, best: 0,
    missed: new Set(), state: 'ask', last: null, startedAt: Date.now()
  };
  go('study');
}

const norm = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\p{Extended_Pictographic}/gu, '')
  .toLowerCase().replace(/\s+/g, ' ').replace(/[.!?]+$/, '').trim();
function lev(a, b) {
  const m = a.length, n = b.length; if (!m) return n; if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}
function check(input, answer) {
  const x = norm(input); if (!x) return 'wrong';
  const alts = [answer, ...answer.split('|')].map(norm).filter(Boolean);
  if (alts.includes(x)) return 'right';
  if (alts.some(a => a.length >= 5 && lev(a, x) <= (a.length >= 10 ? 2 : 1))) return 'almost';
  return 'wrong';
}

function current() { const q = S.queue[0]; return q && { q, card: db.cards.find(c => c.id === q.id) }; }

function renderStudy() {
  if (!S) return go('home');
  // descarta cards que foram apagados no meio do caminho
  while (S.queue.length && !current().card) S.queue.shift();
  const cur = current();
  if (!cur) return finish();
  const { q, card } = cur;
  const deck = deckById(card.deckId) || {};
  const ask = q.dir === 'front' ? card.front : card.back, ans = q.dir === 'front' ? card.back : card.front;
  const isLong = t => t.length > 80 || t.includes('\n');
  const mono = deck.mono ? 'mono' : '';
  const pct = Math.round(S.done / S.total * 100);
  const flipped = S.mode === 'flip' && S.state !== 'ask';
  app.innerHTML = `
    <div class="study">
      <div class="study-top">
        <button class="close-x" id="quit" title="Sair" aria-label="Sair">✕</button>
        <div class="progress"><i style="width:${pct}%"></i></div>
        <div class="combo">${S.combo >= 2 ? '🔥' + S.combo : ''}</div>
      </div>
      <div class="q-label">${esc(deck.emoji || '')} ${esc(deck.name || '')}${q.again ? '<span class="again">Erro anterior — tente de novo</span>' : ''}${!q.again && card.mistake ? '<span class="again">Você já errou este</span>' : ''}</div>
      <div class="flash ${flipped ? 'flipped' : ''}" id="flash">
        <div class="flash-inner">
          <div class="face front"><span class="side">${q.dir === 'front' ? 'Frente' : 'Verso'}</span>
            <div class="content ${mono} ${isLong(ask) ? 'long' : ''}">${esc(ask)}</div>
            ${S.mode === 'flip' && S.state === 'ask' ? '<span class="hint-tap">toque para virar</span>' : ''}</div>
          <div class="face back"><span class="side">Resposta</span>
            <div class="content ${mono} ${isLong(ans) ? 'long' : ''}">${S.mode === 'flip' ? esc(ans) : ''}</div></div>
        </div>
      </div>
      ${S.mode === 'type' ? `<textarea class="answer-input ${mono}" id="inp" rows="1" placeholder="Digite a resposta…" ${S.state !== 'ask' ? 'disabled' : ''}>${esc(S.typed || '')}</textarea>` : ''}
      <div class="study-pad"></div>
    </div>
    <div class="footer ${S.state === 'right' ? 'ok' : S.state === 'wrong' ? 'bad' : ''}"><div class="footer-in">${footerHtml(ans, mono)}</div></div>
  `;
  // ajusta altura do card ao conteúdo
  const inner = $('.flash-inner'); const h = Math.max(...[...app.querySelectorAll('.face .content')].map(e => e.scrollHeight)) + 80;
  inner.style.minHeight = Math.min(Math.max(240, h), 460) + 'px';

  $('#quit').onclick = () => confirmBox('Sair da lição?', 'Seu progresso nesta sessão será perdido (os erros já registrados continuam salvos).', 'Sair', () => { const f = S.from; S = null; go(f.name, f); });
  if (S.mode === 'flip' && S.state === 'ask') $('#flash').onclick = flip;
  const inp = $('#inp');
  if (inp && S.state === 'ask') {
    inp.focus();
    inp.oninput = () => { S.typed = inp.value; $('#verify').disabled = !inp.value.trim(); };
    inp.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (inp.value.trim()) verify(); } };
  }
  app.querySelectorAll('[data-act]').forEach(b => b.onclick = () => actions[b.dataset.act]());
}

function footerHtml(ans, mono) {
  if (S.mode === 'flip') {
    if (S.state === 'ask') return `<span class="spacer"></span><button class="btn blue wide" data-act="flip" style="max-width:320px">Mostrar resposta</button>`;
    return `<button class="btn red" data-act="wrong">✕ Errei</button><span class="spacer"></span><button class="btn" data-act="right">✓ Acertei</button>`;
  }
  if (S.state === 'ask') return `<button class="btn ghost" data-act="skip">Não sei</button><span class="spacer"></span><button class="btn" id="verify" data-act="verify" ${S.typed?.trim() ? '' : 'disabled'}>Verificar</button>`;
  if (S.state === 'right') return `<div class="feedback"><strong>${S.last === 'almost' ? 'Quase perfeito!' : pick(['Muito bem!', 'Excelente!', 'Isso aí!', 'Correto!'])}</strong>${S.last === 'almost' ? `<span class="${mono}">Resposta: ${esc(ans)}</span>` : ''}</div><button class="btn" data-act="next">Continuar</button>`;
  return `<div class="feedback"><strong>Resposta correta:</strong><span class="${mono}">${esc(ans)}</span></div>
    ${S.typed?.trim() ? '<button class="btn ghost small" data-act="override">Eu estava certo</button>' : ''}<button class="btn red" data-act="next">Continuar</button>`;
}
const pick = a => a[Math.floor(Math.random() * a.length)];

function flip() { if (S.state !== 'ask') return; S.state = 'shown'; $('#flash').classList.add('flipped'); $('.hint-tap')?.remove(); $('.footer-in').innerHTML = footerHtml(); app.querySelectorAll('[data-act]').forEach(b => b.onclick = () => actions[b.dataset.act]()); }
function verify() {
  const { q, card } = current();
  const ans = q.dir === 'front' ? card.back : card.front;
  const r = check(S.typed || '', ans);
  S.last = r; grade(r !== 'wrong');
  render();
  if (r === 'wrong') $('#inp')?.classList.add('shake');
}

/* registra a resposta no card e na sessão */
function grade(ok) {
  const { q, card } = current();
  S.graded = { ok, prevMistake: card.mistake, wasMissed: S.missed.has(card.id) };
  if (ok) {
    card.stats.right++;
    if (card.mistake > 0 && !S.missed.has(card.id)) card.mistake--;
    S.combo++; S.best = Math.max(S.best, S.combo);
    if (!q.again) S.firstTryRight++;
    S.state = 'right';
  } else {
    card.stats.wrong++;
    card.mistake = CLEAR_AFTER; card.lastWrong = Date.now();
    S.missed.add(card.id);
    S.combo = 0;
    S.state = 'wrong';
  }
  save();
}
function advance() {
  const q = S.queue.shift();
  if (S.state === 'right') S.done++;
  else S.queue.push({ ...q, again: true });   // volta para o final da fila
  S.state = 'ask'; S.typed = ''; S.last = null; S.graded = null;
  render();
}
const actions = {
  flip,
  verify,
  skip() { S.typed = ''; S.last = 'wrong'; grade(false); render(); },
  next: advance,
  right() { grade(true); advance(); },
  wrong() { grade(false); advance(); },
  override() {
    // desfaz o erro: conta como acerto
    const { card } = current(); const g = S.graded;
    card.stats.wrong--; card.mistake = g.prevMistake; if (!g.wasMissed) S.missed.delete(card.id);
    S.state = 'ask'; grade(true); render();
  }
};

document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !$('#modal').hidden) return closeModal();
  if (view.name !== 'study' || !S || !$('#modal').hidden) return;
  const typing = e.target.matches('textarea,input');
  if (S.mode === 'flip') {
    if (S.state === 'ask' && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); flip(); }
    else if (S.state === 'shown') {
      if (e.key === '1' || e.key === 'ArrowLeft') actions.wrong();
      if (e.key === '2' || e.key === 'ArrowRight' || e.key === 'Enter') actions.right();
    }
  } else if (S.state !== 'ask' && e.key === 'Enter' && !typing) { e.preventDefault(); advance(); }
});

function finish() {
  const s = S; S = null;
  const acc = s.total ? Math.round(s.firstTryRight / s.total * 100) : 0;
  const secs = Math.round((Date.now() - s.startedAt) / 1000);
  view = { name: 'result', res: { ...s, acc, secs, missed: [...s.missed] } };
  render();
}
function renderResult() {
  const r = view.res;
  const missed = r.missed.map(id => db.cards.find(c => c.id === id)).filter(Boolean);
  const time = r.secs >= 60 ? `${Math.floor(r.secs / 60)}:${String(r.secs % 60).padStart(2, '0')}` : `${r.secs}s`;
  app.innerHTML = `
    <div class="result pop">
      <div class="trophy">${r.acc === 100 ? '🏆' : r.acc >= 70 ? '🎉' : '💪'}</div>
      <h1>${r.acc === 100 ? 'Perfeito!' : 'Lição concluída!'}</h1>
      <p class="sub">${esc(r.title)}</p>
      <div class="stats">
        <div class="stat" style="--c:var(--green)"><div class="h">Precisão</div><div class="v">${r.acc}%</div></div>
        <div class="stat" style="--c:var(--orange)"><div class="h">Combo</div><div class="v">${r.best}</div></div>
        <div class="stat" style="--c:var(--blue)"><div class="h">Tempo</div><div class="v">${time}</div></div>
      </div>
      ${missed.length ? `
        <div class="missed"><h2>Você errou ${plural(missed.length, 'card', 'cards')}</h2>
          <p class="sub">Eles ficaram salvos na lista de erros. Acerte ${CLEAR_AFTER}× em lições futuras para tirá-los de lá.</p>
          <div class="card-list">${missed.map(c => { const m = deckById(c.deckId)?.mono ? 'mono' : ''; return `<div class="card-row wrong" style="grid-template-columns:1fr 1fr"><div class="f ${m}">${esc(c.front)}</div><div class="b ${m}">${esc(c.back)}</div></div>`; }).join('')}</div>
        </div>` : ''}
      <div class="row" style="justify-content:center;margin-top:20px">
        ${missed.length ? '<button class="btn red" id="again">Treinar os erros</button>' : ''}
        <button class="btn" id="cont">Continuar</button>
      </div>
    </div>`;
  $('#cont').onclick = () => go(r.from.name, r.from);
  const ag = $('#again'); if (ag) ag.onclick = () => { view = r.from; startSession({ cards: missed, review: true, title: r.title + ' · erros' }); };
}

render();
})();
