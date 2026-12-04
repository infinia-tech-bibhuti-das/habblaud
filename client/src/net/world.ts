// Habblaud World no navegador: o cliente das rotas locais /api/world/* (o servidor local do Habblaud fala com o
// servidor do mundo; o token do dispositivo nunca chega ao navegador). Erros chegam como `{error: {code}}`; a
// interface traduz o código (ui/world/world-model.ts) e nunca mostra o `message` do servidor.
//
// Fase 2 (prédio no mundo): `building` em meta.world e no status, GET /api/world/last-uplink (a última remessa, para
// "Ver o que foi enviado"), POST /api/world/pause, /resume e /leave e PUT /api/world/theme. Os tipos do prédio vêm
// de shared/world/api.ts (os mesmos do servidor local). Fase 3: POST /api/world/join ("Voltar ao mundo") e
// `meta.world.scene` (o botão Mundo); a cena fala com o servidor local por net/world-stream.ts. Fase 5 (social leve):
// likes do dia, batidas na porta e o "Enquanto você estava fora" no prédio, os bloqueados no status, "Avisar quando
// baterem na porta" (`knocks`) na visibilidade e POST /api/world/summary/seen e /unblock. Fase 6: excluir a conta
// (POST /api/world/delete-account e /confirm), baixar os dados (GET /api/world/export), o aviso de inatividade na
// visibilidade, o id da conta no status e o selo "não verificado" do prédio.
import type { AppearanceParts } from '../../../shared/appearance';
import type { Locale } from '../../../shared/i18n';
import type { OfficeSnapshot } from '../../../shared/types';
import {
  isWorldThemeChoice,
  WORLD_KNOWN_ERROR_CODES,
  WORLD_THEME_CHOICES,
  type WorldBlockedPlayer,
  type WorldBuildingMeta,
  type WorldBuildingStatus,
  type WorldBuildingStop,
  type WorldKnownErrorCode,
  type WorldLastUplink,
  type WorldThemeChoice,
  type WorldUplinkAck,
} from '../../../shared/world/api';
import type { TraitId } from '../../../shared/world/traits';
import type { IntroId } from '../../../shared/world/intro';
import { parsePlayerName, playerNameKey } from '../../../shared/world/names-rules';
import { GOODBYE_REASONS, UPLINK_ACK_ERRORS, type AwaySummary, type UplinkAckError, type WorldUplink } from '../../../shared/world/protocol';
import { parseAwaySummary, summaryHasNews } from '../../../shared/world/scene';
import { seasonalThemeFor } from '../world/api';
import { emailLooksValid, passwordProblem, traitsValid, DEFAULT_VISIBILITY } from '../ui/world/world-model';

export type WorldServerState = 'off' | 'logged_out' | 'waiting' | 'approved';
export type WorldAccess = 'waiting' | 'approved';

// Os tipos do prédio são os do servidor local (shared/world/api.ts); a interface os importa daqui.
export { WORLD_THEME_CHOICES };
export type { WorldBlockedPlayer, WorldBuildingMeta, WorldBuildingStatus, WorldBuildingStop, WorldLastUplink, WorldThemeChoice, WorldUplinkAck } from '../../../shared/world/api';

/** OfficeSnapshot.meta.world: o que a interface precisa para decidir se o World aparece (e o prédio, na Fase 2). */
export type WorldMeta = NonNullable<OfficeSnapshot['meta']['world']>;

export interface WorldVisibility {
  mode: 'live' | 'discreet';
  closed: boolean;
  hideCountry: boolean;
  tokensVisible: boolean;
  leaderboard: boolean;
  compactions: boolean;
  /** Aviso por e-mail antes de retirar o prédio por inatividade; ausente = o padrão da conta (ligado). */
  notifyInactivity?: boolean;
  /** Avisar quando baterem na porta do prédio (Fase 5, opt-in). */
  knocks: boolean;
}

export interface WorldPlayer {
  name: string;
  look: 'f' | 'm';
  parts: AppearanceParts;
  traits: TraitId[];
  intro: IntroId;
  /** ISO-2 visto pelo servidor na última conexão; ausente se escondido ou desconhecido. */
  country?: string;
  visibility: WorldVisibility;
  updatedAt?: number | string;
  /** A moderação trocou o nome à força (o nome vem "???"): falta escolher um novo, que entra sem esperar 30 dias. */
  mustRename?: true;
}

export interface WorldDevice {
  id: string;
  /** "Dispositivo N" (o servidor nunca usa o nome do computador). */
  label: string;
  createdAt?: number | string;
  lastSeenAt?: number | string;
  current: boolean;
}

/** GET /api/world/status. */
export interface WorldStatus {
  available: boolean;
  configured: boolean;
  state: WorldServerState;
  /**
   * `id`: o id da conta no mundo, quando o servidor local já sabe (vai no assunto do recurso por e-mail).
   * `reservedName`: o nome de jogador escolhido no cadastro, reservado enquanto o personagem não existe.
   */
  account?: { emailMasked: string; access: WorldAccess; id?: string; reservedName?: string };
  player?: WorldPlayer;
  devices?: WorldDevice[];
  /** Último erro da conexão com o mundo (código), se houver. */
  lastError?: string;
  /** O prédio (conta aprovada): conexão, pausa, contagens, a resposta à última remessa e por que parou. */
  building?: WorldBuildingStatus;
  /** Tema guardado para o prédio (PUT /api/world/theme); ausente = 'auto'. */
  theme?: WorldThemeChoice;
  /** Quem a conta bloqueou (Fase 5): Configurações › Habblaud World › Bloqueados. */
  blocked?: WorldBlockedPlayer[];
}

export interface WorldCharacterInput {
  /** Ausente ao criar com o nome reservado no cadastro (o servidor usa a reserva) e, ao editar, mantém o nome. */
  name?: string;
  look: 'f' | 'm';
  parts: AppearanceParts;
  traits: TraitId[];
  intro: IntroId;
}

/**
 * Códigos que a interface traduz: os do servidor do mundo e os do servidor local (shared/world/), mais dois só dela:
 * `offline` (o Habblaud local não respondeu) e `forbidden` (403 sem código: a guarda de origem recusou a página).
 */
export const WORLD_UI_ERROR_CODES = [...WORLD_KNOWN_ERROR_CODES, 'offline', 'forbidden'] as const;
export type WorldErrorCode = WorldKnownErrorCode | 'offline' | 'forbidden';

export type WorldResult<T = null> = { ok: true; data: T } | { ok: false; code: WorldErrorCode; status: number };

export interface WorldClient {
  /** `refresh`: o servidor local relê /v1/me antes de responder (a lista de bloqueados, por exemplo). */
  status(refresh?: boolean): Promise<WorldResult<WorldStatus>>;
  /** `name`: o nome de jogador, reservado na lista de espera (422 name_invalid | name_blocked, 409 name_taken). */
  register(body: { email: string; password: string; name: string; locale: Locale }): Promise<WorldResult>;
  verify(body: { email: string; code: string }): Promise<WorldResult>;
  login(body: { email: string; password: string }): Promise<WorldResult>;
  logout(): Promise<WorldResult>;
  resend(body: { email: string }): Promise<WorldResult>;
  forgotPassword(body: { email: string }): Promise<WorldResult>;
  resetPassword(body: { email: string; code: string; password: string }): Promise<WorldResult>;
  saveCharacter(body: WorldCharacterInput): Promise<WorldResult>;
  saveVisibility(body: WorldVisibility): Promise<WorldResult>;
  devices(): Promise<WorldResult<WorldDevice[]>>;
  revokeDevice(id: string): Promise<WorldResult>;
  /** A última remessa; `null` = nada saiu deste computador ainda. */
  lastUplink(): Promise<WorldResult<WorldLastUplink | null>>;
  /** Para o envio na hora (antes da resposta; a conexão só fica para a cena Mundo aberta): o prédio apaga. */
  pause(): Promise<WorldResult<{ paused: boolean }>>;
  /** Volta a enviar: o prédio acende de novo. */
  resume(): Promise<WorldResult<{ paused: boolean }>>;
  /** "Voltar ao mundo" depois de sair: o servidor do mundo aceita a volta e o prédio novo nasce em outro lote. */
  join(): Promise<WorldResult>;
  /** "Sair do mundo": o servidor local para o envio e o servidor do mundo retira o prédio antes da resposta. */
  leave(): Promise<WorldResult>;
  /** O tema escolhido em Aparência também vale para o prédio. */
  setTheme(theme: WorldThemeChoice): Promise<WorldResult>;
  /** "Excluir conta", primeira etapa: o código de confirmação vai ao e-mail da conta. */
  requestAccountDeletion(): Promise<WorldResult>;
  /** "Excluir conta" com o código: a conta sai do mundo e este computador sai da conta. */
  confirmAccountDeletion(body: { code: string }): Promise<WorldResult>;
  /** "Baixar meus dados": o JSON da conta, já formatado para salvar (uma vez por dia). */
  exportData(): Promise<WorldResult<string>>;
  /** O dono viu o "Enquanto você estava fora" (Fase 5). */
  summarySeen(): Promise<WorldResult>;
  /** Desbloqueia um jogador (Fase 5; precisa da conexão com o mundo). */
  unblock(playerId: string): Promise<WorldResult>;
}

// ------------------------------------------------------------------ leitura defensiva

const STATES: readonly WorldServerState[] = ['off', 'logged_out', 'waiting', 'approved'];

/** `meta.world` do snapshot, conferido (servidor antigo ou corpo torto: undefined = nada do World). */
export function readWorldMeta(snap: OfficeSnapshot | null | undefined): WorldMeta | undefined {
  const w = snap?.meta.world as Partial<WorldMeta> | undefined;
  if (!w || typeof w !== 'object' || typeof w.enabled !== 'boolean') return undefined;
  const state = STATES.includes(w.state as WorldServerState) ? (w.state as WorldServerState) : 'off';
  const out: WorldMeta = { enabled: w.enabled, configured: w.configured === true, state };
  const building = parseBuildingMeta(w.building);
  if (building) out.building = building;
  if (isObject(w.scene) && typeof w.scene.available === 'boolean') out.scene = { available: w.scene.available };
  return out;
}

function isObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function count(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
}

function epochMs(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : undefined;
}

/** Motivo de recusa conhecido; um código de uma versão mais nova do servidor vira `internal` (como no servidor local). */
function ackError(v: unknown): UplinkAckError {
  return typeof v === 'string' && (UPLINK_ACK_ERRORS as readonly string[]).includes(v) ? (v as UplinkAckError) : 'internal';
}

/** `{ok, error?}` do `lastAck` do status. */
function parseAckState(v: unknown): { ok: boolean; error?: UplinkAckError } | undefined {
  if (!isObject(v) || typeof v.ok !== 'boolean') return undefined;
  return v.ok ? { ok: true } : { ok: false, error: ackError(v.error) };
}

/** O `ack` da última remessa: aceita (com os bytes que o mundo contou) ou recusada; sem horário, fora do formato. */
function parseUplinkAck(v: unknown): WorldUplinkAck | undefined {
  const state = parseAckState(v);
  const at = isObject(v) ? epochMs(v.at) : undefined;
  if (!state || !at) return undefined;
  const ack: WorldUplinkAck = { ...state, at };
  if (state.ok && isObject(v) && typeof v.bytes === 'number' && Number.isFinite(v.bytes) && v.bytes >= 0) ack.bytes = Math.floor(v.bytes);
  return ack;
}

/** Motivos com que o prédio para (o `deploy` só reconecta e nunca chega aqui). */
const STOPS = GOODBYE_REASONS.filter((r): r is WorldBuildingStop => r !== 'deploy');

/** `building` de meta.world, conferido (corpo torto: sem prédio). A parada vem só como sim/não. */
export function parseBuildingMeta(v: unknown): WorldBuildingMeta | undefined {
  if (!isObject(v)) return undefined;
  const b: WorldBuildingMeta = { connected: v.connected === true, paused: v.paused === true, floors: count(v.floors), agents: count(v.agents) };
  const at = epochMs(v.lastUplinkAt);
  if (at) b.lastUplinkAt = at;
  if (v.left === true) b.left = true;
  if (v.stopped === true) b.stopped = true;
  if (typeof v.visitors === 'number' && Number.isInteger(v.visitors) && v.visitors >= 0) b.visitors = Math.min(v.visitors, 999);
  // Fase 5: likes do dia, batidas desde que o Habblaud abriu e se há um resumo não visto.
  if (typeof v.likesToday === 'number' && Number.isInteger(v.likesToday) && v.likesToday >= 0) b.likesToday = v.likesToday;
  if (count(v.knocks) > 0) b.knocks = count(v.knocks);
  if (v.awaySummary === true) b.awaySummary = true;
  return b;
}

/** `building` do status, conferido (corpo torto: sem prédio): com a resposta à última remessa e o motivo da parada. */
export function parseBuilding(v: unknown): WorldBuildingStatus | undefined {
  const meta = parseBuildingMeta(v);
  if (!meta || !isObject(v)) return undefined;
  const { stopped: _stopped, ...b } = meta;
  const st: WorldBuildingStatus = b;
  const ack = parseAckState(v.lastAck);
  if (ack) st.lastAck = ack;
  if ((STOPS as readonly unknown[]).includes(v.stopped)) st.stopped = v.stopped as WorldBuildingStop;
  if (v.unverified === true) st.unverified = true;
  const summary = parseAwaySummary(v.summary);
  if (summary && summaryHasNews(summary)) st.summary = summary;
  if (typeof v.code === 'string' && /^HB-[2-9A-HJKMNP-TV-Z]{4}$/.test(v.code)) st.code = v.code;
  return st;
}

/** `blocked` do status: `[{id, name}]` (o que está torto fica de fora). */
export function parseBlockedList(v: unknown): WorldBlockedPlayer[] | undefined {
  if (!Array.isArray(v)) return undefined;
  return v.filter((p): p is WorldBlockedPlayer => isObject(p) && typeof p.id === 'string' && !!p.id && typeof p.name === 'string').map((p) => ({ id: p.id, name: p.name }));
}

/** O prédio do snapshot como o cartão usa antes do primeiro status (o motivo de uma parada só vem no status). */
export function buildingFromMeta(m: WorldBuildingMeta | undefined): WorldBuildingStatus | undefined {
  if (!m) return undefined;
  const { stopped: _stopped, ...b } = m;
  return b;
}

/**
 * Corpo do GET /api/world/last-uplink: `{}` (nada saiu ainda) vira null; fora do formato, undefined. O `uplink` passa
 * como veio: a tela mostra exatamente o que o servidor local guardou.
 */
export function parseLastUplink(v: unknown): WorldLastUplink | null | undefined {
  if (!isObject(v)) return undefined;
  if (v.at === undefined && v.uplink === undefined) return null;
  const at = epochMs(v.at);
  if (!at || typeof v.bytes !== 'number' || !Number.isFinite(v.bytes) || !isObject(v.uplink)) return undefined;
  const out: WorldLastUplink = { at, bytes: Math.max(0, Math.floor(v.bytes)), uplink: v.uplink as unknown as WorldUplink };
  const ack = parseUplinkAck(v.ack);
  if (ack) out.ack = ack;
  return out;
}

function parseDevices(v: unknown): WorldDevice[] | null {
  const list = Array.isArray(v) ? v : isObject(v) && Array.isArray(v.devices) ? v.devices : null;
  if (!list) return null;
  return list.filter((d): d is WorldDevice => isObject(d) && typeof d.id === 'string' && typeof d.label === 'string').map((d) => ({ ...d, current: d.current === true }));
}

/** Corpo do GET /api/world/status conferido; null se não for o formato do contrato. */
export function parseWorldStatus(v: unknown): WorldStatus | null {
  if (!isObject(v) || !STATES.includes(v.state as WorldServerState)) return null;
  const out: WorldStatus = { available: v.available !== false, configured: v.configured === true, state: v.state as WorldServerState };
  const acc = v.account;
  if (isObject(acc) && typeof acc.emailMasked === 'string') {
    out.account = { emailMasked: acc.emailMasked, access: acc.access === 'approved' ? 'approved' : 'waiting' };
    if (typeof acc.id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(acc.id)) out.account.id = acc.id;
    if (typeof acc.reservedName === 'string' && acc.reservedName && acc.reservedName.length <= 64) out.account.reservedName = acc.reservedName;
  }
  const p = v.player;
  if (isObject(p) && typeof p.name === 'string' && isObject(p.parts) && Array.isArray(p.traits)) {
    out.player = {
      ...(p as unknown as WorldPlayer),
      look: p.look === 'm' ? 'm' : 'f',
      visibility: { ...DEFAULT_VISIBILITY, ...(isObject(p.visibility) ? (p.visibility as Partial<WorldVisibility>) : {}) },
    };
    if (p.mustRename !== true) delete out.player.mustRename;
  }
  const devices = v.devices === undefined ? null : parseDevices(v.devices);
  if (devices) out.devices = devices;
  if (typeof v.lastError === 'string' && v.lastError) out.lastError = v.lastError;
  const building = parseBuilding(v.building);
  if (building) out.building = building;
  if (isWorldThemeChoice(v.theme)) out.theme = v.theme;
  const blocked = parseBlockedList(v.blocked);
  if (blocked) out.blocked = blocked;
  return out;
}

/** Código do erro: `{error: {code}}` do contrato; senão pelo status HTTP (guarda, rota desligada...). */
export function worldErrorCode(status: number, body: unknown): WorldErrorCode {
  const err = isObject(body) ? body.error : undefined;
  const code = isObject(err) ? err.code : undefined;
  if (typeof code === 'string' && (WORLD_UI_ERROR_CODES as readonly string[]).includes(code)) return code as WorldErrorCode;
  if (status === 404) return 'not_configured';
  if (status === 429) return 'rate_limited';
  if (status === 403) return 'forbidden';
  return 'unknown';
}

// ------------------------------------------------------------------ cliente HTTP

/** Prazo de cada pedido: o cadastro resolve o desafio anti-robô e calcula o hash da senha antes de responder. */
export const WORLD_TIMEOUT_MS = 45_000;

export class HttpWorldApi implements WorldClient {
  constructor(
    // Arrow: o fetch do navegador recusa ser chamado como método de outro objeto ("Illegal invocation").
    private readonly fetchImpl: typeof fetch = (input, init) => fetch(input, init),
    private readonly base = '/api/world',
  ) {}

  private async call<T>(method: 'GET' | 'POST' | 'PUT', path: string, body?: object): Promise<WorldResult<T>> {
    const init: RequestInit = { method, credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(WORLD_TIMEOUT_MS) };
    // A guarda do servidor só aceita POST/PUT com corpo JSON (mesmo vazio).
    if (method !== 'GET') Object.assign(init, { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) });
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.base}${path}`, init);
    } catch {
      return { ok: false, code: 'offline', status: 0 };
    }
    let data: unknown = null;
    try {
      const text = await res.text();
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    if (res.ok) return { ok: true, data: data as T };
    return { ok: false, code: worldErrorCode(res.status, data), status: res.status };
  }

  private async done(p: Promise<WorldResult<unknown>>): Promise<WorldResult> {
    const r = await p;
    return r.ok ? { ok: true, data: null } : r;
  }

  async status(refresh = false): Promise<WorldResult<WorldStatus>> {
    const r = await this.call<unknown>('GET', refresh ? '/status?refresh=1' : '/status');
    if (!r.ok) return r;
    const s = parseWorldStatus(r.data);
    return s ? { ok: true, data: s } : { ok: false, code: 'unknown', status: 200 };
  }

  register(body: { email: string; password: string; name: string; locale: Locale }) {
    return this.done(this.call('POST', '/register', body));
  }
  verify(body: { email: string; code: string }) {
    return this.done(this.call('POST', '/verify', body));
  }
  login(body: { email: string; password: string }) {
    return this.done(this.call('POST', '/login', body));
  }
  logout() {
    return this.done(this.call('POST', '/logout'));
  }
  resend(body: { email: string }) {
    return this.done(this.call('POST', '/resend', body));
  }
  forgotPassword(body: { email: string }) {
    return this.done(this.call('POST', '/password/forgot', body));
  }
  resetPassword(body: { email: string; code: string; password: string }) {
    return this.done(this.call('POST', '/password/reset', body));
  }
  saveCharacter(body: WorldCharacterInput) {
    return this.done(this.call('PUT', '/character', body));
  }
  saveVisibility(body: WorldVisibility) {
    return this.done(this.call('PUT', '/visibility', body));
  }
  async devices(): Promise<WorldResult<WorldDevice[]>> {
    const r = await this.call<unknown>('GET', '/devices');
    if (!r.ok) return r;
    const list = parseDevices(r.data);
    return list ? { ok: true, data: list } : { ok: false, code: 'unknown', status: 200 };
  }
  revokeDevice(id: string) {
    return this.done(this.call('POST', `/devices/${encodeURIComponent(id)}/revoke`));
  }
  async lastUplink(): Promise<WorldResult<WorldLastUplink | null>> {
    const r = await this.call<unknown>('GET', '/last-uplink');
    if (!r.ok) return r;
    const last = parseLastUplink(r.data);
    return last === undefined ? { ok: false, code: 'unknown', status: 200 } : { ok: true, data: last };
  }
  pause() {
    return this.paused('/pause', true);
  }
  resume() {
    return this.paused('/resume', false);
  }
  leave() {
    return this.done(this.call('POST', '/leave'));
  }
  join() {
    return this.done(this.call('POST', '/join'));
  }
  setTheme(theme: WorldThemeChoice) {
    return this.done(this.call('PUT', '/theme', { theme }));
  }
  requestAccountDeletion() {
    return this.done(this.call('POST', '/delete-account'));
  }
  confirmAccountDeletion(body: { code: string }) {
    return this.done(this.call('POST', '/delete-account/confirm', body));
  }
  async exportData(): Promise<WorldResult<string>> {
    const r = await this.call<unknown>('GET', '/export');
    if (!r.ok) return r;
    return isObject(r.data) ? { ok: true, data: `${JSON.stringify(r.data, null, 2)}\n` } : { ok: false, code: 'unknown', status: 200 };
  }
  summarySeen() {
    return this.done(this.call('POST', '/summary/seen'));
  }
  unblock(playerId: string) {
    return this.done(this.call('POST', '/unblock', { playerId }));
  }

  /** POST /pause e /resume → WorldStatus; vale o `building.paused` dele (sem o campo: o que foi pedido). */
  private async paused(path: string, expected: boolean): Promise<WorldResult<{ paused: boolean }>> {
    const r = await this.call<unknown>('POST', path);
    if (!r.ok) return r;
    const b = isObject(r.data) ? r.data.building : undefined;
    return { ok: true, data: { paused: isObject(b) && typeof b.paused === 'boolean' ? b.paused : expected } };
  }
}

// ------------------------------------------------------------------ de onde vêm os dados

export interface WorldSource {
  /** null = nada do World nesta página. */
  readonly client: WorldClient | null;
  /** O `meta.world` em vigor. */
  meta(): WorldMeta | undefined;
  /** Avisa quando o estado muda fora dos snapshots. */
  onChange?(cb: () => void): () => void;
}

/**
 * O World desta página: as rotas locais e o `meta.world` do snapshot ao vivo.
 */
export function worldSource(store: { readonly liveSnapshot: OfficeSnapshot | null }): WorldSource {
  return { client: new HttpWorldApi(), meta: () => readWorldMeta(store.liveSnapshot) };
}
