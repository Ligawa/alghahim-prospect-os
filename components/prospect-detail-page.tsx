'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowLeft, Building2, CheckCircle2, ExternalLink, Globe2, Loader2, Mail, MapPin, Phone, Save, Users } from 'lucide-react'
import { ActivityTimeline } from '@/components/activity-timeline'
import { AppShell } from '@/components/app-shell'
import { clearDetailReturnMarker, decideBackAction, normalizeReturnView, readDetailReturnMarker, returnHrefForView } from '@/lib/shell-navigation'
import { CustomFieldsPanel } from '@/components/custom-fields-panel'
import { BookMeetingPanel } from '@/components/book-meeting-panel'
import { Button } from '@/components/ui/button'
import { ListPicker, type ListSummary } from '@/components/list-picker'
import { buildBusinessContacts, type BusinessContact, type BusinessContactList } from '@/lib/contacts'
import { isPlaceholderEmail } from '@/lib/email-utils'
import { WhatsAppStartConversation } from '@/components/whatsapp-start-conversation'

type Prospect = {
  lead_id: string
  place_id?: string | null
  contactMasked?: boolean
  hasPhone?: boolean
  hasEmail?: boolean
  hasContactPerson?: boolean
  company: string
  industry: string | null
  location: string | null
  website: string | null
  phone: string | null
  emails: string[] | null
  contact_links: string[] | null
  rating?: number | null
  reviews_count?: number | null
  maps_url?: string | null
  status: string
  notes: string | null
}
type Outcome = { stage: string; deal_value: number | null; probability: number | null; next_action: string | null; next_action_at: string | null; updated_at: string } | null
type Contact = { contact_name: string | null; job_title: string | null; email: string | null; phone: string | null; email_verified: boolean; source: string | null } | null
type DatasetContact = { contactPerson: string | null; email: string | null; phone: string | null; sourceUrl: string | null } | null
type PageData = { prospect: Prospect; saved: boolean; outcome: Outcome; contact: Contact; datasetContact?: DatasetContact; crmEnabled: boolean; discoveredWebsite?: string | null; contactMasked?: boolean; hasPhone?: boolean; hasEmail?: boolean; hasContactPerson?: boolean }

const CONTACT_SOURCE_LABELS: Record<string, string> = {
  dataset: 'East Africa dataset',
  'google-places': 'Google Places',
  manual: 'Added manually',
}

const stages = [
  ['new', 'New'],
  ['contacted', 'Contacted'],
  ['qualified', 'Qualified'],
  ['proposal', 'Proposal'],
  ['negotiation', 'Negotiation'],
  ['won', 'Won'],
  ['lost', 'Lost'],
] as const

const fieldClass = 'mt-1.5 h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground outline-none transition focus-visible:ring-2 focus-visible:ring-ring'
const labelClass = 'flex flex-col text-xs font-medium text-muted-foreground'

function localDate(value: string | null | undefined) {
  if (!value) return ''
  const date = new Date(value)
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset())
  return date.toISOString().slice(0, 16)
}

/** A contact email is never shown as verified; published listings are "As published". */
function VerificationTag({ verification }: { verification: BusinessContact['verification'] }) {
  return verification === 'as-published'
    ? <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-semibold text-sky-800 dark:bg-sky-950 dark:text-sky-200">As published</span>
    : <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950 dark:text-amber-200">Needs verification</span>
}

export function ProspectDetailPage({ prospectId, returnView: returnViewProp, returnNonce, workspaceId, crmEnabled, currencyCode = 'KES' }: { prospectId: string; returnView: string; returnNonce?: string; workspaceId: string; crmEnabled: boolean; currencyCode?: string }) {
  const router = useRouter()
  const returnView = normalizeReturnView(returnViewProp)
  // Back to where the user actually was (Wilson, 11 Dec 2026): real
  // history when we marked the navigation in-app (preserves list
  // filters/search/scroll), otherwise the labelled return view.
  const goBack = useCallback(() => {
    const action = decideBackAction({ marker: readDetailReturnMarker(), view: returnView, nonce: returnNonce, historyLength: window.history.length })
    if (action === 'history') router.back()
    else { clearDetailReturnMarker(); router.push(returnHrefForView(returnView)) }
  }, [returnView, returnNonce, router])
  const backButton = (
    <button type="button" onClick={goBack} className="inline-flex items-center gap-2 rounded-full border border-sky-200 bg-white/80 px-4 py-2 text-sm font-medium text-sky-800 shadow-sm transition hover:bg-sky-50 dark:border-sky-900 dark:bg-card dark:text-sky-200 dark:hover:bg-muted">
      <ArrowLeft className="size-4" />Back to {returnView}
    </button>
  )
  const [data, setData] = useState<PageData | null>(null)
  const [fields, setFields] = useState({ company: '', industry: '', location: '', website: '', phone: '', emails: '', contactLinks: '', notes: '' })
  const [deal, setDeal] = useState({ stage: 'new', value: '', probability: '', nextAction: '', dueAt: '' })
  const [contact, setContact] = useState({ name: '', title: '', email: '', phone: '' })
  const [replaceContact, setReplaceContact] = useState(false)
  const [verifiedConsent, setVerifiedConsent] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [revealing, setRevealing] = useState(false)
  const [savingDeal, setSavingDeal] = useState(false)
  const [savingContact, setSavingContact] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  // Phase 1 §3.3: the user's lists, fetched here so the detail page can
  // add this saved prospect to a list without going through the dashboard.
  const [lists, setLists] = useState<ListSummary[]>([])
  const [addingToList, setAddingToList] = useState(false)

  useEffect(() => {
    if (!data?.saved || !workspaceId) return
    let cancelled = false
    fetch(`/api/lists?workspaceId=${encodeURIComponent(workspaceId)}`, { cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) return
        const body = await response.json()
        if (!cancelled) setLists((body.lists ?? []).map((list: { id: string; name: string }) => ({ id: list.id, name: list.name })))
      })
      .catch(() => {
        // Lists are an add-on; a failed load must not block the record.
      })
    return () => { cancelled = true }
  }, [data?.saved, workspaceId])

  async function addToList(listId: string) {
    if (!data?.saved) return
    setAddingToList(true)
    setError('')
    setNotice('')
    try {
      const response = await fetch(`/api/lists/${encodeURIComponent(listId)}/members`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId, leadId: data.prospect.lead_id }),
      })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'The prospect could not be added to the list.')
      const listName = lists.find((list) => list.id === listId)?.name ?? 'the list'
      setNotice(body.alreadyMember ? 'This prospect is already on that list.' : `Prospect added to "${listName}".`)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The prospect could not be added to the list.')
    } finally {
      setAddingToList(false)
    }
  }

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const params = new URLSearchParams({ workspaceId })
      const response = await fetch(`/api/prospects/${encodeURIComponent(prospectId)}?${params}`, { cache: 'no-store' })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'Prospect details could not be loaded.')
      const next = body as PageData
      setData(next)
      setFields({
        company: next.prospect.company ?? '',
        industry: next.prospect.industry ?? '',
        location: next.prospect.location ?? '',
        website: next.prospect.website ?? '',
        phone: next.prospect.phone ?? '',
        emails: (next.prospect.emails ?? []).join('\n'),
        contactLinks: (next.prospect.contact_links ?? []).join('\n'),
        notes: next.prospect.notes ?? '',
      })
      setDeal({
        stage: next.outcome?.stage ?? 'new',
        // A blank value means "no value set" — never KES 0 by default.
        value: next.outcome?.deal_value === null || next.outcome?.deal_value === undefined ? '' : String(next.outcome.deal_value),
        probability: next.outcome?.probability === null || next.outcome?.probability === undefined ? '' : String(next.outcome.probability),
        nextAction: next.outcome?.next_action ?? '',
        dueAt: localDate(next.outcome?.next_action_at),
      })
      setContact({
        name: next.contact?.contact_name ?? '',
        title: next.contact?.job_title ?? '',
        email: next.contact?.email ?? '',
        phone: next.contact?.phone ?? '',
      })
      setReplaceContact(false)
      setVerifiedConsent(next.contact?.email_verified === true)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Prospect details could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [prospectId, workspaceId])

  useEffect(() => { void load() }, [load])

  const isContactChanged = Boolean(data?.contact?.email && contact.email.trim().toLowerCase() !== data.contact.email.toLowerCase())
  const canSaveContact = useMemo(() => Boolean(data?.saved && (contact.name.trim() || contact.title.trim() || contact.email.trim() || contact.phone.trim())), [contact, data?.saved])

  // Phase 1 §3.1: contacts assembled from internal sources only — the
  // stored person contact, the dataset row's published contact person
  // (unsaved dataset prospects), and the business emails / links / phone
  // already held on the prospect record. Placeholder emails are dropped.
  const contactList = useMemo<BusinessContactList>(() => {
    if (!data) return { contacts: [], primary: null, hasNamedContact: false }
    return buildBusinessContacts({
      datasetContactPerson: data.datasetContact?.contactPerson,
      datasetEmail: data.datasetContact?.email,
      datasetPhone: data.datasetContact?.phone,
      datasetSourceUrl: data.datasetContact?.sourceUrl,
      storedContact: data.contact
        ? { contactName: data.contact.contact_name, jobTitle: data.contact.job_title, email: data.contact.email, phone: data.contact.phone, source: data.contact.source }
        : null,
      placesEmails: data.prospect.emails,
      placesContactLinks: data.prospect.contact_links,
      businessPhone: data.prospect.phone,
    })
  }, [data])

  // Security leftovers (12 Dec 2026): reveal from the detail page, metered
  // exactly like search cards. On success the record reloads unmasked; a
  // record this workspace already revealed loads unmasked with no charge.
  async function revealContact() {
    if (!data) return
    setRevealing(true)
    setError('')
    setNotice('')
    try {
      const response = await fetch('/api/prospects/reveal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ leadId: data.prospect.place_id ?? prospectId, workspaceId }),
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(body.error ?? 'Contact details could not be revealed.')
      await load()
      setNotice('Contact details revealed. This counts once against your daily reveal limit for this prospect.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Contact details could not be revealed.')
    } finally {
      setRevealing(false)
    }
  }

  async function saveToCrm() {
    const wasMasked = Boolean(data?.contactMasked)
    setSaving(true)
    setError('')
    setNotice('')
    try {
      if (!data?.saved) {
        const response = await fetch('/api/prospects/save', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ leadId: prospectId }),
        })
        const body = await response.json()
        if (!response.ok) throw new Error(body.error ?? 'This prospect could not be added to your CRM.')
      }

      if (!crmEnabled) {
        await load()
        window.dispatchEvent(new Event('crm-dashboard-refresh'))
        setNotice('Prospect saved for outreach.')
        return
      }

      const params = new URLSearchParams({ workspaceId })
      const response = await fetch(`/api/prospects/${encodeURIComponent(prospectId)}?${params}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        // While masked, fields.phone/emails/contactLinks hold masked or
        // empty values — never write them back over the real contact data
        // the save just revealed.
        body: JSON.stringify({
          company: fields.company,
          industry: fields.industry,
          location: fields.location,
          website: fields.website,
          ...(wasMasked ? {} : {
            phone: fields.phone,
            emails: fields.emails.split(/[\n,;]+/).map((value) => value.trim()).filter(Boolean),
            contact_links: fields.contactLinks.split(/[\n,;]+/).map((value) => value.trim()).filter(Boolean),
          }),
          notes: fields.notes,
        }),
      })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'Prospect details could not be saved.')
      await load()
      window.dispatchEvent(new Event('crm-dashboard-refresh'))
      setNotice('Prospect saved to your CRM with the latest details.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Prospect could not be saved.')
    } finally {
      setSaving(false)
    }
  }

  async function saveDeal() {
    if (!data?.saved) return
    // A blank value means "no value set" — it is stored as null, never KES 0.
    const value = deal.value.trim() === '' ? null : Number(deal.value)
    if (value !== null && (!Number.isFinite(value) || value < 0)) {
      setError('Enter a valid deal value of zero or more, or leave it blank.')
      return
    }
    const probability = deal.probability.trim() === '' ? null : Number(deal.probability)
    if (probability !== null && (!Number.isFinite(probability) || probability < 0 || probability > 100)) {
      setError('Win probability must be between 0 and 100, or leave it blank.')
      return
    }
    setSavingDeal(true)
    setError('')
    setNotice('')
    try {
      const response = await fetch('/api/pipeline', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspaceId,
          leadId: data.prospect.lead_id,
          stage: deal.stage,
          dealValue: value,
          probability,
          nextAction: deal.nextAction.trim() || null,
          nextActionAt: deal.dueAt ? new Date(deal.dueAt).toISOString() : null,
        }),
      })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'Pipeline details could not be saved.')
      await load()
      window.dispatchEvent(new Event('crm-dashboard-refresh'))
      setNotice('Pipeline stage and next action updated.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Pipeline details could not be saved.')
    } finally {
      setSavingDeal(false)
    }
  }

  async function saveContact() {
    if (!data?.saved) return
    if (isContactChanged && !replaceContact) {
      setError('Confirm that you want to replace the current person before saving a different email.')
      return
    }
    setSavingContact(true)
    setError('')
    setNotice('')
    try {
      const response = await fetch('/api/enrichment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspaceId,
          leadId: data.prospect.lead_id,
          contactName: contact.name,
          jobTitle: contact.title,
          email: contact.email || null,
          phone: contact.phone,
          // Sequence email steps only send to verified contacts, so the
          // user can explicitly confirm verification + outreach consent
          // here; the API rejects verified-without-consent.
          emailVerified: verifiedConsent && Boolean(contact.email.trim()),
          consent: verifiedConsent,
          source: 'manual',
          replaceExisting: replaceContact,
        }),
      })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'Person details could not be saved.')
      await load()
      window.dispatchEvent(new Event('crm-dashboard-refresh'))
      setNotice(verifiedConsent && contact.email.trim() ? 'Person contact saved as verified with outreach consent recorded. Sequence email steps can now send to this address.' : 'Person contact saved as unverified. Sequence email steps will skip this contact until the email is verified with consent recorded.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Person details could not be saved.')
    } finally {
      setSavingContact(false)
    }
  }

  if (loading) return <AppShell activeView={returnView} crmEnabled={crmEnabled} title="Prospect"><div className="bg-gradient-to-br from-sky-50 via-background to-orange-50 p-6 dark:from-background dark:via-background dark:to-orange-950/30"><div className="mx-auto max-w-5xl space-y-4">{backButton}<div className="flex items-center gap-3 rounded-2xl border border-sky-200/70 bg-card/90 p-8 text-sm text-muted-foreground shadow-sm"><Loader2 className="size-4 animate-spin text-sky-600" />Loading prospect record…</div></div></div></AppShell>
  if (!data) return <AppShell activeView={returnView} crmEnabled={crmEnabled} title="Prospect"><div className="bg-gradient-to-br from-sky-50 via-background to-orange-50 p-6 dark:from-background dark:via-background dark:to-orange-950/30"><div className="mx-auto max-w-3xl rounded-2xl border border-rose-200 bg-card p-8 shadow-sm">{backButton}<p role="alert" className="mt-5 text-sm text-destructive">{error || 'Prospect not found.'}</p></div></div></AppShell>

  const record = data.prospect
  // First real email address for the header chip. Placeholder addresses
  // are never shown as a contact point.
  const firstEmail = (record.emails ?? []).find((email) => email && !isPlaceholderEmail(email)) ?? null
  const addToListSection = data.saved ? <section className="rounded-2xl border border-orange-100 bg-gradient-to-br from-orange-50 to-white p-5 shadow-sm dark:border-orange-950 dark:from-orange-950/25 dark:to-card sm:p-6">
    <div className="mb-4 flex items-center gap-3">
      <span className="grid size-10 place-items-center rounded-xl bg-orange-100 text-orange-800 dark:bg-orange-900 dark:text-orange-200"><Users className="size-5" /></span>
      <div><h2 className="font-semibold">Lists</h2><p className="text-xs text-muted-foreground">Add this prospect to one of your lists. A prospect can belong to more than one list.</p></div>
    </div>
    <ListPicker lists={lists} onAdd={(listId) => void addToList(listId)} busy={addingToList} />
  </section> : <p className="rounded-2xl border border-dashed border-orange-200 bg-white/70 p-4 text-sm text-muted-foreground dark:border-orange-900 dark:bg-card/60">Add this prospect to the CRM first, then you can add it to a list.</p>
  return <AppShell activeView={returnView} crmEnabled={crmEnabled} title="Prospect">
    <div className="bg-gradient-to-br from-sky-50 via-background to-orange-50 dark:from-background dark:via-background dark:to-orange-950/30">
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6 lg:p-10">
      {backButton}
      <header className="relative overflow-hidden rounded-3xl border border-sky-200/70 bg-gradient-to-br from-orange-800 via-orange-700 to-amber-700 p-6 text-white shadow-xl shadow-orange-900/10 sm:p-8">
        <div className="absolute -right-10 -top-20 size-64 rounded-full bg-white/10 blur-3xl" />
        <div className="relative flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-sky-100">{crmEnabled && data.saved ? 'CRM prospect record' : 'Discovered prospect'}</p>
            <h1 className="mt-2 break-words text-3xl font-semibold tracking-tight sm:text-4xl">{record.company || 'Unnamed business'}</h1>
            <p className="mt-2 text-sm text-sky-100">{[record.industry || 'Business', record.location].filter(Boolean).join(' · ')}</p>
          </div>
          <span className={`inline-flex w-fit items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold ${data.saved ? 'bg-emerald-300/20 text-emerald-50 ring-1 ring-emerald-100/30' : 'bg-amber-200/20 text-amber-50 ring-1 ring-amber-100/30'}`}>
            {data.saved ? <CheckCircle2 className="size-3.5" /> : <Users className="size-3.5" />}{crmEnabled ? data.saved ? 'In CRM' : 'Not in CRM yet' : data.saved ? 'Saved for outreach' : 'Not saved yet'}
          </span>
        </div>
        <div className="relative mt-6 flex flex-wrap gap-2">
          {record.phone && !data.contactMasked && <a href={`tel:${record.phone}`} className="inline-flex items-center gap-2 rounded-xl bg-white/15 px-3 py-2 text-xs font-medium ring-1 ring-white/20 hover:bg-white/25"><Phone className="size-3.5" />Call</a>}
          {record.phone && !data.contactMasked && workspaceId && <WhatsAppStartConversation workspaceId={workspaceId} phone={record.phone} businessName={record.company} leadId={record.lead_id} currentStage={deal.stage} nextAction={deal.nextAction || null} nextActionAt={deal.dueAt ? new Date(deal.dueAt).toISOString() : null} />}
          {firstEmail && <a href={`mailto:${firstEmail}`} className="inline-flex items-center gap-2 rounded-xl bg-white/15 px-3 py-2 text-xs font-medium ring-1 ring-white/20 hover:bg-white/25"><Mail className="size-3.5" />Email</a>}
          {record.website && <a href={record.website} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-xl bg-white/15 px-3 py-2 text-xs font-medium ring-1 ring-white/20 hover:bg-white/25"><Globe2 className="size-3.5" />Website<ExternalLink className="size-3" /></a>}
          {record.maps_url && <a href={record.maps_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-xl bg-white/15 px-3 py-2 text-xs font-medium ring-1 ring-white/20 hover:bg-white/25"><MapPin className="size-3.5" />Map</a>}
          {record.rating != null && <span className="inline-flex items-center gap-2 rounded-xl bg-amber-300/20 px-3 py-2 text-xs font-medium text-amber-50 ring-1 ring-amber-100/20">★ {record.rating}{record.reviews_count ? ` · ${record.reviews_count} reviews` : ''}</span>}
        </div>
      </header>

      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">{error}</p>}
      {notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">{notice}</p>}

      {data.contactMasked && <section className="flex flex-col gap-3 rounded-2xl border border-sky-200 bg-sky-50 px-4 py-4 dark:border-sky-900 dark:bg-sky-950/40 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-sm font-semibold text-sky-900 dark:text-sky-100">Contact details hidden</h2>
          <p className="mt-1 text-sm text-sky-800 dark:text-sky-200">
            {[data.hasContactPerson ? 'Named contact on file' : null, data.hasPhone ? 'phone on file' : null, data.hasEmail ? 'email on file' : null].filter(Boolean).join(' · ') || 'No contact details on file'}
            {' — revealing counts once against your daily reveal limit for this prospect. Saving the prospect also reveals it.'}
          </p>
        </div>
        <Button type="button" onClick={() => void revealContact()} disabled={revealing} className="shrink-0">{revealing ? <Loader2 className="animate-spin" data-icon="inline-start" /> : null}{revealing ? 'Revealing…' : 'Reveal contact'}</Button>
      </section>}

      {crmEnabled ? <div className="grid gap-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(300px,.8fr)]">
        <section className="rounded-2xl border border-sky-100 bg-card p-5 shadow-sm sm:p-6 dark:border-border">
          <div className="mb-5 flex items-center gap-3">
            <span className="grid size-10 place-items-center rounded-xl bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300"><Building2 className="size-5" /></span>
            <div><h2 className="font-semibold">Company profile</h2><p className="text-xs text-muted-foreground">Keep the prospect details accurate for your team.</p></div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className={labelClass}>Company name<input className={fieldClass} maxLength={200} value={fields.company} onChange={(event) => setFields({ ...fields, company: event.target.value })} /></label>
            <label className={labelClass}>Industry<input className={fieldClass} maxLength={120} value={fields.industry} onChange={(event) => setFields({ ...fields, industry: event.target.value })} /></label>
            <label className={labelClass}>Location<input className={fieldClass} maxLength={200} value={fields.location} onChange={(event) => setFields({ ...fields, location: event.target.value })} /></label>
            <label className={labelClass}>Website<input className={fieldClass} maxLength={2048} placeholder="https://example.com" value={fields.website} onChange={(event) => setFields({ ...fields, website: event.target.value })} />{data?.discoveredWebsite && <span className="mt-1 text-[11px] font-normal leading-5 text-muted-foreground">Also listed as: <a href={data.discoveredWebsite} target="_blank" rel="noreferrer" className="text-primary hover:underline">{data.discoveredWebsite}</a></span>}</label>
            <label className={labelClass}>Business phone<input className={`${fieldClass} disabled:opacity-60`} disabled={Boolean(data.contactMasked)} maxLength={80} value={fields.phone} onChange={(event) => setFields({ ...fields, phone: event.target.value })} /></label>
            <label className={labelClass}>Business emails<textarea disabled={Boolean(data.contactMasked)} className="mt-1.5 min-h-20 disabled:opacity-60 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring" placeholder="One email per line" value={fields.emails} onChange={(event) => setFields({ ...fields, emails: event.target.value })} />{fields.emails.split(/[\n,;]+/).map((value) => value.trim()).filter(Boolean).some(isPlaceholderEmail) && <span className="mt-1 text-[11px] font-normal leading-5 text-amber-700 dark:text-amber-300">One or more addresses look like placeholders (example.com or similar). Verify them before using them for outreach.</span>}</label>
            <label className={`${labelClass} sm:col-span-2`}>Contact links<textarea disabled={Boolean(data.contactMasked)} className="mt-1.5 min-h-20 disabled:opacity-60 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring" placeholder="One URL per line" value={fields.contactLinks} onChange={(event) => setFields({ ...fields, contactLinks: event.target.value })} /></label>
            <label className={`${labelClass} sm:col-span-2`}>CRM notes<textarea maxLength={5000} className="mt-1.5 min-h-28 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring" placeholder="Add context, qualification notes, or a useful next step..." value={fields.notes} onChange={(event) => setFields({ ...fields, notes: event.target.value })} /></label>
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <Button onClick={() => void saveToCrm()} disabled={saving}><Save data-icon="inline-start" />{saving ? 'Saving…' : data.saved ? 'Save changes' : 'Add to CRM'}</Button>
            {!data.saved && <span className="text-xs text-muted-foreground">Saving adds the prospect to Companies and Pipeline.</span>}
          </div>
        </section>

        <div className="space-y-5">
          <section className="rounded-2xl border border-orange-100 bg-gradient-to-br from-orange-50 to-white p-5 shadow-sm dark:border-orange-950 dark:from-orange-950/30 dark:to-card sm:p-6">
            <div className="mb-5 flex items-center gap-3">
              <span className="grid size-10 place-items-center rounded-xl bg-orange-100 text-orange-800 dark:bg-orange-900 dark:text-orange-200"><CheckCircle2 className="size-5" /></span>
              <div><h2 className="font-semibold">Pipeline management</h2><p className="text-xs text-muted-foreground">Track ownership and the next move.</p></div>
            </div>
            {!data.saved ? <p className="rounded-xl border border-dashed border-orange-200 bg-white/70 p-4 text-sm text-muted-foreground dark:border-orange-900 dark:bg-card/60">Add this prospect to the CRM to manage its stage, value, and follow-up.</p> : <div className="space-y-3">
              <label className={labelClass}>Deal stage<select className={fieldClass} value={deal.stage} onChange={(event) => setDeal({ ...deal, stage: event.target.value })}>{stages.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
              <label className={labelClass}>Deal value ({currencyCode}) — leave blank if not set<input type="number" min="0" step="1" className={fieldClass} value={deal.value} onChange={(event) => setDeal({ ...deal, value: event.target.value })} /></label>
              <label className={labelClass}>Win probability (%) — leave blank to use the stage default<input type="number" min="0" max="100" step="1" className={fieldClass} value={deal.probability} onChange={(event) => setDeal({ ...deal, probability: event.target.value })} /></label>
              <label className={labelClass}>Next action<input className={fieldClass} maxLength={500} placeholder="Call, send proposal…" value={deal.nextAction} onChange={(event) => setDeal({ ...deal, nextAction: event.target.value })} /></label>
              <label className={labelClass}>Due date<input type="datetime-local" className={fieldClass} value={deal.dueAt} onChange={(event) => setDeal({ ...deal, dueAt: event.target.value })} /></label>
              <Button className="w-full bg-orange-700 text-white hover:bg-orange-800" onClick={() => void saveDeal()} disabled={savingDeal}>{savingDeal ? 'Updating…' : 'Update pipeline'}</Button>
            </div>}
          </section>

          <section className="rounded-2xl border border-emerald-100 bg-gradient-to-br from-emerald-50 to-white p-5 shadow-sm dark:border-emerald-950 dark:from-emerald-950/25 dark:to-card sm:p-6">
            <div className="mb-4 flex items-center gap-3">
              <span className="grid size-10 place-items-center rounded-xl bg-emerald-100 text-emerald-700 dark:bg-emerald-900 dark:text-emerald-200"><Users className="size-5" /></span>
              <div><h2 className="font-semibold">Person contact</h2><p className="text-xs text-muted-foreground">Save a decision-maker for this company.</p></div>
            </div>
            {!data.saved ? <p className="text-sm text-muted-foreground">Add this company to the CRM before saving a person contact.</p> : <div className="space-y-3">
              <label className={labelClass}>Full name<input className={fieldClass} maxLength={120} value={contact.name} onChange={(event) => setContact({ ...contact, name: event.target.value })} /></label>
              <label className={labelClass}>Job title<input className={fieldClass} maxLength={120} value={contact.title} onChange={(event) => setContact({ ...contact, title: event.target.value })} /></label>
              <label className={labelClass}>Email<input type="email" className={fieldClass} maxLength={254} value={contact.email} onChange={(event) => setContact({ ...contact, email: event.target.value })} /></label>
              <label className={labelClass}>Phone<input className={fieldClass} maxLength={80} value={contact.phone} onChange={(event) => setContact({ ...contact, phone: event.target.value })} /></label>
              {isContactChanged && <label className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100"><input type="checkbox" className="mt-1" checked={replaceContact} onChange={(event) => setReplaceContact(event.target.checked)} />Replace the currently saved person contact with these details.</label>}
              <label className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs leading-5 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100"><input type="checkbox" className="mt-1" checked={verifiedConsent} disabled={!contact.email.trim()} onChange={(event) => setVerifiedConsent(event.target.checked)} />This email address is verified and we have consent to contact this person. Sequence email steps only send to verified contacts; without this, email steps are skipped.</label>
              <p className="text-[11px] leading-5 text-muted-foreground">{data.contact?.email_verified ? 'Currently saved as verified with consent recorded.' : 'Saved email addresses are unverified unless you tick the box above.'}</p>
              <Button variant="outline" className="w-full border-emerald-300 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:text-emerald-200 dark:hover:bg-emerald-950" onClick={() => void saveContact()} disabled={savingContact || !canSaveContact}>{savingContact ? 'Saving contact…' : data.contact ? 'Update person contact' : 'Add person contact'}</Button>
              {data.contact?.source && <p className="text-[10px] text-muted-foreground">Source: {data.contact.source}</p>}
            </div>}
          </section>

          <section className="rounded-2xl border border-sky-100 bg-gradient-to-br from-sky-50 to-white p-5 shadow-sm dark:border-sky-950 dark:from-sky-950/25 dark:to-card sm:p-6">
            <div className="mb-4 flex items-center gap-3">
              <span className="grid size-10 place-items-center rounded-xl bg-sky-100 text-sky-700 dark:bg-sky-900 dark:text-sky-200"><Users className="size-5" /></span>
              <div><h2 className="font-semibold">Contacts</h2><p className="text-xs text-muted-foreground">From the business&rsquo;s own published listings. Nothing here is verified by Alghahim.</p></div>
            </div>
            {contactList.contacts.length === 0 ? (data.contactMasked ? <><p className="text-sm text-muted-foreground">{data.hasContactPerson ? 'Named contact on file — reveal to view.' : 'No named contact on file.'}</p><p className="mt-1 text-sm text-muted-foreground">{data.hasEmail ? 'Email on file — reveal to view.' : 'No email listed'}</p><p className="mt-1 text-sm text-muted-foreground">{data.hasPhone ? 'Phone on file — reveal to view.' : 'No phone listed'}</p></> : <><p className="text-sm text-muted-foreground">No named contact on file.</p><p className="mt-1 text-sm text-muted-foreground">No email listed</p><p className="mt-1 text-sm text-muted-foreground">No phone listed</p></>) : <div className="space-y-4">
              {(() => {
                const people = contactList.contacts.filter((point) => point.kind === 'person')
                const emails = contactList.contacts.filter((point) => point.kind === 'business-email')
                const phone = contactList.contacts.find((point) => point.kind === 'business-phone')
                const links = contactList.contacts.filter((point) => point.kind === 'link')
                return <>
                  {!people.length && <p className="text-sm text-muted-foreground">No named contact on file.</p>}
                  {people.map((point, index) => <div key={`person-${index}`} className="rounded-xl border border-border bg-card/70 p-3">
                    <p className="font-medium">{point.name}{point.jobTitle ? <span className="ml-2 text-xs font-normal text-muted-foreground">{point.jobTitle}</span> : null}</p>
                    {point.email && <p className="mt-1 text-sm"><a href={`mailto:${point.email}`} className="break-all text-primary hover:underline">{point.email}</a> <VerificationTag verification={point.verification} /></p>}
                    <p className="mt-1 text-[11px] text-muted-foreground">Source: {CONTACT_SOURCE_LABELS[point.source] ?? point.source}{point.sourceUrl ? <> · <a href={point.sourceUrl} target="_blank" rel="noreferrer" className="text-primary hover:underline">Listing</a></> : null}</p>
                  </div>)}
                  {emails.length > 0 && <div>
                    <p className="text-xs font-medium text-muted-foreground">Business email</p>
                    <ul className="mt-1.5 space-y-1.5">{emails.map((point, index) => <li key={`email-${index}`} className="flex flex-wrap items-center gap-2 text-sm"><a href={`mailto:${point.email}`} className="break-all text-primary hover:underline">{point.email}</a><VerificationTag verification={point.verification} /></li>)}</ul>
                  </div>}
                  {emails.length === 0 && <p className="text-sm text-muted-foreground">No email listed</p>}
                  {phone?.phone && <div>
                    <p className="text-xs font-medium text-muted-foreground">Business phone — not the contact&rsquo;s direct line</p>
                    <p className="mt-1 text-sm"><a href={`tel:${phone.phone}`} className="text-primary hover:underline">{phone.phone}</a></p>
                  </div>}
                  {!phone?.phone && <p className="text-sm text-muted-foreground">No phone listed</p>}
                  {links.length > 0 && <div>
                    <p className="text-xs font-medium text-muted-foreground">Contact links</p>
                    <ul className="mt-1.5 space-y-1.5">{links.map((point, index) => <li key={`link-${index}`} className="text-sm"><a href={point.url ?? ''} target="_blank" rel="noreferrer" className="break-all text-primary hover:underline">{point.url}</a></li>)}</ul>
                  </div>}
                </>
              })()}
            </div>}
          </section>
          {addToListSection}
        </div>
      </div> : <section className="rounded-2xl border border-sky-100 bg-card p-5 shadow-sm sm:p-6 dark:border-border">
        <div className="mb-5 flex items-center gap-3"><span className="grid size-10 place-items-center rounded-xl bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300"><Building2 className="size-5" /></span><div><h2 className="font-semibold">Prospect details</h2><p className="text-xs text-muted-foreground">Save a prospect to keep it available for outreach. CRM management is turned off for this workspace.</p></div></div>
        <dl className="grid gap-4 text-sm sm:grid-cols-2">
          <div><dt className="text-xs font-medium text-muted-foreground">Location</dt><dd className="mt-1">{record.location || 'Not listed'}</dd></div>
          <div><dt className="text-xs font-medium text-muted-foreground">Phone</dt><dd className="mt-1">{data.contactMasked ? (record.phone || 'Hidden — reveal to view') : record.phone ? <a href={`tel:${record.phone}`} className="text-primary hover:underline">{record.phone}</a> : 'Not listed'}</dd></div>
          <div><dt className="text-xs font-medium text-muted-foreground">Website</dt><dd className="mt-1">{record.website ? <a href={record.website} target="_blank" rel="noreferrer" className="break-all text-primary hover:underline">{record.website}</a> : 'Not listed'}{data?.discoveredWebsite && <span className="mt-1 block text-xs text-muted-foreground">Also listed as: <a href={data.discoveredWebsite} target="_blank" rel="noreferrer" className="break-all text-primary hover:underline">{data.discoveredWebsite}</a></span>}</dd></div>
          <div><dt className="text-xs font-medium text-muted-foreground">Email</dt><dd className="mt-1">{data.contactMasked ? (data.hasEmail ? 'Hidden — reveal to view' : 'Not listed') : record.emails?.length ? record.emails.map((email) => <a key={email} href={`mailto:${email}`} className="mr-3 break-all text-primary hover:underline">{email}</a>) : 'Not listed'}</dd></div>
        </dl>
        <div className="mt-5"><Button onClick={() => void saveToCrm()} disabled={saving || data.saved}><Save data-icon="inline-start" />{saving ? 'Saving…' : data.saved ? 'Saved for outreach' : 'Save prospect'}</Button></div>
        <div className="mt-5">{addToListSection}</div>
      </section>}

      {crmEnabled && data.saved && <div className="grid gap-4 xl:grid-cols-3">
        <CustomFieldsPanel workspaceId={workspaceId} entity="prospect" entityId={record.lead_id} />
        <CustomFieldsPanel workspaceId={workspaceId} entity="company" entityId={record.lead_id} />
        <CustomFieldsPanel workspaceId={workspaceId} entity="deal" entityId={record.lead_id} />
      </div>}

      {crmEnabled && data.saved && <BookMeetingPanel workspaceId={workspaceId} prospectLeadId={record.lead_id} prospectName={data.contact?.contact_name || record.company || ''} prospectEmail={data.contact?.email || firstEmail} />}

      {crmEnabled && data.saved && <section className="rounded-2xl border border-orange-100 bg-card p-5 shadow-sm dark:border-orange-950 sm:p-6">
        <div className="mb-4 flex items-center gap-3"><span className="grid size-10 place-items-center rounded-xl bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-200"><Mail className="size-5" /></span><div><h2 className="font-semibold">Activity timeline</h2><p className="text-xs text-muted-foreground">Notes and interactions for this prospect.</p></div></div>
        <ActivityTimeline leadId={record.lead_id} />
      </section>}
    </div>
    </div>
  </AppShell>
}
