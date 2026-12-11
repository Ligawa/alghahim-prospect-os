-- Human ticket numbers (Wilson, 11 Dec 2026): TKT-XXXXXX on every
-- ticket, emailed to the customer, shown in chat + agent inbox +
-- Support queue; one ticket per chat conversation.
-- FILE ONLY — do not apply without Wilson's explicit approval.
-- Code falls back gracefully until applied (number in description
-- footer + chat system note).
--
-- Additive only.

alter table public.crm_tickets
  add column if not exists ticket_number text
    check (ticket_number is null or ticket_number ~ '^TKT-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$'),
  add column if not exists conversation_id uuid
    references public.live_chat_conversations(id) on delete set null;

create unique index if not exists crm_tickets_ticket_number_idx
  on public.crm_tickets (ticket_number)
  where ticket_number is not null;

create unique index if not exists crm_tickets_conversation_idx
  on public.crm_tickets (conversation_id)
  where conversation_id is not null;

alter table public.live_chat_conversations
  add column if not exists ticket_id uuid
    references public.crm_tickets(id) on delete set null,
  add column if not exists ticket_number text
    check (ticket_number is null or ticket_number ~ '^TKT-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$');

create unique index if not exists live_chat_conversations_ticket_idx
  on public.live_chat_conversations (ticket_id)
  where ticket_id is not null;

-- Typing indicators (Wilson, 11 Dec 2026): heartbeat timestamps, shown
-- while fresh (< 6 seconds) and then expire on their own.
alter table public.live_chat_conversations
  add column if not exists visitor_typing_at timestamptz,
  add column if not exists agent_typing_at timestamptz;
