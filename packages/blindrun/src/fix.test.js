import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RULES, agentArgs, agentPrompt, outsideEdits } from './fix.js';

test('the agent prompt carries scope rules only, no accessibility recipe', () => {
  const prompt = agentPrompt('# brief');
  for (const hint of [/aria/i, /role=/i, /tabindex/i, /label/i, /dialog/i, /focus/i, /roving/i, /WCAG/i]) assert.doesNotMatch(prompt, hint);
  assert.ok(prompt.includes(RULES) && prompt.endsWith('# brief'));
});

test('agent args confine the file tools and deny the given paths', () => {
  const args = agentArgs('p', { deny: ['/repo', '/repo/packages/blindrun'] });
  assert.ok(args.includes('--restricted') && args.includes('--safe-mode') && args.includes('--strict-mcp-config'));
  assert.equal(args[args.indexOf('--tools') + 1], 'Read,Edit,Write,Glob,Grep');
  const denied = args[args.indexOf('--disallowedTools') + 1].split(',');
  for (const rule of ['Bash', 'WebFetch', 'Read(//repo/**)', 'Grep(//repo/**)', 'Edit(//repo/packages/blindrun/**)']) assert.ok(denied.includes(rule), rule);
});

test('the scope gate ignores pre-existing dirt and the run directory, and flags new edits outside src', () => {
  const before = [' M README.md', '?? notes.txt'];
  const after = [' M README.md', '?? notes.txt', ' M apps/web/src/App.tsx', '?? runs/r1/fix-1/brief.md', ' M package.json', '?? apps/web/vite.config.ts', 'R  apps/web/a.ts -> apps/web/b.ts'];
  assert.deepEqual(outsideEdits(before, after, { srcRel: 'apps/web/src', ignore: ['runs/r1'] }), ['package.json', 'apps/web/vite.config.ts', 'apps/web/b.ts']);
});
