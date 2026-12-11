# Prospect OS Phase 3 — Part 2 notes (§3.1 workflows, §3.6 dashboard + custom fields, §3.7 data hygiene)

Date: 11 Dec 2026. Branch `phase3-hubspot-breadth`, on Part 1 (foundation
notes, session fix, migration file, privacy page). Wilson approved the plan,
all §9 defaults, migration file only, cloned-repo work. Nothing pushed,
merged, deployed, or applied to live data. No emails/messages sent; sequence
sending stays manual; no cron added; no billing; no third-party enrichment.

## Commits (Part 2)

- `50d6666` Migration additive fix (file only) — see schema gaps below.
- `f934579` §3.1 workflows.
- `66b5e40` §3.6 overview dashboard + custom fields.
- `5aeda67` §3.7 data hygiene.
- This notes commit.

## Schema gaps found against migration 202612110002 (additive fix, reported)

1. The §3.1 acceptance needs a **pause-enrolment** action
   (sequence-replied → pause + notify owner) but the action check list had
   no such value. Added `'pause_enrolment'` to the check constraint.
2. §3.7 merge must **archive** the merged-away saved prospect, but
   `saved_leads` had no archive columns. Added `archived_at`,
   `archived_reason`, `merged_into_lead_id`, guarded by table-exists
   (202612110001 probability precedent; saved_leads has no DDL in repo).
3. Multi-action rules: the table stores one `action_type`; the ordered
   action list lives in `config.actions` (first action mirrored into
   `action_type`). Legacy `{taskTitle, dueInDays}` rules keep working.
4. No notifications table exists: `send_internal_notification` creates an
   internal task in the owner's queue + a timeline event. It emails nobody.

## §3.1 Workflows

- `lib/workflows.ts` evaluator: trigger → enabled rules for the workspace →
  conditions (AND; stage, previous stage, score, deal value, has
  email/phone/website/named contact, company/industry/location) → actions
  in order. Every action is written to `workflow_runs` **before** it runs;
  unmet conditions write one `skipped` run; failures land in the run log.
- Rules never email a prospect: there is no send action in the whitelist
  and validation rejects one with the manual-sending explanation. Only
  outbound action is `enrol_in_sequence`; enrolment sends nothing and the
  Phase 2 daily cap / sending-hours / manual "send due steps" govern.
- Actions: create task, notify owner (internal task), enrol in sequence,
  pause enrolment, update stage, assign owner (open tasks + company owner),
  create/update deal, legacy create-follow-up-task.
- UI (`components/crm-automations.tsx`): starter rules (the three approved
  first workflows; form starter loads in builder to pick the sequence),
  builder (trigger → conditions → ordered actions), enable/pause, delete,
  run log (last 50 per rule). First triggers default enabled; other
  triggers default disabled (§9 Q7). Creating a rule sends/changes nothing.
- Emission wired: stage change + deal won/lost (`app/api/pipeline`),
  sequence reply (`app/api/email-events`; enrolment already stopped as
  `replied`, pause action also pauses any active enrolment), task
  completed (`app/api/tasks`), sequence completed (`lib/sequence-sender`,
  both completion paths), legacy `ticket_created` now through the
  evaluator (conditions + run log cover it; task title no longer gets the
  ticket-title suffix). Form/chat hooks exported (`emitFormSubmitted`,
  `emitChatEvent`) for later parts.
- Pre-migration behaviour: rule lookup falls back to legacy columns;
  creating non-ticket rules returns a clear 503 until the migration is
  applied; run-log writes log loudly and actions still run.

## §3.6 Overview dashboard + custom fields

- One fixed Overview at the top of Reporting & analytics (no builder):
  pipeline by stage + values, weighted forecast closing this month,
  outreach sends/opens/clicks/replies (email_events, sequences +
  campaigns), tasks due today/overdue (Africa/Nairobi), new prospects
  this week, triage remaining. Built from `summarizePipeline` +
  `forecastSummary(forecastDeals(...))` over the same saved population as
  board/Reports/forecast — agreement by construction, covered by
  `tests/overview-dashboard.test.ts`. Archived (merged) prospects are
  excluded from dashboard, board and forecast populations alike.
- Honest coverage labels: dataset email 34.2% / named contact 15.2% of
  51,888, plus the workspace's own saved-prospect coverage
  (contact_enrichment keyed by saved row id, PR #40).
- Custom fields: API (`app/api/crm/custom-fields`) with the
  20-per-entity-per-workspace limit enforced (21st refused), typed values
  (text/number/date/select with canonical options), detail-page panels for
  prospect/company/deal on the prospect page (inline edit, add/delete
  field), and a custom-field filter on Companies reusing the Phase 1
  filter pattern. Entity ids are the prospect lead_id for all three
  entities (deals key the same way in lead_outcomes; companies via
  crm_companies.source_lead_id).

## §3.7 Data hygiene

- New Data hygiene view (CRM sidebar): possible duplicates over saved
  prospects only (same normalised name + city — country segments excluded
  from city matching — same email, or same phone with +254/0
  canonicalisation), side by side with sources and dates, keeper picker.
- Manual merge only: keeper retained; other archived with
  `merged_into_lead_id` (never deleted, listed under Archived,
  restorable); timeline and tasks move to the keeper; enrolments move
  where no conflict (conflicting active enrolment paused); named contact,
  deal and custom values move only where the keeper has none. Also hidden
  from triage/queue via the existing triage archive. Restore clears the
  archive; moved tasks/timeline stay with the keeper (stated in UI).
- Stale "Needs review" flags: not confirmed/updated in ~6 months, or only
  source is an old directory/dataset listing. Label only.
- The 51,888 dataset is untouched. Merge/restore require the Phase 3
  migration applied (clear 503 before that, so nothing can be deleted by
  accident); duplicate/stale listing works pre-migration.

## Tests (§3.8 for these items)

- `tests/workflows.test.ts` (12): no-send whitelist + rejection, starter
  validity, default enabled/disabled, legacy actions, condition evaluation
  (score 40 vs >50 does not fire), stage-change task with run-log-before-
  action ordering, skipped run, disabled rule does nothing, reply →
  pause + notify in order, enrol sends nothing.
- `tests/custom-fields.test.ts` (8): definition validation, 21st-field
  refusal, typed values, filter + options + coercion.
- `tests/overview-dashboard.test.ts` (4): pipeline/forecast agreement with
  Reports/board/forecast math, archived exclusion, counts, coverage.
- `tests/data-hygiene.test.ts` (8): Aga Khan name+city pair, email/phone
  matching, archived exclusion, stale flags, merge archive-not-delete with
  task/timeline move, refusal cases, restore.
- Fake-supabase helper gained a recorded `delete` op.

## Verification (exact numbers)

- Baseline at Part 2 start: 295 tests passing.
- `npx tsc --noEmit`: 0 errors.
- `npm test`: **327 passed, 37 test files** (295 + 32 new; no regressions).
- `npm run build`: green (Next build completed, all routes listed).

## Unverified / blockers

- Nothing live-tested: migration 202612110002 is still file-only, so
  workflows/custom-fields/merge paths are verified by unit tests and build
  only. Live smoke (plan §8) needs Wilson's approval to apply the
  migration after PR merge, test sends to his addresses only.
- Form-submitted and chat triggers have hooks only; emission lands with
  the forms/live-chat parts.
- `assign_owner` reassigns open tasks and the CRM company owner; there is
  no prospect-level owner column to update.
- Overview outreach counts include campaign SMS `sent` events recorded in
  email_events, matching what Reports counts today.
- Workspace-scoping caveat from the plan (§6.2) unchanged: features read
  the signed-in user's saved prospects within an authorised workspace,
  same as Phase 2 surfaces.
