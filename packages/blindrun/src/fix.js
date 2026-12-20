// The closed loop: Kane's blind verdict -> a fix brief -> headless Claude Code edits the app's src only ->
// rebuild -> Kane reruns the same task blind. Only a green blind run ends the loop.
import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { collectProcess, runLane, saveJson } from './engine.js';
import { parseKaneNdjson } from './parsers.js';

const run = (cmd, args, opts = {}) => collectProcess(spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], ...opts }), opts);
const git = (cwd, ...args) => run('git', args, { cwd });

async function readLines(path) {
  try { return (await readFile(path, 'utf8')).split('\n').filter(Boolean).map((line) => JSON.parse(line)); } catch { return []; }
}

async function kaneSteps(laneDir) {
  try {
    const { records } = parseKaneNdjson(await readFile(join(laneDir, 'kane.ndjson'), 'utf8'));
    return records.filter((r) => Number.isFinite(r.step) && r.status !== 'running').map((r) => `${r.step}. [${r.status}] ${String(r.remark ?? '').split(' | HINTS')[0]}`);
  } catch { return []; }
}

/** The brief holds only Kane's evidence: its verdict, its steps, and what the screen reader said during the run. */
export async function writeBrief({ attempt, task, expect, laneDir, lane, history }) {
  const v = lane.verdict ?? {};
  const said = (await readLines(join(laneDir, 'announcements.jsonl'))).map((a) => `- ${(a.t / 1000).toFixed(1)}s ${a.source === 'live' ? '(live) ' : ''}"${a.text}"`);
  const steps = await kaneSteps(laneDir);
  const lines = [
    `# Blind Run fix brief · attempt ${attempt}`,
    '',
    'Kane CLI ran this task as a blind user: keyboard only (Tab, Shift+Tab, Enter, Space, arrow keys), mouse disabled, screen black.',
    '',
    `**Task:** ${task}`,
    `**Must end with:** ${expect}`,
    '',
    `## Kane verdict (result ${lane.resultCode ?? 'unknown'}${lane.reasonCode ? `, ${lane.reasonCode}` : ''})`,
    '',
    v.bug_title ? `**${v.bug_title}**` : '',
    '',
    lane.reason ? `> ${lane.reason}` : '',
    '',
    v.root_cause ? `Root cause: ${v.root_cause}` : '',
    '',
    v.suggestion ? `Kane's suggestion: ${v.suggestion}` : '',
    '',
    '## What Kane did',
    '',
    ...steps.map((s) => `- ${s}`),
    '',
    '## What the screen reader said',
    '',
    ...(said.length ? said : ['- (nothing: focus never reached a control)']),
  ];
  if (history.length) {
    lines.push('', '## Earlier attempts in this loop', '');
    for (const h of history) lines.push(`- Attempt ${h.attempt}: ${h.summary}`);
  }
  return lines.filter((line, i, all) => !(line === '' && all[i - 1] === '')).join('\n') + '\n';
}

// Scope and mechanics only. No accessibility recipe: what to change must come from Kane's evidence.
export const RULES = `Rules:
- Edit only files inside the current directory (the app's source). Do not add tests or test hooks, and do not change the task or the confirmation text.
- You cannot run commands. The app is rebuilt with Vite after you finish, so make careful, type-correct edits.
- Finish with a short plain-text summary of what you changed and why.`;

export function agentPrompt(brief) {
  return `A blind user could not complete a task in this web app. The evidence below comes from Kane CLI, which ran the task as that user. Change the app so the task works for them. Your change only counts if Kane's blind rerun of the same task passes.\n\n${RULES}\n\n${brief}`;
}

/** Claude Code arguments: file tools only, confined to cwd, nothing outside it readable, and `deny` paths blocked outright. */
export function agentArgs(prompt, { deny = [], model } = {}) {
  const blocked = deny.flatMap((path) => ['Read', 'Edit', 'Write', 'Glob', 'Grep'].map((tool) => `${tool}(/${resolve(path)}/**)`));
  return ['-p', prompt, '--restricted', '--safe-mode', '--strict-mcp-config', '--no-session-persistence', '--permission-mode', 'acceptEdits', '--permission-prompts', 'none',
    '--tools', 'Read,Edit,Write,Glob,Grep', '--disallowedTools', ['Bash', 'WebFetch', 'WebSearch', 'Task', ...blocked].join(','),
    '--output-format', 'stream-json', '--verbose', '--max-budget-usd', '6', ...(model ? ['--model', model] : [])];
}

function summarizeAgentStream(stdout) {
  const log = [];
  let result = null;
  for (const line of stdout.split('\n')) {
    let event;
    try { event = JSON.parse(line); } catch { continue; }
    if (event.type === 'system' && event.subtype === 'init') log.push(`[init] model=${event.model} tools=${(event.tools ?? []).join(',')} permissionMode=${event.permissionMode}`);
    if (event.type === 'assistant') {
      for (const part of event.message?.content ?? []) {
        if (part.type === 'text' && part.text.trim()) log.push(`[claude] ${part.text.trim()}`);
        if (part.type === 'tool_use') {
          const target = part.input?.file_path ?? part.input?.pattern ?? part.input?.path ?? '';
          log.push(`[tool] ${part.name} ${String(target).replace(/^.*?\/apps\//, 'apps/')}`);
        }
      }
    }
    if (event.type === 'user') {
      for (const part of event.message?.content ?? []) {
        if (part.type === 'tool_result' && part.is_error) log.push(`[tool error] ${String(typeof part.content === 'string' ? part.content : JSON.stringify(part.content)).slice(0, 300)}`);
      }
    }
    if (event.type === 'result') result = event;
  }
  if (result) log.push(`[result] ${result.subtype} turns=${result.num_turns} duration=${Math.round((result.duration_ms ?? 0) / 1000)}s cost=$${(result.total_cost_usd ?? 0).toFixed(2)}`);
  return { log: log.join('\n') + '\n', result };
}

const porcelain = async (cwd) => (await git(cwd, 'status', '--porcelain', '--untracked-files=all')).stdout.split('\n').filter(Boolean);

/** Paths the agent changed outside src (anything already dirty before it ran, or under `ignore`, does not count). */
export function outsideEdits(before, after, { srcRel, ignore = [] }) {
  const was = new Set(before);
  return after.filter((line) => !was.has(line)).map((line) => line.slice(3).replace(/^.* -> /, ''))
    .filter((p) => !p.startsWith(`${srcRel}/`) && !ignore.some((dir) => dir && (p === dir || p.startsWith(`${dir}/`))));
}

/**
 * @param {object} o
 * @param {string} o.runDir      run directory
 * @param {string} o.repoRoot    git checkout that holds the app
 * @param {string} o.srcDir      the only directory the agent may edit
 * @param {object} o.failed      { dir, lane } of the failing blind lane
 * @param {() => Promise<void>} o.rebuild  rebuilds and restarts the app; throws with build output on failure
 * @param {string[]} [o.deny]    absolute paths the agent may not read even if they were reachable
 * @param {boolean} [o.confirm]  accept a fix only after a second, independent blind pass
 */
export async function fixLoop({ runDir, repoRoot, srcDir, url, task, expect, failed, maxAttempts = 3, rebuild, runStart, sequence, log = () => {}, claudeModel, deny = [], confirm = false, laneOptions = {} }) {
  const history = [];
  const srcRel = relative(repoRoot, srcDir);
  const runRel = relative(repoRoot, runDir);
  const ignore = runRel.startsWith('..') ? [] : [runRel];
  let current = failed;
  let last = failed.lane;
  const credits = [];

  // One blind rerun recorded as its own lane directory and sequence entry, so every try is replayed.
  const blindRun = async (dir, extra = {}) => {
    const t0 = Date.now() - runStart;
    const lane = await runLane({ url, task, expect, laneDir: join(runDir, dir), blind: true, log, ...laneOptions });
    sequence.push({ kind: 'lane', lane: 'blind', dir, t0, t1: Date.now() - runStart, ...extra });
    credits.push(lane.credits);
    log(`${dir}: blind ${lane.status} (${lane.resultCode})`);
    return lane;
  };
  // Kane can blame its own run (not a confirmed application issue). That is not evidence against the app,
  // so it is re-run once before the agent sees it. Both tries stay in the run and in the replay.
  const kaneBlamedItself = (lane) => lane.status !== 'passed' && lane.verdict && lane.verdict.family !== 'application_issue' && lane.verdict.confirmed !== true;

  for (let attempt = 1; attempt <= maxAttempts && last.status !== 'passed'; attempt++) {
    const dir = `fix-${attempt}`;
    const fixDir = join(runDir, dir);
    await mkdir(fixDir, { recursive: true });
    const t0 = Date.now() - runStart;
    const brief = await writeBrief({ attempt, task, expect, laneDir: join(runDir, current.dir), lane: current.lane, history });
    await writeFile(join(fixDir, 'brief.md'), brief);
    const prompt = agentPrompt(brief);
    const args = agentArgs(prompt, { deny, model: claudeModel });
    const before = await porcelain(repoRoot);
    log(`fix ${attempt}: claude -p (Read/Edit/Write/Glob/Grep, cwd ${srcRel})`);
    const agent = await run('claude', args, { cwd: srcDir, timeoutMs: 25 * 60 * 1000 });
    const { log: agentLog, result } = summarizeAgentStream(agent.stdout);
    await writeFile(join(fixDir, 'agent.stream.jsonl'), agent.stdout);
    await writeFile(join(fixDir, 'agent.log'), `$ claude ${args.filter((a) => a !== prompt).map((a) => (/\s/.test(a) ? JSON.stringify(a) : a)).join(' ')} "<prompt.md>"\n# cwd: ${srcRel}\n\n${agentLog}${agent.exitCode ? `\n[exit ${agent.exitCode}] ${agent.stderr.slice(-800)}\n` : ''}`);
    await writeFile(join(fixDir, 'prompt.md'), prompt);
    const agentInfo = { exitCode: agent.exitCode, turns: result?.num_turns ?? null, durationMs: result?.duration_ms ?? null, costUsd: result?.total_cost_usd ?? null, summary: result?.result ?? null };

    // Scope gate: anything the agent touched outside src is reverted and the attempt is void.
    const outside = outsideEdits(before, await porcelain(repoRoot), { srcRel, ignore });
    for (const path of outside) {
      if ((await git(repoRoot, 'checkout', 'HEAD', '--', path)).exitCode !== 0) await git(repoRoot, 'clean', '-fdq', '--', path);
    }
    let diff;
    if (outside.length) {
      // A void attempt leaves nothing behind: its src edits are reverted too (diff.patch keeps the tracked ones as evidence).
      diff = (await git(repoRoot, 'diff', '--', srcRel)).stdout;
      await git(repoRoot, 'checkout', '--', srcRel);
      const was = new Set(before);
      for (const line of await porcelain(repoRoot)) {
        if (line.startsWith('?? ') && !was.has(line) && line.slice(3).startsWith(`${srcRel}/`)) await git(repoRoot, 'clean', '-fdq', '--', line.slice(3));
      }
    } else {
      await git(repoRoot, 'add', '--intent-to-add', '--', srcRel);
      diff = (await git(repoRoot, 'diff', '--', srcRel)).stdout;
      await git(repoRoot, 'add', '--', srcRel);
    }
    await writeFile(join(fixDir, 'diff.patch'), diff);
    const files = [...diff.matchAll(/^diff --git a\/(\S+)/gm)].map((m) => m[1]);
    const res = { attempt, agent: agentInfo, files };
    sequence.push({ kind: 'fix', attempt, dir, t0, t1: Date.now() - runStart });
    const done = async (extra) => { Object.assign(res, extra); await saveJson(join(fixDir, 'result.json'), res); };
    if (outside.length) {
      await done({ status: 'void', reason: 'out_of_scope_edit', outside });
      history.push({ attempt, summary: `void: the change touched files outside the app source (${outside.join(', ')}), so it was reverted` });
      continue;
    }
    if (agent.exitCode !== 0 || !diff.trim()) {
      await done({ status: agent.exitCode ? 'agent_failed' : 'no_change' });
      history.push({ attempt, summary: agent.exitCode ? 'the agent run failed' : 'the agent made no change' });
      continue;
    }
    try {
      log(`fix ${attempt}: ${files.length} file(s) changed; rebuilding`);
      await rebuild();
    } catch (error) {
      await writeFile(join(fixDir, 'build.log'), String(error.message ?? error));
      await done({ status: 'build_failed' });
      history.push({ attempt, summary: `the build failed after the change: ${String(error.message).slice(-400)}` });
      continue;
    }
    log(`fix ${attempt}: blind rerun`);
    credits.length = 0;
    const tries = [];
    let laneDir = dir;
    last = await runLane({ url, task, expect, laneDir: fixDir, blind: true, log, ...laneOptions });
    credits.push(last.credits);
    tries.push({ dir, status: last.status, resultCode: last.resultCode, family: last.verdict?.family ?? null });
    if (kaneBlamedItself(last)) {
      log(`fix ${attempt}: Kane classified the failure as ${last.verdict.family} (confirmed: ${last.verdict.confirmed}); re-verifying once`);
      laneDir = `${dir}/recheck`;
      last = await blindRun(laneDir, { role: 'recheck', of: dir });
      tries.push({ dir: laneDir, status: last.status, resultCode: last.resultCode, family: last.verdict?.family ?? null });
    }
    if (confirm && last.status === 'passed') {
      log(`fix ${attempt}: blind pass; confirming with a second, independent blind run`);
      laneDir = `${dir}/confirm`;
      last = await blindRun(laneDir, { role: 'confirm', of: dir });
      tries.push({ dir: laneDir, status: last.status, resultCode: last.resultCode, family: last.verdict?.family ?? null });
      if (kaneBlamedItself(last)) {
        laneDir = `${dir}/confirm-recheck`;
        last = await blindRun(laneDir, { role: 'recheck', of: `${dir}/confirm` });
        tries.push({ dir: laneDir, status: last.status, resultCode: last.resultCode, family: last.verdict?.family ?? null });
      }
    }
    await done({ status: last.status, resultCode: last.resultCode, credits: Math.round(credits.reduce((a, b) => a + b, 0) * 1000) / 1000, durationMs: last.durationMs, tries });
    log(`fix ${attempt}: blind ${last.status} (${last.resultCode}) after ${tries.length} Kane run(s)`);
    history.push({ attempt, summary: `changed ${files.join(', ')}; Kane's blind rerun ${tries.map((t) => `${t.status} (${t.resultCode})`).join(', then ')}${last.reason ? `: ${last.reason}` : ''}` });
    current = { dir: laneDir, lane: last };
  }
  if (last.status !== 'passed') await writeFile(join(runDir, 'BLOCKED_NEEDS_HUMAN'), `The blind run did not pass within ${maxAttempts} attempt(s). See fix-*/brief.md, diff.patch, agent.log and the Kane evidence.\n`);
  return last;
}
