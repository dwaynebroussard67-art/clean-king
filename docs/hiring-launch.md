# Opening Careers for Louisiana Commercial Janitor

**Applicant:** Careers → `/apply` (Spanish: `/apply?lang=es`). **Andy:** Owner access → `/owner/hiring`. The first collects an application; the second is a read-only inbox. Neither is `/workspace`. No one is hired, messaged or given an account when an application is submitted.

## Where do applications go?

For this site the selected hiring project is **Andy**. The live form's availability check, the submit endpoint and the reviewer's sign-in/inbox must all use that project. Keep the site's existing operations database settings unchanged. In **Vercel → clean-king → Settings → Environment Variables → Production**, use:

| Variable | Value source |
| --- | --- |
| `HIRING_SUPABASE_URL` | Andy's Project URL (for this site: `https://gbzmfkvimzpilrlmhpef.supabase.co`). |
| `HIRING_SUPABASE_PUBLISHABLE_KEY` | Andy → Project Settings → API Keys → publishable key (or legacy **anon**, not service role). |
| `HIRING_SUPABASE_SERVICE_ROLE_KEY` | Andy's server secret key (or legacy **service_role**). Store as sensitive in Vercel. Never give this to an employee. |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` | A real Cloudflare Turnstile widget registered for `clean-king-sand.vercel.app`; store the second value as sensitive. |

Set these in the dashboards, **not** in chat or Git. This release requires an explicit `HIRING_SUPABASE_*` binding even if an installation intentionally uses the same project for both roles. An incomplete binding cannot fall back to operations. Deploy this code with **review only** first: older deployments do not read those three variables. The private desk does not use shared application email, quote or employee sign-in switches.

**Do I need an employee reference key?** No. When Careers is open, anyone can apply directly. When employee invitations are enabled, an approved employee signs into Andy's Careers project at **Employee referrals** (`/crew/referrals`) → **Create invitation**, then copies the one-use link or manual code and shares it privately. Links expire in seven days. This is not an employee login, onboarding token or AI key. If a code is invalid or used, remove it and apply without it. An employee cannot read an application or applicant contact details.

**Trying the form in Arena:** In the local, credential-free `LCJ_ARENA_PREVIEW=1` development server, open Careers → `/apply`. Use fictional details to review and edit in either language. There is no verification widget, submit action, receipt or saved application. This mode is never offered in production or on a Vercel Preview deployment. Seeing it is not a live launch check.

## What the owner needs to confirm

- Confirm Andy's private sign-in address directly with him. Separately approve a monitored **public** email for applicants' privacy questions. Use the same address only if Andy approves publishing it. Never use contact details found under another business.
- Confirm the questions and translations, who will check the inbox, and a retention/deletion schedule appropriate to the business's employment-record obligations. Have a process to verify requests, honor legal holds and address backups. The software does **not** promise automatic deletion on a particular date.
- Authorize the production site, database and hosting providers. Store keys in the host's secret settings, not chat, tickets or Git. Andy does not need database administrator access.

## Operator setup — keep collection closed

1. Confirm the canonical HTTPS origin and the **hiring** Supabase project, not the operations project. The site identified for this work is `https://clean-king-sand.vercel.app`; review the binding again before changing domains. Check the deployed migration history and schema **by name and content**. On an existing installation with the prior organization/access-control migrations, review and apply `supabase/migrations/20261128000000_private_hiring.sql` and (for optional referrals) `supabase/migrations/20261128060000_private_referrals.sql` **only if missing** through the migration workflow. Do not replay the old migration chain or adopt existing rows. The new schema is empty, has no table grants to API roles, and must not be added to PostgREST's exposed schemas. Check backup/restore and restrict operator/log access.
2. Verify that the project's managed Auth supports **WebAuthn MFA enrollment and verification**, with RP ID equal to the canonical hostname and allowed origin equal to `APP_ORIGIN`. A primary-passkey toggle, TOTP, email OTP or password alone is not a substitute. If unavailable on the project/plan, **stop**; don't relax the database check. Restrict public signups, configure provider login abuse limits, and provision Andy's confirmed Auth account/password using an approved private channel. The private desk has no sign-up or automatic owner promotion. The separate operations magic-link requester does not grant private hiring access.
3. In an administrator-only SQL session, create or confirm **exactly one** active `public.organizations` row for the canonical origin, with name `Louisiana Commercial Janitor`, an appropriate unique slug, and `owner_id` equal to Andy's verified **Auth user UUID**. Never guess a user ID. Insert a row into `lcj_hiring.sites(organization_id, reviewer_id)` using those verified IDs. Defaults leave `approved_factor_id` null and `applications_open=false`. **Do not grant `service_role` or broad operations membership merely to review applications.** A separately authorized operations owner may also be the designated reviewer. A previously suspended owner membership must be resolved by an authorized operator, not worked around.
4. In **Vercel Production only**, set `APP_ORIGIN`, `HIRING_SUPABASE_URL`, the hiring project's `HIRING_SUPABASE_PUBLISHABLE_KEY`, and `HIRING_REVIEW_ENABLED=true`. Redeploy. Leave `HIRING_APPLICATIONS_ENABLED=false`. On the canonical site Andy signs in at `/owner/hiring` and chooses **Register device**. Registration doesn't expose applications. In a trusted channel verify the account and factor with Andy, not just a friendly device name. For a syncable passkey the credential may be available on multiple devices; use a hardware-bound key if physical-device binding is required.
5. Approve only that verified WebAuthn factor. The following is a **parameterized operator template**, not a seed: bind `$1` to the verified organization UUID and `$2` to the device's verified factor UUID. Confirm exactly one row changed.

   ```sql
   update lcj_hiring.sites h set approved_factor_id=f.id, approved_at=now()
   from auth.mfa_factors f
   where h.organization_id=$1 and f.id=$2 and f.user_id=h.reviewer_id
     and f.factor_type='webauthn' and f.status='verified';
   ```

   Have Andy sign out, sign back in and verify the approved device. He must see the empty hiring inbox before collection starts. Each read checks the live Auth session, signed `aal2`, the approved factor and recent WebAuthn verification. Approval expires after 90 days. The desk is memory-only and signs out after 15 minutes; reloading it requires signing in again. Expiry of an approved factor closes new submissions as well as review.
6. Register a **real** Cloudflare Turnstile widget for the exact hostname. Set `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, server-only `TURNSTILE_SECRET_KEY`, server-only `HIRING_SUPABASE_SERVICE_ROLE_KEY`, and the owner-approved `HIRING_CONTACT_EMAIL`. Never put either secret in a `NEXT_PUBLIC_` variable. Deploy again after changing public build-time settings. Configure ingress throttling for `/api/hiring/apply` at the host/WAF before launch and monitor aggregate failures (not request bodies). In addition to Turnstile, Postgres admits at most 60 new applications per business in a rolling hour and 3 per normalized phone per business in 24 hours, serialized across server instances. Identical retries are not counted again.

## Optional employee invitations on Andy

- **Prepared, not open:** on Andy, the private hiring and referral schemas were installed without a site binding, Auth account, membership grant, or open switch. Vercel Production has Andy’s hiring URL and publishable browser key. These preparations alone do not enable collection or invitations. Check the live state again when opening.
- Verify each employee's Andy Auth identity and authorization privately. An operator links an **approved active employee membership on Andy** to the same organization as the hiring site. Never import a service key, match identities by email across projects, auto-enroll a candidate, or copy applicant details into operations.
- To enable invitations after the hiring desk is ready: set `HIRING_REFERRALS_ENABLED=true` in Vercel **Production**, redeploy and set `lcj_hiring.sites.referrals_open=true` **for the verified organization only**. The application can open without referrals; if referral setup is missing the ordinary application stays available. Set the database referral switch false to stop issuance and redemption immediately. Pausing hiring also stops both.
- Test direct application and a privately shared `#ref=…` link. The code is stripped from the address bar; only a digest reaches the database. Issuance is limited to 10/employee/business in 24 hours. Employees can revoke unused invitations after signing in again but cannot recover a raw code. In one DB transaction, a successful submission marks the invitation used and records its credit. An identical retry does not consume another invitation; an expired/revoked/used code must not silently lose the referral or create an application. Only the device-verified reviewer sees the referring employee ID in the inbox. Agree on a retention period for invitations/attributions as well as applications.

## Synthetic drill before public opening

Use an access-restricted, owner-approved test deployment with its **own** canonical origin/database first. For final verification on the actual origin, restrict `/apply` **and** `/api/hiring/apply` to testers at the hosting edge during the drill. Test behind the real HTTPS origin, not a preview alias or the example workspace.

- Set `HIRING_APPLICATIONS_ENABLED=true` in Production, redeploy, then set the verified site's `applications_open=true` in the DB. Both gates, an active unique business, the approved reviewer/factor, and the disengaged emergency stop are required. Do not turn on the legacy flags.
- Submit **fictional** data in English and Spanish, review/edit before sending, and see the receipt. Sign in with Andy's approved device and verify the submitted fields in `/owner/hiring`. Confirm a retry does not create a second record. Unauthorized accounts, password-only sessions, other businesses and signed-out visitors must not see records. In a hiring-only deployment verify `/quote` only plans, `/workspace` is not public and no notifications, SMS or employee records were created. Remove only the identified synthetic records after the drill.
- Confirm the public privacy contact works and Andy can check the inbox routinely. If *all* checks pass and the owner approves opening, remove the temporary tester-only edge rule; retain ingress rate limiting. If any check fails, close intake instead. Local tests do not establish live provider readiness.

## Pause, revoke and remove data

- **Pause hiring immediately:** set `lcj_hiring.sites.applications_open=false` for this organization. Future POSTs are rejected even from an already-open form; the inbox still works. For a longer closure also set `HIRING_APPLICATIONS_ENABLED=false` and redeploy.
- **Revoke reviewer access:** set the binding's `active=false` (or clear both `approved_factor_id` and `approved_at`); revoke sessions/device at the Auth provider. The existing workspace-wide `owner_access_control` emergency stop also blocks reads and new writes. Changing a Vercel flag alone is **not** DB-level revocation. Never bypass an intentional emergency stop to restore intake.
- **Retention/deletion:** a privileged operator verifies the request through the business contact, checks retention/legal holds, and deletes only the verified record(s) in `lcj_hiring.applications`, scoping by **both** `organization_id` and record `id`. Include backup expiry in the business process. Do not copy application details into logs, chat, support tickets, email or the demo. This hiring-only migration does not backfill or purge. The [operations retention job](../PRODUCTION_LAUNCH.md) cannot purge records in a separate hiring project. Define a retention/holds and backup-expiry procedure on **Andy** before opening.

Local checks: `npm test` (including the synthetic HTTP → Postgres → authorized review flow), `npm run build`, `npm run test:production`, `npm run test:e2e`, `npm run test:hiring-ui` (production browser build with distinct synthetic hiring and operations projects), and `npm run test:careers-preview` (local-only review, no submissions). None uses live applicant data or performs a real WebAuthn enrollment.
