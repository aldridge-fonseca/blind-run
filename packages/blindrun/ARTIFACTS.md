# Run artifacts

A run directory replays without Kane CLI or API keys. Times (`t`) are milliseconds since the lane's Kane `stream_start`; `t0`/`t1` in `run.json` are milliseconds since the run started.

```text
runs/<id>/
  run.json                 id, title, createdAt, url, task, expect, app{name,path,baseline,commit}, kaneVersion,
                           generator{tool,version,params}   (written only by `blindrun demo`; never edited by hand)
                           sequence[{kind:"lane",lane,dir,t0,t1,role?:"recheck"|"confirm",of?} | {kind:"fix",attempt,dir,t0,t1}],
                           kane{runs,credits,lanes,analyzer,explore}   every Kane call, re-derivable from the run_end records
                           outcome{blindBefore, blindAfter, barriers[{id,wcag,title,planted,foundBy,status,evidence,kane,audit,fixed}]}
                           explore{label,stopReason,credits,findings}   Kane's raw axe-core findings, unconfirmed, not mapped
  audit/before.json        planted-barrier probe on the baseline (our own CDP probe: accessibility tree via data-testid)
  audit/after.json         the same probe after the fix loop
  analyzer/base.ndjson     kane-cli run --analyzer-only, one --condition per barrier, on the baseline (verbatim)
  analyzer/fixed.ndjson    the same conditions after the fix loop; analyzer/summary.json lists both
  fix.patch                the whole fix: baseline -> final src
  audio.json               [{t, file, text, lane, source, voice}]  (lane = the lane's directory)
  audio/<hash>.mp3         ElevenLabs clips
  sighted/  blind/         one lane each:
    lane.json              lane, status, resultCode, reasonCode, durationMs, steps, credits, verdict, reason,
                           oneLiner, testUrl, startedAt, viewport{width,height}, objective, exitCode, kaneVersion
    kane.ndjson            Kane's stdout, verbatim
    kane.stderr.txt        Kane's stderr (diagnostics)
    frames.json            [{file:"frames/00000.jpg", t}]   throttled CDP screencast (blind frames are the black screen Kane saw)
    announcements.jsonl    {t, text, role, name, states[], source:"focus"|"live", rect{x,y,w,h}, tag}
  fix-N/                   one closed-loop attempt
    brief.md               Kane's evidence for the agent (Kane verdict, Kane steps, screen-reader log)
    prompt.md              the exact prompt: scope rules + brief.md
    agent.stream.jsonl     Claude Code's raw stream-json output (turns and cost come from its result event)
    agent.log              a readable digest of it: tool calls and summary
    diff.patch             this attempt's change to src/
    build.log              only when the build failed
    result.json            attempt, status (passed|failed|void|no_change|agent_failed|build_failed), resultCode, credits, tries[], agent{...}, files
    lane.json, kane.ndjson, frames.json, frames/, announcements.jsonl   the first blind rerun
    recheck/               a second blind run when Kane blamed the first on itself (its own lane in the sequence)
    confirm/               a second, independent blind run after a pass (its own lane in the sequence)
  explore/                 kane-cli explore: explore.ndjson (verbatim), findings.json
  BLOCKED_NEEDS_HUMAN      present only if no attempt passed
```

`rect` is `getBoundingClientRect()` of the focused element in CSS pixels of the viewport in `lane.json`. Consumers must tolerate missing optional files.
