// Anexos de uma mensagem pelo escritório. O navegador sobe os arquivos em /api/spawn/attachments (o
// mesmo depósito do Novo agente) e manda os ids em POST /api/messages; aqui eles são gravados em
// ~/.habblaud/attachments e os caminhos entram no fim do texto, como no pedido do agente novo.
import { randomUUID } from 'node:crypto';
import { type Attachment, attachmentsRoot, promptWithAttachments, writeAttachments, type AttachmentStore } from '../spawn/attachments';
import { tr } from '../../shared/i18n';

/**
 * Troca os ids de anexo pelos caminhos gravados e põe a lista no fim do texto da mensagem. Sem
 * anexos, devolve o corpo como veio.
 */
export function withMessageAttachments(
  raw: unknown,
  store: AttachmentStore | undefined,
  opts: { root?: string; newId?: () => string } = {},
): { body: unknown } | { error: string; status: number } {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : undefined;
  const ids = r?.attachments;
  if (ids === undefined) return { body: raw };
  if (!Array.isArray(ids) || !ids.length) return { body: raw };
  if (!store) return { error: tr('anexos desligados'), status: 403 };
  const taken = store.take(ids);
  if ('error' in taken) return { error: taken.error, status: 400 };
  try {
    const paths = writeAttachments(opts.root ?? attachmentsRoot(), opts.newId?.() ?? randomUUID(), taken as Attachment[]);
    const text = typeof r?.text === 'string' ? r.text : '';
    return { body: { ...r, text: promptWithAttachments(text, paths) } };
  } catch (err) {
    return { error: tr('não deu para gravar os anexos ({0})', [(err as Error).message]), status: 500 };
  } finally {
    store.release(taken.reduce((n, f) => n + f.data.length, 0));
  }
}
