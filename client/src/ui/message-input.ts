// Shared pieces for every place that sends text to an agent (New agent and the message box): slash
// commands from the project, images pasted/attached as files, and the upload step. The UI stays with
// each screen; the behaviour lives here so the two never drift again.
import { tr } from '../../../shared/i18n';
import { h, iconButton, setHidden } from './dom';
import { ICONS } from './icons';

/** Um comando de barra (o nome sem a barra). */
export interface SpawnCommand {
  name: string;
  description?: string;
}

/**
 * O trecho depois da "/" enquanto o texto ainda é só o comando (`/rev`, por exemplo). Devolve null quando não é hora
 * de sugerir: texto sem a barra no começo, ou já com espaço (argumentos digitados).
 */
export function slashQuery(value: string, caret = value.length): string | null {
  const head = value.slice(0, Math.max(0, Math.min(caret, value.length)));
  const m = /^\/([^\s/]*)$/.exec(head);
  return m ? m[1].toLowerCase() : null;
}

/** Comandos que casam com o trecho; os que começam com ele vêm primeiro. */
export function filterCommands(commands: readonly SpawnCommand[], query: string): SpawnCommand[] {
  const q = query.toLowerCase();
  const starts: SpawnCommand[] = [];
  const inside: SpawnCommand[] = [];
  for (const c of commands) {
    const n = c.name.toLowerCase();
    if (n.startsWith(q)) starts.push(c);
    else if (n.includes(q)) inside.push(c);
  }
  return [...starts, ...inside];
}

/** O texto com o comando escolhido e o cursor pronto para os argumentos. */
export function insertCommand(name: string): { value: string; caret: number } {
  const value = `/${name} `;
  return { value, caret: value.length };
}

/** Dados do clipboard de um evento de colar (só o que usamos; deixa a função abaixo testável sem DOM). */
interface ClipboardData {
  items?: ArrayLike<DataTransferItem> | null;
  files?: ArrayLike<File> | null;
}

let pastedCount = 0;

/** Imagem colada sem nome ganha um (o Chrome manda "image.png"; outros navegadores às vezes mandam nada). */
function namePasted(file: File): File {
  if (file.name) return file;
  const ext = (file.type.split('/')[1] || 'png').replace(/[^a-z0-9]/gi, '').toLowerCase() || 'png';
  return new File([file], `colado-${++pastedCount}.${ext}`, { type: file.type || 'image/png' });
}

/**
 * Imagens copiadas (Ctrl/Cmd+V) viram anexos, como colar no terminal. Só imagens: o texto colado segue normal no
 * campo. Lê `items` (eventos de colar) e cai em `files` quando não há items.
 */
export function pastedImages(data: ClipboardData | null | undefined): File[] {
  if (!data) return [];
  const out: File[] = [];
  const items = data.items;
  if (items?.length) {
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (it?.kind === 'file' && it.type.startsWith('image/')) {
        const f = it.getAsFile?.();
        if (f) out.push(namePasted(f));
      }
    }
  }
  if (out.length) return out;
  const files = data.files;
  if (files?.length) {
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      if (f?.type.startsWith('image/')) out.push(namePasted(f));
    }
  }
  return out;
}

export function fileToBase64(file: Blob): Promise<string> {
  return new Promise((ok, fail) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).replace(/^data:[^,]*,/, ''));
    r.onerror = () => fail(new Error(tr('não deu para ler o arquivo')));
    r.readAsDataURL(file);
  });
}

export const MAX_FILES = 8;
export const MAX_FILE_BYTES = 15 * 1024 * 1024;

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
}

/** POST JSON que os dois ecrãs passam (o do "Novo agente" e o da caixa de mensagem). */
export type PostJson = <T>(path: string, body: unknown) => Promise<T>;

/** GET JSON simples, com o erro do servidor como mensagem. */
export async function getJson<T>(path: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, { credentials: 'same-origin', cache: 'no-store' });
  } catch {
    throw new Error(tr('o Habblaud não respondeu'));
  }
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? tr('erro {0}', [res.status]));
  return data;
}

/** POST JSON simples, com o erro do servidor como mensagem. Usado nos anexos dos dois ecrãs. */
export async function postJson<T>(path: string, body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error(tr('o Habblaud não respondeu'));
  }
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? tr('erro {0}', [res.status]));
  return data;
}

/**
 * Envia os anexos, um a um, para `route` e devolve os ids (o servidor grava em ~/.habblaud/attachments e o
 * pedido/mensagem leva os caminhos). `onProgress` recebe (enviados, total).
 */
export async function uploadAttachments(
  files: readonly File[],
  post: PostJson,
  route: string,
  onProgress?: (done: number, total: number) => void,
): Promise<string[]> {
  const ids: string[] = [];
  for (const [i, file] of files.entries()) {
    onProgress?.(i, files.length);
    const r = await post<{ id: string }>(route, { name: file.name, type: file.type, data: await fileToBase64(file) });
    ids.push(r.id);
  }
  onProgress?.(files.length, files.length);
  return ids;
}

// ------------------------------------------------------------------ anexos pendentes

interface PendingFile {
  file: File;
  url?: string;
  el: HTMLElement;
}

export interface AttachmentTrayOptions {
  /** `ul` onde os arquivos aparecem. */
  list: HTMLElement;
  maxFiles?: number;
  maxBytes?: number;
  /** Aviso de limite (o ecrã decide onde mostrar). */
  onNotice?: (text: string) => void;
}

/** Lista de arquivos anexados, com miniatura, nome, tamanho e remover. Usada pelo Novo agente e pela caixa. */
export class AttachmentTray {
  private items: PendingFile[] = [];
  private readonly maxFiles: number;
  private readonly maxBytes: number;

  constructor(private readonly opts: AttachmentTrayOptions) {
    this.maxFiles = opts.maxFiles ?? MAX_FILES;
    this.maxBytes = opts.maxBytes ?? MAX_FILE_BYTES;
  }

  get files(): File[] {
    return this.items.map((i) => i.file);
  }

  get length(): number {
    return this.items.length;
  }

  /** Junta arquivos válidos; avisa (sem lançar) quando passa do limite ou do tamanho. */
  add(files: readonly File[]): void {
    for (const file of files) {
      if (this.items.length >= this.maxFiles) {
        this.opts.onNotice?.(tr('No máximo {0} anexos por pedido.', [this.maxFiles]));
        break;
      }
      if (file.size > this.maxBytes) {
        this.opts.onNotice?.(tr('{0} passa de {1} MB.', [file.name, this.maxBytes / 1024 / 1024]));
        continue;
      }
      if (!file.size) continue;
      const url = file.type.startsWith('image/') ? URL.createObjectURL(file) : undefined;
      const item: PendingFile = { file, url, el: h('li', { class: 'ui-spawn__file' }) };
      const thumb = url
        ? h('img', { class: 'ui-spawn__thumb', attrs: { src: url, alt: '' } })
        : h('span', { class: 'ui-spawn__thumb ui-spawn__thumb--doc', attrs: { 'aria-hidden': 'true' }, text: (file.name.split('.').pop() ?? '').slice(0, 4).toUpperCase() || tr('ARQ') });
      const remove = iconButton(ICONS.close, tr('Tirar {0}', [file.name]), () => this.remove(item), 'ui-icon-btn--sm ui-spawn__file-x');
      item.el.append(
        thumb,
        h('span', { class: 'ui-spawn__file-name', text: file.name, attrs: { title: file.name } }),
        h('span', { class: 'ui-spawn__file-size', text: formatBytes(file.size) }),
        remove,
      );
      this.items.push(item);
      this.opts.list.append(item.el);
    }
  }

  clear(): void {
    for (const item of [...this.items]) this.remove(item);
  }

  private remove(item: PendingFile): void {
    if (item.url) URL.revokeObjectURL(item.url);
    item.el.remove();
    this.items = this.items.filter((f) => f !== item);
  }
}

// ------------------------------------------------------------------ comandos de barra

export interface SlashMenuOptions {
  textarea: HTMLTextAreaElement;
  /** `ul` das sugestões. */
  list: HTMLElement;
  /** Comandos do projeto (pasta). Rejeição = lista vazia. */
  load: (folder: string) => Promise<SpawnCommand[]>;
  /** Pasta do projeto da sessão (undefined = não carrega). */
  folder: () => string | undefined;
  /** Só sugere quando a ferramenta entende comandos (infiniacode). */
  enabled: () => boolean;
}

/**
 * Sugestões de `/comando` para um campo de texto: setas escolhem, Enter/Tab aceitam e Esc fecha. O texto normal
 * continua com o campo (o dono decide o Enter que envia). Reutilizado pelo Novo agente e pela caixa de mensagem.
 */
export class SlashMenu {
  private commands: SpawnCommand[] = [];
  private folder = '';
  private active = 0;
  private loading = false;

  constructor(private readonly opts: SlashMenuOptions) {}

  /** Carrega os comandos da pasta (uma vez por pasta) e redesenha. */
  async load(): Promise<void> {
    const folder = this.opts.enabled() ? this.opts.folder()?.trim() : '';
    if (!folder) {
      this.hide();
      return;
    }
    if (folder === this.folder) {
      this.refresh();
      return;
    }
    if (this.loading && folder === this.folder) return;
    this.folder = folder;
    this.loading = true;
    try {
      this.commands = await this.opts.load(folder);
    } catch {
      this.commands = [];
      this.folder = ''; // tenta de novo na próxima vez
    } finally {
      this.loading = false;
    }
    this.refresh();
  }

  /** Redesenha com o texto atual; some quando não é hora de sugerir. */
  refresh(): void {
    const ta = this.opts.textarea;
    const query = this.opts.enabled() ? slashQuery(ta.value, ta.selectionStart ?? ta.value.length) : null;
    const list = query === null ? [] : filterCommands(this.commands, query);
    if (!list.length) return this.hide();
    if (this.active >= list.length) this.active = 0;
    this.opts.list.replaceChildren(
      ...list.map((c, i) => {
        const on = i === this.active;
        return h(
          'li',
          { role: 'presentation' },
          h(
            'button',
            {
              class: `ui-spawn__command${on ? ' is-on' : ''}`,
              type: 'button',
              role: 'option',
              attrs: { 'aria-selected': String(on) },
              on: { click: () => this.use(c.name) },
            },
            h('span', { class: 'ui-spawn__command-name', text: `/${c.name}` }),
            c.description ? h('span', { class: 'ui-spawn__command-desc', text: c.description }) : null,
          ),
        );
      }),
    );
    setHidden(this.opts.list, false);
  }

  hide(): void {
    this.active = 0;
    this.opts.list.replaceChildren();
    setHidden(this.opts.list, true);
  }

  /** Trata uma tecla quando a lista está aberta. true = consumida (setas/Enter/Tab/Esc). */
  key(e: KeyboardEvent): boolean {
    if (this.opts.list.hidden) return false;
    if (e.metaKey || e.ctrlKey || e.altKey) return false;
    const count = this.opts.list.querySelectorAll('.ui-spawn__command').length;
    if (!count) return false;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      this.active = (this.active + (e.key === 'ArrowDown' ? 1 : count - 1)) % count;
      this.refresh();
      return true;
    }
    if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      e.stopPropagation();
      const ta = this.opts.textarea;
      const query = slashQuery(ta.value, ta.selectionStart ?? ta.value.length);
      const name = query === null ? undefined : filterCommands(this.commands, query)[this.active]?.name;
      if (name) this.use(name);
      return true;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      this.hide();
      return true;
    }
    return false;
  }

  private use(name: string): void {
    const { value, caret } = insertCommand(name);
    this.opts.textarea.value = value;
    this.opts.textarea.setSelectionRange(caret, caret);
    this.opts.textarea.focus();
    this.hide();
  }
}
