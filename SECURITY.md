# Security policy

## Reporting a vulnerability

Do not open a public issue for a security problem. Use GitHub's private vulnerability reporting for this repository
(Security tab, "Report a vulnerability"), or contact the repository owner directly.

Please include what you found, how to reproduce it, and what it could expose. Do not include real customer data, real
credentials or access tokens in the report.

Only the `main` branch is supported. A fix is released from `main`.

## What protects the service

- **Sign-in**: one-time codes and passwords are limited per account, and requests are limited per client address.
  Sessions use HttpOnly, Secure, SameSite=Strict cookies with a CSRF token, or a bearer token for other clients.
- **Data**: every query is scoped to what the caller may reach; money and evidence files are private by default.
  Push tokens and second-factor secrets are encrypted at rest with `MFA_KEY`.
- **Process**: the API and worker run as an unprivileged user on a read-only filesystem with no extra capabilities.
  Production refuses to start without a valid `MFA_KEY`.
- **Delivery**: pull requests run secret scanning, a dependency audit, vulnerability scans of the image and the
  Terraform files, and the full test suite. Code scanning and dependency review run too once the repository variable
  `ENABLE_ADVANCED_SECURITY` is `true` (they need a public repository or GitHub Advanced Security). Releases deploy an image by digest through a protected environment.

See `docs/deploy/configuration.md` for the settings and `.trivyignore.yaml` and `.gitleaksignore` for the findings that
were reviewed and accepted, each with its reason.
