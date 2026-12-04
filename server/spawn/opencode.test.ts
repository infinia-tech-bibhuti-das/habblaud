import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createOpencodeControl, parseSlashCommand, prepareOpencodeSpawn } from './opencode';
import { AttachmentStore } from './attachments';

function svc(): string {
  const f = join(mkdtempSync(join(tmpdir(), 'oc-')), 'service.json');
  writeFileSync(f, JSON.stringify({ url: 'http://127.0.0.1:1', password: 'pw' }));
  return f;
}
type Call = { method: string; url: string; body?: unknown };
function fakeFetch(calls: Call[], reply: (c: Call) => [number, unknown]): typeof fetch {
  return (async (url: string, init: RequestInit) => {
    const c = { method: String(init.method), url, body: init.body ? JSON.parse(String(init.body)) : undefined };
    calls.push(c);
    const [status, json] = reply(c);
    return new Response(JSON.stringify(json), { status });
  }) as unknown as typeof fetch;
}

describe('opencode control', () => {
  it('start: creates the session in the folder, then queues the instruction', async () => {
    const calls: Call[] = [];
    const ctl = createOpencodeControl(svc(), { isDir: () => true, fetchImpl: fakeFetch(calls, (c) => (c.url.endsWith('/api/session') ? [200, { data: { id: 'ses_new1' } }] : [200, { data: {} }])) });
    expect(await ctl.start({ folder: '/w/p', prompt: 'fix the login bug' })).toEqual({ ok: true, sessionId: 'ses_new1' });
    expect(calls.map((c) => `${c.method} ${c.url.replace('http://127.0.0.1:1', '')}`)).toEqual(['POST /api/session', 'POST /api/session/ses_new1/prompt']);
    expect(calls[0].body).toEqual({ title: 'fix the login bug', location: { directory: '/w/p' } });
    expect(calls[1].body).toEqual({ text: 'fix the login bug', delivery: 'queue' });
  });
  it('start without an instruction only creates the session', async () => {
    const calls: Call[] = [];
    const ctl = createOpencodeControl(svc(), { isDir: () => true, fetchImpl: fakeFetch(calls, () => [200, { data: { id: 'ses_x' } }]) });
    expect(await ctl.start({ folder: '/w/p', prompt: '' })).toMatchObject({ ok: true });
    expect(calls).toHaveLength(1);
  });
  it('start rejects relative or missing folders', async () => {
    const ctl = createOpencodeControl(svc(), { isDir: () => false, fetchImpl: fakeFetch([], () => [200, {}]) });
    expect(await ctl.start({ folder: 'rel/path' })).toMatchObject({ ok: false, status: 400 });
    expect(await ctl.start({ folder: '/nope' })).toMatchObject({ ok: false, status: 400 });
  });
  it('stop: interrupts, then archives (never deletes)', async () => {
    const calls: Call[] = [];
    const ctl = createOpencodeControl(svc(), { fetchImpl: fakeFetch(calls, () => [200, { data: {} }]) });
    expect(await ctl.stop('ses_abc')).toEqual({ ok: true });
    expect(calls.map((c) => c.method)).toEqual(['POST', 'GET', 'PATCH']);
    expect(calls[2].body).toEqual({ archived: true });
    expect(await ctl.stop('../x')).toMatchObject({ ok: false, status: 400 });
  });

  it('parseSlashCommand: só um comando no começo, com os argumentos ao lado', () => {
    expect(parseSlashCommand('/review main')).toEqual({ name: 'review', text: 'main' });
    expect(parseSlashCommand('/init')).toEqual({ name: 'init', text: '' });
    expect(parseSlashCommand('  /review   ')).toEqual({ name: 'review', text: '' });
    expect(parseSlashCommand('/build-harness make a fleet')).toEqual({ name: 'build-harness', text: 'make a fleet' });
    expect(parseSlashCommand('/usr/bin is broken')).toBeNull();
    expect(parseSlashCommand('fix the /login')).toBeNull();
    expect(parseSlashCommand('/')).toBeNull();
  });

  it('start with "/comando": creates the session, then runs the command with the arguments', async () => {
    const calls: Call[] = [];
    const ctl = createOpencodeControl(svc(), {
      isDir: () => true,
      fetchImpl: fakeFetch(calls, (c) => (c.url.endsWith('/api/session') ? [200, { data: { id: 'ses_new1' } }] : [200, { data: {} }])),
    });
    expect(await ctl.start({ folder: '/w/p', prompt: '/review main' })).toEqual({ ok: true, sessionId: 'ses_new1' });
    expect(calls.map((c) => `${c.method} ${c.url.replace('http://127.0.0.1:1', '')}`)).toEqual(['POST /api/session', 'POST /api/session/ses_new1/command']);
    expect(calls[1].body).toEqual({ name: 'review', text: 'main' });
  });

  it('start: comando desconhecido (404) cai no pedido de texto normal', async () => {
    const calls: Call[] = [];
    const ctl = createOpencodeControl(svc(), {
      isDir: () => true,
      fetchImpl: fakeFetch(calls, (c) => {
        if (c.url.endsWith('/api/session')) return [200, { data: { id: 'ses_x' } }];
        if (c.url.includes('/command')) return [404, { error: 'not found' }];
        return [200, { data: {} }];
      }),
    });
    expect(await ctl.start({ folder: '/w/p', prompt: '/naoexiste oi' })).toEqual({ ok: true, sessionId: 'ses_x' });
    expect(calls.map((c) => `${c.method} ${c.url.replace('http://127.0.0.1:1', '')}`)).toEqual([
      'POST /api/session',
      'POST /api/session/ses_x/command',
      'POST /api/session/ses_x/prompt',
    ]);
    expect(calls[2].body).toEqual({ text: '/naoexiste oi', delivery: 'queue' });
  });

  it('commands: lista os comandos do projeto pela rota do serviço', async () => {
    const calls: Call[] = [];
    const ctl = createOpencodeControl(svc(), {
      fetchImpl: fakeFetch(calls, () => [200, { data: [{ name: 'review', description: 'review changes' }, { name: 'build' }] }]),
    });
    expect(await ctl.commands('/w/p')).toEqual({ ok: true, commands: [{ name: 'review', description: 'review changes' }, { name: 'build' }] });
    expect(calls[0].url.replace('http://127.0.0.1:1', '')).toBe('/api/command?location[directory]=%2Fw%2Fp');
    expect(await ctl.commands('rel')).toMatchObject({ ok: false, status: 400 });
  });
});

describe('infiniacode attachments', () => {
  it('writes the files and puts their paths at the end of the request', () => {
    const store = new AttachmentStore();
    const a = store.put({ name: 'print.png', type: 'image/png', data: Buffer.from('x') });
    const b = store.put({ name: 'nota.txt', type: 'text/plain', data: Buffer.from('y') });
    const ids = [(a as { id: string }).id, (b as { id: string }).id];
    let written: string[] = [];
    const prepared = prepareOpencodeSpawn({ folder: '/w/p', prompt: 'revise', attachments: ids }, store, {
      newId: () => 'pedido1234',
      write: (_id, files) => {
        written = files.map((f) => f.name);
        return ['/h/.habblaud/attachments/p/print.png', '/h/.habblaud/attachments/p/nota.txt'];
      },
    });
    expect(written).toEqual(['print.png', 'nota.txt']);
    expect(prepared).toEqual({
      body: {
        folder: '/w/p',
        attachments: ids,
        prompt: 'revise\n\nAnexos enviados pelo Habblaud (leia antes de começar):\n- /h/.habblaud/attachments/p/print.png\n- /h/.habblaud/attachments/p/nota.txt',
      },
    });
  });
  it('without attachments the body passes through unchanged', () => {
    expect(prepareOpencodeSpawn({ folder: '/w/p' }, undefined)).toEqual({ body: { folder: '/w/p' } });
    expect(prepareOpencodeSpawn({ folder: '/w/p', attachments: [] }, undefined)).toEqual({ body: { folder: '/w/p', attachments: [] } });
  });
  it('without a store or with an unknown id: an error, and the id is consumed', () => {
    expect(prepareOpencodeSpawn({ attachments: ['x'] }, undefined)).toMatchObject({ error: expect.any(String) });
    expect(prepareOpencodeSpawn({ attachments: ['nope'] }, new AttachmentStore())).toMatchObject({ error: expect.any(String) });
  });
});

describe('L1: off-board stops subagents too', () => {
  it('interrupts each child session before archiving the parent', async () => {
    const calls: Call[] = [];
    const ctl = createOpencodeControl(svc(), {
      fetchImpl: fakeFetch(calls, (c) => (c.url.includes('parentID=ses_p') ? [200, { data: [{ id: 'ses_k1' }, { id: 'ses_k2' }] }] : [200, { data: {} }])),
    });
    expect(await ctl.stop('ses_p')).toEqual({ ok: true });
    expect(calls.map((c) => `${c.method} ${c.url.replace('http://127.0.0.1:1', '').split('?')[0]}`)).toEqual([
      'POST /api/session/ses_p/interrupt', 'GET /api/session', 'POST /api/session/ses_k1/interrupt', 'POST /api/session/ses_k2/interrupt', 'PATCH /api/session/ses_p',
    ]);
  });
});
