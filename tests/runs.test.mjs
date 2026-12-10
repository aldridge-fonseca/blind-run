// Evidence integrity: every committed run must be backed by Kane's own NDJSON, byte for byte.
// lane.json is a summary; these tests fail if it ever disagrees with Kane's run_end record.
// For runs written by `blindrun demo` (run.json has `generator`), run.json itself is re-derived from the
// files next to it: Kane totals, the blind outcome and every barrier verdict. A hand edit fails the suite.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ENCORE, encoreBarriers } from '../packages/blindrun/src/encore.js';
import { agentPrompt } from '../packages/blindrun/src/fix.js';

const root = path.resolve(import.meta.dirname, '../runs');
const runs = fs.readdirSync(root).filter((id) => fs.existsSync(path.join(root, id, 'run.json')));
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const records = (file) => fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
const runEnd = (file) => records(file).findLast((r) => r.type === 'run_end');
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 0.011, `${msg}: ${a} vs ${b}`);
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));

test('there is at least one committed real run', () => assert.ok(runs.length > 0));

test('the pinned Encore baseline commit exists and contains the app', () => {
  execFileSync('git', ['cat-file', '-e', `${ENCORE.baselineCommit}^{commit}`], { cwd: path.resolve(import.meta.dirname, '..') });
  execFileSync('git', ['cat-file', '-e', `${ENCORE.baselineCommit}:${ENCORE.appPath}/package.json`], { cwd: path.resolve(import.meta.dirname, '..') });
});

for (const id of runs) {
  const dir = path.join(root, id);
  const run = readJson(path.join(dir, 'run.json'));
  const blindSteps = run.sequence.filter((s) => s.lane === 'blind' || (s.kind === 'fix' && fs.existsSync(path.join(dir, s.dir, 'kane.ndjson'))));

  test(`${id}: every lane summary matches Kane's run_end`, () => {
    for (const step of run.sequence) {
      if (step.kind === 'fix' && !fs.existsSync(path.join(dir, step.dir, 'lane.json'))) continue; // attempt without a rerun
      const lane = readJson(path.join(dir, step.dir, 'lane.json'));
      const end = runEnd(path.join(dir, step.dir, 'kane.ndjson'));
      assert.ok(end, `${step.dir}/kane.ndjson has a run_end`);
      assert.equal(lane.resultCode, end.result_code, `${step.dir} result code`);
      assert.equal(lane.status, end.status, `${step.dir} status`);
      assert.deepEqual(lane.verdict ?? null, end.verdict ?? null, `${step.dir} verdict is quoted verbatim`);
      near(lane.credits, Number(end.credits_consumed), `${step.dir} credits`);
      if (lane.kaneDurationMs != null) near(lane.kaneDurationMs / 1000, Number(end.duration), `${step.dir} Kane duration`);
    }
  });

  test(`${id}: blind outcome matches the first and last Kane evidence`, () => {
    const first = runEnd(path.join(dir, blindSteps[0].dir, 'kane.ndjson'));
    const last = runEnd(path.join(dir, blindSteps.at(-1).dir, 'kane.ndjson'));
    assert.equal(first.status, 'failed');
    assert.equal(first.result_code, 740);
    assert.equal(first.reason_code, 'assertion_error.confirmed_product_bug');
    assert.equal(first.verdict.family, 'application_issue');
    assert.equal(run.outcome.blindBefore, first.status);
    assert.equal(run.outcome.blindAfter, last.status);
    if (last.status === 'passed') assert.equal(last.result_code, 100);
    else assert.notEqual(last.result_code, 100);
  });

  test(`${id}: every fix attempt has a brief and a real diff limited to the app source`, () => {
    for (const step of run.sequence.filter((s) => s.kind === 'fix')) {
      const fixDir = path.join(dir, step.dir);
      assert.ok(fs.statSync(path.join(fixDir, 'brief.md')).size > 0);
      const result = readJson(path.join(fixDir, 'result.json'));
      const files = [...fs.readFileSync(path.join(fixDir, 'diff.patch'), 'utf8').matchAll(/^\+\+\+ b\/(.+)$/gm)].map((m) => m[1]);
      if (!['no_change', 'agent_failed', 'void'].includes(result.status)) assert.ok(files.length > 0, `${step.dir} diff is not empty`);
      for (const file of files) assert.match(file, /^apps\/encore\/src\//, `${step.dir} only edits app source`);
    }
  });

  test(`${id}: barriers are labelled as planted`, () => {
    for (const b of run.outcome.barriers ?? []) assert.equal(b.planted, true, `${b.id} is labelled planted`);
  });

  test(`${id}: blind frames are the black screen Kane saw`, () => {
    // A black 1152-px JPEG is ~5 KB; any visible page is ~10x that. Sighted frames prove the size check can fail.
    for (const step of blindSteps) {
      const frames = readJson(path.join(dir, step.dir, 'frames.json'));
      assert.ok(frames.length > 0, `${step.dir} has frames`);
      for (const f of frames) assert.ok(fs.statSync(path.join(dir, step.dir, f.file)).size < 6500, `${step.dir}/${f.file} is black`);
    }
    const sighted = run.sequence.find((s) => s.lane === 'sighted');
    const sizes = readJson(path.join(dir, sighted.dir, 'frames.json')).map((f) => fs.statSync(path.join(dir, sighted.dir, f.file)).size);
    assert.ok(Math.max(...sizes) > 20000, 'sighted frames show the page');
  });

  if (!run.generator) continue;

  // ---- runs written by `blindrun demo`: the manifest must be derivable from the evidence ----

  test(`${id}: Kane totals add up from every run_end, and no Kane stream is left out`, () => {
    let lanes = 0;
    let laneRuns = 0;
    for (const step of run.sequence) {
      const file = path.join(dir, step.dir, 'kane.ndjson');
      if (!fs.existsSync(file)) continue;
      lanes += Number(runEnd(file).credits_consumed);
      laneRuns++;
    }
    const analyzerFiles = fs.existsSync(path.join(dir, 'analyzer')) ? fs.readdirSync(path.join(dir, 'analyzer')).filter((f) => f.endsWith('.ndjson')) : [];
    const analyzer = analyzerFiles.reduce((n, f) => n + Number(runEnd(path.join(dir, 'analyzer', f)).credits_consumed), 0);
    const exploreFile = path.join(dir, 'explore', 'explore.ndjson');
    const explore = fs.existsSync(exploreFile) ? Number(records(exploreFile).findLast((r) => r.type === 'done')?.credits?.total ?? 0) : 0;
    near(run.kane.lanes.credits, lanes, 'lane credits');
    near(run.kane.analyzer.credits, analyzer, 'analyzer credits');
    near(run.kane.explore.credits, explore, 'explore credits');
    near(run.kane.credits, lanes + analyzer + explore, 'total credits');
    assert.equal(run.kane.runs, laneRuns + analyzerFiles.length + (fs.existsSync(exploreFile) ? 1 : 0), 'Kane run count');
    // Every lane stream in the directory is part of the sequence (nothing replayed is hidden, nothing hidden is counted).
    const streams = walk(dir).filter((f) => f.endsWith('kane.ndjson')).map((f) => path.relative(dir, path.dirname(f))).sort();
    assert.deepEqual(streams, run.sequence.filter((s) => fs.existsSync(path.join(dir, s.dir, 'kane.ndjson'))).map((s) => s.dir).sort());
  });

  test(`${id}: every barrier verdict is re-derived from the audit, Kane's analyzer and the blind lanes`, () => {
    const before = readJson(path.join(dir, 'audit', 'before.json'));
    const after = readJson(path.join(dir, 'audit', 'after.json'));
    const blindLanes = blindSteps.map((s) => readJson(path.join(dir, s.dir, 'lane.json')));
    const summary = fs.existsSync(path.join(dir, 'analyzer', 'summary.json')) ? readJson(path.join(dir, 'analyzer', 'summary.json')) : { results: {} };
    for (const [name, result] of Object.entries(summary.results)) {
      assert.deepEqual(result.conditionResults, runEnd(path.join(dir, 'analyzer', `${name}.ndjson`)).condition_results, `analyzer ${name} quotes Kane`);
    }
    assert.deepEqual(run.outcome.barriers, encoreBarriers({ before, after, blindLanes, analyzer: summary.results }));
    for (const b of run.outcome.barriers.filter((x) => x.status === 'fixed')) assert.ok(b.evidence.length > 0, `${b.id} fixed only with Kane evidence`);
  });

  test(`${id}: each brief quotes the Kane verdict before it, and the agent got no a11y recipe`, () => {
    for (const [i, step] of run.sequence.entries()) {
      if (step.kind !== 'fix') continue;
      const prev = run.sequence.slice(0, i).filter((s) => s.lane === 'blind' || (s.kind === 'fix' && fs.existsSync(path.join(dir, s.dir, 'kane.ndjson')))).at(-1);
      const end = runEnd(path.join(dir, prev.dir, 'kane.ndjson'));
      const brief = fs.readFileSync(path.join(dir, step.dir, 'brief.md'), 'utf8');
      assert.ok(brief.includes(`result ${end.result_code}`), `${step.dir} brief names result ${end.result_code}`);
      if (end.verdict?.bug_title) assert.ok(brief.includes(end.verdict.bug_title), `${step.dir} brief quotes ${prev.dir}'s bug title`);
      assert.equal(fs.readFileSync(path.join(dir, step.dir, 'prompt.md'), 'utf8'), agentPrompt(brief), `${step.dir} prompt is the generic prompt plus the brief`);
    }
  });

  test(`${id}: agent cost and turns come from the raw Claude Code stream`, () => {
    for (const step of run.sequence.filter((s) => s.kind === 'fix')) {
      const result = readJson(path.join(dir, step.dir, 'result.json'));
      const end = records(path.join(dir, step.dir, 'agent.stream.jsonl')).findLast((r) => r.type === 'result');
      assert.equal(result.agent.turns, end.num_turns);
      assert.equal(result.agent.costUsd, end.total_cost_usd);
      const init = records(path.join(dir, step.dir, 'agent.stream.jsonl')).find((r) => r.type === 'system' && r.subtype === 'init');
      assert.deepEqual([...init.tools].sort(), ['Edit', 'Glob', 'Grep', 'Read', 'Write']);
    }
  });
}
