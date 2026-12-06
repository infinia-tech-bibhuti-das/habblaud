# What's new

What went into each Habblaud version. Each version has its section here, and its text becomes the
[GitHub release](https://github.com/marmottajr/habblaud/releases) notes (`npm run release`), which Habblaud opens in
**Settings › About › See what changed**.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the numbers follow
[semantic versioning](https://semver.org/): a fix bumps the last number (0.2.**1**), a feature bumps the middle one
(0.**3**.0).

## [Unreleased]

### Added

- **Antigravity agents now appear in the office.** Habblaud reads Google Antigravity's readable conversation logs
  (`~/.gemini/antigravity/brain/<conversation>/.system_generated/logs/transcript.jsonl`) and shows each live
  conversation as an agent in its project room: busy while the model is on a turn, idle after its final answer, with the
  latest tool call (read/edit/write/run) as the activity and the conversation itself in the terminal. New provider
  `antigravity`, also in the session history. Read-only; `HABBLAUD_ANTIGRAVITY=0` turns it off.
- **The message box now takes images and slash commands, like New agent.** Paste a copied image (Ctrl/Cmd+V) or use
  the paperclip to attach files to a message; on infiniacode they upload to `~/.habblaud/attachments` and the message
  carries the paths. Typing `/` in the box suggests the project's infiniacode commands. The paste, attachment and
  command behaviour now lives in one shared module (`ui/message-input.ts`) used by both screens.
- **A failed agent tool call now sets off an alarm in the room.** When a tool or session errors (for example a
  `provider.transport` / `ECONNRESET` while a tool runs), the room lights up with the same red alarm as a failed CI,
  a `!` balloon on the responsible agent and an alert notice. It clears on that agent's next success or after three
  minutes. Works for Claude Code, Codex and infiniacode.
- **New agent: pasting a copied image (Ctrl/Cmd+V) into the request becomes an attachment.** Before, you could only
  attach through the "Attach" button; now, as in the terminal, just copy an image (a screenshot, for example) and
  paste it into the request field. It works for Claude Code and infiniacode sessions: the file goes to
  `~/.habblaud/attachments` and the request carries the path for the agent to read.
- **Infiniacode new agent: slash commands in the request.** Type `/` in the request field to see the project's
  commands (the same ones as infiniacode, such as `/review` and `/init`), choose with the arrow keys and Enter/Tab, and
  fill in the arguments. The command runs in the new session; a `/` that is not a known command still goes as text.

### Removed

- **Demo mode fully removed.** The office no longer has fictional agents: the browser's `?mock=1`, the server demo
  mode (`POST /api/demo`), the simulated "My day", terminal, messages and permission data, and the fake Habblaud World
  scenarios are gone. Nothing changes for people using the real office.

### Fixed

- **Archived sessions that started running again in infiniacode appear in the office.** An archived and reopened
  session (and the subagents it is running) was left out because `archived` won over the active session list; now
  whoever is active stays visible, with the room and subagents in the right place.

## [1.0.3] - 2026-10-16

### Fixed

- **City: "Answer" and "Show in the office" in notices return to the office and open the agent's request.** With the
  city open, clicking a request or question notice (and the browser notification, the requests chip in the bar and
  Deliveries) did nothing visible: the agent was selected behind the city. Now the city closes, the drawer opens on
  the agent and the request card receives focus.

## [1.0.2] - 2026-10-16

### Fixed

- **City: entering and liking work again after leaving the tab in the background.** After half a minute with Habblaud
  in another tab or window, the character stopped sending its position to Habblaud World: it walked on screen, but
  "Enter" and liking said to get closer to the door.

## [1.0.1] - 2026-10-16

### Fixed

- **City: the keys walk again.** In 1.0.0, with the launch popups and the Habblaud World window on the page, WASD,
  the arrow keys and the office shortcuts stopped responding even with everything closed: a closed `<dialog>` stays on
  the page and was taken for an open modal. Only open dialogs count now.

## [1.0.0] - 2026-10-16

Why 1.0: the office (rooms, characters, subagents, usage per account, terminal, timelapse, phone with login) has
been stable for several versions, and Habblaud World arrives complete: account, character, building, city, visits and
light social features. To update: `git pull` and `npm run docker:up`.

### Habblaud World

Habblaud's online city is live: each Habblaud becomes a building, lit live while the agents work, and each person
walks around the city with a character. **It is on by default**, pointing to `server.habblaud.com`; **nothing leaves
the computer until you create the account** and sign in, and `HABBLAUD_WORLD=0` turns everything off (it even hides
the routes). Access is released through a waitlist. What can leave and what never leaves is in
[`docs/world/privacidade.md`](docs/world/privacidade.md); the README has the complete **Habblaud World** section in
all four languages.

- **Configure and test:** without `HABBLAUD_WORLD_URL`, the official server (`https://server.habblaud.com`;
  `npm run docker:up` and the server log say "(default)"); when set, the set value wins (only `https://` or
  `wss://`; if refused, the World stays off, with the reason in the log). `HABBLAUD_WORLD=0` turns everything off,
  and `HABBLAUD_WORLD_DEV=1` accepts a local world server without TLS at `http://127.0.0.1:<port>` (`npm run dev`
  already accepts it) or, from inside Docker, at `http://host.docker.internal:<port>`. `docker-compose.yml` passes the
  three variables through and links `host.docker.internal` to the host (`extra_hosts` with `host-gateway`, harmless on
  macOS), and `npm run docker:up` ends by saying whether the World is on and which server it points to. The build
  writes `dist/build.json` with the commit and whether the copy was modified (it goes in the first message of the
  building connection).
- **Its own window:** Habblaud World has its own button in the top bar (the city icon, next to Settings; it only
  appears with the world server configured) and opens in its own modal, outside Settings: the building in pixels, the
  account state in the header and everything else in a scrollable body. The "in the world" chip next to the version,
  the launch popups and the "While you were away" notice open the same window, on the right screen.
- **Account:** in the Habblaud World window. **Create account** (email and a password of 12 characters or more, the
  summary of what leaves and what never leaves the computer, the truthful-data line and the mandatory acceptance of
  the Terms of Use and Privacy Policy; the anti-robot challenge is solved by Habblaud itself) or **I already have an
  account**; a 6-digit code with resend; **Forgot password**; **Devices** (up to 3, with revoke) and sign out. On the
  waitlist, only the notice, without position or estimate, and the open Habblaud checks by itself every 30 minutes
  whether access has been released. Everything only from the computer itself: never from the phone port, and anything
  that acts on the account only with local access (the terminal lock). The device token stays in
  `~/.habblaud/world.json` (permission 600; in Docker, in the `/data` volume) and never goes to the browser, the
  snapshot, the logs or the URL.
- **Player name chosen at sign-up (reserved on the waitlist):** sign-up asks for the player name (3 to 20 characters,
  unique in the world) together with email and password, checked on the spot and, if already in use, with a notice in
  the field itself. It is reserved for the account while it waits in the queue (the waiting screen shows "Your player
  name: X (reserved)") and becomes the character's name, which is born with it without asking for the name again (it
  can be changed later, once every 30 days); old accounts, without a reservation, still choose the name when creating
  the character. `docs/world/privacidade.md` now says that the world server stores, besides the country, the sign-up
  IP and the last password login IP, for auditing (only the administration sees them; deleted with the account;
  included in "Download my data"), and no others.
- **Launch popups:** three notices in modal windows, over the office (and Settings). **New: Habblaud World**, for
  those who do not have an account yet, with the **Create account** button: "Not now" brings it back in 3 days (at
  most 3 times), "Don't show again" ends it and, once the account is created, it does not return. **You are on the
  waitlist**, right after sign-up (or when opening the page already on the waitlist), once per browser. **Access
  released!**, when your turn comes and the character does not exist yet, with **Create character** taking you
  straight to its screen. None of them appear on the phone port, in the timelapse or in demo mode.
- **Character:** player name, visual cue, the same appearance editor as the agent drawer, 2 or 3 personality traits
  (incompatible ones are disabled) and an introduction phrase from the list; you can create it while still on the
  waitlist. If moderation changes the name, the section asks for a new one, which goes in without waiting the 30 days.
- **Building visibility:** live or discreet, closed to visits, hide country, tokens (tiers only), leaderboard,
  compactions and **Notify when someone knocks** (off by default).
- **Account and data** (new screen in the Habblaud World window): the **Email me before removing my building for
  inactivity** switch; **Download my data**, which saves `habblaud-world-dados.json` with what the world stores about
  the account (once a day); and **Delete account** in three steps: what disappears and when (the building and profile
  immediately; the account, likes, blocks, reports made and devices from the database in 7 days; from backups, in up
  to 30), the confirmation, which sends a code to the email, and the code. With the account deleted (here or on
  another computer), the building connection closes and `world.json` disappears from this computer; the section says
  the account was deleted.
- **Your building in the world:** with access released and the character created, the **Your building** card shows
  whether the building is connected, reconnecting, paused or out of the world (or whether the character is still
  missing), how many floors and agents it has, when the last upload went out and, if the world rejects an upload, the
  reason. When the world server stops the building, the card says why: **Update Habblaud** (old version), **Connected
  on another computer** (with **Bring to this computer**), account suspended or banned (with **Appeal by email**,
  which opens an email to privacidade@habblaud.com with the account id in the subject) or account deleted. A building
  marked **unverified** shows the badge and **Contest by email**, and the world in maintenance appears as **Under
  maintenance** (Habblaud retries on its own, with a wait). **Pause** stops sending immediately and darkens the
  building, keeping the lot; **Resume** lights it again. **Leave the world** (in two clicks, with the difference from
  pause next to it) removes the building immediately and frees the lot; the account and character remain, and
  **Return to the world** creates a new building on another lot (leaving on another computer also applies here).
  **See what was sent** opens the exact JSON of the last upload, with the time, the size in bytes, the world's
  response (with the bytes it counted) and a copy button: it is everything that left the computer. The theme chosen
  in **Appearance › Office theme** also applies to the building (and the theme stored for the building applies to the
  office), and the top bar gains the "🏙️ in the world" / "⏸ paused" / "⚠️ stopped" badge, which opens the section
  (it disappears in the narrow bar and on the phone).
- **The building goes up to the world:** with the account released and the character created, Habblaud opens a
  connection (WebSocket) to the world server and sends the building live: one floor per room with someone present and,
  per agent, only a random id, main or subagent, the tool, the status, a drawn name and the appearance; plus the theme,
  tasks completed in the day as a tier, the building tokens rounded (disableable) and, if you enable them,
  compactions. Floor and agent ids are random and change every 24 h (±6 h); paths, room names, titles, activities,
  model, branch, account and edited names never leave. It sends on change (at most once every 5 s), reconnects on its
  own with growing waits (2 s to 60 s, also during world maintenance) and stops when the server asks (account
  suspended, banned or deleted, old version, connected elsewhere). Demo-mode agents never go up. Tasks and compactions
  are counted even with the building paused or disconnected, and go in the next upload.
- **The city (World button):** with the scene available (`meta.world.scene.available`), the **World** button next to
  Timelapse swaps the office for the Habblaud World city, in 3/4 pixel art in the same style: 6-lot blocks with
  sidewalk, curb, lampposts, trees, crosswalks and the central square with the fountain, benches and totem; empty lots
  become gardens (park, lake, orchard, café). Each building has the height of the open projects (up to 12 floors drawn,
  with a "+N" sign above that), windows lit in proportion to working agents and blinking amber for those waiting, the
  owner's theme (pumpkins, webs and bats at Halloween; snow, lights, garland and tree at Christmas), everything dark
  with the "Closed" sign when the building is out, color and finish from the lot seed and the sign with the flag, the
  owner's name and the ❤️ likes. The bottom row of each block shows the facade with the storefront and the door; the
  top row, with the door facing north, shows the roof with the entrance awning and the back. At night the lampposts and
  windows light up. Walk with arrows/WASD (Shift runs) or by clicking (the office's A*); the camera follows, with the
  usual zoom and pulling back until you see about 200 buildings; near a door **Enter (E)** appears (see "Visiting a
  building", below). Hovering over a building opens the card (owner, country, state, floors up to "24+", agents
  working, waiting and idle or "discreet mode", likes, "in the world since"); clicking a player opens the profile
  (character, country, traits, phrase, building and likes received). Other players walk smoothly, a little behind, at
  the pace positions arrive (5 per second for the 20 nearest, 2.5 for the others), with the name above; whoever stops
  on a bench appears seated (you too), and when away your character stands still where it is. The minimap in the
  corner shows the surrounding blocks, brighter the more buildings are on, and takes the camera wherever you click.
  Esc or **Office** return, and reopening the city returns exactly where you were (the character, camera and zoom,
  without blinking); Settings stays open in the city, and the office stops drawing meanwhile. The scene is only
  loaded when it opens. **Paused or out of the world, your building is dark, but you can walk around the city**: with
  the scene open, the connection carries only the first message, the heartbeat and the scene commands, never the
  building packet, and closes with the scene. Account banned, suspended or deleted (or the building stopped for an old
  version or another computer): the World button disappears; it also only appears from the computer's own page (never
  from the phone port or without local-only access).
- **The city through the local server:** with the scene open, Habblaud asks the world server for the piece of the city
  around your character (`view`) over the same building connection and passes it to the browser through
  `GET /api/world/stream` (SSE: the whole state on open, then each change in order); with the scene closed, it
  notifies (`view.off`) and nothing else comes down. Buildings per chunk with revision (a jump requests the area
  again), nearby players, minimap and your position stay only in memory. Character commands (`POST /api/world/cmd`:
  walking, profile, entering and leaving a building and the light social ones) are checked field by field, at most 5
  batches per second and only the last step of each batch; at most 4 tabs with the city. Only from the computer itself
  and only from the page itself (never from another site). The city geometry (lots, blocks, doors, chunks and what is
  walkable) is in `shared/world/city.ts`, the same as the world server. Your character enters the street at the
  position the world server validated (on your door's sidewalk or in the square).
- **Visiting a building:** within 2 tiles of a building's door, **Enter (E)** takes you inside: the owner's office as
  they see it, with their theme, rooms with the day's fictional names ("Project Ipê", "Project Jade"...) and agents in
  their current status (typing, hand raised, watching the terminal or idle, with social life simulated in your
  browser), changing immediately with each owner packet. You enter by elevator with your character and a **visitor**
  badge and walk with the keyboard or by clicking (without sitting at desks). The top strip says whose building it is,
  how many floors and agents and whether it is in discreet mode (empty rooms, with the lights on) or dark (paused:
  everything dark); the side panel lists the rooms and agents (name, role, tool and status; clicking opens a card with
  that and nothing more). Nothing that comes from the world has a time, so inside there is no popcorn, web, timer or
  "waiting for X". **Leave** through the button, Esc or the reception elevator returns to the sidewalk in front of the
  door. In the panel, **Like** (with the total; from inside, without the door distance) and **Leave a stamp** (one of
  the 8 doorman stamps, one per building per day); the reception corkboard shows the stamp you left today and, in your
  own building, those from "While you were away". A building closed to visits, full (20 visitors), blocked or too far
  away gives an on-screen notice. Nothing that acts on the office exists in the visit (not the terminal, drawer, feed,
  notices, permission requests, messages, My day, timelapse, editor or room renaming): it runs in a separate world
  that only talks to `/api/world/*`, and no step of yours inside leaves the computer. The social-life coins of visited
  agents stay in a separate key and disappear on exit. **See how others see it** (in the **Your building** card and at
  your building's door) enters your own building. **For the owner:** the top badge gains "👀 N" and the **Your
  building** card, "N visitors now" (only the count, never who); the first visitor of each connection gives the
  "Someone entered your building" notice, disableable in **Habblaud World › Notify when someone visits**. Through the
  local server, the scene stream passes the interior (`building`, `building.patch` with the revision checked and
  `resync {building}` on a jump) and the visitors (`visitors`, also in `meta.world.building.visitors`).
- **Light social features, with no free-form text:** in the city, **L** (or the ❤️ button that appears near the door,
  up to 4 steps) likes a building, and the heart flies to the sign, whose counter jumps; **G** opens the wheel with the
  10 greetings (keys 1–9 and 0, arrows or touch), for whoever just greeted you, whoever is in the card or whoever is
  nearest, with 5 s bubbles above heads (one does not cover another) and "G to reply" when someone greets you; **K**
  knocks on the door of whoever accepts (up to 2 steps). The player card gains **Greet**, **Block** (in two clicks:
  you stop seeing each other) and **Report** (fixed reasons, "Report sent"); the building card, **Like**, **Knock**,
  the building code and the "unverified" badge. In the minimap, **Go to HB-XXXX** and **Visit a random building**, with
  a fade while the character walks to the door's sidewalk. In the square, the weekly collective goal thermometer
  ("10 thousand agent-hours working") and the city hall sign (lit buildings and "the city consumed ≈ X this week",
  only with 10 or more buildings); when the goal is met, 20 s of fireworks (sometimes heart-shaped) and, for everyone,
  little flags with lights and the season's decoration. On facades, the day's token meter next to the door, the sign
  with 5 intensities by the week's tier (from off to neon with sparks) and confetti when a building finishes its turn.
  On the phone, the buttons are in the corner, icons only. **In the office:** the bar chip gains "❤️ N today"; on
  connect, the **While you were away** card (visits, likes and stamps left at reception, without who) appears in the
  corner and also in **Your building**, with the building code to send to a friend; **Notify when someone knocks**
  (Visibility, off by default) shows "Someone knocked on your building's door"; **Habblaud World › Blocked** lists
  whoever you blocked, with **Unblock**. **Through the local server:** `POST /api/world/summary/seen` and
  `/api/world/unblock`, and the `like`, `unlike`, `greet`, `block`, `unblock`, `report`, `stamp`, `teleport`, `knock`
  and `summary.seen` commands in the scene, checked field by field.
- **Local routes** (`/api/world/*`, only from the computer itself): the account (sign-up, code, sign in, sign out,
  resend, change password, character, visibility with the optional inactivity notice, devices); the building
  (`POST /api/world/pause` and `/resume`, which stop sending before responding; `/leave`, which only responds after
  the world server removes the building; `/join`, which asks to return before reconnecting; `PUT /api/world/theme`,
  with automatic becoming the day's theme; `GET /api/world/last-uplink`, the last upload stored in
  `~/.habblaud/world-last-uplink.json`, permission 600); and the account and data
  (`POST /api/world/delete-account` and `/delete-account/confirm`, which only responds after closing the building and
  deleting `world.json`; `GET /api/world/export`, the account JSON as an attachment, only from the page itself). A
  resume the world server did not confirm retries with the reconnection wait. The World status and the snapshot
  (`meta.world.building`) carry the building summary: connected, paused, out of the world, stopped, floors, agents and
  the last upload.
- **Open protocol and transparency:** `shared/world/protocol.ts` and `schema.json` define everything Habblaud exchanges
  with the World (Phase 4 adds the door notices, the owner's visitors and the building's `resync`; Phase 5, the light
  social names: stamps, city goals, daily likes, the "while you were away" summary, knocking and the building code;
  Phase 6, the `deleted` `goodbye`, the `maintenance` error, the packet's `implausible` rejection, visibility's
  `notifyInactivity`, the building's `unverified` badge and the deletion and export formats); the player name rules,
  the 14 traits, the 20 introduction phrases, the 10 greetings and the 60 fictional floor names ("Project Ipê",
  "Project Jade"...) stay in `shared/world/`. `docs/world/privacidade.md` lists every field of the packet and the
  connection, with a test that checks the page against `schema.json`; the projection tests check every key and that
  no office text appears in the packet. The truthful-data notice, for people and AI agents, is in `CLAUDE.md`,
  `AGENTS.md`, `shared/world/README.md` and the World files, and `CONTRIBUTING.md` has the PR review rule for changes
  that touch it.
- **Demo mode:** `?mock=1&world=logged_out` (or `waiting`, `approved`) simulates the server (code 123456), with the
  example building and upload from `docs/world/privacidade.md`; `?mock=1&world=approved&scene=city` opens a fake city
  (20 buildings, yours on lot (3,1), 5 people walking and one sitting on a square bench; `&perf=N` fills N lots), with
  buildings to visit (live, discreet and dark) and light social features (bots that greet each other and reply, the
  goal at 80% and, with `&fireworks=1`, a fireworks test button). `npm run shots:world` redoes the screenshots
  `docs/screenshots/world-predio.png`, `world-enviado.png`, `world-cidade.png`, `world-cartao.png`, `world-visita.png`,
  `world-visita-painel.png`, `world-social.png` and `world-praca.png`.

## [0.11.0] - 2026-10-13

To update: `git pull` and `npm run docker:up` (it also updates the Habblaud mod on the accounts). Phone access is
optional and stays off until you run `npm run remote:setup`; the step-by-step is in the README, under "Phone with
login and HTTPS". New agent needs `HABBLAUD_PTY=1` in `.env`.

### Added

- **Phone with login and HTTPS (optional, off until configured):** `npm run remote:setup` asks for a user, a password
  (stored only as a scrypt hash in `.env`), a name for the address (`https://<name>.local`) and, if you want, your own
  address (e.g. `myclaude.home`). It creates a local CA and the server certificate and leaves the `<name>.local`
  announcement running as a service. The phone enters through a **second port** (443 if free, otherwise 4748), which
  is only published after setup: every request on it requires login, and by default the phone **approves and denies
  permission requests**; messages, terminal (with **Deliveries**: what each agent finished, with a summary and
  attachments) and New agent only with `HABBLAUD_REMOTE_ALLOW`. Port 4747 remains computer-only and without login.
  **Settings › Phone access › Sign out** ends that device's login (a copy of the cookie also stops working).
  Contribution by @jasminaladdn (#96).
- **New agent (+ button in the top bar, opt-in with `HABBLAUD_PTY=1`):** starts a Claude Code session in the
  background on the computer (`claude --bg`), in the chosen folder (recent projects are suggested), with the written
  request and attachments; it appears in the office and receives messages and permissions through Habblaud. In a
  folder Claude Code does not know yet, it opens the Claude app's new-session screen pre-filled. In Docker, the host
  helper starts it (`npm run codex:bridge`, which now also runs without Codex). From the phone, it also needs
  `spawn` in `HABBLAUD_REMOTE_ALLOW`.
- **Dictation** in New agent and the message box: the browser records and **local Whisper** transcribes (`whisper-cli`
  + `ffmpeg` + a multilingual model); the voice does not leave the computer. Without them, the button does not appear.
- **Wait up to 24 h for the office:** `HABBLAUD_PERMISSION_TIMEOUT` accepts up to 86400 s (before 1800, and the plugin
  cut it at 330 s). The default remains 5 min. On a long wait, with no page answering for 5 min (and without the
  phone with login configured to answer), the request returns to the terminal.
- **Messages for Claude desktop app sessions:** the `habblaud-mensagens` plugin also asks Habblaud in sessions with
  `CLAUDE_CODE_ENTRYPOINT=claude-desktop` (before, only in those with a terminal on screen).
- A waiting request without buttons in the office (the hook has already returned to the terminal, or the session
  opened without the plugin): the terminal footer says to answer in Claude Code (or Codex).

### Security

- On the remote port, what separates "from the computer itself" from "from the network" is the port the connection
  arrived on, never the Host header. The hook, plugin and host-helper routes, the interactive terminal, the character
  editor and room renaming never work through it, not even with login.
- The local CA only signs `localhost`, `.local` names, your own address and private network IPs (critical
  `nameConstraints`): even with the key leaked, a certificate for another site is refused. The key never goes to the
  container.
- Session in an `HttpOnly`, `SameSite=Strict` and `Secure` cookie, signed with HMAC (changing the password drops them
  all). One password check at a time, counted before scrypt; after 5 wrong passwords in a row, each attempt waits from
  1 s to 5 min.
- In Docker, the host helper only reads delivery files from known project folders (those Claude Code has in
  `<account>/projects`), the temporary folder and attachments, and nothing that looks like a secret. Files and
  dictation use long-polling (the server only responds when work arrives), instead of asking every half second.

### Fixed

- Phone: tapping a text field no longer zooms (iPhone Safari enlarges fields with text smaller than 16 px).
- In the timelapse, corner notices stay above the playback bar, instead of covering the timeline and buttons.
- With many accounts or a narrow window, usage cards move to a second row of the top bar, instead of covering the
  right-side buttons (zoom, My day, Settings, Help).
- On the phone (up to 480 px), the top bar no longer cuts the logo and the sidebar button: the counters move down to
  the usage cards row.
- "My day" on the phone: the Demo | Real data selector no longer goes off screen (in French, not even at 390 px).
- Two permission requests from the same agent at the same instant: the newest one's detail no longer says there is
  another request waiting behind it.
- "My day": the limit of 1,000 waits per day also applies when all are open (before, the list and the day's file grew
  without a cap).
- A conversation file rewritten in the same place (instead of only growing) is read from the beginning again; before,
  the new content was ignored or read from the middle.

## [0.10.0] - 2026-10-13

To update: `git pull` and `npm run docker:up`. The interface follows the browser language (or Settings › Language).
Texts assembled by the server remain in Portuguese; for another language, set `HABBLAUD_LANG` (`en`, `es` or `fr`) in
`.env` before `docker:up`. In October, the automatic theme already puts the office in a Halloween mood; for the usual
look, choose **None** in Settings › Appearance.

### Added

- **Office themes** in Settings › Appearance: pixel-art decoration (trees with presents, garlands and snow on the
  windows at Christmas; pumpkins, ghosts, webs and bats at Halloween), lights, rugs and accessories on the characters.
  **Automatic**, the default, follows the calendar: Halloween from October 1 to 31 and Christmas from November 1 to
  December 26 (the rest of the year, the usual look). **None** keeps the usual look all year, and **Christmas** and
  **Halloween** pin a theme. The choice is saved in the browser.
- **Interface in English, Spanish and French.** Texts go through `tr()` (`shared/i18n.ts`), with Portuguese as the
  source language: an untranslated text stays in PT. The interface follows the browser and can be pinned in
  **Settings › Language**. Texts assembled by the server (activities, notices, terminal, logs and install scripts)
  follow `HABBLAUD_LANG` (`pt-BR`, `en`, `es` or `fr`) and, without it, the system language, except English (many
  machines and every container come in English by default): for the server in English, `HABBLAUD_LANG=en`.
  `npm run i18n:check` lists texts still without translation. French came from the community (#67).
- **README in English**, with versions in Portuguese (`README.pt-BR.md`), Spanish and French, and the language line at
  the top of each.

## [0.9.0] - 2026-10-13

To update: `git pull` and `npm run docker:up`. The interactive terminal comes off and only works outside Docker:
`npm install`, `npm run build` and `HABBLAUD_PTY=1 npm start` (read the notice under "Privacy and security" in the
README first).

### Added

- **Interactive terminal (opt-in, `HABBLAUD_PTY=1`):** the real Claude Code in an office window, with tabs for agents
  in the same project. **New session** opens a Claude Code in the room's folder; **Take over here** ends the session
  open in another terminal and continues the same conversation here (`claude --resume`); **End** and the tabs' X close
  the session, here or in another terminal. Only for Claude Code sessions (not Codex or demo). Before ending an
  outside process, Habblaud checks that the PID is still that Claude Code. It uses `node-pty` and `@xterm/headless`
  (optional dependencies); the screen comes back whole on reconnect or tab switch, with the modes Claude enabled. On
  startup, it opens a test terminal: if `node-pty` or `claude` do not work, the feature stays off, with the reason in
  the log (on macOS, it first fixes the missing execution permission in `node-pty` 1.1.0's `spawn-helper`).
- **Tabs and terminal shortcut:** the terminal window gained tabs with the main agents of the same project (with the
  beginning of what each one does), and the side list, a shortcut next to each agent that opens its terminal. With a
  terminal open, clicking another agent in the list switches the window to theirs. They also apply to the live
  terminal, with the interactive one off.

### Fixed

- A message sent from the office no longer goes to the wrong conversation: if the agent switches conversations
  (`/clear`, `/resume` or another thread in Codex) before fetching it, it fails with the reason instead of entering
  the new conversation.
- Old tasks and their states are preserved when recovering sessions with long history that gained new tasks.
- The activity detail no longer shows webhook secrets (Slack, Discord and Telegram) or `npm_` and `hf_` tokens pasted
  into a command.
- Messages to Codex in Docker are now delivered one at a time per session and confirmed individually, reducing
  premature failures and duplicate resends.
- Malformed Claude Code task lists no longer interrupt reading; the office preserves the other activities of the same
  batch, including in subagents.
- A Codex image saved on Windows (`C:` drive or network folder `\\server\...`) appeared with the wrong path in the
  activity and terminal (`/C:/...`, or the folder without the server). Now the path is the source file's.
- Saving a character or returning to random no longer closes another open edit while the response arrives, nor shows
  it an error from the previous edit.
- An enormous line in a conversation, or a line that never closed, stayed entirely in memory and reading became
  slower. A line above 8 MB is now ignored, and Habblaud continues on the next line.
- Reverted Codex sessions now show the current turn in the office and terminal, even when the previous conversation's
  file remains on disk.
- In the timelapse, the agent timeline no longer shows what happened after the replayed moment when you go back in
  time. A history response still on its way also does not enter during replay.
- In the timelapse, panel times follow playback and stop on pause, together with the office and the replay badge.
- The paused feed keeps only the 50 most recent events and releases data from old sessions, keeping the new-items
  count.
- In the timelapse, the arrows in the speed control now change the speed, instead of moving the office camera.
- The office avoids duplicate live connections and releases network and font resources when closed.
- `usage:install`, `hooks:install`, `mod:install` and `codex:install` stop when the configuration file changes
  mid-installation, instead of deleting that edit (it also disappeared from the backup). Run the command again; the
  backup becomes the file that was replaced.

## [0.8.0] - 2026-10-09

To update: `git pull` and `npm run docker:up`. Renaming rooms and editing the character only work from the computer
itself (the same lock as the terminal). Room names stay in `rooms.json` and characters in `names.json`, in Habblaud's
data folder; going back to 0.7 makes chosen characters disappear on the first write.

### Added

- The side list and the character tooltip show the session title (for subagents, the task) under the name. In the
  list, the main agent stopped for 1 minute or more shows **idle 12 min** instead of "Main"; in the tooltip, the state
  comes with how long it has been that way (**for 12 min**).
- **Movable windows:** the terminal and the agent drawer detach by dragging the bar, resize from any edge or corner
  and return to place with a double click on the bar. The terminal gains the **Expand full screen** button. Position
  and size are saved in the browser; on a narrow screen everything stays fixed. Detached, the drawer stops reserving
  the office sidebar.
- **Reorder the side list:** dragging a main agent's row changes the order of the room's agents, and dragging a
  room's header changes the order of rooms (in the building they stay where they are). The order is saved in the
  browser; the agents' goes through the Claude Code session and survives resuming the session.
- **Rename room:** right-click a room (in the side list or the office) opens a field to give it another name; empty
  returns to the folder name. The name stays on the server (`rooms.json`, in Habblaud's data folder), per folder: it
  applies in any browser and survives restarts. In the room drawer, a pencil next to the name opens the same field.
  Computer-only; demo rooms do not change.
- **Edit a project's character.** In the main agent's details, the pencil next to the name opens an editor with the
  name, **Randomize** and the pieces (skin, hair, beard, eyes, clothes, shoes and accessory), with a preview. The
  choice applies to the project: the next session in the same room arrives with the same character, and **Back to
  random** undoes it. It only works from the computer itself, like the terminal.

### Changed

- The agent timeline shows the 15 most recent items, with **Show more** (15 more per click, up to the 200 stored) and
  **Show less** (back to 15). Before, it was 80 at once.

### Fixed

- On Windows, messages to Codex looked for `codex` in PATH and found the script npm installs next to the executable:
  Habblaud said messages were on, but every delivery failed, because the script does not run without a shell. Now the
  search is for `codex.exe`. With Codex installed only through npm, point `HABBLAUD_CODEX_BIN` to a `codex.exe`.
- On Windows, the statusline command that already existed before `npm run usage:install` (Habblaud stores it and keeps
  running it) was executed by `cmd.exe`, and what worked in Claude Code (single quotes, variables, pipes) broke. Now
  it runs in Git Bash, as in Claude Code: the one from `CLAUDE_CODE_GIT_BASH_PATH` or from the Git installation.
  Without Git Bash, it stays in `cmd.exe`.
- On Windows, the installers (`usage:install`, `hooks:install`, `codex:install` and `mod:install`) showed the user
  folder paths in full (`C:\Users\...`) instead of `~/...`.
- The test suite (`npm test`) passes on Windows: tests that assumed Linux and macOS paths, shell or permissions now
  work on all three systems, and the few that depend on something Windows does not have are skipped there.

## [0.7.0] - 2026-10-09

To update: `git pull` and `npm run docker:up` (Codex appears on its own if there is a `~/.codex` folder). To see Codex
live and approve through the office: `npm run codex:install` and approve Habblaud's hooks in `/hooks` in Codex (restart
Codex first if it was open). With Habblaud in Docker, to send messages to Codex keep `npm run codex:bridge` running on
the Mac.

### Added

- **Codex in the office.** OpenAI Codex sessions (the `codex` CLI and the app) enter the office like Claude Code's:
  each project is a room (the same as Claude Code's when both are in the same project), each session a character with
  the **CODEX** badge, with activity, subagents, terminal, history, 5-hour and weekly usage (with the age of the numbers
  and "no quota" when credits run out) and My day (tokens only: Codex does not report cost). Without installing
  anything, Habblaud reads Codex files (`~/.codex`, `CODEX_HOME` or `~/.codex*`; `HABBLAUD_CODEX_DIRS` chooses the
  folders and `HABBLAUD_CODEX=0` turns it off). A session enters with the first message, which is when Codex says the
  project folder (a CLI opened and still without a conversation does not appear). In Docker, only `sessions/`,
  `archived_sessions/` and `thread-writer-locks/` are mounted, read-only.
- **Codex live and approving through the office:** `npm run codex:install` adds Habblaud's hooks to
  `~/.codex/hooks.json` (with backup; hooks from other apps stay in the same place) and, after approving them in
  `/hooks` in Codex, the activity is the current one (and not only when each step ends) and approval requests wait for
  your answer in the office for up to 25 s (`-- --espera <s>`) before going to the terminal. `codex:status` checks and
  `codex:uninstall` removes.
- **Messages to Codex** through the same **Send message** box, via `codex queue` (they enter when the session
  finishes what it is doing). In Docker, keep `npm run codex:bridge` running on the Mac.

### Changed

- A Codex folder never becomes a Claude Code account, even when listed in `HABBLAUD_CLAUDE_DIRS` or
  `CLAUDE_CONFIG_DIR`; the server and `docker:up` warn.
- With four or more accounts, the top usage cards become narrower and the zoom buttons disappear up to 1700 px wide,
  so as not to invade the right-side buttons.

## [0.6.0] - 2026-10-09

To update: `git pull`, `npm run docker:up` and `npm run mod:install` (it brings the new permissions plugin and the
messages one); in already open sessions, `/reload-plugins`.

### Added

- **Answer the agent's questions through the office.** When the agent asks a question (`AskUserQuestion`), the
  questions card shows each one with the options and descriptions: choose one (or several, when the question allows),
  write yours in "Other" or decline. As with permissions, the dialog continues in the terminal and whichever you answer
  first wins; the `P` key and the "need you" counter also lead to questions. Requires the `habblaud-permissoes` plugin
  from this version.
- **Send messages to agents through the office.** Each main agent's details gain the "Send message" section: the text
  enters the session as if you had typed it in its terminal (with the agent busy, it enters when the turn ends), and
  the box shows whether the message is queued, delivered or not. It comes from a new plugin, `habblaud-mensagens`
  (Claude Code 2.1.287+), installed by `npm run mod:install` (`-- --sem-mensagens` leaves it out); `npm run docker:up`
  does not install it on its own, it only warns. It follows the terminal lock (local access only) and
  `HABBLAUD_MENSAGENS=0` turns it off. Read the notice under "Privacy and security" in the README: any program on this
  machine can send a message to sessions that have the plugin.

### Changed

- **The terminal (`T` key) accepts typing.** It is no longer "read-only": in main agents, the footer became the
  message box (`Enter` sends, `Shift+Enter` breaks the line). Subagents and history sessions remain read-only.
- `npm run mod:install`, `mod:status` and `mod:uninstall` also handle the `habblaud-mensagens` plugin, and
  `mod:status` says whether Habblaud has messages on.

## [0.5.0] - 2026-10-09

### Added

- The "Needs you" card shows `AskUserQuestion` questions in full, with options and descriptions (up to 4 questions,
  with 6 options each). It is read-only: the answer is still given in Claude Code.
- Automatic check on GitHub (Actions): on every push to `main` and every pull request, the project runs `typecheck`,
  tests and build on Node 22.12, the minimum version `package.json` declares.

### Fixed

- When a transcript file was deleted and a larger one was created in its place, Habblaud could miss the swap: some
  file systems reuse the deleted file's number (inode), and only the inode was compared. Now the file's creation time
  (when the system reports it) and its beginning also count, and reading restarts from the beginning of the new file.
- On Windows, with Node 23 through 24.19, the `habblaud-permissoes` plugin hook crashed on exit (code 0xC0000409, a
  Node bug: nodejs/node#56645) right after receiving the office's response. The decision arrived before the crash, but
  without a decision (as in "Answer in the terminal") the session could record a hook error. Now the hook exits
  without crashing.
- `npm install` changed `package-lock.json` (the repository's was out of date relative to `package.json`), and
  therefore the next version's `git pull` stopped with "Your local changes … would be overwritten". Now the file stays
  the same. Anyone who already has the change runs `git checkout -- package-lock.json` once before `git pull`.
- On Windows, the mod did not write 5-hour and weekly usage when `HOME` was not defined (the normal case outside Git
  Bash): now it uses `USERPROFILE`. And a `CLAUDE_CONFIG_DIR` with `\` (e.g. `C:\Users\you\.claude-account2`) became
  an invalid file name; now it gives the same account, including with Habblaud in Docker.

## [0.4.0] - 2026-10-08

### Changed

- **CodeTown is now called Habblaud.** The name changes everywhere: interface, logo, reception sign, entrance totem,
  link preview, repository (`github.com/marmottajr/habblaud`), Claude Code marketplace and plugins (`habblaud` and
  `habblaud-permissoes`, with the `/habblaud` command), environment variables (`HABBLAUD_*`), state folder
  (`~/.habblaud`) and Docker (container and image `habblaud`, volume `habblaud-data`).
- Coming from CodeTown: run `npm run mod:install` once (it swaps the old marketplace and plugins for the new ones on
  each account) and `npm run docker:up` (it removes the old container and copies names, timeline and statistics from
  the `codetown_codetown-data` volume to the new one, without deleting the old one). The `~/.codetown` folder and the
  preferences and coins stored in the browser move to the new names on their own. `CODETOWN_*` variables no longer
  work: rename them to `HABBLAUD_*` in `.env` (the server and `docker:up` warn). Details in the README, under
  "Coming from CodeTown".

## [0.3.2] - 2026-10-08

### Fixed

- When a terminal closed and its room was dismantled, a garden remained in the middle of the building, between rooms.
  Now the farthest room moves to the slot: it is assembled there, still dark; the first to arrive turns on the light
  and each one returns to the same desk. The old address goes dark and is dismantled, and the building shrinks. A room
  that opens takes the first free slot, and the initial load already comes without holes.
- Whoever was on the way to something that stopped existing, such as the water cooler in a hallway column that
  disappeared when the building shrank, was teleported. Now they change plans and keep walking.

## [0.3.1] - 2026-10-08

### Fixed

- Whoever was dozing at the desk (idle for more than 10 minutes) and got up for a circle, a party or a walk left
  walking with "zzz" over their head. Now "zzz" only appears while the character sleeps.

## [0.3.0] - 2026-10-08

### Added

- **Habblaud mod for Claude Code** (2.1.287 or newer): `npm run mod:install` installs, on each account, this folder's
  marketplace with the `habblaud` mod (live 5-hour and weekly usage, one line in the terminal when another session
  needs you and the `/habblaud` command) and the `habblaud-permissoes` plugin (answer permissions through the office;
  `-- --sem-permissoes` leaves it out). `npm run mod:status` shows what each account has and `npm run mod:uninstall`
  removes everything. `npm run docker:up` updates the mod for those who already installed it.

### Changed

- The statusline tap (`npm run usage:install`) and the permission hook (`npm run hooks:install`) become the old way,
  for Claude Code before 2.1.287. `npm run mod:install` removes both from the account (with backup), because the mod
  does the same. The interface and README now teach `npm run mod:install`.
- The permission hook script moved to `mod/habblaud-permissoes/hooks/permission-hook.mjs`. The old path
  (`scripts/permission-hook.mjs`) became a shortcut, so anyone who installed the hook before keeps working.
- In Accounts and usage, the source of the numbers says when they come from the mod ("live (Habblaud mod)").
- The live usage reader ignores a half-read file and keeps the last good number, instead of hiding the account for a
  cycle.

## [0.2.0] - 2026-10-08

First published version.

### Added

- **Version and updates:** the version in use appears in the top bar and in Settings › About. Every 6 hours Habblaud
  checks GitHub releases; when a new version comes out, the **New version** badge appears, with a notice and the link
  to what changed. `HABBLAUD_UPDATE_CHECK=0` turns the query off.
- **My day** (`M` key): where the agents' time went, how long they waited for you, tokens and cost, with 30 days of
  history.
- **GitHub in the office:** an opened or merged PR and a published release become a party in the room; red CI turns on
  the alarm, until a green CI.
- **Answer through the office** (`P` key): with the hook installed (`npm run hooks:install`), approve, deny or "always
  allow" permission requests without going to the terminal. Local access only.
- **Day timelapse** (`L` key): the office replays the day at high speed.
- **Read-only terminal** (`T` key): each agent's conversation, live, in the Claude Code style, with search, filter, a
  copy button and session history from the last 7 days. Local access only.
- **Day and night** by local time and **sounds** synthesized in the browser (off by default).
- **Social life:** idle agents gather in circles (TV, video game, ping-pong, chat in the break room, rock-paper-scissors
  for coins), with personalities, friendships and rivalries.
- **Waiting on the shell:** the agent waiting for a long command stays at the desk with the hourglass, and the wait
  becomes a gag.
- Session forks appear in the office.
- The open page reloads itself when the server starts serving another version.
- The container uses the computer's time zone.
- **The office:** each project open in Claude Code becomes a room and each session a character with its own name.
  Subagents arrive, work and deliver to the main agent. It shows both accounts, with each one's 5-hour and weekly usage
  (statusline tap), plus the activity feed, notices and demo mode. Runs on Node or local Docker.

[Unreleased]: https://github.com/marmottajr/habblaud/compare/v1.0.3...HEAD
[1.0.3]: https://github.com/marmottajr/habblaud/compare/v1.0.2...v1.0.3
[1.0.2]: https://github.com/marmottajr/habblaud/compare/v1.0.1...v1.0.2
[1.0.1]: https://github.com/marmottajr/habblaud/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/marmottajr/habblaud/compare/v0.11.0...v1.0.0
[0.11.0]: https://github.com/marmottajr/habblaud/releases/tag/v0.11.0
[0.10.0]: https://github.com/marmottajr/habblaud/releases/tag/v0.10.0
[0.9.0]: https://github.com/marmottajr/habblaud/releases/tag/v0.9.0
[0.8.0]: https://github.com/marmottajr/habblaud/releases/tag/v0.8.0
[0.7.0]: https://github.com/marmottajr/habblaud/releases/tag/v0.7.0
[0.6.0]: https://github.com/marmottajr/habblaud/releases/tag/v0.6.0
[0.5.0]: https://github.com/marmottajr/habblaud/releases/tag/v0.5.0
[0.4.0]: https://github.com/marmottajr/habblaud/releases/tag/v0.4.0
[0.3.2]: https://github.com/marmottajr/habblaud/releases/tag/v0.3.2
[0.3.1]: https://github.com/marmottajr/habblaud/releases/tag/v0.3.1
[0.3.0]: https://github.com/marmottajr/habblaud/releases/tag/v0.3.0
[0.2.0]: https://github.com/marmottajr/habblaud/releases/tag/v0.2.0
