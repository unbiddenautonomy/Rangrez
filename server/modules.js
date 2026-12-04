// Optional game modes ("modules") the host can switch on in the waiting room.
// Every card here is an original Rangrez design; only the general mechanics follow the genre's expansions.
const ROWS = 4, COLS = 5, CELLS = 20;
const COLORS = ['R', 'Y', 'G', 'B', 'P'];
const rc = (i) => [Math.floor(i / COLS), i % COLS];
const idx = (r, c) => r * COLS + c;
const inside = (r, c) => r >= 0 && r < ROWS && c >= 0 && c < COLS;
const orth = (i) => { const [r, c] = rc(i); return [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => [r + a, c + b]).filter(([x, y]) => inside(x, y)).map(([x, y]) => idx(x, y)); };
const diag = (i) => { const [r, c] = rc(i); return [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([a, b]) => [r + a, c + b]).filter(([x, y]) => inside(x, y)).map(([x, y]) => idx(x, y)); };
const isEdge = (i) => { const [r, c] = rc(i); return r === 0 || c === 0 || r === ROWS - 1 || c === COLS - 1; };

// ---------- The modules themselves ----------
// why(g) returns the reason a module can't be used right now, or null.
const MODULES = {
  reserve: { name: 'Private reserves', text: 'Everyone gets 10 dice of their own (2 of each color). One turn each per round from a smaller shared pool (players + 1 dice); on your turn you may draft one pool die and also place one reserve die.', why: () => null },
  rivalry: { name: 'Rivalry objectives', text: 'One public objective becomes a rivalry: players are ranked on it and score 12 / 8 / 5 by place. Ties share the points.', why: (g) => (g.players.length < 2 ? 'Rivalry needs at least 2 players: there is nobody to rival in a solo game' : null) },
  pioneer: { name: 'Pioneer goals', text: 'Three extra goals are on show. The first player to reach a goal claims it at the end of their turn and scores its points.', why: (g) => (g.players.length < 2 ? 'Pioneer goals are a race, so they need at least 2 players' : null) },
  flourish: { name: 'Flourish patterns', text: 'You are dealt 2 secret two-color shapes. Keep any you like for +1 favor each: complete them for points, or lose those points if you don\'t.', why: () => null },
  mirror: { name: 'Mirror objectives', text: 'Symmetry cards join the public objectives (at least one is dealt): they reward windows that mirror themselves.', why: () => null },
  focal: { name: 'Focal points', text: 'Replaces secret colors. You get a secret set of 5 highlighted squares and score the pips of any die on them.', why: (g) => (g.modules && g.modules.rareGlass ? 'Focal points and Rare glass both replace secret colors, so only one can be used' : null) },
  smoke: { name: 'Smoke glass', text: 'A gray smoke die joins the pool every round, and a few more are mixed into the bag. Gray dice can sit next to any color but never on a colored square or beside another gray die, and a placement card limits where they go. One tool and one public objective use them.', why: () => null },
  rareGlass: { name: 'Rare glass', text: 'A board of 3 rare iridescent dice replaces one tool. Pay favor to take one and place it ignoring color rules (values still apply); one per window. Secret colors are replaced by rare-glass secrets.', why: (g) => (g.modules && g.modules.focal ? 'Rare glass and Focal points both replace secret colors, so only one can be used' : null) },
  inspiration: { name: 'Inspiration', text: 'Everyone gets a personal ability card, used once per round or once per game.', why: () => null },
  apprentice: { name: 'Apprentices', text: 'Every window gets 2 apprentice squares (and 1 less favor). Cover one with a die to take an apprentice card: keep 1 of the top 2, or take the face-up discard. Cards are one-time boosts or end-game bonuses.', why: () => null },
  masterwork: { name: 'Ustad dice', text: 'Instead of placing a drafted die, you may give it to an open slot on the Ustad board that matches its color or value, and take that slot\'s orange Ustad die (plus favor). Place it with its arrows pointing where you like: +5 if the dice it points at meet its rule at the end, −2 if not.', why: () => null },
  toil: { name: 'Toil objectives', text: 'Hard-won cards join the public objectives (at least one is dealt).', why: () => null },
  neighbors: { name: 'Neighbor objectives', text: 'Only 1 normal public objective. Each pair of neighbors shares a card scored on the touching columns of their two windows; both score it.', why: (g) => (g.players.length < 3 ? 'Neighbor objectives need at least 3 players, so every window has two neighbors' : null) },
  karigar: { name: 'Karigar (artisan rules)', text: 'A standalone way to play, for 1 to 4 players, so it switches the other modes off. First die anywhere; no two identical dice in the pool; you must take a die every turn, and if it fits nowhere you break a square with it (−1). No favor: each player\'s three tools have 3 uses each, and every unused use scores 1.', why: (g) => (g.players.length > 4 ? 'Karigar is for 1 to 4 players' : null) },
  oldMaster: { name: 'Solo vs the Old Master', text: 'Solo only. Draft 4 dice a round over 2 turns; you may pay for a tool by giving up a pool die of its color. Beat the total of the dice left on the round track. Empty squares cost 3.', why: (g) => (g.players.length !== 1 ? 'The Old Master is a solo challenge: it needs exactly 1 player' : g.modules && g.modules.reserve ? 'The Old Master uses its own 4-dice draft, so it can\'t be played with Private reserves' : null) },
};
// Mirror cards that clash with a standard objective (they can't both score well).
const CLASHES = { mirrorColors: ['prismRows'], mirrorValues: ['numRows'], echoColors: ['prismCols'] };
// Karigar is a whole way of playing on its own: ticking it switches every other mode off.
const whyNot = (g, id) => (id !== 'karigar' && g.modules && g.modules.karigar && !MODULES.karigar.why(g) ? 'Karigar is a standalone way to play, so other modes are switched off while it is ticked' : MODULES[id].why(g));
const activeModules = (g) => Object.keys(MODULES).filter((id) => g.modules && g.modules[id] && !whyNot(g, id));
const on = (g, id) => !!(g.active && g.active.includes(id));
const moduleView = (g) => Object.entries(MODULES).map(([id, m]) => ({ id, name: m.name, text: m.text, checked: !!(g.modules && g.modules[id]), disabled: whyNot(g, id) }));

// ---------- Rivalry objectives: rank players on a number ----------
const CENTER = [6, 7, 8, 11, 12, 13];
function biggestDiagGroup(w) {
  const seen = new Set(); let best = 0;
  for (let i = 0; i < CELLS; i++) {
    if (!w[i] || seen.has(i)) continue;
    let n = 0; const stack = [i]; seen.add(i);
    while (stack.length) { const j = stack.pop(); n++; for (const k of diag(j)) if (w[k] && !seen.has(k) && w[k].color === w[i].color) { seen.add(k); stack.push(k); } }
    best = Math.max(best, n);
  }
  return best;
}
const RIVALS = {
  blazing: { name: 'Blazing Glass', text: 'Highest total of pips in your window', metric: (w) => w.reduce((t, d) => t + (d ? d.value : 0), 0) },
  heart: { name: 'Heart of the Glass', text: 'Most dice in the 6 middle squares', metric: (w) => CENTER.filter((i) => w[i]).length },
  border: { name: 'Gilded Border', text: 'Most dice showing 5 or 6 on the outer edge', metric: (w) => w.filter((d, i) => d && isEdge(i) && d.value >= 5).length },
  moonlit: { name: 'Moonlit Panes', text: 'Most dice showing 1 or 2', metric: (w) => w.filter((d) => d && d.value <= 2).length },
  longThread: { name: 'Longest Thread', text: 'Biggest group of same-color dice linked corner to corner', metric: biggestDiagGroup },
  evenWeave: { name: 'Even Weave', text: 'Most dice showing an even value', metric: (w) => w.filter((d) => d && d.value % 2 === 0).length },
};
const PLACE_PTS = [12, 8, 5];
// Points per player for one rivalry: rank by metric, tied players share the places they cover (rounded down).
function rankPoints(metrics) {
  const order = metrics.map((m, i) => ({ m, i })).sort((a, b) => b.m - a.m), out = Array(metrics.length).fill(0);
  for (let k = 0; k < order.length;) {
    let n = 1; while (k + n < order.length && order[k + n].m === order[k].m) n++;
    const share = Math.floor([...Array(n)].reduce((s, _, j) => s + (PLACE_PTS[k + j] || 0), 0) / n);
    for (let j = 0; j < n; j++) out[order[k + j].i] = share;
    k += n;
  }
  return out;
}

// ---------- Pioneer goals: first to reach it claims it ----------
const full = (w, cells) => cells.every((i) => w[i]);
const range = (n) => [...Array(n).keys()];
const PIONEERS = {
  upper: { name: 'Upper Panes', text: 'Fill your top two rows', pts: 4, met: (w) => full(w, range(10)) },
  frame: { name: 'Gilded Frame', text: 'Fill every square on the outer edge', pts: 5, met: (w) => full(w, range(CELLS).filter(isEdge)) },
  block: { name: 'Rose Block', text: 'Fill any 3 × 3 block', pts: 3, met: (w) => [0, 1, 2].some((c) => [0, 1].some((r) => [0, 1, 2].every((a) => [0, 1, 2].every((b) => w[idx(r + a, c + b)])))) },
  rainbowRow: { name: 'Rainbow Row', text: 'Complete a row with all five colors', pts: 3, met: (w) => range(ROWS).some((r) => new Set(range(COLS).map((c) => w[idx(r, c)] && w[idx(r, c)].color).filter(Boolean)).size === 5) },
  sixSteps: { name: 'Six Steps', text: 'A side-by-side linked group holding all six values', pts: 3, met: (w) => {
    const seen = new Set();
    for (let i = 0; i < CELLS; i++) {
      if (!w[i] || seen.has(i)) continue;
      const vals = new Set(), stack = [i]; seen.add(i);
      while (stack.length) { const j = stack.pop(); vals.add(w[j].value); for (const k of orth(j)) if (w[k] && !seen.has(k)) { seen.add(k); stack.push(k); } }
      if (vals.size === 6) return true;
    }
    return false;
  } },
  corners: { name: 'Four Lanterns', text: 'A die in all four corners', pts: 2, met: (w) => full(w, [0, 4, 15, 19]) },
  tallColumn: { name: 'Tall Column', text: 'A full column with four different values', pts: 2, met: (w) => range(COLS).some((c) => { const l = range(ROWS).map((r) => w[idx(r, c)]); return l.every(Boolean) && new Set(l.map((d) => d.value)).size === 4; }) },
  everyDye: { name: 'Every Dye', text: 'At least one die of each color', pts: 2, met: (w) => COLORS.every((c) => w.some((d) => d && d.color === c)) },
};

// ---------- Flourish patterns: a secret two-color shape anywhere in your window ----------
// 'a' squares share one color, 'b' squares share another (a ≠ b), '.' is ignored. Shown orientation only.
const FLOURISHES = {
  tiles: { name: 'Tilework', pts: 4, shape: ['ab', 'ba'] },
  paisley: { name: 'Paisley Row', pts: 3, shape: ['aba'] },
  steps: { name: 'Stepwell', pts: 6, shape: ['a..', 'ba.', '.ba'] },
  arch: { name: 'Mehrab', pts: 7, shape: ['.a.', 'a.a', 'b.b'] },
  pillar: { name: 'Pillar', pts: 6, shape: ['a', 'b', 'a', 'b'] },
  diamond: { name: 'Diamond', pts: 5, shape: ['.a.', 'b.b', '.a.'] },
  ripple: { name: 'Ripple', pts: 8, shape: ['a.a.a', '.b.b.'] },
};
function flourishDone(w, f) {
  const H = f.shape.length, W = f.shape[0].length;
  for (let r0 = 0; r0 + H <= ROWS; r0++) for (let c0 = 0; c0 + W <= COLS; c0++) {
    const col = { a: null, b: null }; let ok = true;
    for (let r = 0; r < H && ok; r++) for (let c = 0; c < W && ok; c++) {
      const k = f.shape[r][c]; if (k === '.') continue;
      const d = w[idx(r0 + r, c0 + c)];
      if (!d) { ok = false; break; }
      if (col[k] === null) col[k] = d.color; else if (col[k] !== d.color) ok = false;
    }
    if (ok && col.a !== col.b) return true;
  }
  return false;
}

// ---------- Mirror objectives: join the public objective deck ----------
const MIRROR_OBJECTIVES = {
  mirrorValues: { name: 'Mirrored Shades', text: 'Pairs mirrored across the middle column with the same value', pts: '2 per pair', score: (w) => 2 * range(ROWS).reduce((s, r) => s + [0, 1].filter((c) => w[idx(r, c)] && w[idx(r, 4 - c)] && w[idx(r, c)].value === w[idx(r, 4 - c)].value).length, 0) },
  echoColors: { name: 'Echoed Colors', text: 'Squares whose color repeats in the same spot two rows down', pts: '2 per pair', score: (w) => 2 * range(10).filter((i) => w[i] && w[i + 10] && w[i].color === w[i + 10].color).length },
  mirrorColors: { name: 'Mirrored Colors', text: 'Pairs mirrored across the middle column with the same color', pts: '2 per pair', score: (w) => 2 * range(ROWS).reduce((s, r) => s + [0, 1].filter((c) => w[idx(r, c)] && w[idx(r, 4 - c)] && w[idx(r, c)].color === w[idx(r, 4 - c)].color).length, 0) },
};

// ---------- Smoke glass (gray dice) ----------
const SMOKE_BOARDS = {
  oddCols: { name: 'Three Arches', text: 'Gray dice only in the 1st, 3rd and 5th columns', ok: (w, i) => i % COLS % 2 === 0 },
  ends: { name: 'Lintel and Sill', text: 'Gray dice only in the top and bottom rows', ok: (w, i) => i < COLS || i >= COLS * (ROWS - 1) },
  apart: { name: 'Lonely Smoke', text: 'Gray dice never corner to corner with another gray die', ok: (w, i) => !diag(i).some((j) => w[j] && w[j].color === 'S') },
  shades: { name: 'Shaded Panes', text: 'Gray dice only on squares with a value', ok: (w, i, pat) => /[1-6]/.test(pat.rows[Math.floor(i / COLS)][i % COLS]) },
  inner: { name: 'Hidden Smoke', text: 'Gray dice never on the outer edge', ok: (w, i) => !isEdge(i) },
};
const grays = (w) => w.map((d, i) => (d && d.color === 'S' ? i : -1)).filter((i) => i >= 0);
const SMOKE_OBJECTIVES = {
  smokeCols: { name: 'Smoke Columns', text: 'Columns holding at least one gray die', pts: '3 each', score: (w) => 3 * range(COLS).filter((c) => range(ROWS).some((r) => w[idx(r, c)] && w[idx(r, c)].color === 'S')).length },
  smokePairs: { name: 'Smoke Twins', text: 'Pairs of gray dice with the same value', pts: '6 per pair', score: (w) => 6 * [1, 2, 3, 4, 5, 6].reduce((s, v) => s + Math.floor(grays(w).filter((i) => w[i].value === v).length / 2), 0) },
  smokeShades: { name: 'Shades of Smoke', text: 'Different values among your gray dice: 1 / 3 / 6 / 10 / 15 / 21', pts: '1–21', score: (w) => [0, 1, 3, 6, 10, 15, 21][new Set(grays(w).map((i) => w[i].value)).size] },
};
// Rivalry that only makes sense with gray dice.
const SMOKE_RIVALS = {
  smokeSpread: { name: 'Smoke Trail', text: 'Greatest distance (in squares, across + down) between two gray dice', metric: (w) => { const g = grays(w); let m = 0; for (const a of g) for (const b of g) { const [r1, c1] = rc(a), [r2, c2] = rc(b); m = Math.max(m, Math.abs(r1 - r2) + Math.abs(c1 - c2)); } return m; } },
};

// ---------- Rare glass ----------
// Each board sets the favor price of a rare die from the state of your window.
const RARE_BOARDS = {
  crown: { name: 'Crown Glass', text: 'Pay favor equal to the empty squares in your top row', cost: (w) => range(COLS).filter((c) => !w[c]).length },
  corners: { name: 'Corner Glass', text: 'Pay favor equal to your empty corners', cost: (w) => [0, 4, 15, 19].filter((i) => !w[i]).length },
  column: { name: 'Column Glass', text: 'Pay favor equal to the empty squares in the column you place it in', cost: (w, cell) => range(ROWS).filter((r) => !w[idx(r, cell % COLS)]).length },
};
const RARE_SLOTS = 3;
const rareAt = (w) => w.findIndex((d) => d && d.color === 'W');
// Rare-glass secrets replace secret colors.
const RARE_SECRETS = {
  halo: { name: 'Halo', text: '2 points for each different color touching your rare die (corners count)', score: (w) => { const i = rareAt(w); if (i < 0) return 0; const around = [...orth(i), ...diag(i)].map((j) => w[j]).filter(Boolean); return 2 * new Set(around.map((d) => d.color)).size; } },
  echo: { name: 'Echo', text: '3 points for each other die with the same value as your rare die', score: (w) => { const i = rareAt(w); return i < 0 ? 0 : 3 * w.filter((d, j) => d && j !== i && d.value === w[i].value).length; } },
  cross: { name: 'Cross', text: 'Sum of the dice in the row and column of your rare die', score: (w) => { const i = rareAt(w); if (i < 0) return 0; const [r, c] = rc(i); return w.reduce((s, d, j) => s + (d && j !== i && (rc(j)[0] === r || rc(j)[1] === c) ? d.value : 0), 0); } },
  embrace: { name: 'Embrace', text: '4 points for each die side by side with your rare die, plus its own value', score: (w) => { const i = rareAt(w); return i < 0 ? 0 : 4 * orth(i).filter((j) => w[j]).length + w[i].value; } },
};

// ---------- Inspiration abilities ----------
const INSPIRATIONS = {
  luck: { name: 'Fortune', text: 'Once a round: reroll a pool die; you must then draft it.', per: 'round' },
  barter: { name: 'Barter', text: 'Once a round: pay 1 favor to swap a pool die with a round-track die; you must then draft it.', per: 'round' },
  thrift: { name: 'Thrift', text: 'Start with 1 less favor. Once a round, a tool costs you only 1 favor.', per: 'round' },
  haste: { name: 'Haste', text: 'Once a game: place a second drafted die this turn.', per: 'game' },
  insight: { name: 'Insight', text: 'Once a game: place a die ignoring the value on its square.', per: 'game' },
  colorist: { name: 'Colorist', text: 'Once a game: place a die ignoring the color on its square.', per: 'game' },
};

// ---------- Solo vs the Old Master ----------
// Each tool has a color: in a solo game you can pay for it by giving up a pool die of that color.
const TOOL_COLORS = { chisel: 'P', recast: 'R', flip: 'G', leadKnife: 'B', file: 'Y', swapTrack: 'P', stir: 'B', loose: 'Y', resSwap: 'G', resRoll: 'R', resFresh: 'Y', smokeMatch: 'B', smokeEcho: 'R', smokeSwap: 'G' };

// ---------- Apprentices ----------
// use: 'discard' cards are one-time boosts; 'score' cards stay with you and score at the end.
const APPRENTICES = {
  freeColor: { name: 'Steady Hand', text: 'This turn, your drafted die may ignore the color of its square.', use: 'discard' },
  freeValue: { name: 'Keen Eye', text: 'This turn, your drafted die may ignore the value of its square.', use: 'discard' },
  extraDraft: { name: 'Quick Hands', text: 'This turn, you may place one more drafted die.', use: 'discard' },
  reroll: { name: 'Second Firing', text: 'Reroll a pool die; you must then draft it.', use: 'discard', die: true },
  flip: { name: 'Turn It Over', text: 'Flip a pool die to its opposite face; you must then draft it.', use: 'discard', die: true },
  nudge: { name: 'Gentle Tap', text: 'Raise or lower a pool die by 1; you must then draft it.', use: 'discard', die: true },
  favor: { name: 'Patron\'s Gift', text: 'Gain 2 favor.', use: 'discard', favor: true },
  freeTool: { name: 'Borrowed Tools', text: 'Your next tool this turn costs no favor.', use: 'discard', favor: true },
  sixes: { name: 'Bright Kiln', text: 'At the end: 2 points for each 6 in your window.', use: 'score', score: (w) => 2 * w.filter((d) => d && d.value === 6).length },
  ones: { name: 'Night Kiln', text: 'At the end: 2 points for each 1 in your window.', use: 'score', score: (w) => 2 * w.filter((d) => d && d.value === 1).length },
  corners: { name: 'Cornerstones', text: 'At the end: 2 points for each filled corner.', use: 'score', score: (w) => 2 * [0, 4, 15, 19].filter((i) => w[i]).length },
  fullRows: { name: 'Steady Rows', text: 'At the end: 3 points for each full row.', use: 'score', score: (w) => 3 * range(ROWS).filter((r) => full(w, range(COLS).map((c) => idx(r, c)))).length },
};

// ---------- Ustad (masterwork) dice ----------
// Arrows point at side-by-side squares. dirs are for rotation 0; each rotation turns them a quarter clockwise.
const DIRS = [[-1, 0], [0, 1], [1, 0], [0, -1]]; // up, right, down, left
const USTAD = {
  pairC: { name: 'Twin Colors', text: 'The two dice it points at share a color', dirs: [1, 3], rule: 'sameColor' },
  pairV: { name: 'Twin Values', text: 'The two dice it points at share a value', dirs: [1, 3], rule: 'sameValue' },
  bendC: { name: 'Bent Colors', text: 'The two dice it points at share a color', dirs: [0, 1], rule: 'sameColor' },
  bendV: { name: 'Bent Values', text: 'The two dice it points at share a value', dirs: [0, 1], rule: 'sameValue' },
  spread: { name: 'Spread', text: 'The three dice it points at all have different values', dirs: [1, 2, 3], rule: 'diffValue' },
  prism: { name: 'Prism', text: 'The four dice around it all have different colors', dirs: [0, 1, 2, 3], rule: 'diffColor' },
};
const USTAD_FAVOR = [2, 2, 2, 2, 1, 0];
function ustadTargets(i, sym, rot) {
  const [r, c] = rc(i);
  return USTAD[sym].dirs.map((k) => DIRS[(k + rot) % 4]).map(([a, b]) => (inside(r + a, c + b) ? idx(r + a, c + b) : -1));
}
function ustadMet(w, i) {
  const d = w[i], t = ustadTargets(i, d.sym, d.rot || 0);
  if (t.some((j) => j < 0 || !w[j])) return false;
  const ds = t.map((j) => w[j]), key = (x, k) => (k === 'value' && x.sym ? 'u' + x.sym : x[k]);
  const rule = USTAD[d.sym].rule;
  if (rule === 'sameColor') return ds.every((x) => x.color === ds[0].color);
  if (rule === 'sameValue') return ds.every((x) => key(x, 'value') === key(ds[0], 'value'));
  if (rule === 'diffValue') return new Set(ds.map((x) => key(x, 'value'))).size === ds.length;
  return new Set(ds.map((x) => x.color)).size === ds.length;
}
const ustadScore = (w) => w.reduce((s, d, i) => s + (d && d.sym ? (ustadMet(w, i) ? 5 : -2) : 0), 0);

// ---------- Toil objectives: join the public objective deck ----------
const diagLines = () => [[0, 6, 12, 18], [1, 7, 13, 19], [3, 7, 11, 15], [4, 8, 12, 16]];
const TOIL_OBJECTIVES = {
  toilDiag: { name: 'Slanted Panes', text: 'Full corner-to-corner lines of 4 dice with no repeated value', pts: '5 each', score: (w) => 5 * diagLines().filter((l) => l.every((i) => w[i]) && new Set(l.map((i) => w[i].sym ? 'u' + w[i].sym : w[i].value)).size === 4).length },
  toilClimb: { name: 'Climbing Columns', text: 'Full columns whose values rise or fall from top to bottom', pts: '4 each', score: (w) => 4 * range(COLS).filter((c) => { const v = range(ROWS).map((r) => w[idx(r, c)]); if (!v.every((d) => d && !d.sym)) return false; const x = v.map((d) => d.value); return x.every((y, k) => !k || y > x[k - 1]) || x.every((y, k) => !k || y < x[k - 1]); }).length },
  toilHeavy: { name: 'Heavy Rows', text: 'Full rows adding up to 20 or more', pts: '4 each', score: (w) => 4 * range(ROWS).filter((r) => { const l = range(COLS).map((c) => w[idx(r, c)]); return l.every(Boolean) && l.reduce((s, d) => s + d.value, 0) >= 20; }).length },
  toilUstad: { name: 'Ustad\'s Circle', text: 'Dice side by side with an orange Ustad die', pts: '2 each', module: 'masterwork', score: (w) => 2 * range(CELLS).filter((i) => w[i] && !w[i].sym && orth(i).some((j) => w[j] && w[j].sym)).length },
};

// ---------- Neighbor objectives: scored on two touching columns (mine on the right, theirs on the left) ----------
const tally = (ds, key) => { const m = {}; ds.forEach((d) => { if (d && !d.sym) m[d[key]] = (m[d[key]] || 0) + 1; }); return Object.values(m); };
const NEIGHBOR_OBJECTIVES = {
  colorChord: { name: 'Color Chord', text: '4 points for each color found 3 times across the two columns, 8 if 4 or more times', score: (a, b) => tally([...a, ...b], 'color').reduce((s, n) => s + (n >= 4 ? 8 : n === 3 ? 4 : 0), 0) },
  valueChord: { name: 'Value Chord', text: '4 points for each value found 3 times across the two columns, 8 if 4 or more times', score: (a, b) => tally([...a, ...b], 'value').reduce((s, n) => s + (n >= 4 ? 8 : n === 3 ? 4 : 0), 0) },
  colorBridge: { name: 'Color Bridge', text: '3 points for each row where the two touching dice share a color', score: (a, b) => 3 * range(ROWS).filter((r) => a[r] && b[r] && a[r].color === b[r].color).length },
  valueBridge: { name: 'Value Bridge', text: '3 points for each row where the two touching dice share a value', score: (a, b) => 3 * range(ROWS).filter((r) => a[r] && b[r] && !a[r].sym && a[r].value === b[r].value).length },
  fewColors: { name: 'Narrow Palette', text: 'Both columns full: 3 / 7 / 16 points for using only 4 / 3 / 2 colors', score: (a, b) => { const all = [...a, ...b]; if (!all.every(Boolean)) return 0; const n = new Set(all.map((d) => d.color)).size; return { 4: 3, 3: 7, 2: 16 }[n] || 0; } },
  balance: { name: 'Balanced Arch', text: 'Both columns full and adding up to the same total: 10 points', score: (a, b) => (a.every(Boolean) && b.every(Boolean) && a.reduce((s, d) => s + d.value, 0) === b.reduce((s, d) => s + d.value, 0) ? 10 : 0) },
};
const live = (d) => (d && !d.broken ? d : null);
const rightCol = (w) => range(ROWS).map((r) => live(w[idx(r, COLS - 1)]));
const leftCol = (w) => range(ROWS).map((r) => live(w[idx(r, 0)]));

// ---------- Focal points: replace secret colors ----------
const FOCALS = {
  lotus: { name: 'Lotus', cells: [2, 6, 7, 8, 12] },
  lanterns: { name: 'Lanterns', cells: [0, 4, 12, 15, 19] },
  ghat: { name: 'Ghat', cells: [15, 16, 17, 18, 19] },
  ascent: { name: 'Ascent', cells: [3, 7, 9, 11, 15] },
  pillars: { name: 'Pillars', cells: [5, 9, 10, 14, 17] },
  jharokha: { name: 'Jharokha', cells: [1, 2, 3, 11, 13] },
};

module.exports = { whyNot, APPRENTICES, USTAD, USTAD_FAVOR, ustadTargets, ustadMet, ustadScore, TOIL_OBJECTIVES, NEIGHBOR_OBJECTIVES, rightCol, leftCol, CLASHES, SMOKE_BOARDS, SMOKE_OBJECTIVES, SMOKE_RIVALS, RARE_BOARDS, RARE_SLOTS, RARE_SECRETS, rareAt, INSPIRATIONS, TOOL_COLORS, MODULES, activeModules, on, moduleView, RIVALS, rankPoints, PIONEERS, FLOURISHES, flourishDone, MIRROR_OBJECTIVES, FOCALS };
