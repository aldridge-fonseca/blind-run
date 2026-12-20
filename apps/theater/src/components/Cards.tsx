import { blindAttempts, outcome } from '../lib/show';
import type { Barrier, Run } from '../lib/types';
import { clamp, easeOutBack, easeOutExpo, fmtSeconds, rise, WCAG } from '../lib/util';
import { Check, External, Eye, EyeOff, File, Mark } from './Icons';

export function Intro({ run, local }: { run: Run; local: number }) {
  const m = run.meta;
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
      <div className="absolute inset-0" style={{ background: 'radial-gradient(60% 50% at 50% 42%, rgb(255 255 255 / .06), transparent 70%)' }} />
      <div className="flex items-center gap-3" style={rise(local, 100)}>
        <Mark size={34} />
        <span className="text-[17px] font-semibold uppercase tracking-[0.32em] text-dim">Blind Run</span>
      </div>
      <h1 className="mt-10 text-[104px] font-semibold leading-[0.98] tracking-[-0.045em]" style={rise(local, 450, 900, 30)}>
        Same task. Two users.
      </h1>
      <p className="mt-4 font-serif text-[88px] italic leading-none text-[#d4d4dc]" style={rise(local, 1100, 900, 30)}>
        One of them can’t see the screen.
      </p>
      <div className="mt-16 flex items-stretch gap-4" style={rise(local, 2000, 900, 20)}>
        <div className="rounded-[22px] border border-line-strong bg-panel px-8 py-6 text-left">
          <p className="font-mono text-[14px] uppercase tracking-[0.18em] text-faint">Task for Kane CLI</p>
          <p className="mt-2 max-w-[760px] text-[30px] font-medium leading-tight">“{m.task ?? 'Unknown task'}”</p>
          {m.expect && <p className="mt-2 text-[19px] text-dim">Pass when the page says <span className="text-fg">“{m.expect}”</span></p>}
          {m.url && <p className="mt-3 font-mono text-[14px] text-faint">{m.url}{m.app?.commit ? ` · ${String(m.app.commit).slice(0, 7)}` : ''}{m.kaneVersion ? ` · kane-cli ${m.kaneVersion}` : ''}</p>}
        </div>
        <div className="flex flex-col justify-center gap-3 rounded-[22px] border border-line-strong bg-panel px-7 py-6 text-left text-[18px]">
          <p className="font-mono text-[14px] uppercase tracking-[0.18em] text-faint">Both users are Kane CLI</p>
          <span className="flex items-center gap-3"><Eye size={20} /> Sighted: mouse and screen</span>
          <span className="flex items-center gap-3"><EyeOff size={20} /> Blind: keyboard only, black screen, no mouse</span>
          <span className="max-w-[420px] pl-8 text-[15px] leading-snug text-faint">Kane can still read the page’s DOM and accessibility tree, as a screen reader does.</span>
        </div>
      </div>
    </div>
  );
}

export function End({ run, local }: { run: Run; local: number }) {
  const o = outcome(run);
  const beforeFailed = o.before?.status === 'failed';
  const afterMs = o.after?.status === 'passed' ? o.after.durationMs : null;
  const afterFailed = o.after?.status === 'failed';
  const p = easeOutExpo(clamp((local - 600) / 1200));
  const arrow = clamp((local - 700) / 400);
  const num = easeOutBack(clamp((local - 900) / 700));
  const groups = groupBarriers(run);
  // Many criteria: one line per barrier, so the list stays above the timeline at 1080p.
  const dense = groups.length > 3 || groups.reduce((n, g) => n + g.items.length, 0) > 4;
  const fixed = o.blindFixed;
  const evidence = evidenceLinks(run);

  return (
    <div className="absolute inset-0 px-24 pt-[128px]">
      <div className="absolute inset-0" style={{ background: `radial-gradient(60% 50% at 30% 30%, rgb(48 209 88 / ${0.1 * p}), transparent 70%)` }} />
      <p className="relative text-[17px] font-semibold uppercase tracking-[0.28em] text-dim" style={rise(local, 100)}>Blind completion time</p>
      <TimeBars run={run} local={local} />
      <div className="relative mt-4 flex items-center gap-10" aria-label={`Blind completion: ${beforeFailed ? 'did not finish' : o.before ? fmtSeconds(o.before.durationMs) : 'unknown'} before the fix${afterMs ? `, ${fmtSeconds(afterMs)} after` : afterFailed ? ', still did not finish after the final attempt' : ''}`}>
        <span className="relative text-[220px] font-light leading-none tracking-[-0.05em] text-fail" style={rise(local, 300, 900, 30)}>
          {beforeFailed ? '∞' : o.before ? (o.before.durationMs / 1000).toFixed(1) : '—'}
        </span>
        <svg width="160" height="40" viewBox="0 0 160 40" aria-hidden="true" style={{ opacity: arrow }}>
          <path d={`M4 20 H${4 + 140 * arrow}`} stroke="#71717a" strokeWidth="4" strokeLinecap="round" />
          {arrow > 0.9 && <path d="M130 6 L150 20 L130 34" fill="none" stroke="#71717a" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />}
        </svg>
        <span className={`flex items-baseline gap-4 text-[220px] font-semibold leading-none tracking-[-0.03em] tabular ${afterMs != null ? 'text-pass' : afterFailed ? 'text-fail' : 'text-dim'}`} style={{ opacity: clamp(num * 1.3), transform: `scale(${0.85 + 0.15 * num})`, transformOrigin: 'left center' }}>
          {afterMs != null ? (afterMs / 1000).toFixed(1) : afterFailed ? '∞' : '—'}
          {afterMs != null && <span className="text-[72px] font-medium tracking-tight">s</span>}
        </span>
      </div>
      <p className="relative mt-2 text-[24px] text-dim" style={rise(local, 600)}>
        {beforeFailed ? 'Before the fix, Kane’s blind lane could not finish at all.' : 'Blind run before the fix.'}
        {afterMs != null && ' After the fix, the blind lane finished.'}
        {afterFailed && ` After ${o.attempts} fix attempt${o.attempts === 1 ? '' : 's'}, the final blind lane still did not finish.`}
        {o.sighted && o.sighted.status === 'passed' && <> Sighted lane: <span className="text-fg">{fmtSeconds(o.sighted.durationMs)}</span>.</>}
      </p>

      <AttemptStrip run={run} local={local} />

      <div className="relative mt-7 grid grid-cols-[1.35fr_1fr] items-start gap-8">
        <section aria-label="Barriers found and fixed" className="rounded-[26px] border border-line bg-panel p-8" style={rise(local, 1400)}>
          <h2 className="text-[15px] font-semibold uppercase tracking-[0.22em] text-dim">Barriers found{fixed ? ' and fixed' : ''} · by WCAG criterion</h2>
          {o.barriers.some((b) => b.status) && <p className="mt-2 text-[14px] leading-snug text-faint">“Fixed” needs Kane evidence: its analyzer judged the check false before and true after, or Kane’s blind run passed a task the barrier blocked.</p>}
          <ul className={`mt-5 ${dense ? 'space-y-3' : 'space-y-4'}`}>
            {groups.map((g, gi) => (
              <li key={g.wcag} className="flex gap-5" style={rise(local, 1700 + gi * 200, 600, 12)}>
                <span className={`w-[86px] shrink-0 font-mono font-medium text-fg ${dense ? 'text-[22px]' : 'text-[26px]'}`}>{g.wcag}</span>
                <div className="min-w-0 flex-1">
                  <p className={`font-medium text-dim ${dense ? 'text-[15px]' : 'text-[19px]'}`}>{WCAG[g.wcag] ?? 'WCAG'}</p>
                  {g.items.map((b) => (
                    <div key={b.id} className={dense ? 'mt-0.5 flex min-w-0 items-baseline gap-3' : 'mt-1.5'}>
                      <p className={dense ? 'min-w-0 truncate text-[18px] leading-snug' : 'line-clamp-2 text-[20px] leading-snug'}>{b.title}</p>
                      <p className={`flex shrink-0 items-center gap-2 text-[14px] text-faint ${dense ? '' : 'mt-1'}`}>
                        {b.planted && <span className="rounded-full bg-focus/15 px-2 py-px text-focus">planted on purpose</span>}
                        {b.foundBy && <span>found by {b.foundBy === 'blind' ? 'Kane’s blind run' : b.foundBy === 'analyzer' ? 'Kane’s analyzer' : b.foundBy === 'explore' ? 'kane-cli explore' : 'our CDP audit'}</span>}
                        {b.status && <BarrierStatus b={b} />}
                      </p>
                    </div>
                  ))}
                </div>
                <span className={`flex h-9 shrink-0 items-center gap-2 self-start rounded-full px-4 text-[15px] font-semibold ${g.fixed ? 'bg-pass-soft text-pass' : g.unproven ? 'bg-focus/10 text-focus' : 'bg-white/5 text-dim'}`}>
                  {g.fixed ? <><Check size={15} /> {g.legacy ? 'Audit: fixed' : 'Fixed'}</> : g.unproven ? 'Not proven' : 'Open'}
                </span>
              </li>
            ))}
            {!groups.length && <li className="text-[19px] text-dim">No barriers recorded in run.json.</li>}
          </ul>
        </section>
        <div className="flex flex-col gap-8">
          <section aria-label="Run cost" className="grid grid-cols-3 gap-px overflow-hidden rounded-[26px] border border-line bg-line" style={rise(local, 1600)}>
            <Stat label="Kane runs" value={String(o.kaneRuns)} />
            <Stat label="Fix attempts" value={String(o.attempts)} />
            <Stat label="Kane credits" value={o.credits ? o.credits.toFixed(1) : '—'} />
          </section>
          {run.meta.explore && <ExploreNote run={run} />}
          {run.apps?.fixed && (
            <p className="-mt-3 text-[17px] text-dim">
              Try it yourself:{' '}
              <a className="pointer-events-auto font-mono text-fg underline decoration-white/25 underline-offset-4" href={run.apps.baseline} target="_blank" rel="noreferrer">baseline</a>{' · '}
              <a className={`pointer-events-auto font-mono underline underline-offset-4 ${o.blindFixed ? 'text-pass decoration-pass/40' : 'text-fg decoration-white/25'}`} href={run.apps.fixed} target="_blank" rel="noreferrer">{o.blindFixed ? 'fixed by this run' : 'final agent state'}</a>
            </p>
          )}
          {run.fixture && <p className="-mt-5 text-[14px] leading-snug text-focus">Fixture tally{run.meta.note ? `: ${run.meta.note}` : ', not a real run.'}</p>}
          <section aria-label="Raw evidence" className="rounded-[26px] border border-line bg-panel p-7" style={rise(local, 1800)}>
            <h2 className="text-[15px] font-semibold uppercase tracking-[0.22em] text-dim">{run.fixture ? 'Fixture files' : 'Raw evidence'}</h2>
            <ul className="mt-4 grid grid-cols-2 gap-x-6 gap-y-2.5">
              {evidence.map((e) => (
                <li key={e.href}>
                  <a href={e.href} target="_blank" rel="noreferrer" className="flex min-h-[34px] items-center gap-2.5 font-mono text-[16px] text-dim underline decoration-white/15 underline-offset-4 hover:text-fg">
                    {e.external ? <External size={16} /> : <File size={16} />}
                    {e.label}
                  </a>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}

/** Horizontal bars comparing how long each lane took; a failed lane trails off to infinity. */
function TimeBars({ run, local }: { run: Run; local: number }) {
  const o = outcome(run);
  const rows = [
    o.sighted && { label: 'Sighted', lane: o.sighted },
    o.before && { label: 'Blind, before fix', lane: o.before },
    o.after && { label: o.after.status === 'passed' ? 'Blind, after fix' : 'Blind, final attempt', lane: o.after },
  ].filter(Boolean) as { label: string; lane: NonNullable<typeof o.before> }[];
  if (!rows.length) return null;
  const max = Math.max(...rows.map((r) => r.lane.durationMs)) * 1.25;
  const W = 560;
  return (
    <div className="absolute right-24 top-[190px] w-[640px] space-y-6" aria-hidden="true">
      {rows.map((r, i) => {
        const p = easeOutExpo(clamp((local - 900 - i * 250) / 1200));
        const failed = r.lane.status === 'failed';
        const w = (r.lane.durationMs / max) * W * p;
        const color = failed ? '#ff453a' : r.lane.kind === 'sighted' ? '#f5f5f7' : '#30d158';
        return (
          <div key={r.label} style={{ opacity: clamp(p * 2) }}>
            <div className="mb-2 flex items-baseline justify-between text-[17px]">
              <span className="text-dim">{r.label}</span>
              <span className="font-medium tabular" style={{ color }}>{failed ? `blocked, stopped at ${fmtSeconds(r.lane.durationMs)}` : fmtSeconds(r.lane.durationMs)}</span>
            </div>
            <div className="relative h-3 rounded-full bg-white/[0.06]">
              <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: w, background: color }} />
              {failed && <div className="absolute inset-y-0 rounded-r-full" style={{ left: w, right: 0, opacity: p, background: 'repeating-linear-gradient(90deg, rgb(255 69 58 / .55) 0 6px, transparent 6px 12px)', maskImage: 'linear-gradient(90deg, #000, transparent)' }} />}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-panel px-7 py-6">
      <p className="text-[52px] font-semibold leading-none tracking-tight tabular">{value}</p>
      <p className="mt-3 text-[15px] font-medium uppercase tracking-[0.18em] text-faint">{label}</p>
    </div>
  );
}

function groupBarriers(run: Run) {
  const o = outcome(run);
  const map = new Map<string, { wcag: string; items: typeof o.barriers; fixed: boolean; unproven: boolean; legacy: boolean }>();
  for (const b of o.barriers) {
    const g = map.get(b.wcag) ?? { wcag: b.wcag, items: [], fixed: true, unproven: false, legacy: !b.status };
    g.items.push(b);
    // Newer runs say per barrier whether Kane proved the fix; older ones only have the audit's `fixed`.
    g.fixed = g.fixed && (b.status ? b.status === 'fixed' : (b.fixed ?? o.blindFixed));
    g.unproven = g.unproven || b.status === 'unproven';
    map.set(b.wcag, g);
  }
  return [...map.values()];
}

export function evidenceLinks(run: Run) {
  const links: { label: string; href: string; external?: boolean }[] = [{ label: 'run.json', href: `${run.base}/run.json` }];
  const blinds = run.sequence.filter((s) => s.kind === 'fix' || s.lane === 'blind').map((s) => run.lanes.get(s.dir)).filter(Boolean);
  const first = blinds[0];
  const last = blinds.at(-1);
  if (first) links.push({ label: `${first.dir}/kane.ndjson`, href: `${first.base}/kane.ndjson` });
  for (const s of run.sequence) {
    const fix = s.kind === 'fix' ? run.fixes.get(s.dir) : null;
    if (fix?.brief) links.push({ label: `${s.dir}/brief.md`, href: `${fix.base}/brief.md` });
  }
  if (run.fixes.size) links.push({ label: 'fix.patch', href: `${run.base}/fix.patch` });
  if (last && last !== first) links.push({ label: `${last.dir}/kane.ndjson`, href: `${last.base}/kane.ndjson` });
  if (last?.runEnd?.test_url) links.push({ label: 'Kane report', href: last.runEnd.test_url, external: true });
  if (!run.fixture) links.push({ label: 'analyzer/summary.json', href: `${run.base}/analyzer/summary.json` });
  return links.slice(0, 10);
}

/** Every blind Kane run in order: failures, re-verifications and confirmations included. */
function AttemptStrip({ run, local }: { run: Run; local: number }) {
  const tries = blindAttempts(run);
  if (tries.length < 2) return null;
  return (
    <ol aria-label="Every blind Kane run, in order" className="relative mt-4 flex flex-wrap items-center gap-2 text-[16px]" style={rise(local, 800)}>
      {tries.map((t, i) => (
        <li key={t.dir} className="flex items-center gap-2">
          {i > 0 && <span className="text-faint" aria-hidden="true">→</span>}
          <span className={`flex h-9 items-center gap-2 rounded-full border px-3.5 ${t.status === 'passed' ? 'border-pass/40 bg-pass-soft text-pass' : 'border-fail/40 bg-fail-soft text-fail'}`}>
            <span className="text-dim">{t.label}</span>
            <span className="font-mono font-semibold">{t.code ?? t.status}</span>
            {t.family && t.family !== 'application_issue' && t.status !== 'passed' && <span className="text-[13px] text-dim">Kane blamed itself</span>}
            {!t.replayed && <span className="text-[13px] text-dim">(not replayed)</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}

function BarrierStatus({ b }: { b: Barrier }) {
  const ev = b.evidence ?? [];
  const text = b.status === 'fixed'
    ? `Kane: ${ev.map((e) => (e === 'analyzer' ? 'analyzer false → true' : 'blind pass')).join(' + ')}`
    : b.status === 'unproven' ? 'changed; Kane did not confirm' : b.kane?.analyzerAfter === false ? 'Kane analyzer: still false' : 'not fixed';
  return <span className={b.status === 'fixed' ? 'text-pass/80' : b.status === 'unproven' ? 'text-focus' : ''}>· {text}</span>;
}

/** kane-cli explore output, labelled as what it is: Kane's raw axe-core findings, unconfirmed and unmapped. */
function ExploreNote({ run }: { run: Run }) {
  const e = run.meta.explore!;
  const counts = new Map<string, number>();
  for (const f of e.findings) counts.set(f.axeRule ?? f.title ?? 'finding', (counts.get(f.axeRule ?? f.title ?? 'finding') ?? 0) + 1);
  return (
    <p className="-mt-3 text-[15px] leading-snug text-faint">
      <span className="text-dim">kane-cli explore</span>, raw axe-core findings (unconfirmed{e.stopReason ? `, stopped on ${e.stopReason}` : ''}):{' '}
      <span className="font-mono text-dim">{[...counts].map(([k, n]) => `${k}${n > 1 ? ` ×${n}` : ''}`).join(', ') || 'none'}</span>
    </p>
  );
}
