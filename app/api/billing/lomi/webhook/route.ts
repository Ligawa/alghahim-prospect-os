import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/server'
import { verifyLomiWebhook } from '@/lib/lomi'
import { handleLomiWebhook,lomiBillingEnabled } from '@/lib/lomi-billing'
export async function POST(request:Request){if(!lomiBillingEnabled())return NextResponse.json({error:'Not enabled.'},{status:503});const raw=await request.text().catch(()=>'');if(raw.length>65536)return NextResponse.json({error:'Payload too large.'},{status:413});if(!verifyLomiWebhook(raw,request.headers.get('x-lomi-signature')))return NextResponse.json({error:'Invalid signature.'},{status:401});let payload:unknown;try{payload=JSON.parse(raw)}catch{return NextResponse.json({error:'Invalid JSON.'},{status:400})}try{const outcome=await handleLomiWebhook(createServiceClient(),payload);return NextResponse.json(outcome)}catch(e){console.error('[lomi-webhook]',e);return NextResponse.json({error:'Webhook handling failed.'},{status:500})}}
