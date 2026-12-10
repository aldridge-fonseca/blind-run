# Committed run evidence

This directory contains real run artifacts used by the tests and Blind Run Theater. They are evidence, not generated scratch output. Do not edit existing artifacts to make a result look better; any necessary redaction or correction must be documented in the PR that makes it.

## Encore web runs

- [`encore-2026-11-18/`](encore-2026-11-18/) — the initial proof of concept. Its final blind lane passed, but its manifest marks it superseded because the experiment controls were weaker and its superseded note/explore block were added by hand. The analyzer probes in that directory were committed later and are not part of the original run tally.
- [`encore-2026-11-18-clean/`](encore-2026-11-18-clean/) — the stricter featured run used by `?run=latest`. It keeps automation-failed first tries and rechecks replayable, preserves the exact agent prompt/output, and ends blocked after three attempts. Its `BLOCKED_NEEDS_HUMAN` marker is generated intentionally when the retry budget is exhausted.

The screenshot and audio files make the evidence self-contained and let the Theater run without credentials. The web runs contain about 22 MB of logical file content, but only about 9.5 MB of unique blob data before git delta compression because repeated black frames are identical. The complete canonical web runs therefore stay in the repository rather than being split into a release asset.

## Mobile evidence

[`mobile-2026-11-18/`](mobile-2026-11-18/) records the incomplete hosted-CI mobile experiment. It contains logs rather than a completed mobile objective; see [`../docs/MOBILE.md`](../docs/MOBILE.md).

## Scratch output

New local runs belong in ignored `runs/_scratch/` until they are intentionally curated and committed.
