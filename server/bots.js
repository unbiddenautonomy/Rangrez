// Computer players. A bot looks at the full game state and plays its whole turn through G.act.
// Every level may use everything (tools, Ustad dice, Inspiration, apprentice cards); they differ in judgment.
//   easy   - picks among legal moves with a lot of randomness, so it often misses the better one;
//            takes a chance to use a card, ability or tool only 70% of the time it sees one
//   medium - protects restricted cells, likes its secret color, buys tools only for a big gain,
//            and its move scores carry some randomness so it sometimes picks a weaker move
//   hard   - also avoids moves that leave cells unfillable, plays toward the public objectives,
//            buys tools for smaller gains and plans its Ustad dice, Inspiration and apprentice cards
//   expert - no sloppiness: scores moves with the real end-of-game scoring, counts how many dice each
//            empty cell can still take, weighs every tool (including Recast and Time Pane) and picks
//            its window by how well it fits its secret goal
const G = require('./game');
const M = require('./modules');
const { checkPlacement } = G;

const COLS = 5, ROWS = 4, CELLS = 20;
const COLORS = ['R', 'Y', 'G', 'B', 'P'];
const rcOf = (i) => [Math.floor(i / COLS), i % COLS];
const inside = (r, c) => r >= 0 && r < ROWS && c >= 0 && c < COLS;
const ORTH = [...Array(CELLS)].map((_, i) => { const [r, c] = rcOf(i); return [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([a, b]) => inside(r + a, c + b)).map(([a, b]) => (r + a) * COLS + c + b); });
const isEdge = (i) => { const [r, c] = rcOf(i); return r === 0 || c === 0 || r === ROWS - 1 || c === COLS - 1; };
const req = (pat, i) => { const ch = pat.rows[Math.floor(i / COLS)][i % COLS]; return ch === '.' ? null : ch; };
const OBJ = (id) => G.OBJECTIVES[id] || M.MIRROR_OBJECTIVES[id] || M.SMOKE_OBJECTIVES[id] || M.TOIL_OBJECTIVES[id];
const on = (g, id) => (g.active || []).includes(id);
const NAMES = ['Meera', 'Kabir', 'Tara', 'Arjun', 'Zoya', 'Dev', 'Ira', 'Vikram'];
const LEVELS = ['easy', 'medium', 'hard', 'expert'];
const LEVEL_LABEL = { easy: 'Easy', medium: 'Medium', hard: 'Hard', expert: 'Expert' };

// How each level plays. Higher levels see more of the game and make fewer random mistakes.
const STYLE = {
  easy: { noise: 7, restricted: 1, pips: 0.2, dead: 0, objectives: false, tools: true, recast: false, ustad: true, cards: true, exact: false, margin: 1, chance: 0.7 },
  medium: { noise: 2.5, restricted: 2, pips: 0.35, dead: 0, objectives: false, tools: true, recast: false, ustad: true, cards: true, exact: false, margin: 3.5 },
  hard: { noise: 0.4, restricted: 3, pips: 0.6, dead: 4, objectives: true, tools: true, recast: false, ustad: true, cards: true, exact: false, margin: 1.2 },
  expert: { noise: 0.05, restricted: 3, pips: 0.6, dead: 5, objectives: true, tools: true, recast: true, ustad: true, cards: true, exact: true, margin: 1.5 },
};
const style = (level) => STYLE[level] || STYLE.medium;
// Easy only takes a chance to use a card, ability or tool 70% of the time.
const maybe = (level) => Math.random() < (style(level).chance || 1);

function botName(existing, level) {
  const used = new Set(existing);
  const n = NAMES.find((x) => ![...used].some((u) => u.startsWith(x))) || 'Bot';
  return `${n} (${LEVEL_LABEL[level] || level})`;
}

// ---------- Choosing a window ----------
// In simulated games each difficulty step above 3 costs about 3 points at the end, even counting the extra
// favor: restricted squares keep dice from where the objectives and secret goal want them.
const STEP_COST = 2.8;
function rateWindow(p, pat) {
  let s = -STEP_COST * (pat.difficulty - 3);
  for (let i = 0; i < CELLS; i++) {
    const q = req(pat, i);
    if (p.secret && (q === p.secret || q === p.secret2)) s += 1.2; // squares that already ask for our secret color
    if (p.focal && M.FOCALS[p.focal].cells.includes(i)) s += q && /[1-6]/.test(q) ? (+q - 3.5) * 0.6 : 0.4;
  }
  return s;
}
function choosePattern(g, pi, level) {
  const p = g.players[pi], choices = p.choices.map((id) => g.patterns[id]);
  if (level === 'easy') return choices[Math.floor(Math.random() * choices.length)].id;
  // Medium judges windows more loosely, so it sometimes takes a harder one.
  const noise = level === 'medium' ? 4 : level === 'hard' ? 1 : 0;
  const rated = choices.map((pat) => ({ pat, s: rateWindow(p, pat) + Math.random() * noise }));
  return rated.sort((a, b) => b.s - a.s)[0].pat.id;
}

// Flourish patterns: medium and up keep the easier shapes for the favor token.
function keepFlourish(g, pi, level) {
  const offer = g.players[pi].flourishOffer || [];
  return offer.filter((id) => M.FLOURISHES[id].pts <= (level === 'hard' || level === 'expert' ? 5 : 4) && maybe(level));
}

// ---------- Judging a window ----------
// How many (color, value) dice could still go on empty cell j? 0 means the cell is dead.
const valueOf = (d) => (d.sym ? -1 : d.value);
function options(w, pat, j) {
  const q = req(pat, j), nb = ORTH[j].map((k) => w[k]).filter(Boolean);
  const nc = COLORS.filter((c) => (!q || !COLORS.includes(q) || q === c) && !nb.some((x) => x.color === c)).length;
  const nv = [1, 2, 3, 4, 5, 6].filter((v) => (!q || !/[1-6]/.test(q) || +q === v) && !nb.some((x) => valueOf(x) === v)).length;
  return nc * nv;
}
// Penalty for the empty neighbours of cell i: dead cells cost a lot, nearly dead ones a little (expert).
function squeeze(w, pat, i, fine) {
  let dead = 0, tight = 0;
  for (const j of ORTH[i]) {
    if (w[j]) continue;
    const n = options(w, pat, j);
    if (!n) dead++; else if (fine) tight += 1 / n;
  }
  return { dead, tight };
}

// The part of the final score that a window already earns (everything but empty cells and favor).
function windowPoints(g, p) {
  const w = p.window;
  let s = 0;
  for (const id of g.objectives) s += OBJ(id).score(w);
  if (p.focal) s += M.FOCALS[p.focal].cells.reduce((t, i) => t + (w[i] ? w[i].value : 0), 0);
  else if (p.rareSecret) s += M.RARE_SECRETS[p.rareSecret].score(w);
  else if (p.secret) s += Math.max(...[p.secret, p.secret2].filter(Boolean).map((c) => w.reduce((t, d) => t + (d && d.color === c ? d.value : 0), 0)));
  for (const id of p.flourishes || []) if (M.flourishDone(w, M.FLOURISHES[id])) s += 2 * M.FLOURISHES[id].pts;
  for (const id of p.appHand || []) if (M.APPRENTICES[id].use === 'score') s += M.APPRENTICES[id].score(w);
  s += M.ustadScore(w);
  return s;
}

// Score placing die d on cell i. Higher is better. Works on a copy of the window, so it is safe to call anywhere.
function score(g, p, pat, d, i, level) {
  const st = style(level), w = p.window;
  let s = Math.random() * st.noise;
  if (req(pat, i)) s += st.restricted; // fill restricted cells while you can
  for (const j of ORTH[i]) {
    if (w[j]) continue;
    const q = req(pat, j);
    if (q && (q === d.color || q === String(d.value))) s -= 3; // would make a neighbour impossible
    else s -= 0.25;
  }
  if (d.color === p.secret || (p.secret2 && d.color === p.secret2)) s += d.value * st.pips;
  if (p.focal && M.FOCALS[p.focal].cells.includes(i)) s += d.value * st.pips;
  if ((p.appCells || []).includes(i) && !(p.appCovered || []).includes(i)) s += level === 'hard' || level === 'expert' ? 1.8 : 1; // apprentice card
  // Rivalry objectives: lean toward what beats the opponents.
  for (const r of g.rivals || []) {
    if (r === 'blazing') s += d.value * 0.2;
    if (r === 'moonlit' && d.value <= 2) s += 0.8;
    if (r === 'evenWeave' && d.value % 2 === 0) s += 0.5;
    if (r === 'heart' && [6, 7, 8, 11, 12, 13].includes(i)) s += 0.6;
    if (r === 'border' && isEdge(i) && d.value >= 5) s += 0.8;
  }
  if (!st.objectives) return s;

  const before = st.dead ? squeeze(w, pat, i, st.exact) : null;
  const old = w[i]; w[i] = d;
  try {
    if (st.dead) {
      const after = squeeze(w, pat, i, st.exact);
      s -= st.dead * (after.dead - before.dead) + 2 * (after.tight - before.tight);
    }
    // Ustad dice whose arrows point here: does this die help or break their rule?
    for (let k = 0; k < CELLS; k++) {
      const u = w[k];
      if (!u || !u.sym || !M.ustadTargets(k, u.sym, u.rot || 0).includes(i)) continue;
      const after = ustadValue(w, k, u.sym, u.rot || 0); w[i] = old;
      s += 0.6 * (after - ustadValue(w, k, u.sym, u.rot || 0)); w[i] = d;
    }
    s += goalGain(g, p, w, i, old, d, level);
    if (st.exact) {
      // Real points this die earns now (objectives, secret goal, Ustad dice next to it, cards).
      w[i] = old; const was = windowPoints(g, p); w[i] = d;
      s += 0.5 * (windowPoints(g, p) - was);
    }
  } finally { w[i] = old; }
  // Prefer dice of awkward values/colors for restricted cells now; open cells can wait.
  if (!req(pat, i) && g.round < 6) s -= 0.6;
  const [r, c] = rcOf(i);
  const row = [...Array(COLS)].map((_, k) => w[r * COLS + k]).filter(Boolean);
  const col = [...Array(ROWS)].map((_, k) => w[k * COLS + c]).filter(Boolean);
  for (const o of g.objectives) {
    if (o === 'prismRows' && row.some((x) => x.color === d.color)) s -= 1.5;
    if (o === 'prismCols' && col.some((x) => x.color === d.color)) s -= 1.5;
    if (o === 'numRows' && row.some((x) => x.value === d.value)) s -= 1.5;
    if (o === 'numCols' && col.some((x) => x.value === d.value)) s -= 1.5;
    if (o === 'highPair' && d.value >= 5) s += 0.7;
    if (o === 'lowPair' && d.value <= 2) s += 0.7;
    if (o === 'midPair' && (d.value === 3 || d.value === 4)) s += 0.7;
  }
  return s;
}

// Pioneer goals, flourish shapes and shared neighbor cards: points this placement adds (Hard and Expert).
// Called with die d already on cell i; old is what was there before.
function goalGain(g, p, w, i, old, d, level) {
  let s = 0;
  const pi = g.players.indexOf(p);
  const before = (fn) => { w[i] = old; const v = fn(); w[i] = d; return v; };
  for (const id of g.pioneers || []) {
    if (g.claims && g.claims[id] !== undefined) continue;
    const goal = M.PIONEERS[id];
    if (goal.met(w) && !before(() => goal.met(w))) s += goal.pts * 0.9;
  }
  if (level !== 'expert') { // Expert already counts finished flourishes in its exact scoring
    for (const id of p.flourishes || []) {
      const f = M.FLOURISHES[id];
      if (M.flourishDone(w, f) && !before(() => M.flourishDone(w, f))) s += f.pts;
    }
  }
  const N = g.players.length, cards = g.neighborCards || [];
  if (cards.length && (i % COLS === 0 || i % COLS === COLS - 1)) {
    const right = (k) => M.rightCol(g.players[k].window), left = (k) => M.leftCol(g.players[k].window);
    // Card pi is shared with the next player (my right column), card pi-1 with the previous one (my left column).
    const mine = () => M.NEIGHBOR_OBJECTIVES[cards[pi]].score(right(pi), left((pi + 1) % N)) + M.NEIGHBOR_OBJECTIVES[cards[(pi - 1 + N) % N]].score(right((pi - 1 + N) % N), left(pi));
    s += 0.7 * (mine() - before(mine));
  }
  return s;
}

const legal = (g, p, pat, d, i, extra = {}) => !checkPlacement(p.window, pat, d, i, { smoke: g.smokeBoard, anywhere: on(g, 'karigar'), ...extra });

function bestPlacement(g, p, pat, dice, level, extra = {}) {
  let best = null;
  for (const d of dice) for (let i = 0; i < CELLS; i++) {
    if (!legal(g, p, pat, d, i, extra)) continue;
    const s = score(g, p, pat, d, i, level);
    if (!best || s > best.s) best = { s, d, i };
  }
  return best;
}

// ---------- Ustad dice ----------
// Expected points from an Ustad die on cell i turned rot: +5 if its rule is met at the end, −2 if not.
function ustadValue(w, i, sym, rot) {
  const t = M.ustadTargets(i, sym, rot);
  if (t.some((j) => j < 0)) return -2;
  const rule = M.USTAD[sym].rule, ds = t.map((j) => w[j]).filter(Boolean), open = t.length - ds.length;
  const key = (x) => (rule.endsWith('Color') ? x.color : x.sym ? 'u' + x.sym : x.value);
  let chance;
  if (rule.startsWith('same')) {
    if (new Set(ds.map(key)).size > 1) return -2;
    chance = Math.pow(rule === 'sameColor' ? 0.3 : 0.25, Math.max(0, open - (ds.length ? 0 : 1)));
  } else {
    if (new Set(ds.map(key)).size < ds.length) return -2;
    chance = Math.pow(0.8, open);
  }
  return 7 * chance - 2;
}
// Best way to trade a pool die for an Ustad die and place it, or null.
function bestUstad(g, p, pat, dice, level) {
  if (!on(g, 'masterwork') || p.placed || !style(level).ustad) return null;
  let best = null;
  (g.ustad || []).forEach((slot, k) => {
    if (!slot.masters.length) return;
    const m = slot.masters[0];
    for (const d of dice) {
      const entries = [];
      if (!slot.colorFilled && d.color !== 'S' && (slot.color === '*' || slot.color === d.color)) entries.push('color');
      if (!slot.valueFilled && slot.value === d.value) entries.push('value');
      if (!entries.length) continue;
      for (let i = 0; i < CELLS; i++) {
        if (!legal(g, p, pat, m, i, { ignoreValue: true })) continue;
        const q = req(pat, i);
        for (let rot = 0; rot < 4; rot++) {
          // A value square the Ustad die covers no longer needs a matching die: that is worth a lot late on.
          let s = ustadValue(p.window, i, m.sym, rot) + slot.favor * 0.8 + (q && /[1-6]/.test(q) ? 1.5 + g.round * 0.15 : 0) - ORTH[i].filter((j) => !p.window[j]).length * 0.15;
          if ((p.appCells || []).includes(i) && !(p.appCovered || []).includes(i)) s += 1.5;
          s += Math.random() * style(level).noise - style(level).noise / 2.5;
          if (!best || s > best.s) best = { s, d, slot: k, entry: entries[0], cell: i, rot };
        }
      }
    }
  });
  return best;
}

// ---------- Apprentice cards ----------
function cardValue(g, p, id, level) {
  const card = M.APPRENTICES[id], left = 10 - g.round;
  if (card.use === 'score') {
    const now = card.score(p.window), empty = p.window.filter((x) => !x).length;
    const future = { sixes: empty / 6 * 2, ones: empty / 6 * 2, corners: [0, 4, 15, 19].filter((i) => !p.window[i]).length * 1.4, fullRows: 3 * Math.min(4, empty / 6) * 0.6 }[id] || 0;
    return now + (level === 'hard' || level === 'expert' ? future : future * 0.8);
  }
  return { favor: 2, extraDraft: left > 1 ? 2.5 : 0.5, freeColor: 1.5, freeValue: 1.5, reroll: 1, flip: 1.2, nudge: 1.4, freeTool: g.tools.some((t) => !t.gone) ? 1.5 : 0 }[id] || 1;
}
function pickApprentice(g, pi, level) {
  const p = g.players[pi];
  if (!p.appOffer) return;
  const opts = p.appOffer.map((id, k) => ({ choice: k, v: cardValue(g, p, id, level) }));
  const top = g.appDiscard && g.appDiscard[g.appDiscard.length - 1];
  if (top) opts.push({ choice: 'discard', v: cardValue(g, p, top, level) - 0.3 });
  opts.sort((a, b) => b.v - a.v);
  try { G.act(g, pi, { type: 'appPick', choice: opts[0].choice }); } catch {}
}
const hasCard = (p, id) => (p.appHand || []).includes(id);

// ---------- Playing a turn ----------
// What a tool costs this player right now, in points (a favor token is worth about a point at the end,
// a bit more while tools remain), or null if they can't use it.
function toolPoints(g, p, id, level) {
  const t = g.tools.find((x) => x.id === id);
  if (!t || t.gone || p.toolUsed || on(g, 'oldMaster')) return null;
  if (p.toolLeft) return p.toolLeft[id] > 0 ? 1 : null; // Karigar: each unused use scores 1
  const normal = t.used ? 2 : 1, cost = p.freeTool ? 0 : p.insp === 'thrift' && !p.thriftUsed && normal === 2 ? 1 : normal;
  if (p.favor < cost || (p.favor - cost < 1 && g.round < 8 && level !== 'expert')) return null;
  return cost * (g.round >= 9 ? 1 : 1.3);
}
const smart = (level) => level === 'hard' || level === 'expert';
// Empty squares that no die could ever fill now.
const deadCount = (w, pat) => [...Array(CELLS).keys()].filter((j) => !w[j] && !options(w, pat, j)).length;
const tryAct = (g, pi, a) => { try { G.act(g, pi, a); return true; } catch { return false; } };
const poolFor = (g) => (g.lock ? g.pool.filter((d) => d.id === g.lock) : g.pool);

// Ways to change a pool die before drafting it: tools, apprentice die cards, Fortune and Barter.
// Each candidate: { act, dice: [possible results], cost (in points), die }.
function dieChanges(g, p, level) {
  const st = style(level), out = [];
  if (p.placed || g.lock) return out;
  const favorPt = g.round >= 9 ? 1 : 1.3; // a favor token is worth a point at the end, a bit more while tools remain
  const reserveOk = (cost) => p.favor >= cost && (p.favor - cost >= 1 || g.round >= 8 || level === 'expert');
  if (st.tools && !p.toolUsed && !on(g, 'oldMaster')) {
    for (const t of g.tools) {
      if (t.gone) continue;
      // Karigar: no favor, each tool has 3 uses and every unused use scores 1 point at the end.
      let pts;
      if (p.toolLeft) { if (!(p.toolLeft[t.id] > 0)) continue; pts = 1; } else {
        const normal = t.used ? 2 : 1, cost = p.freeTool ? 0 : p.insp === 'thrift' && !p.thriftUsed && normal === 2 ? 1 : normal;
        if (!reserveOk(cost)) continue;
        pts = cost * favorPt;
      }
      for (const d of g.pool) {
        if (t.id === 'chisel') for (const dir of [1, -1]) { const v = d.value + dir; if (v >= 1 && v <= 6) out.push({ act: { type: 'tool', tool: 'chisel', dieId: d.id, dir }, die: d, dice: [{ ...d, value: v }], cost: pts }); }
        if (t.id === 'flip') out.push({ act: { type: 'tool', tool: 'flip', dieId: d.id }, die: d, dice: [{ ...d, value: 7 - d.value }], cost: pts });
        if (t.id === 'recast' && st.recast) out.push({ act: { type: 'tool', tool: 'recast', dieId: d.id }, die: d, dice: [1, 2, 3, 4, 5, 6].map((v) => ({ ...d, value: v })), cost: pts });
        if (t.id === 'swapTrack' && st.recast) g.track.forEach((r, k) => r.forEach((td) => out.push({ act: { type: 'tool', tool: 'swapTrack', dieId: d.id, trackRound: k, trackDieId: td.id }, die: td, dice: [td], cost: pts })));
      }
    }
  }
  if (st.cards) {
    for (const d of g.pool) {
      if (hasCard(p, 'nudge')) for (const dir of [1, -1]) { const v = d.value + dir; if (v >= 1 && v <= 6) out.push({ act: { type: 'appUse', card: 'nudge', dieId: d.id, dir }, die: d, dice: [{ ...d, value: v }], cost: 1 }); }
      if (hasCard(p, 'flip')) out.push({ act: { type: 'appUse', card: 'flip', dieId: d.id }, die: d, dice: [{ ...d, value: 7 - d.value }], cost: 1 });
      if (hasCard(p, 'reroll')) out.push({ act: { type: 'appUse', card: 'reroll', dieId: d.id }, die: d, dice: [1, 2, 3, 4, 5, 6].map((v) => ({ ...d, value: v })), cost: 1 });
    }
  }
  if (p.insp && !p.inspUsed && st.cards) {
    for (const d of g.pool) {
      if (p.insp === 'luck') out.push({ act: { type: 'inspire', insp: 'luck', dieId: d.id }, die: d, dice: [1, 2, 3, 4, 5, 6].map((v) => ({ ...d, value: v })), cost: 0.2 });
      if (p.insp === 'barter' && reserveOk(1)) g.track.forEach((r, k) => r.forEach((td) => out.push({ act: { type: 'inspire', insp: 'barter', dieId: d.id, trackRound: k, trackDieId: td.id }, die: td, dice: [td], cost: favorPt })));
    }
  }
  return out;
}

// The best drafted-die move this turn, without changing any die: a plain placement, an Ustad trade,
// or a placement that uses a once-a-game ability or a rule-bending apprentice card.
function bestDraft(g, pi, level) {
  const p = g.players[pi], pat = g.patterns[p.pattern], st = style(level), dice = poolFor(g);
  const opts = [];
  const plain = bestPlacement(g, p, pat, dice, level);
  if (plain) opts.push({ s: plain.s, run: () => tryAct(g, pi, { type: 'place', dieId: plain.d.id, cell: plain.i }) });
  const u = bestUstad(g, p, pat, dice, level);
  if (u && maybe(level)) opts.push({ s: u.s, run: () => tryAct(g, pi, { type: 'master', dieId: u.d.id, slot: u.slot, entry: u.entry, cell: u.cell, rot: u.rot }) });
  // Once-a-game Insight / Colorist and the Steady Hand / Keen Eye cards: only worth it for a clear gain.
  const bend = [];
  if (st.cards && p.insp && !p.inspUsed && (p.insp === 'insight' || p.insp === 'colorist')) bend.push({ opt: p.insp === 'insight' ? { ignoreValue: true } : { ignoreColor: true }, cost: 3 - g.round * 0.25, use: (b) => tryAct(g, pi, { type: 'place', dieId: b.d.id, cell: b.i, insp: p.insp }) });
  if (st.cards) for (const [card, opt] of [['freeColor', { ignoreColor: true }], ['freeValue', { ignoreValue: true }]]) {
    if (hasCard(p, card)) bend.push({ opt, cost: 1.5 - g.round * 0.1, use: (b) => tryAct(g, pi, { type: 'appUse', card }) && tryAct(g, pi, { type: 'place', dieId: b.d.id, cell: b.i }) });
  }
  // Loose Pane: place the drafted die on a square touching no die, for favor.
  const lp = smart(level) && p.window.some(Boolean) && !p.placed ? toolPoints(g, p, 'loose', level) : null;
  if (lp !== null) {
    const b = bestPlacement(g, p, pat, dice, level, { noAdj: true });
    if (b) opts.push({ s: b.s - lp - st.margin, run: () => tryAct(g, pi, { type: 'place', dieId: b.d.id, cell: b.i, tool: 'loose' }) });
  }
  for (const x of bend) {
    if (!maybe(level)) continue;
    const b = bestPlacement(g, p, pat, dice, level, x.opt);
    if (b) opts.push({ s: b.s - Math.max(0.5, x.cost), run: () => x.use(b) });
  }
  opts.sort((a, b) => b.s - a.s);
  return opts[0] || null;
}

// Plays the bot's whole turn (except ending it). Every step goes through G.act, so the rules are always checked.
function takeTurn(g, pi, level) {
  const p = g.players[pi], pat = g.patterns[p.pattern];
  const st = style(level);
  if (hasCard(p, 'favor') && maybe(level)) tryAct(g, pi, { type: 'appUse', card: 'favor' }); // free favor: take it now

  // Should we change a die first? Compare the best move now with the best after each change (on average).
  const base = bestDraft(g, pi, level);
  let change = null;
  for (const x of dieChanges(g, p, level)) {
    const results = x.dice.map((nd) => bestPlacement(g, p, pat, [nd], level));
    const avg = results.reduce((t, b) => t + (b ? b.s : -4), 0) / results.length;
    const gain = avg - x.cost - (base ? base.s : -4);
    if (gain > st.margin && (!change || gain > change.gain)) change = { ...x, gain };
  }
  // Stir the Kiln (second turn of a round, before drafting): is a fresh roll of the whole pool worth it on average?
  const stirCost = smart(level) && !p.placed && !g.lock && !on(g, 'reserve') && g.turn >= g.players.length ? toolPoints(g, p, 'stir', level) : null;
  if (stirCost !== null && g.pool.length) {
    let total = 0; const tries = 8;
    for (let k = 0; k < tries; k++) {
      const rolled = g.pool.map((d) => ({ ...d, value: 1 + Math.floor(Math.random() * 6) }));
      const b = bestPlacement(g, p, pat, rolled, level); total += b ? b.s : -4;
    }
    const gain = total / tries - stirCost - (base ? base.s : -4);
    if (gain > st.margin && (!change || gain > change.gain)) change = { act: { type: 'tool', tool: 'stir' }, gain, stir: true };
  }
  if (change && !maybe(level)) change = null;
  if (change && change.act.type === 'tool' && hasCard(p, 'freeTool')) tryAct(g, pi, { type: 'appUse', card: 'freeTool' }); // Borrowed Tools makes it free
  if (change && tryAct(g, pi, change.act)) {
    if (change.stir) { const d = bestDraft(g, pi, level); if (d) d.run(); } else {
      const b = bestPlacement(g, p, pat, poolFor(g), level);
      if (b) tryAct(g, pi, { type: 'place', dieId: b.d.id, cell: b.i });
    }
  } else if (base) base.run();
  breakIfStuck(g, pi);
  if (smart(level)) moveDie(g, pi, level);
  pickApprentice(g, pi, level);

  // A second drafted die: Haste (once a game) or the Quick Hands card, when a good spot is open.
  if (p.placed && g.pool.length > 1) {
    const second = () => bestPlacement(g, p, pat, g.pool, level);
    if (hasCard(p, 'extraDraft')) {
      const b = second();
      if (b && b.s > -1 && maybe(level) && tryAct(g, pi, { type: 'appUse', card: 'extraDraft' })) tryAct(g, pi, { type: 'place', dieId: b.d.id, cell: b.i });
    } else if (p.insp === 'haste' && !p.inspUsed) {
      const smart = level === 'hard' || level === 'expert', b = second(), late = g.round >= (smart ? 3 : 4);
      if (b && late && b.s > (smart ? 1.5 : -1) && maybe(level)) tryAct(g, pi, { type: 'place', dieId: b.d.id, cell: b.i, insp: 'haste' });
    }
    pickApprentice(g, pi, level);
  }
  if (on(g, 'reserve')) { placeReserve(g, pi, level); pickApprentice(g, pi, level); }
  if (on(g, 'rareGlass')) {
    const b = bestRare(g, p, level);
    if (b && maybe(level)) { tryAct(g, pi, { type: 'rare', dieId: b.d.id, cell: b.i }); pickApprentice(g, pi, level); }
  }
}

// Lead Knife / Glazier's File: move a die in the window when that rescues squares no die could fill any more.
function moveDie(g, pi, level) {
  const p = g.players[pi], pat = g.patterns[p.pattern], w = p.window, emptyCost = on(g, 'oldMaster') ? 3 : 1;
  let best = null;
  for (const id of ['leadKnife', 'file']) {
    const cost = toolPoints(g, p, id, level);
    if (cost === null) continue;
    const dead0 = deadCount(w, pat), ignore = id === 'leadKnife' ? { ignoreColor: true } : { ignoreValue: true };
    for (let from = 0; from < CELLS; from++) {
      const d = w[from];
      if (!d || d.sym || d.broken || d.color === 'W') continue;
      const rest = w.slice(); rest[from] = null;
      for (let to = 0; to < CELLS; to++) {
        if (to === from || checkPlacement(rest, pat, d, to, { smoke: g.smokeBoard, ...ignore })) continue;
        const moved = rest.slice(); moved[to] = d;
        const gain = (dead0 - deadCount(moved, pat)) * emptyCost - cost;
        if (gain > style(level).margin && (!best || gain > best.gain)) best = { gain, id, from, to };
      }
    }
  }
  if (best && maybe(level)) tryAct(g, pi, { type: 'tool', tool: best.id, from: best.from, to: best.to });
}

// Karigar: you must take a die every turn. If none fits, break the empty square that was least likely to be filled anyway.
function breakIfStuck(g, pi) {
  const p = g.players[pi], pat = g.patterns[p.pattern];
  if (!on(g, 'karigar') || p.placed || !g.pool.length) return;
  const dice = poolFor(g);
  if (dice.some((d) => [...Array(CELLS).keys()].some((i) => legal(g, p, pat, d, i)))) return; // something fits: placement already chose
  let cell = -1, fewest = Infinity;
  for (let i = 0; i < CELLS; i++) if (!p.window[i]) { const n = options(p.window, pat, i); if (n < fewest) { fewest = n; cell = i; } }
  if (cell >= 0) tryAct(g, pi, { type: 'break', dieId: dice[0].id, cell });
}

function placeReserve(g, pi, level) {
  const p = g.players[pi];
  const b = bestPlacement(g, p, g.patterns[p.pattern], p.reserve || [], level);
  if (b) tryAct(g, pi, { type: 'place', from: 'reserve', dieId: b.d.id, cell: b.i });
}

// Rare glass: take an affordable rare die once a window has room for it (rare-glass secrets need one).
function bestRare(g, p, level) {
  if (!on(g, 'rareGlass') || M.rareAt(p.window) >= 0 || !p.window.some(Boolean)) return null;
  const pat = g.patterns[p.pattern]; let best = null;
  for (const d of g.rare || []) for (let i = 0; i < CELLS; i++) {
    if (!legal(g, p, pat, d, i)) continue;
    const cost = M.RARE_BOARDS[g.rareBoard].cost(p.window, i);
    if (cost > p.favor) continue;
    const s = score(g, p, pat, d, i, level) - cost * 0.8 + (req(pat, i) && /[RYGBP]/.test(req(pat, i)) ? 2 : 0);
    if (!best || s > best.s) best = { s, d, i };
  }
  return best;
}

module.exports = { LEVELS, takeTurn, bestRare, keepFlourish, choosePattern, bestPlacement, botName };
