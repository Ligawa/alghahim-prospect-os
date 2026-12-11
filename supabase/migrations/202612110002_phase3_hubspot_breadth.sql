begin;

-- Phase 3 (HubSpot breadth) §5: workflows extension, per-user meeting
-- booking pages, forms, live chat, and custom fields.
--
-- FILE ONLY until Wilson approves applying it to live Supabase as a
-- separate step after the Phase 3 PR merges. No existing rows are deleted:
-- the crm_automation_rules check constraints are dropped and re-added with
-- the wider value lists (existing 'ticket_created' /
-- 'create_follow_up_task' rows remain valid). The optional migration
-- 202612090004 is not touched and nothing here depends on it.
--
-- Feature switch-off (plan §9 Q11): forms.enabled defaults to false and
-- live chat / social features stay off in the app until the compliance
-- items are settled; live chat also stays disabled for a workspace that
-- has named nobody to answer it (§9 Q3).
--
-- Public writes (form submissions, chat messages, bookings) go through
-- server routes using the service client, so no anon policies are granted.

-- §3.1 Workflows: extend the narrow automation rules, add conditions and
-- a run log. Rules never send email to a prospect; the only outbound
-- action is enrol_in_sequence, governed by the Phase 2 manual sending
-- rules (no scheduled sending is introduced here).
alter table public.crm_automation_rules
  drop constraint if exists crm_automation_rules_trigger_event_check;
alter table public.crm_automation_rules
  add constraint crm_automation_rules_trigger_event_check
  check (trigger_event in (
    'ticket_created',
    'prospect_stage_changed',
    'sequence_replied',
    'sequence_completed',
    'task_completed',
    'deal_won',
    'deal_lost',
    'form_submitted',
    'chat_started',
    'chat_missed'
  ));

alter table public.crm_automation_rules
  drop constraint if exists crm_automation_rules_action_type_check;
alter table public.crm_automation_rules
  add constraint crm_automation_rules_action_type_check
  check (action_type in (
    'create_follow_up_task',
    'create_task',
    'send_internal_notification',
    'enrol_in_sequence',
    'pause_enrolment',
    'update_stage',
    'assign_owner',
    'create_deal'
  ));

alter table public.crm_automation_rules
  add column if not exists conditions jsonb not null default '[]'::jsonb;

create table if not exists public.workflow_runs (
  id uuid primary key default gen_random_uuid(),
  rule_id uuid not null references public.crm_automation_rules(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  trigger_event text not null,
  trigger_object_type text,
  trigger_object_id text,
  action_type text not null,
  status text not null default 'pending'
    check (status in ('pending', 'running', 'succeeded', 'failed', 'skipped')),
  detail jsonb not null default '{}'::jsonb,
  error text,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

-- §3.2 Meeting scheduler: per-user booking pages on top of lib/meetings.ts.
-- One page per user; availability windows/blocked dates live in
-- availability jsonb (shape owned by the app, e.g.
-- {"windows": {"mon": [["09:00", "17:00"]]}, "blocked_dates": ["2026-12-25"]}).
create table if not exists public.meeting_booking_pages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  slug text not null unique
    check (slug ~ '^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$'),
  title text not null check (char_length(btrim(title)) between 1 and 120),
  meeting_types text[] not null
    default array['product_demo', 'phone_call', 'onboarding_session', 'support_session'],
  duration_minutes integer not null default 30
    check (duration_minutes between 15 and 120),
  availability jsonb not null default '{}'::jsonb,
  buffer_minutes integer not null default 0
    check (buffer_minutes between 0 and 240),
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.meeting_bookings (
  id uuid primary key default gen_random_uuid(),
  page_id uuid not null references public.meeting_booking_pages(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  -- Saved-prospect link; lead ids are text across the CRM (Phase 1/2).
  prospect_lead_id text,
  visitor_name text not null check (char_length(btrim(visitor_name)) between 1 and 120),
  visitor_email text not null check (char_length(btrim(visitor_email)) between 3 and 254),
  meeting_date date not null,
  meeting_time time not null,
  meeting_type text not null
    check (meeting_type in ('product_demo', 'phone_call', 'onboarding_session', 'support_session')),
  status text not null default 'booked'
    check (status in ('booked', 'cancelled', 'completed', 'no_show')),
  ics_token text not null unique default gen_random_uuid()::text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- No double-booking: one live booking per page slot; cancelling frees it.
create unique index if not exists meeting_bookings_page_slot_booked_idx
  on public.meeting_bookings(page_id, meeting_date, meeting_time)
  where status = 'booked';

-- §3.3 Forms and one hosted landing-page template. Field types: short
-- text, email, phone, long text, single select (validated in the app);
-- no file uploads in Phase 3. The consent checkbox is mandatory: a form
-- cannot be saved without consent_text, and submissions record consent.
create table if not exists public.forms (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  slug text not null unique
    check (slug ~ '^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$'),
  fields jsonb not null default '[]'::jsonb,
  headline text,
  description text,
  thank_you_text text not null default 'Thank you. We will be in touch.',
  notification_email text,
  consent_text text not null
    default 'I agree to be contacted about this enquiry'
    check (char_length(btrim(consent_text)) between 1 and 300),
  enabled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.form_submissions (
  id uuid primary key default gen_random_uuid(),
  form_id uuid not null references public.forms(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  values jsonb not null default '{}'::jsonb,
  visitor_email text,
  source_url text,
  prospect_lead_id text,
  created_at timestamptz not null default now()
);

-- §3.4 Live chat: human-answered, no chatbot, no dependence on
-- crm_tickets / optional migration 202612090004. Transcripts are personal
-- data: visible only to the owning workspace (RLS below).
create table if not exists public.live_chat_conversations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  visitor_name text,
  visitor_email text,
  status text not null default 'waiting'
    check (status in ('open', 'waiting', 'closed')),
  outcome text
    check (outcome is null or outcome in ('answered', 'converted_to_prospect', 'spam')),
  prospect_lead_id text,
  started_at timestamptz not null default now(),
  last_message_at timestamptz not null default now(),
  closed_at timestamptz
);

create table if not exists public.live_chat_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.live_chat_conversations(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  sender text not null check (sender in ('visitor', 'agent', 'system')),
  body text not null check (char_length(btrim(body)) between 1 and 4000),
  created_at timestamptz not null default now()
);

-- §3.6 Custom fields on prospects, companies and deals. The limit of 20
-- fields per entity per workspace (§9 Q8) is enforced in the app.
-- entity_id is text: prospect lead ids are text, company/deal ids are
-- uuids stored as text.
create table if not exists public.custom_field_definitions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  entity text not null check (entity in ('prospect', 'company', 'deal')),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  field_type text not null check (field_type in ('text', 'number', 'date', 'select')),
  options jsonb not null default '[]'::jsonb,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, entity, name)
);

create table if not exists public.custom_field_values (
  id uuid primary key default gen_random_uuid(),
  definition_id uuid not null references public.custom_field_definitions(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  entity_id text not null,
  value text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (definition_id, entity_id)
);

create index if not exists workflow_runs_rule_created_idx
  on public.workflow_runs(rule_id, created_at desc);
create index if not exists workflow_runs_workspace_created_idx
  on public.workflow_runs(workspace_id, created_at desc);
create index if not exists meeting_bookings_page_date_idx
  on public.meeting_bookings(page_id, meeting_date, meeting_time);
create index if not exists meeting_bookings_prospect_idx
  on public.meeting_bookings(workspace_id, prospect_lead_id)
  where prospect_lead_id is not null;
create index if not exists forms_workspace_idx
  on public.forms(workspace_id, created_at desc);
create index if not exists form_submissions_form_created_idx
  on public.form_submissions(form_id, created_at desc);
create index if not exists live_chat_conversations_workspace_status_idx
  on public.live_chat_conversations(workspace_id, status, last_message_at desc);
create index if not exists live_chat_messages_conversation_created_idx
  on public.live_chat_messages(conversation_id, created_at);
create index if not exists custom_field_definitions_workspace_entity_idx
  on public.custom_field_definitions(workspace_id, entity);
create index if not exists custom_field_values_workspace_entity_idx
  on public.custom_field_values(workspace_id, entity_id);

alter table public.workflow_runs enable row level security;
alter table public.meeting_booking_pages enable row level security;
alter table public.meeting_bookings enable row level security;
alter table public.forms enable row level security;
alter table public.form_submissions enable row level security;
alter table public.live_chat_conversations enable row level security;
alter table public.live_chat_messages enable row level security;
alter table public.custom_field_definitions enable row level security;
alter table public.custom_field_values enable row level security;

-- Workspace-member access, the crm_automation_rules precedent. Public
-- visitor writes never use these policies; they go through server routes
-- with the service client after rate-limit/honeypot checks.
drop policy if exists workflow_runs_workspace_member_access on public.workflow_runs;
create policy workflow_runs_workspace_member_access
  on public.workflow_runs
  for all to authenticated
  using (exists (select 1 from public.workspace_members wm
    where wm.workspace_id = workflow_runs.workspace_id
      and wm.user_id = (select auth.uid())))
  with check (exists (select 1 from public.workspace_members wm
    where wm.workspace_id = workflow_runs.workspace_id
      and wm.user_id = (select auth.uid())));

drop policy if exists meeting_booking_pages_workspace_member_access on public.meeting_booking_pages;
create policy meeting_booking_pages_workspace_member_access
  on public.meeting_booking_pages
  for all to authenticated
  using (exists (select 1 from public.workspace_members wm
    where wm.workspace_id = meeting_booking_pages.workspace_id
      and wm.user_id = (select auth.uid())))
  with check (exists (select 1 from public.workspace_members wm
    where wm.workspace_id = meeting_booking_pages.workspace_id
      and wm.user_id = (select auth.uid())));

drop policy if exists meeting_bookings_workspace_member_access on public.meeting_bookings;
create policy meeting_bookings_workspace_member_access
  on public.meeting_bookings
  for all to authenticated
  using (exists (select 1 from public.workspace_members wm
    where wm.workspace_id = meeting_bookings.workspace_id
      and wm.user_id = (select auth.uid())))
  with check (exists (select 1 from public.workspace_members wm
    where wm.workspace_id = meeting_bookings.workspace_id
      and wm.user_id = (select auth.uid())));

drop policy if exists forms_workspace_member_access on public.forms;
create policy forms_workspace_member_access
  on public.forms
  for all to authenticated
  using (exists (select 1 from public.workspace_members wm
    where wm.workspace_id = forms.workspace_id
      and wm.user_id = (select auth.uid())))
  with check (exists (select 1 from public.workspace_members wm
    where wm.workspace_id = forms.workspace_id
      and wm.user_id = (select auth.uid())));

drop policy if exists form_submissions_workspace_member_access on public.form_submissions;
create policy form_submissions_workspace_member_access
  on public.form_submissions
  for all to authenticated
  using (exists (select 1 from public.workspace_members wm
    where wm.workspace_id = form_submissions.workspace_id
      and wm.user_id = (select auth.uid())))
  with check (exists (select 1 from public.workspace_members wm
    where wm.workspace_id = form_submissions.workspace_id
      and wm.user_id = (select auth.uid())));

drop policy if exists live_chat_conversations_workspace_member_access on public.live_chat_conversations;
create policy live_chat_conversations_workspace_member_access
  on public.live_chat_conversations
  for all to authenticated
  using (exists (select 1 from public.workspace_members wm
    where wm.workspace_id = live_chat_conversations.workspace_id
      and wm.user_id = (select auth.uid())))
  with check (exists (select 1 from public.workspace_members wm
    where wm.workspace_id = live_chat_conversations.workspace_id
      and wm.user_id = (select auth.uid())));

drop policy if exists live_chat_messages_workspace_member_access on public.live_chat_messages;
create policy live_chat_messages_workspace_member_access
  on public.live_chat_messages
  for all to authenticated
  using (exists (select 1 from public.workspace_members wm
    where wm.workspace_id = live_chat_messages.workspace_id
      and wm.user_id = (select auth.uid())))
  with check (exists (select 1 from public.workspace_members wm
    where wm.workspace_id = live_chat_messages.workspace_id
      and wm.user_id = (select auth.uid())));

drop policy if exists custom_field_definitions_workspace_member_access on public.custom_field_definitions;
create policy custom_field_definitions_workspace_member_access
  on public.custom_field_definitions
  for all to authenticated
  using (exists (select 1 from public.workspace_members wm
    where wm.workspace_id = custom_field_definitions.workspace_id
      and wm.user_id = (select auth.uid())))
  with check (exists (select 1 from public.workspace_members wm
    where wm.workspace_id = custom_field_definitions.workspace_id
      and wm.user_id = (select auth.uid())));

drop policy if exists custom_field_values_workspace_member_access on public.custom_field_values;
create policy custom_field_values_workspace_member_access
  on public.custom_field_values
  for all to authenticated
  using (exists (select 1 from public.workspace_members wm
    where wm.workspace_id = custom_field_values.workspace_id
      and wm.user_id = (select auth.uid())))
  with check (exists (select 1 from public.workspace_members wm
    where wm.workspace_id = custom_field_values.workspace_id
      and wm.user_id = (select auth.uid())));

grant select, insert, update, delete on public.workflow_runs to authenticated;
grant select, insert, update, delete on public.meeting_booking_pages to authenticated;
grant select, insert, update, delete on public.meeting_bookings to authenticated;
grant select, insert, update, delete on public.forms to authenticated;
grant select, insert, update, delete on public.form_submissions to authenticated;
grant select, insert, update, delete on public.live_chat_conversations to authenticated;
grant select, insert, update, delete on public.live_chat_messages to authenticated;
grant select, insert, update, delete on public.custom_field_definitions to authenticated;
grant select, insert, update, delete on public.custom_field_values to authenticated;

grant all on public.workflow_runs to service_role;
grant all on public.meeting_booking_pages to service_role;
grant all on public.meeting_bookings to service_role;
grant all on public.forms to service_role;
grant all on public.form_submissions to service_role;
grant all on public.live_chat_conversations to service_role;
grant all on public.live_chat_messages to service_role;
grant all on public.custom_field_definitions to service_role;
grant all on public.custom_field_values to service_role;

-- §3.7 Data hygiene (additive, Part 2): a manual duplicate merge archives
-- the merged-away saved prospect — never deletes it. saved_leads has no
-- DDL in this repo (created outside the migrations, like lead_outcomes),
-- so the archive columns are added only if the table exists, following
-- the 202612110001 probability-column precedent. merged_into_lead_id
-- records the keeper so the archive is findable and restorable.
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'saved_leads') then
    alter table public.saved_leads
      add column if not exists archived_at timestamptz,
      add column if not exists archived_reason text,
      add column if not exists merged_into_lead_id text;
  end if;
end $$;

-- §3.4 Live chat workspace settings (additive, Part 4): ships DISABLED.
-- live_chat_enabled defaults to false and the app additionally refuses
-- to serve the widget until live_chat_answerer_name is set (§9 Q3: no
-- named answerer, no live chat). live_chat_hours is
-- {days:[0-6], start:"HH:MM", end:"HH:MM", timezone:"Africa/Nairobi"};
-- null hours means message-taking only, never a live-reply promise.
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'workspaces') then
    alter table public.workspaces
      add column if not exists live_chat_enabled boolean not null default false,
      add column if not exists live_chat_answerer_name text,
      add column if not exists live_chat_hours jsonb,
      add column if not exists live_chat_reply_within_minutes integer not null default 15
        check (live_chat_reply_within_minutes between 1 and 1440);
  end if;
end $$;

commit;
