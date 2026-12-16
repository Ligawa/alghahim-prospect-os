import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

describe('WhatsApp discoverability', () => {
  it('links /whatsapp from the main, CRM and detail-page sidebars', () => {
    for (const path of ['components/media-manager.tsx', 'components/crm-sidebar.tsx', 'components/app-shell.tsx']) {
      const source = read(path)
      expect(source, path).toContain("'WhatsApp'")
      expect(source, path).toContain("'/whatsapp'")
    }
  })
})
