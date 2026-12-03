/* FlashCards — app estático, dados no localStorage */
(() => {
'use strict';

const KEY = 'ff-data-v1';
const COLORS = ['#58cc02','#1cb0f6','#ce82ff','#ff9600','#ff4b4b','#ffc800','#2bdcd0','#8b5cf6'];

const $ = (s, el = document) => el.querySelector(s);
const app = $('#app');
function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const plural = (n, s, p) => `${n} ${n === 1 ? s : p}`;
const pick = a => a[Math.floor(Math.random() * a.length)];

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
  d.settings = Object.assign({ mode: 'flip', dir: 'front', voice: 'off', theme: '' }, d.settings || {});
  d.deleted = d.deleted && typeof d.deleted === 'object' && !Array.isArray(d.deleted) ? d.deleted : {};
  d.decks.forEach(k => {
    k.langFront = k.langFront || 'pt-BR'; k.langBack = k.langBack || 'pt-BR';
    if (k.updated == null) k.updated = k.created || 0;
  });
  d.cards.forEach(c => {
    c.stats = c.stats || { right: 0, wrong: 0 }; c.mistake = c.mistake || 0;
    if (c.box == null) c.box = 0;
    if (c.due == null) c.due = 0;
    if (c.updated == null) c.updated = c.created || 0;
  });
  d.decks.sort((a, b) => (a.created || 0) - (b.created || 0));
  return d;
}

/* ---------- controle de alterações (para sincronizar) ----------
   Guarda uma "foto" de cada coleção/card. Ao salvar, o que mudou ganha `updated = agora`
   e o que sumiu vira uma marca em `deleted`, para a exclusão chegar aos outros aparelhos. */
let snap = new Map();
const itemKey = it => { const { updated, ...rest } = it; return JSON.stringify(rest); };
function takeSnap() { snap = new Map(); [...db.decks, ...db.cards].forEach(i => snap.set(i.id, itemKey(i))); }
function trackChanges() {
  const now = Date.now(); let changed = false; const seen = new Set();
  for (const it of [...db.decks, ...db.cards]) {
    seen.add(it.id);
    const k = itemKey(it);
    if (snap.get(it.id) !== k) { it.updated = now; snap.set(it.id, k); changed = true; }
    if (db.deleted[it.id]) { delete db.deleted[it.id]; changed = true; }
  }
  for (const id of [...snap.keys()]) if (!seen.has(id)) { db.deleted[id] = now; snap.delete(id); changed = true; }
  return changed;
}
/* junta duas versões: em cada item vence a alteração mais recente; exclusões valem se forem mais novas */
function mergeData(local, remote) {
  const obj = x => x && typeof x === 'object' && !Array.isArray(x) ? x : {};
  const deleted = { ...obj(remote.deleted) };
  for (const [id, t] of Object.entries(obj(local.deleted))) if (!(deleted[id] >= t)) deleted[id] = t;
  const join = (mine, theirs) => {
    const m = new Map();
    for (const it of [...(theirs || []), ...(mine || [])]) {
      const p = m.get(it.id);
      if (!p || (it.updated || 0) > (p.updated || 0)) m.set(it.id, it);
    }
    return [...m.values()].filter(it => !(deleted[it.id] >= (it.updated || 0)));
  };
  // marcas de exclusão com mais de 180 dias podem ser esquecidas
  const old = Date.now() - 180 * 864e5;
  for (const id of Object.keys(deleted)) if (deleted[id] < old) delete deleted[id];
  return { decks: join(local.decks, remote.decks), cards: join(local.cards, remote.cards), deleted };
}

/* ---------- repetição espaçada ----------
   Cada card fica numa "caixa". Acertou: sobe de caixa e só volta depois do intervalo dela.
   Errou: volta para a caixa 0 e reaparece na mesma sessão. */
const MIN = 60e3, DAY = 864e5;
const INTERVALS = [0, 10 * MIN, 1 * DAY, 3 * DAY, 7 * DAY, 16 * DAY, 35 * DAY, 90 * DAY];
const isNew = c => c.stats.right + c.stats.wrong === 0;
const isDue = (c, now = Date.now()) => c.due <= now;
function srsCounts(cards) {
  const now = Date.now(); let fresh = 0, due = 0, later = 0;
  cards.forEach(c => isNew(c) ? fresh++ : isDue(c, now) ? due++ : later++);
  return { fresh, due, later };
}
function relTime(ms) {
  const d = ms - Date.now();
  if (d <= 0) return 'agora';
  if (d < 3600e3) return `em ${Math.max(1, Math.round(d / MIN))} min`;
  if (d < DAY - 1800e3) return `em ${Math.round(d / 3600e3)} h`;
  const days = Math.round(d / DAY);
  return days === 1 ? 'amanhã' : `em ${days} dias`;
}

/* ---------- voz ---------- */
const LANGS = [['pt-BR', 'Português'], ['en-US', 'Inglês'], ['es-ES', 'Espanhol'], ['fr-FR', 'Francês'], ['de-DE', 'Alemão'], ['it-IT', 'Italiano'], ['ja-JP', 'Japonês'], ['zh-CN', 'Chinês'], ['ko-KR', 'Coreano'], ['ru-RU', 'Russo']];
const canSpeak = 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
/* nota de qualidade: vozes neurais/online (Edge "Natural", Google, Apple Premium) soam bem mais humanas */
function voiceScore(v, lang) {
  const n = v.name;
  let s = 0;
  if (/natural|neural/i.test(n)) s += 100;
  else if (/online/i.test(n)) s += 80;
  if (/premium|enhanced|aprimorad|melhorad/i.test(n)) s += 70;
  if (/google/i.test(n)) s += 60;
  if (!v.localService) s += 10;
  if (/espeak|compact|eloquence|novelty|bad news|bells|bubbles|cellos|whisper|zarvox|trinoids|albert|jester|organ|superstar|wobble|boing|bahh|deranged|hysterical|good news/i.test(n)) s -= 200;
  if (v.lang.replace('_', '-') === lang) s += 5;
  return s;
}
let voiceCache = [];
function loadVoices() { voiceCache = canSpeak ? speechSynthesis.getVoices() : []; }
function voicesFor(lang) {
  const base = lang.slice(0, 2);
  return voiceCache.filter(v => v.lang.replace('_', '-').slice(0, 2) === base)
    .sort((a, b) => voiceScore(b, lang) - voiceScore(a, lang));
}
const isNatural = v => voiceScore(v, v.lang) >= 60;
function voiceFor(lang) {
  const list = voicesFor(lang);
  const chosen = db.settings.voices?.[lang];
  return list.find(v => v.voiceURI === chosen) || list[0] || null;
}
function speak(text, lang) {
  if (!canSpeak) return;
  const t = String(text).replace(/\p{Extended_Pictographic}/gu, '').replace(/\s*\|\s*/g, ', ').trim();
  speechSynthesis.cancel();
  if (!t) return;
  if (!voiceCache.length) loadVoices();
  const u = new SpeechSynthesisUtterance(t);
  u.lang = lang || 'pt-BR';
  const v = voiceFor(u.lang);
  if (v) { u.voice = v; u.lang = v.lang; }
  // vozes neurais já têm ritmo natural; as locais ficam um pouco menos "robóticas" levemente mais lentas
  u.rate = v && isNatural(v) ? 1 : 0.92;
  u.pitch = 1;
  speechSynthesis.speak(u);
}
if (canSpeak) {
  loadVoices();
  speechSynthesis.addEventListener?.('voiceschanged', () => { loadVoices(); if (view.name === 'setup') renderSetup(); });
}
function persist() {
  try { localStorage.setItem(KEY, JSON.stringify(db)); }
  catch (e) { toast('Não foi possível salvar (armazenamento cheio ou bloqueado).'); }
}
function save() {
  const changed = trackChanges();
  persist();
  if (changed) markDirty();
}
function newCard(deckId, front, back) {
  return { id: uid(), deckId, front, back, stats: { right: 0, wrong: 0 }, mistake: 0, box: 0, due: 0, created: Date.now() };
}
/* coleções de exemplo: ids fixos e updated = 0, para não duplicarem nem sobrescreverem a conta ao sincronizar */
function seed() {
  const abc = { id: 'seed-abc', name: 'Abecedário', emoji: '🔤', color: '#58cc02', mono: false, created: 1, updated: 0 };
  const prog = { id: 'seed-prog', name: 'Programação', emoji: '💻', color: '#1cb0f6', mono: true, created: 2, updated: 0 };
  const words = ['Abelha','Bola','Casa','Dado','Elefante','Faca','Gato','Hipopótamo','Igreja','Jacaré','Kiwi','Leão','Macaco','Navio','Ovo','Pato','Queijo','Rato','Sapo','Tatu','Uva','Vaca','Wi-fi','Xícara','Yoga','Zebra'];
  const progCards = [
    ['O que significa HTML?', 'HyperText Markup Language'],
    ['Palavra-chave JS para uma variável que não pode ser reatribuída', 'const'],
    ['Complexidade da busca binária', 'O(log n)'],
    ['Comando git para criar um branch e já mudar para ele', 'git checkout -b nome'],
    ['Método de array JS que cria um novo array transformando cada item', 'map'],
    ['Código HTTP para "Não encontrado"', '404'],
    ['O que significa SQL?', 'Structured Query Language'],
    ['Operador JS de igualdade estrita', '==='],
    ['Estrutura de dados LIFO', 'Pilha | stack'],
    ['Como imprimir no console em Python', 'print()'],
  ];
  return normalizeDb({
    decks: [abc, prog],
    cards: [
      ...words.map((w, i) => ({ ...newCard(abc.id, w[0], w), id: `seed-abc-${i}`, created: 10 + i, updated: 0 })),
      ...progCards.map(([f, b], i) => ({ ...newCard(prog.id, f, b), id: `seed-prog-${i}`, created: 100 + i, updated: 0 }))
    ],
    settings: {}
  });
}

const deckById = id => db.decks.find(d => d.id === id);
const cardsOf = id => db.cards.filter(c => c.deckId === id);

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
    <div class="row end"><button class="btn ghost" data-x>Cancelar</button><button class="btn red" data-ok>${esc(okLabel)}</button></div>`,
    m => { m.querySelector('[data-x]').onclick = closeModal; m.querySelector('[data-ok]').onclick = () => { closeModal(); onOk(); }; });
}

/* ---------- roteamento ---------- */
let view = { name: 'home' };
function go(name, params = {}) { view = { name, ...params }; render(); window.scrollTo(0, 0); }
document.addEventListener('click', e => { const n = e.target.closest('[data-nav]'); if (n) { if (S) endSession(); else go(n.dataset.nav); } });
function render() {
  // sem conta logada, a primeira (e única) tela é a de login
  const loggedOut = !sync.token;
  document.body.classList.toggle('auth-mode', loggedOut);
  if (loggedOut) { S = null; document.body.classList.remove('in-study'); return renderAuth(); }
  document.body.classList.toggle('in-study', view.name === 'study');
  if (view.name === 'home') renderHome();
  else if (view.name === 'deck') renderDeck();
  else if (view.name === 'setup') renderSetup();
  else if (view.name === 'study') renderStudy();
}

/* ---------- home ---------- */
const filledDecks = () => db.decks.filter(d => cardsOf(d.id).length);

function renderHome() {
  const filled = filledDecks();
  app.innerHTML = `
    <div class="home-head">
      <h1>O que vamos estudar?</h1>
      <p class="sub">Escolha uma coleção, ou misture várias.</p>
    </div>
    ${filled.length > 1 ? `
      <div class="mix-row">
        <button class="mix" id="mix-all"><span>🔀</span><div><b>Misturar tudo</b><small>Todas as coleções juntas</small></div></button>
        <button class="mix" id="mix-pick"><span>☑️</span><div><b>Misturar</b><small>Escolha as coleções</small></div></button>
      </div>` : ''}
    <div class="decks">
      ${db.decks.map(d => {
        const n = cardsOf(d.id).length;
        return `<div class="deck" style="--deck:${esc(d.color)}">
          <div class="deck-main">
            <div class="emoji">${esc(d.emoji || '📚')}</div>
            <div class="grow"><div class="name">${esc(d.name)}</div><div class="meta">${plural(n, 'card', 'cards')}</div></div>
          </div>
          <div class="deck-actions">
            <button class="btn deck-start" data-study="${d.id}">${n ? 'Iniciar' : '+ Criar cards'}</button>
            <button class="deck-manage" data-deck="${d.id}">✎ Gerenciar cards</button>
          </div>
        </div>`;
      }).join('')}
      <button class="deck add" id="new-deck"><span class="plus">+</span>Nova coleção</button>
    </div>
  `;
  app.querySelectorAll('[data-study]').forEach(b => b.onclick = () => {
    const id = b.dataset.study;
    if (cardsOf(id).length) go('setup', { deckIds: [id], back: view }); else go('deck', { deckId: id, focusAdd: true });
  });
  app.querySelectorAll('[data-deck]').forEach(b => b.onclick = () => go('deck', { deckId: b.dataset.deck }));
  $('#new-deck').onclick = () => editDeck();
  const ma = $('#mix-all'); if (ma) ma.onclick = () => go('setup', { deckIds: filled.map(d => d.id), back: view });
  const mp = $('#mix-pick'); if (mp) mp.onclick = pickDecks;
}

/* escolher 2+ coleções para misturar */
function pickDecks() {
  const filled = filledDecks();
  const sel = new Set();
  openModal(`
    <h3>Misturar coleções</h3>
    <p class="sub">Selecione 2 ou mais coleções.</p>
    <input class="search" id="pick-q" type="search" placeholder="🔍 Buscar coleção pelo nome…" autocomplete="off">
    <div class="pick-list">
      ${filled.map(d => `<label class="pick" style="--deck:${esc(d.color)}" data-name="${esc(norm(d.name))}">
        <input type="checkbox" value="${d.id}">
        <span class="emoji">${esc(d.emoji || '📚')}</span>
        <span class="grow"><b>${esc(d.name)}</b><small>${plural(cardsOf(d.id).length, 'card', 'cards')}</small></span>
        <span class="tick">✓</span>
      </label>`).join('')}
      <div class="empty" id="pick-none" hidden>Nenhuma coleção com esse nome.</div>
    </div>
    <div class="row end"><button class="btn ghost" data-x>Cancelar</button><button class="btn" data-ok disabled>Continuar</button></div>`, m => {
      const ok = m.querySelector('[data-ok]');
      m.querySelector('[data-x]').onclick = closeModal;
      m.querySelectorAll('input[type=checkbox]').forEach(cb => cb.onchange = () => {
        cb.checked ? sel.add(cb.value) : sel.delete(cb.value);
        ok.disabled = sel.size < 2;
        ok.textContent = sel.size < 2 ? 'Continuar' : `Continuar (${sel.size})`;
      });
      ok.onclick = () => { closeModal(); go('setup', { deckIds: [...sel], back: view }); };
      const pq = m.querySelector('#pick-q');
      pq.oninput = () => {
        const t = norm(pq.value); let shown = 0;
        m.querySelectorAll('.pick').forEach(p => { const v = !t || p.dataset.name.includes(t); p.hidden = !v; shown += v; });
        m.querySelector('#pick-none').hidden = shown > 0;
      };
    });
}

/* tela de configuração antes de estudar */
function renderSetup() {
  const decks = view.deckIds.map(deckById).filter(Boolean);
  if (!decks.length) return go('home');
  const st = db.settings;
  const all = decks.flatMap(d => cardsOf(d.id));
  const { fresh, due, later } = srsCounts(all);
  const choice = (key, v, icon, title, desc) => `
    <button class="choice ${st[key] === v ? 'on' : ''}" data-k="${key}" data-v="${v}" aria-pressed="${st[key] === v}">
      <span class="c-icon">${icon}</span><b>${title}</b><small>${desc}</small>
    </button>`;
  app.innerHTML = `
    <button class="back-link" id="setup-back">← Voltar</button>
    <div class="setup">
      <div class="setup-decks">${decks.map(d => `<span class="chip" style="--deck:${esc(d.color)}">${esc(d.emoji || '📚')} ${esc(d.name)}</span>`).join('')}</div>
      <div class="srs-row">
        <div class="srs s-due"><b>${due}</b><small>para revisar</small></div>
        <div class="srs s-new"><b>${fresh}</b><small>${fresh === 1 ? 'novo' : 'novos'}</small></div>
        <div class="srs s-later"><b>${later}</b><small>em dia</small></div>
      </div>
      <p class="srs-note">${due + fresh ? 'Os cards para revisar e os novos vêm primeiro.' : 'Tudo em dia! Você pode adiantar as próximas revisões.'}</p>

      <h2>O que aparece na pergunta?</h2>
      <div class="choices three">
        ${choice('dir', 'front', '⬆️', 'Frente', 'Você responde o verso')}
        ${choice('dir', 'back', '⬇️', 'Verso', 'Você responde a frente')}
        ${choice('dir', 'mix', '🔀', 'Misto', 'Alterna entre os dois')}
      </div>

      <h2>Como você vai responder?</h2>
      <div class="choices two">
        ${choice('mode', 'flip', '🃏', 'Virando a carta', 'Você diz se acertou ou errou')}
        ${choice('mode', 'type', '⌨️', 'Digitando', 'O app confere sua resposta')}
      </div>
${canSpeak ? `
      <h2>Ler os cards em voz alta?</h2>
      <div class="choices two">
        ${choice('voice', 'off', '🔇', 'Desligado', 'Sem som')}
        ${choice('voice', 'on', '🔊', 'Ligado', 'Lê a pergunta e a resposta')}
      </div>
      ${st.voice === 'on' ? voicePickerHtml(decks) : ''}` : ''}

      <button class="btn wide big" id="go">Começar</button>
    </div>`;
  $('#setup-back').onclick = () => { const b = view.back || { name: 'home' }; go(b.name, b); };
  app.querySelectorAll('.choice').forEach(b => b.onclick = () => {
    db.settings[b.dataset.k] = b.dataset.v; save(); renderSetup();
    if (b.dataset.k === 'voice' && b.dataset.v === 'on') speak('Voz ligada', 'pt-BR');
  });
  app.querySelectorAll('[data-voice-lang]').forEach(sel => sel.onchange = () => {
    db.settings.voices = Object.assign({}, db.settings.voices, { [sel.dataset.voiceLang]: sel.value }); save();
    speak(SAMPLES[sel.dataset.voiceLang.slice(0, 2)] || 'Olá!', sel.dataset.voiceLang);
  });
  app.querySelectorAll('[data-try]').forEach(b => b.onclick = () => speak(SAMPLES[b.dataset.try.slice(0, 2)] || 'Olá!', b.dataset.try));
  $('#go').onclick = () => startSession(view.deckIds);
}

const SAMPLES = { pt: 'Olá! Esta é a voz que vai ler os seus cards.', en: 'Hello! This is the voice that will read your cards.', es: '¡Hola! Esta es la voz que leerá tus tarjetas.', fr: 'Bonjour ! Voici la voix qui lira vos cartes.', de: 'Hallo! Das ist die Stimme, die deine Karten vorliest.', it: 'Ciao! Questa è la voce che leggerà le tue carte.', ja: 'こんにちは！このこえでカードをよみます。', zh: '你好！这个声音会朗读你的卡片。', ko: '안녕하세요! 이 목소리가 카드를 읽어 줄 거예요.', ru: 'Привет! Этот голос будет читать ваши карточки.' };

/* escolha da voz para cada idioma usado pelas coleções selecionadas */
function voicePickerHtml(decks) {
  const langs = [...new Set(decks.flatMap(d => [d.langFront, d.langBack]))];
  const rows = langs.map(lang => {
    const list = voicesFor(lang), cur = voiceFor(lang);
    const label = (LANGS.find(l => l[0] === lang) || [lang, lang])[1];
    if (!list.length) return `<div class="voice-row"><b>${esc(label)}</b><span class="voice-none">Nenhuma voz neste idioma no seu navegador</span></div>`;
    return `<div class="voice-row"><b>${esc(label)}</b>
      <select data-voice-lang="${esc(lang)}" aria-label="Voz em ${esc(label)}">
        ${list.map(v => `<option value="${esc(v.voiceURI)}" ${cur && cur.voiceURI === v.voiceURI ? 'selected' : ''}>${isNatural(v) ? '★ ' : ''}${esc(v.name)}</option>`).join('')}
      </select>
      <button class="btn ghost small" data-try="${esc(lang)}" aria-label="Testar voz">▶ Testar</button></div>`;
  }).join('');
  const anyNatural = langs.some(l => voicesFor(l).some(isNatural));
  return `<div class="voice-box">${rows}
    ${anyNatural ? '<p class="voice-tip">★ = voz natural (soa mais humana).</p>'
      : '<p class="voice-tip">Seu navegador só tem vozes básicas. Para vozes bem mais naturais, abra o site no <b>Microsoft Edge</b> (vozes "Natural") ou no <b>Google Chrome</b>; no iPhone, baixe uma voz "Aprimorada" em Ajustes › Acessibilidade › Conteúdo Falado › Vozes.</p>'}
  </div>`;
}

/* ---------- gerenciar coleção ---------- */
function renderDeck() {
  const d = deckById(view.deckId); if (!d) return go('home');
  const cs = cardsOf(d.id).sort((a, b) => b.created - a.created);
  const q = (view.q || '').toLowerCase();
  const list = q ? cs.filter(c => (c.front + ' ' + c.back).toLowerCase().includes(q)) : cs;
  const mono = d.mono ? 'mono' : '';
  app.innerHTML = `
    <button class="back-link" data-nav="home">← Voltar</button>
    <div class="deck-head" style="--deck:${esc(d.color)}">
      <div class="emoji">${esc(d.emoji || '📚')}</div>
      <div class="grow"><h1>${esc(d.name)}</h1><div class="sub">${plural(cs.length, 'card', 'cards')}</div></div>
      <button class="icon-btn" id="edit-deck" title="Editar coleção" aria-label="Editar coleção">⚙</button>
    </div>
    <button class="btn wide big" id="start" ${cs.length ? '' : 'disabled'}>▶ Estudar</button>

    <form class="add-form" id="add-form" autocomplete="off">
      <div class="add-fields">
        <textarea id="af" class="${mono}" rows="1" placeholder="Frente (pergunta)"></textarea>
        <textarea id="ab" class="${mono}" rows="1" placeholder="Verso (resposta)"></textarea>
      </div>
      <div class="row">
        <span class="hint">Enter avança · Shift+Enter quebra linha</span><span class="spacer"></span>
        <button type="button" class="btn ghost small" id="bulk">Colar vários</button>
        <button type="submit" class="btn blue small">Adicionar</button>
      </div>
    </form>

    ${cs.length > 6 ? `<input class="search" id="q" placeholder="🔍 Buscar card…" value="${esc(view.q || '')}">` : ''}
    <div class="card-list">
      ${list.length ? list.map(c => `
        <div class="card-row" data-edit="${c.id}" tabindex="0">
          <div class="f ${mono}">${esc(c.front)}</div>
          <div class="b"><span class="${mono}">${esc(c.back)}</span><small class="when">${isNew(c) ? 'novo' : isDue(c) ? 'revisar agora' : 'próxima revisão ' + relTime(c.due)}</small></div>
          <button class="del" data-del="${c.id}" title="Excluir" aria-label="Excluir">✕</button>
        </div>`).join('') : `<div class="empty">${cs.length ? 'Nada encontrado.' : 'Nenhum card ainda. Escreva a frente e o verso acima.'}</div>`}
    </div>
  `;
  $('#edit-deck').onclick = () => editDeck(d);
  $('#start').onclick = () => go('setup', { deckIds: [d.id], back: view });
  $('#bulk').onclick = () => bulkAdd(d);

  const af = $('#af'), ab = $('#ab');
  const grow = t => { t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; };
  [af, ab].forEach(t => t.addEventListener('input', () => grow(t)));
  af.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ab.focus(); } };
  ab.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#add-form').requestSubmit(); } };
  $('#add-form').onsubmit = e => {
    e.preventDefault();
    const front = af.value.trim(), back = ab.value.trim();
    if (!front) return af.focus();
    if (!back) return ab.focus();
    db.cards.push(newCard(d.id, front, back)); save();
    view.focusAdd = true; renderDeck(); toast('Card adicionado');
  };
  if (view.focusAdd) { af.focus(); view.focusAdd = false; }

  const qi = $('#q'); if (qi) qi.oninput = () => { view.q = qi.value; const pos = qi.selectionStart; renderDeck(); const n = $('#q'); n.focus(); n.setSelectionRange(pos, pos); };
  app.querySelectorAll('[data-edit]').forEach(r => {
    const open = () => editCard(d, db.cards.find(c => c.id === r.dataset.edit));
    r.onclick = e => { if (!e.target.closest('[data-del]')) open(); };
    r.onkeydown = e => { if (e.key === 'Enter') open(); };
  });
  app.querySelectorAll('[data-del]').forEach(b => b.onclick = () => {
    const i = db.cards.findIndex(x => x.id === b.dataset.del); const [c] = db.cards.splice(i, 1); save(); renderDeck();
    undoToast('Card excluído', () => { db.cards.splice(i, 0, c); save(); renderDeck(); });
  });
}

function undoToast(msg, undo) {
  const t = $('#toast'); t.innerHTML = `${esc(msg)} <button class="undo">Desfazer</button>`; t.hidden = false;
  t.querySelector('.undo').onclick = () => { t.hidden = true; undo(); };
  clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, 4500);
}

function editDeck(d) {
  const isNew = !d;
  d = d || { id: uid(), name: '', emoji: '📚', color: COLORS[db.decks.length % COLORS.length], mono: false, langFront: 'pt-BR', langBack: 'pt-BR', created: Date.now() };
  let color = d.color;
  openModal(`
    <h3>${isNew ? 'Nova coleção' : 'Editar coleção'}</h3>
    <div class="deck-form">
      <input id="de" class="emoji-in" value="${esc(d.emoji)}" maxlength="4" aria-label="Emoji">
      <div class="field grow"><label>Nome</label><input id="dn" value="${esc(d.name)}" maxlength="60" placeholder="Ex.: Inglês, Capitais, JavaScript" autofocus></div>
    </div>
    <div class="field"><label>Cor</label><div class="swatches">${COLORS.map(c => `<button type="button" style="--c:${c}" data-c="${c}" class="${c === color ? 'on' : ''}" aria-label="Cor ${c}"></button>`).join('')}</div></div>
    <label class="check"><input type="checkbox" id="dm" ${d.mono ? 'checked' : ''}> Fonte de código (bom para programação)</label>
    ${canSpeak ? `<div class="lang-row">
      <div class="field"><label>Idioma da frente (voz)</label><select id="lf">${LANGS.map(([v, l]) => `<option value="${v}" ${d.langFront === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="field"><label>Idioma do verso (voz)</label><select id="lb">${LANGS.map(([v, l]) => `<option value="${v}" ${d.langBack === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    </div>` : ''}
    <div class="row end">
      ${isNew ? '' : '<button class="btn ghost danger" data-del>Excluir</button><span class="spacer"></span>'}
      <button class="btn ghost" data-x>Cancelar</button><button class="btn" data-ok>${isNew ? 'Criar' : 'Salvar'}</button>
    </div>`, m => {
      m.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { color = b.dataset.c; m.querySelectorAll('[data-c]').forEach(x => x.classList.toggle('on', x === b)); });
      m.querySelector('[data-x]').onclick = closeModal;
      const del = m.querySelector('[data-del]');
      if (del) del.onclick = () => confirmBox('Excluir coleção?', `"${d.name}" e seus ${cardsOf(d.id).length} cards serão apagados para sempre.`, 'Excluir tudo', () => {
        db.decks = db.decks.filter(x => x.id !== d.id); db.cards = db.cards.filter(c => c.deckId !== d.id); save(); go('home');
      });
      const ok = () => {
        const name = m.querySelector('#dn').value.trim();
        if (!name) { const i = m.querySelector('#dn'); i.classList.add('shake'); i.focus(); setTimeout(() => i.classList.remove('shake'), 400); return; }
        Object.assign(d, { name, emoji: m.querySelector('#de').value.trim() || '📚', color, mono: m.querySelector('#dm').checked });
        if (canSpeak) { d.langFront = m.querySelector('#lf').value; d.langBack = m.querySelector('#lb').value; }
        if (isNew) db.decks.push(d);
        save(); closeModal(); go('deck', { deckId: d.id, focusAdd: isNew });
      };
      m.querySelector('[data-ok]').onclick = ok;
      m.querySelector('#dn').onkeydown = e => { if (e.key === 'Enter') ok(); };
    });
}

function editCard(d, c) {
  const mono = d.mono ? 'mono' : '';
  openModal(`
    <h3>Editar card</h3>
    <div class="field"><label>Frente</label><textarea id="cf" class="${mono}" autofocus>${esc(c.front)}</textarea></div>
    <div class="field"><label>Verso</label><textarea id="cb" class="${mono}">${esc(c.back)}</textarea>
      <div class="help">Respostas alternativas para o modo Digitar: separe com <b>|</b> (ex.: <code>pilha | stack</code>)</div></div>
    <div class="row end"><button class="btn ghost" data-x>Cancelar</button><button class="btn" data-ok>Salvar</button></div>`, m => {
      m.querySelector('[data-x]').onclick = closeModal;
      const ok = () => {
        const front = m.querySelector('#cf').value.trim(), back = m.querySelector('#cb').value.trim();
        if (!front || !back) { toast('Preencha frente e verso.'); return; }
        Object.assign(c, { front, back }); save(); closeModal(); renderDeck();
      };
      m.querySelector('[data-ok]').onclick = ok;
      m.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) ok(); });
    });
}

function bulkAdd(d) {
  openModal(`
    <h3>Colar vários cards</h3>
    <div class="field"><label>Um card por linha</label>
      <textarea id="bt" style="min-height:200px" class="${d.mono ? 'mono' : ''}" placeholder="frente ; verso\nA ; Abelha\nB ; Bola" autofocus></textarea>
      <div class="help">Separe frente e verso com <b>;</b> ou TAB (colar direto do Excel/Planilhas funciona).</div></div>
    <div class="row end"><button class="btn ghost" data-x>Cancelar</button><button class="btn" data-ok>Adicionar</button></div>`, m => {
      m.querySelector('[data-x]').onclick = closeModal;
      m.querySelector('[data-ok]').onclick = () => {
        let n = 0;
        m.querySelector('#bt').value.split(/\r?\n/).forEach(line => {
          const i = line.includes('\t') ? line.indexOf('\t') : line.indexOf(';');
          if (i < 0) return;
          const front = line.slice(0, i).trim(), back = line.slice(i + 1).trim();
          if (front && back) { db.cards.push(newCard(d.id, front, back)); n++; }
        });
        save(); closeModal(); renderDeck(); toast(n ? `${plural(n, 'card adicionado', 'cards adicionados')}` : 'Nenhuma linha válida encontrada.');
      };
    });
}

/* ---------- backup ---------- */
$('#btn-backup').onclick = () => {
  openModal(`
    <h3>Backup</h3>
    <p class="sub">${sync.token ? 'Seus cards estão salvos na sua conta. Você também pode exportar uma cópia em arquivo.' : 'Seus cards ficam salvos só neste navegador. Exporte um arquivo para guardar uma cópia, ou entre numa conta para sincronizar.'}</p>
    <div class="row" style="margin-bottom:18px">
      <button class="btn blue" data-exp>Exportar</button>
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
            <div class="row end"><button class="btn ghost" data-x>Cancelar</button><button class="btn blue" data-merge>Juntar</button><button class="btn red" data-rep>Substituir tudo</button></div>`, m2 => {
              m2.querySelector('[data-x]').onclick = closeModal;
              m2.querySelector('[data-rep]').onclick = () => { const del = db.deleted, st = db.settings; db = normalizeDb({ ...data, settings: st }); db.deleted = { ...del, ...db.deleted }; save(); closeModal(); go('home'); toast('Backup restaurado'); };
              m2.querySelector('[data-merge]').onclick = () => {
                const ids = new Set(db.decks.map(d => d.id)), cids = new Set(db.cards.map(c => c.id));
                data.decks.forEach(d => { if (!ids.has(d.id)) db.decks.push(d); });
                data.cards.forEach(c => { if (!cids.has(c.id)) db.cards.push(c); });
                db = normalizeDb(db); save(); closeModal(); go('home'); toast('Importado');
              };
            });
        }).catch(() => toast('Arquivo inválido.'));
      };
      m.querySelector('[data-reset]').onclick = () => confirmBox('Apagar tudo?', sync.token ? 'Todas as coleções e cards serão apagados da sua conta e de todos os aparelhos. Exporte um backup antes se quiser guardar.' : 'Todas as coleções e cards serão apagados deste navegador. Exporte um backup antes se quiser guardar.', 'Apagar tudo', () => {
        db = normalizeDb({ decks: [], cards: [], deleted: db.deleted, settings: db.settings }); save(); go('home');
      });
    });
};

/* ---------- sessão de estudo (infinita) ---------- */
let S = null;

function startSession(deckIds) {
  const ids = db.cards.filter(c => deckIds.includes(c.deckId)).map(c => c.id);
  if (!ids.length) return toast('Sem cards para estudar.');
  S = {
    deckIds, from: view.name === 'setup' ? (view.back || { name: 'home' }) : view, step: 0,
    mode: db.settings.mode, dir: db.settings.dir,   // fixos durante toda a sessão
    right: 0, wrong: 0, combo: 0, best: 0,
    voice: canSpeak && db.settings.voice === 'on',
    recent: [], retry: [],         // retry: cards errados que voltam alguns cards depois
    missed: new Set(),             // errados nesta sessão
    ahead: false,                  // true quando não há nada vencido e estamos adiantando revisões
    cur: null, state: 'ask', typed: '', last: null
  };
  nextCard();
  go('study');
}
function sessionCards() { return db.cards.filter(c => S.deckIds.includes(c.deckId)); }

/* escolhe o próximo card:
   1) erros desta sessão voltam poucos cards depois;
   2) depois, cards vencidos (revisão) e novos, com peso maior para os que você mais erra;
   3) sem nada vencido, adianta as revisões mais próximas — a sessão nunca acaba. */
function weighted(list, wf) {
  const w = list.map(wf);
  let r = Math.random() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < list.length; i++) { r -= w[i]; if (r <= 0) return list[i]; }
  return list[list.length - 1];
}
function nextCard() {
  const pool = sessionCards();
  if (!pool.length) { S.cur = null; return; }
  S.step++;
  let card = null;
  const dueIdx = S.retry.findIndex(r => r.due <= S.step);
  if (dueIdx >= 0) { card = pool.find(c => c.id === S.retry[dueIdx].id); S.retry.splice(dueIdx, 1); }
  if (!card) {
    const avoid = new Set(S.recent.slice(-Math.min(Math.floor(pool.length / 2), 5)));
    const cand = pool.filter(c => !avoid.has(c.id) && !S.retry.some(r => r.id === c.id));
    const list = cand.length ? cand : pool;
    const now = Date.now();
    const due = list.filter(c => isDue(c, now));
    if (due.length) {
      S.ahead = false;
      card = weighted(due, c => isNew(c) ? 1.5 : 3 + c.mistake * 3);
    } else {
      S.ahead = true;
      const soon = [...list].sort((a, b) => a.due - b.due).slice(0, Math.max(3, Math.ceil(list.length / 4)));
      card = pick(soon);
    }
  }
  S.recent.push(card.id); if (S.recent.length > 20) S.recent.shift();
  const dir = S.dir === 'mix' ? (Math.random() < .5 ? 'front' : 'back') : S.dir;
  S.cur = { id: card.id, dir };
  S.state = 'ask'; S.typed = ''; S.last = null;
}

function endSession() {
  const s = S; S = null;
  if (canSpeak) speechSynthesis.cancel();
  if (s.right + s.wrong) toast(`Sessão encerrada · ✓ ${s.right}  ✗ ${s.wrong}`);
  go(s.from.name, s.from);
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
const curCard = () => S.cur && db.cards.find(c => c.id === S.cur.id);
const qa = (card, dir) => dir === 'front' ? [card.front, card.back] : [card.back, card.front];

function renderStudy() {
  if (!S) return go('home');
  let card = curCard();
  if (!card) { nextCard(); card = curCard(); }
  if (!card) { S = null; return go('home'); }
  const deck = deckById(card.deckId) || {};
  const [ask, ans] = qa(card, S.cur.dir);
  const mono = deck.mono ? 'mono' : '';
  const isLong = t => t.length > 80 || t.includes('\n');
  app.innerHTML = `
    <div class="study" style="--deck:${esc(deck.color || 'var(--blue)')}">
      <div class="study-top">
        <button class="close-x" id="quit" title="Sair (Esc)" aria-label="Sair">✕</button>
        <div class="study-title">${S.deckIds.length > 1 ? `🔀 ${S.deckIds.length === filledDecks().length ? 'Tudo misturado' : S.deckIds.length + ' coleções'}` : `${esc(deck.emoji || '')} ${esc(deck.name || '')}`}</div>
        <div class="score">
          <span class="s-ok" title="Acertos">✓ ${S.right}</span>
          <span class="s-bad" title="Erros">✗ ${S.wrong}</span>
          ${S.combo >= 3 ? `<span class="s-fire" title="Sequência">🔥 ${S.combo}</span>` : ''}
        </div>
      </div>
      ${S.deckIds.length > 1 || S.ahead ? `<div class="study-sub">
        ${S.deckIds.length > 1 ? `<span>${esc(deck.emoji || '')} ${esc(deck.name || '')}</span>` : ''}
        ${S.ahead ? '<span class="ahead">✓ Tudo em dia · adiantando revisões</span>' : ''}
      </div>` : ''}
      <div class="flash ${S.mode === 'flip' && S.state !== 'ask' ? 'flipped' : ''} ${S.mode === 'flip' ? 'tappable' : ''}" id="flash">
        <div class="flash-inner">
          <div class="face front">
            ${S.voice ? '<button class="speak" data-speak="q" title="Ouvir" aria-label="Ouvir a pergunta">🔊</button>' : ''}
            <div class="content ${mono} ${isLong(ask) ? 'long' : ''}">${esc(ask)}</div>
            ${S.mode === 'flip' ? '<span class="hint-tap">toque para ver a resposta</span>' : ''}</div>
          <div class="face back">
            ${S.voice && S.mode === 'flip' ? '<button class="speak" data-speak="a" title="Ouvir" aria-label="Ouvir a resposta">🔊</button>' : ''}
            <div class="content ${mono} ${isLong(ans) ? 'long' : ''}">${S.mode === 'flip' ? esc(ans) : ''}</div>
            ${S.mode === 'flip' ? '<span class="hint-tap">↺ toque para rever a pergunta</span>' : ''}</div>
        </div>
      </div>
      ${S.mode === 'type' ? `<textarea class="answer-input ${mono} ${S.state === 'wrong' ? 'is-bad' : S.state === 'right' ? 'is-ok' : ''}" id="inp" rows="1" placeholder="Digite a resposta…" ${S.state !== 'ask' ? 'readonly' : ''}>${esc(S.typed || '')}</textarea>` : ''}
      <div class="study-pad"></div>
    </div>
    <div class="footer ${S.state === 'right' && S.mode === 'type' ? 'ok' : S.state === 'wrong' && S.mode === 'type' ? 'bad' : ''}"><div class="footer-in">${footerHtml(ans, mono)}</div></div>
  `;
  const inner = $('.flash-inner'); const h = Math.max(...[...app.querySelectorAll('.face .content')].map(e => e.scrollHeight)) + 80;
  const base = Math.max(220, Math.min(window.innerHeight * 0.45, 420));
  inner.style.minHeight = Math.min(Math.max(base, h), 520) + 'px';

  $('#quit').onclick = endSession;
  if (S.mode === 'flip') $('#flash').onclick = () => S.state === 'ask' ? flip() : turnCard();
  const inp = $('#inp');
  if (inp && S.state === 'ask') {
    inp.focus();
    inp.oninput = () => { S.typed = inp.value; $('#verify').disabled = !inp.value.trim(); };
    inp.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (inp.value.trim()) verify(); } };
  }
  app.querySelectorAll('[data-speak]').forEach(b => b.onclick = e => { e.stopPropagation(); sayCurrent(b.dataset.speak); });
  bindActs();
  bindSwipe();
  // leitura automática: pergunta quando o card aparece, resposta quando é revelada
  if (S.voice) {
    if (S.state === 'ask' && S.spokenQ !== S.step) { S.spokenQ = S.step; sayCurrent('q'); }
    else if (S.mode === 'type' && S.state !== 'ask' && S.spokenA !== S.step) { S.spokenA = S.step; sayCurrent('a'); }
  }
}
/* fala a pergunta (q) ou a resposta (a) no idioma configurado na coleção */
function sayCurrent(which) {
  const card = curCard(); if (!card) return;
  const deck = deckById(card.deckId) || {};
  const [ask, ans] = qa(card, S.cur.dir);
  const qLang = S.cur.dir === 'front' ? deck.langFront : deck.langBack;
  const aLang = S.cur.dir === 'front' ? deck.langBack : deck.langFront;
  which === 'q' ? speak(ask, qLang) : speak(ans, aLang);
}
function bindActs() { app.querySelectorAll('[data-act]').forEach(b => b.onclick = () => actions[b.dataset.act]()); }

function footerHtml(ans, mono) {
  if (S.mode === 'flip') {
    if (S.state === 'ask') return `<button class="btn blue wide" data-act="flip">Mostrar resposta</button>`;
    return `<button class="btn red grow" data-act="wrong">✗ Errei</button><button class="btn grow" data-act="right">✓ Acertei</button>`;
  }
  if (S.state === 'ask') return `<button class="btn ghost" data-act="skip">Não sei</button><span class="spacer"></span><button class="btn" id="verify" data-act="verify" ${S.typed?.trim() ? '' : 'disabled'}>Verificar</button>`;
  if (S.state === 'right') return `<div class="feedback"><strong>${S.last === 'almost' ? 'Quase perfeito!' : pick(['Muito bem!', 'Isso aí!', 'Correto!', 'Mandou bem!'])}</strong>${S.last === 'almost' ? `<span class="${mono}">${esc(ans)}</span>` : ''}</div><button class="btn" data-act="next">Continuar</button>`;
  return `<div class="feedback"><strong>Resposta:</strong><span class="${mono}">${esc(ans)}</span></div>
    ${S.typed?.trim() ? '<button class="btn ghost small" data-act="override">Eu acertei</button>' : ''}<button class="btn red" data-act="next">Continuar</button>`;
}

function flip() {
  if (S.state !== 'ask') return;
  S.state = 'shown';
  $('#flash').classList.add('flipped');
  $('.footer-in').innerHTML = footerHtml(); bindActs();
  if (S.voice) sayCurrent('a');
}
/* depois de ver a resposta, a carta pode ser virada de volta quantas vezes quiser */
function turnCard() { if (S.state === 'shown') $('#flash').classList.toggle('flipped'); }
function verify() {
  const [, ans] = qa(curCard(), S.cur.dir);
  const r = check(S.typed || '', ans);
  S.last = r; grade(r !== 'wrong');
  renderStudy();
  if (r === 'wrong') $('#inp')?.classList.add('shake');
}

/* registra a resposta e agenda a próxima revisão do card */
function grade(ok) {
  const card = curCard();
  S.graded = { ok, prevMistake: card.mistake, prevBox: card.box, prevDue: card.due, wasMissed: S.missed.has(card.id) };
  if (ok) {
    card.stats.right++; card.mistake = Math.max(0, card.mistake - 1);
    // errou nesta sessão? só volta para a caixa 1 (10 min); senão sobe uma caixa
    card.box = S.missed.has(card.id) ? 1 : Math.min(card.box + 1, INTERVALS.length - 1);
    card.due = Date.now() + INTERVALS[card.box];
    S.right++; S.combo++; S.best = Math.max(S.best, S.combo);
    S.state = 'right';
  } else {
    card.stats.wrong++; card.mistake = Math.min(card.mistake + 1, 3); card.lastWrong = Date.now();
    card.box = 0; card.due = Date.now();
    S.missed.add(card.id);
    S.wrong++; S.combo = 0;
    const n = sessionCards().length;
    S.retry = S.retry.filter(r => r.id !== card.id);
    if (n > 1) S.retry.push({ id: card.id, due: S.step + Math.min(3, n - 1) + 1 });
    S.state = 'wrong';
  }
  save();
}
function advance(flash) {
  const f = $('#flash');
  if (flash && f) { f.classList.add(flash); setTimeout(() => { nextCard(); renderStudy(); }, 220); }
  else { nextCard(); renderStudy(); }
}
const actions = {
  flip,
  verify,
  skip() { S.typed = ''; S.last = 'wrong'; grade(false); renderStudy(); },
  next() { advance(); },
  right() { if (S.state !== 'shown') return; grade(true); advance('flash-ok'); },
  wrong() { if (S.state !== 'shown') return; grade(false); advance('flash-bad'); },
  override() {
    const card = curCard(), g = S.graded;
    card.stats.wrong--; card.mistake = g.prevMistake; card.box = g.prevBox; card.due = g.prevDue; S.wrong--;
    if (!g.wasMissed) S.missed.delete(card.id);
    S.retry = S.retry.filter(r => r.id !== card.id);
    S.state = 'ask'; grade(true); renderStudy();
  }
};

/* deslizar no celular: direita = acertei, esquerda = errei */
function bindSwipe() {
  const f = $('#flash'); if (!f || S.mode !== 'flip') return;
  let x0 = null, dx = 0;
  f.addEventListener('touchstart', e => { if (S.state === 'shown') { x0 = e.touches[0].clientX; dx = 0; f.style.transition = 'none'; } }, { passive: true });
  f.addEventListener('touchmove', e => {
    if (x0 === null) return; dx = e.touches[0].clientX - x0;
    f.style.transform = `translateX(${dx}px) rotate(${dx / 25}deg)`;
    f.classList.toggle('lean-ok', dx > 40); f.classList.toggle('lean-bad', dx < -40);
  }, { passive: true });
  f.addEventListener('touchend', () => {
    if (x0 === null) return; x0 = null; f.style.transition = ''; f.style.transform = '';
    f.classList.remove('lean-ok', 'lean-bad');
    if (dx > 80) actions.right(); else if (dx < -80) actions.wrong();
  });
}

document.addEventListener('keydown', e => {
  if (!$('#modal').hidden) { if (e.key === 'Escape') closeModal(); return; }
  if (view.name !== 'study' || !S) return;
  if (e.key === 'Escape') return endSession();
  const typing = !!e.target.matches?.('textarea:not([readonly]),input');
  if (S.mode === 'flip') {
    if (S.state === 'ask' && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); flip(); }
    else if (S.state === 'shown') {
      if (e.key === '1' || e.key === 'ArrowLeft') actions.wrong();
      if (e.key === ' ' || e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); turnCard(); }
      if (e.key === '2' || e.key === 'ArrowRight' || e.key === 'Enter') { e.preventDefault(); actions.right(); }
    }
  } else if (S.state !== 'ask' && e.key === 'Enter' && !typing) { e.preventDefault(); advance(); }
});

/* ---------- conta e sincronização ---------- */
const SYNC_KEY = 'ff-sync';
function loadSync() {
  try { return Object.assign({ token: '', email: '', version: 0, dirty: false, last: 0 }, JSON.parse(localStorage.getItem(SYNC_KEY) || '{}')); }
  catch (e) { return { token: '', email: '', version: 0, dirty: false, last: 0 }; }
}
var sync = loadSync();
function saveSync() { try { localStorage.setItem(SYNC_KEY, JSON.stringify(sync)); } catch (e) { /* ignora */ } }

let syncState = 'idle';      // idle | syncing | ok | offline | error
let syncBusy = false, syncAgain = false, syncTimer = null, changeSeq = 0;

function markDirty() {
  changeSeq++;
  if (!sync.token) return;
  sync.dirty = true; saveSync();
  clearTimeout(syncTimer); syncTimer = setTimeout(syncNow, 1500);
}

async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch('api/' + path, {
      method, cache: 'no-store',
      headers: { 'Content-Type': 'application/json', ...(sync.token ? { 'X-Auth-Token': sync.token } : {}) },
      body: body ? JSON.stringify(body) : undefined
    });
  } catch (e) { const err = new Error('Sem conexão com a internet.'); err.offline = true; throw err; }
  let j = {};
  try { j = await res.json(); } catch (e) { /* resposta vazia */ }
  if (!res.ok && res.status !== 409) {
    const err = new Error(j.error || `Erro ${res.status}`); err.status = res.status; throw err;
  }
  j.status = res.status;
  return j;
}

/* aplica a versão juntada; só redesenha a tela se algo mudou e se ninguém está digitando */
function applyMerged(m) {
  const before = JSON.stringify([db.decks, db.cards]);
  db.decks = m.decks; db.cards = m.cards; db.deleted = m.deleted;
  db = normalizeDb(db); takeSnap(); persist();
  if (before !== JSON.stringify([db.decks, db.cards])) {
    const typing = app.contains(document.activeElement) && document.activeElement.matches('input,textarea');
    if (view.name !== 'study' && !typing) render();
  }
}

async function syncNow() {
  if (!sync.token) return;
  if (syncBusy) { syncAgain = true; return; }
  syncBusy = true; setSyncState('syncing');
  try {
    for (let attempt = 0; attempt < 4; attempt++) {
      const r = await api('sync.php');
      // aparelho novo só com as coleções de exemplo intocadas: não mistura com a conta que já tem dados
      if (sync.dropSeed && r.data && r.data.decks.length) { db.decks = []; db.cards = []; takeSnap(); }
      sync.dropSeed = false;
      if (r.data) applyMerged(mergeData(db, r.data));
      if (!sync.dirty && r.data) { sync.version = r.version; break; }
      const seq = changeSeq;
      const p = await api('sync.php', { method: 'POST', body: { baseVersion: r.version, data: { decks: db.decks, cards: db.cards, deleted: db.deleted } } });
      if (p.status === 409) continue;   // alguém salvou antes: busca de novo, junta e tenta outra vez
      sync.version = p.version;
      if (seq === changeSeq) sync.dirty = false;
      break;
    }
    sync.last = Date.now(); saveSync();
    setSyncState('ok');
  } catch (e) {
    if (e.status === 401) { sessionExpired(); }
    else setSyncState(e.offline ? 'offline' : 'error', e.message);
  } finally {
    syncBusy = false;
    if (syncAgain) { syncAgain = false; setTimeout(syncNow, 300); }
  }
}

function sessionExpired() {
  sync.token = ''; sync.version = 0; sync.dirty = true; saveSync();
  setSyncState('idle');
  authMode = 'login'; view = { name: 'home', email: sync.email };
  closeModal(); render();
  toast('Sua sessão expirou. Entre de novo.');
}

let syncMsg = '';
function setSyncState(s, msg = '') {
  syncState = s; syncMsg = msg;
  const b = $('#btn-account'); if (!b) return;
  const labels = { idle: 'Entrar', syncing: 'Sincronizando…', ok: 'Sincronizado', offline: 'Sem internet — salvo neste aparelho', error: 'Erro ao sincronizar' };
  b.dataset.state = sync.token ? s : 'out';
  b.title = sync.token ? `${sync.email} · ${labels[s] || ''}` : 'Entrar para sincronizar entre aparelhos';
  b.querySelector('.acc-label').textContent = sync.token ? '' : 'Entrar';
  if (!$('#modal').hidden && $('#acc-status')) $('#acc-status').innerHTML = statusHtml();
}
function statusHtml() {
  const t = { idle: '', syncing: '↻ Sincronizando…', ok: `✓ Sincronizado${sync.last ? ' · ' + new Date(sync.last).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : ''}`, offline: '● Sem internet. Suas alterações ficam salvas aqui e sobem quando a conexão voltar.', error: '⚠ ' + esc(syncMsg || 'Erro ao sincronizar.') };
  return `<span class="st-${syncState}">${t[syncState] || ''}</span>`;
}

function accountModal() {
  if (sync.token) {
    openModal(`
      <h3>Sua conta</h3>
      <div class="acc-card"><span class="acc-avatar">${esc(sync.email[0] || '?').toUpperCase()}</span><div class="grow"><b>${esc(sync.email)}</b><div id="acc-status" class="acc-status">${statusHtml()}</div></div></div>
      <p class="sub">Suas coleções ficam salvas na nuvem e sincronizam entre todos os aparelhos onde você entrar com esta conta.</p>
      <div class="row" style="justify-content:space-between">
        <button class="btn ghost danger small" data-del-acc>Excluir conta</button>
        <span class="row"><button class="btn ghost" data-out>Sair</button><button class="btn blue" data-sync>Sincronizar agora</button></span>
      </div>`, m => {
        m.querySelector('[data-sync]').onclick = () => syncNow();
        m.querySelector('[data-out]').onclick = () => confirmBox('Sair da conta?', 'Suas coleções continuam salvas na conta. Neste navegador elas serão removidas até você entrar de novo.', 'Sair', logout);
        m.querySelector('[data-del-acc]').onclick = deleteAccountModal;
      });
    return;
  }
  render();
}

/* tela de login / cadastro (primeira tela do site) */
let authMode = 'login';
function renderAuth() {
  const m = authMode;
  const local = db.cards.some(c => c.updated);   // cards criados neste navegador antes de existir conta
  app.innerHTML = `
    <div class="auth pop">
      <div class="auth-hero">
        <div class="auth-logo"><i></i><i></i></div>
        <h1>Flash<b>Cards</b></h1>
        <p>Crie suas coleções, estude no seu ritmo e continue de qualquer aparelho.</p>
      </div>
      <div class="auth-card">
        <div class="auth-tabs" role="tablist">
          <button role="tab" aria-selected="${m === 'login'}" class="${m === 'login' ? 'on' : ''}" data-mode="login">Entrar</button>
          <button role="tab" aria-selected="${m === 'register'}" class="${m === 'register' ? 'on' : ''}" data-mode="register">Criar conta</button>
        </div>
        <form id="acc-form" autocomplete="on">
          <div class="field"><label for="acc-email">E-mail</label><input id="acc-email" type="email" autocomplete="email" inputmode="email" required value="${esc(view.email || '')}"></div>
          <div class="field"><label for="acc-pass">Senha</label>
            <div class="pass-wrap"><input id="acc-pass" type="password" autocomplete="${m === 'login' ? 'current-password' : 'new-password'}" minlength="${m === 'login' ? 1 : 8}" required>
            <button type="button" class="pass-eye" id="pass-eye" aria-label="Mostrar senha" title="Mostrar senha">👁</button></div>
            ${m === 'register' ? '<div class="help">Mínimo de 8 caracteres. Guarde bem: ainda não há recuperação de senha por e-mail.</div>' : ''}</div>
          <div class="acc-error" id="acc-err" hidden></div>
          <button class="btn wide big" type="submit" id="acc-go">${m === 'login' ? 'Entrar' : 'Criar conta'}</button>
        </form>
        ${local ? '<p class="auth-note">Os cards que você criou neste navegador serão enviados para a sua conta.</p>' : ''}
      </div>
    </div>`;
  app.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => {
    view.email = $('#acc-email').value; authMode = b.dataset.mode; renderAuth(); $('#acc-email').value ? $('#acc-pass').focus() : $('#acc-email').focus();
  });
  $('#pass-eye').onclick = () => { const p = $('#acc-pass'); p.type = p.type === 'password' ? 'text' : 'password'; p.focus(); };
  const em = $('#acc-email'); if (!em.value && matchMedia('(min-width: 700px)').matches) em.focus();
  $('#acc-form').onsubmit = async e => {
    e.preventDefault();
    const btn = $('#acc-go'), err = $('#acc-err');
    btn.disabled = true; btn.textContent = m === 'login' ? 'Entrando…' : 'Criando conta…'; err.hidden = true;
    try {
      const r = await api('auth.php?action=' + m, { method: 'POST', body: { email: em.value, password: $('#acc-pass').value } });
      const pristine = [...db.decks, ...db.cards].every(i => !i.updated);
      sync = { token: r.token, email: r.email, version: 0, dirty: true, last: 0, dropSeed: pristine }; saveSync();
      view = { name: 'home' };
      setSyncState('syncing');
      await syncNow();
      render();
      toast(m === 'login' ? 'Bem-vindo de volta!' : 'Conta criada!');
    } catch (ex) {
      err.textContent = ex.message; err.hidden = false; btn.disabled = false; btn.textContent = m === 'login' ? 'Entrar' : 'Criar conta';
    }
  };
}

async function logout() {
  if (sync.dirty) { try { await syncNow(); } catch (e) { /* ignora */ } }
  if (sync.dirty && !confirm('Algumas alterações ainda não foram enviadas (sem internet). Sair mesmo assim e perdê-las?')) return;
  api('auth.php?action=logout', { method: 'POST' }).catch(() => {});
  sync = { token: '', email: '', version: 0, dirty: false, last: 0 }; saveSync();
  const st = db.settings;
  db = seed(); db.settings = st; takeSnap(); persist();
  setSyncState('idle'); go('home'); toast('Você saiu da conta.');
}

function deleteAccountModal() {
  openModal(`
    <h3>Excluir conta</h3>
    <p>Isso apaga sua conta e <b>todas as coleções salvas nela</b>, para sempre. Os cards deste navegador também serão removidos.</p>
    <div class="field"><label for="del-pass">Confirme sua senha</label><input id="del-pass" type="password" autocomplete="current-password" autofocus></div>
    <div class="acc-error" id="del-err" hidden></div>
    <div class="row end"><button class="btn ghost" data-x>Cancelar</button><button class="btn red" data-ok>Excluir conta</button></div>`, m => {
      m.querySelector('[data-x]').onclick = closeModal;
      m.querySelector('[data-ok]').onclick = async () => {
        try {
          await api('auth.php?action=delete', { method: 'POST', body: { password: m.querySelector('#del-pass').value } });
          sync = { token: '', email: '', version: 0, dirty: false, last: 0 }; saveSync();
          const st = db.settings; db = seed(); db.settings = st; takeSnap(); persist();
          closeModal(); setSyncState('idle'); go('home'); toast('Conta excluída.');
        } catch (ex) { const e = m.querySelector('#del-err'); e.textContent = ex.message; e.hidden = false; }
      };
    });
}

$('#btn-account').onclick = accountModal;
window.addEventListener('online', () => syncNow());
document.addEventListener('visibilitychange', () => { if (sync.token && (document.visibilityState === 'visible' || sync.dirty)) syncNow(); });
setInterval(() => { if (sync.token && document.visibilityState === 'visible') syncNow(); }, 60e3);

takeSnap();
setSyncState('idle');
render();
if (sync.token) syncNow();
})();
