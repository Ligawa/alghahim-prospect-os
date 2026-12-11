import Link from 'next/link'

export function SiteFooter() {
  return (
    <footer className="border-t border-border bg-card">
      <div className="mx-auto flex max-w-6xl flex-col gap-8 px-4 py-12 sm:px-6 md:flex-row md:items-start md:justify-between">
        <div className="max-w-sm">
          <div className="flex items-center gap-2.5 font-semibold text-foreground">
            <img src="/images/logo.png" alt="" width={28} height={28} className="size-7 rounded-md object-cover" />
            Alghahim Prospect OS
          </div>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
            Find, qualify and win business customers across East Africa from one workspace.
          </p>
        </div>
        <div className="flex flex-wrap gap-12 text-sm">
          <div className="flex flex-col gap-2">
            <p className="font-medium text-foreground">Product</p>
            <Link href="/#dataset" className="text-muted-foreground hover:text-foreground">Dataset</Link>
            <Link href="/#workflow" className="text-muted-foreground hover:text-foreground">How it works</Link>
            <Link href="/#features" className="text-muted-foreground hover:text-foreground">Features</Link>
            <Link href="/pricing" className="text-muted-foreground hover:text-foreground">Pricing</Link>
            <Link href="/#faq" className="text-muted-foreground hover:text-foreground">FAQ</Link>
            <Link href="/login" className="text-muted-foreground hover:text-foreground">Sign in</Link>
          </div>
          <div className="flex flex-col gap-2">
            <p className="font-medium text-foreground">Directory</p>
            <Link href="/directory/join" className="text-muted-foreground hover:text-foreground">List your business</Link>
          </div>
          <div className="flex flex-col gap-2">
            <p className="font-medium text-foreground">Company</p>
            <Link href="/contact" className="text-muted-foreground hover:text-foreground">Contact sales</Link>
            <Link href="/privacy" className="text-muted-foreground hover:text-foreground">Privacy Policy</Link>
            <Link href="/terms" className="text-muted-foreground hover:text-foreground">Terms &amp; Conditions</Link>
            <a href="mailto:info@alghahim.co.ke" className="text-muted-foreground hover:text-foreground">info@alghahim.co.ke</a>
            <a href="https://wa.me/254716319763" className="text-muted-foreground hover:text-foreground">WhatsApp +254 716 319 763</a>
          </div>
        </div>
      </div>
      <div className="border-t border-border">
        <p className="mx-auto max-w-6xl px-4 py-5 text-xs text-muted-foreground sm:px-6">
          {`© ${new Date().getFullYear()} Alghahim. All rights reserved.`}
        </p>
      </div>
    </footer>
  )
}
