import { createHash } from 'node:crypto'
import nodemailer from 'nodemailer'
import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/server'

const SALES_INBOX = 'info@alghahim.co.ke'
const SALES_SENDER = { name: 'Alghahim Africa', address: 'prospects@alghahim.co.ke' }
const MAX_SUBMISSIONS_PER_HOUR = 5
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function field(body: Record<string, unknown>, key: string, max: number) {
  const value = body[key]
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!)
}

function salesTransport() {
  const { SALES_SMTP_HOST, SALES_SMTP_PORT, SALES_SMTP_USER, SALES_SMTP_PASSWORD } = process.env
  if (!SALES_SMTP_HOST || !SALES_SMTP_USER || !SALES_SMTP_PASSWORD) return null
  const port = Number(SALES_SMTP_PORT ?? 465)
  return nodemailer.createTransport({ host: SALES_SMTP_HOST, port, secure: port === 465, auth: { user: SALES_SMTP_USER, pass: SALES_SMTP_PASSWORD } })
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  if (!body) return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })

  if (field(body, 'website', 200)) return NextResponse.json({ ok: true })

  const inquiry = {
    name: field(body, 'name', 120),
    email: field(body, 'email', 200).toLowerCase(),
    company: field(body, 'company', 160),
    phone: field(body, 'phone', 40) || null,
    team_size: field(body, 'teamSize', 40) || null,
    plan_interest: field(body, 'plan', 40) || null,
    message: field(body, 'message', 4000),
  }
  if (!inquiry.name || !inquiry.company) return NextResponse.json({ error: 'Please add your name and company.' }, { status: 400 })
  if (!EMAIL_PATTERN.test(inquiry.email)) return NextResponse.json({ error: 'Please enter a valid email address.' }, { status: 400 })
  if (inquiry.message.length < 10) return NextResponse.json({ error: 'Please tell us a little more about what you need.' }, { status: 400 })

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown'
  const ipHash = createHash('sha256').update(ip).digest('hex')
  const service = createServiceClient()

  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString()
  const { count } = await service.from('sales_inquiries').select('id', { count: 'exact', head: true }).eq('ip_hash', ipHash).gte('created_at', since)
  if ((count ?? 0) >= MAX_SUBMISSIONS_PER_HOUR) {
    return NextResponse.json({ error: 'Too many messages. Please try again later or email info@alghahim.co.ke.' }, { status: 429 })
  }

  const { data: saved, error: saveError } = await service.from('sales_inquiries').insert({ ...inquiry, ip_hash: ipHash }).select('id').single()
  if (saveError || !saved) {
    console.error('[contact] failed to save inquiry', saveError)
    return NextResponse.json({ error: 'We could not send your message. Please email info@alghahim.co.ke.' }, { status: 500 })
  }

  const mailer = salesTransport()
  if (!mailer) {
    await service.from('sales_inquiries').update({ email_status: 'not_configured' }).eq('id', saved.id)
    console.error('[contact] SALES_SMTP_* variables are missing; inquiry saved without email', saved.id)
    return NextResponse.json({ ok: true })
  }

  const rows: [string, string | null][] = [
    ['Name', inquiry.name],
    ['Email', inquiry.email],
    ['Company', inquiry.company],
    ['Phone', inquiry.phone],
    ['Team size', inquiry.team_size],
    ['Plan of interest', inquiry.plan_interest],
  ]
  const text = `${rows.map(([label, value]) => `${label}: ${value ?? '-'}`).join('\n')}\n\nMessage:\n${inquiry.message}`
  const html = `<h2>New sales enquiry</h2><table cellpadding="6">${rows.map(([label, value]) => `<tr><td><strong>${label}</strong></td><td>${escapeHtml(value ?? '-')}</td></tr>`).join('')}</table><p><strong>Message</strong></p><p style="white-space:pre-wrap">${escapeHtml(inquiry.message)}</p>`

  try {
    await mailer.sendMail({
      from: SALES_SENDER,
      to: SALES_INBOX,
      replyTo: `"${inquiry.name.replace(/"/g, '')}" <${inquiry.email}>`,
      subject: `Sales enquiry: ${inquiry.company}`,
      text,
      html,
    })
    await service.from('sales_inquiries').update({ email_status: 'sent' }).eq('id', saved.id)
  } catch (error) {
    console.error('[contact] failed to email inquiry', error)
    await service.from('sales_inquiries').update({ email_status: 'failed', email_error: error instanceof Error ? error.message.slice(0, 500) : 'unknown' }).eq('id', saved.id)
  }

  return NextResponse.json({ ok: true })
}
