import { redirect } from 'next/navigation'

/** Legacy renewal-email link target; Billing lives in the shell. */
export default function BillingRedirectPage() {
  redirect('/?view=Billing')
}
