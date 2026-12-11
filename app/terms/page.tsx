import type { Metadata } from 'next'
import { LegalDocument } from '@/components/marketing/legal-document'
import { TERMS_MARKDOWN } from '@/lib/legal-documents'

export const metadata: Metadata = {
  title: 'Terms & Conditions | Alghahim Prospect OS',
  description: 'The terms governing use of Prospect OS by Alghahim Africa Ltd, including the free pilot, PayHero M-Pesa billing, and acceptable use (no spam, no resale).',
}

export default function TermsPage() {
  return (
    <LegalDocument
      title="Terms & Conditions"
      intro="The agreement between your business and Alghahim Africa Ltd for using Prospect OS."
      markdown={TERMS_MARKDOWN}
    />
  )
}
