// Novo agente (botão na barra do topo): começa uma sessão do Claude Code em segundo plano no Mac, na pasta escolhida e
// com o pedido (POST /api/spawn; server/spawn/spawn.ts). As pastas são os projetos recentes do computador
// (GET /api/spawn/folders: histórico de sessões + salas), para escolher com um toque; "Outra pasta" aceita um caminho
// digitado. O pedido pode levar anexos (POST /api/spawn/attachments, um por arquivo, antes do pedido) e ser ditado
// (ui/dictation.ts, Whisper local no Mac). Pasta que o Claude Code não conhece cai no app (Enter lá).
import { tr } from '../../../shared/i18n';
import type { OfficeSnapshot } from '../../../shared/types';
import type { UiContext } from './context';
import { DictationButton, dictationAvailable, insertDictation } from './dictation';
import { h, iconButton, setHidden, setText } from './dom';
import { ICONS } from './icons';
import { access } from '../net/access';

export const SPAWN_PROMPT_MAX = 8_000;
export const MAX_FILES = 8;
export const MAX_FILE_BYTES = 15 * 1024 * 1024;
const POLL_MS = 700;
/**
 * Quanto a página espera o pedido abrir: mais que o servidor leva para desistir (fila 30 s + `claude --bg` e `open`,
 * 50 s; server/spawn/spawn.ts), para nunca dizer "não confirmou" de algo que ainda vai abrir.
 */
const WAIT_MS = 90_000;
const LAST_FOLDER_KEY = 'habblaud.spawn.folder';

/** Um comando de barra do infiniacode (o nome sem a barra). */
export interface SpawnCommand {
  name: string;
  description?: string;
}

/**
 * O trecho depois da "/" enquanto o pedido ainda é só o comando (`/rev`, por exemplo). Devolve null quando não é hora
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

/** O pedido com o comando escolhido e o cursor pronto para os argumentos. */
export function insertCommand(name: string): { value: string; caret: number } {
  const value = `/${name} `;
  return { value, caret: value.length };
}

interface SpawnInfo {
  id: string;
  status: 'queued' | 'sent' | 'opened' | 'failed';
  error?: string;
  how?: 'cli' | 'app';
  note?: string;
}

export interface FolderOption {
  path: string;
  name: string;
  lastAt: number;
  sessions?: number;
}

/** Pastas das salas, da mais recente para a mais antiga (reserva quando o servidor não manda a lista). */
export function spawnFolders(snap: Pick<OfficeSnapshot, 'rooms' | 'agents'> | null | undefined): string[] {
  if (!snap) return [];
  const last = new Map<string, number>();
  for (const a of snap.agents) last.set(a.roomId, Math.max(last.get(a.roomId) ?? 0, a.lastEventAt ?? 0));
  const paths = [...snap.rooms]
    .filter((r) => /^(\/|[A-Za-z]:[\\/])/.test(r.path ?? ''))
    .sort((a, b) => (last.get(b.id) ?? 0) - (last.get(a.id) ?? 0))
    .map((r) => r.path);
  return [...new Set(paths)];
}

/** Caminho curto para a lista: a pasta pessoal vira "~". */
export function shortPath(path: string): string {
  return path.replace(/^\/(Users|home)\/[^/]+(?=\/|$)/, '~').replace(/^[A-Za-z]:\\Users\\[^\\]+(?=\\|$)/i, '~');
}

/** "agora", "5 min", "3 h", "2 d" (vazio sem horário). */
export function ago(at: number, now = Date.now()): string {
  if (!at) return '';
  const min = Math.max(0, Math.round((now - at) / 60_000));
  if (min < 1) return tr('agora');
  if (min < 60) return `${min} min`;
  const hours = Math.round(min / 60);
  if (hours < 48) return `${hours} h`;
  return `${Math.round(hours / 24)} d`;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
}

function fileToBase64(file: Blob): Promise<string> {
  return new Promise((ok, fail) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).replace(/^data:[^,]*,/, ''));
    r.onerror = () => fail(new Error(tr('não deu para ler o arquivo')));
    r.readAsDataURL(file);
  });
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

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, { credentials: 'same-origin', cache: 'no-store', ...init });
  } catch {
    throw new Error(tr('o Habblaud não respondeu'));
  }
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(body.error ?? tr('erro {0}', [res.status]));
  return body;
}

function readPref(): string {
  try {
    return localStorage.getItem(LAST_FOLDER_KEY) ?? '';
  } catch {
    return '';
  }
}

function writePref(path: string): void {
  try {
    localStorage.setItem(LAST_FOLDER_KEY, path);
  } catch {
    // sem armazenamento: só não lembra
  }
}

interface PendingFile {
  file: File;
  url?: string;
  el: HTMLElement;
}

export class SpawnPanel {
  readonly el: HTMLElement;
  private readonly folderList: HTMLElement;
  private readonly otherBtn: HTMLButtonElement;
  /** Fork: native macOS folder picker (POST /api/opencode/pick-folder). */
  private readonly browseBtn: HTMLButtonElement;
  private readonly folder: HTMLInputElement;
  private readonly prompt: HTMLTextAreaElement;
  private readonly fileInput: HTMLInputElement;
  private readonly fileList: HTMLElement;
  private readonly dictate: DictationButton;
  private readonly submitBtn: HTMLButtonElement;
  private readonly status: HTMLElement;
  private anchor?: HTMLElement;
  private busy = false;
  private folders: FolderOption[] = [];
  private selected = '';
  private typing = false;
  /** Folder chosen by the caller (e.g. a room's On-board button): stays selected and listed. */
  private forced?: string;
  private files: PendingFile[] = [];
  /** Which tool the new agent runs: Claude Code (POST /api/spawn) or infiniacode (POST /api/opencode/spawn). */
  private target: 'claude' | 'infiniacode' = 'claude';
  private readonly targetRow: HTMLElement;
  private readonly targetBtns: Record<'claude' | 'infiniacode', HTMLButtonElement>;
  private readonly hint: HTMLElement;
  private attachBtn!: HTMLButtonElement;
  private readonly claudeHint: HTMLElement;
  /** Comandos de barra do infiniacode: sugestões enquanto o pedido começa com "/". */
  private readonly commandList: HTMLElement;
  private commands: SpawnCommand[] = [];
  private commandsFolder = '';
  private activeCommand = 0;

  constructor(private readonly ctx: UiContext) {
    this.folderList = h('div', { class: 'ui-spawn__folders', role: 'radiogroup', attrs: { 'aria-label': tr('Projetos recentes') } });
    this.otherBtn = h('button', { class: 'ui-spawn__other', type: 'button', on: { click: () => this.showOther(true) } }, tr('+ Outra pasta'));
    this.browseBtn = h('button', { class: 'ui-spawn__other', type: 'button', text: tr('📂 Procurar…'), title: tr('Escolher uma pasta no Finder'), on: { click: () => void this.browse() } });
    this.folder = h('input', {
      class: 'ui-rename__input ui-spawn__path',
      type: 'text',
      hidden: true,
      attrs: { id: 'ui-spawn-folder', placeholder: '/Users/voce/projeto', spellcheck: 'false', autocomplete: 'off', autocapitalize: 'none', 'aria-label': tr('Caminho da pasta') },
    });
    this.prompt = h('textarea', {
      class: 'ui-rename__input ui-spawn__prompt',
      attrs: { id: 'ui-spawn-prompt', rows: 5, maxlength: SPAWN_PROMPT_MAX, placeholder: tr('O que o agente deve fazer (opcional)') },
    });
    this.commandList = h('ul', { class: 'ui-spawn__commands', role: 'listbox', hidden: true, attrs: { 'aria-label': tr('Comandos do infiniacode') } });
    this.fileInput = h('input', { type: 'file', hidden: true, attrs: { multiple: true, 'aria-hidden': 'true', tabindex: '-1' } });
    this.fileInput.addEventListener('change', () => {
      this.addFiles([...(this.fileInput.files ?? [])]);
      this.fileInput.value = '';
    });
    const attachBtn = (this.attachBtn = h('button', { class: 'ui-btn ui-spawn__attach', type: 'button', attrs: { title: tr('Anexar imagens ou arquivos ao pedido') }, on: { click: () => this.fileInput.click() } }));
    const clip = h('span', { attrs: { 'aria-hidden': 'true' } });
    clip.innerHTML = ICONS.attach;
    attachBtn.append(clip, h('span', { text: tr('Anexar') }));
    this.dictate = new DictationButton(
      (t) => {
        const { value, caret } = insertDictation(this.prompt.value, this.prompt.selectionStart ?? this.prompt.value.length, this.prompt.selectionEnd ?? this.prompt.value.length, t.text);
        this.prompt.value = value.slice(0, SPAWN_PROMPT_MAX);
        this.prompt.setSelectionRange(caret, caret);
      },
      (text, error) => this.say(text, error),
    );
    setHidden(this.dictate.el, true);
    this.fileList = h('ul', { class: 'ui-spawn__files', attrs: { 'aria-label': tr('Anexos') } });
    this.submitBtn = h('button', { class: 'ui-btn ui-perm__btn ui-perm__btn--allow ui-spawn__go', type: 'button', on: { click: () => void this.submit() } }, tr('Começar'));
    this.status = h('p', { class: 'ui-rename__hint ui-spawn__status', attrs: { role: 'status', 'aria-live': 'polite' } });
    for (const field of [this.folder, this.prompt] as HTMLElement[]) {
      field.addEventListener('keydown', (e: KeyboardEvent) => {
        e.stopPropagation();
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          void this.submit();
        }
      });
      field.addEventListener('keyup', (e) => e.stopPropagation());
    }
    // Colar uma imagem copiada (Ctrl/Cmd+V) no pedido vira anexo, como colar no terminal; o texto segue normal.
    this.prompt.addEventListener('paste', (e) => this.paste(e));
    // Comandos de barra do infiniacode: "/" no começo do pedido abre as sugestões.
    this.prompt.addEventListener('input', () => {
      this.activeCommand = 0;
      this.renderCommands();
    });
    this.prompt.addEventListener('keydown', (e) => this.onCommandKey(e));
    this.prompt.addEventListener('click', () => this.renderCommands());
    this.prompt.addEventListener('blur', () => setTimeout(() => this.hideCommands(), 120));
    this.folder.addEventListener('input', () => {
      this.selected = this.folder.value.trim();
      this.renderFolders();
    });
    this.folder.addEventListener('change', () => void this.loadCommands(this.folder.value.trim()));
    const pick = (t: 'claude' | 'infiniacode') => () => this.setTarget(t);
    this.targetBtns = {
      claude: h('button', { class: 'ui-btn ui-btn--sm', type: 'button', attrs: { role: 'radio' }, text: 'Claude Code', on: { click: pick('claude') } }),
      infiniacode: h('button', { class: 'ui-btn ui-btn--sm', type: 'button', attrs: { role: 'radio' }, text: 'infiniacode', on: { click: pick('infiniacode') } }),
    };
    this.targetRow = h('div', { class: 'ui-spawn__target', role: 'radiogroup', attrs: { 'aria-label': tr('Ferramenta do agente') } }, this.targetBtns.claude, this.targetBtns.infiniacode);
    const close = iconButton(ICONS.close, tr('Fechar'), () => this.hide(), 'ui-icon-btn--sm');
    this.hint = h('p', { class: 'ui-rename__hint' });
    this.claudeHint = h('p', { class: 'ui-rename__hint', text: tr('Começa na hora uma sessão do Claude Code em segundo plano no computador, na pasta escolhida; as permissões chegam aqui. Pasta que o Claude Code ainda não conhece abre no app do Claude e espera o Enter lá. Anexos vão para ~/.habblaud/attachments e o pedido leva os caminhos.') });
    this.el = h(
      'div',
      { class: 'ui-popover ui-spawn', role: 'dialog', tabIndex: -1, attrs: { 'aria-label': tr('Novo agente'), id: 'ui-spawn', popover: 'auto' } },
      h('div', { class: 'ui-popover__head' }, h('h2', { text: tr('Novo agente') }), close),
      h(
        'div',
        { class: 'ui-set-group ui-spawn__body' },
        this.targetRow,
        h('p', { class: 'ui-spawn__label', attrs: { id: 'ui-spawn-folders-label' }, text: tr('Projeto') }),
        this.folderList,
        h('div', { class: 'ui-spawn__other-row' }, this.otherBtn, this.browseBtn),
        this.folder,
        h('label', { class: 'ui-spawn__label', attrs: { for: 'ui-spawn-prompt' }, text: tr('Pedido') }),
        this.prompt,
        this.commandList,
        h('div', { class: 'ui-spawn__tools' }, this.dictate.el, attachBtn, this.fileInput),
        this.fileList,
        this.hint,
        this.submitBtn,
        this.status,
      ),
    );
    this.el.addEventListener('toggle', () => {
      this.anchor?.setAttribute('aria-expanded', String(this.isOpen));
      if (!this.isOpen) this.dictate.cancel();
    });
  }

  get isOpen(): boolean {
    try {
      return this.el.matches(':popover-open');
    } catch {
      return this.el.classList.contains('is-open');
    }
  }

  /** Claude Code and/or infiniacode, depending on what this page may start (GET /api/access). */
  private setTarget(t: 'claude' | 'infiniacode'): void {
    const a = access();
    if (t === 'claude' && !a.spawn) t = 'infiniacode';
    if (t === 'infiniacode' && !a.opencodeSpawn) t = 'claude';
    this.target = t;
    setHidden(this.targetRow, !(a.spawn && a.opencodeSpawn));
    for (const k of ['claude', 'infiniacode'] as const) {
      this.targetBtns[k].classList.toggle('is-on', k === t);
      this.targetBtns[k].setAttribute('aria-checked', String(k === t));
    }
    if (t === 'infiniacode') setText(this.hint, tr('Começa na hora uma sessão nova do infiniacode na pasta escolhida (no serviço em segundo plano); o funcionário novo entra nessa sala. Abra no infiniacode para assumir. Anexos vão para ~/.habblaud/attachments e o pedido leva os caminhos.'));
    else setText(this.hint, this.claudeHint.textContent ?? '');
    if (t === 'infiniacode') void this.loadCommands((this.typing ? this.folder.value : this.selected).trim());
    else this.hideCommands();
  }

  toggle(anchor: HTMLElement, folder?: string): void {
    this.anchor = anchor;
    if (this.isOpen) return this.hide();
    this.forced = folder;
    if (folder) {
      this.selected = folder;
      this.showOther(false);
    }
    // Always redraw: the room-only filter and the hidden buttons depend on `forced` (the list may not reload).
    this.setFolders(this.folders);
    this.setTarget(this.target);
    // Primeiro com o que o escritório já sabe; a lista do servidor (histórico) chega logo depois.
    if (!this.folders.length) this.setFolders(spawnFolders(this.ctx.store.snapshot).map((path) => ({ path, name: path.split(/[\\/]/).pop() || path, lastAt: 0 })));
    void this.loadFolders();
    void this.loadCommands((this.typing ? this.folder.value : this.selected).trim());
    void this.checkDictation();
    if (!this.busy) setText(this.status, '');
    const r = anchor.getBoundingClientRect();
    this.el.style.top = `${Math.round(r.bottom + 8)}px`;
    this.el.style.right = `${Math.max(8, Math.round(innerWidth - r.right - 4))}px`;
    if (typeof this.el.showPopover === 'function') this.el.showPopover();
    else this.el.classList.add('is-open');
    anchor.setAttribute('aria-expanded', 'true');
    // No celular, focar o campo abriria o teclado por cima da lista de projetos.
    if (!matchMedia('(pointer: coarse)').matches) this.prompt.focus();
  }

  hide(): void {
    this.dictate.cancel();
    this.hideCommands();
    if (typeof this.el.hidePopover === 'function' && this.isOpen) this.el.hidePopover();
    this.el.classList.remove('is-open');
    this.anchor?.setAttribute('aria-expanded', 'false');
  }

  private async loadFolders(): Promise<void> {
    try {
      const r = await api<{ folders: FolderOption[] }>('/api/spawn/folders');
      if (Array.isArray(r.folders) && r.folders.length) this.setFolders(r.folders);
    } catch {
      // fica a lista das salas
    }
  }

  private async checkDictation(): Promise<void> {
    setHidden(this.dictate.el, !(await dictationAvailable()));
  }

  /** Busca os comandos de barra do projeto (só no infiniacode; a página pode abrir sessões). */
  private async loadCommands(folder: string): Promise<void> {
    if (this.target !== 'infiniacode' || !folder || folder === this.commandsFolder) return;
    this.commandsFolder = folder;
    this.commands = [];
    try {
      const r = await api<{ commands: SpawnCommand[] }>(`/api/opencode/commands?folder=${encodeURIComponent(folder)}`);
      this.commands = Array.isArray(r.commands) ? r.commands : [];
    } catch {
      this.commandsFolder = ''; // tenta de novo na próxima vez
    }
    this.renderCommands();
  }

  /** Sugestões de comando enquanto o pedido é só "/trecho"; some com espaço, outra ferramenta ou lista vazia. */
  private renderCommands(): void {
    const query = this.target === 'infiniacode' ? slashQuery(this.prompt.value, this.prompt.selectionStart ?? this.prompt.value.length) : null;
    const list = query === null ? [] : filterCommands(this.commands, query);
    if (!list.length) return this.hideCommands();
    if (this.activeCommand >= list.length) this.activeCommand = 0;
    this.commandList.replaceChildren(
      ...list.map((c, i) => {
        const on = i === this.activeCommand;
        return h(
          'li',
          { role: 'presentation' },
          h(
            'button',
            { class: `ui-spawn__command${on ? ' is-on' : ''}`, type: 'button', role: 'option', attrs: { 'aria-selected': String(on) }, on: { click: () => this.useCommand(c.name) } },
            h('span', { class: 'ui-spawn__command-name', text: `/${c.name}` }),
            c.description ? h('span', { class: 'ui-spawn__command-desc', text: c.description }) : null,
          ),
        );
      }),
    );
    setHidden(this.commandList, false);
  }

  private hideCommands(): void {
    this.activeCommand = 0;
    this.commandList.replaceChildren();
    setHidden(this.commandList, true);
  }

  private useCommand(name: string): void {
    const { value, caret } = insertCommand(name);
    this.prompt.value = value;
    this.prompt.setSelectionRange(caret, caret);
    this.prompt.focus();
    this.hideCommands();
  }

  /** Setas escolhem a sugestão; Enter/Tab aceitam; Esc fecha só a lista. O texto normal segue por Enter livre. */
  private onCommandKey(e: KeyboardEvent): void {
    if (this.commandList.hidden) return;
    const count = this.commandList.querySelectorAll('.ui-spawn__command').length;
    if (!count) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      this.activeCommand = (this.activeCommand + (e.key === 'ArrowDown' ? 1 : count - 1)) % count;
      this.renderCommands();
      return;
    }
    if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      e.stopPropagation();
      const query = slashQuery(this.prompt.value, this.prompt.selectionStart ?? this.prompt.value.length);
      const name = query === null ? undefined : filterCommands(this.commands, query)[this.activeCommand]?.name;
      if (name) this.useCommand(name);
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      this.hideCommands();
    }
  }

  private setFolders(list: FolderOption[]): void {
    if (this.forced && !list.some((f) => f.path === this.forced)) list = [{ path: this.forced, name: this.forced.split(/[\\/]/).pop() || this.forced, lastAt: 0 }, ...list];
    this.folders = list;
    if (!this.selected) {
      const pref = readPref();
      this.selected = list.some((f) => f.path === pref) ? pref : (list[0]?.path ?? '');
    }
    this.renderFolders();
    void this.loadCommands(this.selected);
  }

  private renderFolders(): void {
    const now = Date.now();
    // Opened from a room: only that room's folder (no other projects, no "+ Other folder").
    const shown = this.forced ? this.folders.filter((f) => f.path === this.forced) : this.folders;
    setHidden(this.otherBtn, !!this.forced);
    setHidden(this.browseBtn, !!this.forced || !access().opencodeSpawn);
    const known = this.folders.some((f) => f.path === this.selected);
    this.folderList.replaceChildren(
      ...shown.map((f) => {
        const on = f.path === this.selected && !this.typing;
        const when = ago(f.lastAt, now);
        return h(
          'button',
          {
            class: `ui-spawn__folder${on ? ' is-on' : ''}`,
            type: 'button',
            role: 'radio',
            attrs: { 'aria-checked': String(on), title: f.path },
            on: { click: () => this.pick(f.path) },
          },
          h('span', { class: 'ui-spawn__folder-name', text: f.name }),
          h('span', { class: 'ui-spawn__folder-path', text: shortPath(f.path) }),
          when ? h('span', { class: 'ui-spawn__folder-when', text: when }) : null,
        );
      }),
    );
    if (!this.folders.length) this.showOther(true);
    else if (!known && this.selected && !this.typing) this.showOther(true, this.selected);
  }

  private pick(path: string): void {
    this.selected = path;
    this.typing = false;
    setHidden(this.folder, true);
    this.otherBtn.classList.remove('is-on');
    this.renderFolders();
    void this.loadCommands(path);
  }

  private showOther(on: boolean, value?: string): void {
    this.typing = on;
    setHidden(this.folder, !on);
    this.otherBtn.classList.toggle('is-on', on);
    if (on) {
      if (value !== undefined) this.folder.value = value;
      this.selected = this.folder.value.trim();
      this.folderList.querySelectorAll('.ui-spawn__folder').forEach((b) => {
        b.classList.remove('is-on');
        b.setAttribute('aria-checked', 'false');
      });
      if (value === undefined) this.folder.focus();
    }
  }

  /** Ctrl/Cmd+V no campo do pedido: imagens copiadas viram anexos (o texto colado segue normal). */
  private paste(e: ClipboardEvent): void {
    const files = pastedImages(e.clipboardData);
    if (!files.length) return;
    e.preventDefault();
    this.addFiles(files);
  }

  private addFiles(list: File[]): void {
    for (const file of list) {
      if (this.files.length >= MAX_FILES) {
        this.say(tr('No máximo {0} anexos por pedido.', [MAX_FILES]), true);
        break;
      }
      if (file.size > MAX_FILE_BYTES) {
        this.say(tr('{0} passa de {1} MB.', [file.name, MAX_FILE_BYTES / 1024 / 1024]), true);
        continue;
      }
      if (!file.size) continue;
      const url = file.type.startsWith('image/') ? URL.createObjectURL(file) : undefined;
      const item: PendingFile = { file, url, el: h('li', { class: 'ui-spawn__file' }) };
      const thumb = url ? h('img', { class: 'ui-spawn__thumb', attrs: { src: url, alt: '' } }) : h('span', { class: 'ui-spawn__thumb ui-spawn__thumb--doc', attrs: { 'aria-hidden': 'true' }, text: (file.name.split('.').pop() ?? '').slice(0, 4).toUpperCase() || tr('ARQ') });
      const remove = iconButton(ICONS.close, tr('Tirar {0}', [file.name]), () => this.removeFile(item), 'ui-icon-btn--sm ui-spawn__file-x');
      item.el.append(thumb, h('span', { class: 'ui-spawn__file-name', text: file.name, attrs: { title: file.name } }), h('span', { class: 'ui-spawn__file-size', text: formatBytes(file.size) }), remove);
      this.files.push(item);
      this.fileList.append(item.el);
    }
  }

  private removeFile(item: PendingFile): void {
    if (item.url) URL.revokeObjectURL(item.url);
    item.el.remove();
    this.files = this.files.filter((f) => f !== item);
  }

  private clearFiles(): void {
    for (const f of [...this.files]) this.removeFile(f);
  }

  private say(text: string, error = false): void {
    setText(this.status, text);
    this.status.classList.toggle('is-error', error);
  }

  /** Opens the Finder folder picker on this Mac and selects the chosen folder. */
  private async browse(): Promise<void> {
    this.browseBtn.disabled = true;
    this.say(tr('Escolha a pasta na janela do Finder…'));
    try {
      const r = await api<{ path: string }>('/api/opencode/pick-folder', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      if (!this.folders.some((f) => f.path === r.path)) this.folders = [{ path: r.path, name: r.path.split(/[\\/]/).pop() || r.path, lastAt: 0 }, ...this.folders];
      this.typing = false;
      this.showOther(false);
      this.selected = r.path;
      this.renderFolders();
      this.say('');
    } catch (err) {
      const msg = (err as Error).message;
      this.say(msg === 'cancelled' ? '' : tr('Não abriu o seletor de pastas: {0}', [msg]), msg !== 'cancelled');
    } finally {
      this.browseBtn.disabled = false;
    }
  }

  /** Envia os anexos, um a um, e devolve os ids (a rota muda conforme a ferramenta do agente). */
  private async uploadAttachments(route = '/api/spawn/attachments'): Promise<string[]> {
    const ids: string[] = [];
    for (const [i, f] of this.files.entries()) {
      this.say(this.files.length > 1 ? tr('Enviando anexos ({0} de {1})…', [i + 1, this.files.length]) : tr('Enviando o anexo…'));
      const r = await api<{ id: string }>(route, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: f.file.name, type: f.file.type, data: await fileToBase64(f.file) }),
      });
      ids.push(r.id);
    }
    return ids;
  }

  private async submit(): Promise<void> {
    if (this.busy) return;
    if (this.dictate.busy) return this.say(tr('Espere o ditado terminar.'), true);
    const folder = (this.typing ? this.folder.value : this.selected).trim();
    if (!folder) return this.say(tr('Escolha o projeto.'), true);
    this.busy = true;
    this.submitBtn.disabled = true;
    if (this.target === 'infiniacode') {
      try {
        const ids = await this.uploadAttachments('/api/opencode/attachments');
        this.say(tr('Começando a sessão do infiniacode…'));
        const r = await api<{ sessionId: string }>('/api/opencode/spawn', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ folder, prompt: this.prompt.value, ...(ids.length ? { attachments: ids } : {}) }),
        });
        this.say(tr('Rodando: sessão {0} do infiniacode começou; o funcionário novo entra em instantes.', [r.sessionId]));
        this.prompt.value = '';
        this.clearFiles();
        writePref(folder);
        this.ctx.announce(tr('Agente novo do infiniacode rodando.'));
      } catch (err) {
        this.say(tr('Não começou: {0}', [(err as Error).message]), true);
      } finally {
        this.busy = false;
        this.submitBtn.disabled = false;
      }
      return;
    }
    try {
      const ids = await this.uploadAttachments();
      this.say(tr('Começando no computador…'));
      let info = await api<SpawnInfo>('/api/spawn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ folder, prompt: this.prompt.value, ...(ids.length ? { attachments: ids } : {}) }),
      });
      const end = Date.now() + WAIT_MS;
      while ((info.status === 'queued' || info.status === 'sent') && Date.now() < end) {
        await new Promise((ok) => setTimeout(ok, POLL_MS));
        info = await api<SpawnInfo>(`/api/spawn/${encodeURIComponent(info.id)}`);
      }
      if (info.status === 'opened') {
        const running = info.how === 'cli';
        this.say(
          running
            ? tr('Rodando: a sessão já começou no computador e aparece no escritório em instantes.')
            : info.note
              ? tr('Abri no app do Claude: aperte Enter lá para começar. Não rodou sozinho: {0}.', [info.note])
              : tr('Abri no app do Claude: aperte Enter lá para começar.'),
          !running && !!info.note,
        );
        this.prompt.value = '';
        this.clearFiles();
        writePref(folder);
        this.ctx.announce(running ? tr('Agente novo rodando.') : tr('Agente novo aberto no app do Claude.'));
      } else this.say(info.error ? tr('Não abriu: {0}', [info.error]) : tr('O computador não confirmou a abertura.'), true);
    } catch (err) {
      this.say(tr('Não abriu: {0}', [(err as Error).message]), true);
    } finally {
      this.busy = false;
      this.submitBtn.disabled = false;
    }
  }
}
