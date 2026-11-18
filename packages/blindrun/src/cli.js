import { spawn } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { runAnalyzer } from './analyzer.js';
import { STEPS, collectProcess, runExplore, runLane, saveJson } from './engine.js';
import { fixLoop } from './fix.js';
import { ENCORE, PREPARE, auditEncore, encoreBarriers } from './encore.js';
import { synthesizeRun } from './voice.js';

const PACKAGE_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const VERSION = JSON.parse(await readFile(join(PACKAGE_DIR, 'package.json'), 'utf8')).version;

const help = `blindrun: does your app work with your eyes closed? Kane CLI finds out.

Usage:
  blindrun run <url> <task> --expect <text> [--out runs/<id>] [--lanes sighted,blind]
  blindrun fix <runDir> --app <dir> [--build "pnpm build"] [--serve "pnpm preview --port {port}"] [--port <n>] [--max-attempts 3] [--confirm]
  blindrun explore <url> [--out <dir>] [--prompt <text>] [--project <id>] [--max-leases 3]
  blindrun voice <runDir>
  blindrun demo [--out runs/<id>] [--port 4310] [--max-attempts 3] [--no-confirm] [--no-analyzer] [--explore-project <id>] [--no-voice] [--keep-sandbox]

fix serves the rebuilt app with --serve and waits for the run's URL. {port} in --serve (and $PORT) is the
run URL's port, or --port.

Every Kane call is serialized with flock on $BLINDRUN_KANE_LOCK. Runs are plain files (see ARTIFACTS.md).
`;

function parseArgs(args) {
  const positional = [];
  const options = {};
  for (let i = 0; i < args.length; i += 1) {
    const value = args[i];
    if (!value.startsWith('--')) { positional.push(value); continue; }
    const key = value.slice(2);
    if (key.startsWith('no-')) options[key.slice(3)] = false;
    else if (i + 1 >= args.length || args[i + 1].startsWith('--')) options[key] = true;
    else options[key] = args[++i];
  }
  return { positional, options };
}

const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 13);
const log = (message) => process.stderr.write(`[blindrun ${new Date().toISOString().slice(11, 19)}] ${message}\n`);
const readJson = async (path) => JSON.parse(await readFile(path, 'utf8'));
const run = (cmd, args, opts = {}) => collectProcess(spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], ...opts }), opts);
const must = async (promise, label) => {
  const result = await promise;
  if (result.exitCode !== 0) throw new Error(`${label} failed (${result.exitCode}): ${(result.stderr || result.stdout).trim().slice(-1500)}`);
  return result.stdout.trim();
};

async function loadKey(name) {
  if (process.env[name]) return process.env[name];
  // Optionally read the key from a dotenv file (BLINDRUN_ENV_FILE); it is never written anywhere.
  const envPath = process.env.BLINDRUN_ENV_FILE;
  if (!envPath) return null;
  try {
    for (const line of (await readFile(envPath, 'utf8')).split(/\r?\n/)) {
      const m = line.trim().match(/^(?:export\s+)?([A-Z0-9_]+)=(.*)$/);
      if (m && m[1] === name) return m[2].trim().replace(/^(['"])(.*)\1$/, '$2');
    }
  } catch { /* no env file */ }
  return null;
}

async function waitForUrl(url, timeoutMs = 30000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    try { if ((await fetch(url)).ok) return; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`app did not come up at ${url}`);
}

/** A long-running server in its own process group, so stopping it also stops its children. */
function startServer(command, cwd, env = {}) {
  const proc = spawn('sh', ['-c', command], { cwd, detached: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...env } });
  let output = '';
  proc.stdout.on('data', (d) => { output += d; });
  proc.stderr.on('data', (d) => { output += d; });
  return {
    output: () => output,
    async stop() {
      if (proc.exitCode !== null) return;
      try { process.kill(-proc.pid, 'SIGTERM'); } catch { /* gone */ }
      await Promise.race([new Promise((r) => proc.once('exit', r)), new Promise((r) => setTimeout(r, 3000))]);
      if (proc.exitCode === null) try { process.kill(-proc.pid, 'SIGKILL'); } catch { /* gone */ }
    },
  };
}

/**
 * Every Kane call in the run: each lane in the sequence (first tries, re-verifications and confirmations are
 * all lanes), each analyzer probe and the exploration. Older runs kept a discarded first try in result.json.
 */
export async function kaneTotals(runDir, sequence, { analyzer = {}, explore = null } = {}) {
  const lanes = { runs: 0, credits: 0 };
  for (const item of sequence) {
    try { lanes.credits += Number((await readJson(join(runDir, item.dir, 'lane.json'))).credits) || 0; lanes.runs++; } catch { /* attempt without a rerun */ }
    try {
      const recheck = (await readJson(join(runDir, item.dir, 'result.json'))).recheck;
      if (recheck) { lanes.credits += Number(recheck.extraCredits) || 0; lanes.runs++; }
    } catch { /* lanes have no result.json */ }
  }
  const probes = Object.values(analyzer).filter(Boolean);
  const parts = {
    lanes,
    analyzer: { runs: probes.length, credits: probes.reduce((n, a) => n + (Number(a.credits) || 0), 0) },
    explore: { runs: explore ? 1 : 0, credits: Number(explore?.credits) || 0 },
  };
  const round = (n) => Math.round(n * 100) / 100;
  for (const part of Object.values(parts)) part.credits = round(part.credits);
  return { runs: lanes.runs + parts.analyzer.runs + parts.explore.runs, credits: round(lanes.credits + parts.analyzer.credits + parts.explore.credits), ...parts };
}

function laneEntry(lane, dir, t0, runStart) {
  return { kind: 'lane', lane, dir, t0, t1: Date.now() - runStart };
}

async function runCommand({ positional, options }) {
  const [url, task] = positional;
  if (!url || !task || typeof options.expect !== 'string') throw new Error('run needs <url> <task> --expect <text>');
  const id = options.id ?? stamp();
  const runDir = resolve(options.out ?? join('runs', id));
  await mkdir(runDir, { recursive: true });
  const lanes = String(options.lanes ?? 'sighted,blind').split(',').map((s) => s.trim()).filter(Boolean);
  const runStart = Date.now();
  const sequence = [];
  const results = {};
  for (const lane of lanes) {
    if (!['sighted', 'blind'].includes(lane)) throw new Error('--lanes accepts sighted and blind');
    const t0 = Date.now() - runStart;
    results[lane] = await runLane({ url, task, expect: options.expect, laneDir: join(runDir, lane), blind: lane === 'blind', ...(options['max-steps'] ? { maxSteps: Number(options['max-steps']) } : {}), log });
    sequence.push(laneEntry(lane, lane, t0, runStart));
    log(`${lane}: ${results[lane].status} (${results[lane].resultCode})`);
  }
  await saveJson(join(runDir, 'run.json'), {
    id, createdAt: new Date(runStart).toISOString(), url, task, expect: options.expect, app: { name: options.app ?? new URL(url).host, commit: null },
    kaneVersion: Object.values(results)[0]?.kaneVersion ?? null, sequence,
    outcome: { blindBefore: results.blind?.status ?? null, blindAfter: null, barriers: [] },
  });
  process.stdout.write(`${runDir}\n`);
  if (results.blind?.status === 'failed') process.exitCode = 2;
}

async function fixCommand({ positional, options }) {
  const runDir = resolve(positional[0] ?? '');
  if (!options.app) throw new Error('fix needs --app <dir> (the app directory; its src/ is the only thing the agent may edit)');
  const appDir = resolve(options.app);
  const runData = await readJson(join(runDir, 'run.json'));
  const blindItem = [...runData.sequence].reverse().find((s) => s.kind === 'lane' && s.lane === 'blind');
  if (!blindItem) throw new Error('run has no blind lane');
  const lane = await readJson(join(runDir, blindItem.dir, 'lane.json'));
  const repoRoot = await must(run('git', ['rev-parse', '--show-toplevel'], { cwd: appDir }), 'git root');
  const target = new URL(runData.url);
  const port = String(options.port ?? (target.port || (target.protocol === 'https:' ? 443 : 80)));
  if (options.port) target.port = port;
  const url = target.href;
  const serve = String(options.serve ?? 'pnpm preview --port {port} --host 127.0.0.1').replaceAll('{port}', port);
  let server = null;
  const rebuild = async () => {
    await server?.stop();
    await must(run('sh', ['-c', options.build ?? 'pnpm build'], { cwd: appDir }), 'build');
    server = startServer(serve, appDir, { PORT: port });
    try { await waitForUrl(url); } catch (error) { throw new Error(`${error.message} (serve: ${serve})\n${server.output().slice(-1500)}`); }
  };
  const runStart = Date.parse(runData.createdAt) || Date.now();
  try {
    const last = await fixLoop({
      runDir, repoRoot, srcDir: join(appDir, 'src'), url, task: runData.task, expect: runData.expect, failed: { dir: blindItem.dir, lane },
      maxAttempts: Math.min(3, Number(options['max-attempts'] ?? 3)), rebuild, runStart, sequence: runData.sequence, log,
      claudeModel: options.model, deny: [runDir, PACKAGE_DIR], confirm: options.confirm === true,
    });
    runData.outcome = { ...runData.outcome, blindAfter: last.status };
    runData.kane = await kaneTotals(runDir, runData.sequence);
    await saveJson(join(runDir, 'run.json'), runData);
    log(`blind after fix: ${last.status}`);
  } finally {
    await server?.stop();
  }
}

/**
 * The app the agent works on: only the app's build inputs at the baseline tag, in a fresh git repo with one
 * commit and no history. Docs about the planted barriers, tests, committed runs and Blind Run are not there.
 */
export async function exportSandbox(repoRoot, tag, dir) {
  await mkdir(dir, { recursive: true });
  const paths = ['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', '.gitignore', ENCORE.appPath, `:(exclude)${ENCORE.appPath}/BARRIERS.md`];
  await must(run('sh', ['-c', `git archive --format=tar "$0" -- "$@" | tar -x -C "${dir}"`, tag, ...paths], { cwd: repoRoot }), 'git archive');
  await must(run('pnpm', ['install', '--frozen-lockfile', '--prefer-offline', '--filter', 'encore...'], { cwd: dir }), 'pnpm install (sandbox)');
  const g = (...args) => must(run('git', ['-c', 'user.name=blindrun', '-c', 'user.email=blindrun@localhost', ...args], { cwd: dir }), `git ${args[0]}`);
  await g('init', '-q');
  await g('add', '-A');
  await g('commit', '-qm', 'baseline');
  return g('rev-parse', 'HEAD');
}

/** The showcase: Encore baseline -> sighted -> blind -> fix loop -> green blind rerun (confirmed) -> voice. */
async function demoCommand({ options }) {
  const repoRoot = await must(run('git', ['rev-parse', '--show-toplevel']), 'git root');
  const id = options.id ?? `encore-${stamp()}`;
  const runDir = resolve(repoRoot, options.out ?? join('runs', id));
  const port = Number(options.port ?? 4310);
  const url = `http://127.0.0.1:${port}/`;
  const sandbox = join(process.env.BLINDRUN_TMP ?? tmpdir(), `blindrun-${id}`);
  await mkdir(runDir, { recursive: true });
  const baseline = await must(run('git', ['rev-parse', `${ENCORE.tag}^{commit}`], { cwd: repoRoot }), `the ${ENCORE.tag} tag`);
  log(`baseline ${ENCORE.tag} = ${baseline.slice(0, 7)}; exporting the app into a history-free sandbox at ${sandbox}`);
  const sandboxBase = await exportSandbox(repoRoot, baseline, sandbox);
  const appDir = join(sandbox, ENCORE.appPath);
  let server = null;
  const rebuild = async () => {
    await server?.stop();
    await must(run('pnpm', ['--filter', 'encore', 'build'], { cwd: sandbox }), 'encore build');
    server = startServer(`pnpm --filter encore exec vite preview --port ${port} --strictPort --host 127.0.0.1`, sandbox);
    await waitForUrl(url);
  };
  const confirm = options.confirm !== false;
  const params = { lanes: { sighted: { maxSteps: STEPS.sighted }, blind: { maxSteps: STEPS.blind }, timeout: 900, assertionMode: 'dom', bugDetection: 'continue' }, maxAttempts: Math.min(3, Number(options['max-attempts'] ?? 3)), confirm, agent: { model: options.model ?? 'default' } };
  const runStart = Date.now();
  const sequence = [];
  const analyzer = {};
  let explore = null;
  let sighted = null;
  const writeRun = async (extra = {}) => saveJson(join(runDir, 'run.json'), {
    id, title: 'Encore · book two seats, eyes closed', createdAt: new Date(runStart).toISOString(), url, task: ENCORE.task, expect: ENCORE.expect,
    app: { name: ENCORE.name, path: ENCORE.appPath, baseline: ENCORE.tag, commit: baseline }, kaneVersion: sighted?.kaneVersion ?? null,
    generator: { tool: 'blindrun demo', version: VERSION, params }, sequence, ...extra,
  });
  const probe = async (name) => {
    if (options.analyzer === false) return;
    analyzer[name] = await runAnalyzer({ url, name, conditions: ENCORE.barriers.map((b) => b.condition), prepare: PREPARE, outDir: join(runDir, 'analyzer'), log });
    log(`analyzer (${name}): ${JSON.stringify(analyzer[name].conditionResults)} · ${analyzer[name].credits} credits`);
  };
  try {
    await rebuild();
    const auditBefore = await auditEncore(url);
    await mkdir(join(runDir, 'audit'), { recursive: true });
    await saveJson(join(runDir, 'audit', 'before.json'), auditBefore);
    log(`audit (baseline): ${auditBefore.filter((b) => b.present).map((b) => b.id).join(' ') || 'no planted barriers present'}`);
    await probe('base');
    if (options['explore-project']) {
      explore = await runExplore({ url, outDir: join(runDir, 'explore'), project: options['explore-project'], maxLeases: Number(options['max-leases'] ?? 3), log })
        .catch((error) => { log(`explore skipped: ${error.message}`); return null; });
    }

    let t0 = Date.now() - runStart;
    sighted = await runLane({ url, task: ENCORE.task, expect: ENCORE.expect, laneDir: join(runDir, 'sighted'), blind: false, log });
    sequence.push(laneEntry('sighted', 'sighted', t0, runStart));
    log(`sighted: ${sighted.status} (${sighted.resultCode}), ${Math.round(sighted.durationMs / 1000)} s, ${sighted.credits} credits`);
    await writeRun();

    t0 = Date.now() - runStart;
    const blind = await runLane({ url, task: ENCORE.task, expect: ENCORE.expect, laneDir: join(runDir, 'blind'), blind: true, log });
    sequence.push(laneEntry('blind', 'blind', t0, runStart));
    log(`blind: ${blind.status} (${blind.resultCode}) ${blind.reason ?? ''}`);
    await writeRun();

    let last = blind;
    if (blind.status !== 'passed') {
      last = await fixLoop({
        runDir, repoRoot: sandbox, srcDir: join(appDir, 'src'), url, task: ENCORE.task, expect: ENCORE.expect, failed: { dir: 'blind', lane: blind },
        maxAttempts: params.maxAttempts, rebuild, runStart, sequence, log, claudeModel: options.model, deny: [repoRoot, PACKAGE_DIR], confirm,
      });
    }
    const blindLanes = [];
    for (const item of sequence.filter((s) => s.kind === 'fix' || s.lane === 'blind')) {
      try { blindLanes.push(await readJson(join(runDir, item.dir, 'lane.json'))); } catch { /* attempt had no rerun */ }
    }
    const auditAfter = await auditEncore(url);
    await saveJson(join(runDir, 'audit', 'after.json'), auditAfter);
    log(`audit (after): ${auditAfter.filter((b) => b.present).map((b) => b.id).join(' ') || 'no planted barriers present'}`);
    if (last.status === 'passed' || sequence.some((s) => s.kind === 'fix')) await probe('fixed');
    if (Object.keys(analyzer).length) {
      await saveJson(join(runDir, 'analyzer', 'summary.json'), {
        command: 'kane-cli run --analyzer-only --cdp-endpoint <chrome> --agent --assertion-mode dom --condition <B1> ... --condition <B6>',
        setup: 'One headless Chrome per build, opened on the app and driven to an open checkout (Friday, 2 tickets, F14 + F15) with script clicks; Kane then judges each condition against that page.',
        barriers: ENCORE.barriers.map((b) => b.id), conditions: ENCORE.barriers.map((b) => b.condition), results: analyzer,
      });
    }
    const fixedDiff = (await run('git', ['diff', sandboxBase, '--', `${ENCORE.appPath}/src`], { cwd: sandbox })).stdout;
    if (fixedDiff.trim()) await writeFile(join(runDir, 'fix.patch'), fixedDiff);
    await writeRun({
      kane: await kaneTotals(runDir, sequence, { analyzer, explore }),
      outcome: { blindBefore: blind.status, blindAfter: last.status, barriers: encoreBarriers({ before: auditBefore, after: auditAfter, blindLanes, analyzer }) },
      ...(explore ? { explore: { label: "Kane's raw axe-core findings from kane-cli explore (not confirmed by Kane, not mapped to the planted barriers)", stopReason: explore.done?.stop_reason ?? null, credits: explore.credits, findings: explore.findings.map((f) => ({ axeRule: f.axeRule, title: f.title, severity: f.severity, confirmed: f.confirmed ?? false })) } } : {}),
    });
    if (options.voice !== false) {
      const apiKey = await loadKey('ELEVENLABS_API_KEY');
      if (apiKey) await synthesizeRun(runDir, { apiKey, log }).catch((error) => log(`voice skipped: ${error.message}`));
      else log('voice skipped: ELEVENLABS_API_KEY not set');
    }
    process.stdout.write(`${runDir}\n`);
  } finally {
    await server?.stop();
    if (!options['keep-sandbox']) await rm(sandbox, { recursive: true, force: true });
    else log(`fixed app kept at ${sandbox}`);
  }
}

export async function main(args = process.argv.slice(2)) {
  const [name, ...rest] = args;
  if (!name || ['--help', '-h', 'help'].includes(name)) { process.stdout.write(help); return; }
  const parsed = parseArgs(rest);
  if (name === 'run') return runCommand(parsed);
  if (name === 'fix') return fixCommand(parsed);
  if (name === 'demo') return demoCommand(parsed);
  if (name === 'explore') {
    const url = parsed.positional[0];
    if (!url) throw new Error('explore needs <url>');
    const outDir = resolve(parsed.options.out ?? join('runs', `explore-${stamp()}`));
    const result = await runExplore({ url, outDir, prompt: parsed.options.prompt, maxLeases: Number(parsed.options['max-leases'] ?? 3), project: parsed.options.project, log });
    log(`explore exit ${result.exitCode}; ${result.findings.length} finding record(s)`);
    process.stdout.write(`${outDir}\n`);
    return;
  }
  if (name === 'voice') {
    if (!parsed.positional[0]) throw new Error('voice needs <runDir>');
    const apiKey = await loadKey('ELEVENLABS_API_KEY');
    await synthesizeRun(resolve(parsed.positional[0]), { apiKey, log });
    return;
  }
  throw new Error(`unknown command: ${name}\n\n${help}`);
}
