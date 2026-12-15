import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/server'
import { DIRECTORY_CATEGORIES, DIRECTORY_COUNTRIES, normalizeWebsite } from '@/lib/directory'
import { sendResendEmail } from '@/lib/resend'
import { claimPublicUsage, hashBucket } from '@/lib/provider-quotas'
import { ipHashFromRequest } from '@/lib/public-rate-limit'

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

function text(value: unknown, max: number) {
  return String(value ?? '').trim().slice(0, max)
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] as string)
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null)
  if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })

  // Honeypot: real visitors never see or fill this field.
  if (text(body.company_website, 200)) return NextResponse.json({ ok: true })

  const listing = {
    business_name: text(body.businessName, 120),
    category: text(body.category, 80),
    description: text(body.description, 1000),
    town: text(body.town, 80),
    country: text(body.country, 20),
    address: text(body.address, 200) || null,
    phone: text(body.phone, 30) || null,
    email: text(body.email, 160).toLowerCase(),
    website: normalizeWebsite(text(body.website, 200)) || null,
    contact_name: text(body.contactName, 120),
    consent_to_contact: body.consent === true,
  }

  if (listing.business_name.length < 2) return NextResponse.json({ error: 'Enter your business name.' }, { status: 400 })
  if (!(DIRECTORY_CATEGORIES as readonly string[]).includes(listing.category)) return NextResponse.json({ error: 'Choose a business category.' }, { status: 400 })
  if (listing.town.length < 2) return NextResponse.json({ error: 'Enter the town or city you operate in.' }, { status: 400 })
  if (!(DIRECTORY_COUNTRIES as readonly string[]).includes(listing.country)) return NextResponse.json({ error: 'Choose a country.' }, { status: 400 })
  if (listing.contact_name.length < 2) return NextResponse.json({ error: 'Enter a contact person.' }, { status: 400 })
  if (!EMAIL_PATTERN.test(listing.email)) return NextResponse.json({ error: 'Enter a valid business email.' }, { status: 400 })
  if (listing.phone && !/^[+\d][\d\s-]{6,}$/.test(listing.phone)) return NextResponse.json({ error: 'Enter a valid phone number.' }, { status: 400 })
  if (!listing.consent_to_contact) return NextResponse.json({ error: 'Confirm that businesses on this platform may contact you.' }, { status: 400 })

  const service = createServiceClient()
  // M8: durable atomic caps (per IP, per email, global) — the old
  // count-then-insert raced and rotating emails bypassed it.
  const [byIp, byEmail, global] = await Promise.all([
    claimPublicUsage(service, hashBucket(`directory-ip:${ipHashFromRequest(request)}`), 'directory_listings', 5),
    claimPublicUsage(service, hashBucket(`directory-email:${listing.email}`), 'directory_listings', 3),
    claimPublicUsage(service, hashBucket('directory-global'), 'directory_listings', 100),
  ])
  if (!byIp || !byEmail || !global) return NextResponse.json({ error: 'We already received listings from this email today. Our team will review them shortly.' }, { status: 429 })

  const { data, error } = await service.from('business_listings').insert(listing).select('id').single()
  if (error) {
    console.error('[v0] directory listing insert failed', error)
    return NextResponse.json({ error: 'We could not save your listing. Please try again.' }, { status: 500 })
  }

  const rows = [
    ['Business', listing.business_name],
    ['Category', listing.category],
    ['Location', `${listing.address ? `${listing.address}, ` : ''}${listing.town}, ${listing.country}`],
    ['Contact', listing.contact_name],
    ['Email', listing.email],
    ['Phone', listing.phone ?? '—'],
    ['Website', listing.website ?? '—'],
    ['Description', listing.description || '—'],
  ]
  const notification = await sendResendEmail(
    {
      from: 'Alghahim Africa <prospects@alghahim.co.ke>',
      to: ['info@alghahim.co.ke'],
      replyTo: listing.email,
      subject: `New directory listing: ${listing.business_name}`,
      html: `<h2 style="font-family:sans-serif">New business directory listing</h2><p style="font-family:sans-serif">Review it in the Control Center to publish it.</p><table style="font-family:sans-serif;border-collapse:collapse">${rows.map(([label, value]) => `<tr><td style="padding:6px 12px 6px 0;color:#555;vertical-align:top"><strong>${label}</strong></td><td style="padding:6px 0">${escapeHtml(value)}</td></tr>`).join('')}</table>`,
      text: `New business directory listing\n\n${rows.map(([label, value]) => `${label}: ${value}`).join('\n')}`,
    },
    `directory-listing/${data.id}`,
  )
  if (!notification.ok) console.error('[v0] directory notification failed', notification.error)

  return NextResponse.json({ ok: true }, { status: 201 })
}
