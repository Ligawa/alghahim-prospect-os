import { ArrowDown, Bot, MapPin, Send, Store } from 'lucide-react'

const sources = [
  { icon: MapPin, title: 'Google Maps', body: 'Public business profiles' },
  { icon: Store, title: 'Business directory', body: 'Businesses that list themselves' },
]

const workflow = [
  { icon: Bot, title: 'AI drafts the first message', body: 'Personalised from each business profile' },
  { icon: Send, title: 'Your team reviews and sends', body: 'Email and SMS, with consent checks' },
]

export function ProductPreview() {
  return (
    <div className="relative" aria-label="How leads flow into your workspace">
      <div aria-hidden="true" className="absolute -inset-4 -z-10 rounded-[2rem] bg-secondary/70" />
      <div className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 shadow-2xl shadow-foreground/10 sm:p-6">
        <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Lead sources</p>
        <ul className="grid gap-3 sm:grid-cols-2">
          {sources.map(({ icon: Icon, title, body }) => (
            <li key={title} className="flex items-center gap-3 rounded-xl border border-border bg-background p-4">
              <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-secondary text-primary">
                <Icon aria-hidden="true" className="size-4" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold">{title}</p>
                <p className="text-xs text-muted-foreground">{body}</p>
              </div>
            </li>
          ))}
        </ul>

        <ArrowDown aria-hidden="true" className="mx-auto size-5 text-muted-foreground" />

        <div className="rounded-xl bg-primary p-5 text-primary-foreground">
          <p className="text-sm font-semibold">Your shared workspace</p>
          <p className="mt-1 text-sm text-primary-foreground/80">One pipeline for every lead, task and follow-up.</p>
          <ul className="mt-4 flex flex-col gap-3">
            {workflow.map(({ icon: Icon, title, body }) => (
              <li key={title} className="flex items-start gap-3 rounded-lg bg-primary-foreground/10 p-3">
                <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                <div>
                  <p className="text-sm font-medium">{title}</p>
                  <p className="text-xs text-primary-foreground/75">{body}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  )
}
