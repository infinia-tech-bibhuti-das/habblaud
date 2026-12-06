import { describe, expect, it } from 'vitest';
import { antigravityEntries, antigravityResultText, antigravityUserText, stepAt, toolDisplayName } from './terminal';

describe('antigravityUserText', () => {
  it('unwraps <USER_REQUEST> and drops the metadata blocks', () => {
    const raw = '<USER_REQUEST>\nFix the tab\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nopen: /x/y.ts\n</ADDITIONAL_METADATA>';
    expect(antigravityUserText(raw)).toBe('Fix the tab');
  });
  it('keeps plain text as is', () => {
    expect(antigravityUserText('  hello  ')).toBe('hello');
  });
});

describe('antigravityResultText', () => {
  it('drops Created/Completed bookkeeping and the "Command output:" prefix', () => {
    const raw = 'Created At: 2026-12-06T18:03:07+05:30\nCompleted At: 2026-12-06T18:03:09+05:30\nCommand exited with code 1.\n\nCommand output:\nfailed';
    expect(antigravityResultText(raw)).toBe('Command exited with code 1.\n\nfailed');
  });
  it('keeps an indented output line named "Command output:"', () => {
    expect(antigravityResultText('Command output:\n  Command output: literal')).toBe('Command output: literal');
  });
});

describe('antigravityEntries', () => {
  it('maps a user step to a user entry', () => {
    const e = antigravityEntries('c1', { step_index: 0, type: 'USER_INPUT', created_at: '2026-12-06T12:33:03Z', content: '<USER_REQUEST>hi</USER_REQUEST>' });
    expect(e).toEqual([{ kind: 'user', id: 'ag:c1:0', at: Date.parse('2026-12-06T12:33:03Z'), text: 'hi' }]);
  });
  it('maps each tool call in a planner step to a tool entry', () => {
    const e = antigravityEntries('c1', {
      step_index: 5,
      type: 'PLANNER_RESPONSE',
      tool_calls: [{ name: 'read_file', args: { Path: '/x/App.tsx' } }, { name: 'run_command', args: { CommandLine: 'npm test' } }],
    });
    expect(e).toHaveLength(2);
    expect(e[0]).toMatchObject({ kind: 'tool', title: 'Read(/x/App.tsx)' });
    expect(e[1]).toMatchObject({ kind: 'tool', title: 'Bash(npm test)' });
  });
  it('maps a final answer with no tools to an assistant entry', () => {
    const e = antigravityEntries('c1', { step_index: 9, type: 'PLANNER_RESPONSE', content: 'All done.' });
    expect(e).toEqual([{ kind: 'assistant', id: 'ag:c1:9', at: 0, text: 'All done.' }]);
  });
  it('maps a tool result to a result entry linked to the previous step', () => {
    const e = antigravityEntries('c1', { step_index: 6, type: 'GENERIC', status: 'ERROR', content: 'Created At: x\nCommand output:\nboom' });
    expect(e[0]).toMatchObject({ kind: 'result', id: 'ag:c1:6:r', toolUseId: 'ag:c1:5:0', error: true });
    expect(e[0].kind === 'result' && e[0].text).toContain('boom');
  });
  it('ignores unknown step types', () => {
    expect(antigravityEntries('c1', { step_index: 1, type: 'WAT' })).toEqual([]);
  });
});

describe('helpers', () => {
  it('names known tools like the Claude Code ones', () => {
    expect(toolDisplayName('run_command')).toBe('Bash');
    expect(toolDisplayName('mystery')).toBe('mystery');
  });
  it('parses created_at, tolerating a missing value', () => {
    expect(stepAt({ created_at: '2026-12-06T12:33:03Z' })).toBe(Date.parse('2026-12-06T12:33:03Z'));
    expect(stepAt({})).toBe(0);
  });
});
