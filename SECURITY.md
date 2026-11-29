# Security policy

## Status

Operations collection and email sign-in are opt-in production capabilities, not live-service assurances. Do not collect real data before completing [the production launch gates](PRODUCTION_LAUNCH.md). The [private hiring desk](docs/hiring-launch.md) has independent WebAuthn and database gates. Nothing in a preview should use production credentials.

## Reporting a vulnerability

Do not open a public issue for a suspected vulnerability, and do not include real personal data in any report.

Report privately via a [GitHub security advisory](https://github.com/dwaynebroussard67-art/clean-king/security/advisories/new) on this repository, or by contacting the repository owner listed in `CODEOWNERS` (`@dwaynebroussard67-art`) through GitHub.

Include: affected file/route/migration, impact, and a reproduction using synthetic data only. You will get an acknowledgement from the repository owner; there is no staffed 24/7 security team yet, and no guaranteed response time. Coordinated disclosure is appreciated; we will credit reporters unless they prefer otherwise.

## Scope

In scope: everything in this repository — Next.js app, server actions and route handlers, SQL migrations and RLS policies, CI, and documented operational procedures.

Out of scope: attacks against the public internet at large, social engineering, physical access, and any third-party service (Supabase, Cloudflare, Vercel, email/SMS providers) used only after the owner's explicit, separate approval.

## Safe handling rules for anyone working in this repository

- Never commit secrets, `.env` files, service-role keys, or real applicant/employee/customer data.
- Keep synthetic walkthroughs isolated. Verify owner authorization, notices, retention, ingress throttling and log redaction before enabling an operational path.
- Treat the owner emergency stop as a one-way safety control: it must remain effective for every owner-facing path.
- Use [the current launch checklist](PRODUCTION_LAUNCH.md) rather than historical demo readiness claims.

## Incident response

There is no staffed on-call rotation. If a suspected incident occurs in any environment: engage the repository owner immediately, engage the emergency stop (`owner_access_control.enabled = false`) for owner-facing access, preserve logs and audit evidence, and do not attempt silent remediation. A post-incident review should be documented privately, without personal data.
