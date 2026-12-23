import { describe,expect,it,vi } from 'vitest'
import { createHmac } from 'node:crypto'
import { createLomiCheckoutSession,getLomiConfig,parseLomiWebhook,verifyLomiWebhook } from '@/lib/lomi'
import { isPublicPath } from '@/lib/public-paths'
import { readFileSync } from 'node:fs'
const env={LOMI_BILLING_ENABLED:'true',LOMI_SECRET_KEY:'lomi_sk_test_x',LOMI_WEBHOOK_SECRET:'whsec_test'}
describe('lomi',()=>{
 it('defaults sandbox for test key and flag off',()=>{expect(getLomiConfig(env).baseUrl).toContain('sandbox');expect(getLomiConfig({}).enabled).toBe(false)})
 it('creates session with X-API-Key and idempotency',async()=>{const f=vi.fn(async(_u:string,init:RequestInit)=>{expect((init.headers as Record<string,string>)['X-API-Key']).toBe('lomi_sk_test_x');expect((init.headers as Record<string,string>)['Idempotency-Key']).toBe('ref1');return new Response(JSON.stringify({id:'cs_1',checkout_url:'https://checkout.lomi.africa/cs_1',status:'open'}),{status:200})});const s=await createLomiCheckoutSession({amount:1199,currency:'KES',reference:'ref1',successUrl:'https://x/s',cancelUrl:'https://x/c',title:'Starter'},{env,fetchImpl:f as never});expect(s.id).toBe('cs_1')})
 it('verifies HMAC and parses reference',()=>{const raw=JSON.stringify({event:'PAYMENT_SUCCEEDED',data:{checkout_session_id:'cs_1',metadata:{reference:'ref1'}}});const sig=createHmac('sha256','whsec_test').update(raw).digest('hex');expect(verifyLomiWebhook(raw,sig,env)).toBe(true);expect(verifyLomiWebhook(raw,'bad',env)).toBe(false);expect(parseLomiWebhook(JSON.parse(raw))?.reference).toBe('ref1')})
 it('webhook route is exempt from sign-in, checkout and lookalikes are not',()=>{expect(isPublicPath('/api/billing/lomi/webhook')).toBe(true);expect(isPublicPath('/api/billing/lomi/checkout')).toBe(false);expect(isPublicPath('/api/billing/lomi/webhookXYZ')).toBe(false);expect(isPublicPath('/api/billing/lomi/webhook/extra')).toBe(false)})
 it('billing UI shows Lomi card button only when enabled and posts plan to checkout',()=>{const ui=readFileSync('components/billing-view.tsx','utf8');expect(ui).toContain('lomiEnabled &&');expect(ui).toContain("'/api/billing/lomi/checkout'");expect(ui).toContain('plan, period: billingPeriod');expect(ui).toContain('openExternal(body.checkoutUrl)');expect(ui).toContain('by card (Lomi)')})
})
