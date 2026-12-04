import { describe, expect, it } from 'vitest';
import {
  type TimelineAgent,
  type TimelineFrame,
  type TimelineKeyframe,
  type TimelineRecord,
} from '../../../shared/timeline';
import { TimelineReplay } from './timeline';

const T0 = new Date(2026, 9, 7, 9, 0).getTime();
const MIN = 60_000;

function ag(id: string, extra: Partial<TimelineAgent> = {}): TimelineAgent {
  return { id, kind: 'main', roomId: '/p/loja', name: id, look: 'f', role: 'Agente principal', account: '.claude', status: 'working', statusSince: T0, startedAt: T0, seed: 1, ...extra };
}

const key = (at: number, agents: TimelineAgent[], extra: Partial<TimelineKeyframe> = {}): TimelineKeyframe => ({
  t: 'k',
  at,
  v: 1,
  every: 5 * MIN,
  rooms: [{ id: '/p/loja', name: 'loja', path: '/p/loja', slot: 0, seed: 1, createdAt: T0 }],
  agents,
  accounts: [],
  ...extra,
});

const act = (text: string, at: number) => ({ kind: 'read' as const, icon: '📖', text, at });

/** Um dia pequeno: Ana trabalha, lê dois arquivos, espera você, conclui; o servidor para e volta. */
function day(): TimelineRecord[] {
  return [
    key(T0, [ag('ana', { activity: act('Lendo a.ts', T0) })], { boot: true }),
    { t: 'd', at: T0 + 1 * MIN, agents: [['ana', { activity: act('Lendo b.ts', T0 + MIN) }]] },
    { t: 'd', at: T0 + 2 * MIN, agents: [['bia', ag('bia', { kind: 'sub', parentId: 'ana', statusSince: T0 + 2 * MIN })]] },
    { t: 'd', at: T0 + 3 * MIN, agents: [['ana', { status: 'waiting', waitingFor: 'responder', statusSince: T0 + 3 * MIN }], ['bia', null]] },
    { t: 'd', at: T0 + 4 * MIN, agents: [['ana', { status: 'idle', waitingFor: null, statusSince: T0 + 4 * MIN, activity: { kind: 'done', icon: '✅', text: 'Concluiu', at: T0 + 4 * MIN } }]] },
    key(T0 + 5 * MIN, [ag('ana', { status: 'idle', statusSince: T0 + 4 * MIN, activity: { kind: 'done', icon: '✅', text: 'Concluiu', at: T0 + 4 * MIN } })]),
    { t: 'end', at: T0 + 6 * MIN },
    key(T0 + 30 * MIN, [ag('caio', { statusSince: T0 + 30 * MIN })], { boot: true }),
  ];
}

const at = (r: TimelineReplay, t: number) => {
  r.moveTo(t);
  return r.snapshot(t);
};

describe('reconstrução do timelapse', () => {
  it('estado no instante t, para a frente e para trás', () => {
    const r = new TimelineReplay('2026-10-07', day());
    expect(r.from).toBe(T0);
    expect(r.to).toBe(T0 + 30 * MIN);
    expect(at(r, T0 - 1).agents).toEqual([]);
    expect(at(r, T0 + 30_000).agents.map((a) => `${a.id}:${a.status}:${a.activity?.text}`)).toEqual(['ana:working:Lendo a.ts']);
    expect(at(r, T0 + 2.5 * MIN).agents.map((a) => a.id)).toEqual(['ana', 'bia']);
    const s3 = at(r, T0 + 3.2 * MIN);
    expect(s3.agents.map((a) => a.id)).toEqual(['ana']);
    expect(s3.agents[0]).toMatchObject({ status: 'waiting', waitingFor: 'responder' });
    const s4 = at(r, T0 + 4.5 * MIN);
    expect(s4.agents[0]).toMatchObject({ status: 'idle' });
    expect(s4.agents[0].waitingFor).toBeUndefined();
    // As atividades vistas desde o keyframe viram o `recent` (o mundo usa para reagir ao fim de shells).
    expect(s4.agents[0].recent.map((a) => a.text)).toEqual(['Lendo a.ts', 'Lendo b.ts', 'Concluiu']);
    // Para trás: nada "do futuro".
    const back = at(r, T0 + 1.5 * MIN);
    expect(back.agents[0]).toMatchObject({ status: 'working', activity: { text: 'Lendo b.ts' } });
    expect(back.agents[0].recent.map((a) => a.text)).toEqual(['Lendo a.ts', 'Lendo b.ts']);
    // Snapshot com cara de servidor: horário da reprodução, sem terminal, rev crescente.
    expect(back.serverTime).toBe(T0 + 1.5 * MIN);
    expect(back.meta.terminal).toBe(false);
    expect(at(r, T0 + 1.6 * MIN).rev).toBeGreaterThan(back.rev);
  });

  it('sem dados depois do fim marcado e no silêncio longo; volta no keyframe seguinte', () => {
    const r = new TimelineReplay('2026-10-07', day());
    expect(at(r, T0 + 5.5 * MIN).agents).toHaveLength(1);
    r.moveTo(T0 + 6.5 * MIN);
    expect(r.isOff(T0 + 6.5 * MIN)).toBe(true);
    expect(r.snapshot(T0 + 6.5 * MIN).agents).toEqual([]);
    expect(at(r, T0 + 30 * MIN).agents.map((a) => a.id)).toEqual(['caio']);

    // Servidor derrubado sem marcar o fim: depois de ~1,5 keyframe sem nada, "sem dados".
    const noEnd = day().filter((x) => x.t !== 'end');
    const r2 = new TimelineReplay('2026-10-07', noEnd);
    r2.moveTo(T0 + 12 * MIN);
    expect(r2.isOff(T0 + 12 * MIN)).toBe(false);
    r2.moveTo(T0 + 14 * MIN);
    expect(r2.isOff(T0 + 14 * MIN)).toBe(true);
  });

  it('gráfico por minuto e momentos de pico', () => {
    const r = new TimelineReplay('2026-10-07', day());
    const b = r.buckets();
    expect(b[0]).toMatchObject({ at: T0, present: 1, working: 1 });
    expect(b[2]).toMatchObject({ present: 2, working: 2 });
    expect(b[3]).toMatchObject({ waiting: 1 });
    expect(b[10]).toMatchObject({ present: 0 }); // servidor parado
    expect(b[30]).toMatchObject({ present: 1, working: 1 });
    expect(r.peaks()).toEqual([
      { at: T0 + 2 * MIN, working: 2, present: 2 },
      { at: T0 + 30 * MIN, working: 1, present: 1 },
    ]);
  });

});
