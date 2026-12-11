/**
 * Gmail receiving / reply detection (Wilson, 11 Dec 2026).
 *
 * Receiving email inside Prospect OS needs a RESTRICTED Gmail scope,
 * Google OAuth verification and an annual CASA security assessment.
 * Until Wilson approves that assessment, this stays setup_required and
 * NO restricted scope is requested anywhere in the app. Gmail send
 * (gmail.send, sensitive but not restricted) works today.
 *
 * Architecture ready to switch on after approval:
 *  1. Add the restricted scope to the consent screen (separate,
 *     incremental consent so existing send-only users are unaffected).
 *  2. users.watch -> Cloud Pub/Sub topic -> POST /api/integrations/gmail/push
 *     (verify Pub/Sub JWT, look up gmail_reply_watches by email address).
 *  3. users.history.list from the stored history_id; match messages to
 *     prospects/sequences by threadId + In-Reply-To; write timeline
 *     events + pause sequences on reply (existing workflow trigger).
 *  4. Renew watches before their 7-day expiry via the billing cron.
 * The gmail_reply_watches table ships in migration 202612110013 so the
 * switch-on is code + Google approval only, no schema change.
 */
export const GMAIL_RECEIVING_GATE = {
  status: 'setup_required' as const,
  message:
    'Receiving Gmail replies in Prospect OS is setup-required: it needs a restricted Gmail scope, Google verification and an annual security assessment (CASA). Sending from your Gmail works now; reply detection switches on after that approval.',
  requires: ['Restricted Gmail scope approval', 'Google OAuth verification', 'Annual CASA security assessment'],
}

export function gmailReceivingStatus() {
  return { ...GMAIL_RECEIVING_GATE, scopeRequested: false }
}
