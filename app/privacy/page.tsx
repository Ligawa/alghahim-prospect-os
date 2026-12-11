import type { Metadata } from 'next'
import Link from 'next/link'
import { SiteFooter } from '@/components/marketing/site-footer'
import { SiteHeader } from '@/components/marketing/site-header'

export const metadata: Metadata = {
  title: 'Privacy | Alghahim Prospect OS',
  description: 'Learn how Alghahim Africa Ltd handles business directory information and how to request access, correction, removal or an outreach opt-out.',
}

const countries = 'Kenya, Uganda, Tanzania, Rwanda, Burundi, South Sudan and Ethiopia'
const requestEmail = 'mailto:info@alghahim.co.ke?subject=Business%20directory%20privacy%20request&body=Business%20name%3A%0A%0ACountry%20and%20town%3A%0A%0APublic%20website%20or%20listing%20link%20(if%20available)%3A%0A%0ARequest%20(type%20of%20change%2C%20removal%2C%20or%20information)%3A%0A'

export default function PrivacyPage() {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <SiteHeader />
      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-14 sm:px-6 lg:py-20">
        <header className="max-w-3xl">
          <p className="text-sm font-medium text-primary">Alghahim Prospect OS</p>
          <h1 className="mt-2 text-balance text-4xl font-semibold tracking-tight sm:text-5xl">Privacy and your choices</h1>
          <p className="mt-5 text-pretty text-lg leading-relaxed text-muted-foreground">
            This page explains what business information we use, why we use it, and how a business can ask us to correct or remove a listing or stop outreach.
          </p>
          <p className="mt-3 text-sm text-muted-foreground">Last updated: December 11, 2026</p>
        </header>

        <div className="mt-10 rounded-xl border border-border bg-card p-5 sm:p-6">
          <h2 className="text-lg font-semibold">At a glance</h2>
          <ul className="mt-3 flex flex-col gap-2 text-sm leading-relaxed text-muted-foreground">
            <li>Prospect records are for business-to-business discovery and outreach.</li>
            <li>We use business information that has been made public; we do not buy lists or collect from private accounts or login-protected pages.</li>
            <li>Businesses can request access, correction, removal or an outreach opt-out by emailing us.</li>
            <li>Self-submitted directory profiles are publicly visible after approval; Prospect OS prospect records are available only to signed-in clients.</li>
            <li>Website chat, enquiry forms and social-media connections are being introduced for clients; they stay switched off for a workspace until the safeguards described below are in place.</li>
          </ul>
        </div>

        <div className="mt-12 flex flex-col gap-10">
          <section aria-labelledby="data-we-hold">
            <h2 id="data-we-hold" className="text-2xl font-semibold tracking-tight">Business directory data</h2>
            <div className="mt-5 flex flex-col gap-6">
              <div>
                <h3 className="font-semibold">What information we hold</h3>
                <p className="mt-2 leading-relaxed text-muted-foreground">
                  For business prospect records, we may hold a business name, publicly listed email address and phone number, social media pages, location, business category or description, website, and a contact person only where the business has named one publicly. We record the public source for each prospect record. We do not seek private account details, inbox contents, passwords or information behind a login.
                </p>
              </div>
              <div>
                <h3 className="font-semibold">Where it comes from</h3>
                <p className="mt-2 leading-relaxed text-muted-foreground">
                  Prospect records are compiled from information businesses have published publicly, such as their own websites, public business listings and public social pages. We do not buy contact lists. Separately, businesses can submit their own profile through our directory form; we review those submissions before publication.
                </p>
              </div>
              <div>
                <h3 className="font-semibold">Why we use it</h3>
                <p className="mt-2 leading-relaxed text-muted-foreground">
                  We use business information to help businesses discover one another and support relevant business-to-business contact. Prospect records are not intended for personal or unrelated use.
                </p>
              </div>
              <div>
                <h3 className="font-semibold">Who can see it</h3>
                <p className="mt-2 leading-relaxed text-muted-foreground">
                  Prospect records inside the Prospect OS workspace are available to signed-in clients with access to the product. We do not sell the directory or provide a bulk-download facility. Approved profiles submitted by businesses themselves are displayed on our public directory so other businesses can find them. A business can ask us to remove its submitted profile at any time.
                </p>
              </div>
            </div>
          </section>

          <section aria-labelledby="your-choices">
            <h2 id="your-choices" className="text-2xl font-semibold tracking-tight">Your choices and opt-out options</h2>
            <p className="mt-3 leading-relaxed text-muted-foreground">
              A business or its authorized representative can ask us to see the information we hold, correct inaccurate details, or remove a business listing. You can also ask us to stop using a business contact for Prospect OS outreach. There is no charge to make a request.
            </p>
            <ol className="mt-5 flex list-decimal flex-col gap-3 pl-5 leading-relaxed text-muted-foreground marker:font-medium marker:text-foreground">
              <li>Email <a className="font-medium text-primary underline underline-offset-4" href="mailto:info@alghahim.co.ke">info@alghahim.co.ke</a> with the subject “Business directory privacy request.”</li>
              <li>Include the business name and country or town so we can find the right record. A website, public listing link, or the email address or phone number shown in the listing can help us identify it.</li>
              <li>Tell us what you want: a copy or explanation of the information, a correction, removal from the directory, or no further Prospect OS outreach.</li>
              <li>We may contact you if we need a reasonable way to confirm that you are authorized to make the request. Please do not send identity documents unless we specifically explain why they are needed.</li>
            </ol>
            <p className="mt-5 leading-relaxed text-muted-foreground">
              We will remove an identified business listing within 5 business days and confirm by email. We will also action a correction or access request and explain if we need more information. When a business asks to be removed, we will not knowingly add that listing back to the directory.
            </p>
            <a href={requestEmail} className="mt-5 inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-5 py-3 text-sm font-medium text-primary-foreground hover:opacity-90">
              Email a privacy or opt-out request
            </a>
          </section>

          <section aria-labelledby="outreach-opt-out">
            <h2 id="outreach-opt-out" className="text-2xl font-semibold tracking-tight">Stopping campaign messages</h2>
            <p className="mt-3 leading-relaxed text-muted-foreground">
              Campaign messages sent through Prospect OS include a way to opt out. For email, use the unsubscribe link in the message; it updates the contact&apos;s email preference and stops active campaign emails to that contact. For SMS, the message includes “Reply STOP to opt out.” The sending client must honor an opt-out and record the contact&apos;s SMS preference in Prospect OS; future campaign steps check that recorded preference before sending.
            </p>
            <p className="mt-3 leading-relaxed text-muted-foreground">
              An email or SMS campaign opt-out stops that channel&apos;s campaign messages; it does not by itself remove a business from the public directory or remove its prospect record. To request either of those, email us using the privacy request steps above. Prospect OS clients must only contact businesses for genuine business purposes, must not send spam or bulk unsolicited marketing, and must not copy, resell or share directory data outside the product. If a business asks a client directly not to be contacted, the client must stop outreach and tell us so we can handle any directory request. We may suspend accounts that misuse the directory.
            </p>
          </section>

          <section aria-labelledby="chat-forms-social">
            <h2 id="chat-forms-social" className="text-2xl font-semibold tracking-tight">Website chat, enquiry forms and social connections</h2>
            <p className="mt-3 leading-relaxed text-muted-foreground">
              Prospect OS is adding tools that let a client business hear from its own website visitors and manage its own social-media presence. These features are switched off for a workspace until the safeguards in this section are in place, and website chat additionally stays off until the business has named who will answer it and during which hours. This section describes how the information is handled when a client switches them on.
            </p>
            <div className="mt-5 flex flex-col gap-6">
              <div>
                <h3 className="font-semibold">Website chat</h3>
                <p className="mt-2 leading-relaxed text-muted-foreground">
                  If a business enables chat on its website, a visitor can send messages to that business through Prospect OS. We store the conversation, and the visitor&apos;s name and email address only where the visitor chooses to give them — a visitor may chat without giving an email address. Transcripts are visible only to the business whose website the chat came from, and are used to answer the enquiry and, where the visitor agrees to be contacted, to follow up. Chat is answered by people, not by an automated system pretending to be a person, and the chat box shows when the business is offline rather than promising a live reply.
                </p>
              </div>
              <div>
                <h3 className="font-semibold">Enquiry forms</h3>
                <p className="mt-2 leading-relaxed text-muted-foreground">
                  A business can publish an enquiry form through Prospect OS. Submitting a form sends the details entered — typically a name, email address and message — to that business, which may keep them as a prospect record labelled with the form as its source and the date submitted. Every form includes a consent checkbox (“I agree to be contacted about this enquiry”); a form cannot be published without it, and submitting without ticking it is not accepted. Form details are visible only to the business that published the form.
                </p>
              </div>
              <div>
                <h3 className="font-semibold">Social-media connections</h3>
                <p className="mt-2 leading-relaxed text-muted-foreground">
                  A business can connect its own Facebook/Meta and LinkedIn accounts to Prospect OS so its authorised team members can publish posts to its own pages and profile and see how those posts perform. Connection is done through the platform&apos;s own sign-in and permission screens; we store an encrypted access token, the account name and the permissions granted, and we do not receive or store the account password. We do not scrape LinkedIn or any other platform, automate connection requests or messages, or use a personal account to prospect. A business can ask us to disconnect an account at any time, which removes the stored token. Where a platform lead form is used, the consent wording shown by that platform applies to the details submitted through it.
                </p>
              </div>
              <div>
                <h3 className="font-semibold">Your choices for chat, forms and social data</h3>
                <p className="mt-2 leading-relaxed text-muted-foreground">
                  If you contacted a business through its website chat or enquiry form and want a copy of what was submitted, a correction, or deletion, contact that business first — it controls its own prospect records — or email us at <a className="font-medium text-primary underline underline-offset-4" href="mailto:info@alghahim.co.ke">info@alghahim.co.ke</a> and we will help route the request. Opting out of outreach works as described above and applies however the contact details were obtained.
                </p>
              </div>
            </div>
          </section>

          <section aria-labelledby="retention-and-law">
            <h2 id="retention-and-law" className="text-2xl font-semibold tracking-tight">Keeping information current</h2>
            <p className="mt-3 leading-relaxed text-muted-foreground">
              We review directory information regularly, remove businesses we learn have closed, and update details when we learn they have changed. We keep information only while it is useful for the purposes described here or as needed to handle a request and maintain our records.
            </p>
          </section>

          <section aria-labelledby="law-and-contact">
            <h2 id="law-and-contact" className="text-2xl font-semibold tracking-tight">The law and how to reach us</h2>
            <p className="mt-3 leading-relaxed text-muted-foreground">
              Alghahim Africa Ltd is a Kenyan company. We handle this information under Kenya&apos;s Data Protection Act, 2019, and apply the same protections to businesses in {countries}.
            </p>
            <address className="mt-4 not-italic leading-relaxed text-muted-foreground">
              Alghahim Africa Ltd<br />
              Ndhiwa, Homa Bay County, Kenya<br />
              <a className="text-primary underline underline-offset-4" href="mailto:info@alghahim.co.ke">info@alghahim.co.ke</a><br />
              <a className="text-primary underline underline-offset-4" href="tel:+254716319763">+254 716 319 763</a>
            </address>
            <p className="mt-5 text-sm leading-relaxed text-muted-foreground">
              This page is general information about our practices, not legal advice. For sales or product questions, visit our <Link href="/contact" className="font-medium text-primary underline underline-offset-4">contact page</Link>.
            </p>
          </section>
        </div>
      </main>
      <SiteFooter />
    </div>
  )
}
