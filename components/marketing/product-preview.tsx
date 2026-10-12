const pipeline = [
  { name: 'Oasis Health', meta: 'Hospital · Kampala', stage: 'Contacted', tone: 'bg-secondary text-secondary-foreground' },
  { name: 'Smile Dental Studio', meta: 'Dental clinic · Nairobi', stage: 'Qualified', tone: 'bg-primary/10 text-primary' },
  { name: 'Lakeview Academy', meta: 'School · Homa Bay', stage: 'New', tone: 'bg-muted text-muted-foreground' },
  { name: 'Meru Medical Centre', meta: 'Hospital · Meru', stage: 'Proposal', tone: 'bg-accent/20 text-accent-foreground' },
]

export function ProductPreview() {
  return (
    <div aria-hidden="true" className="relative">
      <div className="absolute -inset-4 -z-10 rounded-[2rem] bg-secondary/70" />
      <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-2xl shadow-foreground/10">
        <div className="flex items-center justify-between border-b border-border px-5 py-3">
          <p className="text-sm font-semibold">Pipeline</p>
          <p className="text-xs text-muted-foreground">This week</p>
        </div>
        <div className="grid grid-cols-3 gap-px bg-border">
          {[
            ['Leads', '128'],
            ['Replies', '23'],
            ['Won', '6'],
          ].map(([label, value]) => (
            <div key={label} className="bg-card px-5 py-4">
              <p className="text-xs text-muted-foreground">{label}</p>
              <p className="mt-1 text-xl font-semibold">{value}</p>
            </div>
          ))}
        </div>
        <ul className="divide-y divide-border">
          {pipeline.map((lead) => (
            <li key={lead.name} className="flex items-center justify-between gap-3 px-5 py-3.5">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{lead.name}</p>
                <p className="truncate text-xs text-muted-foreground">{lead.meta}</p>
              </div>
              <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${lead.tone}`}>{lead.stage}</span>
            </li>
          ))}
        </ul>
        <div className="m-4 rounded-xl bg-muted p-4">
          <p className="text-xs font-medium text-primary">Assistant</p>
          <p className="mt-1 text-sm leading-relaxed">Follow up with Oasis Health today. They opened your email twice and haven&apos;t replied yet.</p>
        </div>
      </div>
    </div>
  )
}
