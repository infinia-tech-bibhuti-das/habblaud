import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AccountsService } from '../../accounts/service';
import { NameStore } from '../../model/names';
import { Office } from '../../model/office';
import {
  activitiesOfStep,
  AntigravitySource,
  antigravityRoot,
  deriveAntigravityStatus,
  describeAntigravityTool,
  inferConversationCwd,
  projectRootOf,
} from './source';
import type { AgStep } from './terminal';

function tmpHome(): { home: string; proj: string } {
  const home = mkdtempSync(join(tmpdir(), 'ag-'));
  const proj = join(home, 'Projects', 'demo');
  mkdirSync(join(proj, '.git'), { recursive: true });
  mkdirSync(join(proj, 'src'), { recursive: true });
  return { home, proj };
}

describe('describeAntigravityTool', () => {
  it('maps Antigravity tools onto the shared descriptions', () => {
    expect(describeAntigravityTool('read_file', { Path: '/x/App.tsx' }).kind).toBe('read');
    expect(describeAntigravityTool('edit_file', { Path: '/x/App.tsx' }).kind).toBe('edit');
    expect(describeAntigravityTool('run_command', { CommandLine: 'npm test' }).detail).toContain('npm test');
    expect(describeAntigravityTool('grep_search', { Query: 'warden' }).kind).toBe('search');
  });
  it('handles manage_task and schedule', () => {
    expect(describeAntigravityTool('manage_task', { Action: 'complete' }).kind).toBe('plan');
    expect(describeAntigravityTool('schedule', { Prompt: 'later' }).kind).toBe('plan');
  });
});

describe('project / room inference', () => {
  it('finds the nearest .git root', () => {
    const { home, proj } = tmpHome();
    expect(projectRootOf(join(proj, 'src', 'a.ts'), home)).toBe(proj);
  });
  it('falls back to the folder after "Projects" without a .git', () => {
    const home = mkdtempSync(join(tmpdir(), 'ag-'));
    expect(projectRootOf(join(home, 'Projects', 'nope', 'src', 'a.ts'), home)).toBe(join(home, 'Projects', 'nope'));
  });
  it('picks the most common project from a conversation and ignores internal paths', () => {
    const { home, proj } = tmpHome();
    const root = join(home, '.gemini', 'antigravity');
    const steps: AgStep[] = [
      { type: 'USER_INPUT', content: `docs: ${join(proj, 'src', 'a.ts')}` },
      { type: 'PLANNER_RESPONSE', tool_calls: [{ name: 'read_file', args: { Path: join(proj, 'src', 'a.ts') } }] },
      { type: 'PLANNER_RESPONSE', tool_calls: [{ name: 'read_file', args: { Path: join(root, 'brain', 'x', 'log.txt') } }] },
    ];
    expect(inferConversationCwd(steps, home, root)).toBe(proj);
  });
});

describe('deriveAntigravityStatus', () => {
  const now = Date.now();
  const recent = now - 1000;
  const old = now - 30 * 60 * 1000;
  it('is working on a prompt or a tool call, idle on a final answer', () => {
    expect(deriveAntigravityStatus([{ type: 'USER_INPUT', content: 'hi' }], recent, now)).toBe('working');
    expect(deriveAntigravityStatus([{ type: 'PLANNER_RESPONSE', tool_calls: [{ name: 'read_file' }] }], recent, now)).toBe('working');
    expect(deriveAntigravityStatus([{ type: 'PLANNER_RESPONSE', content: 'done' }], recent, now)).toBe('idle');
    expect(deriveAntigravityStatus([{ type: 'GENERIC', status: 'DONE' }], recent, now)).toBe('working');
  });
  it('goes offline after the idle window', () => {
    expect(deriveAntigravityStatus([{ type: 'USER_INPUT', content: 'hi' }], old, now)).toBe('offline');
  });
});

describe('activitiesOfStep', () => {
  it('turns a prompt and tool calls into activities, and an error result into an error activity', () => {
    expect(activitiesOfStep('c1', { step_index: 0, type: 'USER_INPUT' })[0]).toMatchObject({ kind: 'prompt' });
    expect(activitiesOfStep('c1', { step_index: 1, type: 'PLANNER_RESPONSE', tool_calls: [{ name: 'read_file', args: { Path: '/x/a.ts' } }] })[0]).toMatchObject({ kind: 'read' });
    expect(activitiesOfStep('c1', { step_index: 2, type: 'GENERIC', status: 'ERROR', content: 'boom' })[0]).toMatchObject({ kind: 'error', error: true });
  });
});

describe('AntigravitySource (integration)', () => {
  it('places a live conversation in its project room with the latest activity', async () => {
    const { home, proj } = tmpHome();
    const root = join(home, '.gemini', 'antigravity');
    const id = '03662c44-95a0-44aa-b114-919025d76ddd';
    const dir = join(root, 'brain', id, '.system_generated', 'logs');
    mkdirSync(dir, { recursive: true });
    const steps: AgStep[] = [
      { step_index: 0, type: 'USER_INPUT', created_at: new Date().toISOString(), content: `<USER_REQUEST>Fix it</USER_REQUEST>\n<ADDITIONAL_METADATA>\n- ${join(proj, 'src', 'a.ts')}\n</ADDITIONAL_METADATA>` },
      { step_index: 1, type: 'PLANNER_RESPONSE', created_at: new Date().toISOString(), tool_calls: [{ name: 'edit_file', args: { Path: join(proj, 'src', 'a.ts') } }] },
    ];
    writeFileSync(join(dir, 'transcript.jsonl'), steps.map((s) => JSON.stringify(s)).join('\n') + '\n');
    const office = new Office({ names: new NameStore(null), version: 't', startedAt: 0, accounts: () => [], sources: () => [], accountName: () => undefined });
    const accounts = new AccountsService({ dirs: [], home, env: {}, onChange: () => {} });
    const src = new AntigravitySource({ accounts, office, home, env: { HABBLAUD_ANTIGRAVITY_DIR: root } });
    await src.start();
    src.stop();
    const list = office.list();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ provider: 'antigravity', roomId: proj, status: 'working', title: 'Fix it' });
    expect(list[0].activity?.kind).toBe('edit');
  });

  it('resolves Antigravity data root, falling back to the IDE folder', () => {
    const home = mkdtempSync(join(tmpdir(), 'ag-'));
    expect(antigravityRoot({}, home)).toBe(join(home, '.gemini', 'antigravity'));
    mkdirSync(join(home, '.gemini', 'antigravity-ide', 'brain'), { recursive: true });
    expect(antigravityRoot({}, home)).toBe(join(home, '.gemini', 'antigravity-ide'));
    expect(antigravityRoot({ HABBLAUD_ANTIGRAVITY_DIR: '/custom' }, home)).toBe('/custom');
  });
});
