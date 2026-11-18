// CI: opens the built Theater in headless Chrome at the featured run's first Kane verdict and checks that the
// page text shows Kane's run_end fields (result code and bug title from blind/kane.ndjson), not a blank player.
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
} finally {
  chrome.close();
}
