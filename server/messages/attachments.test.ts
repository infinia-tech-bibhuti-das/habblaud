import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AttachmentStore } from '../spawn/attachments';
import { withMessageAttachments } from './attachments';

function root(): string {
  return mkdtempSync(join(tmpdir(), 'msg-att-'));
}

describe('withMessageAttachments', () => {
  it('grava os anexos e põe os caminhos no fim do texto', () => {
    const store = new AttachmentStore();
    const put = store.put({ name: 'shot.png', type: 'image/png', data: Buffer.from('img') });
    if ('error' in put) throw new Error(put.error);
    const dir = root();
    const r = withMessageAttachments({ agentId: 'acc:1', text: 'look at this', attachments: [put.id] }, store, { root: dir, newId: () => 'abc' });
    if ('error' in r) throw new Error(r.error);
    const body = r.body as { text: string };
    expect(body.text).toContain('look at this');
    expect(body.text).toContain('Anexo enviado pelo Habblaud');
    expect(body.text).toContain(dir);
    const files = readdirSync(join(dir, readdirSync(dir)[0]));
    expect(files).toEqual(['shot.png']);
    expect(readFileSync(join(dir, readdirSync(dir)[0], 'shot.png'), 'utf8')).toBe('img');
  });

  it('sem anexos, devolve o corpo intacto', () => {
    const r = withMessageAttachments({ agentId: 'a', text: 'hi' }, undefined);
    expect(r).toEqual({ body: { agentId: 'a', text: 'hi' } });
  });

  it('recusa quando os anexos estão desligados ou o id expirou', () => {
    const off = withMessageAttachments({ agentId: 'a', text: 'hi', attachments: ['x'] }, undefined);
    expect(off).toMatchObject({ status: 403 });
    const missing = withMessageAttachments({ agentId: 'a', text: 'hi', attachments: ['x'] }, new AttachmentStore());
    expect(missing).toMatchObject({ status: 400 });
  });
});
