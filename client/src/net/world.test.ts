import { describe, expect, it } from 'vitest';
import type { OfficeSnapshot } from '../../../shared/types';
import { fullParts, draftAppearance } from '../ui/world/world-model';
import {
  buildingFromMeta,
  HttpWorldApi,
  parseBuilding,
  parseLastUplink,
  parseWorldStatus,
  readWorldMeta,
  worldErrorCode,
  type WorldCharacterInput,
} from './world';

type Call = { url: string; init?: RequestInit };

function recorder(status: number, body: unknown) {
  const calls: Call[] = [];
  const fetchImpl = ((url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const text = body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body);
    return Promise.resolve(new Response(text, { status }));
  }) as unknown as typeof fetch;
  return { calls, api: new HttpWorldApi(fetchImpl) };
}

const snap = (world: unknown): OfficeSnapshot => ({ meta: { world } }) as unknown as OfficeSnapshot;

const CHARACTER: WorldCharacterInput = {
  name: 'Pixel Dev',
  look: 'f',
  parts: fullParts(draftAppearance('f')),
  traits: ['cafeina', 'games'],
  intro: 'coffee',
};

describe('HttpWorldApi', () => {
  it('cada ação vai para a rota do contrato, com JSON (mesmo vazio) nos POST/PUT', async () => {
    const { calls, api } = recorder(202, {});
    await api.register({ email: 'a@b.co', password: 'x'.repeat(12), name: 'Ana Pixel', locale: 'pt-BR' });
    await api.verify({ email: 'a@b.co', code: '123456' });
    await api.login({ email: 'a@b.co', password: 'x'.repeat(12) });
    await api.logout();
    await api.resend({ email: 'a@b.co' });
    await api.forgotPassword({ email: 'a@b.co' });
    await api.resetPassword({ email: 'a@b.co', code: '123456', password: 'y'.repeat(12) });
    await api.saveCharacter(CHARACTER);
    await api.saveVisibility({ mode: 'discreet', closed: true, hideCountry: false, tokensVisible: true, leaderboard: false, compactions: false, knocks: false });
    await api.revokeDevice('d/1');
    expect(calls.map((c) => `${c.init?.method} ${c.url}`)).toEqual([
      'POST /api/world/register',
      'POST /api/world/verify',
      'POST /api/world/login',
      'POST /api/world/logout',
      'POST /api/world/resend',
      'POST /api/world/password/forgot',
      'POST /api/world/password/reset',
      'PUT /api/world/character',
      'PUT /api/world/visibility',
      'POST /api/world/devices/d%2F1/revoke',
    ]);
    for (const c of calls) {
      expect(c.init?.headers).toEqual({ 'Content-Type': 'application/json' });
      expect(typeof c.init?.body).toBe('string');
    }
    expect(calls[3].init?.body).toBe('{}');
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({ email: 'a@b.co', password: 'x'.repeat(12), name: 'Ana Pixel', locale: 'pt-BR' });
    expect(JSON.parse(String(calls[7].init?.body))).toEqual(CHARACTER);
  });

  it('GET sem corpo; o status vem conferido', async () => {
    const { calls, api } = recorder(200, { available: true, configured: true, state: 'waiting', account: { emailMasked: 'vo***@exemplo.com', access: 'waiting' } });
    const r = await api.status();
    expect(calls[0].url).toBe('/api/world/status');
    expect(calls[0].init?.method).toBe('GET');
    expect(calls[0].init?.body).toBeUndefined();
    expect(r).toEqual({ ok: true, data: { available: true, configured: true, state: 'waiting', account: { emailMasked: 'vo***@exemplo.com', access: 'waiting' } } });
  });

  it('status torto vira erro, não estado inventado', async () => {
    expect((await recorder(200, { state: 'dancing' }).api.status()).ok).toBe(false);
    expect((await recorder(200, '<html>').api.status()).ok).toBe(false);
  });

  it('dispositivos: aceita a lista solta ou dentro de {devices}', async () => {
    const list = [{ id: 'd1', label: 'Dispositivo 1', current: true }, { id: 'd2', label: 'Dispositivo 2' }];
    const a = await recorder(200, list).api.devices();
    const b = await recorder(200, { devices: list }).api.devices();
    expect(a).toEqual(b);
    expect(a.ok && a.data.map((d) => d.current)).toEqual([true, false]);
  });

  it('erro do contrato: o código vem do corpo e o status vai junto', async () => {
    const r = await recorder(409, { error: { code: 'name_taken', message: 'Name taken' } }).api.saveCharacter(CHARACTER);
    expect(r).toEqual({ ok: false, code: 'name_taken', status: 409 });
  });

  it('sem código (guarda, rota desligada, corpo vazio): decide pelo status HTTP', async () => {
    expect(await recorder(403, { error: 'Origem não permitida.' }).api.logout()).toMatchObject({ code: 'forbidden' });
    expect(await recorder(404, undefined).api.status()).toMatchObject({ code: 'not_configured' });
    expect(await recorder(429, '').api.resend({ email: 'a@b.co' })).toMatchObject({ code: 'rate_limited' });
    expect(await recorder(500, { error: { code: 'algo_novo' } }).api.logout()).toMatchObject({ code: 'unknown' });
  });

  it('sem resposta do Habblaud: offline', async () => {
    const api = new HttpWorldApi((() => Promise.reject(new TypeError('rede'))) as unknown as typeof fetch);
    expect(await api.login({ email: 'a@b.co', password: 'x' })).toEqual({ ok: false, code: 'offline', status: 0 });
  });

  it('worldErrorCode só aceita os códigos conhecidos', () => {
    expect(worldErrorCode(400, { error: { code: 'invalid_code' } })).toBe('invalid_code');
    expect(worldErrorCode(400, { error: { code: '__proto__' } })).toBe('unknown');
  });
});

describe('meta.world e status', () => {
  it('readWorldMeta: ausente, torto ou com estado desconhecido', () => {
    expect(readWorldMeta(null)).toBeUndefined();
    expect(readWorldMeta(snap(undefined))).toBeUndefined();
    expect(readWorldMeta(snap({ configured: true }))).toBeUndefined();
    expect(readWorldMeta(snap({ enabled: true, configured: true, state: 'waiting' }))).toEqual({ enabled: true, configured: true, state: 'waiting' });
    expect(readWorldMeta(snap({ enabled: true, state: 'zzz' }))).toEqual({ enabled: true, configured: false, state: 'off' });
  });

  it('readWorldMeta: a cena Mundo (Fase 3) só com `available` booleano', () => {
    const base = { enabled: true, configured: true, state: 'approved' };
    expect(readWorldMeta(snap({ ...base, scene: { available: true } }))?.scene).toEqual({ available: true });
    expect(readWorldMeta(snap({ ...base, scene: { available: false, extra: 1 } }))?.scene).toEqual({ available: false });
    expect(readWorldMeta(snap({ ...base, scene: { available: 'sim' } }))).not.toHaveProperty('scene');
    expect(readWorldMeta(snap({ ...base, scene: [] }))).not.toHaveProperty('scene');
  });

  it('parseWorldStatus completa a visibilidade do personagem com os padrões', () => {
    const s = parseWorldStatus({ state: 'approved', configured: true, player: { name: 'Pixel', look: 'm', parts: {}, traits: ['games', 'cafeina'], intro: 'coffee', visibility: { mode: 'discreet' } } });
    expect(s?.player?.visibility).toEqual({ mode: 'discreet', closed: false, hideCountry: false, tokensVisible: true, leaderboard: false, compactions: false, knocks: false });
  });

  it('parseWorldStatus: mustRename só quando é true', () => {
    const player = { name: '???', look: 'm', parts: {}, traits: ['games', 'cafeina'], intro: 'coffee' };
    expect(parseWorldStatus({ state: 'approved', player: { ...player, mustRename: true } })?.player?.mustRename).toBe(true);
    expect(parseWorldStatus({ state: 'approved', player: { ...player, mustRename: 1 } })?.player).not.toHaveProperty('mustRename');
  });
});

describe('prédio: rotas locais da Fase 2', () => {
  it('última remessa, pausar, retomar, sair do mundo e tema vão para as rotas do contrato', async () => {
    const { calls, api } = recorder(200, {});
    await api.lastUplink();
    await api.pause();
    await api.resume();
    await api.leave();
    await api.join();
    await api.setTheme('christmas');
    expect(calls.map((c) => `${c.init?.method} ${c.url} ${c.init?.body ?? ''}`.trim())).toEqual([
      'GET /api/world/last-uplink',
      'POST /api/world/pause {}',
      'POST /api/world/resume {}',
      'POST /api/world/leave {}',
      'POST /api/world/join {}',
      'PUT /api/world/theme {"theme":"christmas"}',
    ]);
  });

  it('última remessa: {} é "nada saiu ainda"; o pacote vem como foi guardado; fora do formato é erro', async () => {
    expect(await recorder(200, {}).api.lastUplink()).toEqual({ ok: true, data: null });
    const body = { at: 1_760_000_000_000, bytes: 1174, uplink: { v: 1 }, ack: { ok: true, at: 1_760_000_000_050 } };
    expect(await recorder(200, body).api.lastUplink()).toEqual({ ok: true, data: body });
    expect(await recorder(200, { at: 'ontem', uplink: {} }).api.lastUplink()).toMatchObject({ ok: false, code: 'unknown' });
    expect(await recorder(401, { error: { code: 'not_logged_in' } }).api.lastUplink()).toMatchObject({ ok: false, code: 'not_logged_in' });
  });

  it('a resposta recusada sem código (ou com um que esta versão não conhece) vira "internal"; números tortos viram 0', () => {
    expect(parseLastUplink({ at: 5, bytes: 10, uplink: { v: 1 }, ack: { ok: false, at: 6 } })?.ack).toEqual({ ok: false, error: 'internal', at: 6 });
    expect(parseLastUplink({ at: 5, bytes: 10, uplink: { v: 1 }, ack: { ok: false, error: 'novo', at: 6 } })?.ack).toEqual({ ok: false, error: 'internal', at: 6 });
    // Aceita: os bytes que o mundo contou; sem horário, a resposta não vale.
    expect(parseLastUplink({ at: 5, bytes: 10, uplink: { v: 1 }, ack: { ok: true, at: 6, bytes: 10 } })?.ack).toEqual({ ok: true, at: 6, bytes: 10 });
    expect(parseLastUplink({ at: 5, bytes: 10, uplink: { v: 1 }, ack: { ok: true } })?.ack).toBeUndefined();
    expect(parseBuilding({ connected: 'sim', paused: true, floors: -3, agents: 2.7, lastUplinkAt: 'agora', lastAck: { ok: false, error: 'rate' } })).toEqual({
      connected: false,
      paused: true,
      floors: 0,
      agents: 2,
      lastAck: { ok: false, error: 'rate' },
    });
    expect(parseBuilding('prédio')).toBeUndefined();
  });

  it('pausar e retomar devolvem o WorldStatus: vale o building.paused dele; sem o campo, o que foi pedido', async () => {
    expect(await recorder(200, { state: 'approved', building: { paused: true } }).api.pause()).toEqual({ ok: true, data: { paused: true } });
    expect(await recorder(200, { state: 'approved', building: { paused: true } }).api.resume()).toEqual({ ok: true, data: { paused: true } });
    expect(await recorder(200, '').api.resume()).toEqual({ ok: true, data: { paused: false } });
    expect(await recorder(409, { error: { code: 'no_player' } }).api.pause()).toMatchObject({ ok: false, code: 'no_player' });
    expect(await recorder(503, { error: { code: 'unavailable' } }).api.leave()).toMatchObject({ ok: false, code: 'unavailable', status: 503 });
  });

  it('status: o motivo da parada (só os conhecidos), fora do mundo e o tema guardado', () => {
    const base = { connected: false, paused: true, floors: 1, agents: 1 };
    expect(parseWorldStatus({ state: 'approved', building: { ...base, stopped: 'update', left: true }, theme: 'christmas' })).toMatchObject({
      building: { ...base, stopped: 'update', left: true },
      theme: 'christmas',
    });
    const odd = parseWorldStatus({ state: 'approved', building: { ...base, stopped: 'deploy', left: 'sim' }, theme: 'pascoa' });
    expect(odd?.building).toEqual(base);
    expect(odd?.theme).toBeUndefined();
    // No snapshot, a parada é só sim/não (o motivo não vai ao celular).
    expect(readWorldMeta(snap({ enabled: true, configured: true, state: 'approved', building: { ...base, stopped: true } }))?.building).toEqual({ ...base, stopped: true });
    expect(readWorldMeta(snap({ enabled: true, configured: true, state: 'approved', building: { ...base, stopped: 'update' } }))?.building).toEqual(base);
    expect(buildingFromMeta({ ...base, stopped: true, left: true })).toEqual({ ...base, left: true });
  });

  it('meta.world e o status trazem o prédio, conferido', () => {
    const building = { connected: true, paused: false, floors: 3, agents: 5, lastUplinkAt: 1_760_000_000_000 };
    expect(readWorldMeta(snap({ enabled: true, configured: true, state: 'approved', building }))).toEqual({ enabled: true, configured: true, state: 'approved', building });
    expect(readWorldMeta(snap({ enabled: true, configured: true, state: 'approved', building: 7 }))).toEqual({ enabled: true, configured: true, state: 'approved' });
    const st = parseWorldStatus({ state: 'approved', configured: true, building: { ...building, lastAck: { ok: false, error: 'limits' } } });
    expect(st?.building).toEqual({ ...building, lastAck: { ok: false, error: 'limits' } });
  });
});

describe('conta e dados (Fase 6)', () => {
  it('excluir a conta e baixar os dados vão para as rotas do contrato; o JSON vem formatado para salvar', async () => {
    const { calls, api } = recorder(200, { account: { email: 'a@b.co' }, likesGiven: [] });
    expect(await api.requestAccountDeletion()).toEqual({ ok: true, data: null });
    expect(await api.confirmAccountDeletion({ code: '123456' })).toEqual({ ok: true, data: null });
    const exp = await api.exportData();
    expect(exp).toEqual({ ok: true, data: '{\n  "account": {\n    "email": "a@b.co"\n  },\n  "likesGiven": []\n}\n' });
    expect(calls.map((c) => `${c.init?.method} ${c.url} ${c.init?.body ?? ''}`)).toEqual([
      'POST /api/world/delete-account {}',
      'POST /api/world/delete-account/confirm {"code":"123456"}',
      'GET /api/world/export ',
    ]);
    expect((await recorder(200, [1]).api.exportData()).ok).toBe(false);
    expect(await recorder(429, { error: { code: 'rate_limited', retryAfter: 86400 } }).api.exportData()).toMatchObject({ ok: false, code: 'rate_limited', status: 429 });
    expect(await recorder(503, { error: { code: 'maintenance' } }).api.status()).toMatchObject({ ok: false, code: 'maintenance', status: 503 });
  });

  it('status: o id da conta (só um id limpo) e o selo "não verificado" do prédio', () => {
    const base = { available: true, configured: true, state: 'approved' };
    expect(parseWorldStatus({ ...base, account: { emailMasked: 'a***@b.co', access: 'approved', id: 'acc_1' } })?.account).toEqual({ emailMasked: 'a***@b.co', access: 'approved', id: 'acc_1' });
    expect(parseWorldStatus({ ...base, account: { emailMasked: 'a***@b.co', access: 'approved', id: '<x>' } })?.account).toEqual({ emailMasked: 'a***@b.co', access: 'approved' });
    expect(parseBuilding({ connected: true, paused: false, floors: 1, agents: 1, unverified: true })?.unverified).toBe(true);
    expect(parseBuilding({ connected: true, paused: false, floors: 1, agents: 1, unverified: 'sim' })?.unverified).toBeUndefined();
    expect(parseWorldStatus({ ...base, player: { name: 'P', look: 'f', parts: {}, traits: [], intro: 'hello', visibility: { notifyInactivity: false } } })?.player?.visibility.notifyInactivity).toBe(false);
  });
});

