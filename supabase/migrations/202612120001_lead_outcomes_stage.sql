-- Align lead_outcomes.stage with the app's seven pipeline stages.
-- Live 12 Dec 2026: moving a prospect to Negotiation failed with
-- violates check constraint "lead_outcomes_stage_check" — the table was
-- created outside the migrations with an older stage set.
-- Additive/widening only: existing rows are normalised for known aliases,
-- and any other pre-existing stage value is preserved in the new check
-- so this migration can never fail on live data.
do $$
declare
  allowed text;
begin
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'lead_outcomes') then
    update public.lead_outcomes set stage = case lower(btrim(stage))
      when 'negotiations' then 'negotiation'
      when 'negotiating' then 'negotiation'
      when 'closed_won' then 'won'
      when 'closed won' then 'won'
      when 'closed_lost' then 'lost'
      when 'closed lost' then 'lost'
      else lower(btrim(stage))
    end
    where stage is not null and stage <> case lower(btrim(stage))
      when 'negotiations' then 'negotiation'
      when 'negotiating' then 'negotiation'
      when 'closed_won' then 'won'
      when 'closed won' then 'won'
      when 'closed_lost' then 'lost'
      when 'closed lost' then 'lost'
      else lower(btrim(stage))
    end;

    select string_agg(quote_literal(stage), ', ' order by stage) into allowed
    from (
      select unnest(array['new','contacted','qualified','proposal','negotiation','won','lost']) as stage
      union
      select distinct stage from public.lead_outcomes where stage is not null
    ) stages;

    alter table public.lead_outcomes drop constraint if exists lead_outcomes_stage_check;
    execute format(
      'alter table public.lead_outcomes add constraint lead_outcomes_stage_check check (stage in (%s))',
      allowed
    );
  end if;
end $$;
