import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

describe('header language selector placement', () => {
  it('sits between Daily briefing and the theme icon', () => {
    const source = readFileSync('components/media-manager.tsx', 'utf8')
    const briefing = source.indexOf('Daily briefing</Button>')
    const language = source.indexOf('<LanguageSelector />', briefing)
    const theme = source.indexOf('<ThemeToggle />', language)
    expect(briefing).toBeGreaterThan(-1)
    expect(language).toBeGreaterThan(briefing)
    expect(theme).toBeGreaterThan(language)
  })
})
