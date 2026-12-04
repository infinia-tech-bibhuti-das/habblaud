# Habblaud server

Pure Node (no runtime dependencies). It watches the **open** Claude Code sessions across all accounts on the machine,
keeps the office model and streams everything over SSE.

```
npm run dev      # server + Vite (middleware, HMR) at http://127.0.0.1:4747
npm run build && npm start   # production: serves dist/client
```

## Data sources (read-only)

| What | Where |
| --- | --- |
| Open sessions and status (busy/idle/waiting) | `<config>/sessions/<pid>.json` (+ live PID, outside Docker) |
| Activities, tasks, title, numbers | `<config>/projects/<cwd>/<sessionId>.jsonl` (reads the last ~1 MB at boot; the beginning in the background) |
| Subagents (including workflow ones) | `<config>/projects/<cwd>/<sessionId>/subagents/**/agent-*.jsonl` + `.meta.json` |
| Account (email, organization) and usage cache | `~/.claude.json` (default account) or `<config>/.claude.json` — only those fields |
| Live usage (5-hour and weekly) | `~/.habblaud/usage/<account>.json`, written by the Habblaud mod (`npm run mod:install`) or by `scripts/statusline-tap.mjs` (`npm run usage:install`) |
| Account shortcut (`c`, `d`...) | `alias x='... claude ...'` lines in `~/.zshrc`, `~/.bashrc`, `~/.zprofile`, `~/.bash_profile` |

**Forks** (subagents that inherit the parent's context): the transcript starts with a `fork-context-ref` line, the
copy of the parent's `Agent` call (same `tool_use` id as the `.meta.json`) and its result ("Fork started…") together
with the fork's instruction. The parser ignores that copy — otherwise the inherited result looks like the end of the
subagent and the fork never enters the office — and uses the text after `</fork-boilerplate>` as its request.

## Waiting on the shell

The `shell` status (see `shared/types.ts`) is the agent that finished its turn with command(s) running in the
background. It comes from the registry (`"status": "shell"`, Claude Code 2.1.292+, which does not count monitors); on
versions that do not write `shell`, an `idle` registry entry + a background Bash with no notification for less than
12 h becomes `shell`.

`sources/shells.ts` tracks, per session (main and subagents), the `ShellJob`s published in `AgentInfo.shells`: Bash
with `run_in_background` (the id becomes the tool_result's `backgroundTaskId`), foreground Bash still without a result
(`background: false`; it disappears while the session waits for approval) and `Monitor` (`kind: 'monitor'`). End:
`<task-notification>` (a `queue-operation`/`enqueue` line, user message or attachment) matching `task-id` or
`tool-use-id`; `TaskStop`/`KillShell`/`KillBash`; end of turn/interruption (foreground); `/clear` or session closed;
jobs from before the current process (resumed session) or older than 24 h. The end of a background shell becomes the
`tool: 'ShellDone'` activity (`error` = failed/interrupted; the world celebrates or mourns) and a notice; while the
status is `shell`, the bubble is "⏳ Waiting on the shell: <label>" (`tool: 'ShellWait'`).

## GitHub in the office

`sources/github.ts` finds GitHub events in transcripts, without a token or network (it works in Docker): the parser
keeps the calls that matter (Bash with `git push`/`gh pr create|merge|checks`/`gh run watch|view`/`gh release create`,
already without heredocs and with chained commands split, and GitHub MCP server tools) and reads their results:

- **preferred source:** `toolUseResult.gitOperation`, written by Claude Code itself (`{pr: {number, url, action:
  'created'|'merged'}, push: {branch}}`);
- **command output:** the `…/pull/<n>` URL from `gh pr create`; `gh pr merge` without an error or failure sign (and
  without `--auto`); `abc..def  main -> main` / `* [new branch]` lines after `To <remote>`; the
  `✓|X <branch> <workflow> · <id>` header or `completed with '<conclusion>'` from `gh run watch|view`, `--json`/`--jq`
  with the conclusion, `gh pr checks` (tabs, summary or `--json`; pending does not count); the `…/releases/tag/<tag>`
  URL from `gh release create` (draft does not count); MCP JSON;
- **exit code:** `gh run watch --exit-status` or `gh pr checks` as the last command, without a pipe (otherwise the code
  belongs to another program) — in the foreground ("Exit code N") or in the background (`<task-notification>`
  summary). ≥ 128 (killed) and 8 (`gh pr checks` pending) do not count.

A command with an error, blocked or interrupted generates no event (only red CI uses the error). The `github` signal
becomes `Office.githubEvent`: the `tool: 'GitHub'` activity (`shared/github.ts`) and, only live (never on initial
load or for lines older than 2 min), a notice and a room effect, published in `RoomInfo.effect`
(`{kind: 'party'|'alarm', text, at, until, agentId}`): party (PR opened/merged, release) for 12 s; alarm (red CI)
until a green CI in the room (which becomes a party) or 10 min. Push only notifies. The same CI seen again within
2 min does not repeat the notice.

## API

| Route | Description |
| --- | --- |
| `GET /api/stream` | SSE: `snapshot`, `feed`, `notice` events (see `shared/types.ts`); ping every 15 s |
| `GET /api/snapshot` | Current `OfficeSnapshot` |
| `GET /api/agents/:id` | `AgentDetail` (history of up to 200 activities) |
| `GET /api/agents/:id/terminal` | Terminal SSE: `init` and `append` events (`TerminalMessage`); local bind only (see below) |
| `PUT /api/agents/:id/character` | Project character: `{name, seed, parts}` (see below); `200 {ok}`, `400`, `404` (not the main agent of an open session), `409` (name in use); local access only |
| `DELETE /api/agents/:id/character` | "Back to random": deletes the room's character; `200 {ok}` or `404`; local access only |
| `GET /api/sessions/recent` | `RecentSessionsResponse`: sessions from the last 7 days across all accounts (up to 150); same lock as the terminal |
| `GET /api/sessions/:account/:sessionId/terminal` | SSE of a history session's conversation (same protocol as the terminal); same lock |
| `GET /api/stats?day=YYYY-MM-DD&tz=<IANA>` | `DayStatsResponse` for "My day" (see below); defaults: today, server time zone |
| `GET /api/stats/days?tz=<IANA>` | `StatsDaysResponse`: days with data, most recent first |
| `GET /api/timeline/days` | `{recording, days:[{day, bytes, from, to}]}`: days recorded for the timelapse, newest to oldest |
| `GET /api/timeline/:day` | the day's file (`YYYY-MM-DD`) in JSONL (`application/x-ndjson`, gzip if accepted); 400 for an invalid day, 404 when not recorded |
| `GET /api/health` | `{ok, version, docker, remote, terminal, permissions, pty, messages, codexEvents, updates:{state, latest, available}, sources, accounts:[{id, provider?, usageStatus}]}` |
| `GET /api/mod/summary?account=&session=` | `ModSummary` for the Claude Code mod: `{version, agents, working, waiting:[{id, name, room, account, waitingFor, since, answerable}]}`, without the asking session (see below) |
| `GET /api/updates` | `{version, ...UpdateStatus}`: version in use and the result of the new-version check (see below) |
| `POST /api/updates/check` | "Check now": queries GitHub (at most once every 30 s) and returns `{version, ...UpdateStatus}` |
| `/api/world/*` | Habblaud World (account, character and building; on by default, `HABBLAUD_WORLD=0` turns it off): only on the local port with a local `Host`; see below |
| `POST /api/permissions` | (hook) registers a permission request: `201 {id, expiresAt}` or `200 {skip}`; local bind only (see below) |
| `GET /api/permissions/:id/wait` | (hook) long-poll of up to 25 s (`?timeout=` in seconds): `{status: 'pending' \| 'decided' \| 'released', ...}` |
| `GET /api/permissions/:id` | (page) request detail with the arguments (`PermissionRequestInfo` with `input`) |
| `POST /api/permissions/:id/decision` | (page) `PermissionDecision`: `{behavior: 'allow' \| 'deny' \| 'terminal' \| 'answer', message?, interrupt?, suggestion?, answers?}` |
| `POST /api/messages` | (page) `{agentId, text}`: sends a message to a main agent; `201 OutboxMessage`; local bind only (see below) |
| `GET /api/messages/:id` | (page) message status (`OutboxMessage`: `queued` \| `sent` \| `delivered` \| `failed`) |
| `POST /api/mod/inbox` | (`habblaud-mensagens` plugin) `{session, account?}`: marks session presence and delivers `{messages: InboxMessage[]}` |
| `POST /api/mod/inbox/ack` | (plugin) `{session, results: [{id, ok, error?}]}`: confirms each delivered message (or the failure) |

The snapshot (SSE and `GET /api/snapshot`) carries only the last 8 activities of each agent in `recent`; the history of
up to 200 (including the beginning of long transcripts, read in the background) comes from `GET /api/agents/:id`.

Edge (`http/guard.ts`, applies to the API, static files and Vite): `Host` must be `localhost`/`*.localhost`, an IP or a
name from `HABBLAUD_ALLOWED_HOSTS` (against DNS rebinding) → otherwise 403; `POST` on `/api/*` requires
`Content-Type: application/json` (415) and an `Origin` that is same-origin or local (403), against CSRF. JSON responses
go out with `nosniff` and `Cross-Origin-Resource-Policy: same-origin`, without CORS.

## New version

`updates/checker.ts` queries `GET https://api.github.com/repos/<owner>/<name>/releases/latest`, without a token, 5 s
after startup and then every 6 h (1 h after a failure). The repository comes from the `repository` field in
`package.json` (a fork only needs to change that field). The query sends `If-None-Match` with the previous ETag,
because a 304 response does not spend the 60-request-per-hour limit without a token. The result (`repo`, `checkedAt`,
`etag`, `latest`, `url`, `publishedAt`) is stored in `<dataDir>/updates.json`, so a restart does not repeat the query
before it is due. The tag must follow semver (`v1.2.3` or `1.2.3-beta.1`) and is compared with the `package.json`
version. Responses: 404 = no release (`ok` without `latest`); 403/429 = GitHub limit (`error`). On a failure, the last
known release remains valid. The status goes in the snapshot under `meta.updates` (`UpdateStatus` in
`shared/types.ts`) and, when it changes, the snapshot is republished. The release link only passes if it belongs to the
repository itself on GitHub. A new version found is announced once in the log. `HABBLAUD_UPDATE_CHECK=0` turns it off
(`state: 'off'`, no query).

Each version has its section in `CHANGELOG.md`; a test fails if the `package.json` version has no section, and
`npm run release` (`scripts/release.ts`) creates the tag and release with its text as notes.

## Terminal

`GET /api/agents/:id/terminal` (`http/terminal.ts`) streams the session conversation — prompts, responses, tools and
results, as Claude Code shows them — assembled from the transcript by `sources/terminal.ts`, with secrets masked and
text truncated. On connect (and on every reconnect) an `init` arrives with the last 500 entries from the final ~4 MB of
the transcript (`truncated: true` if some conversation was left out); afterwards, polling every 400 ms sends `append`
with the new entries. Truncated/replaced or swapped transcript (`/clear` in the same process) = `init` again; missing
file = keep trying. Ping every 15 s, at most 8 terminals at the same time, a client with more than 8 MB accumulated is
disconnected. What you type in the terminal footer goes as a message (see
[Messages through the office](#messages-through-the-office)); the stream remains read-only.

The feature only exists with a **local bind** (`config.ts`, `terminalOffReason`), since it shows the entire
conversation:

- Node: `HABBLAUD_HOST` loopback (127.0.0.0/8, `::1`, `localhost`); `0.0.0.0`, `::` or a network IP turn it off;
- Docker: the process always listens on `0.0.0.0` inside the container, so the port published on the host matters,
  `HABBLAUD_BIND` (`docker-compose.yml` passes the same value to the container): loopback turns it on; missing, empty
  or anything else turns it off;
- `HABBLAUD_TERMINAL=0` always turns it off; no variable turns the terminal on with the port exposed.

In addition, each request needs a local `Host` (`localhost`, `*.localhost`, 127.x or `[::1]`): network IPs and names
from `HABBLAUD_ALLOWED_HOSTS` (proxies, tunnels) receive 403. The state goes in the snapshot's `meta.terminal` and in
`terminal` on `/api/health`. Errors before the stream respond with JSON `{error}`: 403 (off or non-local access), 404
(unknown agent or transcript), 405 (method other than `GET`), 429 (too many terminals) and 500 (unreadable transcript).

## Timeline (timelapse)

`history/timeline.ts` records the office for the client timelapse in `<HABBLAUD_DATA_DIR>/timeline/YYYY-MM-DD.jsonl`
(server's local day; in Docker, `/data/timeline`). Format and reconstruction in `shared/timeline.ts`; one record per
line:

- `{"t":"k", at, v, every, boot?, rooms, agents, accounts}`: **keyframe**, the complete state. Opens each file, repeats
  every 5 min (`every`) and marks the server boot;
- `{"t":"d", at, rooms?, agents?, accounts?}`: **delta**, only what changed (`[id, object | null]` for rooms and
  accounts; `[id, changed fields | null]` for agents, with `null` = field or agent that left);
- `{"t":"end", at, reason?}`: the server stopped (`SIGTERM`/`SIGINT`) or the day hit the limit (`reason: "limit"`).

Every new `Hub` snapshot enters (`hub.onSnapshot`, that is, every `Office` commit with a change), throttled to 1 s and
only when something the player draws changes. Per agent: id, kind, parentId, room, name, look, role, account, status
(with `statusSince`), waitingFor, activity (`kind`, `icon`, `text`, `at`, `tool`, `error`), seed, background, title and
summarized shells (without the command). Accounts without email, organization or folder. No transcript: it is the same
exposure as `/api/snapshot`, which is why the routes work with any bind.

- **Limits:** above 20 MB in a day, a delta every 15 s and a keyframe every 15 min; above 30 MB, stop until the day
  rolls over.
- **Retention:** the last 7 days (including today); only `YYYY-MM-DD.jsonl` files are deleted.
- **Disk failures:** never crash the server: a warning in the log, retry in 1 min, restarting with a keyframe.
- **Gaps:** with no record for more than ~1.5× `every` (or after an `end`), the player shows "no data".
- `HABBLAUD_TIMELINE=0` turns recording off (the routes keep serving recorded days).

The day in the URL is only accepted as `YYYY-MM-DD` for a valid date, and the file path is built only from it (no
`..`, encoded slashes or null bytes).

## My day (daily statistics)

`history/daystats.ts` samples the office snapshot every 1 s and passes the agents to the pure tracker in
`shared/daystats.ts`, which integrates, per agent, the time since the previous sample in the status it was in
(`working`, `waiting`, `shell`, `idle`; `done` and `offline` do not count), splitting the interval at `statusSince`.
Intervals longer than 2 min between samples (server stopped, computer asleep) do not count. Waits for you are
continuous `waiting` episodes (those under 3 s stay out of the ranking); "wall-clock time with someone waiting" joins
the intervals of all agents.

- **Counts:** `AgentStats` is cumulative per agent, so it counts what exceeds the highest value already seen (rereading
  a rewritten transcript does not count again). An agent that already existed (boot, `/resume`) becomes a baseline in
  the first 20 s (90 s at boot, while the beginning of long transcripts is read in the background); a subagent born
  during observation and a new session (or `/clear`) count from zero. An impossible jump in one sample (more than 60
  tools or 5 M tokens) is treated as a reread. Cost that appears on an old agent is the session total: it only becomes
  a reference. Prompts come from `prompt` activities after the server start; tasks, from what rises in the completed
  count. An agent that disappears and returns keeps the baseline for 6 h.
- **1-hour buckets aligned to UTC** (per room, per account and who was present: sessions and subagents), stored per
  file day in the server time zone. The requested day is assembled in the query, in the browser's `tz`: in Docker
  (UTC) the panel's day still begins at the user's midnight.
- **Files:** `<dataDir>/stats/YYYY-MM-DD.json` (`StatsDayFile`, version 1), written every 30 s and on shutdown
  (temporary + `rename`); at boot it loads yesterday and today, indexes the rest and deletes files older than 30 days
  (again at each day rollover). An unreadable file becomes `.corrupt` and the day starts over; disk errors only
  generate a warning in the log.
- **Exposure:** only aggregate numbers and project, account and agent names (the same as `/api/snapshot`), so the route
  does not have the terminal's local-bind lock. Errors: 400 (`day` outside the `YYYY-MM-DD` format, nonexistent date,
  future day, repeated parameter, invalid `tz`), 404 (no data or outside retention), 405.

Static files (`http/static.ts`): `/bundle/*` (Vite output with hash, `build.assetsDir`) with a 1-year `immutable`
cache; the rest (`index.html`, `client/public` at `/assets/*`) with `no-cache` + `ETag`/`Last-Modified` (304).

## Session history

`sources/history.ts` lists, on demand, the top-level transcripts `<config>/projects/*/<sessionId>.jsonl` of each
account (name in UUID format; subagents stay out) modified in the last 7 days, the 150 most recent. From each file it
reads only the first 64 KB (project = `cwd` from the first line that has it, first activity, first prompt) and the last
64 KB (title and last activity; with no title line there, it searches the last 512 KB), with asynchronous reads and a
cache per valid path while mtime and size do not change. The title follows the agent's
(`custom-title`/`custom-title.json` > `agent-name` > `ai-title` > `last-prompt`) and, with none, is the first prompt.
An open session (the account's main agent and the `sessionId` in the office) comes out with `open: true` and
`agentId`; a closed one without any line with a time is omitted. The list goes from the most recent activity to the
oldest.

`GET /api/sessions/:account/:sessionId/terminal` (`http/sessions.ts`) uses the same reader as the agent terminal
(`TerminalStreams.attachSession`: `init` with the last 500 entries from the final ~4 MB, then `append`, polling every
2 s in case the session is resumed) and counts toward the 8-terminal limit. Validation: the account must be one of the
known ones (404), the id must be in UUID format (400) and the file, with links resolved (`realpath`), must stay inside
the account's `projects/` folder (404); segments that do not decode respond 400. Both routes require the same lock as
the terminal (feature on and local `Host`, otherwise 403) and only accept `GET` (the list also `HEAD`; otherwise 405).

## Answering through the office

Claude Code's `PermissionRequest` hook (`mod/habblaud-permissoes/hooks/permission-hook.mjs`, with `matcher: "*"`: via
the `habblaud-permissoes` plugin on Claude Code 2.1.287+ or installed in `<account>/settings.json` by
`npm run hooks:install`) runs **alongside** the terminal's permission dialog: whichever answers first wins. In
background subagents, Claude Code runs the hook first and only shows the dialog after it exits. The hook sends the
request (`session_id`, `agent_id`/`agent_type`, `cwd`, `tool_name`, `tool_input` with truncated text,
`permission_suggestions` and the `timeout_ms` itself) and waits; on `decided` it prints
`hookSpecificOutput.decision` (`allow`, with `updatedPermissions` = the chosen original suggestion, or `deny` with
`message`/`interrupt`); on `released`, an error or a timeout it exits without printing anything (the terminal wins).

Questions (`AskUserQuestion`) go through the same path. The request carries `questions` (masked and truncated, with
each question's and option's original position in `index`; they also go in the snapshot) and the page answers with
`{behavior: 'answer', answers: [{question, options?, other?}]}`, by position. The registry checks against the stored
original format (each question once; without `multiSelect`, one option or free text; `other` up to 2,000 characters)
and delivers `{status: 'decided', behavior: 'answer', answers}`; the hook swaps positions for the original texts from
stdin and prints `allow` with `updatedInput` = the original input plus `answers`
(`{question: "Label A, Label B, free text"}`, as the hooks documentation says to answer `AskUserQuestion`). A plain
`allow` on a question is refused (400); `deny` works. A question the office cannot show in full (more than 4, or none
valid) is not diverted (`unsupported-tool`).

`permissions/registry.ts` (`PermissionRegistry`):

- only accepts the request with some page connected via a local `Host` (`Hub.localSize`) and with a known session
  (main by `session_id`; subagent by `<session_id>:<agent_id>`, or the main with `subagent` = type); otherwise
  `{skip: 'no-viewers' | 'unknown-session' | 'unsupported-tool' | 'too-many'}` (max. 32 open);
- publishes the oldest request of each agent in `AgentInfo.permission` (without `input`, which only comes out in the
  detail; `queued` = how many wait after it) and sets the agent to `waiting`; the `PermissionRequest` activity in the
  feed and a "asks for permission" notice (dedupe of "needs you"); approving/denying also become activities;
- releases the hook (`released`) when: `terminal` on the page, hook timeout + 5 s (`expired`), no hook waiting for 8 s
  (`orphan`), agent left (`gone`) or answered in the terminal itself (`answered`): Claude Code does not end the hook
  when you answer there, so the registry finds the call at the end of the transcript (`permissions/transcript.ts`:
  name + argument signature, the most recent without a result) and waits for its `tool_result`; without the call, a
  main that was `waiting` in the session registry and left it 3 s ago;
- unclaimed decisions are kept for 30 s.

The routes (`permissions/http.ts`) follow the terminal lock: without `ServerConfig.terminal` → 403 on all; a non-local
`Host` → 403. The guard already requires JSON and a local `Origin` on `POST`. Errors: 400 (invalid body, suggestion or
answer), 404 (unknown, already delivered or expired request), 405, 409 (already answered).

## Messages through the office

The page sends text to a main agent (`POST /api/messages`, through the agent drawer or the terminal footer) and the
session's `habblaud-mensagens` plugin fetches it (`POST /api/mod/inbox`, every 2 s) and delivers it with
`$.prompt.submit({ text, asUser: true })`: the model reads it as if you had typed it. It then confirms
(`POST /api/mod/inbox/ack`). Plugin details in [`mod/README.md`](../mod/README.md).

`messages/registry.ts` (`MessageRegistry`):

- **presence:** each plugin request marks the session (the main with that `sessionId`, and the `account` if it comes
  along); seen within 10 s, the agent appears in the snapshot with `canMessage: true`. The snapshot only changes when
  presence changes;
- **queue:** up to 5 open messages per agent (429) and 20,000 characters per message; the text goes as typed, never
  appears in responses to the page or in the log, and is discarded when the message resolves;
- **states:** `queued` → `sent` (the plugin fetched it) → `delivered` or `failed`. `queued` without being fetched in
  60 s, `sent` without confirmation in 30 s or an agent that left = `failed`, with the reason. `delivered` = entered
  the session or its queue (with the agent busy, it enters when the turn ends). Resolved ones stay 10 min for `GET`;
- delivered: the ✉️ "Message through Habblaud" activity on the agent (masked and truncated detail).

The routes (`messages/http.ts`) follow the terminal lock plus one key: `ServerConfig.messages` = terminal on and
`HABBLAUD_MENSAGENS` not disabled (`0`, `false`, `off`, `no`). Off or a non-local `Host` → 403 on all. Errors from
`POST /api/messages`: 400 (invalid body, empty or too-long text), 404 (unknown agent), 409 (the agent does not
receive: subagent, left or session without the plugin connected) and 429. The state goes in the snapshot's
`meta.messages` and in `messages` on `/api/health`.

Any local process can call these routes (like the permission ones): turning messages on means accepting that a program
on the machine itself can type into sessions that have the plugin.

## Project character

`PUT /api/agents/:id/character` (`http/app.ts`, rules in `Office.setCharacter`) chooses the name and appearance of the
main agent `:id` and stores it as the character of its room (the normalized cwd), in `names.json` › `rooms`:
`{name, look, seed, parts?, owner?, at}`.

The body has three fields:

- `name`: 1 to 24 characters, in NFC, with repeated spaces collapsed and no control characters;
- `seed`: integer from 0 to 4294967295;
- `parts`: pieces from `shared/appearance.ts`, with styles from the enums and colors in `#rrggbb`. The client applies
  the pieces on top of `appearanceFromSeed(seed, {look})`.

Rules:

- When a main agent arrives in a room that has a character, and the name is free, it is born with `name`, `look`,
  `seed`, `parts` and `custom: true`. Whoever is leaving does not count, because it is usually the same session
  reopened. If the name is not free, the usual random draw applies.
- The character has an owner (`owner`, the `sessionId` of whoever received or last saved it; `/clear` passes ownership
  to the new session): a session that is not the owner and already has a stored name keeps its own, so that a Habblaud
  restart does not swap identities or change a session's character mid-session.
- Chosen names stay reserved: the random draw does not hand them out, case-insensitively. `PUT` responds `409` for the
  name of someone present or of another room.
- `/clear` keeps the character and does not store the chosen name as the new session's random name.
- `DELETE` deletes the room's character, and the agent returns to the session's random name and the id seed.
- Lock: the same as the terminal (local bind and local `Host`). Without it, `403`. A subagent or unknown agent gives
  `404`.
- A character unused for 60 days disappears, like names.

## Codex

Agent sources (`sources/source.ts`): `SourceSet` joins Claude Code's (`ClaudeWatcher`) and, when there are Codex
folders, Codex's (`sources/codex/`); history likewise (`HistorySet`). Agents, accounts, sources and Codex history
sessions carry `provider: 'codex'` (absent = Claude Code). Ids: `<account>:<threadId>`, `sessionId` = threadId.

- **Accounts** (`sources/codex/accounts.ts`): `HABBLAUD_CODEX_DIRS` (replaces) or `CODEX_HOME` and `~/.codex*` that
  look like Codex (`isCodexHome`: `thread-writer-locks/`, `archived_sessions/`, `config.toml`, `auth.json` or
  `sessions/YYYY/`, without `projects/`, which only Claude Code creates). A Codex folder never becomes a Claude Code
  account. `auth.json` and `config.toml` are never read; the plan comes from `rate_limits.plan_type`.
- **Open sessions** (`sources/codex/files.ts`, `source.ts`): `thread-writer-locks/<threadId>.lock` existing for 3 s
  (quick maintenance locks stay out; the lock is never opened). A lock without a rollout = open and empty session: the
  lock does not say the folder, so the main only enters when the rollout (created on the 1st prompt) or a hook says
  the cwd. A lock and rollout idle for 12 h, with no hook event = crash lock. Without the locks folder: rollout
  modified in the last 30 min. A hook event holds presence for 60 s.
- **Rollout** (`sources/codex/rollout.ts`): `sessions/YYYY/MM/DD/rollout-*-<threadId>.jsonl` (the folder is the
  creation date; a resumed session stays in the old file) and `archived_sessions/`, read with `FileTail`. "Paginated"
  (default) and "legacy" formats; `.zst` is ignored with a warning. Status by
  `task_started`/`task_complete`/`turn_aborted`; activities by `item_completed` (`CommandExecution` like Bash,
  `FileChange`, `McpToolCall`, messages and reasoning); tokens without adding the cache again (in Codex it is already
  inside the input); no cost; plan usage by `token_count.rate_limits` (300-min window = 5 h, 10080 = week; `primary`
  null with `rate_limit_reached_type` = `noQuota`), pushed with `accounts.setUsage`. Subagents = threads with
  `source.subagent.thread_spawn.parent_thread_id`; internal threads (guardian, review, compact, memory) stay out.
- **Terminal and history** (`sources/codex/terminal.ts`, `history.ts`): the terminal parser is chosen per agent
  (`SourceSet.parserFor`).
- **Hook events** (`POST /api/codex/events`, `codex/http.ts`; the hook is `mod/habblaud-codex/hook.mjs`): only with a
  local `Host` and a loopback connection (outside Docker). They go to the source's `CodexLive.applyHookEvent`: they
  match by account (via the `codexHome` folder) and `agent_id ?? session_id` (in Codex, `session_id` is the ROOT
  thread). SessionStart makes the agent appear, UserPromptSubmit/PreToolUse = working (with the current activity),
  PermissionRequest = waiting ("approve a command"), Stop = idle, SessionEnd closes.
- **Approving through the office** (`permissions/*`, `permissions/codex.ts`): the same `POST /api/permissions` with
  `provider: 'codex'`, `account` and `codexHome`; no suggestions, no questions, no transcript search; `interrupt` or
  `suggestion` on a Codex request = 400. The hook waits up to `permissionTimeoutS` from `~/.habblaud/codex-hook.json`
  (default 25 s) and prints only `allow` or `deny` (+`message`). Codex only shows the approval in the terminal after
  the hook finishes.
- **Messages** (`messages/*`, `messages/codex.ts`): for Codex agents, `codex queue --thread=<id> --message=<text>`
  with `CODEX_HOME` = account folder (on the host). Outside Docker the server runs the command (`HABBLAUD_CODEX_BIN`
  or `codex` from PATH); in Docker, the host helper (`npm run codex:bridge`) fetches at `POST /api/codex/bridge/poll`
  and confirms at `/ack` (same lock as messages). `canMessage` = there is a deliverer (binary found, or helper seen
  within 10 s). Return 0 = entered the session queue (`delivered`); Codex consumes the queue every ~10 s, when the
  session is idle.

## Habblaud World

On by default, pointing to `server.habblaud.com` (`DEFAULT_WORLD_URL` in `config.ts`); nothing leaves the computer
before the person creates an account and signs in, and `HABBLAUD_WORLD=0` turns everything off (what leaves the
computer: `docs/world/privacidade.md`; how to change it: `shared/world/README.md`). The protocol with the world server
is `shared/world/protocol.ts` (source of truth, with `schema.json`). On this side, `world/`:

- `settings.ts`: `<dataDir>/world.json`
  `{deviceId, token, email, access, player?, paused?, left?, updatedAt, theme?}`, mode 600 and atomic writes. The
  device token only leaves here in the `Authorization: Bearer` header of calls to the world server and in the
  WebSocket `hello`: never in the browser, the snapshot, the log or the URL. `theme` (the Appearance choice, `auto` by
  default) remains even without a session (the file becomes only `{theme}`); `paused` and `left` (left the world,
  always with `paused`) belong to the session.
- `client.ts`: the `/v1/*` routes with native `fetch` (15 s deadline, no redirect following, responses up to 256 KB
  copied field by field; data export, up to 8 MB, as it came). A world server error comes back as `{status, code}`
  (maintenance, `503 maintenance`); network, deadline and out-of-format responses get `world_unreachable`,
  `world_timeout` and `world_bad_response`.
- `altcha.ts`: the anti-robot challenge for sign-up and email requests, solved here by brute force (SHA-256), in
  batches of 5,000 attempts that yield back to the event loop.
- `service.ts`: the account (one operation at a time). `/v1/me` is reread at most every 30 s (or with `?refresh=1`)
  and, on the waitlist, on its own every 30 min (`waitingPollMs`; a timer that does not hold the process), so approval
  reaches the snapshot without anyone clicking; a 401 from the world server on a token route deletes the session here
  (`lastError: session_expired`); signing in again revokes the previous device; signing out deletes `world.json` even
  without a server response. `lastError` carries only known codes (`worldLastError` in `shared/world/api.ts`): network
  and deadline become `network`, the rest the interface does not know becomes `unknown`. Pause, resume and leaving the
  world go to the world server in a queue (in the requested order); a resume without a response (network, deadline,
  429, 5xx) retries with the uplink reconnection backoff (2 s to 60 s), until it succeeds or the building is paused
  again. Deleting the account (Phase 6): the code comes from `POST /v1/me/delete`; with `POST /v1/me/delete/confirm`
  accepted (or a `goodbye: deleted`), it closes the uplink and waits, deletes the entire `world.json` (theme included,
  `store.erase`) and the last upload, and the status remains without an account with `lastError: account_deleted`.
  Data export (`GET /v1/me/export`) just passes the JSON through.
- `uplink.ts`: the building in the world, over WebSocket (Node's global `WebSocket`) at
  `<HABBLAUD_WORLD_URL>/v1/socket` (`wss://`; `ws://127.0.0.1` and `ws://host.docker.internal` only in dev mode).
  Connects only with the account approved, the character created and the terminal lock; paused or out of the world,
  only while the World scene is open (the viewer signals via `cityChanged`) and without any `uplink` (not even the
  `welcome` one): only `hello`, `ping`/`pong` and the scene commands. Sends `hello`
  (`{v, version, build: {commit, dirty}, locale, token}`) and, on each `welcome`, the whole packet; afterwards, on each
  office change (`Office.onChange`) or every minute, projects (`shared/world/projection.ts`) and sends if it changed:
  3 s since the first change, at most one upload every 5 s. `{t: 'ping'}` every 30 s (no response for 75 s,
  reconnect). Reconnection from 2 s to 60 s (doubles, ±25%). `goodbye`: `deploy` reconnects (during world maintenance,
  `deploy` on each `hello`: the wait grows to the ceiling and only resets with a `welcome`); `banned`, `suspended`,
  `update` and `other-device` stop until resume (or reopen); `waiting`, `no_player` and `unauthorized` stop until the
  session changes and notify the account (`service.goodbye`); `deleted` stops and the account deletes the session.
  From `welcome` it keeps, only in memory and only for the status, the account id (`me.id`, in the email resource
  subject) and the building's own "unverified" badge (`building.unverified`, which the scene's `area`/`area.patch`
  also updates). `uplink.ack {error: 'left'}` (the account left the world, here or on another computer) and the
  `left: true` from `/v1/me` store `left` and `paused` (`service.leftElsewhere`): no packet until the join (the
  connection only stays with the scene open). The last upload `{at, bytes, uplink, ack}` stays in memory and in
  `<dataDir>/world-last-uplink.json` (mode 600; same session only, deleted on sign-out). It notifies the snapshot
  (`markDirty`) on connect, drop, pause, resume and every ack. Tasks and compactions (`signals.ts`) are observed by
  the same `Office.onChange`, at most once per second, with or without a connection; during office boot
  (`Office.isBooting`) nothing is observed or sent.
- `ids.ts`: world ids, in memory only (`f_` + 10 hex per room, `a_` + 8 hex per agent, `crypto.randomBytes`), each
  with a 24 h ± 6 h lifetime drawn per id; whoever disappears and returns (or a restarted Habblaud) gets a new id.
- `tokens.ts`: building tokens (input + output) for today and the last 7 days, from "My day", rounded to 2 significant
  digits; past days stay stored, today's is reread every 15 s.
- `theme.ts`: the chosen theme resolved for the packet (automatic follows the office calendar, based on the server's
  local date: in Docker, UTC). `signals.ts`: tasks completed in the day per agent and new compactions (`/clear` does
  not count).
- `http.ts`: the `/api/world/*` routes (list and formats in `shared/world/api.ts`). `http/app.ts` only delivers them
  on the local port with a local `Host` (the phone port receives 403 `local_only`, not even with login); everything
  except `status` requires the terminal lock (403 `terminal_off`); with `HABBLAUD_WORLD_URL` refused, 409
  `not_configured`; `HABBLAUD_WORLD=0`, 404. Errors: `{error: {code, message?, retryAfter?}}`, with the world server's
  status and code when they come from there. Building: `PUT /api/world/theme` `{theme}` (with or without an account),
  `POST /api/world/pause` (stops sending before responding, closing the uplink if the World scene is not open, and
  notifies `POST /v1/me/building/pause`), `POST /api/world/resume` (notifies `/resume` and reconnects, or sends the
  whole packet over the scene connection), `POST /api/world/leave` ("Leave the world": stores `left` and `paused`,
  stops sending like pause and responds after `DELETE /v1/me/building`; without a good response, it stays only paused
  and returns the error), `POST /api/world/join` ("Return to the world": `POST /v1/me/building/join` and, only with a
  good response, clears `left` and `paused` and reopens the uplink; the 404 here does not count as done; `/resume`
  outside the world goes through it and, without having left, it is the `/resume`) and `GET
  /api/world/last-uplink` (`{at, bytes, uplink, ack?}` or `{}`, without the terminal lock, like the status). `GET
  /api/world/status` gains `building` (approved account with a character) and `theme`; without `?refresh=1` it
  responds from memory and rereads `/v1/me` in the background when due. Account (Phase 6):
  `POST /api/world/delete-account` (`202 {}`: the code goes by email), `POST /api/world/delete-account/confirm`
  `{code}` (returns the status without an account after closing the building and deleting `world.json`), `GET
  /api/world/export` (the JSON as an attachment `habblaud-world-dados.json`; like the stream, only from the page
  itself, because it spends the day's quota; `HEAD` does not call the world server) and the optional
  `notifyInactivity` in `PUT /api/world/visibility`.

The state goes in the snapshot under `meta.world` (`{enabled, configured, state, building?, scene?}`, nothing from
the account; `building` = `{connected, paused, floors, agents, lastUplinkAt?, left?, stopped?}`, with `connected` =
lit and sending (the scene-only connection, paused, does not count) and `stopped: true` without the reason, which only
goes in the status; `scene` = `{available}` with the account approved and the character, `available` with the terminal
lock and without a `banned`, `suspended`, `update`, `other-device` or `deleted` stop: the World button in the bar) and
in `GET /api/access` (`world`). The build writes `dist/build.json` (`{commit, dirty, builtAt}`,
`scripts/build-info.mjs`; without git, `unknown`; `HABBLAUD_BUILD_COMMIT`/`HABBLAUD_BUILD_DIRTY` replace git), read by
`readBuildInfo()` (`build.ts`) on every uplink connection: `hello` carries only `{commit, dirty}`.

### World scene: stream and commands

The city (Phase 3) comes down over the same building connection and only with the World scene open in the browser.
`world/viewer.ts` is the "viewer"; the state and rules are in `shared/world/scene.ts` (pure, the browser can use the
same), and the geometry in `shared/world/city.ts` (source of truth; the world server keeps the exact copy).

- `GET /api/world/stream` (SSE, the same locks as the account routes, and only from the page itself: an `Origin` from
  another host or a cross-site/same-site `Sec-Fetch-Site` receives 403 `local_only`). At most 4 open (429
  `too_many_streams`). Events: `world.snapshot` (`WorldSceneSnapshot` from `shared/world/api.ts`:
  `{stream, connected, viewing, district?, me?, pos?, afk, chunks: [{chunk, rev, buildings}], players, minimap}`) on
  connect and on every restart (connection opened or dropped, `view` again): the browser swaps the entire state;
  afterwards `world` with each city message as it came (`area`, `area.patch`, `players`, `player.join`,
  `player.leave`, `pos`, `minimap`, `afk`, `profile`, `notice`, `like.update`, `greeting`, `building`, `building.patch`),
  in order and already without a `rev` jump; `: ping` every 15 s. A client with more than 1 MB accumulated is
  disconnected (the EventSource reconnects).
- The first stream (with the connection accepted) sends `view`; the last one to close sends `view.off`. On each
  `welcome` with an open stream, `view` again; on each drop, the city here is forgotten and a snapshot with
  `connected: false` comes out. Paused or out of the world, the connection only exists with the scene open: opening
  the first stream connects (`hello`, `view`) and closing the last sends `view.off` and closes; no `uplink` leaves
  through it.
- State rules: `area` replaces the chunk and the `rev` (even lower); `area.patch` only with `rev` = last + 1 (an item
  with `lot` replaces the building, without `lot` merges, `removed` takes it out); a jump, unknown chunk or partial
  item of a building that is not here request `resync {chunk}` (at most one every 5 s per chunk) and the patch does
  not pass; only the 3×3 chunks around my position remain (the last `pos`, my id in a `players` or the last `move`);
  `players` only touches whoever is already there (by id); `player.join` replaces the profile; `afk` lasts until
  walking or turning, `view` or `profile`. Everything in memory only, nothing in the log.
- `POST /api/world/cmd` `{stream, cmds}` → `202 {sent}`: 1 to 20 commands, only `move`, `profile`, `resync`, `view`,
  `view.off`, `enter`, `leave`, `like`, `unlike`, `greet`, `block`, `unblock` and `report`, rebuilt field by field
  (`parseSceneCommand`; `hello`, `uplink` and `ping` never: 400 `invalid`); from each batch only the last `move`. Up to
  5 batches per second per stream (bucket of 5, refill 5/s: one batch every 200 ms is never refused; 429
  `rate_limited` with `Retry-After: 1`). A stream that is not open: 409 `no_stream`; without the connection: 409
  `not_connected`. `view` and `view.off` say whether that stream wants the city (the viewer decides what goes to the
  world; `view` with the city open restarts everything).
- In the browser, `client/src/net/world-stream.ts`: `createWorldStream()` with `on`, `send` (queue and one batch every
  200 ms) and `close`.

## Environment variables

| Variable | Default | Use |
| --- | --- | --- |
| `HABBLAUD_PORT` | `4747` | HTTP port |
| `HABBLAUD_HOST` | `127.0.0.1` | interface (Docker uses `0.0.0.0`); outside loopback, the terminal (and permissions and messages) is off |
| `HABBLAUD_BIND` | — (Compose: `127.0.0.1`) | Docker only: host interface where the port is published, passed to the container; only loopback turns the terminal on |
| `HABBLAUD_TERMINAL` | — | `0` turns off the terminal, permissions and messages through the office (it does not turn on with the port exposed) |
| `HABBLAUD_CODEX` | on | `0` turns off the Codex source |
| `HABBLAUD_CODEX_DIRS` | — | comma-separated Codex folders; replaces detection (`CODEX_HOME` and `~/.codex*`) |
| `HABBLAUD_CODEX_BIN` | `codex` from PATH | Codex binary for `codex queue` (Node mode and `npm run codex:bridge`) |
| `HABBLAUD_MENSAGENS` | on (with the terminal) | `0`, `false`, `off` or `no` turn off only messages through the office |
| `HABBLAUD_CLAUDE_DIRS` | — | comma-separated config dirs; replaces detection (`~/.claude*` with `projects/` or `sessions/` + `CLAUDE_CONFIG_DIR`) |
| `HABBLAUD_DATA_DIR` | `~/.habblaud` (Docker: `/data`) | Habblaud state (project names and characters persisted in `names.json`, timeline in `timeline/`, My day statistics in `stats/`, last version check in `updates.json`) |
| `HABBLAUD_TIMELINE` | on | `0` turns off recording the timelapse timeline |
| `HABBLAUD_UPDATE_CHECK` | on | `0` turns off the new-version check (releases of the `package.json` repository on GitHub, every 6 h) |
| `HABBLAUD_LANG` | system language (`LC_ALL`/`LANG`/Intl) | language of texts assembled by the server: `pt-BR` or `fr` (shared/i18n.ts) |
| `HABBLAUD_IN_DOCKER` | auto (`/.dockerenv`) | `1` = do not check PIDs (they belong to the host) |
| `HABBLAUD_ACCOUNTS` | — | JSON with account metadata from the host (Docker): `[{id, configDir, mountDir, short, name, email, organization, plan, color, cachedUsage}]`, matched by `id`, `mountDir` or `configDir` |
| `HABBLAUD_USAGE_DIR` | `~/.habblaud/usage` (Docker: `/usage`) | folder for usage captured by the statusline tap or the Claude Code mod, reread every 5 s |
| `HABBLAUD_ALLOWED_HOSTS` | — | extra names accepted in `Host`/`Origin` (comma); `localhost`, `*.localhost` and IPs always work |
| `HABBLAUD_WORLD_URL` | `https://server.habblaud.com` | Habblaud World server: only `https://` or `wss://`, without a path; `http://127.0.0.1:*` only in dev mode (refused, the World stays off). The building connects over WebSocket on the same origin (`/v1/socket`) |
| `HABBLAUD_WORLD` | on | `0` (`false`, `off`, `no`) turns off Habblaud World: routes 404, nothing in the interface and nothing leaves |
| `HABBLAUD_WORLD_DEV` | off (`--dev` turns it on) | `1` accepts the world server at `http://127.0.0.1` or `ws://127.0.0.1` |

In the permission hook (Claude Code environment; the `--port`/`--timeout` arguments written by the installer take
precedence): `HABBLAUD_PORT` (Habblaud port, default `4747`), `HABBLAUD_PERMISSION_TIMEOUT` (seconds waiting for the
answer in Habblaud, default `300`, between 5 and 1800) and `HABBLAUD_HOOK_DEBUG=1` (logs what it did to stderr).

## Plan usage (5-hour and weekly)

Two sources, both local files (no credentials or network calls); the one with the most recent numbers wins
(`fetchedAt`):

- `statusline` (**recommended**, `accounts/statusline.ts`): Claude Code sends the statusline command a JSON with
  `rate_limits` (`five_hour`/`seven_day`: `used_percentage` and `resets_at` in seconds). `scripts/statusline-tap.mjs`,
  installed in front of each account's statusline by `npm run usage:install`, writes only those numbers to
  `~/.habblaud/usage/<account>.json` (matched to the account by `configDir`; otherwise by `accountId`). On Claude Code
  2.1.287+ the Habblaud mod writes the same file (see below);
- `cache`: the `cachedUsageUtilization` Claude Code itself writes when running `/usage`, reread every 60 s.

Without either one, the account is `disabled` ("no usage data"). Numbers older than 30 min appear as `stale`. A window
whose reset has already passed since collection is omitted (the interface shows "—") until new numbers arrive — never
an invented 0%.

## Claude Code mod

The repository is also a Claude Code plugin marketplace (`.claude-plugin/marketplace.json`, details in
[`mod/README.md`](../mod/README.md)). On the server side, the `habblaud` mod uses two things:

- **the usage file:** on each `session.start` and `session.measure` it writes
  `<HABBLAUD_USAGE_DIR>/<account>.json` in the tap format (`{accountId, configDir, fetchedAt, five_hour, seven_day}`,
  `resets_at` in seconds, from `$.session.usage().rateLimits`) plus `source: "mod"`, which the reader ignores: for the
  server it remains the `statusline` source. The mod writes with `$.fs.write`, which is not atomic; that is why
  `StatuslineUsageReader` ignores an empty or half-written read, keeps the last good record from that file and
  rereads it on the next cycle;
- **`GET /api/mod/summary`** (`modSummary` in `http/app.ts`), requested every 5 s by each session that draws (30 s
  with Habblaud down) and by the `/habblaud` command: only counts and who is waiting, assembled from the current
  snapshot. Excluded are whoever has already ended or delivered and, with `?session=` (and `?account=`, if it comes),
  the asking session: the main with that `sessionId` and its subagents (their `sessionId` is the one of the session
  that triggered them; as a safeguard, also anyone with an ancestor of it). `answerable` = there is a permission
  request to answer through the office (`AgentInfo.permission`). Without parameters, nothing is excluded (which is
  what `/habblaud` uses, so the numbers match the screen). `GET`/`HEAD` only (otherwise 405).

## Structure

- `config.ts`, `log.ts`, `index.ts` — configuration, short logs (never conversation content) and entry point.
- `accounts/` — account detection (`detect.ts`, also used by `docker-up`), usage (`usage.ts`), statusline tap (`statusline.ts`), service (`service.ts`).
- `sources/` — session registry, incremental reading (`tail.ts`), transcript parser (activities in `transcript.ts`; terminal conversation in `terminal.ts`; GitHub events in `github.ts`), subagents, session history (`history.ts`) and the orchestrator (`watcher.ts`).
- `model/` — office (`office.ts`), rooms/slots (`rooms.ts`), persisted names (`names.ts`).
- `http/` — edge protections (`guard.ts`), routes (`app.ts`), SSE (`sse.ts`), terminal (`terminal.ts`) and its history (`sessions.ts`), timelapse (`timeline.ts`), My day (`stats.ts`), static files (`static.ts`).
- `history/` — timelapse timeline recorder (`timeline.ts`) and My day statistics: sampling, persistence and retention (`daystats.ts`; the pure accumulator is in `shared/daystats.ts`).
- `permissions/` — answering through the office (permissions and questions): request registry (`registry.ts`), routes (`http.ts`) and the transcript call search (`transcript.ts`).
- `messages/` — messages through the office: queue, session presence and deadlines (`registry.ts`) and routes (`http.ts`).
- `updates/` — new-version check on GitHub releases (`checker.ts`).
- `world/` — Habblaud World: session in `world.json` (`settings.ts`), world server client (`client.ts`), ALTCHA (`altcha.ts`), the account (`service.ts`), the `/api/world/*` routes (`http.ts`) and the building in the world (`uplink.ts`, with `ids.ts`, `tokens.ts`, `theme.ts` and `signals.ts`).

Tests: `npx vitest run server shared` (synthetic fixtures in `server/test/fixtures.ts`; the host scripts — statusline
tap, permission hook (run as a process against a test server), installers and `docker-up` — are tested in
`server/test/` with fake HOME and config dirs).
