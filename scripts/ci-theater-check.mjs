// CI: opens the built Theater in headless Chrome and checks that it quotes Kane's first verdict and
// represents the featured run's final blind outcome honestly, rather than rendering a blank or overclaiming player.
import fs from 'node:fs';
import path from 'node:path';
import { launchChrome, openPage, sleep } from '../apps/theater/scripts/cdp.mjs';

const base = (process.argv[2] ?? 'http://127.0.0.1:4320').replace(/\/$/, '');
const runs = path.resolve(import.meta.dirname, '../runs');
const featured = fs.readdirSync(runs)
  .map((id) => { try { return { id, run: JSON.parse(fs.readFileSync(path.join(runs, id, 'run.json'), 'utf8')) }; } catch { return null; } })
  .filter((r) => r && !r.run.fixture && !r.run.superseded)
  .sort((a, b) => String(b.run.createdAt).localeCompare(String(a.run.createdAt)))[0];
const blind = featured.run.sequence.find((s) => s.lane === 'blind');
const end = fs.readFileSync(path.join(runs, featured.id, blind.dir, 'kane.ndjson'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).findLast((r) => r.type === 'run_end');
const blindSteps = featured.run.sequence.filter((s) => s.lane === 'blind' || (s.kind === 'fix' && fs.existsSync(path.join(runs, featured.id, s.dir, 'kane.ndjson'))));
const finalBlind = blindSteps.at(-1);
const finalEnd = fs.readFileSync(path.join(runs, featured.id, finalBlind.dir, 'kane.ndjson'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).findLast((r) => r.type === 'run_end');
const chrome = await launchChrome();
try {
  const page = await openPage(chrome.endpoint);
  let text = '';
  for (let i = 0; i < 3 && !text.includes(`result_code ${end.result_code}`); i++) {
    await page.goto(`${base}/?run=latest&present=1&autoplay=0&t=verdict%2B6`);
    await sleep(2500 + i * 2500);
    text = String(await page.evaluate('document.body.innerText'));
  }
  const want = [`result_code ${end.result_code}`, end.verdict?.bug_title].filter(Boolean);
  const missing = want.filter((w) => !text.includes(w));
  console.log(`run ${featured.id}: looking for ${JSON.stringify(want)}`);
  if (missing.length) {
    console.error(`missing on the verdict screen: ${JSON.stringify(missing)}\n--- page text ---\n${text.slice(0, 2000)}`);
    process.exitCode = 1;
  } else console.log('ok: the Theater shows Kane\'s verdict');

  await page.goto(`${base}/?run=latest&present=1&autoplay=0&t=result%2B2`);
  await sleep(2000);
  const resultText = String(await page.evaluate('document.body.innerText')).replace(/\s+/g, ' ');
  const outcomeWant = finalEnd.status === 'passed' ? ['fixed by this run'] : ['final blind lane still did not finish', 'final agent state'];
  const outcomeMissing = outcomeWant.filter((w) => !resultText.includes(w));
  if (finalEnd.status !== 'passed' && resultText.includes('fixed by this run')) outcomeMissing.push('unexpected overclaim: fixed by this run');
  console.log(`final blind lane ${finalEnd.status} (${finalEnd.result_code}): looking for ${JSON.stringify(outcomeWant)}`);
  if (outcomeMissing.length) {
    console.error(`missing on the result screen: ${JSON.stringify(outcomeMissing)}\n--- page text ---\n${resultText.slice(0, 2000)}`);
    process.exitCode = 1;
  } else console.log('ok: the Theater represents the final blind outcome honestly');
} finally {
  chrome.close();
}
