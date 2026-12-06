// Antigravity conversations in Habblaud's history (recent conversations, open or closed, and their terminal),
// backed by the readable transcripts under ~/.gemini/antigravity/brain/<conversation>/.system_generated/logs/.
// One "account": Antigravity.
import { closeSync, existsSync, openSync, readdirSync, readSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { RecentSession } from '../../../shared/types';
import type { HistoryProvider, HistoryResolveResult } from '../source';
import { type AgStep, antigravityUserText, createAntigravityTerminalParser } from './terminal';

const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEAD_BYTES = 64 * 1024;

export interface AntigravityHistoryOptions {
  /** Antigravity data root (~/.gemini/antigravity). */
  root: string;
  /** The Antigravity account id (as registered by the source). */
  account: () => string | undefined;
  /** The open main agent of a conversation, if it is in the office. */
  openAgentOf: (account: string, sessionId: string) => string | undefined;
}

function transcriptPath(root: string, conversationId: string): string {
  return join(root, 'brain', conversationId, '.system_generated', 'logs', 'transcript.jsonl');
}

/** Title (first prompt) and first timestamp, from the head of a transcript. */
function head(path: string): { title?: string; firstAt?: number } {
  const buf = Buffer.alloc(HEAD_BYTES);
  const fd = openSync(path, 'r');
  let n = 0;
  try {
    n = readSync(fd, buf, 0, HEAD_BYTES, 0);
  } finally {
    closeSync(fd);
  }
  let title: string | undefined;
  let firstAt: number | undefined;
  for (const line of buf.subarray(0, n).toString('utf8').split('\n')) {
    try {
      const step = JSON.parse(line) as AgStep;
      if (!firstAt && step.created_at) {
        const t = Date.parse(step.created_at);
        if (Number.isFinite(t)) firstAt = t;
      }
      if (!title && step.type === 'USER_INPUT') {
        const text = antigravityUserText(step.content ?? '').split('\n').find((l) => l.trim());
        if (text) title = text.trim().slice(0, 120);
      }
      if (title && firstAt) break;
    } catch {
      /* partial last line */
    }
  }
  return { title, firstAt };
}

export class AntigravityHistory implements HistoryProvider {
  readonly provider = 'antigravity' as const;

  constructor(private readonly opts: AntigravityHistoryOptions) {}

  hasAccount(account: string): boolean {
    return account === this.opts.account();
  }

  async list(): Promise<RecentSession[]> {
    const account = this.opts.account();
    const brain = join(this.opts.root, 'brain');
    if (!account || !existsSync(brain)) return [];
    const out: RecentSession[] = [];
    for (const conversationId of readdirSync(brain)) {
      if (!SESSION_ID.test(conversationId)) continue;
      const path = transcriptPath(this.opts.root, conversationId);
      try {
        const st = statSync(path);
        const { title, firstAt } = head(path);
        const agentId = this.opts.openAgentOf(account, conversationId);
        out.push({
          account,
          provider: 'antigravity',
          sessionId: conversationId,
          projectDir: 'Antigravity',
          title,
          firstAt,
          lastAt: st.mtimeMs,
          size: st.size,
          open: !!agentId,
          ...(agentId ? { agentId } : {}),
        });
      } catch {
        /* no transcript / removed while listing */
      }
    }
    return out.sort((a, b) => b.lastAt - a.lastAt);
  }

  resolve(account: string, sessionId: string): HistoryResolveResult {
    if (!SESSION_ID.test(sessionId)) return { status: 400, error: 'invalid Antigravity conversation id' };
    if (account !== this.opts.account()) return { status: 404, error: 'unknown account' };
    const path = transcriptPath(this.opts.root, sessionId);
    if (!existsSync(path)) return { status: 404, error: 'no transcript for this Antigravity conversation' };
    return { path, createParser: () => createAntigravityTerminalParser(sessionId) };
  }
}
