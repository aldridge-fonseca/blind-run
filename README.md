# Blind Run

[![CI](https://github.com/aldridge-fonseca/blind-run/actions/workflows/ci.yml/badge.svg)](https://github.com/aldridge-fonseca/blind-run/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**Can a coding agent fix accessibility when it is judged by independent user-path evidence instead of by its own summary?**

Blind Run is an experiment harness that gives [Kane CLI](https://github.com/LambdaTest/kane-cli) the same web task twice: once as a sighted browser user and once behind a blindfold — a black screen, no mouse, keyboard-only input, and screen-reader-style announcements. Confirmed application failures become a concise evidence brief for Claude Code, which edits the app; Kane then re-runs the blind task. Blind Run Theater replays the whole process from committed artifacts.

![Blind Run Theater replaying synchronized sighted and blind lanes](docs/assets/theater.gif)

> **Status:** built during the [KaneCLI Online Hackathon](https://www.kaneclihack.sh/) and now maintained as post-hackathon open-source work. It is a research prototype, not a certification tool. The newest strict evidence run demonstrates the loop **failing to reach a verified blind pass** even while the analyzer reports improvement; read [Results](#results-from-the-committed-runs) before relying on it.

## Why it matters

Coding agents can claim that they fixed accessibility, but their summaries are not evidence. Blind Run separates the roles:

1. **Kane acts as the user** and records what happened.
2. **Kane Analyzer inspects accessibility barriers** independently of the task verdict.
3. **Claude Code is prompted from a scoped failure brief** and edits the app.
4. **Kane re-tests the same user path** after each patch.
5. **Theater preserves the replay**, including failures and recorded discarded tries, so the result can be inspected instead of trusted.

The Encore demo app intentionally contains six planted barriers. That makes the harness easier to evaluate: we can compare what Kane and the analyzer report with barriers we know are present.

## Quick start: replay the committed evidence

No API keys or external agent credentials are needed for the demo replay.

```sh
git clone https://github.com/aldridge-fonseca/blind-run.git
cd blind-run
corepack enable
pnpm install --frozen-lockfile
pnpm demo
```

Open the printed Theater URL — normally <http://localhost:4320/?run=latest>.

The demo also builds two usable copies of Encore:

- `/encore-baseline/` — the intentionally inaccessible starting app;
- `/encore-fixed/` — the baseline plus the final agent patch from the newest complete run. In the strict run that patch is **not** a proven fix, because the final blind lane still failed.

Useful Theater shortcuts: `?` opens the shortcut list, `T` toggles idle-time skipping, `R` reveals the hidden page in the blind lane, and `V` cycles vision lenses.

## Results from the committed runs

The claims below come from artifacts committed under [`runs/`](runs). Times are Kane's reported lane durations, not wall-clock time for the whole orchestration.

| Evidence | `encore-2026-11-18` | `encore-2026-11-18-clean` |
|---|---:|---:|
| Role | initial proof of concept, explicitly superseded | stricter clean replication, featured by `?run=latest` |
| Sighted control | passed in 117.8 s | passed in 151.6 s |
| First blind lane | failed in 97.5 s with Kane `740` — confirmed product bug | failed in 133.7 s with Kane `740` — confirmed product bug |
| Fix attempts | 2 | 3 |
| Final blind lane | **passed** in 317.0 s with Kane `100` | **failed** in 433.3 s with Kane `710` — final verification / agent misstep |
| Agent activity | 72 turns, about $1.84 of Claude API usage | 22 turns, about $0.22 of Claude API usage |
| Kane usage recorded in manifests | about 286.93 credits | about 450.93 credits |

### What the passing run shows — and its caveats

In [`runs/encore-2026-11-18/`](runs/encore-2026-11-18), the first blind lane failed because keyboard traversal could not reach Friday or the seats. After two Claude Code attempts, the blind rerun completed the booking and Kane reported the required confirmation text.

That run remains valuable evidence, but it is marked `superseded` in its own manifest. The caveats are documented there: the agent prompt included common accessibility patterns, the app source still contained comments naming planted barriers, discarded blind tries were not fully replayable in Theater, and the final pass was not followed by a separate confirmation lane. It is therefore historical proof that the loop can close, not clean evidence that it closes reliably.

The manifest also says its superseded note and explore block were added by hand. Its 286.93-credit tally covers the original lanes, discarded tries and explore run; the analyzer probes later committed in that directory used a different five-condition setup and are not part of that tally.

### What the strict run shows

[`runs/encore-2026-11-18-clean/`](runs/encore-2026-11-18-clean) removed the barrier-naming source comments, used a generic fix prompt, kept discarded tries replayable, and preserved the agent's structured output. Before the loop Kane Analyzer failed all six positive accessibility conditions, consistent with the planted barriers being present. After the final patch it passed the `B1` seat-control and `B3` date-control conditions, while `B2`, `B4`, `B5` and `B6` still failed. More importantly, the end-to-end blind lane still failed after three patches.

That failure is the point of keeping the evidence. Kane classified the final failure as an automation/agent misstep, so it is not proof that the patched app remained inaccessible; it is proof that this run did not close the loop with independent user-path evidence. Analyzer improvement is not the same as task success, and a coding agent's summary is not the same as an independently verified user path. The `BLOCKED_NEEDS_HUMAN` file in that run is generated by Blind Run when the configured retry budget is exhausted; it is intentional evidence, not scratch clutter.

## How it works

```text
                  same task and success condition
                  ┌────────────────────────────┐
                  │                            │
        sighted Chrome + Kane CLI      blindfolded Chrome + Kane CLI
                  │                            │
                  └──────────┬─────────────────┘
                             │ NDJSON, frames, audio, lane manifests
                             ▼
                 application failure confirmed?
                             │ yes
                             ▼
               Claude Code receives a scoped brief
                             │
                             ▼
                     Vite rebuild + blind rerun
                             │ repeat up to the configured budget
                             ▼
                    Blind Run Theater replay
```

The pieces are:

- [`packages/blindrun`](packages/blindrun) — a zero-runtime-dependency Node.js CLI. It uses the Chrome DevTools Protocol to black out the page, block pointer input, force keyboard interaction, collect accessibility-tree announcements, and capture screenshots/audio evidence.
- [`apps/encore`](apps/encore) — the concert-booking test app. [`BARRIERS.md`](apps/encore/BARRIERS.md) documents the six intentionally planted barriers.
- [`apps/theater`](apps/theater) — the static replay UI. It synchronizes screenshots, key input, screen-reader audio, analyzer findings, diffs, agent output, and verdicts.
- [`runs`](runs) — committed evidence for real runs. Artifacts are treated as evidence and should not be edited to improve a result.
- [`apps/theater/fixtures`](apps/theater/fixtures) — small generated fixtures used when real runs are unavailable or for focused regression coverage.

## Run it on your own app

Requirements:

- Node.js 24 or newer;
- pnpm 12.18.0 or newer (Corepack can provide the pinned version);
- Chrome or Chromium;
- `flock` (standard on Linux) for serialized Kane calls, or `BLINDRUN_NO_LOCK=1` when you know only one blindrun process is running;
- Kane CLI, installed and authenticated according to its documentation;
- Claude Code, installed and authenticated according to its documentation;
- optionally, `ELEVENLABS_API_KEY` for generated voice audio.

Serve your app first, then record a pair of lanes:

```sh
cp .env.example .env   # optional; export variables yourself or set BLINDRUN_ENV_FILE=.env
pnpm install --frozen-lockfile

node packages/blindrun/bin/blindrun.js run \
  http://127.0.0.1:3000 \
  "Sign in and create a new project" \
  --expect "The project appears in the dashboard"
```

If the blind lane fails, run the repair loop from a disposable branch or copy of the target app. `fix` expects the app to be inside a git repository and edits its `src/` tree in place:

```sh
node packages/blindrun/bin/blindrun.js fix runs/<run-id> \
  --app /path/to/your/app \
  --build "pnpm build" \
  --serve "pnpm preview --port {port} --host 127.0.0.1"
```

`pnpm live` runs the built-in Encore experiment end to end. Use `pnpm blindrun --help` for the CLI's full options.

## Verification commands

The repository's baseline checks are:

```sh
pnpm install --frozen-lockfile
pnpm test
pnpm typecheck
pnpm build
```

CI additionally builds the Encore baseline/final apps, serves the Theater, checks the `?run=latest` deep link, and verifies that the built evidence index is present.

## Project layout

```text
apps/
  encore/     deliberately inaccessible concert-booking demo app
  mobile/     experimental native-shell work, not yet proven end to end
  theater/    replay UI and generated fixtures
packages/
  blindrun/   orchestration CLI and CDP blindfold implementation
runs/         committed real-run evidence
scripts/      CI and fixture helper scripts
tests/        evidence-integrity and unit tests
docs/         historical and experimental documentation
```

## Limitations

- **Not a screen-reader conformance suite.** The blind lane models keyboard-only use and screen-reader-style announcements through Chromium's accessibility tree. It is not NVDA, JAWS, VoiceOver, or a complete accessibility audit.
- **A pass is evidence, not proof.** Kane can misclassify outcomes, and one successful path does not make an app accessible.
- **Analyzer coverage is narrow.** In the Encore experiment the analyzer probes the planted barrier set; it does not detect every accessibility issue.
- **The repair loop is unreliable.** The strict committed run did not reach a verified blind pass after three attempts. Model choice, prompt quality, budgets, and Kane behavior all affect the result.
- **Mobile is experimental.** The Android/iOS shell work in [`docs/MOBILE.md`](docs/MOBILE.md) did not reach a completed Kane mobile run during the hackathon.
- **Evidence is preserved rather than normalized.** Raw Kane NDJSON is committed byte-exact; other historical artifacts include documented hand-added notes and machine-local paths. Those paths are evidence, not configuration examples.

## Documentation

- [Historical hackathon submission](docs/hackathon-submission.md)
- [Mobile experiment status](docs/MOBILE.md)
- [Encore's planted barriers](apps/encore/BARRIERS.md)
- [Contributing guide](CONTRIBUTING.md)
- [Security policy](SECURITY.md)

## Contributing

Issues and pull requests are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md), especially the evidence-integrity rules, and follow the [Contributor Covenant](CODE_OF_CONDUCT.md).

## License

[MIT](LICENSE)
