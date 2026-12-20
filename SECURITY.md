# Security Policy

## Supported versions

Blind Run is maintained from the `main` branch. Security fixes are applied there first; older hackathon branches and committed run evidence are not supported release lines.

## Reporting a vulnerability

Please do not open a public issue for a vulnerability, credential leak, or exploit path.

Report it privately to the repository owner through GitHub's private vulnerability reporting when that feature is available for this repository. If private reporting is unavailable, contact [@aldridge-fonseca](https://github.com/aldridge-fonseca) through a private channel you already have with them and include:

- the affected commit or release;
- steps to reproduce the issue;
- the impact and any relevant logs, redacted as needed; and
- whether public disclosure timing matters.

## Credential handling

Never commit real `.env` files, API keys, session cookies, or tokens. `.env.example` is the only intended environment file in version control. If you believe a credential has been committed, treat it as compromised and rotate it, even if it is later removed in a newer commit.
