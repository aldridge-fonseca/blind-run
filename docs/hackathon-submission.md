# Historical hackathon submission

> **Post-hackathon note:** this document preserves what Blind Run was when it was entered in the [KaneCLI Online Hackathon](https://www.kaneclihack.sh/) (November 12–26, 2026). The current project documentation is the [README](../README.md); this page is historical context, not a judging checklist or a promise about the current state of the project.

## One sentence

Blind Run makes an AI browser agent use a web app the way a blind user does — black screen, mouse disabled, screen-reader announcements — and uses the resulting failure evidence to drive an accessibility-fix loop.

## What was built during the event

- **Encore**, a polished concert-booking demo app with intentionally planted accessibility barriers.
- **Blind Run**, a Node.js command-line harness that runs the same task with Kane CLI in sighted and blind modes, records machine-readable evidence, asks Claude Code to fix confirmed application failures, and re-tests the result.
- **Blind Run Theater**, a local replay UI that synchronizes screenshots, screen-reader audio, Kane actions, analyzer findings, fix attempts, and verdicts.
- Two committed Encore evidence runs: an initial proof of concept that reached a passing blind rerun, and a stricter clean replication that remained blocked after three fix attempts.
- An experimental Capacitor/mobile path. It is documented as unfinished because hosted Android emulation could not boot on the available CI hardware and the iOS simulator path did not reach a Kane run before the deadline.

## Hackathon constraints reflected in the repository

The repository began during the event, used Kane CLI for web verification, and kept the evidence needed to inspect claims rather than relying on a polished demo alone. The event also required a hosted demo video and launch posts; those external links are not preserved in this repository.

The original submission emphasized the first passing run. Post-hackathon review documented important caveats in `runs/encore-2026-11-18/run.json`: the agent prompt and app source made some barrier information easier to discover, discarded attempts were not fully replayable, and the superseded note/explore block were added to the manifest by hand. The stricter `runs/encore-2026-11-18-clean/` run is therefore the default Theater evidence.

## Why it remains relevant

The project is not a claim that accessibility can be fully automated. It is a reproducibility experiment: can agent-authored accessibility fixes be judged by independent, inspectable user-path evidence instead of by the agent's own summary? The committed runs show both the promise and the current limits of that loop.
