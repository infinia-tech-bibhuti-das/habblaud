// Source for Google Antigravity (the Antigravity app / IDE agent). Antigravity keeps its conversations under
// ~/.gemini/antigravity and writes a readable step log per conversation:
//   brain/<conversation>/.system_generated/logs/transcript.jsonl
// This source polls the brain folder once a second (like the other sources) and turns what it sees into the office:
//   room      = the conversation's project, inferred from the file paths in the conversation (nearest .git root)
//   main      = one conversation (Antigravity has no subagent conversations we can see)
//   working   = the last step is a prompt, a tool call, or a tool result (the model is still on the turn)
//   idle      = the last step is the model's final answer; leaves the office after IDLE_MS without updates
//   activity  = the latest tool call, described with the shared describeTool()
//   terminal  = the conversation's own transcript.jsonl, read by terminal.ts (no copy is made)
// Read-only: it never prompts, approves permissions or writes to Antigravity.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Activity, AgentStatus, SourceInfo } from '../../../shared/types';
import { describeTool, maskSecrets, truncate, type ActivityDescription } from '../../../shared/activity';
import type { AccountsService } from '../../accounts/service';
import type { Office } from '../../model/office';
import { errMsg, log } from '../../log';
import { tr } from '../../../shared/i18n';
import type { AgentSource } from '../source';
import type { TerminalParser } from '../terminal';
import { type AgStep, antigravityResultText, antigravityUserText, createAntigravityTerminalParser, stepAt, toolDisplayName } from './terminal';

const POLL_MS = 1500;
/** A conversation not updated for this long leaves the office (same grace as infiniacode). */
const IDLE_MS = 20 * 60 * 1000;
const MAIN_ROLE = 'Antigravity';
/** How deep to walk up looking for the project's .git. */
const GIT_WALK = 12;

export interface AntigravitySourceOptions {
  accounts: AccountsService;
  office: Office;
  home: string;
  env: NodeJS.ProcessEnv;
}

/** Root of Antigravity's data (HABBLAUD_ANTIGRAVITY_DIR overrides). Falls back to the IDE folder. */
export function antigravityRoot(env: NodeJS.ProcessEnv, home: string): string {
  const override = env.HABBLAUD_ANTIGRAVITY_DIR?.trim();
  if (override) return override;
  const main = join(home, '.gemini', 'antigravity');
  if (existsSync(join(main, 'brain'))) return main;
  const ide = join(home, '.gemini', 'antigravity-ide');
  if (existsSync(join(ide, 'brain'))) return ide;
  return main;
}

// ------------------------------------------------------------------ project (room) inference

const ABS_PATH = /(?:^|[\s("'`=])((?:\/Users|\/home|\/private|\/opt|\/srv|\/var)\/[^\s"'`()<>]+)/g;

function cleanPath(p: string): string {
  return p.replace(/[),.;:]+$/, '');
}

/** Every absolute path a conversation mentions (prompts, tool file targets and shell commands), in order. */
export function pathsInSteps(steps: readonly AgStep[]): string[] {
  const out: string[] = [];
  const push = (p: string) => {
    const c = cleanPath(p);
    if (c.startsWith('/')) out.push(c);
  };
  for (const s of steps) {
    if (s.type === 'USER_INPUT') for (const m of (s.content ?? '').matchAll(ABS_PATH)) push(m[1]);
    for (const c of s.tool_calls ?? []) {
      const a = c.args ?? {};
      for (const k of ['Path', 'Target', 'file_path', 'path']) {
        const v = a[k];
        if (typeof v === 'string') push(v);
      }
      if (typeof a.CommandLine === 'string') for (const m of a.CommandLine.matchAll(ABS_PATH)) push(m[1]);
    }
  }
  return out;
}

function isNoise(p: string, root: string, home: string): boolean {
  return (
    p.startsWith(root) ||
    p.includes('/.gemini/') ||
    p.includes('/.habblaud/') ||
    p.includes('/node_modules/') ||
    p.includes('/.git/') ||
    p === home
  );
}

/** The project root of a path: nearest ancestor with a .git, else the folder after "Projects". */
export function projectRootOf(p: string, home: string): string | undefined {
  let cur = /\.[a-z0-9]{1,8}$/i.test(p) ? dirname(p) : p;
  for (let i = 0; i < GIT_WALK; i++) {
    if (existsSync(join(cur, '.git'))) return cur;
    if (cur === home || cur === '/' || cur === dirname(cur)) break;
    cur = dirname(cur);
  }
  const marker = '/Projects/';
  const at = p.indexOf(marker);
  if (at >= 0) {
    const name = p.slice(at + marker.length).split('/')[0];
    if (name) return `${p.slice(0, at)}${marker}${name}`;
  }
  return undefined;
}

/** The room where a conversation belongs, from the paths it touched (most common project wins). */
export function inferConversationCwd(steps: readonly AgStep[], home: string, root: string): string | undefined {
  const counts = new Map<string, number>();
  let first: string | undefined;
  for (const p of pathsInSteps(steps)) {
    if (isNoise(p, root, home)) continue;
    first ??= p;
    const r = projectRootOf(p, home);
    if (r) counts.set(r, (counts.get(r) ?? 0) + 1);
  }
  if (counts.size) return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0][0];
  if (first) return projectRootOf(first, home) ?? dirname(first);
  return undefined;
}

// ------------------------------------------------------------------ activities

/**
 * Maps an Antigravity tool call onto the Claude Code tool names describeTool() understands. Antigravity capitalises
 * its argument keys (Path, CommandLine...); the file/command fields are read in both spellings.
 */
export function describeAntigravityTool(name: string, args: Record<string, unknown> = {}): ActivityDescription {
  const s = (v: unknown) => (typeof v === 'string' ? v : '');
  const file = s(args.Path) || s(args.Target) || s(args.file_path) || s(args.path);
  const command = s(args.CommandLine) || s(args.command);
  const summary = s(args.toolSummary) || s(args.description);
  switch (name) {
    case 'run_command':
      return describeTool('Bash', { command, description: summary });
    case 'read_file':
      return describeTool('Read', { file_path: file });
    case 'edit_file':
      return describeTool('Edit', { file_path: file });
    case 'write_file':
      return describeTool('Write', { file_path: file });
    case 'grep_search':
    case 'search':
      return describeTool('Grep', { pattern: s(args.Query) || s(args.Pattern) || s(args.query) });
    case 'find_files':
    case 'list_directory':
      return describeTool('Glob', { pattern: file || s(args.Directory) || s(args.directory) });
    case 'web_search':
      return describeTool('WebSearch', { query: s(args.Query) || s(args.query) });
    case 'browser':
    case 'fetch_url':
      return describeTool('WebFetch', { url: s(args.Url) || s(args.url) });
    case 'manage_task': {
      const action = (s(args.Action) || 'update').toLowerCase();
      if (/complete|finish|done/.test(action)) return { kind: 'plan', icon: '✅', text: tr('Concluiu uma tarefa') };
      if (/start|begin|create/.test(action)) return { kind: 'plan', icon: '🗒️', text: tr('Começou uma tarefa') };
      return { kind: 'plan', icon: '🗒️', text: tr('Atualizando as tarefas') };
    }
    case 'schedule':
      return { kind: 'plan', icon: '⏰', text: tr('Agendou uma tarefa'), detail: truncate(maskSecrets(s(args.Prompt)), 300) || undefined };
    default:
      return describeTool(toolDisplayName(name), { file_path: file, command, ...args });
  }
}

/** Activities for one step (a prompt, each tool call, or an error result). */
export function activitiesOfStep(conversationId: string, step: AgStep): Activity[] {
  const idx = step.step_index ?? 0;
  const base = `ag:${conversationId}:${idx}`;
  const at = stepAt(step);
  switch (step.type) {
    case 'USER_INPUT':
      return [{ id: base, at, kind: 'prompt', icon: '💬', text: tr('Recebeu uma nova instrução') }];
    case 'PLANNER_RESPONSE': {
      const calls = step.tool_calls ?? [];
      return calls.map((c, i) => {
        const raw = c.name || 'tool';
        const desc = describeAntigravityTool(raw, c.args ?? {});
        return { id: `${base}:${i}`, at, tool: raw, ...desc };
      });
    }
    case 'GENERIC': {
      if (step.status !== 'ERROR') return [];
      const detail = antigravityResultText(step.content ?? '').replace(/\s+/g, ' ').trim();
      return [
        {
          id: `${base}:e`,
          at,
          kind: 'error',
          icon: '⚠️',
          text: tr('Um passo falhou'),
          ...(detail ? { detail: truncate(maskSecrets(detail), 300) } : {}),
          error: true,
        },
      ];
    }
    default:
      return [];
  }
}

// ------------------------------------------------------------------ status / summary

/** Office status from the last step (recency decides whether the conversation is still around at all). */
export function deriveAntigravityStatus(steps: readonly AgStep[], mtimeMs: number, now: number): AgentStatus | 'offline' {
  if (now - mtimeMs >= IDLE_MS) return 'offline';
  const last = steps[steps.length - 1];
  if (!last) return 'idle';
  switch (last.type) {
    case 'USER_INPUT':
    case 'SYSTEM_MESSAGE':
      return 'working';
    case 'PLANNER_RESPONSE':
      // Tool calls queued or no text yet → still on the turn; a final answer (text, no tools) → idle.
      return last.tool_calls?.length || !(last.content ?? '').trim() ? 'working' : 'idle';
    case 'GENERIC':
      // A tool result just landed; the model still has to answer (or a background task is running).
      return 'working';
    default:
      return 'idle';
  }
}

function firstUserText(steps: readonly AgStep[]): string | undefined {
  const u = steps.find((s) => s.type === 'USER_INPUT');
  if (!u) return undefined;
  const text = antigravityUserText(u.content ?? '').split('\n').find((l) => l.trim()) ?? '';
  return text ? truncate(maskSecrets(text.trim()), 120) : undefined;
}

function firstAt(steps: readonly AgStep[]): number | undefined {
  for (const s of steps) {
    const t = stepAt(s);
    if (t) return t;
  }
  return undefined;
}

function lastModel(steps: readonly AgStep[]): string | undefined {
  for (let i = steps.length - 1; i >= 0; i--) if (steps[i].model) return steps[i].model;
  return undefined;
}

function sumTools(steps: readonly AgStep[]): number {
  return steps.reduce((n, s) => n + (s.tool_calls?.length ?? 0), 0);
}

function sumTokens(steps: readonly AgStep[], key: 'input_tokens' | 'output_tokens' | 'cache_read_tokens'): number {
  return steps.reduce((n, s) => n + (typeof s[key] === 'number' ? s[key]! : 0), 0);
}

// ------------------------------------------------------------------ source

interface Tracked {
  inOffice: boolean;
  status: AgentStatus;
  /** Highest step_index already turned into activities. */
  lastSeen: number;
  cwd?: string;
  title?: string;
}

interface ConversationFile {
  id: string;
  path: string;
  mtimeMs: number;
}

export class AntigravitySource implements AgentSource {
  readonly provider = 'antigravity' as const;
  private readonly tracked = new Map<string, Tracked>();
  private timer?: NodeJS.Timeout;
  private busy = false;
  private accountId = 'antigravity';
  private error?: string;
  private readonly root: string;
  private readonly home: string;

  constructor(private readonly opts: AntigravitySourceOptions) {
    this.root = antigravityRoot(opts.env, opts.home);
    this.home = opts.home;
  }

  async start(): Promise<void> {
    const entries = this.opts.accounts.setProviderAccounts('antigravity', [
      {
        dir: this.root,
        detected: { id: 'antigravity', configDir: this.root, short: 'A', name: 'Antigravity', color: '#4285F4' },
      },
    ]);
    this.accountId = entries[0]?.id ?? this.accountId;
    this.opts.office.beginBoot();
    try {
      await this.poll();
    } finally {
      this.opts.office.endBoot();
    }
    this.timer = setInterval(() => void this.poll(), POLL_MS);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  sources(): SourceInfo[] {
    let sessions = 0;
    for (const t of this.tracked.values()) if (t.inOffice) sessions++;
    const info: SourceInfo = { label: this.accountId, provider: 'antigravity', path: this.root, sessions, ok: !this.error };
    if (this.error) info.error = this.error;
    return [info];
  }

  /** The conversation's own transcript.jsonl (read in place, no mirror). */
  transcriptPathOf(agentId: string): string | undefined {
    const t = this.tracked.get(agentId);
    const path = this.transcriptPath(agentId);
    return t?.inOffice && existsSync(path) ? path : undefined;
  }

  terminalParser(agentId: string): TerminalParser | undefined {
    return this.tracked.has(agentId) ? createAntigravityTerminalParser(agentId) : undefined;
  }

  private transcriptPath(conversationId: string): string {
    return join(this.root, 'brain', conversationId, '.system_generated', 'logs', 'transcript.jsonl');
  }

  private conversations(): ConversationFile[] {
    const brain = join(this.root, 'brain');
    const out: ConversationFile[] = [];
    for (const id of readdirSync(brain)) {
      const path = this.transcriptPath(id);
      try {
        const st = statSync(path);
        if (st.isFile()) out.push({ id, path, mtimeMs: st.mtimeMs });
      } catch {
        /* not a conversation folder / no transcript yet */
      }
    }
    return out;
  }

  private async poll(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const now = Date.now();
      const seen = new Set<string>();
      for (const c of this.conversations()) {
        const t = this.tracked.get(c.id);
        if (!t?.inOffice && now - c.mtimeMs >= IDLE_MS) continue;
        seen.add(c.id);
        this.sync(c, now);
      }
      // Conversations gone from disk (deleted) leave the office.
      for (const [id, t] of this.tracked) {
        if (seen.has(id)) continue;
        if (t.inOffice) this.opts.office.closeMain(id);
        this.tracked.delete(id);
      }
      this.error = undefined;
    } catch (err) {
      const msg = errMsg(err);
      if (msg !== this.error) log.warn(`antigravity source: ${msg}`);
      this.error = msg;
    } finally {
      this.busy = false;
    }
  }

  private sync(c: ConversationFile, now: number): void {
    const office = this.opts.office;
    let steps: AgStep[];
    try {
      steps = readFileSync(c.path, 'utf8')
        .split('\n')
        .filter((l) => l.trim())
        .map((l) => JSON.parse(l) as AgStep);
    } catch (err) {
      log.warnOnce(`antigravity-read:${c.id}:${errMsg(err)}`, `antigravity source: could not read ${c.id} (${errMsg(err)})`);
      return;
    }
    const status = deriveAntigravityStatus(steps, c.mtimeMs, now);
    let t = this.tracked.get(c.id);
    if (status === 'offline') {
      if (t?.inOffice) office.closeMain(c.id);
      this.tracked.delete(c.id);
      return;
    }

    const cwd = t?.cwd ?? inferConversationCwd(steps, this.home, this.root);
    const title = firstUserText(steps);
    const last = steps[steps.length - 1];
    const lastIndex = last?.step_index ?? 0;

    if (!t) {
      t = { inOffice: false, status: 'idle', lastSeen: -1, cwd, title };
      this.tracked.set(c.id, t);
    }
    t.cwd = cwd;
    t.title = title;
    if (!cwd) return; // no project to place it in yet

    if (!t.inOffice) {
      office.addMain({
        id: c.id,
        provider: 'antigravity',
        account: this.accountId,
        sessionId: c.id,
        cwd,
        role: MAIN_ROLE,
        startedAt: firstAt(steps) ?? c.mtimeMs,
        status,
      });
      t.inOffice = office.has(c.id);
      if (!t.inOffice) return;
      // First sight: only the latest step becomes a live activity (no flood of old ones into the feed).
      if (last) this.addActivities(c.id, activitiesOfStep(c.id, last));
    } else if (lastIndex > t.lastSeen) {
      const fresh = steps.filter((s) => (s.step_index ?? 0) > t.lastSeen);
      this.addActivities(
        c.id,
        fresh.flatMap((s) => activitiesOfStep(c.id, s)),
      );
    }
    t.lastSeen = Math.max(t.lastSeen, lastIndex);

    if (status !== t.status) office.setStatus(c.id, status);
    t.status = status;
    office.applyTranscript(c.id, {
      title,
      tasks: [],
      model: lastModel(steps),
      stats: {
        toolCalls: sumTools(steps),
        tokensIn: sumTokens(steps, 'input_tokens') + sumTokens(steps, 'cache_read_tokens'),
        tokensOut: sumTokens(steps, 'output_tokens'),
        subagents: 0,
      },
    });
  }

  /** Adds the activities in order; only the last one becomes the agent's current activity. */
  private addActivities(id: string, activities: readonly Activity[]): void {
    activities.forEach((a, i) => this.opts.office.addActivity(id, a, i === activities.length - 1));
  }
}
