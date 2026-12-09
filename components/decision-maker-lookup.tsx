'use client'

import { useState } from 'react'
import { CheckCircle2, ExternalLink, Loader2, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { ExistingContact, HunterDecisionMaker } from '@/lib/hunter'

type Lead = { id: string; company: string; website: string | null }
type Candidate = HunterDecisionMaker

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isCandidate(value: unknown): value is Candidate {
  return isRecord(value) &&
    typeof value.email === 'string' &&
    (typeof value.contactName === 'string' || value.contactName === null) &&
    (typeof value.jobTitle === 'string' || value.jobTitle === null) &&
    (typeof value.seniority === 'string' || value.seniority === null) &&
    (typeof value.department === 'string' || value.department === null) &&
    (typeof value.confidence === 'number' || value.confidence === null) &&
    (typeof value.verificationStatus === 'string' || value.verificationStatus === null) &&
    (typeof value.sourceUrl === 'string' || value.sourceUrl === null)
}

function responseError(value: unknown, fallback: string) {
  return isRecord(value) && typeof value.error === 'string' ? value.error : fallback
}

export function DecisionMakerLookup({ lead }: { lead: Lead }) {
  const [candidates, setCandidates] = useState<Candidate[]>([])
  const [savedEmails, setSavedEmails] = useState<Set<string>>(new Set())
  const [existingContact, setExistingContact] = useState<ExistingContact | null>(null)
  const [savedLeadId, setSavedLeadId] = useState(lead.id)
  const [replaceConfirmEmail, setReplaceConfirmEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [savingEmail, setSavingEmail] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  async function findDecisionMakers() {
    setBusy(true)
    setError('')
    setNotice('')
    setCandidates([])
    setExistingContact(null)
    setReplaceConfirmEmail('')
    try {
      const response = await fetch('/api/enrichment/hunter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ leadId: lead.id }),
      })
      const body: unknown = await response.json().catch(() => null)
      if (!response.ok) throw new Error(responseError(body, 'Decision-maker search failed.'))
      if (!isRecord(body) || !Array.isArray(body.candidates)) throw new Error('Hunter returned an unexpected response.')
      if (typeof body.leadId === 'string') setSavedLeadId(body.leadId)
      if (isRecord(body.existingContact)) {
        setExistingContact({
          contactName: typeof body.existingContact.contactName === 'string' ? body.existingContact.contactName : null,
          jobTitle: typeof body.existingContact.jobTitle === 'string' ? body.existingContact.jobTitle : null,
          email: typeof body.existingContact.email === 'string' ? body.existingContact.email : null,
          phone: typeof body.existingContact.phone === 'string' ? body.existingContact.phone : null,
          emailVerified: body.existingContact.emailVerified === true,
        })
      }
      setCandidates(body.candidates.filter(isCandidate))
      setNotice(typeof body.organization === 'string' ? `Results for ${body.organization}.` : 'Review the matches and choose a contact to save.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Decision-maker search failed.')
    } finally {
      setBusy(false)
    }
  }

  async function saveContact(candidate: Candidate, replaceExisting = false) {
    setSavingEmail(candidate.email)
    setError('')
    setNotice('')
    try {
      const response = await fetch('/api/enrichment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          leadId: savedLeadId,
          contactName: candidate.contactName,
          jobTitle: candidate.jobTitle,
          email: candidate.email,
          emailVerified: false,
          consent: false,
          source: 'hunter.io',
          replaceExisting,
        }),
      })
      const body: unknown = await response.json().catch(() => null)
      if (!response.ok) throw new Error(responseError(body, 'Unable to save this contact.'))
      setSavedEmails((current) => new Set(current).add(candidate.email))
      setExistingContact({
        contactName: candidate.contactName,
        jobTitle: candidate.jobTitle,
        email: candidate.email,
        phone: null,
        emailVerified: false,
      })
      setReplaceConfirmEmail('')
      setNotice('Contact saved as unverified. Confirm its accuracy and outreach consent before contacting them.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to save this contact.')
    } finally {
      setSavingEmail('')
    }
  }

  return (
    <section className="mb-6 rounded-2xl border border-primary/25 bg-primary/5 p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2"><Search className="size-4 text-primary" /><h3 className="font-semibold">Decision-maker contacts</h3></div>
          <p className="mt-1 text-sm text-muted-foreground">Search Hunter for public contacts associated with {lead.company}. Searches may use Hunter credits.</p>
        </div>
        <Button type="button" size="sm" variant="outline" onClick={() => void findDecisionMakers()} disabled={busy}>
          {busy ? <Loader2 className="animate-spin" data-icon="inline-start" /> : <Search data-icon="inline-start" />}
          {busy ? 'Searching…' : 'Find decision-makers'}
        </Button>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">Results are suggestions. Saving a contact does not mark it verified or record consent for outreach.</p>
      {error && <p role="alert" className="mt-3 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</p>}
      {notice && <p role="status" className="mt-3 text-sm text-muted-foreground">{notice}</p>}
      {existingContact && <p className="mt-3 rounded-lg border border-border bg-background p-3 text-sm">Currently saved: {existingContact.contactName || existingContact.email || existingContact.phone || 'Contact without an email'}{existingContact.jobTitle ? ` · ${existingContact.jobTitle}` : ''}{existingContact.emailVerified ? ' · verified' : ' · unverified'}. Replacing it requires confirmation.</p>}
      {candidates.length > 0 && (
        <ul className="mt-4 grid gap-3 md:grid-cols-2">
          {candidates.map((candidate) => (
            <li key={candidate.email} className="rounded-xl border border-border bg-background p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-medium">{candidate.contactName || 'Name not provided'}</p>
                  <p className="mt-1 text-sm text-muted-foreground">{candidate.jobTitle || 'Title not provided'}</p>
                </div>
                {savedEmails.has(candidate.email) ? (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-primary"><CheckCircle2 className="size-4" />Saved</span>
                ) : (
                  <Button type="button" size="sm" variant="outline" onClick={() => {
                    if (existingContact && existingContact.email?.toLowerCase() !== candidate.email) {
                      setReplaceConfirmEmail(candidate.email)
                      return
                    }
                    void saveContact(candidate)
                  }} disabled={Boolean(savingEmail)}>
                    {savingEmail === candidate.email ? <Loader2 className="animate-spin" data-icon="inline-start" /> : null}
                    {existingContact && existingContact.email?.toLowerCase() !== candidate.email ? 'Replace contact' : 'Save contact'}
                  </Button>
                )}
              </div>
              <a className="mt-2 block break-all text-sm text-primary hover:underline" href={`mailto:${candidate.email}`}>{candidate.email}</a>
              <p className="mt-2 text-xs text-muted-foreground">
                {[candidate.seniority, candidate.department, candidate.confidence !== null ? `${candidate.confidence}% confidence` : null, candidate.verificationStatus ? `provider status: ${candidate.verificationStatus}` : null].filter(Boolean).join(' · ') || 'No additional provider details'}
              </p>
              {candidate.sourceUrl && <a className="mt-2 inline-flex items-center gap-1 text-xs text-primary hover:underline" href={candidate.sourceUrl} target="_blank" rel="noreferrer">View source <ExternalLink className="size-3" /></a>}
              {replaceConfirmEmail === candidate.email && existingContact && (
                <div className="mt-3 rounded-lg border border-destructive/30 bg-destructive/5 p-3">
                  <p className="text-xs">This will replace the currently saved contact for this prospect. The new contact will be unverified.</p>
                  <div className="mt-2 flex gap-2">
                    <Button type="button" size="sm" onClick={() => void saveContact(candidate, true)} disabled={Boolean(savingEmail)}>Confirm replacement</Button>
                    <Button type="button" size="sm" variant="outline" onClick={() => setReplaceConfirmEmail('')}>Cancel</Button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {!busy && candidates.length === 0 && notice.startsWith('Results for ') && <p className="mt-3 text-sm text-muted-foreground">No decision-maker matches were returned for this prospect.</p>}
    </section>
  )
}
