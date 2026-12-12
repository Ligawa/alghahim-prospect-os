import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/server'
import { twilioSignatureValid } from '@/lib/twilio-signature'

const xml = (value: string) => value.replace(/[<>&'\"]/g, (character) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '\"': '&quot;' })[character] ?? character)
const response = (twiml: string) => new NextResponse(`<Response>${twiml}</Response>`, { headers: { 'Content-Type': 'text/xml; charset=utf-8' } })

async function saveCallActivity(taskId: string, body: string, metadata: Record<string, unknown> = {}) {
  if (!taskId || !process.env.SUPABASE_SERVICE_ROLE_KEY) return
  try {
    const supabase = createServiceClient()
    const { data: task } = await supabase.from('tasks').select('created_by, assigned_to').eq('id', taskId).maybeSingle()
    const userId = task?.assigned_to ?? task?.created_by
    if (userId) await supabase.from('task_activities').insert({ task_id: taskId, user_id: userId, activity_type: 'call', body, metadata })
  } catch (error) {
    console.error('[v0] Unable to save Twilio call activity:', error)
  }
}

function menuUrl(origin: string, taskId: string, menu: string) {
  return xml(`${origin}/api/twilio/voice?taskId=${encodeURIComponent(taskId)}&menu=${menu}`)
}

function gather(origin: string, taskId: string, menu: string, speech: string) {
  return `<Gather input="dtmf" numDigits="1" timeout="8" action="${menuUrl(origin, taskId, menu)}" method="POST"><Say voice="alice" language="en-US">${xml(speech)}</Say></Gather><Redirect method="POST">${menuUrl(origin, taskId, 'invalid')}</Redirect>`
}

function publicOrigin(request: NextRequest) {
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? request.nextUrl.host
  const protocol = request.headers.get('x-forwarded-proto') ?? 'https'
  return `${protocol.split(',')[0].trim()}://${host.split(',')[0].trim()}`
}

function goodbye(message: string) {
  return `<Say voice="alice" language="en-US">${xml(message)}</Say><Hangup/>`
}

export async function POST(request: NextRequest) {
  const form = await request.formData()
  // Security PR-D: only Twilio may drive this menu / write call
  // activity. Signature covers the full URL (incl. taskId/menu query)
  // plus sorted form params; fail-closed without a valid signature.
  const params: Record<string, string> = {}
  form.forEach((value, key) => { params[key] = String(value) })
  if (!twilioSignatureValid(request.nextUrl.toString(), params, request.headers.get('x-twilio-signature'))) {
    return new NextResponse('Invalid Twilio signature.', { status: 403 })
  }
  const digits = String(form.get('Digits') ?? '').trim()
  const taskId = request.nextUrl.searchParams.get('taskId') ?? ''
  const menu = request.nextUrl.searchParams.get('menu') ?? 'main'
  const origin = publicOrigin(request)

  if (menu === 'main' && !digits) return response(gather(origin, taskId, 'main', 'Hello, and thank you for taking this call from Alghahim Africa. To learn more about Alghahim Prospect, press 1. To schedule a callback, press 2. To opt out of future marketing calls, press 3.'))

  if (digits) await saveCallActivity(taskId, `Prospect selected ${digits} in ${menu} menu.`, { source: 'twilio_dtmf', menu, digits })

  if (menu === 'main' && digits === '1') return response(gather(origin, taskId, 'learn', 'Thank you for your interest in Alghahim Prospect. Our solution helps businesses streamline prospect discovery and customer acquisition. To request a demonstration, press 1. To receive more information via WhatsApp, press 2. To receive more information by email, press 3. To request a callback from our team, press 4. To return to the main menu, press 9.'))
  if (menu === 'main' && digits === '2') return response(gather(origin, taskId, 'callback', 'You have requested a callback from Alghahim Africa. For the next business day, press 1. Later this week, press 2. Next week, press 3. To return to the main menu, press 9.'))
  if (menu === 'main' && digits === '3') {
    await saveCallActivity(taskId, 'Prospect opted out of future marketing calls.', { source: 'twilio_dtmf', outcome: 'opt_out' })
    return response(goodbye('Your preference has been recorded and your number will be added to our do-not-call list for applicable marketing campaigns. Thank you for your time. Goodbye.'))
  }
  if (menu === 'learn' && digits === '1') return response(gather(origin, taskId, 'demo', 'Thank you for your interest in a demonstration. Our team will follow up to arrange a suitable time. To confirm your request, press 1. To return to the previous menu, press 9.'))
  if (menu === 'learn' && ['2', '3', '4'].includes(digits)) {
    const channel = { '2': 'WhatsApp', '3': 'email', '4': 'callback' }[digits]
    await saveCallActivity(taskId, `Prospect requested follow-up by ${channel}.`, { source: 'twilio_dtmf', outcome: 'follow_up_request', channel })
    return response(gather(origin, taskId, 'confirm', `You selected ${channel}. To confirm that our team should contact you, press 1. To return to the previous menu, press 9.`))
  }
  if (menu === 'demo' && digits === '1') {
    await saveCallActivity(taskId, 'Prospect confirmed a demonstration request.', { source: 'twilio_dtmf', outcome: 'demo_requested' })
    return response(goodbye('Thank you. Your demonstration request has been recorded. Our team will follow up. Goodbye.'))
  }
  if (menu === 'callback' && ['1', '2', '3'].includes(digits)) {
    const preference = { '1': 'next business day', '2': 'later this week', '3': 'next week' }[digits]
    await saveCallActivity(taskId, `Prospect requested a callback ${preference}.`, { source: 'twilio_dtmf', outcome: 'callback_requested', preference })
    return response(goodbye(`Thank you. Your callback preference for ${preference} has been recorded. Goodbye.`))
  }
  if (menu === 'confirm' && digits === '1') {
    await saveCallActivity(taskId, 'Prospect confirmed the requested follow-up.', { source: 'twilio_dtmf', outcome: 'follow_up_confirmed' })
    return response(goodbye('Thank you. Your request has been recorded and our team will follow up. Goodbye.'))
  }
  if (digits === '9' && ['learn', 'callback', 'demo', 'confirm'].includes(menu)) return response(gather(origin, taskId, 'main', 'Hello, and thank you for taking this call from Alghahim Africa. To learn more about Alghahim Prospect, press 1. To schedule a callback, press 2. To opt out of future marketing calls, press 3.'))

  return response(gather(origin, taskId, 'main', 'Sorry, we did not receive a valid selection. To learn more, press 1. To request a callback, press 2. To opt out of future marketing calls, press 3.'))
}
