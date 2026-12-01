// Plays bot-only games in memory (no server) and reports how each bot level scores.
// Usage: node tools/botmatch.js [games] [levels] [modules]
//   node tools/botmatch.js 200 easy,medium,hard
//   node tools/botmatch.js 200 hard,expert masterwork,inspiration,apprentice
const G = require('../server/game');
const Bots = require('../server/bots');

const GAMES = +process.argv[2] || 100;
const levels = (process.argv[3] || 'easy,medium,hard,expert').split(',');
const mods = (process.argv[4] || '').split(',').filter(Boolean);

const stats = {}; let turns = 0, ms = 0, worstMs = 0, errors = 0, stuck = 0;
for (const l of new Set(levels)) stats[l] = { n: 0, total: 0, wins: 0, empty: 0 };
for (let k = 0; k < GAMES; k++) {
  const g = G.newGameState();
  // Rotate seats so no level always sits first.
  const seats = levels.map((_, i) => levels[(i + k) % levels.length]);
  seats.forEach((l, i) => { G.addPlayer(g, i, Bots.botName(g.players.map((p) => p.name), l)); g.players[i].bot = l; });
  g.modules = Object.fromEntries(mods.map((m) => [m, true]));
  G.start(g);
  g.players.forEach((p, i) => G.choosePattern(g, i, Bots.choosePattern(g, i, p.bot), Bots.keepFlourish(g, i, p.bot)));
  let guard = 0;
  while (g.phase === 'playing' && guard++ < 500) {
    const pi = g.order[g.turn], t0 = performance.now();
    try { Bots.takeTurn(g, pi, g.players[pi].bot); } catch (e) { errors++; if (errors < 4) console.error(e); }
    const dt = performance.now() - t0; ms += dt; worstMs = Math.max(worstMs, dt); turns++;
    try { G.act(g, pi, { type: 'pass' }); } catch { stuck++; G.forceEndTurn(g, pi); }
  }
  const best = g.results[0].total;
  for (const r of g.results) {
    const s = stats[g.players[r.i].bot];
    s.n++; s.total += r.total; s.empty -= r.empty; if (r.total === best) s.wins++;
  }
}
console.log(`${GAMES} games, ${levels.length} players: ${levels.join(' / ')}${mods.length ? ', modes: ' + mods.join(', ') : ''}`);
for (const [l, s] of Object.entries(stats)) console.log(`${l.padEnd(7)} avg ${(s.total / s.n).toFixed(1).padStart(5)}  wins ${(100 * s.wins / s.n).toFixed(0).padStart(3)}%  empty cells ${(s.empty / s.n).toFixed(1)}`);
console.log(`bot turn time: avg ${(ms / turns).toFixed(1)} ms, worst ${worstMs.toFixed(0)} ms${errors ? `, ${errors} errors` : ''}${stuck ? `, ${stuck} forced turn ends` : ''}`);
