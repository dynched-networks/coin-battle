# Clanker Coin — Golden Gulch & Thrilling Spine

A two-player, browser-based coin battle inspired by the Coin Battle mode from
*Super Mario Bros.*-style games. Two scrolling courses, two people in different
locations, and a first-to-the-goal race. You can also grab your rival, carry
them, and throw them across the course — or off a moving mine cart.

No accounts, no downloads for players. Host a room, share a four-letter code (or
the invite link), ready up, and play.

This is the playtest build: original code and original art, no Nintendo assets.

## Run it

Requires Node.js 20 or newer.

```bash
npm install
npm start
```

Open <http://localhost:3000>. To let someone in another location join, expose
port 3000 with any Node host or tunnel and share the URL it gives you. The server
listens on `0.0.0.0` and respects `PORT`, so `PORT=8080 npm start` works too.

## Test

```bash
npm test
```

The input mapping, both course layouts, coaster placement, power-up blocks and
server grab rules have a regression suite using Node's built-in test runner. The
server test boots the app on an ephemeral port, plays a real two-client match and
takes roughly nine seconds.

## Put it online

Any host that runs a Node process and keeps WebSocket connections open works
(Render, Fly.io, Railway, a small VPS). The included Compose setup is the
shortest path:

```bash
docker compose up -d --build
```

Open <http://localhost:4567>. The app keeps listening on port 3000 inside the
container; `compose.yaml` publishes it as `4567:3000`, so only the host side is
4567. Change the left-hand number to publish a different host port.

`docker compose logs -f` follows the logs and `docker compose down` stops the
stack. To use plain Docker instead:

```bash
docker build -t clanker-coin .
docker run --rm -p 4567:3000 clanker-coin
```

Put it behind HTTPS and the client automatically switches to `wss://`. Health
check: `GET /healthz`; the Join tab reads open lobbies from `GET /api/rooms`.
Rooms are in memory, so restarting the process clears any live rooms.

## Play with a friend

1. One player enters a name, picks **Golden Gulch** or **Thrilling Spine**, sets
   the coin goal and match timer, and clicks **Host a battle**. On Thrilling
   Spine, the host can also switch **low flyers** and **mines** off separately.
2. The VS lobby shows the selected course and rules, both player slots and a
   copyable invite link. Copy it (or use **Share** where the browser supports it)
   and send it to the other player. The invitee rides whatever course and rules
   the host picked.
3. They open the link; the room code is filled in and a banner confirms the
   invitation. They add a name and click **Join battle**. They can also open the
   **Join** tab, where rooms waiting for a second player are listed automatically.
4. Both players click **I'm ready**; the host clicks **Start battle**.
5. First player to the host's coin goal wins — the defaults are 60 coins on
   Golden Gulch and 100 on Thrilling Spine. If nobody reaches it, the biggest
   pile when the clock runs out wins. Get close and grab your rival to throw them
   off their route. Ready up again for a rematch.

**Practice solo** drops you into the course you picked on your own, useful for
testing the controls and seeing each level.

## Controls

| Action | Keys |
| --- | --- |
| Move | `A` / `D` or `←` / `→` |
| Jump | `Space`, `W`, or `↑` (hold for a higher jump) |
| Grab / throw | `E` or `F` |
| Gamepad | Left stick or D-pad to move; primary face button to jump; west face button to grab / throw |
| Touch | On-screen D-pad to move; Jump button; Grab button |

On phones and tablets, the D-pad, Jump and Grab buttons appear over the game
during a match. Keyboard, a USB/Bluetooth gamepad and touch input all work at
the same time, so a controller remains usable if one is connected. The Sound
button in the top bar mutes both effects and music, and remembers the choice.

### Gamepads

Connect a controller, then press a button or move a stick so the browser
exposes it. The top bar shows a controller pill when a pad is detected. The game
uses the standard mapping: left stick or D-pad to move, either primary face
button to jump, and the west face button (X on an Xbox pad, square on a
PlayStation pad) to grab or throw. Switch Pro Controllers put B on the bottom
and A on the right (the reverse of Xbox labels), so both jump buttons are
accepted without remapping. Menus
stay keyboard/mouse, and detection depends on the OS/driver handing the pad to
the browser.

## Courses

### Golden Gulch

Golden Gulch is 240×16 tiles — six screens wide — and mirrored around the
middle, so both spawns get the same route. It is built from three sections per
side: an opening run, an inner shelf route and a spring-filled core. Each player
starts at an outer end and can explore toward the centre; the camera follows
your runner as the course scrolls.

- **Coins** are worth 1 and respawn seven seconds after pickup. There are one
  hundred and twenty of them spread across low ground, brick shelves, pipe tops,
  spring routes and the high route.
- **Gold `?` blocks** pay 3 coins. Each player has their own 8-second cooldown per
  block, so a block is never "used up" for your rival. Thirty-four blocks sit
  across the course; six of them hide a power-up.
- **Ten pit gaps** (five per side) drop you back to the last safe ground. Falling
  costs time, not coins; look for the coin arcs over each pit. Any knockout,
  including a fall or a flyer hit, waits **1.5 seconds** before respawning.
- **Spring pads** launch you high enough to reach the upper shelves or clear a
  gap. They are solid, so hop onto one rather than running into its side.
- **Power-ups** start hidden inside special `?` blocks and are mirrored for both
  players. Bump one to pop the item out, then jump into it to collect it. Sprint
  boosts speed for 9 seconds, Shield absorbs one grump hit for 12 seconds, and
  Double Jump adds one air jump for 12 seconds. Picking up a new power replaces
  the old one, and each item returns to its block 18 seconds after pickup.
- **The raised centre bridge** is where both halves meet. The `?` blocks above it
  are the riskiest pickups — hop onto a block, then jump for the high coins.
- **Grumps** patrol the walkways and platforms. Land on one to squash it for a few
  seconds; touch one and you are stunned and knocked back.
- **Grab and throw** is the direct counter to a rival's route. Get within arm's
  reach and press Grab to hoist them overhead; press it again to throw in the
  direction you are facing. A carrier is slowed while holding a rival, and a
  carried rival is released automatically after five seconds.
- **Default goal:** first to 60 coins.

### Thrilling Spine

A longer, bottomless mine — 480 tiles wide, twice Golden Gulch — built around a
single fast coaster. There is no floor: both players spawn on the 416px-wide cart
deck, and the cart reverses back and forth at about 430 pixels per second along a
hand-authored bone rail with long ramps, sweeping drops and broad crests through
the cavern.

- **Coins** follow the reference's readable rhythm: sparse diagonal chains that
  trace the rail's slope, mixed with five two-row caches on the broad crests and
  shelves. Chain
  lengths, spacing, heights and droughts still vary, so there is no single
  repeating jump pattern. Jump from the moving deck to sweep a chain or cache,
  then land back before the cart carries on without you.
- **Flying enemies** patrol above the track on mixed paths and kill on contact.
  Time your jumps around them; a hit knocks you out for **1.5 seconds** and the
  cart keeps moving. The host can switch them off in room setup.
- **Low floating mines** hover just above the deck and force a timed jump. They
  bob and drift enough that you cannot clear them by standing still. They can be
  switched off independently of the flyers.
- **Falling off** does not end the round or cost coins. You drop back onto the
  cart after 1.5 seconds, which keeps the duel moving but gives your rival a free
  run at the next arc.
- **Grab Gloves are the throw power-up.** Two gloves float above clear stretches
  of the rail. Ride through one to claim it, then grab your rival (they spawn at
  opposite ends, so step together) and throw in the direction you are facing. A
  rider who already holds a glove leaves the next one for their rival. The same
  five-second carry timeout applies, and a wipeout loses the glove until you
  collect another.
- **No blocks, grumps, springs or timed power-ups** on this course — the ride,
  the flyers and the Grab Glove throws are the whole fight. Turn both hazard
  switches off for a pure coin-and-throw lap.
- **Default goal:** first to 100 coins.

## How it works

```
server.js            Node HTTP + WebSocket server: static files, rooms, referee
shared/level.js      Deterministic course registry and level data used by both sides
public/index.html    Home, lobby, HUD, results
public/style.css     All styling
public/js/main.js    Screen flow, room lifecycle, HUD/results rendering
public/js/game.js    Fixed-step platformer simulation and network events
public/js/render.js  Canvas art for the course, runners, coins and effects
public/js/input.js   Keyboard, gamepad and touch input
public/js/audio.js   Synthesized WebAudio effects and match music
public/js/net.js     Tiny WebSocket client
```

- **Movement is local.** Each browser simulates its own runner at a fixed 60 Hz,
  so controls respond immediately regardless of distance.
- **The server is the referee.** Coins, coin-block cooldowns, scores, grab/throw
  state, the goal target, death timers and the match clock live in the room on
  the server. A pickup is predicted locally for responsiveness, then confirmed
  or denied by the server. The score can only come from the server.
- **Positions** are sent at 25 Hz; the opponent is interpolated and drawn with
  their name tag.
- **Rooms** are in memory: two players, a four-letter code, deleted when everyone
  leaves. Restarting the server clears rooms.

## Known limits (on purpose, for this first build)

- Two players only, two levels, no accounts or persistent stats.
- The host's clock remains as a fallback if neither player reaches the coin goal.
- No reconnection: if the connection drops mid-match, the round ends and you
  return to the menu.
- If a player leaves mid-match, the other player gets the results screen with the
  score at that moment.
- Touch controls cover movement, jump and grab and appear on mobile/coarse-pointer
  devices. Gamepad support depends on the browser and OS exposing the controller.
- The server is a plain Node process; it needs a host that can run `npm start`
  or the included Compose stack and keep a WebSocket open (Render, Fly.io,
  Railway, a VPS, or a tunnel).
- Friendly-game trust model: the server checks every claim against the last
  position the client reported. That stops accidental or casual cheating, but it
  is not an anti-cheat system against a modified client.

## Next steps worth taking

- A third course and per-level mutators.
- Server-authoritative enemy positions (they are deterministic-ish clients today)
  so stomps look identical on both screens.
- Reconnect-within-30-seconds for dropped players.
- More course themes, moving platforms and alternate level routes.
- More music tracks and per-level soundscapes.

---

Fan-made tribute. Not affiliated with or endorsed by Nintendo. All art is drawn
in code and all code is original.
