# Prospect OS Phase 3 — Foundation notes (Part 1)

Date: 11 Dec 2026. Branch `phase3-hubspot-breadth`, based on `main` at
`1c4eb1c` (PR #40 merge; Phase 2 merged). Plan:
`prospect-os-crm-phase3-implementation-plan-2026-12-11.md` (§ references below
are to that plan). Wilson approved the plan, all §9 recommended defaults, the
migration as a file only, and cloned-repo work. This part builds foundation
only: verification, the §3.5 audit, the session-expiry fix, the §5 migration
file, and the privacy-page extension. §3.1–§3.7 features build on this later.
Nothing here is pushed, merged, deployed, or applied to live data.

## §2 verification — what already exists on main (per §3 item)

Verified by reading the code at `1c4eb1c`, not by assuming the plan's §2 list.

| Item | Status | Evidence |
|---|---|---|
| §3.1 Workflows | **Partial** | Narrow automation exists: `supabase/migrations/202612100001_crm_automations.sql` (`crm_automation_rules`, one trigger `ticket_created` → one action `create_follow_up_task`), `app/api/crm/automations/route.ts` (hard-codes that trigger/action), `components/crm-automations.tsx`. No conditions, no run log, no `lib/workflows.ts`. Extend, do not replace. |
| §3.2 Meeting scheduler | **Partial** | Alghahim's own global booking works: `lib/meetings.ts` (30-min slots 09:00–16:30 EAT, 4 meeting types, 2h lead, 30 days, `buildIcs`), `app/api/meetings/route.ts` (rate limit, Resend confirmation). No workspace/user scoping anywhere in the route; no booking pages, no prospect linking. Calendar exists separately: `app/api/calendar/route.ts`, `components/calendar-workspace.tsx`, `app/api/email-calendar/`, `lib/email-calendar-oauth.ts`. |
| §3.3 Forms / landing pages | **Missing** (as a customer product) | Only Alghahim's own marketing-site pieces: `components/marketing/contact-form.tsx`, `listing-form.tsx`, `landing-page.tsx`. No `app/api/forms/`, no form builder, no `forms`/`form_submissions` tables. |
| §3.4 Live chat | **Missing** | Support surfaces exist (`app/api/support/voice/`, `components/support-workspace.tsx`, `components/voice-support.tsx`) but there is no chat widget, no agent inbox, no chat tables. `crm_tickets` exists only in unapplied optional migration `202612090004`; live chat must not depend on it (§5.2 — still not applied, not touched). |
| §3.5 LinkedIn / Meta | **Partial — more exists than the plan assumed** | Full OAuth + posting + Meta ads code exists. See audit below. |
| §3.6 Dashboard | **Partial** | `app/api/analytics/pipeline/route.ts`, `app/api/dashboard/route.ts`, `components/pipeline-analytics.tsx`, `components/reports-view.tsx`, `components/crm-report-summary.tsx`, `components/sales-dashboard.tsx` (rendered from `components/media-manager.tsx`). Phase 2 added `app/api/deals/forecast/route.ts`, `lib/deals.ts`, `lib/lead-score.ts`, triage (`app/api/triage/`). The one fixed Overview that agrees with board/Reports/forecast is still to build on top of these; do not rebuild reporting. |
| §3.6 Custom fields | **Missing** | No custom-field tables, API, or UI anywhere in `app/`, `components/`, `lib/`. |
| §3.7 Data hygiene | **Missing** (rules exist, view does not) | Dedupe rules exist in `lib/import-dedupe.ts` (Phase 1) and triage pattern in Phase 2, but no duplicates view, no merge/archive, no stale flags. |
| Privacy page | **Exists** | `app/privacy/page.tsx` ("Privacy and your choices", last updated 9 Dec 2026, removal/opt-out by email to info@alghahim.co.ke). Extended in this part to cover chat, forms and social connections (§9 Q11). Whether removal requests are actioned in practice, and live status, cannot be verified from the repo. |
| Tests | **Exists** | `tests/` — 285 tests at PR #40 (`vitest run`). |

Phase 2 dependency check (§6.1): branch base is Phase 2's merged state
(PRs #33–#40 on main). `sequences`/`sequence_enrollments` schema, lead-score
(`lib/lead-score.ts`), forecast (`lib/deals.ts`, `lead_outcomes.probability`
via migration `202612110001`), CRM sidebar (`components/crm-sidebar.tsx`) and
triage are all present as the plan expected. Sequence sending is manual only
(Wilson, 11 Dec); `app/api/cron/sequences/route.ts` exists from Phase 2 but
Phase 3 adds no scheduled sending — workflows enrol, they never send.

## §3.5 audit — LinkedIn / Meta (before any social build)

Read: `app/api/marketing/connect/[provider]/route.ts`,
`app/api/marketing/callback/[provider]/route.ts`,
`app/api/marketing/connections/route.ts`, `app/api/marketing/linkedin/route.ts`,
`app/api/marketing/meta/route.ts`, `lib/marketing.ts`,
`components/marketing-workspace.tsx`, `components/marketing-linkedin.tsx`,
`components/marketing-meta.tsx`, `app/api/admin/marketing/route.ts`.

### What each route does today

- **connect/[provider]** (GET): starts OAuth. Requires a signed-in
  `workspace_admin` of the given workspace; 503 if the provider's env keys
  (`META_APP_ID`/`META_APP_SECRET`, `LINKEDIN_CLIENT_ID`/`LINKEDIN_CLIENT_SECRET`)
  are not configured. Signed, 10-minute state token.
- **callback/[provider]** (GET): completes OAuth, exchanges the code, stores
  the token encrypted (`encryptSmtpPassword`) with granted scopes and expiry.
  Two modes: platform connection (super-admin only, stored in
  `platform_marketing_connections`, audit-logged) and per-workspace connection
  (workspace_admin only, stored in `marketing_connections`). Meta: short →
  long-lived token, granted permissions read from `/me/permissions`. LinkedIn:
  token + `/v2/userinfo` profile.
- **connections** (GET): per-workspace status (display name, expiry, scopes,
  expired flag). POST/DELETE return 403 "Social accounts are connected once by
  the platform administrator and shared with every workspace" — but that
  message is now stale: the connect route and UI **do** allow a workspace
  admin to connect the workspace's own account. The model in code is hybrid
  (see below); the 403 text contradicts it and should be corrected in the
  §3.5 build part.
- **linkedin** (POST, workspace_admin): **publishes a text post** via
  `POST https://api.linkedin.com/v2/ugcPosts` as `urn:li:person:<external_id>`
  — i.e. to the connected **personal profile**, public visibility, audit-logged
  (`linkedin_post_published`). No reading, no analytics, no company-page
  posting, no lead capture.
- **meta** (GET/POST): reads Pages (`me/accounts`), Page posts + insights,
  ad accounts, campaign stats; **publishes to a Facebook Page feed**;
  creates **paused** ad campaigns; pauses/starts campaigns; sets budgets.
  All audit-logged. No Instagram publishing, no lead-ads capture.
- **UI**: `marketing-workspace.tsx` shows connection cards with Connect/
  Reconnect buttons per workspace, Facebook Pages tab, Meta Ads tab, LinkedIn
  tab (`marketing-linkedin.tsx` post composer, `marketing-meta.tsx` pages/ads).
  Copy is inconsistent about the model ("Connect your workspace's own…" in the
  header vs "shared LinkedIn profile" in the tab description).

### API permissions (requested scopes, `lib/marketing.ts`)

- **Meta** requests: `pages_show_list`, `pages_read_engagement`,
  `pages_manage_posts`, `read_insights`, `ads_management`, `ads_read`,
  `business_management`. Posting permission (`pages_manage_posts`) is
  **requested in code** and the publish path exists. Whether Meta has
  **granted** these (App Review / advanced access) for anyone beyond app
  admins/testers cannot be established from the repo — granted scopes are only
  known from a live connection row (`scopes` column) or the Meta app dashboard.
- **LinkedIn** requests: `openid`, `profile`, `w_member_social`.
  `w_member_social` is posting to the **member's own profile only**. There is
  **no** `w_organization_social` / Community Management API permission, so
  posting to a company Page is **not** possible with the current scopes — the
  plan's "posting to the company's own LinkedIn page" is not available unless
  LinkedIn grants that API access. Plainly: LinkedIn company-page posting
  permission does not exist today; personal-profile posting code does.
- **Lead capture**: no Meta lead-ads permission (`leads_retrieval` not
  requested) and no capture code. Not buildable without new Meta permissions.

### Are connections connected for any workspace?

Cannot be verified from the repo, and this part has no live database access
(service-role token dead; not sought). The 9 Dec audit recorded Facebook/Meta
and LinkedIn as "Not connected". Nothing in the code contradicts that.
**Unverified — needs a live check** of `marketing_connections` /
`platform_marketing_connections` rows (and their `scopes`) before the §3.5
build part promises anything. If no rows exist, every posting path above is
untested against the real APIs.

### What the admin-shared model means for customers

`findConnection` in `lib/marketing.ts` resolves a workspace's own connection
first, then falls back to the single platform (admin-shared) connection.
Consequences a customer would feel:

1. If the platform admin has connected an account and the workspace has not,
   the workspace sees (and a workspace admin can publish to) **Alghahim's**
   account — posts go out under the shared identity, Meta Pages/ads shown are
   the shared account's. That is the §9 Q4 default Wilson approved (keep
   admin-shared), but the UI must say whose account it is; today it labels
   everything "Workspace account", which is wrong for the shared fallback.
2. A workspace that connects its own account overrides the shared one for
   itself only. Other workspaces are unaffected.
3. Token expiry of the shared connection breaks every workspace relying on it
   at once; only the platform admin can reconnect it. Error copy already says
   this in `getConnection`, but the connections UI does not distinguish
   shared vs own, so a customer cannot tell whether they can fix it.
4. Disconnect is not offered to workspaces (DELETE 403); the platform admin
   can delete the platform connection via `app/api/admin/marketing/route.ts`.

### §3.5 build implications (later part)

- Buildable now, within existing code: per-workspace status that distinguishes
  own vs shared vs not connected vs expired, with last-checked date; corrected
  copy; keep existing Meta Page posting and LinkedIn personal-profile posting
  behind workspace-admin, recorded on the timeline/audit as today.
- Not buildable without new platform approvals: LinkedIn company-page posting,
  LinkedIn analytics, Meta lead-ads capture, Instagram publishing.
- **Never built** (plan §3.5/§10): LinkedIn scraping, outreach automation,
  automated connection requests/messages, personal-account prospecting. None
  exists in the current code; none is added.

## Session expiry — diagnosis and fix

Symptom (final Phase 2 live test, 11 Dec 11:56–12:17 EAT): send path passed,
but the session expired twice during active use, ~5 and ~9 minutes after
sign-in, despite PR #40's proxy cookie fixes.

### Diagnosis

1. **The 10-minute inactivity sign-out** (`components/auth-timeout.tsx`) resets
   on `mousemove`, `mousedown`, `keydown`, `touchstart`, `scroll` on `window`.
   During genuinely active use in the app tab it should not fire — and it
   cannot fire 5 minutes after sign-in unless the timer was already running
   before sign-in (it mounts in the root layout, including `/login`, and arms
   whether or not anyone is signed in) or activity happened in another tab/
   window (checking Gmail for test arrivals, as the live test did) while the
   app tab sat untouched. It also misses `click`-only, `wheel`-without-scroll,
   `pointerdown` and focus-return activity, and does not re-check elapsed
   wall-clock time when the timer fires (background-tab timer throttling /
   laptop sleep can make it fire late or, after wake, immediately).
2. **Multiple browser Supabase clients.** `lib/supabase/client.ts` created a
   brand-new `createBrowserClient` on every call. Callers: `AuthTimeout`
   (lives for the whole session), the login page, and `media-manager.tsx`
   (on mount and on profile/password/sign-out actions). Each GoTrue client
   runs its own auto-refresh ticker against the same cookie-stored session.
   When the access token nears expiry, several instances — plus `proxy.ts`
   and route handlers refreshing server-side on parallel API requests — can
   race to refresh with the same refresh token. With refresh-token rotation,
   the loser gets `invalid_refresh_token`/`refresh_token_not_found`, and
   reuse can revoke the session. This fits expiry a few minutes into active
   use (first access-token refresh boundary) far better than the inactivity
   timer does. Supabase's documented pattern is a single browser client
   instance.
3. **Proxy cookie deletion on refresh error** (`proxy.ts`): on
   `invalid_refresh_token`/`refresh_token_not_found` it deleted every
   `*auth-token*` cookie on the response. If that error came from a race
   loser, the deletion response can land after a concurrent winner's
   refreshed-cookie response and wipe the good session from the browser —
   turning a recoverable race into a sign-out. PR #40 fixed refreshed cookies
   being dropped; this deletion path remained.
4. Access-token lifetime itself is a Supabase project setting; there is no
   `supabase/config.toml` in the repo and no live access in this part, so the
   configured JWT expiry is **unverified**. If it is set very short (e.g.
   300s), refresh boundaries arrive every few minutes and any refresh race
   shows up exactly as observed.

### Fix (this part)

- `lib/supabase/client.ts`: module-level singleton — one browser client, one
  auto-refresh ticker, for the whole tab.
- `proxy.ts`: no longer deletes auth cookies on refresh errors. A failed
  validation still returns 401/redirect as before; cookie cleanup is left to
  Supabase/the browser so a race loser cannot destroy the winner's session.
- `components/auth-timeout.tsx` + new `lib/session-timeout.ts`: the
  inactivity timer only arms when a session exists (initial `getSession` +
  `onAuthStateChange`), activity includes `pointerdown`, `click`, `wheel`,
  `focus` and returning to a visible tab, activity in another Prospect OS tab
  counts (via `localStorage` + `storage` event), and the timer verifies
  elapsed wall-clock inactivity before signing out (re-arming if activity
  happened while the timer was throttled). The 10-minute limit itself is
  unchanged — security is not weakened, no indefinite sessions.
- Tests: `tests/session-timeout.test.ts` (pure timeout logic),
  `tests/supabase-client.test.ts` (singleton), extended
  `tests/proxy-session.test.ts` (refresh error must not delete cookies).

### Still unverified without a live test

- The Supabase project's JWT/access-token expiry and refresh-token reuse
  interval settings.
- Whether the observed sign-outs showed `?reason=timeout` in the URL (that
  would prove the inactivity timer) or a plain `/login` (token refresh path).
- Behaviour under real parallel API load at a refresh boundary, and in a
  second tab. A live re-test (sign in, use actively 15+ minutes, switch tabs
  to check email, return) is needed after this reaches a preview/live.

## Migration (file only)

`supabase/migrations/202612110002_phase3_hubspot_breadth.sql` — authored per
plan §5, **not applied anywhere**. Applying it to live Supabase is a separate
step for Wilson's approval after PR merge. It extends `crm_automation_rules`
(trigger/action check constraints dropped then re-added with the §3.1 values —
existing rows preserved; `conditions` jsonb added) and creates `workflow_runs`,
`meeting_booking_pages`, `meeting_bookings`, `forms`, `form_submissions`,
`live_chat_conversations`, `live_chat_messages`, `custom_field_definitions`,
`custom_field_values`, all workspace-scoped with RLS in the existing migration
style. Public-facing inserts (form submissions, chat messages, bookings) are
intended to go through server routes using the service client, so no anon
policies are granted. Optional migration `202612090004` is not touched.

Feature switch-off (§9 Q11): chat, forms and social features ship switched
off until the compliance items (privacy page — extended in this part — opt-out
process confirmation, ODPC position, advocate confirmation) are settled, and
live chat additionally stays disabled for any workspace that has named nobody
to answer it (§9 Q3). The privacy page copy says these features are being
introduced and describes the data handling before they are switched on.
