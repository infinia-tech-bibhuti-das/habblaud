# Habblaud World: what leaves your computer

Habblaud World is an online city where each Habblaud becomes a building: people walking by see, live, how many
projects and agents you are running and what each character is doing. The rule that guides everything here:

> **With the data that leaves, it is impossible to know who you are or what you work on.**

**Current status:** the World is live and **on by default**, pointing to `server.habblaud.com` (or whatever
`HABBLAUD_WORLD_URL` you set; see the README). **Nothing leaves the computer before you create an account and sign
in**; `HABBLAUD_WORLD=0` turns everything off. This page is the complete list of what can leave; any change to it goes
into the code and this page in the same pull request.

## What leaves: the account and the character

When using the World, the following leaves the computer, over HTTPS, for the world server:

| Leaves | When | Why |
| --- | --- | --- |
| Email and password | At sign-up, at sign-in and when changing the password | So the account exists. The password is not stored on the computer; on the server, only a hash (Argon2id) |
| Player name (nickname) | At sign-up | It is your character's name (3 to 20 characters, unique in the world, case- and accent-insensitive): it is reserved for you while the account waits in the queue, and the character is born with it |
| 6-digit code | When confirming the email or changing the password | To prove the email is yours |
| Interface language (`pt-BR`, `en`, `es` or `fr`) | At sign-up | So emails arrive in your language |
| Acceptance of the Terms of Use (only the version, `v1`) and the invite code, if you have one | At sign-up | To record acceptance; the invite puts the account in the next batch of the waitlist |
| Solution to the anti-robot challenge (ALTCHA) | At sign-up, in email requests and, if the server asks, at sign-in | It is just a number computed by your Habblaud, instead of a captcha |
| Character: appearance (colors and styles), 2 or 3 traits, the introduction phrase and, when changing it, the player name (at creation, the name is the one reserved at sign-up: it is not even sent in the request) | When saving the character | It is what other players will see |
| Visibility preferences (live or discreet, closed to visits, hide country, show tokens, leaderboard, compactions) and the email notice before removing the building for inactivity | When saving | So the world respects your choice |
| Device token | On every account call | To prove it is you, without sending the password again |
| Which device to disconnect | When disconnecting one | Only the id the server itself gave the device |
| Pause and resume the building | When clicking Pause or Resume (`POST /v1/me/building/pause` and `/resume`, token only) | So the building goes dark immediately for everyone and comes back when you want |
| Leave the world | When confirming "Leave the world" (`DELETE /v1/me/building`, token only) | So the building leaves the world immediately and the lot is freed; the account and character remain |
| Return to the world | When clicking "Return to the world" after leaving (`POST /v1/me/building/join`, token only) | So the server accepts the building again (a new building, on another lot) |
| Delete the account | When requesting deletion and typing the code that arrived by email (`POST /v1/me/delete` and `/v1/me/delete/confirm`, with the token and the code) | So the server deletes the account: the building and profile disappear from the world immediately; the account, likes, blocks, reports made and devices leave the database in 7 days and the backups in up to 30. Here, `world.json` is deleted |
| Download my data | When clicking "Download my data" (`GET /v1/me/export`, token only; once a day) | The server returns, in a JSON file, what it stores about your account (including the reserved name, the country and the sign-up and last-login IPs); nothing new leaves the computer |
| Habblaud version | On every call, in the `User-Agent` header (`Habblaud/1.0.0`) | Compatibility and diagnostics |

While the account is on the waitlist, the open Habblaud asks the world server, every 30 minutes, whether access has
been released (`GET /v1/me`, only with the device token, nothing more). Released or outside the account, it stops.

The world server sees the connection IP (like any site). From it, it stores the **country** (which can be hidden)
and, in plain text, **only two addresses**: the sign-up IP and the last password login IP, for auditing and fraud
prevention. Only the administration team sees those IPs; they appear in "Download my data" (`signupIp`, `lastLoginIp`
and `lastLoginAt`) and are deleted with the account. The daily per-IP summary that limits attempts (sign-up, sign-in,
codes) continues as before. No other IP is stored: neither the building connection's nor those from walks around the
city.

## What leaves: the building (the closed list)

With the account released and the character created, your Habblaud opens a connection (WebSocket, over TLS) to the
world server and your building enters the city. **Only** this leaves through the connection:

| Leaves | How | Why |
| --- | --- | --- |
| First message of the connection (`hello`) | The device `token`, the Habblaud `version`, the `build` (`commit` of the code in use and `dirty`, the "modified copy" flag) and the interface `locale` (`pt-BR`, `en`, `es` or `fr`) | To authenticate, know whether it is an official version and send notices in your language. The token goes only here, never in the URL; the language does not go in the building packet. Never the folder path or anything from the machine |
| The building packet | On connect and, afterwards, when the office changes: at most one every 5 seconds, and nothing if the packet has not changed | It is the live building |
| Heartbeat (`ping`, and `pong` when the server asks) | Every 30 seconds, with no content | So the building stays lit while Habblaud is open (paused or out of the world, nothing lights up: it only keeps the World scene connection) |
| World scene opened or closed (`view` and `view.off`) | When opening and closing the city in the browser, with no content | So the server sends the piece of the city around your character only while you are looking; with the scene closed, nothing comes down |
| Your character's steps (`move`) | While you walk around the city (at most 5 per second): the position in the city (`x`, `y`, in tiles), the direction (`dir`: `n`, `s`, `e` or `w`) and whether it is walking (`moving`) | It is your character on the street; the position is in the world city, never anything from the office. With the tab in the background, one idle step every 30 s |
| Request for an area again (`resync`) | When an out-of-order building change arrives: only the id of the city piece (`chunk`) or, inside a building you are visiting, the id of that building (`building`) | So your Habblaud shows the right buildings |
| Profile request (`profile`) | When clicking someone on the street: only the id (`playerId`) the world itself gave that person | To show the card of whoever is nearby |
| Entering and leaving a building (`enter` and `leave`) | When pressing E at the door (or on "See how others see it") and when leaving: only the building id the world gave (`buildingId`). Inside, no step leaves: your character walks only on your screen | To see the inside of someone's building (rooms with fictional names and agents in their current status, without terminal, messages, permission requests or anything that acts) |
| Light social actions, when you press them (`like`/`unlike`, `greet`, `block`/`unblock`, `report`, `stamp`, `knock`, `teleport`, `summary.seen`) | Only ids and list items: the building (`buildingId`) or person (`playerId`) the world gave, the greeting (`greetingId`), the stamp (`stampId`) and the report reason (`reason`) from the fixed lists, and the building code ("HB-XXXX", as you typed it) in "Go to". No free-form text | To like, greet, block, report, leave a stamp, knock on the door, go to a building and say you saw "While you were away" |

The building packet has these fields and no others (the exact format is in
[`shared/world/schema.json`](../../shared/world/schema.json); a test checks that every field in it is on this page):

| Field | What it is | Why |
| --- | --- | --- |
| `v` | Packet format version (`1`) | Compatibility |
| `version` | Habblaud version (`1.0.0`) | Protocol compatibility |
| `theme` | `none`, `halloween` or `christmas`, already resolved: "Automatic" becomes the calendar theme (Halloween in October, Christmas from November 1 to December 26), based on the computer's date (in Docker, UTC) | The building and interior with your theme |
| `floors` | One floor per room with someone present, in shuffled order | Building height and interior rooms |
| `id` (of the floor) | A random id per room (`f_` plus 10 characters), not derived from the folder path, **changes every 24 h** (with a ±6 h spread) and also changes when the room disappears and returns or when Habblaud restarts. No timestamp at all | Whoever visits today and tomorrow cannot tell whether it is the same project |
| `agents` (of the floor) | One per main agent or subagent working, waiting, idle or watching a shell | The character doing the right thing at the right desk |
| `id` (of the agent) | Random id (`a_` plus 8 characters), with the same rotation as the floor id | To know who is who in the packet |
| `kind` and `parentId` | Main (`main`) or subagent (`sub`) and, for a subagent, the **world** id of the agent that called it (absent if that agent has already left) | The subagent near the one that called it |
| `provider` | `claude` or `codex` | The tool's look |
| `status` | `working`, `waiting`, `idle` or `shell`. **No** "since when" | What the character is doing |
| `look` | The character's visual cue (`f` or `m`) | Body and name matching |
| `name` | A name drawn from Habblaud's name list based on the random world id (never the office name, edited or not) | The character having a name |
| `parts` | Appearance colors and styles (`skin`, `hair`, `hairStyle`, `eyes`, `top`, `topAccent`, `topStyle`, `bottom`, `bottomStyle`, `shoes`, `accessory`, `accessoryColor`, `facialHair`), drawn from the random world id, with the pieces you chose in the editor on top | The character with the right face |
| `tasksDone` | Tasks completed today by that agent, only the tier: `0` (none), `1` (1 or 2), `2` (3 to 5), `3` (6 or more). Never the title | The "+1" above the character's head |
| `compacted` | Only if you enabled "compactions": `true` when the agent compacted the context since the previous packet (`/clear` does not count) | The room's trash bin fills up |
| `tokens` | Only if "show tokens" is on (it is on by default; it can be turned off): `day` (today) and `week` (today and the 6 previous days), the building total (input + output from all agents, from "My day"), rounded to 2 significant digits (e.g. 1,200,000). Others only see the **tier** (up to 100 thousand, 1 million, 10 million, 100 million, above) | The facade meter |

Nothing else. The packet for an office with 3 projects and 5 agents is about 2 KB. The limits are 64 floors, 64 agents
per floor, 256 in total and 64 KB (in practice, about 170 agents); above that, Habblaud cuts the last ones and warns in
the log. The server checks every field (names within the name list, colors within the palettes, ids in the right
format) and rejects the entire packet if any field outside the list appears.

### Real example of a packet

```json
{
  "v": 1,
  "version": "1.0.0",
  "theme": "halloween",
  "floors": [
    {
      "id": "f_8c1e5f7a2b",
      "agents": [
        { "id": "a_3f9d2c7e", "kind": "main", "provider": "claude", "status": "working",
          "look": "f", "name": "Marina",
          "parts": { "skin": "#e8b48c", "hair": "#2b1d14", "hairStyle": "bob", "eyes": "#3b5a7a", "top": "#4a6fa5",
                     "topStyle": "hoodie", "bottom": "#2f3542", "bottomStyle": "pants", "shoes": "#ffffff",
                     "accessory": "glasses", "accessoryColor": "#222222", "facialHair": "none" } },
        { "id": "a_71c0b5a9", "kind": "sub", "parentId": "a_3f9d2c7e", "provider": "claude", "status": "working",
          "look": "m", "name": "Caio", "parts": { "...": "..." } }
      ]
    },
    { "id": "f_02aa91c4de",
      "agents": [ { "id": "a_b2e74d10", "kind": "main", "provider": "codex", "status": "idle",
                    "look": "m", "name": "Rafael", "parts": { "...": "..." } } ] }
  ]
}
```

(`"...": "..."` abbreviates pieces identical to Marina's. A test checks this example against
[`schema.json`](../../shared/world/schema.json).)

## What never leaves

| Never leaves | Examples |
| --- | --- |
| Project path and name, the name you gave the room | `/Users/you/projects/client-x`, "Secret project" |
| Session title, branch, permission mode, model | "Fix the login", `feat/payments`, `opus` |
| What the agents do | Activities, tasks, commands, shells, permission requests, questions, messages, the terminal |
| Cost and work numbers | Money spent, lines of code, tool calls, tokens per agent (tokens leave only as the building total, rounded) |
| Your Claude or Codex account | Email, organization, plan, 5-hour and weekly usage |
| The name you gave a character | It could be your real name: in the world, the character gets another name drawn at random |
| The character seed | The appearance in the world is drawn from a random id; only the pieces chosen in the editor go up unchanged |
| Timestamps | When the session started, when the status changed, when the room was born: the packet has no time at all |
| Machine details | Computer name, system user, time zone. The device appears only as "Device 1/2/3" |
| Your history | My day statistics, the timelapse timeline, the session history |

## Live, without identifying anyone

What visitors see: **whoever visits the world sees, live, how many projects and agents you are running and what each
character is doing (working, waiting, idle). No one sees which projects they are, what the agents do, or who you are:
only the nickname and avatar you chose.**

- **No one is identified:** only the nickname (chosen at sign-up), the avatar you chose and the IP country (which can
  be hidden). No email, real name, account name or machine. The sign-up and last-login IPs stay only with the
  administration and never appear in the world.
- **No project is identifiable:** floor ids are random and change every 24 h (±6 h), with the room order shuffled.
- **No office timestamp leaves:** the packet has no "since when" or anything time-related. The visit shows the
  status, never "how long ago".
- **No building history is kept:** of the building, the server stores only the day of the last heartbeat and the month
  it entered the world. There is no building timeline or "last seen".
- **No global feed:** each person only receives the piece of the city around their character; no route lists
  buildings or players.
- **Nothing proves you are at the computer:** agents work on their own. The card says "lit" or "dark" about the
  building, never "online" about the person.
- **Discreet mode:** only lit or dark and the number of floors, without counters or statuses. **Closed to visits:**
  no one enters.
- **Visits:** whoever enters your building sees the rooms with fictional names and the agents in their current
  status; in discreet mode, empty rooms with the lights on; paused, everything dark. You see only "N visitors now",
  never who. And what you see inside other people's buildings stays on your screen: nothing from the interior goes
  up, not even your character's position.
- **Blocking works both ways:** whoever you block disappears for you, and you disappear for that person, including
  the building.
- **Light social features do not reveal who:** the owner sees how many visits, likes and stamps they received
  ("While you were away") and how many likes they got today, never from whom; a knock arrives without a name, and only
  if the owner enabled "Notify me when someone knocks". City aggregates (the weekly goal, the total tokens as a tier)
  only appear with 10 or more buildings.

To be clear: someone observing the same building for a long time may notice patterns (more agents on weekdays, for
example). Anyone who does not want even that can use discreet mode or pause.

## On this computer

- The World account lives in `~/.habblaud/world.json` (in Docker, in the `/data` volume), with permission for your
  user only. The device token leaves there only for the world server, over HTTPS and in the first message of the
  building connection, and never goes to the browser, the logs or the URL. The same file stores the theme chosen for
  the building (which remains even after leaving the account) and whether the building is paused or out of the world.
- The last building upload (the exact packet, the time, the size and the server response) lives in
  `~/.habblaud/world-last-uplink.json`, also for your user only, and disappears when you leave the account.
- The random world ids live only in Habblaud's memory: restarting Habblaud generates new ids.
- What the world sends the owner (today's likes, "While you were away", knocks on the door and the list of people you
  blocked) lives only in Habblaud's memory; the snapshot (which also goes to the phone) includes only today's likes,
  how many knocks there were and whether there is an unseen summary. The stamp you left today on a building stays in
  the browser (`localStorage`), so the button knows it was already used.
- The World section only works from the computer itself (`http://localhost`), never from the phone, and only with
  Habblaud reachable only from the computer itself. As with messages through the office, any program on this computer
  that can reach `localhost` can act on the account.
- **Pause** stops sending the building packet before responding and notifies the world server: the building goes
  dark immediately for everyone and the lot is kept. **Resume** starts sending again (with no server response,
  Habblaud tries to notify again).
- **Paused: your building is dark, but you can walk around the city.** With the World scene open, the connection
  continues (or opens) carrying only the first message (`hello`), the heartbeat (`ping`/`pong`) and the scene commands
  (`view`, `view.off`, `move`, `profile`, `resync`, `enter`, `leave`): no building packet leaves, and the heartbeat
  does not light the building. With the scene closed, the connection closes and nothing leaves. Out of the world, the
  same applies.
- **Leave the world** stops sending the packet and only responds after the world server removes the building and
  frees the lot. The account and character remain (you can walk around the city, as when paused); no building packet
  leaves until you click **Return to the world**, which asks the world server to return and creates a new building on
  another lot. If the account leaves the world on another computer, this one also goes out of the world, without
  sending a packet, until **Return to the world**.
- **The city** (the World scene) only comes down with it open in the browser: the nearby buildings and people the
  world server sends stay in Habblaud's memory and go to the page over `localhost`, never to disk or the logs, and are
  forgotten when the scene closes or the connection drops. The scene only opens from Habblaud's own page, never from
  another site.
- Completed tasks and compactions are counted in Habblaud's memory even with the building paused or disconnected;
  only the day's tier (and "compacted since the previous packet") leaves, in the next upload.
- **Sign out** deletes the token from this computer and disconnects it on the server. The device list shows where the
  account is connected (up to 3) and disconnects them one by one.

## How the guarantee is maintained

1. **The protocol is public and closed:** [`shared/world/protocol.ts`](../../shared/world/protocol.ts) and
   [`schema.json`](../../shared/world/schema.json) define every field; the server rejects any other.
2. **A single file builds the building packet:** [`shared/world/projection.ts`](../../shared/world/projection.ts),
   which receives only the id from rooms and never receives accounts, usage or statistics. The tests check every
   packet key against the `schema.json` list, that no office text (paths, room names, titles, activities, commands,
   tasks, branch, model, account, email, edited names) appears in it, and that no number looks like a timestamp.
3. **You see what was sent:** Habblaud World › See what was sent (the city button in the top bar) shows the exact
   JSON of the last upload, the time, the size and the server response (accepted, or the reason for rejection). It is
   the same object that went over the wire.
4. **Open source:** whoever reviews a pull request that touches `shared/world/` or `server/world/` checks this list
   against what the code sends ([`CONTRIBUTING.md`](../../CONTRIBUTING.md)).
