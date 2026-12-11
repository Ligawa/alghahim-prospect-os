import { NextResponse } from 'next/server'
import { listAllAuthUsers, requireAdminApi } from '@/lib/admin-auth'
import { ENTITLEMENTS } from '@/lib/entitlements'
import { BILLING_CURRENCY, PLANS } from '@/lib/paystack'

const INTEGRATIONS = [
  { group: 'Database and authentication', description: 'Supabase powers sign-in, data and row-level security.', required: true, vars: ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY'] },
  { group: 'Payments', description: 'PayHero handles M-Pesa subscription checkout (STK prompt), callbacks and renewal prompts.', required: true, vars: ['PAYHERO_API_USERNAME', 'PAYHERO_API_PASSWORD', 'PAYHERO_CHANNEL_ID', 'PAYHERO_CALLBACK_URL'] },
  { group: 'Transactional email', description: 'Sends invitations, contact and meeting notifications.', required: true, vars: ['RESEND_API_KEY'] },
  { group: 'Sales mailbox (SMTP)', description: 'Platform mailbox used for sales and demo replies.', required: false, vars: ['SALES_SMTP_HOST', 'SALES_SMTP_PORT', 'SALES_SMTP_USER', 'SALES_SMTP_PASSWORD'] },
  { group: 'SMS and WhatsApp', description: 'Bird delivers workspace SMS campaigns.', required: false, vars: ['BIRD_ACCESS_KEY', 'BIRD_WORKSPACE_ID', 'BIRD_CHANNEL_ID'] },
  { group: 'AI assistant', description: 'Briefings, outreach drafts and the workspace assistant.', required: true, vars: ['GOOGLE_GENERATIVE_AI_API_KEY'] },
  { group: 'Voice support', description: 'Spoken support assistant on the public website.', required: false, vars: ['ELEVENLABS_API_KEY'] },
  { group: 'Prospect search', description: 'Google Maps powers business discovery.', required: true, vars: ['GOOGLE_MAPS_API_KEY'] },
  { group: 'Contact discovery', description: 'Hunter finds public decision-maker contacts for saved prospects.', required: false, vars: ['HUNTER_API_KEY'] },
  { group: 'Marketing: Meta', description: 'Facebook and Instagram connections for workspaces.', required: false, vars: ['META_APP_ID', 'META_APP_SECRET'] },
  { group: 'Marketing: LinkedIn', description: 'LinkedIn connections for workspaces.', required: false, vars: ['LINKEDIN_CLIENT_ID', 'LINKEDIN_CLIENT_SECRET'] },
  { group: 'File storage', description: 'Media library uploads.', required: false, vars: ['BLOB_READ_WRITE_TOKEN'] },
]

export async function GET() {
  const auth = await requireAdminApi('owner')
  if ('error' in auth) return auth.error
  const { service } = auth

  const [admins, users] = await Promise.all([service.from('app_admin_roles').select('user_id, role, created_at').eq('role', 'super_admin'), listAllAuthUsers(service)])
  const emailById = new Map(users.map((user) => [user.id, user.email]))

  return NextResponse.json({
    integrations: INTEGRATIONS.map((integration) => {
      const missing = integration.vars.filter((name) => !process.env[name])
      return { ...integration, configured: missing.length === 0, partial: missing.length > 0 && missing.length < integration.vars.length, missing }
    }),
    plans: (['free', 'starter', 'growth', 'professional'] as const).map((key) => ({
      key,
      name: ENTITLEMENTS[key].label,
      price: key === 'free' ? 0 : PLANS[key].monthlyPrice,
      tagline: key === 'free' ? 'Default for every new workspace.' : PLANS[key].tagline,
      limits: ENTITLEMENTS[key],
    })),
    currency: BILLING_CURRENCY,
    superAdmins: (admins.data ?? []).map((admin) => ({ user_id: admin.user_id, email: emailById.get(admin.user_id) ?? null, since: admin.created_at })),
    platform: {
      payheroCallback: process.env.PAYHERO_CALLBACK_URL ?? null,
      environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV ?? 'development',
      region: process.env.VERCEL_REGION ?? null,
      commit: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? null,
    },
  })
}
