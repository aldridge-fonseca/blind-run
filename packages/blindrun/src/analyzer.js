// Kane as a static judge: `kane-cli run --analyzer-only --condition ...` on a page that was first driven
// into the state to judge. Records Kane's stream verbatim; the verdicts come from its run_end.
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CdpConnection } from './cdp.js';
import { collectProcess, kaneCommand } from './engine.js';
import { parseKaneNdjson } from './parsers.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function freePort() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

/**
 * Opens `url` in a fresh headless Chrome, runs `prepare` (a page expression) to reach the state to judge,
 * then asks Kane to judge each condition against that page. Writes <outDir>/<name>.ndjson.
 */
export async function runAnalyzer({ url, conditions, prepare, outDir, name, chromePath, log = () => {} }) {
  await mkdir(outDir, { recursive: true });
  const profile = await mkdtemp(join(tmpdir(), 'blindrun-analyzer-'));
  const port = await freePort();
  const chrome = spawn(chromePath ?? process.env.CHROME_PATH ?? 'google-chrome', ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--password-store=basic', '--disable-extensions', '--disable-component-update', '--disable-sync', '--disable-default-apps', '--window-size=1280,860', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
  try {
    let version;
    for (let i = 0; i < 150 && !version; i++) {
      try { version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); } catch { await sleep(100); }
    }
    const cdp = await CdpConnection.connect(version.webSocketDebuggerUrl);
    let prepared = null;
    try {
      const { targetInfos } = await cdp.call('Target.getTargets');
      const { sessionId: s } = await cdp.call('Target.attachToTarget', { targetId: targetInfos.find((t) => t.type === 'page').targetId, flatten: true });
      const call = (m, p = {}) => cdp.call(m, p, s, 20000);
      await call('Page.enable');
      const loaded = new Promise((resolve) => { const off = cdp.on('Page.loadEventFired', () => { off(); resolve(); }); });
      await call('Page.navigate', { url });
      await Promise.race([loaded, sleep(15000)]);
      await sleep(800);
      if (prepare) prepared = (await call('Runtime.evaluate', { expression: prepare, awaitPromise: true, returnByValue: true })).result?.value ?? null;
    } finally {
      cdp.close();
    }
    const args = ['run', '--analyzer-only', '--cdp-endpoint', `http://127.0.0.1:${port}`, '--agent', '--assertion-mode', 'dom', ...conditions.flatMap((c) => ['--condition', c])];
    const [cmd, cmdArgs] = kaneCommand(args);
    log(`kane analyzer (${name}): ${conditions.length} condition(s)`);
    const out = await collectProcess(spawn(cmd, cmdArgs, { stdio: ['ignore', 'pipe', 'pipe'] }), { timeoutMs: 10 * 60 * 1000 });
    await writeFile(join(outDir, `${name}.ndjson`), out.stdout);
    if (out.stderr.trim()) await writeFile(join(outDir, `${name}.stderr.txt`), out.stderr);
    const end = parseKaneNdjson(out.stdout).records.findLast((r) => r.type === 'run_end') ?? {};
    return {
      url, prepared, exitCode: out.exitCode,
      conditionResults: end.condition_results ?? null, conditionReasons: end.condition_reasons ?? null,
      credits: Number(end.credits_consumed ?? 0), durationS: end.duration ?? null,
    };
  } finally {
    chrome.kill('SIGTERM');
    await sleep(500);
    if (chrome.exitCode === null) chrome.kill('SIGKILL');
    await rm(profile, { recursive: true, force: true }).catch(() => {});
  }
}
