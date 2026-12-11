-- Suppression workspace scoping (Wilson, 11 Dec 2026): the
-- do-not-contact list gets a management UI; entries need a workspace
-- owner so a workspace only lists/removes its own, while the block
-- itself stays global across every workspace.
-- FILE ONLY — do not apply without Wilson's explicit approval.
-- Code falls back to created_by scoping until applied.
-- Additive only.

alter table public.outreach_suppressions
  add column if not exists workspace_id uuid
    references public.workspaces(id) on delete set null;

create index if not exists outreach_suppressions_workspace_idx
  on public.outreach_suppressions (workspace_id)
  where workspace_id is not null;
