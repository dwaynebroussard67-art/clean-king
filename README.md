# Louisiana Commercial Janitor

**Our People Are Our Assets.** English/Spanish commercial janitorial site for Andy Merchant’s business in Lafayette, Louisiana. School and healthcare imagery is illustrative; it is not a client list, credential or claim of franchise affiliation. See [brand and owner research](docs/brand-and-owner.md).

**Start here for deployment: [Production launch checklist](PRODUCTION_LAUNCH.md).** Code and local tests do not provision a database, verify email delivery, approve employee monitoring or open hiring. Credentials never belong in Git. See [security policy](SECURITY.md).

| Destination | What happens |
| --- | --- |
| `/`, `/privacy` | Public company site and privacy/terms. Add `?lang=es` for Spanish. |
| `/apply`, `/quote` | Bilingual forms with server validation, Turnstile and retry reconciliation. Closed without configuration. Applying is not hiring and never creates an account. The offline quote planner neither sends a request nor estimates a price. |
| `/owner` | Approved owner email-link sign-in, selected-business inbox, last sign-in, delivery status and operations links. Owner status/clearance and onboarding-preparation changes remain audited. |
| `/owner/hiring` | **Separate** WebAuthn-protected private Careers desk. Its applications never enter the email outbox, assistant or scan roster. [Private hiring runbook](docs/hiring-launch.md). |
| **Ask Bubbles** · `/owner/assistant` | Visitors get a public site guide (clearly labeled offline or AI). The MFA-verified owner connects the model, sets public/private instructions and separate quotas, and uses private chat. [Connect Bubbles](docs/bubbles-launch.md). |
| `/crew/referrals` | Approved employees can issue and revoke optional one-use Andy Careers invitations when enabled. No code is needed to apply. |
| `/owner/sites`, `/owner/scans` | Invite workers, create sites/area schedules, assign shifts, rotate and print labels; check completions by site and local date or download CSV. |
| `/crew/scan`, `/s/[token]` | An enrolled worker opens a printed QR, signs in, reads the notice and confirms the scan. Built-in QR detection where supported; otherwise use the phone’s camera app. No manual code entry. |
| `/owner/onboarding`, `/onboard` | Owner issues a one-time link for selected employee fields; worker submits them without logging in. Owner sees masks and needs additional verification to reveal a value. |
| `/owner/security` | Supabase authenticator enrollment/challenge. Sensitive vault routes require a verified TOTP factor and a signed AAL2 session. |
| `/api/health` | Liveness only: 200, empty body. Not a database or provider readiness claim. |

## Run and verify

Node 22, Next.js 16 App Router, React 19, JavaScript, Supabase SSR, Zod, Turnstile and Resend. Start without `.env.local` to see the public site with collection closed. For integration work, copy `.env.example` to `.env.local` and use a **separate test project** and fictional records.

```sh
npm ci
npm run dev                      # http://localhost:3000
npm test                         # handlers, crypto, actual SQL/grants/RLS in PGlite
npm run build
npm run test:production          # next start; synthetic switches, no provider calls
npx playwright install chromium # --with-deps on a new Linux runner
npm run test:e2e                 # phone-sized UI, local provider/HTTP fixtures
npm run test:hiring-ui           # separate production-build private desk fixture
npm run test:careers-preview     # credential-free, non-submitting application review
npm audit --audit-level=moderate
npm run audit:secrets            # checks tracked files, not a guarantee of absence
```

## Operational boundaries

- **One deployment per canonical business origin.** The server resolves public submissions from `APP_ORIGIN`; a missing/ambiguous binding fails closed. Owner dashboards use their session and selected active organization. Privileged commands receive verified server-derived actor/organization IDs. Employees currently belong to **one** franchise each; the new Bubbles dashboard keeps settings, encrypted provider keys and admission per canonical business. It does not use legacy singleton assistant settings.
- **Two hiring paths, never both for one submission.** With a dedicated `HIRING_SUPABASE_*` binding or either private hiring switch enabled, `/apply` uses that desk only; incomplete approvals close the form rather than falling back. With private hiring deselected and shared intake explicitly enabled, `/api/intake` uses the operational applicants/leads tables. Both shared tables enqueue a durable job on insert. Only shared intake sends the opted-in owner emails. Quotes remain independent of private Careers. To pause only private Careers, leave review enabled and close its DB switch.
- **No public sign-up or SMS.** Email magic links use `shouldCreateUser:false`; only a verified owner can invite a worker with `admin.inviteUserByEmail`. No 10DLC registration, SMS OTP, payroll, employment verification or automatic assignment. Hire/preparation notes do not enroll a worker. The operations session is HttpOnly, signed and bound to the Supabase identity and session, with **15 min idle / 8 h absolute** limits. Sensitive reveals additionally require an allowed audit reason and sign-in within **5 min** in this session. The independent hiring desk retains its stronger device-specific gate; it does not share this session.
- **QR labels are not physical-presence proof.** Generate 32 random bytes; store only SHA-256. Print at creation or rotate selected labels for a replacement sheet (old ones stop working). The database supplies time, assignment, local weekday/window and duplicate checks. `America/Chicago` default; overnight windows use the starting weekday. A repeat within 30 min is rejected. Required cart/supply confirmation is per assignment. Previous accepted scan gaps and medians are timing estimates, not measured labor. Flags never change pay, employment or clearance. A photo taken elsewhere can still scan during the window: review soft signals and spot checks, not automatic discipline. Rotating displays are **not implemented**.
- **Location is optional and scan-only.** No background/geofence watch, photos or travel history. Store coarse coordinates only for an assigned scan; no raw IP or device fingerprint in scan records. Immutable events are not editable by application roles. Review the monitoring notice and retention of employment records with counsel.
- **Storage and deletion.** Tier-2 values use an org-specific wrapped DEK and an external KEK. Issue tokens are hashed; fields are posted, never put into a query string. Reveals and deletes are audited without plaintext. Daily retention handles expired intake (default 12 months) and its dependent delivery/referral rows; preserves held, hired and onboarding-linked records. Private hiring has no hire transition: set a hold for external employment links. Employment records, backups and mailboxes have separate retention requirements.
- **Synthetic surfaces.** `/workspace`, `/pitch` and pitch assets are not public production pages. Use local development or intentionally enabled, access-protected Vercel Preview with synthetic data only. Shared-table referrals remain development-only; private Careers referrals have their own production opt-in. Assistant features are optional and off by default; approve provider data handling separately. There are no real training videos or automated shift offers.

The package’s intended GitHub slug is `louisiana-commercial-janitor`. Renaming the remote repository requires its administrator; changing this checkout does not rename the repository or deployment.
