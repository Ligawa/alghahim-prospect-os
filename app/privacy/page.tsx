import type { Metadata } from 'next'
import { LegalDocument } from '@/components/marketing/legal-document'
import { PRIVACY_POLICY_MARKDOWN } from '@/lib/legal-documents'

export const metadata: Metadata = {
  title: 'Privacy Policy | Alghahim Prospect OS',
  description: 'How Alghahim Africa Ltd handles personal data in Prospect OS, including the East Africa business dataset and how to request correction, removal or an outreach opt-out.',
}

export default function PrivacyPage() {
  return (
    <LegalDocument
      title="Privacy Policy"
      intro="What personal data we process, why, and how to exercise your rights — including correction, removal from the business dataset, and opting out of outreach."
      markdown={PRIVACY_POLICY_MARKDOWN}
    />
  )
}
