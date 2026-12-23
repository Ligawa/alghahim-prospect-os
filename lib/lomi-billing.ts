import { randomUUID } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { BILLING_CONFIG,BILLING_CURRENCY,PLANS,addDays,fromSubunit,isPlanKey,planPriceFor,toSubunit,type BillingPeriod,type PlanKey } from '@/lib/billing-plans'
import { getSubscriptionRow,resolveSubscription } from '@/lib/entitlements'
import { foundingWorkspacesCount } from '@/lib/payhero-billing'
import { LomiError,createLomiCheckoutSession,getLomiCheckoutSession,getLomiConfig,getLomiTransaction,parseLomiWebhook } from '@/lib/lomi'
import { recordAuditEvent } from '@/lib/audit'
type Service=SupabaseClient;type Env=Record<string,string|undefined>
export const lomiBillingEnabled=(env:Env=process.env)=>getLomiConfig(env).enabled
export async function startLomiCheckout(service:Service,input:{workspaceId:string;userId:string;userEmail:string|null;plan:PlanKey;origin:string;period?:BillingPeriod},options:{env?:Env;fetchImpl?:typeof fetch;now?:Date}={}){
 const env=options.env??process.env;if(!getLomiConfig(env).enabled)throw new LomiError('Lomi billing is not switched on yet.',403)
 const now=options.now??new Date();const period:BillingPeriod=input.period==='annual'?'annual':'monthly'
 const subscription=await getSubscriptionRow(service,input.workspaceId);const resolved=resolveSubscription(subscription,now)
 const currentEnd=subscription?.current_period_end?new Date(subscription.current_period_end):null
 const isRenewal=Boolean(subscription&&subscription.plan===input.plan&&currentEnd&&currentEnd>now&&resolved.state==='active')
 const periodStart=isRenewal&&currentEnd?currentEnd:now;const periodEnd=addDays(periodStart,period==='annual'?BILLING_CONFIG.annualDays:BILLING_CONFIG.cycleDays)
 const {count}=await service.from('workspace_members').select('user_id',{count:'exact',head:true}).eq('workspace_id',input.workspaceId)
 const seats=Math.max(1,count??1);if(seats>PLANS[input.plan].limits.seats)throw new LomiError(`Your workspace has ${seats} team members, more than the ${PLANS[input.plan].name} plan allows.`,400)
 const founding=(await foundingWorkspacesCount(service))<BILLING_CONFIG.founding.maxWorkspaces||Boolean(subscription?.founding_offer)
 const foundingPaymentsMade=founding?((await service.from('billing_transactions').select('id',{count:'exact',head:true}).eq('workspace_id',input.workspaceId).eq('founding_offer',true).eq('status','success')).count??0):0
 const price=planPriceFor(input.plan,{founding,foundingPaymentsMade,period,seats})
 const reference=`pos-lomi-${randomUUID()}`;const expiresAt=new Date(now.getTime()+BILLING_CONFIG.intentExpiryMinutes*60_000)
 const {error}=await service.from('billing_transactions').insert({reference,workspace_id:input.workspaceId,user_id:input.userId,plan:input.plan,amount:toSubunit(price.amount),currency:BILLING_CURRENCY,status:'pending',provider:'lomi',purpose:isRenewal?'renewal':'subscription',period_start:periodStart.toISOString(),period_end:periodEnd.toISOString(),base_amount:toSubunit(price.baseAmount),discount_percent:price.discountPercent,founding_offer:founding&&price.discountPercent>0,seats,expires_at:expiresAt.toISOString()})
 if(error)throw new LomiError('Could not start checkout. Please try again.',500)
 try{const session=await createLomiCheckoutSession({amount:price.amount,currency:BILLING_CURRENCY,reference,customerEmail:input.userEmail,successUrl:`${input.origin}/?view=Billing&lomi=success`,cancelUrl:`${input.origin}/?view=Billing&lomi=cancelled`,title:`Prospect OS ${PLANS[input.plan].name}`},{env,fetchImpl:options.fetchImpl})
 await service.from('billing_transactions').update({provider_reference:session.id,checkout_request_id:session.id,updated_at:now.toISOString()}).eq('reference',reference)
 await recordAuditEvent(service,{workspaceId:input.workspaceId,actorId:input.userId,eventType:'billing_checkout_started',metadata:{provider:'lomi',plan:input.plan,reference,amount:price.amount}})
 return{reference,checkoutUrl:session.checkoutUrl,status:'pending',amount:price.amount,seats,periodStart:periodStart.toISOString(),periodEnd:periodEnd.toISOString()}}
 catch(e){await service.from('billing_transactions').update({status:'init_failed',failure_reason:e instanceof Error?e.message:'Checkout failed',updated_at:now.toISOString()}).eq('reference',reference);throw e}}
export async function handleLomiWebhook(service:Service,payload:unknown,options:{env?:Env;fetchImpl?:typeof fetch;now?:Date}={}){
 const parsed=parseLomiWebhook(payload);if(!parsed)return{received:true,ignored:true as const}
 if(parsed.event&&!['PAYMENT_SUCCEEDED','payment.succeeded'].includes(parsed.event))return{received:true,ignored:true as const}
 const now=options.now??new Date()
 // PAYMENT_SUCCEEDED data is a transaction; metadata may be absent, so also
 // resolve the intent by the checkout session id recorded at creation.
 let intent=null
 if(parsed.reference){const {data}=await service.from('billing_transactions').select('*').eq('reference',parsed.reference).maybeSingle();intent=data}
 if(!intent&&parsed.sessionId){const {data}=await service.from('billing_transactions').select('*').eq('provider','lomi').eq('provider_reference',parsed.sessionId).maybeSingle();intent=data}
 if(!intent||intent.provider!=='lomi'||!isPlanKey(intent.plan))return{received:true,ignored:true as const}
 const reference=intent.reference as string
 if(intent.status==='success')return{received:true,ignored:false as const,duplicate:true}
 const sessionId=parsed.sessionId||intent.provider_reference||intent.checkout_request_id
 // Webhook is a hint: re-verify server-side. Prefer the checkout session;
 // fall back to the transaction (docs: fulfill when transaction_status completed).
 let verified=null
 if(sessionId){try{verified=await getLomiCheckoutSession(sessionId,{env:options.env,fetchImpl:options.fetchImpl})}catch{verified=null}}
 if((!verified||verified.status!=='completed')&&parsed.transactionId){const tx=await getLomiTransaction(parsed.transactionId,{env:options.env,fetchImpl:options.fetchImpl});if(tx.status==='completed')verified=tx;else verified??=tx}
 if(!verified)return{received:true,ignored:true as const}
 const metaRef=typeof verified.metadata.reference==='string'?verified.metadata.reference:typeof verified.metadata.order_id==='string'?verified.metadata.order_id:null
 const amountOk=verified.amount===null||verified.amount===fromSubunit(intent.amount)
 const currencyOk=!verified.currency||verified.currency===intent.currency
 if(verified.status!=='completed'||!amountOk||!currencyOk||(metaRef&&metaRef!==reference)){
   await service.from('billing_transactions').update({status:verified.status==='completed'?'amount_mismatch':'pending',raw_callback:payload,callback_received_at:now.toISOString(),updated_at:now.toISOString()}).eq('reference',reference)
   return{received:true,ignored:false as const,mismatch:verified.status==='completed'}}
 const periodStart=intent.period_start&&new Date(intent.period_start)>now?new Date(intent.period_start):now
 const duration=intent.period_start&&intent.period_end?new Date(intent.period_end).getTime()-new Date(intent.period_start).getTime():0
 const periodEnd=intent.period_start&&new Date(intent.period_start)>now&&intent.period_end?new Date(intent.period_end):duration>0?new Date(periodStart.getTime()+duration):addDays(periodStart,BILLING_CONFIG.cycleDays)
 const {data:claimed,error:claimError}=await service.from('billing_transactions').update({status:'success',provider_reference:sessionId??parsed.transactionId,checkout_request_id:sessionId??intent.checkout_request_id,raw_callback:payload,callback_received_at:now.toISOString(),period_start:periodStart.toISOString(),period_end:periodEnd.toISOString(),activated_at:now.toISOString(),updated_at:now.toISOString()}).eq('reference',reference).neq('status','success').select('reference').maybeSingle()
 if(claimError)throw new LomiError('Could not record payment.',500)
 if(!claimed)return{received:true,ignored:false as const,duplicate:true}
 const {error:subError}=await service.from('workspace_subscriptions').upsert({workspace_id:intent.workspace_id,plan:intent.plan,status:'active',provider:'lomi',current_period_start:periodStart.toISOString(),current_period_end:periodEnd.toISOString(),grace_ends_at:null,trial_ends_at:null,founding_offer:Boolean(intent.founding_offer),billing_period:duration>BILLING_CONFIG.cycleDays*86_400_000?'annual':'monthly',paid_seats:Math.max(1,intent.seats??1),last_reference:reference,last_payment_at:now.toISOString(),updated_at:now.toISOString()},{onConflict:'workspace_id'})
 if(subError)throw new LomiError('Could not activate subscription.',500)
 await recordAuditEvent(service,{workspaceId:intent.workspace_id,actorId:intent.user_id??intent.workspace_id,eventType:'billing_payment_confirmed',metadata:{provider:'lomi',plan:intent.plan,reference,amount:fromSubunit(intent.amount)}})
 return{received:true,ignored:false as const,activated:true}}
