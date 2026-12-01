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
  focal: { name: 'Focal points', text: 'Replaces secret colors. You get a secret set of 5 highlighted squares and score the pips of any die on them.', why: () => null },
};
const activeModules = (g) => Object.keys(MODULES).filter((id) => g.modules && g.modules[id] && !MODULES[id].why(g));
const on = (g, id) => !!(g.active && g.active.includes(id));
const moduleView = (g) => Object.entries(MODULES).map(([id, m]) => ({ id, name: m.name, text: m.text, checked: !!(g.modules && g.modules[id]), disabled: m.why(g) }));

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

// ---------- Focal points: replace secret colors ----------
const FOCALS = {
  lotus: { name: 'Lotus', cells: [2, 6, 7, 8, 12] },
  lanterns: { name: 'Lanterns', cells: [0, 4, 12, 15, 19] },
  ascent: { name: 'Ascent', cells: [3, 7, 9, 11, 15] },
  pillars: { name: 'Pillars', cells: [5, 9, 10, 14, 17] },
  jharokha: { name: 'Jharokha', cells: [1, 2, 3, 11, 13] },
};

module.exports = { MODULES, activeModules, on, moduleView, RIVALS, rankPoints, PIONEERS, FLOURISHES, flourishDone, MIRROR_OBJECTIVES, FOCALS };
