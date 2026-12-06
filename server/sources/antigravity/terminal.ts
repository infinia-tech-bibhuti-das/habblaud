// Terminal parser for Antigravity conversations. Antigravity writes a readable step log per conversation at
// ~/.gemini/antigravity/brain/<conversation>/.system_generated/logs/transcript.jsonl: one JSON object per step
// ({step_index, source, type, status, created_at, content?, tool_calls?, model?, input_tokens?, output_tokens?}).
// The source hands this file to the terminal and this parser turns each step into terminal entries. Prompt/result
// text is masked and truncated the same way as the other providers.
import type { TerminalEntry } from '../../../shared/types';
import { maskSecrets, truncate } from '../../../shared/activity';

const TEXT_MAX = 20_000;
const RESULT_MAX = 4_000;
const RESULT_MAX_LINES = 120;
const TITLE_ARG_MAX = 100;

export interface AgToolCall {
  name?: string;
  args?: Record<string, unknown>;
}

export interface AgStep {
  step_index?: number;
  source?: string;
  type?: string;
  status?: string;
  created_at?: string;
  content?: string;
  model?: string;
  input_tokens?: number;
  output_tokens?: number;
  cache_read_tokens?: number;
  tool_calls?: AgToolCall[];
}

/** Antigravity tool name → the Claude Code name whose icon/text describeTool() knows. */
export const AG_TOOL_NAMES: Readonly<Record<string, string>> = {
  run_command: 'Bash',
  read_file: 'Read',
  edit_file: 'Edit',
  write_file: 'Write',
  manage_task: 'Task',
  schedule: 'Schedule',
  grep_search: 'Grep',
  search: 'Grep',
  find_files: 'Glob',
  list_directory: 'LS',
  web_search: 'WebSearch',
  browser: 'WebFetch',
};

export function toolDisplayName(name: string): string {
  return AG_TOOL_NAMES[name] ?? name;
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

/** Epoch ms of a step's `created_at` (ISO string, UTC); 0 when missing. */
export function stepAt(step: AgStep): number {
  const t = Date.parse(step.created_at ?? '');
  return Number.isFinite(t) ? t : 0;
}

/** The user's prompt, without Antigravity's <USER_REQUEST>/<ADDITIONAL_METADATA> wrappers. */
export function antigravityUserText(raw: string): string {
  const m = /<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/i.exec(raw);
  const body = m ? m[1] : raw.split('<ADDITIONAL_METADATA>')[0];
  return body.replace(/<\/?USER_REQUEST>/gi, '').trim();
}

/** Tool result text without the "Created At / Completed At" bookkeeping Antigravity prepends. */
export function antigravityResultText(raw: string): string {
  const lines = raw.split('\n').filter((l) => !/^(?:Created At|Completed At):/i.test(l) && !/^Command output:\s*$/i.test(l));
  return lines.join('\n').trim();
}

function titleArg(name: string, args: Record<string, unknown>): string {
  const arg =
    str(args.CommandLine) ||
    str(args.Path) ||
    str(args.Target) ||
    str(args.TaskId) ||
    str(args.Prompt) ||
    str(args.Query) ||
    str(args.Pattern) ||
    (name === 'schedule' ? str(args.Prompt) : '');
  return truncate(maskSecrets(arg.replace(/\s+/g, ' ').trim()), TITLE_ARG_MAX);
}

function inputText(name: string, args: Record<string, unknown>): string | undefined {
  const body = str(args.CommandLine) || str(args.Content) || str(args.Replacement) || str(args.Prompt);
  const raw = body || (Object.keys(args).length ? JSON.stringify(args, null, 2) : '');
  return raw ? truncate(maskSecrets(raw), 2_000) : undefined;
}

/** Converts one Antigravity step into terminal entries (exported for tests). */
export function antigravityEntries(conversationId: string, step: AgStep): TerminalEntry[] {
  const idx = step.step_index ?? 0;
  const base = `ag:${conversationId}:${idx}`;
  const at = stepAt(step);
  switch (step.type) {
    case 'USER_INPUT': {
      const text = antigravityUserText(step.content ?? '');
      return text ? [{ kind: 'user', id: base, at, text: truncate(maskSecrets(text), TEXT_MAX) }] : [];
    }
    case 'PLANNER_RESPONSE': {
      const calls = step.tool_calls ?? [];
      if (calls.length) {
        const out: TerminalEntry[] = [];
        calls.forEach((c, i) => {
          const raw = c.name || 'tool';
          const tool = toolDisplayName(raw);
          const args = c.args ?? {};
          const arg = titleArg(raw, args);
          const input = inputText(raw, args);
          out.push({ kind: 'tool', id: `${base}:${i}`, at, tool, title: arg ? `${tool}(${arg})` : tool, ...(input ? { input } : {}) });
        });
        return out;
      }
      const text = (step.content ?? '').trim();
      return text ? [{ kind: 'assistant', id: base, at, text: truncate(maskSecrets(text), TEXT_MAX) }] : [];
    }
    case 'GENERIC': {
      const raw = antigravityResultText(step.content ?? '');
      if (!raw) return [];
      const lines = raw.split('\n');
      const truncated = lines.length > RESULT_MAX_LINES || raw.length > RESULT_MAX;
      const text = truncated ? lines.slice(0, RESULT_MAX_LINES).join('\n').slice(0, RESULT_MAX) : raw;
      return [
        {
          kind: 'result',
          id: `${base}:r`,
          at,
          toolUseId: `ag:${conversationId}:${idx - 1}:0`,
          text: maskSecrets(text),
          ...(step.status === 'ERROR' ? { error: true } : {}),
          ...(truncated ? { truncated: true } : {}),
        },
      ];
    }
    case 'SYSTEM_MESSAGE': {
      const raw = (step.content ?? '').replace(/<\/?SYSTEM_MESSAGE>/gi, '').trim();
      const first = raw.split('\n').find((l) => l.trim()) ?? '';
      return first ? [{ kind: 'system', id: base, at, text: truncate(first, 200), level: 'info' }] : [];
    }
    default:
      return [];
  }
}

/** Parser for a conversation's transcript.jsonl (the conversation id prefixes every entry id). */
export function createAntigravityTerminalParser(conversationId: string) {
  return {
    push(line: string): TerminalEntry[] {
      try {
        return antigravityEntries(conversationId, JSON.parse(line) as AgStep);
      } catch {
        return [];
      }
    },
  };
}
