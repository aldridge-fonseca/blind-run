# Contributing

Thanks for contributing to Blind Run. The project is small and evidence-driven: changes should make the harness easier to understand, reproduce, or extend without overstating what the committed runs prove.

## Development setup

Requirements: Node.js 24 or newer and pnpm 12.18.0 or newer. Corepack is the easiest way to get the pinned pnpm version.

```sh
corepack enable
pnpm install --frozen-lockfile
pnpm test
pnpm typecheck
pnpm build
```

Useful local commands:

```sh
pnpm demo       # build and serve the Theater plus baseline/final Encore apps
pnpm live       # run the built-in Encore experiment end to end (requires Kane and Claude)
pnpm blindrun   # CLI help
```

A real run also needs Kane CLI, Claude Code, Chrome, and the credentials described in the README. Never commit real `.env` files or credentials.

## Evidence rules

Files under `runs/` and `apps/theater/fixtures/` are test fixtures and public evidence, not ordinary build output.

- Do not edit existing run artifacts to improve a result.
- Keep evidence byte-exact unless a PR explicitly explains a redaction or correction.
- If you add a run, include the files the Theater needs: `run.json`, lane metadata, Kane NDJSON, screenshots or frame manifests, and agent evidence where applicable.
- Large recordings should be justified in the PR. Prefer pruning redundant scratch artifacts before committing.

## Code style

- TypeScript and JavaScript use two-space indentation; `.editorconfig` captures the baseline formatting rules.
- Prefer small, dependency-light changes. `packages/blindrun` intentionally has no runtime npm dependencies.
- Keep comments focused on non-obvious behavior.
- Do not hard-code personal machine paths. Use configuration, environment variables, or paths relative to the repository.

## Pull requests

- Open one focused PR against `main` with a clear summary and verification output.
- Fill in the PR template, especially the evidence-impact and security sections.
- CI must pass before review.
- Do not force-push branches that other people may be reviewing unless a maintainer asks for it.

## Accessibility work

Blind Run is about accessibility evidence. Theater UI changes should preserve keyboard access, focus visibility, screen-reader announcements, and reduced-motion behavior. If you cannot test with a screen reader, say so in the PR.

## Code of conduct and security

Participation is governed by the [Contributor Covenant](CODE_OF_CONDUCT.md). Report vulnerabilities privately as described in [SECURITY.md](SECURITY.md).
