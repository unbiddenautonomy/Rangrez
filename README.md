# Rangrez

An online dice-drafting game for 1 to 6 players: draft colored dice and place them into a stained-glass window, following the color and value restrictions of your window pattern. Players join the same room by a 4-letter code (or a shared link) from any device and play in real time.

## Run it

### On Cloudflare (recommended for playing online)

The app runs as a Cloudflare Worker. Each room is a Durable Object named by its code, which holds the players' live WebSocket connections, saves the game after every move, and uses an alarm for timed turns. Accounts and each player's game list live in another Durable Object with built-in SQLite storage, and custom patterns in a third. There is no separate database to create. Static files in `public/` are served by Workers Static Assets. Everything fits in Cloudflare's free plan.

**Deploy from GitHub (Workers Builds):** in the Cloudflare dashboard go to Workers & Pages → Create → Import a repository, pick this repo, and keep the defaults (build command empty, deploy command `npx wrangler deploy`). The Worker name must be `rangrez` to match `wrangler.jsonc`. Every push to `main` then deploys automatically. You get a URL like `https://rangrez.<your-subdomain>.workers.dev`.

**Or deploy from your computer:**

```bash
npm install
npx wrangler login
npm run deploy
```

**Test the Cloudflare version locally:** `npm run dev:cf`, then open http://localhost:8787.

### With plain Node.js

Requires Node.js 22.5 or newer (it uses the built-in `node:sqlite`).

```bash
npm install
npm start            # http://localhost:3000 (set PORT to change)
```

Friends on the same Wi-Fi can open `http://<your-computer-ip>:3000`. Accounts, games and custom patterns are saved in `data/rangrez.db` (set `DATA_DIR` to move it).

### Playing

Create an account (name and password) or press **Play as a guest** (just a name), then press **Create a room** and share the code or the **Copy link** button. Friends can join with an account or as guests.

- **Guests:** a guest's seats are kept in that browser (a cookie that lasts about a year), so a guest can leave and come back on the same browser. Their games don't show on other devices and are lost if they clear their browsing data. A guest can log in or create an account at any time (the **Log in** button at the top) and keeps every game they're in.

- **My games:** every game you're in is listed on the home screen, with whose turn it is. Leave any time and open it again later, from any device you log in on (guests: from the same browser).
- **Turn timer:** in the waiting room the host picks **No timer** (a game can stretch over days) or **2 minutes per turn** (when time runs out, that player passes).
- Rooms are kept for 30 days without activity.

## How to play

- Each player is dealt 4 window patterns, one per difficulty tier (3 to 6), and a secret color. Difficulty = favor tokens you get.
- 10 rounds. Each round the pool has 2 × players + 1 dice. Turn order goes around and back (1-2-3-3-2-1), so everyone drafts twice. The start player rotates each round.
- On your turn you may place one die and use one tool, in any order, then end your turn.
- Placement: your first die can go on any square; every later die must touch a placed die (diagonals count). Dice of the same color or the same value may never be orthogonally adjacent. Tinted cells need that color; faded-die cells need that value.
- Tools cost 1 favor the first time anyone uses them in a game, then 2.
- Scoring: 3 public objectives + pips of your secret color + favor left − 1 per empty cell.

## Game modes

The host can tick any mix of optional modes in the waiting room (`server/modules.js`). A mode that can't be used with the current table is greyed out with the reason shown.

- **Private reserves:** 10 dice of your own (2 per color). One turn each per round from a pool of players + 1 dice; on your turn you may draft one pool die and place one reserve die. Works well for 1v1.
- **Rivalry objectives** (2+ players): one public objective ranks the players, scoring 12 / 8 / 5 by place; ties share the points.
- **Pioneer goals** (2+ players): three extra goals; the first player to reach one claims it at the end of their turn.
- **Flourish patterns:** two secret two-color shapes; each one kept gives +1 favor and scores its points if completed, or loses them if not.
- **Mirror objectives:** symmetry cards join the public objectives (at least one is dealt).
- **Focal points:** replaces secret colors with a secret set of 5 squares; score the pips on them.
- **Smoke glass:** a gray die joins the pool each round, and a few more are mixed into the bag. Gray dice never go on colored squares or beside another gray die, and a placement card limits them further. One tool and one public objective use them.
- **Rare glass** (not with Focal points): a board of 3 rare dice replaces one tool. Pay favor (the board sets the price) to place one ignoring color rules; one per window. Secret colors become rare-glass secrets.
- **Inspiration:** each player gets a personal ability, used once a round or once a game.
- **Solo vs the Old Master** (solo only, not with Private reserves): 4 dice a round over 2 turns, tools paid with a pool die of the tool's color, 1 to 5 tools for difficulty, empty squares cost 3. Beat the total of the round track.

- **Apprentices:** every window gets 2 apprentice squares (1 less favor). Covering one offers the top 2 apprentice cards (keep 1) or the face-up discard. Cards are one-time boosts or end-game bonuses.
- **Ustad dice:** instead of placing a drafted die, give it to a matching entry on the Ustad board and take that slot's orange Ustad die (plus favor). Place it with its arrows where you like: +5 if the dice it points at meet its rule, −2 if not.
- **Toil objectives:** hard-won cards join the public objectives (at least one is dealt).
- **Neighbor objectives** (3+ players): only 1 normal objective; each pair of neighbors shares a card scored on their touching columns, and both score it.

- **Karigar (artisan rules)**, 1 to 4 players including solo: a standalone way to play, so ticking it switches the other modes off. No identical dice in the pool, you must take a die every turn and break a square (−1) if it fits nowhere. No favor: each player gets 3 uses of each tool, and each unused use scores 1. (Adapted to Rangrez's 4 × 5 windows, so 10 rounds instead of 12.)

Rooms hold up to 6 players. With 6, tick Focal points or Rare glass (there are only 5 secret colors); Private reserves are recommended for 5 and 6.

With Private reserves, Stir the Kiln is replaced by three reserve tools. Mirror cards are never dealt with the standard objective they clash with.

## Window patterns

`server/patterns.js` holds 64 hand-designed windows, 16 at each difficulty. Difficulty is also the number of favor tokens you get.

| Difficulty | Restrictions | Design rule |
|---|---|---|
| 3 | 8 to 9 | Mostly colors, at most 3 values, spread out, open edges to start from |
| 4 | 9 to 11 | About half values, a few restricted cells side by side |
| 5 | 12 to 13 | Mostly values, in clusters, restricted edges |
| 6 | 14 to 15 | Values dominate, dense blocks, very few open cells |

`node tools/windows.js` checks that no window asks for impossible neighbours, that every window can be completely filled, and simulates games to measure how many cells a sensible player leaves empty. On average that's 1.2 empty cells at difficulty 3, 1.4 at 4, 1.9 at 5 and 2.5 at 6.

### Your own patterns

The **Pattern editor** on the start page lets you paint patterns on a grid (or import JSON), with a name and difficulty 3 to 6. They're saved on the server. In the waiting room the host picks which set to deal from: originals, custom, or both.

JSON format:

```json
[{ "name": "My Window", "difficulty": 4, "rows": ["R...3", ".G.4.", "..B..", "1...Y"] }]
```

`.` open · `R` crimson · `Y` amber · `G` jade · `B` cobalt · `P` violet · `1`-`6` value

## Bots

In the waiting room the host can add **Easy**, **Medium**, **Hard** or **Expert** bots, so you can play solo or fill empty seats.

Every level may use everything in the game: tools, Ustad dice, Inspiration abilities and apprentice cards. They differ in how well they judge a move.

- **Easy** never skips a turn, but its move choices are very random, so it often misses the better spot. When a card, ability or tool looks useful it uses it 70% of the time.
- **Medium** fills restricted squares while it can and favors its secret color. It buys a tool only for a big gain, and some randomness in its judgment means it sometimes picks a weaker move.
- **Hard** also avoids moves that leave squares unfillable, plays toward the public objectives, buys tools for smaller gains, and plans around its Ustad dice, Inspiration ability and apprentice cards.
- **Expert** makes almost no random choices. It scores moves with the real end-of-game scoring, counts how many dice each empty square can still take, also weighs Recast and Time Pane, and picks the window that best fits its secret goal.

In simulated 4-player games with one bot of each level, Easy averages about 38 points, Medium 45, Hard 50 and Expert 53, and Expert wins about half the games. With Ustad dice, Inspiration and Apprentices on, the averages are about 50, 60, 69 and 71.

`node tools/botmatch.js [games] [levels] [modes]` plays bot-only games in memory and prints each level's average score, win rate and turn time, for example `node tools/botmatch.js 200 hard,expert masterwork,inspiration,apprentice`.

## Test

With a server running, `PORT=3000 npm test` (Node) or `HOST=localhost:8787 npm test` (wrangler dev) plays a full 3-player game with bots over WebSockets.

## Code layout

- `server/game.js`: rules engine (drafting, placement, tools, scoring)
- `server/patterns.js`: the 64 built-in window patterns
- `server/room.js`: one room's players, seats, messages, bot turns and turn clock, shared by both servers
- `server/accounts.js`: accounts, guests, password hashing (PBKDF2), login sessions and game lists
- `server/bots.js`: Easy, Medium, Hard and Expert bots
- `server/index.js`: Node server
- `worker/index.js`: Cloudflare Worker and Durable Objects
- `public/`: the browser app
