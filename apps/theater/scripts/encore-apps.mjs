// Builds the Encore app twice into the Theater's dist/, so users can try it, not only watch it:
//   dist/encore-baseline/  the baseline the featured run started from (run.json app.commit)
//   dist/encore-fixed/     that baseline plus the run's fix.patch (the final agent state, not always a proven fix)
// Both come from git (`git archive <commit>`), so they match the run exactly, whatever is checked out.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const theater = path.resolve(import.meta.dirname, '..');
const repo = path.resolve(theater, '../..');
const dist = path.join(theater, 'dist');
const sh = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8', ...opts });

const runs = path.join(repo, 'runs');
const candidates = fs.readdirSync(runs)
  .map((id) => { try { return { id, run: JSON.parse(fs.readFileSync(path.join(runs, id, 'run.json'), 'utf8')) }; } catch { return null; } })
  .filter((r) => r && !r.run.fixture && !r.run.superseded && r.run.app?.commit && fs.existsSync(path.join(runs, r.id, 'fix.patch')))
  .sort((a, b) => String(b.run.createdAt).localeCompare(String(a.run.createdAt)));
const featured = process.env.ENCORE_RUN ? candidates.find((c) => c.id === process.env.ENCORE_RUN) : candidates[0];
if (!featured) {
  console.log('encore-apps: no run with a fix.patch; skipping');
  process.exit(0);
}
const { id, run } = featured;
const appPath = run.app.path ?? 'apps/encore';
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'encore-apps-'));
try {
  for (const variant of ['baseline', 'fixed']) {
    const dir = path.join(work, variant);
    fs.mkdirSync(dir, { recursive: true });
    sh('sh', ['-c', `git archive --format=tar "$0" -- "$1" | tar -x -C "${dir}"`, run.app.commit, appPath], { cwd: repo });
    const app = path.join(dir, appPath);
    fs.symlinkSync(path.join(repo, appPath, 'node_modules'), path.join(app, 'node_modules'));
    if (variant === 'fixed') sh('git', ['apply', '--whitespace=nowarn', '-p1', path.join(runs, id, 'fix.patch')], { cwd: dir });
    const out = path.join(dist, `encore-${variant}`);
    fs.rmSync(out, { recursive: true, force: true });
    sh(path.join(app, 'node_modules', '.bin', 'vite'), ['build', '--base', './', '--outDir', out, '--emptyOutDir', '--logLevel', 'warn'], { cwd: app });
    console.log(`encore-apps: ${variant} (${String(run.app.commit).slice(0, 7)}${variant === 'fixed' ? ` + runs/${id}/fix.patch` : ''}) -> ${path.relative(repo, out)}/`);
  }
  fs.writeFileSync(path.join(dist, 'encore-apps.json'), JSON.stringify({ run: id, commit: run.app.commit, baseline: 'encore-baseline/', fixed: 'encore-fixed/' }));
} finally {
  fs.rmSync(work, { recursive: true, force: true });
}
