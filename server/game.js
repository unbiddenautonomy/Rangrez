// Rangrez rules engine. Pure state + actions; the server wires it to sockets.
const PATTERNS = require('./patterns');
// TEMPORARY reference windows (not ours). Switch off with ENABLED in that file; see its header.
const REFERENCE = require('./reference-patterns');
const M = require('./modules');

const ROWS = 4, COLS = 5, CELLS = 20, ROUNDS = 10;
const TURN_MS = 2 * 60 * 1000; // timed mode: 2 minutes per turn
const COLORS = ['R', 'Y', 'G', 'B', 'P'];
const COLOR_NAMES = { R: 'Crimson', Y: 'Amber', G: 'Jade', B: 'Cobalt', P: 'Violet', S: 'Smoke', W: 'Rare', O: 'Ustad' };
// "a Crimson 4", "an Amber 4": the article that goes before a color name in the log.
const aColor = (c) => (/^[AEIOU]/.test(COLOR_NAMES[c]) ? 'an ' : 'a ') + COLOR_NAMES[c];

const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const d6 = () => 1 + Math.floor(Math.random() * 6);
const rc = (i) => [Math.floor(i / COLS), i % COLS];
const idx = (r, c) => r * COLS + c;
const inside = (r, c) => r >= 0 && r < ROWS && c >= 0 && c < COLS;
const orth = (i) => { const [r, c] = rc(i); return [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => [r + a, c + b]).filter(([x, y]) => inside(x, y)).map(([x, y]) => idx(x, y)); };
const around = (i) => { const out = []; const [r, c] = rc(i); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if ((a || b) && inside(r + a, c + b)) out.push(idx(r + a, c + b)); return out; };
const diag = (i) => { const [r, c] = rc(i); return [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([a, b]) => [r + a, c + b]).filter(([x, y]) => inside(x, y)).map(([x, y]) => idx(x, y)); };
const isEdge = (i) => { const [r, c] = rc(i); return r === 0 || c === 0 || r === ROWS - 1 || c === COLS - 1; };
const patternCell = (p, i) => { const ch = p.rows[Math.floor(i / COLS)][i % COLS]; return ch === '.' ? null : ch; };

// ---------- Public objectives (original names; scoring concepts common to the genre) ----------
const rowsOf = (w) => [...Array(ROWS)].map((_, r) => [...Array(COLS)].map((_, c) => w[idx(r, c)]));
const colsOf = (w) => [...Array(COLS)].map((_, c) => [...Array(ROWS)].map((_, r) => w[idx(r, c)]));
// Ustad dice show symbols: each symbol counts as its own value.
const keyOf = (d, key) => (key === 'value' && d.sym ? 'u' + d.sym : d[key]);
const allDistinct = (line, key) => line.every(Boolean) && new Set(line.map((d) => keyOf(d, key))).size === line.length;
const countBy = (w, key, vals) => vals.map((v) => w.filter((d) => d && d[key] === v).length);
const OBJECTIVES = {
  prismRows: { name: 'Prismatic Rows', text: 'Full rows with no repeated color', pts: '6 each', score: (w) => 6 * rowsOf(w).filter((l) => allDistinct(l, 'color')).length },
  prismCols: { name: 'Prismatic Columns', text: 'Full columns with no repeated color', pts: '5 each', score: (w) => 5 * colsOf(w).filter((l) => allDistinct(l, 'color')).length },
  numRows: { name: 'Numeral Rows', text: 'Full rows with no repeated value', pts: '5 each', score: (w) => 5 * rowsOf(w).filter((l) => allDistinct(l, 'value')).length },
  numCols: { name: 'Numeral Columns', text: 'Full columns with no repeated value', pts: '4 each', score: (w) => 4 * colsOf(w).filter((l) => allDistinct(l, 'value')).length },
  lowPair: { name: 'Dawn Pairs', text: 'Sets of one 1 and one 2', pts: '2 per set', score: (w) => 2 * Math.min(...countBy(w, 'value', [1, 2])) },
  midPair: { name: 'Noon Pairs', text: 'Sets of one 3 and one 4', pts: '2 per set', score: (w) => 2 * Math.min(...countBy(w, 'value', [3, 4])) },
  highPair: { name: 'Dusk Pairs', text: 'Sets of one 5 and one 6', pts: '2 per set', score: (w) => 2 * Math.min(...countBy(w, 'value', [5, 6])) },
  allValues: { name: 'Full Count', text: 'Sets of all six values', pts: '5 per set', score: (w) => 5 * Math.min(...countBy(w, 'value', [1, 2, 3, 4, 5, 6])) },
  allColors: { name: 'Full Palette', text: 'Sets of all five colors', pts: '4 per set', score: (w) => 4 * Math.min(...countBy(w, 'color', COLORS)) },
  chains: { name: 'Leaded Chains', text: 'Dice diagonally touching a die of the same color', pts: '1 each', score: (w) => w.filter((d, i) => d && diag(i).some((j) => w[j] && w[j].color === d.color)).length },
};

// Objectives from modules (Mirror, Smoke) live alongside the standard ones.
const OBJ = (id) => OBJECTIVES[id] || M.MIRROR_OBJECTIVES[id] || M.SMOKE_OBJECTIVES[id] || M.TOIL_OBJECTIVES[id];
const RIVAL = (id) => M.RIVALS[id] || M.SMOKE_RIVALS[id];

// ---------- Tools (original names; effects common to the genre) ----------
const TOOLS = {
  chisel: { name: 'Chisel', text: 'Raise or lower a pool die by 1 (no wrapping 6↔1), then you must draft that die.' },
  recast: { name: 'Recast', text: 'Reroll a pool die, then you must draft that die.' },
  flip: { name: 'Turn the Glass', text: 'Flip a pool die to its opposite face (1↔6, 2↔5, 3↔4), then you must draft that die.' },
  leadKnife: { name: 'Lead Knife', text: 'Move one die in your window, ignoring color restrictions.' },
  file: { name: "Glazier's File", text: 'Move one die in your window, ignoring value restrictions.' },
  swapTrack: { name: 'Time Pane', text: 'Swap a pool die with a die on the round track, then you must draft it.' },
  stir: { name: 'Stir the Kiln', text: 'Reroll every die in the pool. Only on your second turn of a round, before drafting.' },
  loose: { name: 'Loose Pane', text: 'Place your drafted die on a square not touching any other die.' },
  // Private reserves only
  resSwap: { name: 'Bench Swap', text: 'Swap a pool die with one of your reserve dice, then you must draft the die you put in the pool.', module: 'reserve' },
  resRoll: { name: 'Warm the Bench', text: 'Reroll 1 or 2 of your reserve dice.', module: 'reserve' },
  resFresh: { name: 'Fresh Batch', text: 'Put 2 of your reserve dice back in the bag, then draw and roll 2 new ones into your reserve.', module: 'reserve' },
  // Smoke glass only
  smokeMatch: { name: 'Smoke Mirror', text: 'Set a pool die to the value of a gray die in your window, then you must draft it.', module: 'smoke' },
  smokeEcho: { name: 'Smoke Echo', text: 'Set a pool die to the value of a gray die in the pool, then you must draft it.', module: 'smoke' },
  smokeSwap: { name: 'Smoke Trade', text: 'Swap a gray die in your window with a non-gray pool die (the new die must fit there).', module: 'smoke' },
};
const CORE_TOOLS = Object.keys(TOOLS).filter((id) => !TOOLS[id].module);

// Patterns entered by the user (e.g. from cards they own). Kept in memory, loaded/saved by the server.
let customPatterns = [];
function setCustomPatterns(list) { customPatterns = list; }
function validatePattern(p) {
  const name = String(p.name || '').trim().slice(0, 40);
  const difficulty = +p.difficulty;
  if (!name) throw new Error('Pattern needs a name');
  if (![3, 4, 5, 6].includes(difficulty)) throw new Error('Difficulty must be 3, 4, 5 or 6');
  const rows = Array.isArray(p.rows) ? p.rows.map((r) => String(r).toUpperCase()) : [];
  if (rows.length !== ROWS || rows.some((r) => !/^[.RYGBP1-6]{5}$/.test(r))) throw new Error('Rows must be 4 strings of 5 characters using . R Y G B P 1-6');
  return { name, difficulty, rows };
}

function newGameState() {
  return { phase: 'lobby', players: [], round: 0, order: [], turn: 0, pool: [], track: [], bag: [], objectives: [], tools: [], log: [], nextDieId: 1, results: null, firstPlayer: 0 };
}

function addPlayer(g, id, name) {
  if (g.phase !== 'lobby') throw new Error('Game already started');
  if (g.players.length >= 6) throw new Error('Room is full (6 players)');
  g.players.push({ id, name, window: Array(CELLS).fill(null), pattern: null, choices: [], favor: 0, secret: null, connected: true, placed: false, toolUsed: false, reserve: [], placedReserve: false });
}

// Private reserves module: each player also has 10 dice of their own (2 per color),
// one turn per round, and a smaller shared draft (players + 1 dice).
const isDuel = (g) => M.on(g, 'reserve');
const RESERVE_PER_COLOR = 2;

function log(g, msg) { g.log.push(msg); if (g.log.length > 60) g.log.shift(); }

function start(g) {
  if (g.phase !== 'lobby') throw new Error('Already started');
  if (g.players.length < 1) throw new Error('Need players');
  g.active = M.activeModules(g);
  if (g.players.length === 6 && !M.on(g, 'focal') && !M.on(g, 'rareGlass')) throw new Error('With 6 players, tick Focal points or Rare glass: there are only 5 secret colors');
  // Snapshot the pattern set for this game: built-in, custom (user-entered), or both.
  let set = g.patternSet || 'original';
  if (set === 'reference' && !REFERENCE.ENABLED) set = 'original';
  const list = set === 'reference' ? REFERENCE.PATTERNS
    : [...(set !== 'custom' ? PATTERNS : []), ...(set !== 'original' ? customPatterns : [])];
  if (!list.length) throw new Error('No custom patterns saved yet. Add some in the pattern editor or pick another set.');
  g.patterns = Object.fromEntries(list.map((p) => [p.id, p]));
  g.phase = 'choosing';
  // Deal each player one pattern per difficulty tier (4 choices), falling back to any unused pattern.
  const unused = shuffle([...list]);
  const take = (pred) => { const k = unused.findIndex(pred); return k >= 0 ? unused.splice(k, 1)[0] : null; };
  const rares = shuffle(Object.keys(M.RARE_SECRETS)), insps = shuffle(Object.keys(M.INSPIRATIONS));
  const secrets = shuffle([...COLORS]), focals = shuffle(Object.keys(M.FOCALS)), flo = shuffle(Object.keys(M.FLOURISHES));
  g.players.forEach((p, i) => {
    p.choices = [3, 4, 5, 6].map((d) => take((x) => x.difficulty === d) || take(() => true) || list[Math.floor(Math.random() * list.length)]).map((x) => x.id);
    p.choices = [...new Set(p.choices)];
    if (M.on(g, 'focal')) { p.secret = null; p.focal = focals[i % focals.length]; }
    else if (M.on(g, 'rareGlass')) { p.secret = null; p.rareSecret = rares[i % rares.length]; }
    else p.secret = secrets[i];
    // The Old Master's apprentice gets two secret colors and scores the better one.
    if (M.on(g, 'oldMaster') && p.secret) p.secret2 = secrets[(i + 1) % COLORS.length];
    if (M.on(g, 'inspiration')) { p.insp = insps[i % insps.length]; p.inspUsed = false; }
    if (M.on(g, 'flourish')) p.flourishOffer = flo.splice(0, 2);
    p.flourishes = [];
    p.appHand = []; p.appCells = []; p.appCovered = [];
  });
  // Public objectives: Rivalry takes one of the three slots; Mirror shuffles its cards in and guarantees one.
  // Smoke glass takes one slot for a gray-dice objective. Mirror cards never come with the objective they clash with.
  const std = shuffle(Object.keys(OBJECTIVES)), mir = shuffle(Object.keys(M.MIRROR_OBJECTIVES));
  // Neighbor objectives leave just 1 normal objective. Toil works like Mirror (shuffled in, one guaranteed).
  const nPub = M.on(g, 'neighbors') ? 1 : 3 - (M.on(g, 'rivalry') ? 1 : 0);
  const toil = shuffle(Object.keys(M.TOIL_OBJECTIVES).filter((id) => !M.TOIL_OBJECTIVES[id].module || M.on(g, M.TOIL_OBJECTIVES[id].module)));
  const objs = M.on(g, 'smoke') ? [shuffle(Object.keys(M.SMOKE_OBJECTIVES))[0]] : [];
  if (M.on(g, 'mirror')) objs.push(mir[0]);
  if (M.on(g, 'toil')) objs.push(toil[0]);
  objs.splice(nPub);
  for (const id of shuffle([...std, ...(M.on(g, 'mirror') ? mir.slice(1) : []), ...(M.on(g, 'toil') ? toil.slice(1) : [])])) {
    if (objs.length >= nPub) break;
    const clash = objs.some((o) => (M.CLASHES[o] || []).includes(id) || (M.CLASHES[id] || []).includes(o));
    if (!clash) objs.push(id);
  }
  g.objectives = objs;
  g.rivals = M.on(g, 'rivalry') ? shuffle([...Object.keys(M.RIVALS), ...(M.on(g, 'smoke') ? Object.keys(M.SMOKE_RIVALS) : [])]).slice(0, 1) : [];
  g.pioneers = M.on(g, 'pioneer') ? shuffle(Object.keys(M.PIONEERS)).slice(0, 3) : [];
  g.claims = {};
  // Neighbor objectives: card k sits between player k (their right column) and player k+1 (their left column).
  const nb = shuffle(Object.keys(M.NEIGHBOR_OBJECTIVES));
  g.neighborCards = M.on(g, 'neighbors') ? g.players.map((_, k) => nb[k % nb.length]) : [];
  // Apprentices: a deck and a face-up discard pile (favor cards are left out when nobody has favor).
  const noFavor = M.on(g, 'oldMaster') && !M.on(g, 'rareGlass') && !M.on(g, 'inspiration');
  g.appDeck = M.on(g, 'apprentice') ? shuffle(Object.keys(M.APPRENTICES).filter((id) => !(noFavor && M.APPRENTICES[id].favor))) : [];
  g.appDiscard = g.appDeck.length ? [g.appDeck.pop()] : [];
  // Ustad board: 6 slots, each with a color entry and a value entry; 4+ players get a second Ustad die per slot.
  if (M.on(g, 'masterwork')) {
    const syms = shuffle(Object.keys(M.USTAD)), cols = shuffle([...COLORS, '*']), vals = shuffle([1, 2, 3, 4, 5, 6]);
    const mk = (sym) => ({ id: g.nextDieId++, color: 'O', value: 0, sym, rot: 0 });
    g.ustad = syms.map((sym, k) => ({ sym, color: cols[k], value: vals[k], colorFilled: null, valueFilled: null, favor: M.USTAD_FAVOR[k], masters: g.players.length >= 4 ? [mk(sym), mk(sym)] : [mk(sym)] }));
  } else g.ustad = [];
  // Tools: reserves swap Stir the Kiln for their own tools; smoke takes one slot; rare glass replaces one tool;
  // the Old Master's difficulty sets how many tools you get (1 = hardest).
  let nTools = M.on(g, 'oldMaster') ? Math.min(5, Math.max(1, +g.soloTools || 3)) : 3;
  if (M.on(g, 'rareGlass')) nTools = Math.max(1, nTools - 1);
  const toolDeck = shuffle([...CORE_TOOLS.filter((id) => !(isDuel(g) && id === 'stir')), ...(isDuel(g) ? ['resSwap', 'resRoll', 'resFresh'] : [])]);
  const toolIds = M.on(g, 'smoke') ? [shuffle(['smokeMatch', 'smokeEcho', 'smokeSwap'])[0], ...toolDeck.slice(0, nTools - 1)] : toolDeck.slice(0, nTools);
  g.tools = toolIds.map((id) => ({ id, used: false }));
  g.smokeBoard = M.on(g, 'smoke') ? shuffle(Object.keys(M.SMOKE_BOARDS))[0] : null;
  g.smokeSupply = M.on(g, 'smoke') ? ROUNDS : 0;
  g.rareBoard = M.on(g, 'rareGlass') ? shuffle(Object.keys(M.RARE_BOARDS))[0] : null;
  g.rare = M.on(g, 'rareGlass') ? [...Array(M.RARE_SLOTS)].map(() => ({ id: g.nextDieId++, color: 'W', value: d6() })) : [];
  if (isDuel(g)) {
    // The shared bag holds exactly what the drafts need: (players + 1) dice a round.
    const per = ROUNDS * (g.players.length + 1) / COLORS.length;
    g.bag = shuffle(COLORS.flatMap((c) => Array(per).fill(c)));
    g.players.forEach((p) => { p.reserve = COLORS.flatMap((c) => Array(RESERVE_PER_COLOR).fill(c)).map((color) => ({ id: g.nextDieId++, color, value: d6() })); });
  } else if (M.on(g, 'smoke') && !M.on(g, 'oldMaster')) {
    // Smoke glass bag: fewer colored dice, and some gray ones mixed in.
    const N = g.players.length;
    g.bag = shuffle([...COLORS.flatMap((c) => Array(4 * N + 2).fill(c)), ...Array(N + 2).fill('S')]);
  } else g.bag = shuffle(COLORS.flatMap((c) => Array(Math.max(18, 4 * g.players.length + 2)).fill(c)));
  g.firstPlayer = Math.floor(Math.random() * g.players.length);
  log(g, 'Everyone picks a window pattern.');
}

function choosePattern(g, pi, patternId, keep) {
  if (g.phase !== 'choosing') throw new Error('Not choosing patterns now');
  const p = g.players[pi];
  const id = p.choices.find((c) => String(c) === String(patternId));
  if (id === undefined) throw new Error('Not one of your choices');
  p.pattern = id; patternId = id; p.favor = g.patterns[patternId].difficulty;
  // Solo vs the Old Master: tools are paid with dice, so no favor (unless Rare glass or Inspiration need it).
  if (M.on(g, 'oldMaster') && !M.on(g, 'rareGlass') && !M.on(g, 'inspiration')) p.favor = 0;
  // Karigar: no favor; each tool has 3 uses per player instead.
  if (M.on(g, 'karigar')) { p.favor = 0; p.toolLeft = Object.fromEntries(g.tools.map((t) => [t.id, 3])); }
  if (p.insp === 'thrift') p.favor = Math.max(0, p.favor - 1);
  // Apprentices: 2 open squares of your window become apprentice squares, and the window gives 1 less favor.
  if (M.on(g, 'apprentice')) {
    const pat = g.patterns[id], open = shuffle([...Array(CELLS).keys()].filter((i) => !patternCell(pat, i)));
    p.appCells = (open.length >= 2 ? open : shuffle([...Array(CELLS).keys()])).slice(0, 2);
    p.favor = Math.max(0, p.favor - 1);
  }
  // Flourish: every pattern you keep earns a favor token now, and scores (or costs) its points at the end.
  if (p.flourishOffer) { p.flourishes = p.flourishOffer.filter((f) => Array.isArray(keep) && keep.includes(f)); p.favor += p.flourishes.length; }
  if (g.players.every((x) => x.pattern !== null)) beginRound(g, 1);
}

// Karigar: no two pool dice may share color and value. Reroll a duplicate to a free value of its color;
// if all 6 values of that color are taken, swap its color with a bag die of a color that still has room.
function uniquePool(g) {
  const free = (c, d) => [1, 2, 3, 4, 5, 6].filter((v) => !g.pool.some((x) => x !== d && x.color === c && x.value === v));
  for (const d of g.pool) {
    if (!COLORS.includes(d.color) || !g.pool.some((x) => x !== d && x.color === d.color && x.value === d.value)) continue;
    let opts = free(d.color, d);
    if (!opts.length) {
      const roomy = COLORS.filter((c) => free(c, d).length);
      const bi = g.bag.findIndex((c) => roomy.includes(c));
      const c = bi >= 0 ? g.bag[bi] : roomy[Math.floor(Math.random() * roomy.length)];
      if (bi >= 0) g.bag[bi] = d.color;
      d.color = c; opts = free(c, d);
    }
    d.value = opts[Math.floor(Math.random() * opts.length)];
  }
}
function drawDie(g) { const color = g.bag.length ? g.bag.pop() : COLORS[Math.floor(Math.random() * 5)]; return { id: g.nextDieId++, color, value: d6() }; }

function beginRound(g, n) {
  g.phase = 'playing'; g.round = n;
  const N = g.players.length, s = (g.firstPlayer + n - 1) % N;
  const fwd = [...Array(N)].map((_, i) => (s + i) % N);
  g.order = isDuel(g) ? fwd : [...fwd, ...[...fwd].reverse()];
  g.turn = 0;
  const size = M.on(g, 'oldMaster') ? 4 : isDuel(g) ? N + 1 : 2 * N + 1;
  // Smoke glass: one gray die from the supply is always in the pool.
  const smoke = M.on(g, 'smoke') && g.smokeSupply > 0;
  g.pool = [...Array(size - (smoke ? 1 : 0))].map(() => drawDie(g));
  // Karigar: no two identical dice (same color and value) in the pool.
  if (M.on(g, 'karigar')) uniquePool(g);
  if (smoke) { g.smokeSupply--; g.pool.push({ id: g.nextDieId++, color: 'S', value: d6() }); }
  g.players.forEach((p) => { if (p.insp && M.INSPIRATIONS[p.insp].per === 'round') p.inspUsed = false; p.thriftUsed = false; });
  resetTurn(g);
  log(g, `Round ${n} begins.`);
}

function resetTurn(g) {
  g.players.forEach((p) => { p.placed = false; p.placedReserve = false; p.toolUsed = false; p.extraPlace = false; p.appTurn = false; p.turnIgnoreColor = false; p.turnIgnoreValue = false; p.extraDraft = false; p.freeTool = false; }); g.lock = null;
  g.deadline = g.mode === 'timed' && g.phase === 'playing' ? Date.now() + TURN_MS : null;
}

// Timed mode: if the clock ran out, the current player passes (keeping anything already placed).
function timeout(g) {
  if (g.phase !== 'playing' || !g.deadline || Date.now() < g.deadline) return false;
  const pi = current(g);
  log(g, `${g.players[pi].name} ran out of time.`);
  // Karigar: you must take a die every turn, so the clock takes one for you (placed, or breaking a square).
  if (M.on(g, 'karigar')) forceEndTurn(g, pi); else endTurn(g, true);
  return true;
}
const current = (g) => g.order[g.turn];
// With private reserves everyone has one turn a round, so it always counts as the "last" turn for Stir the Kiln.
const isSecondTurn = (g) => isDuel(g) || g.turn >= g.players.length;

function checkPlacement(win, pattern, die, cell, opt = {}) {
  if (cell < 0 || cell >= CELLS || win[cell]) return 'That square is taken';
  const empty = win.every((d) => !d);
  // Your first die can go on any square; every later die must touch one already placed.
  if (empty) { /* anywhere */ }
  else if (opt.noAdj) { if (around(cell).some((j) => win[j])) return 'Loose Pane: the square must not touch any die'; }
  else if (!around(cell).some((j) => win[j])) return 'Dice must touch an existing die (including diagonally)';
  const req = patternCell(pattern, cell);
  // Rare dice ignore color squares; gray dice follow the game's smoke placement card.
  if (req && COLORS.includes(req) && !opt.ignoreColor && die.color !== 'W' && die.color !== req) return `That square needs ${COLOR_NAMES[req]}`;
  if (die.color === 'S' && opt.smoke && !M.SMOKE_BOARDS[opt.smoke].ok(win, cell, pattern)) return `Smoke card: ${M.SMOKE_BOARDS[opt.smoke].text}`;
  if (req && /[1-6]/.test(req) && !opt.ignoreValue && die.value !== +req) return `That square needs a ${req}`;
  for (const j of orth(cell)) {
    if (!win[j]) continue;
    if (win[j].color === die.color) return 'Same colors cannot sit side by side';
    if (win[j].value === die.value) return 'Same values cannot sit side by side';
  }
  return null;
}

function useFavor(g, p, toolId, a = {}) {
  const t = g.tools.find((x) => x.id === toolId);
  if (!t || t.gone) throw new Error('That tool is not in this game');
  if (p.toolUsed) throw new Error('You already used a tool this turn');
  if (p.toolLeft) {
    if (!(p.toolLeft[toolId] > 0)) throw new Error('No uses left on that tool');
    return () => { p.toolLeft[toolId]--; t.used = true; p.toolUsed = true; log(g, `${p.name} used ${TOOLS[toolId].name}.`); };
  }
  // Solo vs the Old Master: give up a pool die of the tool's color instead of favor; the tool is then gone.
  if (a.payDieId) {
    if (!M.on(g, 'oldMaster')) throw new Error('Paying with dice is only for the Old Master solo game');
    const d = g.pool.find((x) => x.id === a.payDieId);
    if (!d) throw new Error('Pick a pool die to pay with');
    if (d.color !== M.TOOL_COLORS[toolId]) throw new Error(`${TOOLS[toolId].name} is paid with a ${COLOR_NAMES[M.TOOL_COLORS[toolId]]} die`);
    if (d.id === a.dieId) throw new Error('You cannot pay with the die the tool changes');
    return () => { g.pool = g.pool.filter((x) => x.id !== d.id); t.gone = true; t.used = true; p.toolUsed = true; log(g, `${p.name} gave up ${aColor(d.color)} die to use ${TOOLS[toolId].name}.`); };
  }
  if (p.freeTool) return () => { p.freeTool = false; t.used = true; p.toolUsed = true; log(g, `${p.name} used ${TOOLS[toolId].name} (free).`); };
  const normal = t.used ? 2 : 1, thrift = p.insp === 'thrift' && !p.thriftUsed && normal === 2;
  const cost = thrift ? 1 : normal;
  if (p.favor < cost) throw new Error(`Needs ${cost} favor token${cost > 1 ? 's' : ''}`);
  return () => { p.favor -= cost; t.used = true; p.toolUsed = true; if (thrift) p.thriftUsed = true; log(g, `${p.name} used ${TOOLS[toolId].name} (${cost} favor).`); };
}

function act(g, pi, a) {
  if (g.phase !== 'playing') throw new Error('Game is not in play');
  if (current(g) !== pi) throw new Error('Not your turn');
  const p = g.players[pi], pat = g.patterns[p.pattern];
  const poolDie = (id) => { const d = g.pool.find((x) => x.id === id); if (!d) throw new Error('Die not in pool'); return d; };

  if (a.type === 'place' && a.from === 'reserve') {
    if (!isDuel(g)) throw new Error('No reserve dice in this mode');
    if (p.placedReserve) throw new Error('You already placed a reserve die this turn');
    if (a.tool === 'loose') throw new Error('Loose Pane only works on a drafted die');
    const d = p.reserve.find((x) => x.id === a.dieId); if (!d) throw new Error('Die not in your reserve');
    const err = checkPlacement(p.window, pat, d, a.cell, { smoke: g.smokeBoard });
    if (err) throw new Error(err);
    p.window[a.cell] = d; p.reserve = p.reserve.filter((x) => x.id !== d.id); p.placedReserve = true; covered(g, p, a.cell);
    log(g, `${p.name} placed ${aColor(d.color)} ${d.value} from their reserve.`);
    return;
  }
  if (a.type === 'place') {
    // Inspiration: Haste places a second drafted die; Insight / Colorist ignore one restriction (once a game).
    const insp = a.insp && a.insp === p.insp ? a.insp : null;
    if (insp && p.inspUsed) throw new Error('You already used your inspiration');
    if (insp && !['haste', 'insight', 'colorist'].includes(insp)) throw new Error('That inspiration is not used while placing');
    const extra = p.placed && insp !== 'haste' && p.extraDraft;
    if (p.placed && insp !== 'haste' && !extra) throw new Error('You already placed a die this turn');
    if (g.lock && g.lock !== a.dieId) throw new Error('You must draft the die you changed');
    const d = poolDie(a.dieId);
    let commit = null;
    if (a.tool === 'loose' && !p.window.some(Boolean)) throw new Error('Loose Pane needs at least one die already in your window');
    if (a.tool === 'loose') commit = useFavor(g, p, 'loose', a);
    const err = checkPlacement(p.window, pat, d, a.cell, { anywhere: M.on(g, 'karigar'), noAdj: a.tool === 'loose' && p.window.some(Boolean), smoke: g.smokeBoard, ignoreValue: insp === 'insight' || p.turnIgnoreValue, ignoreColor: insp === 'colorist' || p.turnIgnoreColor });
    if (err) throw new Error(err);
    if (commit) commit();
    if (insp) { p.inspUsed = true; log(g, `${p.name} used ${M.INSPIRATIONS[insp].name}.`); }
    if (extra) p.extraDraft = false;
    p.window[a.cell] = d; g.pool = g.pool.filter((x) => x.id !== d.id); p.placed = true; g.lock = null; covered(g, p, a.cell);
    log(g, `${p.name} placed ${aColor(d.color)} ${d.value}.`);
    return;
  }
  if (a.type === 'rare') {
    // Rare glass: pay favor by the board's rule, take a rare die and place it (color rules ignored, values apply).
    if (!M.on(g, 'rareGlass')) throw new Error('No rare glass in this game');
    if (M.rareAt(p.window) >= 0) throw new Error('You already have a rare die in your window');
    const d = g.rare.find((x) => x.id === a.dieId); if (!d) throw new Error('Pick a rare die');
    const cost = M.RARE_BOARDS[g.rareBoard].cost(p.window, a.cell);
    if (p.favor < cost) throw new Error(`That rare die costs ${cost} favor here`);
    const err = checkPlacement(p.window, pat, d, a.cell, { smoke: g.smokeBoard });
    if (err) throw new Error(err);
    p.favor -= cost; p.window[a.cell] = d; g.rare = g.rare.filter((x) => x.id !== d.id); covered(g, p, a.cell);
    log(g, `${p.name} placed a rare ${d.value} (${cost} favor).`);
    if (!g.rare.length) g.rare = [...Array(M.RARE_SLOTS)].map(() => ({ id: g.nextDieId++, color: 'W', value: d6() }));
    return;
  }
  if (a.type === 'master') {
    // Ustad dice: give your drafted die to a matching open entry, take that slot's Ustad die and place it.
    if (!M.on(g, 'masterwork')) throw new Error('No Ustad dice in this game');
    if (p.placed) throw new Error('You already placed a die this turn');
    if (g.lock && g.lock !== a.dieId) throw new Error('You must draft the die you changed');
    const d = poolDie(a.dieId), slot = g.ustad[a.slot];
    if (!slot || !slot.masters.length) throw new Error('No Ustad die left in that slot');
    if (a.entry === 'color') { if (slot.colorFilled) throw new Error('That entry is taken'); if (slot.color !== '*' && d.color !== slot.color) throw new Error(`That entry needs a ${COLOR_NAMES[slot.color]} die`); if (d.color === 'S') throw new Error('Gray dice cannot fill an Ustad entry'); }
    else if (a.entry === 'value') { if (slot.valueFilled) throw new Error('That entry is taken'); if (d.value !== slot.value) throw new Error(`That entry needs a ${slot.value}`); }
    else throw new Error('Pick the color or value entry');
    const m = { ...slot.masters[0], rot: ((+a.rot || 0) % 4 + 4) % 4 };
    const err = checkPlacement(p.window, pat, m, a.cell, { ignoreValue: true, smoke: g.smokeBoard });
    if (err) throw new Error(err);
    slot.masters.shift(); slot[a.entry + 'Filled'] = d;
    g.pool = g.pool.filter((x) => x.id !== d.id); p.window[a.cell] = m; p.placed = true; g.lock = null; p.favor += slot.favor;
    log(g, `${p.name} took the Ustad die ${M.USTAD[m.sym].name}${slot.favor ? ` (+${slot.favor} favor)` : ''}.`);
    covered(g, p, a.cell);
    return;
  }
  if (a.type === 'appPick') {
    // Keep one of the two offered apprentice cards (the other is discarded), or take the face-up discard.
    if (!p.appOffer) throw new Error('No apprentice card to take');
    if (a.choice === 'discard') { if (!g.appDiscard.length) throw new Error('The discard pile is empty'); p.appHand.push(g.appDiscard.pop()); g.appDeck.push(...p.appOffer); }
    else { const k = +a.choice; if (!p.appOffer[k]) throw new Error('Pick a card'); p.appHand.push(p.appOffer[k]); p.appOffer.filter((_, j) => j !== k).forEach((c) => g.appDiscard.push(c)); }
    p.appOffer = null; log(g, `${p.name} took an apprentice card.`);
    return;
  }
  if (a.type === 'appUse') {
    const id = a.card, card = M.APPRENTICES[id];
    if (!card || !p.appHand.includes(id) || card.use !== 'discard') throw new Error('You cannot use that card');
    const done = () => { p.appHand.splice(p.appHand.indexOf(id), 1); g.appDiscard.push(id); log(g, `${p.name} used the apprentice card ${card.name}.`); };
    if (card.die) {
      if (p.placed) throw new Error('Use this before drafting');
      const d = poolDie(a.dieId);
      if (id === 'nudge') { const v = d.value + (a.dir > 0 ? 1 : -1); if (v < 1 || v > 6) throw new Error('Cannot go past 1 or 6'); d.value = v; }
      else if (id === 'flip') d.value = 7 - d.value; else d.value = d6();
      g.lock = d.id;
    } else if (id === 'freeColor') p.turnIgnoreColor = true;
    else if (id === 'freeValue') p.turnIgnoreValue = true;
    else if (id === 'extraDraft') p.extraDraft = true;
    else if (id === 'favor') p.favor += 2;
    else if (id === 'freeTool') p.freeTool = true;
    done();
    return;
  }
  if (a.type === 'inspire') {
    // Inspiration abilities that change the pool: Fortune (reroll) and Barter (swap with the round track).
    if (!p.insp || p.insp !== a.insp) throw new Error('That is not your inspiration');
    if (p.inspUsed) throw new Error(M.INSPIRATIONS[p.insp].per === 'round' ? 'Already used this round' : 'Already used this game');
    if (p.placed) throw new Error('Use this before drafting');
    const d = poolDie(a.dieId);
    if (a.insp === 'luck') { d.value = d6(); g.lock = d.id; }
    else if (a.insp === 'barter') {
      if (p.favor < 1) throw new Error('Barter costs 1 favor');
      const r = g.track[a.trackRound]; const td = r && r.find((x) => x.id === a.trackDieId);
      if (!td) throw new Error('Pick a die on the round track');
      p.favor -= 1; g.pool[g.pool.indexOf(d)] = td; r[r.indexOf(td)] = d; g.lock = td.id;
    } else throw new Error('That inspiration is used while placing');
    p.inspUsed = true; log(g, `${p.name} used ${M.INSPIRATIONS[a.insp].name}.`);
    return;
  }
  if (a.type === 'tool') {
    const commit = useFavor(g, p, a.tool, a);
    const needUnplaced = () => { if (p.placed) throw new Error('Use this before drafting'); };
    switch (a.tool) {
      case 'chisel': { needUnplaced(); const d = poolDie(a.dieId); const v = d.value + (a.dir > 0 ? 1 : -1); if (v < 1 || v > 6) throw new Error('Cannot go past 1 or 6'); commit(); d.value = v; g.lock = d.id; break; }
      case 'recast': { needUnplaced(); const d = poolDie(a.dieId); commit(); d.value = d6(); g.lock = d.id; break; }
      case 'flip': { needUnplaced(); const d = poolDie(a.dieId); commit(); d.value = 7 - d.value; g.lock = d.id; break; }
      case 'swapTrack': {
        needUnplaced(); const d = poolDie(a.dieId);
        const r = g.track[a.trackRound]; const td = r && r.find((x) => x.id === a.trackDieId);
        if (!td) throw new Error('Pick a die on the round track');
        commit(); g.pool[g.pool.indexOf(d)] = td; r[r.indexOf(td)] = d; g.lock = td.id; break;
      }
      case 'stir': {
        if (!isSecondTurn(g)) throw new Error('Only on your second turn of the round');
        needUnplaced(); commit(); g.pool.forEach((d) => { d.value = d6(); }); break;
      }
      case 'leadKnife': case 'file': {
        const d = p.window[a.from]; if (!d) throw new Error('Pick a die in your window to move');
        const w = [...p.window]; w[a.from] = null;
        const err = a.to === a.from ? 'Pick a different square' : checkPlacement(w, pat, d, a.to, a.tool === 'leadKnife' ? { ignoreColor: true, smoke: g.smokeBoard } : { ignoreValue: true, smoke: g.smokeBoard });
        if (err) throw new Error(err);
        commit(); w[a.to] = d; p.window = w; break;
      }
      case 'resSwap': {
        needUnplaced(); const d = poolDie(a.dieId); const rd = (p.reserve || []).find((x) => x.id === (a.resDieIds || [])[0]);
        if (!rd) throw new Error('Pick one of your reserve dice too');
        commit(); g.pool[g.pool.indexOf(d)] = rd; p.reserve[p.reserve.indexOf(rd)] = d; g.lock = rd.id; break;
      }
      case 'resRoll': {
        const ids = (a.resDieIds || []).slice(0, 2), ds = (p.reserve || []).filter((x) => ids.includes(x.id));
        if (!ds.length) throw new Error('Pick 1 or 2 of your reserve dice');
        commit(); ds.forEach((d) => { d.value = d6(); }); break;
      }
      case 'resFresh': {
        const ids = (a.resDieIds || []).slice(0, 2), ds = (p.reserve || []).filter((x) => ids.includes(x.id));
        if (ds.length !== 2) throw new Error('Pick 2 of your reserve dice');
        commit(); p.reserve = p.reserve.filter((x) => !ids.includes(x.id)); ds.forEach((d) => g.bag.splice(Math.floor(Math.random() * (g.bag.length + 1)), 0, d.color));
        p.reserve.push(drawDie(g), drawDie(g)); break;
      }
      case 'smokeMatch': case 'smokeEcho': {
        needUnplaced(); const d = poolDie(a.dieId);
        const src = a.tool === 'smokeMatch' ? p.window.filter((x) => x && x.color === 'S') : g.pool.filter((x) => x.color === 'S' && x.id !== d.id);
        const gd = src.find((x) => x.id === a.grayId) || src[0];
        if (!gd) throw new Error(a.tool === 'smokeMatch' ? 'Pick a gray die in your window' : 'There must be another gray die in the pool');
        commit(); d.value = gd.value; g.lock = d.id; break;
      }
      case 'smokeSwap': {
        needUnplaced(); const d = poolDie(a.dieId); const gd = p.window[a.from];
        if (!gd || gd.color !== 'S') throw new Error('Pick a gray die in your window');
        if (d.color === 'S') throw new Error('Pick a non-gray pool die');
        const w = [...p.window]; w[a.from] = null;
        const err = w.some(Boolean) ? checkPlacement(w, pat, d, a.from, { smoke: g.smokeBoard }) : null;
        if (err) throw new Error(err);
        commit(); w[a.from] = d; p.window = w; g.pool[g.pool.indexOf(d)] = gd; break;
      }
      case 'loose': throw new Error('Loose Pane is used while placing a die');
      default: throw new Error('Unknown tool');
    }
    return;
  }
  if (a.type === 'break') {
    // Karigar: a die that fits nowhere breaks a square (crossed out, −1 at the end).
    if (!M.on(g, 'karigar')) throw new Error('Breaking squares is only in Karigar games');
    if (p.placed) throw new Error('You already took a die this turn');
    if (g.lock && g.lock !== a.dieId) throw new Error('You must take the die you changed');
    const d = poolDie(a.dieId);
    if (a.cell < 0 || a.cell >= CELLS || p.window[a.cell]) throw new Error('Pick an empty square to break');
    if (canPlaceAnywhere(g, p, d)) throw new Error('That die still fits somewhere: you can only break a square when it fits nowhere');
    g.pool = g.pool.filter((x) => x.id !== d.id); p.window[a.cell] = { id: g.nextDieId++, color: 'K', value: 0, broken: true }; p.placed = true; g.lock = null;
    log(g, `${p.name} could not fit ${aColor(d.color)} ${d.value} and broke a square.`);
    return;
  }
  if (a.type === 'pass') {
    if (M.on(g, 'karigar') && !p.placed && g.pool.length) throw new Error('In Karigar you must take a die each turn: place it, or break a square if it fits nowhere');
    endTurn(g); return;
  }
  throw new Error('Unknown action');
}

function endTurn(g, quiet) {
  const p = g.players[current(g)];
  if (!p.placed && !p.placedReserve && !quiet) log(g, `${p.name} passed.`);
  // Pioneer goals: claimed at the end of your turn, first come first served.
  for (const id of g.pioneers || []) {
    if (g.claims[id] === undefined && M.PIONEERS[id].met(p.window)) { g.claims[id] = current(g); log(g, `${p.name} claimed the pioneer goal ${M.PIONEERS[id].name} (${M.PIONEERS[id].pts} pts).`); }
  }
  if (p.appOffer) { p.appHand.push(p.appOffer[0]); p.appOffer.slice(1).forEach((c) => g.appDiscard.push(c)); p.appOffer = null; }
  g.turn++; resetTurn(g);
  if (g.turn >= g.order.length) {
    g.track.push(g.pool); g.pool = [];
    if (g.round >= ROUNDS) return finish(g);
    beginRound(g, g.round + 1);
  }
}

// Apprentices: covering an apprentice square (once per square, one card per turn) offers the top 2 cards.
function covered(g, p, cell) {
  if (!M.on(g, 'apprentice') || !(p.appCells || []).includes(cell) || p.appCovered.includes(cell) || p.appTurn) return;
  p.appCovered.push(cell); p.appTurn = true;
  if (g.appDeck.length < 2) { const keep = g.appDiscard.pop(); g.appDeck.unshift(...shuffle(g.appDiscard)); g.appDiscard = keep ? [keep] : []; }
  p.appOffer = [g.appDeck.pop(), g.appDeck.pop()].filter(Boolean);
  if (!p.appOffer.length) p.appOffer = null;
}
function neighborScores(g) {
  const out = g.players.map(() => []), N = g.players.length;
  (g.neighborCards || []).forEach((id, k) => {
    const j = (k + 1) % N, pts = M.NEIGHBOR_OBJECTIVES[id].score(M.rightCol(g.players[k].window), M.leftCol(g.players[j].window));
    out[k].push({ id, with: j, side: 'right', pts }); out[j].push({ id, with: k, side: 'left', pts });
  });
  return out;
}
// Karigar helpers: can this die go anywhere? Bots (and timeouts) that took nothing break a square.
function canPlaceAnywhere(g, p, d) {
  const pat = g.patterns[p.pattern];
  return [...Array(CELLS).keys()].some((i) => !checkPlacement(p.window, pat, d, i, { anywhere: true, smoke: g.smokeBoard }));
}
function forceEndTurn(g, pi) {
  if (g.phase !== 'playing' || current(g) !== pi) return;
  const p = g.players[pi];
  if (M.on(g, 'karigar') && !p.placed && g.pool.length) {
    const pat = g.patterns[p.pattern];
    outer: for (const d of g.pool) for (let i = 0; i < CELLS; i++) if (!checkPlacement(p.window, pat, d, i, { anywhere: true, smoke: g.smokeBoard })) { act(g, pi, { type: 'place', dieId: d.id, cell: i }); break outer; }
    if (!p.placed) { const cell = p.window.findIndex((x) => !x); if (cell >= 0) act(g, pi, { type: 'break', dieId: g.pool[0].id, cell }); else p.placed = true; }
  }
  endTurn(g);
}
function rivalScores(g) {
  return (g.rivals || []).map((id) => { const metrics = g.players.map((p) => RIVAL(id).metric(p.window)); return { id, metrics, pts: M.rankPoints(metrics) }; });
}
// Secret color pips, the pips on your focal squares, or your rare-glass secret. Old Master games score the better of two colors.
const colorPips = (w, c) => w.filter((d) => d && d.color === c).reduce((s, d) => s + d.value, 0);
function privScore(p) {
  if (p.focal) return M.FOCALS[p.focal].cells.reduce((s, i) => s + (p.window[i] ? p.window[i].value : 0), 0);
  if (p.rareSecret) return M.RARE_SECRETS[p.rareSecret].score(p.window);
  return Math.max(colorPips(p.window, p.secret), p.secret2 ? colorPips(p.window, p.secret2) : 0);
}
const oldMasterScore = (g) => g.track.flat().reduce((s, d) => s + d.value, 0);

function scorePlayer(g, p, rs = rivalScores(g)) {
  // Broken squares (Karigar) count as empty everywhere in scoring.
  const w = p.window.map((d) => (d && d.broken ? null : d)), pi = g.players.indexOf(p);
  p = { ...p, window: w };
  const pub = g.objectives.map((id) => ({ id, pts: OBJ(id).score(w) }));
  const riv = rs.map((r) => ({ id: r.id, pts: r.pts[pi], metric: r.metrics[pi] }));
  const pio = (g.pioneers || []).filter((id) => g.claims[id] === pi).reduce((s, id) => s + M.PIONEERS[id].pts, 0);
  const flo = (p.flourishes || []).map((id) => ({ id, done: M.flourishDone(w, M.FLOURISHES[id]), pts: M.FLOURISHES[id].pts })).map((f) => ({ ...f, pts: f.done ? f.pts : -f.pts }));
  const priv = privScore(p);
  const ustad = M.ustadScore(w);
  const app = (p.appHand || []).filter((id) => M.APPRENTICES[id].use === 'score').reduce((s, id) => s + M.APPRENTICES[id].score(w), 0);
  const nbr = (neighborScores(g)[pi] || []).reduce((s, x) => s + x.pts, 0);
  const empty = w.filter((d) => !d).length * (M.on(g, 'oldMaster') ? 3 : 1);
  const tools = p.toolLeft ? Object.values(p.toolLeft).reduce((s, n) => s + n, 0) : 0;
  const total = pub.reduce((s, x) => s + x.pts, 0) + riv.reduce((s, x) => s + x.pts, 0) + pio + flo.reduce((s, x) => s + x.pts, 0) + priv + ustad + app + nbr + p.favor + tools - empty;
  return { name: p.name, pub, riv, pio, flo, priv, ustad, app, nbr, favor: p.favor, tools, empty: -empty, total };
}

function finish(g) {
  g.phase = 'ended';
  const rs = rivalScores(g);
  g.results = g.players.map((p, i) => ({ i, ...scorePlayer(g, p, rs) })).sort((a, b) => b.total - a.total || b.priv - a.priv || b.favor - a.favor);
  // Ties on points go to the higher secret score, then more favor left. A tie on all three is a shared win.
  const [top] = g.results, same = (r) => r.total === top.total && r.priv === top.priv && r.favor === top.favor;
  g.results.forEach((r) => { r.winner = same(r); });
  const winners = g.results.filter((r) => r.winner), tiedPts = g.results.filter((r) => r.total === top.total).length > 1;
  g.tiebreak = winners.length > 1 ? 'shared' : !tiedPts ? null : g.results[1].priv !== top.priv ? 'secret' : 'favor';
  const names = winners.map((r) => r.name);
  g.winnerText = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]} share the win` : `${names[0]} wins`;
  if (M.on(g, 'oldMaster')) {
    g.target = oldMasterScore(g); g.won = g.results[0].total > g.target;
    log(g, `Game over. ${g.won ? `${g.results[0].name} beats the Old Master` : 'The Old Master wins'}: ${g.results[0].total} against ${g.target}.`);
  } else log(g, `Game over. ${g.winnerText} with ${top.total}${g.tiebreak === 'secret' ? ' (tied on points, decided by the secret score)' : g.tiebreak === 'favor' ? ' (tied on points and secret score, decided by favor left)' : ''}.`);
}

// What a given player is allowed to see.
function view(g, pi) {
  return {
    phase: g.phase, winnerText: g.winnerText || null, tiebreak: g.tiebreak || null, modules: M.moduleView(g), active: g.active || [], patternSet: g.patternSet || 'original', referenceAvailable: REFERENCE.ENABLED, mode: g.mode || 'untimed', deadline: g.deadline || null, now: Date.now(), round: g.round, rounds: ROUNDS, turn: g.turn, order: g.order, current: g.phase === 'playing' ? current(g) : null,
    secondTurn: isSecondTurn(g), pool: g.pool, track: g.track, lock: g.lock, log: g.log.slice(-25), results: g.results, you: pi,
    objectives: g.objectives.map((id) => ({ id, name: OBJ(id).name, text: OBJ(id).text, pts: OBJ(id).pts,
      mine: g.players[pi] ? OBJ(id).score(g.players[pi].window) : 0 })),
    rivals: (g.rivals || []).map((id) => ({ id, name: RIVAL(id).name, text: RIVAL(id).text, metrics: g.players.map((p) => RIVAL(id).metric(p.window)), places: M.rankPoints(g.players.map((p) => RIVAL(id).metric(p.window))) })),
    smokeBoard: g.smokeBoard ? { id: g.smokeBoard, name: M.SMOKE_BOARDS[g.smokeBoard].name, text: M.SMOKE_BOARDS[g.smokeBoard].text } : null,
    rareBoard: g.rareBoard ? { id: g.rareBoard, name: M.RARE_BOARDS[g.rareBoard].name, text: M.RARE_BOARDS[g.rareBoard].text } : null,
    rare: g.rare || [],
    oldMaster: M.on(g, 'oldMaster') ? { target: g.target !== undefined ? g.target : oldMasterScore(g), won: g.won, soloTools: +g.soloTools || 3 } : null,
    soloTools: +g.soloTools || 3,
    ustad: (g.ustad || []).map((sl) => ({ sym: sl.sym, name: M.USTAD[sl.sym].name, text: M.USTAD[sl.sym].text, dirs: M.USTAD[sl.sym].dirs, color: sl.color, value: sl.value, colorFilled: sl.colorFilled, valueFilled: sl.valueFilled, favor: sl.favor, left: sl.masters.length, next: sl.masters[0] || null })),
    neighbors: (neighborScores(g)[pi] || []).map((x) => ({ ...x, name: M.NEIGHBOR_OBJECTIVES[x.id].name, text: M.NEIGHBOR_OBJECTIVES[x.id].text })),
    appDiscardTop: g.appDiscard && g.appDiscard.length ? { id: g.appDiscard[g.appDiscard.length - 1], ...M.APPRENTICES[g.appDiscard[g.appDiscard.length - 1]], score: undefined } : null,
    pioneers: (g.pioneers || []).map((id) => ({ id, name: M.PIONEERS[id].name, text: M.PIONEERS[id].text, pts: M.PIONEERS[id].pts, claimedBy: g.claims[id] === undefined ? null : g.claims[id], mineMet: g.players[pi] ? M.PIONEERS[id].met(g.players[pi].window) : false })),
    secretScore: g.players[pi] ? privScore(g.players[pi]) : 0,
    tools: g.tools.map((t) => ({ ...t, name: TOOLS[t.id].name, text: TOOLS[t.id].text, cost: t.used ? 2 : 1, color: M.TOOL_COLORS[t.id] })),
    players: g.players.map((p, i) => ({
      name: p.name, bot: p.bot || null, connected: p.connected, window: p.window, favor: p.favor, placed: p.placed, placedReserve: !!p.placedReserve, reserve: p.reserve || [], toolUsed: p.toolUsed,
      pattern: p.pattern === null ? null : g.patterns[p.pattern], ready: p.pattern !== null,
      secret: i === pi || g.phase === 'ended' ? p.secret : null,
      focal: (i === pi || g.phase === 'ended') && p.focal ? { id: p.focal, ...M.FOCALS[p.focal] } : null,
      secret2: i === pi || g.phase === 'ended' ? p.secret2 || null : null,
      rareSecret: (i === pi || g.phase === 'ended') && p.rareSecret ? { id: p.rareSecret, name: M.RARE_SECRETS[p.rareSecret].name, text: M.RARE_SECRETS[p.rareSecret].text } : null,
      insp: p.insp ? { id: p.insp, ...M.INSPIRATIONS[p.insp], used: !!p.inspUsed } : null,
      thriftUsed: !!p.thriftUsed, toolLeft: p.toolLeft || null,
      appCells: p.appCells || [], appCovered: p.appCovered || [],
      appHand: i === pi || g.phase === 'ended' ? (p.appHand || []).map((id) => ({ id, name: M.APPRENTICES[id].name, text: M.APPRENTICES[id].text, use: M.APPRENTICES[id].use, die: !!M.APPRENTICES[id].die, pts: M.APPRENTICES[id].use === 'score' ? M.APPRENTICES[id].score(p.window) : null })) : (p.appHand || []).map(() => null),
      appOffer: i === pi && p.appOffer ? p.appOffer.map((id) => ({ id, name: M.APPRENTICES[id].name, text: M.APPRENTICES[id].text, use: M.APPRENTICES[id].use })) : null,
      turnFlags: i === pi ? { ignoreColor: !!p.turnIgnoreColor, ignoreValue: !!p.turnIgnoreValue, extraDraft: !!p.extraDraft, freeTool: !!p.freeTool } : null,
      ustadMet: p.window.map((d, k) => (d && d.sym ? M.ustadMet(p.window, k) : null)),
      flourishOffer: i === pi && g.phase === 'choosing' && p.flourishOffer ? p.flourishOffer.map((id) => ({ id, ...M.FLOURISHES[id] })) : [],
      flourishes: i === pi || g.phase === 'ended' ? (p.flourishes || []).map((id) => ({ id, ...M.FLOURISHES[id], done: M.flourishDone(p.window, M.FLOURISHES[id]) })) : (p.flourishes || []).map(() => null),
      choices: i === pi ? p.choices.map((id) => g.patterns[id]) : [],
    })),
  };
}

module.exports = { forceEndTurn, whyNot: M.whyNot, MODULES: M.MODULES, timeout, TURN_MS, setCustomPatterns, validatePattern, newGameState, addPlayer, start, choosePattern, act, view, checkPlacement, PATTERNS, REFERENCE_PATTERNS: REFERENCE.PATTERNS, OBJECTIVES, TOOLS, COLORS };
