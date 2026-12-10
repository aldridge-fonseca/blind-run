# blindrun

**Your app works when you can see it. `blindrun` tests whether the same path works with your eyes closed.**

`blindrun` gives [Kane CLI](https://github.com/LambdaTest/kane-cli) the same task twice: once as a sighted user, and once as a blind user (black screenshots, mouse blocked, keyboard only; Kane can still read the DOM and accessibility tree, as a screen reader does). It records what a screen reader would say at every focus change. When the blind run fails, it hands Kane's verdict to Claude Code, rebuilds the app and makes Kane run the task blind again. A fix only counts when that rerun passes; the strict committed demo shows that the loop can also exhaust its retries and stay blocked.

## Requirements

- Node.js 24+, Google Chrome (headless is fine), and `flock` for serialized Kane calls (standard on Linux)
- Kane CLI 0.10+, logged in (`kane-cli whoami`)
- Claude Code (`claude`) for `fix` and `demo`
- `ELEVENLABS_API_KEY` for `voice` (optional)

No runtime npm dependencies. From the repo root: `node packages/blindrun/bin/blindrun.js --help` (or `pnpm --filter @blind-run/blindrun exec blindrun --help`).

## Commands

```sh
# Sighted + blind lanes on any URL
blindrun run http://127.0.0.1:4310/ "Book 2 seats in row F for Friday's show." \
  --expect "You're going!" --out runs/my-check

# Close the loop in a disposable checkout: Claude Code fixes <app>/src,
# the app is rebuilt and Kane reruns blind (≤ 3 attempts)
blindrun fix runs/my-check --app /path/to/app --build "pnpm build" --serve "pnpm preview --port {port}"

# The showcase, end to end, from the pinned Encore baseline commit
blindrun demo

# Screen-reader voice for a run (ElevenLabs, cached by text hash)
blindrun voice runs/my-check

# kane-cli explore, local and read-only
blindrun explore http://127.0.0.1:4310/
```

## How it works

**What the blindfold does, exactly.** Kane's screenshots are black and the mouse is blocked. Kane can still read the page's DOM and accessibility tree, the way a screen reader does. So a blind lane tests whether the task can be done by keyboard, through what the page exposes to assistive technology. It is not a test with a real screen reader, and Kane does not hear the voice.

**Blind lane.** Each lane gets its own headless Chrome. `blindrun` attaches over CDP with auto-attach, so it covers every page, including the one Kane opens. Before any page script runs, it injects two scripts:

- The **blindfold** blocks pointer, mouse and wheel input, including script clicks (`element.click()`). A click only passes when it is a keyboard activation: trusted, `detail === 0` and not preceded by a pointer press. It paints a black `html::after` overlay and also blacks out top-layer content (modal `<dialog>`, popovers, fullscreen), so Kane's screenshots really are black.
- The **screen-reader hooks** report every `focusin`, with the element's bounding box, and every live-region change. For each one, `blindrun` reads the node from Chrome's accessibility tree (`Accessibility.getPartialAXTree`) and writes an NVDA-style line: `button`, `Card number, edit, blank`, `Seat F14, button, not pressed`. An icon-only button really is announced as just "button".

Kane attaches to the same Chrome with `--cdp-endpoint` and runs with `--agent --bug-detection continue --assertion-mode dom`. Its NDJSON is saved byte for byte. A confirmed keyboard barrier comes back as `result_code 740` (`assertion_error.confirmed_product_bug`) with a verdict: bug title, root cause, suggestion and relevant steps. Kane's final check reads the page text (a DOM assertion), not pixels.

**Fix loop.** `fix-N/brief.md` holds only Kane's evidence: its verdict, its steps and what the screen reader said. The prompt adds scope rules (edit only this directory, no test hooks, keep the confirmation text, you cannot run commands) and nothing else: no list of accessibility patterns. The exact prompt is saved as `fix-N/prompt.md`. Claude Code then runs headless with its working directory set to the app's `src/`:

```
claude -p "<prompt.md>" --restricted --safe-mode --strict-mcp-config --no-session-persistence \
  --permission-mode acceptEdits --permission-prompts none \
  --tools Read,Edit,Write,Glob,Grep --disallowedTools "Bash,WebFetch,WebSearch,Task,Read(//<repo>/**),..." \
  --output-format stream-json --verbose
```

- `--restricted` removes Bash and every other code-running tool, ignores user and project settings, and confines the file tools to the working directory.
- `--disallowedTools` also denies every file tool on the repository checkout and on Blind Run itself (`fix`: the run directory and Blind Run).
- `--permission-prompts none` denies anything that would prompt.

Afterwards `blindrun` compares `git status` with a snapshot taken before the agent ran. Any new change outside `src/` (the run directory excluded) is reverted and the attempt is void; the loop goes on. It saves the diff, the raw `agent.stream.jsonl` and a readable `agent.log`, rebuilds, restarts the app and reruns the blind lane in `fix-N/`.

**Every Kane run is kept.** If Kane blames its own run (a failure whose verdict family is not `application_issue` and not confirmed), the blind task runs once more as `fix-N/recheck/`. A pass is confirmed by a second, independent blind run (`fix-N/confirm/`; `demo` does this by default, `fix --confirm`). Each try is its own lane in `run.json` and the Theater replays all of them. If no attempt is green after three tries, it writes `BLOCKED_NEEDS_HUMAN`.

**`fix` on your own app.** Use a disposable branch or copy: the agent edits `<app>/src` in place, and `<app>` must be inside a git repository. `--serve` starts the rebuilt app; `{port}` in it (and `$PORT`) is the port of the run's URL, or `--port`. The default is `pnpm preview --port {port} --host 127.0.0.1`.

**Demo.** `blindrun demo` exports `apps/encore` at commit `a1dbe7294c8935e4165bf44288061ad0f77f1beb` (`git archive`) into a fresh git repo with one commit and no history, so the planted-barrier docs, tests, committed runs and Blind Run are not even on disk next to the agent. It builds and serves Encore on :4310, then:

1. audits the planted barriers with its own CDP probe (`audit/before.json`), and asks Kane's analyzer to judge one condition per barrier (`kane-cli run --analyzer-only --condition ...`, on a page driven to an open checkout);
2. optionally runs `kane-cli explore` (`--explore-project <id>`), recorded as Kane's raw axe-core findings;
3. runs the sighted and blind lanes and the fix loop;
4. audits and asks the analyzer again, writes `fix.patch`, and voices the blind lanes.

A barrier is marked fixed only on Kane evidence: the analyzer judged its condition false before and true after, or the barrier blocks the task and Kane's blind run passed. `run.json` is written entirely by this command; `tests/runs.test.mjs` re-derives its totals and barrier verdicts from the files next to it.

**Kane lock.** Every `kane-cli` call is wrapped in `flock $BLINDRUN_KANE_LOCK` (default `/tmp/blindrun-kane.lock`), so parallel jobs never share a Kane session.

**Environment.** `ELEVENLABS_API_KEY` from the environment, or from a dotenv file named by `BLINDRUN_ENV_FILE`. `CHROME_PATH` overrides `google-chrome`. Chrome runs with `--password-store=basic`: on Linux desktops the default keyring lookup can stall every first navigation by about 24 s.

## Artifacts

Everything is plain files that the Theater (`apps/theater`) replays without keys. See [ARTIFACTS.md](./ARTIFACTS.md).
