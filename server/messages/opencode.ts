// Messages from the office to infiniacode / opencode v2 sessions. No plugin needed: the background service has an
// API for it — POST /api/session/<id>/prompt {text, delivery: "queue"} "durably admits one session input and
// schedules agent-loop execution", i.e. the text is queued like a prompt typed in that session and runs when the
// session is free. The service's URL and password are re-read from service.json on every send (they change when
// the service restarts). Never rejects: failures come back as {ok: false, error}.
import { readFileSync } from 'node:fs';
import { parseSlashCommand } from '../spawn/opencode';

export const SEND_TIMEOUT_MS = 10_000;
/** opencode session ids look like "ses_" + base62. */
export const SESSION_ID = /^ses_[A-Za-z0-9]+$/;
const ERROR_MAX = 300;

export type OpencodeSendResult = { ok: true } | { ok: false; error: string };
export type OpencodeSender = (sessionId: string, text: string) => Promise<OpencodeSendResult>;

export function createOpencodeSender(serviceFile: string, opts: { timeoutMs?: number; fetchImpl?: typeof fetch } = {}): OpencodeSender {
  const doFetch = opts.fetchImpl ?? fetch;
  const timeoutMs = opts.timeoutMs ?? SEND_TIMEOUT_MS;
  return async (sessionId, text) => {
    if (!SESSION_ID.test(sessionId)) return { ok: false, error: 'invalid infiniacode session id' };
    let svc: { url?: string; password?: string };
    try {
      svc = JSON.parse(readFileSync(serviceFile, 'utf8')) as { url?: string; password?: string };
    } catch {
      return { ok: false, error: 'infiniacode service is not running (no service.json)' };
    }
    if (!svc.url || !svc.password) return { ok: false, error: 'infiniacode service.json has no url/password' };
    const call = (path: string, body: unknown) =>
      doFetch(`${svc.url!.replace(/\/$/, '')}${path}`, {
        method: 'POST',
        headers: {
          authorization: 'Basic ' + Buffer.from(`opencode:${svc.password}`).toString('base64'),
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      }).then(async (res) => {
        let detail = '';
        if (!res.ok) {
          try {
            detail = (await res.text()).slice(0, ERROR_MAX);
          } catch {
            /* no body */
          }
        }
        return { ok: res.ok, status: res.status, detail };
      });
    try {
      // A slash command typed in the message box runs the project command, like in the session (fallback: plain text).
      const command = parseSlashCommand(text);
      if (command) {
        const sent = await call(`/api/session/${sessionId}/command`, { name: command.name, text: command.text });
        if (sent.ok) return { ok: true };
        if (sent.status !== 404) {
          return { ok: false, error: `infiniacode refused the command (HTTP ${sent.status})${sent.detail ? `: ${sent.detail}` : ''}`.slice(0, ERROR_MAX) };
        }
      }
      const res = await call(`/api/session/${sessionId}/prompt`, { text, delivery: 'queue' });
      if (res.ok) return { ok: true };
      return { ok: false, error: `infiniacode refused the message (HTTP ${res.status})${res.detail ? `: ${res.detail}` : ''}`.slice(0, ERROR_MAX) };
    } catch (err) {
      const name = (err as Error)?.name;
      return { ok: false, error: name === 'TimeoutError' ? `infiniacode did not answer in ${Math.round(timeoutMs / 1000)} s` : 'could not reach the infiniacode service' };
    }
  };
}
