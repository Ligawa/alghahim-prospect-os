import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/server'

const xml = (value: string) => value.replace(/[<>&'\"]/g, (character) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '\"': '&quot;' })[character] ?? character)
const response = (twiml: string) => new NextResponse(`<Response>${twiml}</Response>`, { headers: { 'Content-Type': 'text/xml; charset=utf-8' } })

async function saveCallActivity(taskId: string, body: string, metadata: Record<string, unknown> = {}) {
  if (!taskId || !process.env.SUPABASE_SERVICE_ROLE_KEY) return
  try {
    const supabase = createServiceClient()
    const { data: task } = await supabase.from('tasks').select('created_by, assigned_to').eq('id', taskId).maybeSingle()
    const userId = task?.assigned_to ?? task?.created_by
    if (!userId) return
    await supabase.from('task_activities').insert({ task_id: taskId, user_id: userId, activity_type: 'call', body, metadata })
  } catch (error) {
    console.error('[v0] Unable to save Twilio call activity:', error)
  }
}

export async function POST(request: NextRequest) {
  const form = await request.formData()
  const speech = String(form.get('SpeechResult') ?? '').trim()
  const taskId = request.nextUrl.searchParams.get('taskId') ?? ''
  const publicOrigin = request.nextUrl.origin
  if (!speech) {
    return response(`<Gather input="speech" action="${publicOrigin}/api/twilio/voice?taskId=${encodeURIComponent(taskId)}" method="POST" speechTimeout="auto" language="en-US"><Say voice="alice">Hello, this is Alghahim. We are calling to discuss a software solutions services partnership. Is now a good time to talk?</Say></Gather><Say voice="alice">I did not hear a response. We will try again later. Goodbye.</Say>`)
  }
  await saveCallActivity(taskId, `Prospect said: ${speech}`, { source: 'twilio_speech', transcript: speech })
  const normalized = speech.toLowerCase()
  const reply = normalized.includes('yes') || normalized.includes('good') || normalized.includes('okay') || normalized.includes('sure')
    ? 'Great. We help organizations improve their operations with practical software solutions and implementation support. What is the biggest technology challenge your team is facing right now?'
    : normalized.includes('no') || normalized.includes('busy') || normalized.includes('later')
      ? 'Understood. What day and time would work better for a short follow-up call?'
      : 'Thank you for sharing that. Our solutions team can review your needs and suggest a practical next step. Would you be open to a short follow-up conversation?'
  await saveCallActivity(taskId, `Recommended next action: ${reply}`, { source: 'twilio_next_action', next_action: reply })
  return response(`<Gather input="speech" action="${publicOrigin}/api/twilio/voice?taskId=${encodeURIComponent(taskId)}" method="POST" speechTimeout="auto" language="en-US"><Say voice="alice">${xml(reply)}</Say></Gather><Say voice="alice">Thank you for your time. Goodbye.</Say>`)
}
