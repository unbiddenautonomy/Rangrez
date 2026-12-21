// Rangrez client. Vanilla JS; talks to the server over one WebSocket.
const COLOR_NAMES = { R: 'Crimson', Y: 'Amber', G: 'Jade', B: 'Cobalt', P: 'Violet', S: 'Smoke', W: 'Rare', O: 'Ustad' };
// Ustad dice: a rule glyph plus arrows (directions up/right/down/left, turned by rot).
const USTAD_GLYPH = { pairC: '◉', pairV: '⚌', bendC: '◉', bendV: '⚌', spread: '≠', prism: '✺' };
const USTAD_DIRS = { pairC: [1, 3], pairV: [1, 3], bendC: [0, 1], bendV: [0, 1], spread: [1, 2, 3], prism: [0, 1, 2, 3] };
const PIPS = { 1: [4], 2: [2, 6], 3: [2, 4, 6], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
const $app = document.getElementById('app');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let ws, S = null, code = null, isHost = false;
let ui = { die: null, tool: null, from: null, trackDie: null, keep: new Set(), resSel: new Set(), insp: null };
let ME = null, myGames = [], clockSkew = 0; // logged-in user or guest, their games, server-minus-local clock
let signingIn = false; // a guest opened the log-in form
const api = async (path, method = 'GET', body) => {
  const r = await fetch(path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  return { ok: r.ok, status: r.status, data: await r.json().catch(() => ({})) };
};
async function loadMe() {
  const r = await api('/api/me');
  ME = r.ok ? r.data.user : null; myGames = r.ok ? r.data.games : [];
}

// One WebSocket per room: /ws/<CODE>. `first` is the message to send once it opens.
let wantRoom = null, firstMsg = null;
function connect(roomCode, first) {
  if (ws) { ws.onclose = null; try { ws.close(); } catch {} ws = null; }
  wantRoom = roomCode; firstMsg = first;
  if (!roomCode) return render();
  const sock = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws/' + roomCode);
  ws = sock;
  sock.onopen = () => { sock.send(JSON.stringify(firstMsg || { t: 'resume' })); firstMsg = null; };
  sock.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.t === 'joined') history.replaceState(null, '', '/' + m.code);
    else if (m.t === 'state') { const prevTurn = S && `${S.round}-${S.turn}`; S = m.state; code = m.code; isHost = m.host; clockSkew = S.now - Date.now(); if (prevTurn !== `${S.round}-${S.turn}`) resetUi(); render(); }
    else if (m.t === 'error') { toast(m.message); if (!S) leaveRoom(); }
    else if (m.t === 'resumeFailed') { const c = m.code; leaveRoom(); if (m.open) { joinCode = c; toast(`Room ${c} is open: press Join to take a seat`); render(); } else toast(`No game with code ${c} for you`); }
    else if (m.t === 'left') leaveRoom();
  };
  sock.onclose = () => { if (ws !== sock || !wantRoom) return; if (!S) { leaveRoom(); return toast('Could not open that room. Please try again.'); } toast('Connection lost, reconnecting…'); setTimeout(() => { if (ws === sock && wantRoom) connect(wantRoom); }, 1500); };
}
// Back to the home screen. Your seat in the game is kept; open it again from My games.
let joinCode = '';
async function leaveRoom() {
  seenPool = null; seenWin = null; anims.clear(); S = null; code = null; wantRoom = null;
  if (ws) { ws.onclose = null; try { ws.close(); } catch {} ws = null; }
  history.replaceState(null, '', '/');
  await loadMe(); render();
}
async function createRoom() {
  for (let i = 0; i < 5; i++) {
    const { code: c } = await fetch('/api/new-room').then((r) => r.json());
    const ok = await new Promise((res) => {
      connect(c, { t: 'create' });
      const sock = ws, prev = sock.onmessage;
      sock.onmessage = (e) => { const m = JSON.parse(e.data); prev(e); if (m.t === 'joined') { sock.onmessage = prev; res(true); } else if (m.t === 'error') { res(false); } };
    });
    if (ok) return;
  }
}
const send = (m) => ws && ws.readyState === 1 && ws.send(JSON.stringify(m));
const act = (action) => send({ t: 'act', action });
function resetUi() { ui = { die: null, tool: null, from: null, trackDie: null, keep: new Set(), resSel: new Set(), insp: null }; }
function toast(msg) { const t = document.getElementById('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 2600); }

function dieHtml(d, attrs = '', cls = '') {
  if (d.broken) return `<div class="die broken ${cls}" ${attrs} title="Broken square">✕</div>`;
  if (d.sym) return `<div class="die d-O ustad ${cls}" ${attrs} title="Ustad die">${USTAD_DIRS[d.sym].map((k) => `<b class="arr a${(k + (d.rot || 0)) % 4}"></b>`).join('')}<span class="uglyph">${USTAD_GLYPH[d.sym]}</span></div>`;
  const on = PIPS[d.value];
  return `<div class="die d-${d.color} ${cls}" data-v="${d.value}" ${attrs} title="${COLOR_NAMES[d.color]} ${d.value}">${[...Array(9)].map((_, i) => `<i class="${on.includes(i) ? 'on' : ''}"></i>`).join('')}</div>`;
}
function windowHtml(pattern, win, opts = {}) {
  let h = `<div class="window ${opts.small ? 'small' : ''} ${opts.cls || ''}">`;
  for (let i = 0; i < 20; i++) {
    const req = pattern.rows[Math.floor(i / 5)][i % 5];
    const cls = req === '.' ? '' : /[1-6]/.test(req) ? 'v' : 'c-' + req;
    const d = win && win[i];
    const click = opts.clickable && opts.clickable(i, d);
    const risk = opts.risk && opts.risk.has(i);
    const focal = opts.focal && opts.focal.includes(i);
    const app = opts.app && opts.app.includes(i) && !(opts.appDone || []).includes(i);
    const um = opts.ustadMet && opts.ustadMet[i] !== null && opts.ustadMet[i] !== undefined ? (opts.ustadMet[i] ? 'umet' : 'unmet') : '';
    h += `<div class="cell ${cls} ${focal ? 'focal' : ''} ${app ? 'appsq' : ''} ${um} ${click ? 'clickable' : ''} ${risk ? 'risk' : ''} ${opts.from === i ? 'from' : ''}" ${click ? `data-cell="${i}"` : ''} ${opts.mine ? `data-idx="${i}"` : ''}>`;
    if (d) h += dieHtml(d, opts.mine && opts.movable ? `data-wdie="${i}"` : '');
    else if (/[1-6]/.test(req)) h += dieHtml({ color: 'X', value: +req });
    h += '</div>';
  }
  return h + '</div>';
}
const dots = (n) => '●'.repeat(n);
const pts = (n) => (Math.abs(n) === 1 ? 'pt' : 'pts');

// ---------- Pattern editor ----------
let editing = null;
const EDIT_CYCLE = ['.', 'R', 'Y', 'G', 'B', 'P', '1', '2', '3', '4', '5', '6'];
const blank = () => ({ name: '', difficulty: 4, rows: ['.....', '.....', '.....', '.....'] });
async function openEditor() {
  const r = await fetch('/api/patterns').then((x) => x.json());
  editing = { list: r.custom, builtin: r.builtin, cur: blank(), brush: 'R' };
  renderEditor();
}
async function savePatterns(body) {
  const r = await fetch('/api/patterns', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((x) => x.json());
  if (r.error) return toast(r.error);
  editing.list = r.custom; editing.cur = blank(); toast('Saved'); renderEditor();
}
function renderEditor() {
  const E = editing, cur = E.cur;
  const brushHtml = EDIT_CYCLE.map((b) => `<div class="cell ${b === '.' ? '' : /[1-6]/.test(b) ? 'v' : 'c-' + b} clickable ${E.brush === b ? 'from' : ''}" data-brush="${b}" style="--cell:40px">${/[1-6]/.test(b) ? dieHtml({ color: 'X', value: +b }) : b === '.' ? '<span class="muted">open</span>' : ''}</div>`).join('');
  $app.innerHTML = `<div class="stack">
  <div class="panel">
    <h2>${cur.id ? 'Edit' : 'New'} window pattern</h2>
    <p class="muted">Pick a brush, then click squares to paint them. Clicking a square that already has the brush clears it.</p>
    <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">${brushHtml}</div>
    ${windowHtml(cur, null, { clickable: () => true })}
    <div class="row" style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap">
      <input id="pname" placeholder="Pattern name" maxlength="40" value="${esc(cur.name)}">
      <select id="pdiff">${[3, 4, 5, 6].map((d) => `<option ${+cur.difficulty === d ? 'selected' : ''}>${d}</option>`).join('')}</select>
      <button class="primary" id="psave">Save pattern</button>
      ${cur.id ? '<button id="pnew">New blank</button>' : ''}
    </div>
    <p class="legend">Difficulty is also the number of favor tokens the player gets.</p>
  </div>
  <div class="panel">
    <h2>My custom patterns (${E.list.length})</h2>
    <div class="patterns">${E.list.map((p) => `<div class="pchoice" style="cursor:default">${windowHtml(p, null, { small: true })}<div class="pn">${esc(p.name)}</div><div class="dots">${dots(p.difficulty)}</div>
      <button data-edit="${p.id}">Edit</button> <button data-del="${p.id}">Delete</button></div>`).join('') || '<span class="muted">None yet.</span>'}</div>
    <h3 style="margin-top:14px">Import / export JSON</h3>
    <p class="muted">Format: a list of {"name", "difficulty" 3-6, "rows": 4 strings of 5 characters}. Use . for open, R Y G B P for colors, 1-6 for values.</p>
    <textarea id="pjson" rows="6" style="width:100%;font-family:monospace;font-size:13px" placeholder='[{"name":"My Window","difficulty":4,"rows":["R...3",".G.4.","..B..","1...Y"]}]'></textarea>
    <p><button id="pimport">Import</button> <button id="pexport">Export mine</button> <button id="pback">Back</button></p>
  </div></div>`;
  const q = (sel, fn) => $app.querySelectorAll(sel).forEach((el) => (el.onclick = () => fn(el)));
  const keep = () => { cur.name = document.getElementById('pname').value; cur.difficulty = +document.getElementById('pdiff').value; };
  q('[data-brush]', (el) => { keep(); E.brush = el.dataset.brush; renderEditor(); });
  q('[data-cell]', (el) => {
    keep(); const i = +el.dataset.cell, r = Math.floor(i / 5), c = i % 5, row = cur.rows[r].split('');
    row[c] = row[c] === E.brush ? '.' : E.brush; cur.rows = cur.rows.map((x, k) => (k === r ? row.join('') : x)); renderEditor();
  });
  q('#psave', () => { keep(); savePatterns(cur); });
  q('#pnew', () => { E.cur = blank(); renderEditor(); });
  q('[data-edit]', (el) => { E.cur = JSON.parse(JSON.stringify(E.list.find((p) => p.id === el.dataset.edit))); renderEditor(); });
  q('[data-del]', async (el) => { const r = await fetch('/api/patterns/' + el.dataset.del, { method: 'DELETE' }).then((x) => x.json()); E.list = r.custom; renderEditor(); });
  q('#pimport', () => { try { savePatterns(JSON.parse(document.getElementById('pjson').value)); } catch { toast('That is not valid JSON'); } });
  q('#pexport', () => { document.getElementById('pjson').value = JSON.stringify(E.list.map(({ name, difficulty, rows }) => ({ name, difficulty, rows })), null, 1); });
  q('#pback', () => { editing = null; render(); });
}

// ---------- Window gallery ----------
let gallery = null;
async function openGallery() {
  const r = await fetch('/api/patterns').then((x) => x.json());
  gallery = { builtin: r.builtin, reference: r.reference || [], custom: r.custom };
  render();
}
function renderGallery() {
  const G = gallery, tiers = [3, 4, 5, 6];
  const group = (list) => tiers.map((d) => {
    const ps = list.filter((p) => p.difficulty === d);
    return ps.length ? `<h3 style="margin-top:16px">Difficulty ${d} <span class="dots">${dots(d)}</span> <span class="muted">${ps.length} windows</span></h3>
      <div class="gallery">${ps.map((p) => `<div class="gcard">${windowHtml(p, null, { small: true })}<div class="pn">${esc(p.name)}</div></div>`).join('')}</div>` : '';
  }).join('');
  $app.innerHTML = `<div class="panel">
    <h2>Window gallery</h2>
    <p class="muted">Each game deals every player one window from each difficulty. Harder windows have more color and number squares and give more favor tokens. Tinted squares need that color, faded dice need that number.</p>
    <p><button id="gback">Back</button></p>
    ${group(G.builtin)}
    ${G.custom.length ? `<h2 style="margin-top:24px">Your custom windows</h2>${group(G.custom)}` : ''}
    ${G.reference.length ? `<h2 style="margin-top:24px">Reference windows <span class="muted">(temporary, for playtesting)</span></h2>${group(G.reference)}` : ''}
  </div>`;
  document.getElementById('gback').onclick = () => { gallery = null; render(); };
}

function render() {
  if (gallery && !S) return renderGallery();
  if (editing && !S) return renderEditor();
  document.getElementById('roomInfo').innerHTML = (code ? `<span class="muted">Room</span> <span class="code">${code}</span> <button id="copy">Copy link</button> <button id="home">My games</button>` : '')
    + (ME && !code ? (ME.guest ? `<span class="muted">${esc(ME.name)} (guest)</span> ${signingIn ? '' : '<button id="signin">Log in</button>'}` : `<span class="muted">${esc(ME.name)}</span> <button id="logout">Log out</button>`) : '');
  const c = document.getElementById('copy'); if (c) c.onclick = () => { navigator.clipboard?.writeText(location.origin + '/' + code); toast('Link copied'); };
  const h = document.getElementById('home'); if (h) h.onclick = () => leaveRoom();
  const lo = document.getElementById('logout'); if (lo) lo.onclick = async () => { await api('/api/logout', 'POST'); await loadMe(); render(); };
  const si = document.getElementById('signin'); if (si) si.onclick = () => { signingIn = true; render(); };
  if (!ME || (ME.guest && signingIn && !S)) return renderAuth();
  if (!S) return renderHome();
  ({ lobby: renderLobby, choosing: renderChoosing, playing: renderGame, ended: renderEnd })[S.phase]();
}

function renderAuth() {
  const upgrading = !!(ME && ME.guest);
  $app.innerHTML = `<div class="home panel">
    <h2>${upgrading ? 'Keep your games' : 'Draft dice. Build a window.'}</h2>
    <p class="muted">${upgrading ? 'Log in or create an account and your games come with you. Then you can pick them up from any device.' : 'A dice-drafting game for 1 to 6 players, with friends or bots. Log in so you can leave a game and continue it later, even days later, from any device.'}</p>
    <input id="uname" placeholder="Name" maxlength="20" autocomplete="username" value="${upgrading ? esc(ME.name) : ''}">
    <input id="upass" type="password" placeholder="Password (6+ characters)" autocomplete="current-password">
    <div class="row"><button class="primary" id="login" style="flex:1">Log in</button><button id="register" style="flex:1">Create account</button></div>
    ${upgrading ? '<button id="back">Back</button>' : `<div class="or muted">or</div>
    <button id="guest">Play as a guest</button>
    <p class="muted guestnote">No password needed, just a name. Your games are kept in this browser only, so they won't show on other devices and are lost if you clear your browsing data. You can log in later and keep them.</p>`}
    <button id="gallery">Browse the windows</button>
  </div>`;
  const done = async () => { signingIn = false; await loadMe(); const c = urlCode(); if (c) connect(c); else render(); };
  const go = async (path) => {
    const r = await api(path, 'POST', { name: document.getElementById('uname').value, password: document.getElementById('upass').value });
    if (!r.ok) return toast(r.data.error || 'Something went wrong');
    if (upgrading) toast('Logged in. Your games are now on your account');
    done();
  };
  const guest = async () => {
    const r = await api('/api/guest', 'POST', { name: document.getElementById('uname').value });
    if (!r.ok) return toast(r.data.error || 'Something went wrong');
    done();
  };
  document.getElementById('login').onclick = () => go('/api/login');
  document.getElementById('register').onclick = () => go('/api/register');
  document.getElementById('upass').onkeydown = (e) => { if (e.key === 'Enter') go('/api/login'); };
  const g = document.getElementById('guest'); if (g) g.onclick = guest;
  const b = document.getElementById('back'); if (b) b.onclick = () => { signingIn = false; render(); };
  document.getElementById('gallery').onclick = () => openGallery();
}

const urlCode = () => { const c = location.pathname.slice(1).toUpperCase(); return /^[A-Z]{4}$/.test(c) ? c : null; };
function gameLine(g) {
  const yours = g.phase === 'playing' && g.turnUserId === ME.id;
  const status = g.phase === 'lobby' ? 'Waiting room' : g.phase === 'choosing' ? 'Choosing windows' : g.phase === 'ended' ? `Finished · ${esc(g.winner)}` : yours ? '<b class="yourturn">Your turn</b>' : `Round ${g.round}/10 · ${esc(g.turnName)}'s turn`;
  const when = new Date(g.updated).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  return `<div class="gameline ${yours ? 'mine' : ''}"><div><span class="code" style="font-size:16px">${g.code}</span> ${g.mode === 'timed' ? '⏱' : ''} <span>${status}</span>
    <div class="muted">${g.players.map(esc).join(', ')} · ${when}</div></div>
    <div><button class="primary" data-open="${g.code}">${g.phase === 'ended' ? 'View' : 'Open'}</button> <button data-forget="${g.code}" title="Remove from my list">✕</button></div></div>`;
}
function renderHome() {
  const c0 = joinCode || ''; joinCode = '';
  $app.innerHTML = `<div class="home panel">
    <h2>Hi ${esc(ME.name)}</h2>
    ${ME.guest ? '<p class="muted guestnote">You\'re playing as a guest, so your games are kept in this browser only. <a href="#" id="keep">Log in or create an account</a> to keep them and play from any device.</p>' : ''}
    <button class="primary" id="create">Create a room</button>
    <div class="row"><input id="code" placeholder="Room code" maxlength="4" value="${c0}"><button id="join">Join</button></div>
    <h3 style="margin-top:8px">My games${ME.guest ? ' <span class="muted">(this browser)</span>' : ''}</h3>
    <div class="games">${myGames.map(gameLine).join('') || '<span class="muted">No games yet. Games you join show up here, so you can pick them up again any time.</span>'}</div>
    <button id="gallery">Browse the windows</button>
    <button id="editor">Pattern editor (add your own windows)</button>
  </div>`;
  document.getElementById('editor').onclick = () => openEditor();
  document.getElementById('gallery').onclick = () => openGallery();
  const k = document.getElementById('keep'); if (k) k.onclick = (e) => { e.preventDefault(); signingIn = true; render(); };
  document.getElementById('create').onclick = () => createRoom();
  document.getElementById('join').onclick = () => { const c = document.getElementById('code').value.toUpperCase().trim(); if (!/^[A-Z]{4}$/.test(c)) return toast('Room codes are 4 letters'); connect(c, { t: 'join' }); };
  $app.querySelectorAll('[data-open]').forEach((el) => (el.onclick = () => connect(el.dataset.open)));
  $app.querySelectorAll('[data-forget]').forEach((el) => (el.onclick = async () => { const r = await api('/api/games/' + el.dataset.forget, 'DELETE'); if (r.ok) { myGames = r.data.games; render(); } }));
}
function renderLobby() {
  $app.innerHTML = `<div class="home panel">
    <h2>Waiting room</h2>
    <p class="muted">Share the code <span class="code">${code}</span> or the link. Players on any device can join until the host starts, with an account or as a guest.</p>
    <ul class="players">${S.players.map((p, i) => `<li>${esc(p.name)} ${i === 0 ? '<span class="muted">(host)</span>' : ''} ${p.bot ? '<span class="muted">bot</span>' : ''} ${p.connected ? '' : '<span class="off">offline</span>'} ${isHost && p.bot ? `<button data-rmbot="${i}">Remove</button>` : ''}</li>`).join('')}</ul>
    ${S.players.length === 6 ? '<p class="why">With 6 players, tick Focal points or Rare glass: there are only 5 secret colors.</p>' : ''}
    ${isHost && S.players.length < 6 ? `<p>Add a bot: <button data-addbot="easy">Easy</button> <button data-addbot="medium">Medium</button> <button data-addbot="hard">Hard</button> <button data-addbot="expert">Expert</button></p><p class="muted">Play solo against bots, or fill empty seats while friends join.</p>` : ''}
    <div class="modes"><h3>Game modes <span class="muted">${isHost ? '(mix any you like)' : '(the host picks)'}</span></h3>
    ${S.modules.map((m) => `<label class="mode ${m.disabled ? 'unavail' : ''}" ${m.disabled ? `title="${esc(m.disabled)}"` : ''}>
      <input type="checkbox" data-module="${m.id}" ${m.checked && !m.disabled ? 'checked' : ''} ${!isHost || m.disabled ? 'disabled' : ''}>
      <span><b>${esc(m.name)}</b><span class="mtext">${esc(m.text)}</span>${m.disabled ? `<span class="why">Unavailable: ${esc(m.disabled)}</span>` : ''}</span></label>`).join('')}</div>
    ${S.modules.some((m) => m.id === 'oldMaster' && m.checked && !m.disabled) ? `<p>Old Master difficulty: ${isHost ? `<select id="soloTools">${[1, 2, 3, 4, 5].map((n) => `<option value="${n}" ${S.soloTools === n ? 'selected' : ''}>${n} tool${n > 1 ? 's' : ''}${n === 1 ? ' (hardest)' : n === 5 ? ' (easiest)' : ''}</option>`).join('')}</select>` : `<b>${S.soloTools} tools</b>`}</p>` : ''}
    <p>Turn timer: ${isHost ? `<select id="mode"><option value="untimed" ${S.mode === 'untimed' ? 'selected' : ''}>No timer (play over days)</option><option value="timed" ${S.mode === 'timed' ? 'selected' : ''}>2 minutes per turn</option></select>` : `<b>${S.mode === 'timed' ? '2 minutes per turn' : 'No timer'}</b>`}</p>
    <p>Window patterns: ${isHost ? `<select id="pset">${[['original', 'Rangrez originals'], ['custom', 'My custom patterns'], ['both', 'Both'], ...(S.referenceAvailable ? [['reference', 'Reference windows (temporary)']] : [])].map(([v, l]) => `<option value="${v}" ${S.patternSet === v ? 'selected' : ''}>${l}</option>`).join('')}</select>` : `<b>${{ original: 'Rangrez originals', custom: 'Custom patterns', both: 'Originals + custom', reference: 'Reference windows (temporary)' }[S.patternSet]}</b>`}</p>
    ${isHost ? `<button class="primary" id="start">Start game (${S.players.length} player${S.players.length > 1 ? 's' : ''})</button>` : '<p class="muted">Waiting for the host to start…</p>'}
    <button id="leave">Leave room</button>
  </div>`;
  if (isHost) {
    document.getElementById('start').onclick = () => send({ t: 'start' });
    document.getElementById('pset').onchange = (e) => send({ t: 'options', patternSet: e.target.value });
    document.getElementById('mode').onchange = (e) => send({ t: 'options', mode: e.target.value });
    const st = document.getElementById('soloTools'); if (st) st.onchange = (e) => send({ t: 'options', soloTools: +e.target.value });
    $app.querySelectorAll('[data-module]').forEach((el) => (el.onchange = () => send({ t: 'options', modules: { [el.dataset.module]: el.checked } })));
    $app.querySelectorAll('[data-addbot]').forEach((el) => (el.onclick = () => send({ t: 'addBot', level: el.dataset.addbot })));
    $app.querySelectorAll('[data-rmbot]').forEach((el) => (el.onclick = () => send({ t: 'removeBot', seat: +el.dataset.rmbot })));
  }
  document.getElementById('leave').onclick = () => send({ t: 'leave' });
}

function secretHtml(p) {
  if (p.rareSecret) return `<span class="secret d-W"></span> ${esc(p.rareSecret.name)}`;
  if (p.secret2) return `<span class="secret" style="background:var(--${p.secret})"></span> ${COLOR_NAMES[p.secret]} or <span class="secret" style="background:var(--${p.secret2})"></span> ${COLOR_NAMES[p.secret2]}`;
  if (p.focal) return `<span class="focalmini">${mini([...Array(20)].map((_, i) => (p.focal.cells.includes(i) ? 'Y' : '.')))}</span> ${esc(p.focal.name)}`;
  return p.secret ? `<span class="secret" style="background:var(--${p.secret})"></span> ${COLOR_NAMES[p.secret]}` : '?';
}
// A flourish card: its two-color shape drawn with two sample colors.
function flourishArt(f) { const W = f.shape[0].length; return `<div class="art-grid" style="grid-template-columns:repeat(${W},var(--m,15px))">${mini(f.shape.join('').split('').map((k) => (k === 'a' ? 'B' : k === 'b' ? 'Y' : '.')))}</div>`; }

function renderChoosing() {
  const me = S.players[S.you];
  $app.innerHTML = `<div class="panel">
    <h2>Choose your window</h2>
    <p class="muted">${me.rareSecret ? `Your rare-glass secret is <b>${esc(me.rareSecret.name)}</b>: ${esc(me.rareSecret.text)}.` : me.secret2 ? `Your secret colors are ${secretHtml(me)}: at the end you score whichever gives more pips.` : me.focal ? `Your focal points are ${secretHtml(me)}: at the end you score the pips of every die on those 5 squares.` : `Your secret color is ${secretHtml(me)}: at the end you score the total pips of that color.`} Harder windows have more restrictions and give more favor tokens (●) for tools.</p>
    ${!me.ready && me.flourishOffer.length ? `<h3>Flourish patterns <span class="muted">(tick the ones to keep before you pick a window)</span></h3>
    <p class="muted">Each kept pattern gives +1 favor now. At the end it scores its points if the shape appears anywhere in your window as shown (any two different colors, one per letter), and costs those points if not.</p>
    <div class="gcards flo-offer">${me.flourishOffer.map((f) => `<label class="gcardx flo ${ui.keep.has(f.id) ? 'armed' : ''}"><div class="art">${flourishArt(f)}</div><div class="ctitle">${esc(f.name)}</div><div class="cpts">±${f.pts}</div>
      <div class="cact"><input type="checkbox" data-keep="${f.id}" ${ui.keep.has(f.id) ? 'checked' : ''}> Keep</div></label>`).join('')}</div>` : ''}
    ${me.ready ? `<p>You chose <b>${esc(me.pattern.name)}</b>. Waiting for: ${S.players.filter((p) => !p.ready).map((p) => esc(p.name)).join(', ')}</p>` : `
    <div class="patterns">${me.choices.map((p) => `<div class="pchoice" data-pid="${p.id}">${windowHtml(p, null)}<div class="pn">${esc(p.name)}</div><div class="dots">${dots(p.difficulty)}</div><div class="muted">Difficulty ${p.difficulty}</div></div>`).join('')}</div>`}
    <p class="legend">Tinted squares need that color. Faded dice need that value. Open squares take anything.</p>
  </div>`;
  $app.querySelectorAll('[data-keep]').forEach((el) => (el.onchange = () => { el.checked ? ui.keep.add(el.dataset.keep) : ui.keep.delete(el.dataset.keep); render(); }));
  $app.querySelectorAll('[data-pid]').forEach((el) => (el.onclick = () => send({ t: 'choose', patternId: el.dataset.pid, keepFlourish: [...ui.keep] })));
}

const TOOL_HELP = {
  chisel: 'Pick a pool die, then press + or −.', recast: 'Pick a pool die, then press Use.', flip: 'Pick a pool die, then press Use.',
  swapTrack: 'Pick a pool die and a round-track die, then press Use.', stir: 'Press Use to reroll the pool.',
  leadKnife: 'Click a die in your window, then its new square.', file: 'Click a die in your window, then its new square.',
  loose: 'Pick a pool die, then a square not touching any die.',
  resSwap: 'Pick a pool die and one of your reserve dice, then press Use.', resRoll: 'Pick 1 or 2 of your reserve dice, then press Use.', resFresh: 'Pick 2 of your reserve dice, then press Use.',
  smokeMatch: 'Pick a pool die and a gray die in your window, then press Use.', smokeEcho: 'Pick a pool die, then press Use (it copies another gray die in the pool).',
  smokeSwap: 'Pick a non-gray pool die and a gray die in your window, then press Use.',
};
const RES_TOOLS = ['resSwap', 'resRoll', 'resFresh'], WIN_GRAY_TOOLS = ['smokeMatch', 'smokeSwap'], NO_DIE_TOOLS = ['stir', 'resRoll', 'resFresh'];

// ---------- Placement rules on the client (for highlighting only; the server decides) ----------
const COLS = 5, ROWS = 4;
const nbOrth = (i) => { const r = Math.floor(i / COLS), c = i % COLS, o = []; if (r > 0) o.push(i - COLS); if (r < ROWS - 1) o.push(i + COLS); if (c > 0) o.push(i - 1); if (c < COLS - 1) o.push(i + 1); return o; };
const nbAll = (i) => { const r = Math.floor(i / COLS), c = i % COLS, o = []; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if ((a || b) && r + a >= 0 && r + a < ROWS && c + b >= 0 && c + b < COLS) o.push((r + a) * COLS + c + b); return o; };
const reqOf = (pat, i) => { const ch = pat.rows[Math.floor(i / COLS)][i % COLS]; return ch === '.' ? null : ch; };
function legal(win, pat, d, i, o = {}) {
  if (win[i]) return false;
  const empty = win.every((x) => !x), r = Math.floor(i / COLS), c = i % COLS;
  if (empty) { /* first die: any square */ }
  else if (o.noAdj) { if (nbAll(i).some((j) => win[j])) return false; }
  else if (!nbAll(i).some((j) => win[j])) return false;
  const q = reqOf(pat, i);
  if (q && /[RYGBP]/.test(q) && !o.ignoreColor && d.color !== 'W' && d.color !== q) return false;
  if (q && /[1-6]/.test(q) && !o.ignoreValue && d.value !== +q) return false;
  if (d.color === 'S' && S && S.smokeBoard && !SMOKE_OK[S.smokeBoard.id](win, i, pat)) return false;
  return nbOrth(i).every((j) => !win[j] || (win[j].color !== d.color && win[j].value !== d.value));
}
// Smoke glass placement cards and rare glass prices (mirrors server/modules.js; the server decides).
const nbDiag = (i) => nbAll(i).filter((j) => Math.floor(j / COLS) !== Math.floor(i / COLS) && j % COLS !== i % COLS);
const SMOKE_OK = {
  oddCols: (w, i) => i % COLS % 2 === 0, ends: (w, i) => i < COLS || i >= COLS * (ROWS - 1),
  apart: (w, i) => !nbDiag(i).some((j) => w[j] && w[j].color === 'S'), shades: (w, i, pat) => /[1-6]/.test(reqOf(pat, i) || ''),
  inner: (w, i) => { const r = Math.floor(i / COLS), c = i % COLS; return r > 0 && c > 0 && r < ROWS - 1 && c < COLS - 1; },
};
const RARE_COST = {
  crown: (w) => [0, 1, 2, 3, 4].filter((c) => !w[c]).length, corners: (w) => [0, 4, 15, 19].filter((i) => !w[i]).length,
  column: (w, i) => [0, 1, 2, 3].filter((r) => !w[r * COLS + (i % COLS)]).length,
};
// Empty squares that no die could ever fill (restriction + neighbours rule them all out).
function deadCount(win, pat) {
  let n = 0;
  for (let j = 0; j < 20; j++) {
    if (win[j]) continue;
    const q = reqOf(pat, j), nb = nbOrth(j).map((k) => win[k]).filter(Boolean);
    const cs = q && /[RYGBP]/.test(q) ? [q] : ['R', 'Y', 'G', 'B', 'P'], vs = q && /[1-6]/.test(q) ? [+q] : [1, 2, 3, 4, 5, 6];
    if (!(cs.some((c) => !nb.some((x) => x.color === c)) && vs.some((v) => !nb.some((x) => x.value === v)))) n++;
  }
  return n;
}
// For die d: which squares are legal, and which of those would doom another square (assistant).
function targetsFor(win, pat, d, o = {}) {
  const ok = new Set(), risk = new Set();
  if (!d) return { ok, risk };
  const before = deadCount(win, pat);
  for (let i = 0; i < 20; i++) {
    if (!legal(win, pat, d, i, o)) continue;
    ok.add(i);
    if (prefs.assist) { const w = win.slice(); w[i] = d; if (deadCount(w, pat) > before) risk.add(i); }
  }
  return { ok, risk };
}

// ---------- Player preferences (this device) ----------
const prefs = { place: localStorage.getItem('rz-place') || 'both', assist: localStorage.getItem('rz-assist') !== 'off', autoEnd: localStorage.getItem('rz-autoend') !== 'off' };

// ---------- Card illustrations (original diagrams) ----------
const mini = (colors) => colors.map((c) => `<span class="mini ${c === '.' ? 'mini-empty' : 'c-' + c}"></span>`).join('');
const nd = (v) => dieHtml({ color: 'X', value: v }).replace('class="die', 'class="die artdie');
const cd = (c, v) => dieHtml({ color: c, value: v });
const ART = {
  prismRows: () => `<div class="art-row">${mini(['R', 'Y', 'G', 'B', 'P'])}</div>`,
  prismCols: () => `<div class="art-col">${mini(['B', 'R', 'P', 'Y'])}</div>`,
  numRows: () => `<div class="art-row">${[2, 5, 1, 6, 3].map(nd).join('')}</div>`,
  numCols: () => `<div class="art-col">${[4, 1, 6, 2].map(nd).join('')}</div>`,
  lowPair: () => `<div class="art-row">${nd(1)}${nd(2)}</div>`,
  midPair: () => `<div class="art-row">${nd(3)}${nd(4)}</div>`,
  highPair: () => `<div class="art-row">${nd(5)}${nd(6)}</div>`,
  allValues: () => `<div class="art-row">${[1, 2, 3, 4, 5, 6].map(nd).join('')}</div>`,
  allColors: () => `<div class="art-row">${['R', 'Y', 'G', 'B', 'P'].map((c, k) => cd(c, [3, 5, 2, 6, 4][k])).join('')}</div>`,
  chains: () => `<div class="art-grid">${mini(['G', '.', '.', '.', 'G', '.', 'B', '.', 'G'])}</div>`,
  chisel: () => `<div class="art-row">${cd('B', 3)}<span class="art-sym">→</span>${cd('B', 4)}<span class="art-or">or</span>${cd('B', 2)}</div>`,
  recast: () => `<div class="art-row">${cd('R', 2)}<span class="art-sym">↻</span>${cd('R', 5)}</div>`,
  flip: () => `<div class="art-row">${cd('Y', 2)}<span class="art-sym">⇅</span>${cd('Y', 5)}</div>`,
  leadKnife: () => `<div class="art-row">${cd('B', 3)}<span class="art-sym">⤳</span><span class="artpane ap-R">${cd('B', 3)}</span><span class="art-ok">✓</span></div>`,
  file: () => `<div class="art-row">${cd('G', 2)}<span class="art-sym">⤳</span><span class="artpane ap-v">${nd(5)}${cd('G', 2)}</span><span class="art-ok">✓</span></div>`,
  swapTrack: () => `<div class="art-row">${cd('P', 4)}<span class="art-sym">⇄</span><span class="art-track">${cd('G', 1)}</span></div>`,
  stir: () => `<div class="art-row">${cd('R', 1)}${cd('G', 6)}${cd('B', 3)}<span class="art-sym">↻</span></div>`,
  blazing: () => `<div class="art-row">${nd(6)}${nd(5)}${nd(6)}<span class="art-sym">›</span>${nd(2)}${nd(3)}</div>`,
  heart: () => `<div class="art-grid art-grid5">${mini(['.', '.', '.', '.', '.', '.', 'Y', 'R', 'B', '.', '.', 'G', 'P', 'Y', '.', '.', '.', '.', '.', '.'])}</div>`,
  border: () => `<div class="art-grid art-grid5">${mini(['Y', '.', 'R', '.', 'B', '.', '.', '.', '.', '.', '.', '.', '.', '.', '.', 'G', '.', '.', '.', 'P'])}</div><span class="art-note">5 · 6</span>`,
  moonlit: () => `<div class="art-row">${nd(1)}${nd(2)}${nd(1)}<span class="art-sym">›</span>${nd(2)}</div>`,
  longThread: () => `<div class="art-grid">${mini(['B', '.', '.', '.', 'B', '.', '.', '.', 'B'])}</div>`,
  evenWeave: () => `<div class="art-row">${nd(2)}${nd(4)}${nd(6)}<span class="art-sym">›</span>${nd(4)}</div>`,
  mirrorValues: () => `<div class="art-row">${nd(4)}${nd(2)}<span class="art-sym">|</span>${nd(2)}${nd(4)}</div>`,
  mirrorColors: () => `<div class="art-row">${mini(['G', 'P'])}<span class="art-sym">|</span>${mini(['P', 'G'])}</div>`,
  echoColors: () => `<div class="art-col">${mini(['R', '.', 'R'])}</div>`,
  pio_upper: () => `<div class="art-grid art-grid5">${mini(['R', 'Y', 'G', 'B', 'P', 'B', 'P', 'R', 'Y', 'G', '.', '.', '.', '.', '.', '.', '.', '.', '.', '.'])}</div>`,
  pio_frame: () => `<div class="art-grid art-grid5">${mini(['R', 'Y', 'G', 'B', 'P', 'B', '.', '.', '.', 'R', 'Y', '.', '.', '.', 'G', 'G', 'P', 'R', 'Y', 'B'])}</div>`,
  pio_block: () => `<div class="art-grid">${mini(['R', 'Y', 'G', 'B', 'P', 'R', 'G', 'R', 'Y'])}</div>`,
  pio_rainbowRow: () => `<div class="art-row">${mini(['R', 'Y', 'G', 'B', 'P'])}</div>`,
  pio_sixSteps: () => `<div class="art-row">${[1, 2, 3, 4, 5, 6].map(nd).join('')}</div>`,
  pio_corners: () => `<div class="art-grid art-grid5">${mini(['Y', '.', '.', '.', 'Y', '.', '.', '.', '.', '.', '.', '.', '.', '.', '.', 'Y', '.', '.', '.', 'Y'])}</div>`,
  pio_tallColumn: () => `<div class="art-col">${[6, 3, 1, 4].map(nd).join('')}</div>`,
  pio_everyDye: () => `<div class="art-row">${mini(['R', 'Y', 'G', 'B', 'P'])}</div>`,
  loose: () => `<div class="art-grid">${mini(['B', '.', '.', '.', '.', '.', '.', '.', 'Y'])}</div>`,
  resSwap: () => `<div class="art-row">${cd('G', 2)}<span class="art-sym">⇄</span><span class="art-track">${cd('R', 5)}</span></div>`,
  resRoll: () => `<div class="art-row"><span class="art-track">${cd('B', 1)}${cd('Y', 3)}</span><span class="art-sym">↻</span></div>`,
  resFresh: () => `<div class="art-row"><span class="art-track">${cd('P', 2)}${cd('G', 4)}</span><span class="art-sym">⇆</span><span class="art-note">bag</span></div>`,
  smokeMatch: () => `<div class="art-row">${cd('S', 4)}<span class="art-sym">→</span>${cd('R', 2)}<span class="art-sym">=</span>${cd('R', 4)}</div>`,
  smokeEcho: () => `<div class="art-row">${cd('S', 5)}<span class="art-sym">→</span>${cd('B', 1)}<span class="art-sym">=</span>${cd('B', 5)}</div>`,
  smokeSwap: () => `<div class="art-row">${cd('S', 3)}<span class="art-sym">⇄</span>${cd('Y', 6)}</div>`,
  toilDiag: () => `<div class="art-grid">${mini(['R', '.', '.', '.', 'B', '.', '.', '.', 'G'])}</div>`,
  toilClimb: () => `<div class="art-col">${[1, 3, 4, 6].map(nd).join('')}</div>`,
  toilHeavy: () => `<div class="art-row">${[6, 5, 4, 3, 2].map(nd).join('')}</div>`,
  toilUstad: () => `<div class="art-row">${cd('R', 3)}${dieHtml({ sym: 'prism', rot: 0 })}${cd('B', 5)}</div>`,
  smokeCols: () => `<div class="art-col">${mini(['.', 'S', '.', '.'])}</div><div class="art-col">${mini(['S', '.', '.', 'S'])}</div>`,
  smokePairs: () => `<div class="art-row">${cd('S', 4)}${cd('S', 4)}</div>`,
  smokeShades: () => `<div class="art-row">${[1, 3, 5].map((v) => cd('S', v)).join('')}</div>`,
  smokeSpread: () => `<div class="art-grid art-grid5">${mini(['S', '.', '.', '.', '.', '.', '.', '.', '.', '.', '.', '.', '.', '.', '.', '.', '.', '.', '.', 'S'])}</div>`,
};

function renderGame() {
  const me = S.players[S.you], mine = S.current === S.you, cur = S.players[S.current];
  const pat = me.pattern, moving = ui.tool === 'leadKnife' || ui.tool === 'file';
  const duel = S.active.includes('reserve'), reserve = me.reserve || [];
  const fromRes = ui.die !== null && reserve.some((d) => d.id === ui.die);
  const fromRare = ui.die !== null && S.rare.some((d) => d.id === ui.die);
  const sel = ui.die !== null ? (S.pool.find((d) => d.id === ui.die) || reserve.find((d) => d.id === ui.die) || S.rare.find((d) => d.id === ui.die)) : null;
  const hasRare = me.window.some((d) => d && d.color === 'W'), haste = ui.insp === 'haste';
  const grayTool = WIN_GRAY_TOOLS.includes(ui.tool);
  const slot = ui.master ? S.ustad[ui.master.slot] : null, mDie = slot && slot.next ? { ...slot.next, rot: ui.rot || 0 } : null;
  const flags = me.turnFlags || {};
  const doneDraft = me.placed, doneRes = !duel || me.placedReserve || !reserve.length, turnDone = doneDraft && doneRes;
  let t = { ok: new Set(), risk: new Set() };
  if (mine && moving && ui.from !== null) { const w = me.window.slice(); const d = w[ui.from]; w[ui.from] = null; t = targetsFor(w, pat, d, ui.tool === 'leadKnife' ? { ignoreColor: true } : { ignoreValue: true }); }
  else if (mine && mDie && !me.placed) t = targetsFor(me.window, pat, mDie, { ignoreValue: true });
  else if (mine && sel && fromRare) { if (!hasRare) { t = targetsFor(me.window, pat, sel); for (const i of [...t.ok]) if (RARE_COST[S.rareBoard.id](me.window, i) > me.favor) t.ok.delete(i); } }
  else if (mine && sel && !grayTool && (fromRes ? !me.placedReserve : !me.placed || haste || flags.extraDraft)) t = targetsFor(me.window, pat, sel, { noAdj: !fromRes && ui.tool === 'loose' && me.window.some(Boolean), ignoreValue: !fromRes && (ui.insp === 'insight' || flags.ignoreValue), ignoreColor: !fromRes && (ui.insp === 'colorist' || flags.ignoreColor) });
  // Karigar: a pool die that fits nowhere may break any empty square.
  const karigar = S.active.includes('karigar');
  const breaking = karigar && mine && sel && !fromRes && !fromRare && !mDie && !me.placed && !ui.tool && t.ok.size === 0;
  ui.breaking = breaking;
  ui.targets = t;
  const clickable = (i, d) => mine && (breaking ? !d : grayTool ? !!(d && d.color === 'S') : moving ? (ui.from === null ? !!d : t.ok.has(i)) : t.ok.has(i));
  const orderNames = S.order.map((pi, k) => `<span class="${k === S.turn ? 'now' : k < S.turn ? 'done' : ''}">${esc(S.players[pi].name)}</span>`).join('<span class="arrow">›</span>');
  const hint = mine ? (turnDone ? 'Dice placed. Use a tool or end your turn.' : duel && doneDraft ? 'Drafted die placed. You can still place one die from your reserve.' : duel && me.placedReserve ? 'Reserve die placed. You can still draft one die from the pool.' : me.placed ? 'Die placed. Use a tool or end your turn.' : ui.tool ? TOOL_HELP[ui.tool] : prefs.place === 'drag' ? 'Drag a die onto your window.' : prefs.place === 'click' ? 'Click a die, then a lit square.' : 'Click a die then a lit square, or drag it onto your window.') : (cur.bot ? esc(cur.name) + ' is thinking…' : 'Waiting for ' + esc(cur.name) + '…');
  const opp = S.players.map((p, i) => [p, i]).filter(([, i]) => i !== S.you);

  $app.innerHTML = `
  <div class="turnbar ${mine ? 'mine' : ''}">
    <div><b>Round ${S.round}/${S.rounds}</b> · ${mine ? 'Your turn' : `${esc(cur.name)}'s turn`} ${!duel && mine && S.secondTurn ? '(second pick)' : ''}${S.oldMaster ? ` · <span class="om">Old Master: <b>${S.oldMaster.target}</b></span>` : ''}<div class="order">${orderNames}</div></div>
    <div class="tb-right">${S.deadline ? '<span id="clock" class="clock"></span>' : ''}${mine ? `<button class="primary" id="pass">${me.placed || me.placedReserve ? 'End turn' : 'Pass'}</button>` : ''}</div>
  </div>
  <div class="board">
    <section class="panel me-panel">
      <h3>Draft pool</h3>
      <div class="pool">${S.pool.map((d) => dieHtml(d, `data-die="${d.id}"`, (ui.die === d.id ? 'sel ' : '') + (S.lock === d.id ? 'locked' : ''))).join('') || '<span class="muted">Empty</span>'}</div>
      ${duel ? `<h3>Your reserve <span class="muted">(one a turn${me.placedReserve ? ', placed' : ''})</span></h3>
      <div class="pool reserve ${me.placedReserve && !RES_TOOLS.includes(ui.tool) ? 'spent' : ''}">${reserve.map((d) => dieHtml(d, `data-die="${d.id}"`, ui.die === d.id || ui.resSel.has(d.id) ? 'sel' : '')).join('') || '<span class="muted">Empty</span>'}</div>` : ''}
      ${breaking ? '<p class="why">This die fits nowhere in your window. Click any empty square to break it with this die (−1 at the end), or pick another die.</p>' : ''}
      <p class="muted hint">${hint}${S.lock ? ' The gold-ringed die was changed and must be the one you draft.' : ''}</p>
      <div class="me-head"><h3>${esc(me.name)} · ${esc(pat.name)}</h3></div>
      ${windowHtml(pat, me.window, { clickable, from: ui.from, risk: t.risk, mine: true, movable: mine && moving, cls: 'me-window', focal: me.focal && me.focal.cells, app: me.appCells, appDone: me.appCovered, ustadMet: me.ustadMet })}
      ${mDie && mine ? `<div class="ustad-place">Placing ${dieHtml(mDie)} <button id="urot">Rotate ⟳</button> <button id="ucancel">Cancel</button> <span class="muted">then click a lit square</span></div>` : ''}
      <div class="me-stats">${me.toolLeft ? '' : `<span>Favor <span class="favor">${dots(me.favor) || '0'}</span></span>`}<span>${me.focal ? 'Focal' : 'Secret'} ${secretHtml(me)} · <b>${S.secretScore}</b> ${pts(S.secretScore)}</span></div>
      ${me.insp ? `<div class="insp ${me.insp.used ? 'used' : ''} ${ui.insp === me.insp.id ? 'armed' : ''}"><b>✦ ${esc(me.insp.name)}</b> <span class="muted">${esc(me.insp.text)}${me.insp.used ? (me.insp.per === 'round' ? ' (used this round)' : ' (used)') : ''}</span>
        ${mine && !me.insp.used ? (['luck', 'barter'].includes(me.insp.id) ? `<button data-inspire="${me.insp.id}">Use</button>` : `<button data-insparm="${me.insp.id}">${ui.insp === me.insp.id ? 'Cancel' : 'Use on my next placement'}</button>`) : ''}</div>` : ''}
      ${me.appOffer ? `<div class="appoffer"><b>Apprentice card!</b> Keep one${S.appDiscardTop ? ', or take the face-up discard' : ''}:
        ${me.appOffer.map((c, k) => `<button data-apppick="${k}" title="${esc(c.text)}"><b>${esc(c.name)}</b><span>${esc(c.text)}</span></button>`).join('')}
        ${S.appDiscardTop ? `<button data-apppick="discard" title="${esc(S.appDiscardTop.text)}"><b>${esc(S.appDiscardTop.name)}</b><span>Face-up discard: ${esc(S.appDiscardTop.text)}</span></button>` : ''}</div>` : ''}
      ${(me.appHand || []).length ? `<div class="apphand"><span class="muted">Apprentices:</span> ${me.appHand.map((c) => `<span class="appcard ${c.use}" title="${esc(c.text)}"><b>${esc(c.name)}</b> ${c.use === 'score' ? `<i>${c.pts} ${pts(c.pts)} at the end</i>` : mine ? (c.id === 'nudge' ? `<button data-appuse="nudge" data-dir="-1">−</button><button data-appuse="nudge" data-dir="1">+</button>` : `<button data-appuse="${c.id}">Use</button>`) : ''}</span>`).join('')}</div>` : ''}
      ${flags.ignoreColor || flags.ignoreValue || flags.extraDraft || flags.freeTool ? `<div class="muted">This turn: ${[flags.ignoreColor && 'ignore square colors', flags.ignoreValue && 'ignore square values', flags.extraDraft && 'one extra drafted die', flags.freeTool && 'next tool free'].filter(Boolean).join(', ')}</div>` : ''}
      ${me.flourishes.length ? `<div class="me-stats flos">${me.flourishes.map((f) => `<span class="flo-chip ${f.done ? 'done' : ''}" title="Flourish: ${f.done ? 'complete' : 'not complete yet'}">${flourishArt(f)} ${esc(f.name)} <b>${f.done ? '+' : '−'}${f.pts}</b></span>`).join('')}</div>` : ''}
      <div class="prefs">
        <label class="toggle"><input type="checkbox" id="assist" ${prefs.assist ? 'checked' : ''}><span></span> Assistant <span class="muted">(red = would leave a square unfillable)</span></label>
        <label class="toggle"><input type="checkbox" id="autoend" ${prefs.autoEnd ? 'checked' : ''}><span></span> Auto end turn <span class="muted">(once nothing else can be done)</span></label>
        <label>Place by <select id="placemode"><option value="both" ${prefs.place === 'both' ? 'selected' : ''}>Click or drag</option><option value="click" ${prefs.place === 'click' ? 'selected' : ''}>Click only</option><option value="drag" ${prefs.place === 'drag' ? 'selected' : ''}>Drag only</option></select></label>
      </div>
    </section>
    <section class="panel opp-panel">
      <h3>Opponents</h3>
      <div class="opps">${opp.map(([p, i]) => `<div class="opp ${S.current === i ? 'active' : ''}" data-zoom="${i}" title="Click to view full size">
        <div class="nm">${esc(p.name)} <span class="favor">${dots(p.favor)}</span> ${p.connected ? '' : '<span class="off">offline</span>'}</div>
        ${windowHtml(p.pattern, p.window, { cls: 'opp-window', app: p.appCells, appDone: p.appCovered })}<div class="muted">${esc(p.pattern.name)}${p.insp ? ` · ✦ ${esc(p.insp.name)}` : ''}</div>
        ${duel ? `<div class="opp-reserve" title="Their reserve">${(p.reserve || []).map((d) => dieHtml(d)).join('') || '<span class="muted">Reserve empty</span>'}</div>` : ''}</div>`).join('') || '<span class="muted">Solo game</span>'}</div>
    </section>
  </div>
  ${S.ustad.length ? `<section class="panel ustadboard"><h3>Ustad dice <span class="muted">(pick a pool die, then an open entry it matches)</span></h3><div class="uslots">${S.ustad.map((sl, k) => `
    <div class="uslot ${sl.left ? '' : 'empty'}">
      <div class="uentries">
        <button class="uentry" data-ument="${k}:color" ${sl.colorFilled || !sl.left ? 'disabled' : ''} title="${sl.color === '*' ? 'Any color' : COLOR_NAMES[sl.color]}">${sl.colorFilled ? dieHtml(sl.colorFilled) : sl.color === '*' ? '<span class="anyc">any</span>' : `<span class="mini c-${sl.color}"></span>`}</button>
        <button class="uentry" data-ument="${k}:value" ${sl.valueFilled || !sl.left ? 'disabled' : ''} title="Value ${sl.value}">${sl.valueFilled ? dieHtml(sl.valueFilled) : nd(sl.value)}</button>
      </div>
      ${sl.next ? dieHtml(sl.next, '', ui.master && ui.master.slot === k ? 'sel' : '') : '<span class="muted">taken</span>'}
      <div class="ctitle">${esc(sl.name)}</div><div class="ctext">${esc(sl.text)}</div><div class="muted">+${sl.favor} favor${sl.left > 1 ? ` · ${sl.left} left` : ''}</div>
    </div>`).join('')}</div><p class="muted">At the end each Ustad die scores +5 if the dice its arrows point at meet its rule, or −2 if not (an arrow off the window or at an empty square fails). Ustad dice can sit on value squares but not on colored squares.</p></section>` : ''}
  ${S.neighbors.length ? `<section class="panel"><h3>Neighbor objectives <span class="muted">(you and that neighbor both score it)</span></h3><div class="gcards">${S.neighbors.map((n) => `
    <div class="gcardx nbr"><div class="ctitle">${esc(n.name)}</div><div class="cpts">with ${esc(S.players[n.with].name)} · your ${n.side} column</div><div class="ctext">${esc(n.text)}</div><div class="cmine">Now: <b>${n.pts}</b></div></div>`).join('')}</div></section>` : ''}
  ${S.smokeBoard || S.rareBoard || S.rivals.length || S.pioneers.length ? `<div class="cardrow">
    ${S.smokeBoard ? `<section class="panel"><h3>Smoke glass</h3><div class="gcardx smoke"><div class="ctitle">${esc(S.smokeBoard.name)}</div><div class="ctext">${esc(S.smokeBoard.text)}. Gray dice never go on a colored square or beside another gray die.</div></div></section>` : ''}
    ${S.rareBoard ? `<section class="panel"><h3>Rare glass <span class="muted">(one per window; ignores color rules)</span></h3><div class="gcardx rareboard"><div class="ctitle">${esc(S.rareBoard.name)}</div><div class="ctext">${esc(S.rareBoard.text)}.</div>
      <div class="pool rare">${S.rare.map((d) => dieHtml(d, `data-die="${d.id}"`, ui.die === d.id ? 'sel' : '')).join('')}</div>${hasRare ? '<div class="muted">You already have a rare die.</div>' : ''}</div></section>` : ''}
  
    ${S.rivals.length ? `<section class="panel rivals"><h3>Rivalry <span class="muted">(12 / 8 / 5 by place, ties share)</span></h3><div class="gcards">${S.rivals.map((r) => {
      const rank = 1 + r.metrics.filter((m) => m > r.metrics[S.you]).length;
      return `<div class="gcardx rival"><div class="art">${(ART[r.id] || (() => ''))()}</div>
      <div class="ctitle">${esc(r.name)}</div><div class="ctext">${esc(r.text)}</div>
      <div class="cmine">${S.players.map((p, i) => `<div class="rrow ${i === S.you ? 'me' : ''}">${i === S.you ? 'You' : esc(p.name)} <b>${r.metrics[i]}</b> <span class="muted">→ ${r.places[i]} ${pts(r.places[i])}</span></div>`).join('')}<div class="lead">You are ${['', '1st', '2nd', '3rd', '4th', '5th', '6th'][rank]}</div></div></div>`; }).join('')}</div></section>` : ''}
    ${S.pioneers.length ? `<section class="panel pioneers"><h3>Pioneer goals <span class="muted">(first to reach one claims it)</span></h3><div class="gcards">${S.pioneers.map((g) => `
      <div class="gcardx pio ${g.claimedBy !== null ? 'claimed' : g.mineMet ? 'armed' : ''}"><div class="art">${(ART['pio_' + g.id] || (() => ''))()}</div>
        <div class="ctitle">${esc(g.name)}</div><div class="cpts">${g.pts} ${pts(g.pts)}</div><div class="ctext">${esc(g.text)}</div>
        <div class="cmine">${g.claimedBy !== null ? `Claimed by <b>${g.claimedBy === S.you ? 'you' : esc(S.players[g.claimedBy].name)}</b>` : 'Unclaimed'}</div></div>`).join('')}</div></section>` : ''}
  </div>` : ''}
  <div class="cardrow">
    <section class="panel"><h3>Public objectives</h3><div class="gcards">${S.objectives.map((o) => `
      <div class="gcardx obj"><div class="art">${(ART[o.id] || (() => ''))()}</div>
        <div class="ctitle">${esc(o.name)}</div><div class="cpts">${esc(o.pts)}</div><div class="ctext">${esc(o.text)}</div>
        <div class="cmine">You: <b>${o.mine}</b></div></div>`).join('')}</div></section>
    <section class="panel"><h3>Tools</h3><div class="gcards">${S.tools.map((tl) => `
      <div class="gcardx tool ${ui.tool === tl.id ? 'armed' : ''} ${tl.used ? 'used' : ''}"><div class="art">${(ART[tl.id] || (() => ''))()}</div>
        <div class="ctitle">${esc(tl.name)} ${me.toolLeft ? '' : `<span class="favor" title="Favor cost">${dots(tl.cost)}</span>`}</div><div class="ctext">${esc(tl.text)}</div>
        <div class="cact">${tl.gone ? '<span class="muted">Used up</span>' : mine && ui.tool === tl.id ? toolButtons(tl.id) : (S.oldMaster ? `<button data-tool="${tl.id}" data-pay="1" ${!mine || me.toolUsed || !S.pool.some((d) => d.color === tl.color) ? 'disabled' : ''}>Pay a <span class="secret" style="background:var(--${tl.color})"></span> die</button> ` : '') + (me.toolLeft ? `<button data-tool="${tl.id}" ${!mine || me.toolUsed || !me.toolLeft[tl.id] ? 'disabled' : ''}>Use · ${me.toolLeft[tl.id] || 0} left</button>` : !S.oldMaster || me.favor ? `<button data-tool="${tl.id}" ${!mine || me.toolUsed || me.favor < tl.cost ? 'disabled' : ''}>Use · ${tl.cost} favor</button>` : '')}</div></div>`).join('')}</div></section>
  </div>
  <div class="cardrow small">
    <section class="panel"><h3>Round track</h3><div class="track">${S.track.map((r, ri) => `<div class="slot">${ri + 1}${r.map((d) => dieHtml(d, `data-tr="${ri}" data-trd="${d.id}"`, ui.trackDie && ui.trackDie.id === d.id ? 'sel' : '')).join('')}</div>`).join('') || '<span class="muted">Leftover dice land here each round.</span>'}</div></section>
    <section class="panel"><h3>Log</h3><div class="log">${S.log.slice().reverse().map((l) => `<div>${esc(l)}</div>`).join('')}</div></section>
  </div>
  <div id="zoom" class="zoom" hidden></div>`;
  bindGame(me);
  animateDice();
  maybeAutoEnd(me, duel, reserve);
}

// ---------- Auto end turn ----------
// Most boosts (Chisel, Recast, Turn the Glass, Time Pane, Stir the Kiln, Fortune, Barter) only work before you draft.
// After placing, a turn only goes on for: a reserve die, the move-a-die tools, Haste, Quick Hands, an apprentice card
// to pick, or a rare die. When none of those is possible, end the turn for the player.
const AFTER_TOOLS = ['leadKnife', 'file', 'resRoll', 'resFresh'];
let autoEndKey = null;
function canStillAct(me, duel, reserve) {
  if (me.appOffer) return true;
  if (duel && !me.placedReserve && reserve.length) return true;
  if (S.pool.length && me.insp && me.insp.id === 'haste' && !me.insp.used) return true;
  if ((me.appHand || []).some((c) => c && c.id === 'extraDraft') && S.pool.length) return true;
  if ((me.turnFlags || {}).extraDraft && S.pool.length) return true;
  if (!me.toolUsed) for (const t of S.tools) {
    if (t.gone || !AFTER_TOOLS.includes(t.id)) continue;
    if (['resRoll', 'resFresh'].includes(t.id) && !reserve.length) continue;
    if (['leadKnife', 'file'].includes(t.id) && me.window.filter(Boolean).length < 2) continue;
    if (S.oldMaster && S.pool.some((d) => d.color === t.color)) return true;
    if (me.toolLeft ? me.toolLeft[t.id] > 0 : (me.turnFlags || {}).freeTool || me.favor >= t.cost) return true;
  }
  if (S.rare.length && S.rareBoard && !me.window.some((d) => d && d.color === 'W')) return [...Array(20).keys()].some((i) => !me.window[i] && RARE_COST[S.rareBoard.id](me.window, i) <= me.favor);
  return false;
}
function maybeAutoEnd(me, duel, reserve) {
  if (!prefs.autoEnd || S.current !== S.you || !me.placed) return;
  const key = `${code}-${S.round}-${S.turn}`;
  if (autoEndKey === key || canStillAct(me, duel, reserve)) return;
  autoEndKey = key;
  // A short pause so the die is seen landing before the turn moves on.
  setTimeout(() => { if (S && S.current === S.you && `${code}-${S.round}-${S.turn}` === key) act({ type: 'pass' }); }, 650);
}

// ---------- Dice animations ----------
// Dice that are new in the pool roll in (tumbling through random faces); a pool die whose value changed rolls again;
// a die that is new in any window drops into its square. The page is redrawn on every update, so an animation that
// is still running when another update arrives is picked up again where it was.
let seenPool = null, seenWin = null;
const anims = new Map(); // key -> { kind, start, delay }
const ANIM_MS = { 'roll-in': 620, reroll: 500, 'drop-in': 380 };
const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
function tumble(el, final) {
  const pips = el.querySelectorAll('i'); if (pips.length !== 9) return;
  let n = 0;
  const show = (v) => { el.dataset.v = v; pips.forEach((p, k) => p.classList.toggle('on', PIPS[v].includes(k))); };
  const h = setInterval(() => { if (++n > 7 || !el.isConnected) { clearInterval(h); if (el.isConnected) show(final); } else show(1 + Math.floor(Math.random() * 6)); }, 70);
}
function play(el, key, kind, delay = 0) {
  const now = performance.now();
  let a = anims.get(key);
  if (kind) { a = { kind, start: now, delay }; anims.set(key, a); }
  if (!a || !el) return;
  const elapsed = now - a.start;
  if (elapsed > a.delay + ANIM_MS[a.kind]) { anims.delete(key); return; }
  el.classList.add(a.kind);
  el.style.animationDelay = `${a.delay - elapsed}ms`;
}
function animateDice() {
  const poolNow = new Map(S.pool.map((d) => [d.id, d.value]));
  const winNow = new Map();
  S.players.forEach((p, pi) => (p.window || []).forEach((d, i) => { if (d) winNow.set(`${pi}:${i}`, d.id); }));
  if (!reduceMotion()) {
    let k = 0;
    $app.querySelectorAll('.pool:not(.reserve):not(.rare) [data-die]').forEach((el) => {
      const id = +el.dataset.die, v = poolNow.get(id), key = 'p' + id;
      if (!seenPool || !seenPool.has(id)) { play(el, key, 'roll-in', k++ * 70); tumble(el, v); }
      else if (seenPool.get(id) !== v) { play(el, key, 'reroll'); tumble(el, v); }
      else play(el, key);
    });
    const cellDie = (pi, i, c) => {
      const key = `w${pi}:${i}`, d = c && c.querySelector('.die'); if (!d) return;
      const k = `${pi}:${i}`;
      if (seenWin && winNow.has(k) && seenWin.get(k) !== winNow.get(k)) play(d, key, 'drop-in'); else play(d, key);
    };
    $app.querySelectorAll('.me-window [data-idx]').forEach((c) => cellDie(S.you, +c.dataset.idx, c));
    $app.querySelectorAll('.opp[data-zoom]').forEach((o) => o.querySelectorAll('.cell').forEach((c, i) => cellDie(+o.dataset.zoom, i, c)));
  }
  seenPool = poolNow; seenWin = winNow;
}

function toolButtons(id) {
  const go = (label, extra = '') => `<button class="primary" data-go="${id}" ${extra}>${label}</button>`;
  let b = '';
  if (id === 'chisel') b = go('−', 'data-dir="-1"') + ' ' + go('+', 'data-dir="1"');
  else if (['recast', 'flip', 'swapTrack', 'stir', ...RES_TOOLS, 'smokeMatch', 'smokeEcho', 'smokeSwap'].includes(id)) b = go('Use');
  return `${b} <button data-cancel>Cancel</button>`;
}

function placeOn(cell) {
  if (ui.breaking) { act({ type: 'break', dieId: ui.die, cell }); ui.die = null; return; }
  if (ui.master) { act({ type: 'master', dieId: ui.die, slot: ui.master.slot, entry: ui.master.entry, rot: ui.rot || 0, cell }); ui.master = null; ui.rot = 0; ui.die = null; return; }
  if (WIN_GRAY_TOOLS.includes(ui.tool)) { ui.from = cell; return render(); }
  if (S.rare.some((d) => d.id === ui.die)) { act({ type: 'rare', dieId: ui.die, cell }); ui.die = null; return; }
  if (ui.tool === 'leadKnife' || ui.tool === 'file') {
    if (ui.from === null) { ui.from = cell; return render(); }
    act({ type: 'tool', tool: ui.tool, from: ui.from, to: cell }); ui.tool = null; ui.from = null; return;
  }
  const me = S.players[S.you];
  if ((me.reserve || []).some((d) => d.id === ui.die)) act({ type: 'place', from: 'reserve', dieId: ui.die, cell });
  else act({ type: 'place', dieId: ui.die, cell, tool: ui.tool === 'loose' ? 'loose' : undefined, insp: ui.insp || undefined });
  ui.tool = null; ui.insp = null;
}

function bindGame(me) {
  const q = (sel, fn) => $app.querySelectorAll(sel).forEach((el) => (el.onclick = (e) => fn(el, e)));
  const pass = document.getElementById('pass'); if (pass) pass.onclick = () => act({ type: 'pass' });
  q('[data-trd]', (el) => { ui.trackDie = { round: +el.dataset.tr, id: +el.dataset.trd }; render(); });
  q('[data-tool]', (el) => { ui.tool = el.dataset.tool; ui.pay = el.dataset.pay === '1'; ui.from = null; render(); });
  q('[data-cancel]', () => { ui.tool = null; ui.from = null; ui.resSel = new Set(); render(); });
  q('[data-ument]', (el) => {
    const [slot, entry] = el.dataset.ument.split(':');
    const d = ui.die !== null && S.pool.find((x) => x.id === ui.die), sl = S.ustad[+slot];
    if (!d) return toast('Pick a pool die first');
    if (entry === 'color' && (d.color === 'S' || (sl.color !== '*' && d.color !== sl.color))) return toast(`That entry needs a ${sl.color === '*' ? 'colored' : COLOR_NAMES[sl.color]} die`);
    if (entry === 'value' && d.value !== sl.value) return toast(`That entry needs a ${sl.value}`);
    ui.master = { slot: +slot, entry }; ui.rot = 0; render();
  });
  const ur = document.getElementById('urot'); if (ur) ur.onclick = () => { ui.rot = ((ui.rot || 0) + 1) % 4; render(); };
  const uc = document.getElementById('ucancel'); if (uc) uc.onclick = () => { ui.master = null; ui.rot = 0; render(); };
  q('[data-apppick]', (el) => act({ type: 'appPick', choice: el.dataset.apppick }));
  q('[data-appuse]', (el) => {
    const id = el.dataset.appuse, card = (S.players[S.you].appHand || []).find((c) => c && c.id === id);
    if (card && card.die && (ui.die === null || !S.pool.some((d) => d.id === ui.die))) return toast('Pick a pool die first');
    act({ type: 'appUse', card: id, dieId: ui.die, dir: +el.dataset.dir || 0 });
  });
  q('[data-insparm]', (el) => { ui.insp = ui.insp === el.dataset.insparm ? null : el.dataset.insparm; render(); });
  q('[data-inspire]', (el) => {
    const id = el.dataset.inspire;
    if (ui.die === null || !S.pool.some((d) => d.id === ui.die)) return toast('Pick a pool die first');
    if (id === 'barter' && !ui.trackDie) return toast('Pick a die on the round track too');
    act({ type: 'inspire', insp: id, dieId: ui.die, trackRound: ui.trackDie?.round, trackDieId: ui.trackDie?.id });
    if (id === 'barter') ui.die = ui.trackDie.id;
    ui.trackDie = null;
  });
  q('[data-go]', (el) => {
    const t = el.dataset.go;
    if (!NO_DIE_TOOLS.includes(t) && ui.die === null) return toast('Pick a die from the pool first');
    if (t === 'swapTrack' && !ui.trackDie) return toast('Pick a die on the round track too');
    if (WIN_GRAY_TOOLS.includes(t) && ui.from === null) return toast('Pick a gray die in your window too');
    if (RES_TOOLS.includes(t) && !ui.resSel.size) return toast('Pick your reserve dice too');
    // Solo vs the Old Master: pay with the first pool die of the tool's color (not the die being changed).
    const tl = S.tools.find((x) => x.id === t), me = S.players[S.you];
    const pay = ui.pay ? S.pool.find((d) => d.color === tl.color && d.id !== ui.die) : null;
    if (ui.pay && !pay) return toast(`You need another ${COLOR_NAMES[tl.color]} pool die to pay`);
    act({ type: 'tool', tool: t, dieId: ui.die, dir: +el.dataset.dir || 0, trackRound: ui.trackDie?.round, trackDieId: ui.trackDie?.id, resDieIds: [...ui.resSel], from: ui.from, payDieId: pay ? pay.id : undefined });
    if (t === 'swapTrack') ui.die = ui.trackDie.id;
    if (t === 'resSwap') ui.die = [...ui.resSel][0];
    ui.tool = null; ui.trackDie = null; ui.resSel = new Set(); ui.from = null;
  });
  if (prefs.place !== 'drag') q('[data-cell]', (el) => placeOn(+el.dataset.cell));
  document.getElementById('assist').onchange = (e) => { prefs.assist = e.target.checked; localStorage.setItem('rz-assist', prefs.assist ? 'on' : 'off'); render(); };
  document.getElementById('autoend').onchange = (e) => { prefs.autoEnd = e.target.checked; localStorage.setItem('rz-autoend', prefs.autoEnd ? 'on' : 'off'); render(); };
  document.getElementById('placemode').onchange = (e) => { prefs.place = e.target.value; localStorage.setItem('rz-place', prefs.place); render(); };
  // Opponent windows: click to view full size.
  q('[data-zoom]', (el) => {
    const p = S.players[+el.dataset.zoom], z = document.getElementById('zoom');
    z.innerHTML = `<div class="zoom-card panel"><h2>${esc(p.name)}</h2><div class="muted">${esc(p.pattern.name)} · Favor <span class="favor">${dots(p.favor) || '0'}</span></div>${windowHtml(p.pattern, p.window, { cls: 'me-window' })}<p class="muted">Click anywhere to close</p></div>`;
    z.hidden = false; z.onclick = () => { z.hidden = true; };
  });
  // Pool dice: click to choose, and/or drag onto the window.
  $app.querySelectorAll('[data-die]').forEach((el) => {
    el.onpointerdown = (e) => startDrag(e, el);
  });
}

// ---------- Drag and drop (mouse and touch, via pointer events) ----------
function startDrag(e, el) {
  const id = +el.dataset.die, me = S.players[S.you], isRes = (me.reserve || []).some((d) => d.id === id), isRare = S.rare.some((d) => d.id === id);
  if (isRes && RES_TOOLS.includes(ui.tool)) { // picking reserve dice for a reserve tool
    if (ui.resSel.has(id)) ui.resSel.delete(id); else { if (ui.resSel.size >= (ui.tool === 'resSwap' ? 1 : 2)) ui.resSel.clear(); ui.resSel.add(id); }
    render(); e.preventDefault(); return;
  }
  const canClick = prefs.place !== 'drag', canDrag = prefs.place !== 'click' && S.current === S.you && (isRare ? !me.window.some((d) => d && d.color === 'W') : isRes ? !me.placedReserve : !me.placed || ui.insp === 'haste');
  const x0 = e.clientX, y0 = e.clientY; let ghost = null, over = null;
  const cellAt = (x, y) => { const c = document.elementFromPoint(x, y)?.closest('.me-window [data-idx]'); return c ? +c.dataset.idx : null; };
  const mark = (i) => {
    document.querySelectorAll('.me-window .cell.drop').forEach((c) => c.classList.remove('drop', 'nodrop'));
    if (i === null) return;
    const c = document.querySelector(`.me-window [data-idx="${i}"]`);
    if (c) c.classList.add('drop', ui.targets && ui.targets.ok.has(i) ? 'okdrop' : 'nodrop');
  };
  const move = (m) => {
    if (!canDrag) return;
    if (!ghost && Math.hypot(m.clientX - x0, m.clientY - y0) > 6) {
      if (ui.die !== id) { ui.die = id; render(); }
      ghost = el.cloneNode(true); ghost.classList.add('ghost'); document.body.appendChild(ghost);
    }
    if (ghost) {
      ghost.style.left = m.clientX + 'px'; ghost.style.top = m.clientY + 'px';
      const i = cellAt(m.clientX, m.clientY); if (i !== over) { over = i; mark(i); }
    }
  };
  const up = (u) => {
    window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
    if (ghost) {
      ghost.remove(); mark(null);
      const i = cellAt(u.clientX, u.clientY);
      if (i !== null) { if (ui.targets && ui.targets.ok.has(i)) placeOn(i); else toast('That die cannot go there'); }
      return;
    }
    if (canClick || !canDrag) { ui.die = ui.die === id ? null : id; render(); }
  };
  window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  e.preventDefault();
}

function renderEnd() {
  const objs = S.objectives;
  $app.innerHTML = `<div class="panel">
    <h2>${S.oldMaster ? (S.oldMaster.won ? `You beat the Old Master, ${S.results[0].total} to ${S.oldMaster.target}!` : `The Old Master wins, ${S.oldMaster.target} to ${S.results[0].total}.`) : `${esc(S.winnerText || S.results[0].name + ' wins')}!`}</h2>${S.tiebreak === 'secret' ? '<p class="muted">Tied on points: the higher secret score breaks the tie.</p>' : S.tiebreak === 'favor' ? '<p class="muted">Tied on points and secret score: more favor left breaks the tie.</p>' : ''}
    <table><tr><th>Player</th>${objs.map((o) => `<th>${esc(o.name)}</th>`).join('')}${(S.rivals || []).map((r) => `<th>${esc(r.name)}</th>`).join('')}${S.pioneers.length ? '<th>Pioneer</th>' : ''}${S.active.includes('flourish') ? '<th>Flourish</th>' : ''}${S.active.includes('masterwork') ? '<th>Ustad</th>' : ''}${S.active.includes('apprentice') ? '<th>Apprentice</th>' : ''}${S.active.includes('neighbors') ? '<th>Neighbors</th>' : ''}${S.active.includes('karigar') ? '<th>Unused tools</th>' : ''}<th>${S.active.includes('focal') ? 'Focal points' : 'Secret color'}</th><th>Favor</th><th>Empty</th><th>Total</th></tr>
    ${S.results.map((r) => `<tr class="${r.winner ? 'win' : ''}"><td>${esc(r.name)}${r.winner ? ' <span class="crown" title="Winner">★</span>' : ''}</td>${r.pub.map((x) => `<td>${x.pts}</td>`).join('')}${(r.riv || []).map((x) => `<td>${x.pts} <span class="muted">(${x.metric})</span></td>`).join('')}${S.pioneers.length ? `<td>${r.pio}</td>` : ''}${S.active.includes('flourish') ? `<td>${r.flo.reduce((s, f) => s + f.pts, 0)}</td>` : ''}${S.active.includes('masterwork') ? `<td>${r.ustad}</td>` : ''}${S.active.includes('apprentice') ? `<td>${r.app}</td>` : ''}${S.active.includes('neighbors') ? `<td>${r.nbr}</td>` : ''}${S.active.includes('karigar') ? `<td>${r.tools}</td>` : ''}<td>${r.priv} ${secretHtml(S.players[r.i])}</td><td>${r.favor}</td><td>${r.empty}</td><td><b>${r.total}</b></td></tr>`).join('')}</table>
    <div class="others" style="margin-top:16px">${S.players.map((p) => `<div class="other"><div class="nm">${esc(p.name)}</div>${windowHtml(p.pattern, p.window, { small: true })}</div>`).join('')}</div>
    <p><button id="again">Back to start</button></p>
  </div>`;
  document.getElementById('again').onclick = () => leaveRoom();
}

// Theme, remembered on this device. Picking a theme also switches to its default
// colors and dice; both can still be changed independently afterwards.
const THEME_DEFAULTS = { dark: ['heritage', 'classic'], light: ['heritage', 'classic'], pottery: ['heritage', 'classic'], atelier: ['heritage', 'glass'], og: ['og', 'glass'], wood: ['heritage', 'wood'], vat: ['jewel', 'nebula'] };
{
  const sel = document.getElementById('theme');
  sel.value = document.documentElement.dataset.theme;
  if (!sel.value) { sel.value = 'dark'; document.documentElement.dataset.theme = 'dark'; }
  sel.onchange = () => {
    const t = sel.value; document.documentElement.dataset.theme = t; localStorage.setItem('rz-theme', t);
    const [pal, skin] = THEME_DEFAULTS[t] || THEME_DEFAULTS.dark;
    const ps = document.getElementById('palette'), ss = document.getElementById('skin');
    ps.value = pal; ps.onchange(); ss.value = skin; ss.onchange();
  };
}

// Easter egg on the header title, remembered on this device:
// click/tap shuffles the font; Ctrl/Cmd+click or a long-press restores the default;
// Shift+click or a sideways swipe turns the drifting swirl off and on.
const TITLE_FONTS = ['rubikvinyl', 'oleo', 'pacifico', 'galada', 'hitchcut', 'gulfs', 'harlow', 'nectarine', 'blanka', 'kingred', 'lot', 'chillink'];
{
  const root = document.documentElement, title = document.querySelector('h1 .title');
  if (!TITLE_FONTS.includes(root.dataset.titlefont)) root.dataset.titlefont = TITLE_FONTS[0];
  const setFont = (f) => { root.dataset.titlefont = f; localStorage.setItem('rz-titlefont', f); };
  const toggleMotion = () => { root.dataset.titleanim = root.dataset.titleanim === 'off' ? 'on' : 'off'; localStorage.setItem('rz-titleanim', root.dataset.titleanim); };
  let start = null, timer = 0, skip = false;
  title.addEventListener('pointerdown', (e) => {
    skip = false; start = { x: e.clientX, y: e.clientY };
    clearTimeout(timer); timer = setTimeout(() => { if (start) { setFont(TITLE_FONTS[0]); skip = true; start = null; } }, 550);
  });
  title.addEventListener('pointermove', (e) => {
    if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) clearTimeout(timer);
  });
  const end = (e) => {
    clearTimeout(timer); if (!start) return;
    const dx = e.clientX - start.x, dy = e.clientY - start.y; start = null;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.5) { toggleMotion(); skip = true; }
  };
  title.addEventListener('pointerup', end);
  title.addEventListener('pointercancel', end);
  title.addEventListener('contextmenu', (e) => e.preventDefault());
  title.addEventListener('click', (e) => {
    if (skip) { skip = false; return; }
    if (e.shiftKey) return toggleMotion();
    const others = TITLE_FONTS.filter((f) => f !== root.dataset.titlefont);
    setFont(e.ctrlKey || e.metaKey ? TITLE_FONTS[0] : others[Math.floor(Math.random() * others.length)]);
  });
}

// Dice color set, remembered on this device.
{ const sel = document.getElementById('palette'); sel.value = document.documentElement.dataset.palette; sel.onchange = () => { document.documentElement.dataset.palette = sel.value; localStorage.setItem('rz-palette', sel.value); }; }

// Dice skin: purely visual, remembered on this device.
function applySkin(v) { document.body.dataset.skin = v; localStorage.setItem('gw-skin', v); }
{ const sel = document.getElementById('skin'); sel.value = localStorage.getItem('gw-skin') || 'classic'; if (!sel.value) sel.value = 'classic'; applySkin(sel.value); sel.onchange = () => applySkin(sel.value); }
// Turn clock for timed games.
setInterval(() => {
  const el = document.getElementById('clock');
  if (!el || !S || !S.deadline) return;
  const left = Math.max(0, Math.round((S.deadline - (Date.now() + clockSkew)) / 1000));
  el.textContent = `⏱ ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  el.classList.toggle('low', left <= 20);
}, 250);

// Start: who am I? Then open the room in the URL, if any.
loadMe().then(() => { const c = urlCode(); if (ME && c) connect(c); else render(); });
