import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OpencodeSource } from './source';

// A session archived in infiniacode can be reopened and continue running. While it is active it is real work: it must
// stay in the office (and its running children must find their parent there).
describe('archived but running', () => {
  afterEach(() => vi.unstubAllGlobals());

  async function run(): Promise<{ mains: string[]; subs: string[] }> {
    const dir = mkdtempSync(join(tmpdir(), 'oca-'));
    const file = join(dir, 'service.json');
    writeFileSync(file, JSON.stringify({ url: 'http://x', password: 'p' }));
    const now = Date.now();
    const mains: string[] = [];
    const subs: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      const path = url.replace('http://x', '');
      if (path === '/api/session/active') return new Response(JSON.stringify({ data: { ses_parent: {}, ses_child: {} } }));
      if (path.startsWith('/api/session?')) {
        return new Response(
          JSON.stringify({
            data: [
              { id: 'ses_parent', location: { directory: '/w/dealforge' }, time: { created: now, updated: now, archived: now } },
              { id: 'ses_child', parentID: 'ses_parent', location: { directory: '/w/dealforge' }, time: { created: now, updated: now } },
            ],
          }),
        );
      }
      return new Response(JSON.stringify({ data: [] }));
    });
    const inOffice = new Set<string>();
    const office = {
      addMain(o: { id: string }) {
        mains.push(o.id);
        inOffice.add(o.id);
      },
      addSub(o: { id: string }) {
        subs.push(o.id);
        inOffice.add(o.id);
        return true;
      },
      has: (id: string) => inOffice.has(id),
      setStatus() {},
      addActivity() {},
      applyTranscript() {},
      closeMain() {},
      completeSub() {},
    };
    const src = new OpencodeSource({
      accounts: {} as never,
      office: office as never,
      home: dir,
      env: { OPENCODE_SERVICE_FILE: file, HABBLAUD_OPENCODE_MIRROR: join(dir, 'm') },
    });
    await (src as unknown as { poll: (b: boolean) => Promise<void> }).poll(true);
    return { mains, subs };
  }

  it('keeps the active archived parent and attaches its running child', async () => {
    expect(await run()).toEqual({ mains: ['ses_parent'], subs: ['ses_child'] });
  });
});
