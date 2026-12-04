import { describe, expect, it } from 'vitest';
import { ago, filterCommands, formatBytes, insertCommand, pastedImages, shortPath, slashQuery, spawnFolders } from './spawn';
import { insertDictation, pickMimeType } from './dictation';

describe('spawnFolders', () => {
  it('pastas das salas, a mais recente primeiro, sem caminhos relativos', () => {
    const rooms = [
      { id: 'r1', path: '/Users/a/antigo' },
      { id: 'r2', path: '/Users/a/novo' },
      { id: 'r3', path: 'relativo' },
      { id: 'r4', path: 'C:\\code\\win' },
    ];
    const agents = [
      { roomId: 'r1', lastEventAt: 10 },
      { roomId: 'r2', lastEventAt: 50 },
      { roomId: 'r4', lastEventAt: 20 },
    ];
    expect(spawnFolders({ rooms, agents } as never)).toEqual(['/Users/a/novo', 'C:\\code\\win', '/Users/a/antigo']);
    expect(spawnFolders(null)).toEqual([]);
  });
});

describe('Novo agente: lista de projetos e anexos', () => {
  it('caminho curto com ~ e tempo relativo', () => {
    expect(shortPath('/Users/ana/Coding/proj')).toBe('~/Coding/proj');
    expect(shortPath('/home/ana/proj')).toBe('~/proj');
    expect(shortPath('/opt/x')).toBe('/opt/x');
    expect(shortPath('C:\\Users\\ana\\proj')).toBe('~\\proj');
    const now = 10_000_000;
    expect([ago(0, now), ago(now - 10_000, now), ago(now - 5 * 60_000, now), ago(now - 3 * 3_600_000, now), ago(now - 72 * 3_600_000, now)]).toEqual(['', 'agora', '5 min', '3 h', '3 d']);
    expect([formatBytes(900), formatBytes(2_048), formatBytes(3_500_000)]).toEqual(['900 B', '2 KB', '3,3 MB']);
  });
});

describe('colar imagens do clipboard', () => {
  it('só imagens viram anexos; nomes que vieram ficam', () => {
    const png = new File([new Uint8Array([1, 2, 3])], 'image.png', { type: 'image/png' });
    const txt = new File(['oi'], 'nota.txt', { type: 'text/plain' });
    const data = {
      items: [
        { kind: 'string', type: 'text/plain', getAsFile: () => null },
        { kind: 'file', type: 'image/png', getAsFile: () => png },
        { kind: 'file', type: 'text/plain', getAsFile: () => txt },
      ],
    };
    expect(pastedImages(data as never).map((f) => f.name)).toEqual(['image.png']);
  });
  it('dá nome a imagem sem nome e cai em files quando não há items', () => {
    const semNome = new File([new Uint8Array([1])], '', { type: 'image/jpeg' });
    const out = pastedImages({ items: [], files: [semNome] });
    expect(out).toHaveLength(1);
    expect(out[0].name).toMatch(/^colado-\d+\.jpeg$/);
    expect(pastedImages(null)).toEqual([]);
    expect(pastedImages({ items: [{ kind: 'file', type: 'application/pdf', getAsFile: () => new File(['x'], 'a.pdf', { type: 'application/pdf' }) }] } as never)).toEqual([]);
  });
});

describe('ditado no campo', () => {
  it('insere no cursor com espaço certo dos dois lados', () => {
    expect(insertDictation('', 0, 0, ' Crie um agente ')).toEqual({ value: 'Crie um agente', caret: 14 });
    expect(insertDictation('Revise', 6, 6, 'o relatório')).toEqual({ value: 'Revise o relatório', caret: 18 });
    expect(insertDictation('ab', 1, 1, 'X')).toEqual({ value: 'a X b', caret: 3 });
    expect(insertDictation('troque ISTO aqui', 7, 11, 'isso')).toEqual({ value: 'troque isso aqui', caret: 11 });
    expect(insertDictation('igual', 5, 5, '   ')).toEqual({ value: 'igual', caret: 5 });
  });
  it('escolhe o formato que o navegador grava (mp4 no iPhone, webm no Chrome)', () => {
    expect(pickMimeType((t) => t === 'audio/mp4')).toBe('audio/mp4');
    expect(pickMimeType((t) => t.startsWith('audio/webm'))).toBe('audio/webm;codecs=opus');
    expect(pickMimeType(() => false)).toBeUndefined();
    expect(pickMimeType(() => { throw new Error('x'); })).toBeUndefined();
  });
});

describe('comandos de barra no pedido (infiniacode)', () => {
  it('só sugere com "/" no começo e sem espaço', () => {
    expect(slashQuery('/rev')).toBe('rev');
    expect(slashQuery('/')).toBe('');
    expect(slashQuery('/Review')).toBe('review');
    expect(slashQuery('/review main')).toBeNull();
    expect(slashQuery('veja /review')).toBeNull();
    expect(slashQuery('/usr/bin')).toBeNull();
    expect(slashQuery('/review', 3)).toBe('re');
    expect(slashQuery('/review', 1)).toBe('');
  });

  it('filtra: os que começam com o trecho vêm antes', () => {
    const list = [{ name: 'review' }, { name: 'preview' }, { name: 'build' }, { name: 'build-harness' }];
    expect(filterCommands(list, 'rev').map((c) => c.name)).toEqual(['review', 'preview']);
    expect(filterCommands(list, 'build').map((c) => c.name)).toEqual(['build', 'build-harness']);
    expect(filterCommands(list, 'zzz')).toEqual([]);
  });

  it('escolher um comando deixa o cursor para os argumentos', () => {
    expect(insertCommand('review')).toEqual({ value: '/review ', caret: 8 });
  });
});
