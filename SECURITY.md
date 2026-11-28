# Security Policy

## Supported Versions

Security fixes are applied to the latest commit on the `main` branch.

| Version | Supported |
| ------- | --------- |
| `main`  | Yes       |

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

Instead, report vulnerabilities privately using **GitHub Security Advisories** ("Report a vulnerability" under the **Security** tab of this repository).

Please include:
- A clear description of the vulnerability and its potential impact
- Steps to reproduce or a minimal proof of concept
- Any suggested remediation if known

We aim to acknowledge reports within 48 hours and publish a fix as quickly as possible.

## Production Deployment Security Checklist

Before exposing an instance to the internet:
1. Set `NODE_ENV=production` and never enable `CRM_DEV_AUTO_LOGIN`.
2. Generate unique 32-byte hex values for `CRM_ENCRYPTION_KEY` and `CRM_SESSION_SECRET`.
3. Set `CLIENT_SITE_ORIGIN` explicitly to your client's HTTPS origin (no wildcards).
4. Set `TRUST_PROXY=true` **only** behind a trusted reverse proxy (e.g., Caddy/Nginx) that strips incoming `X-Forwarded-For` headers.
5. Enroll TOTP 2FA on every account and store the 8 recovery codes offline.
6. Schedule encrypted off-site backups using `deploy/encrypted-backup.mjs`.
