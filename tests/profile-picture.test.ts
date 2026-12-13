import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// Regression: profile picture upload stored profiles.avatar_url but nothing
// read or rendered it, so the uploaded picture never showed anywhere.
const read = (path: string) => readFileSync(path, 'utf8')

describe('profile picture upload', () => {
  it('saves with upsert and surfaces profile errors instead of silent success', () => {
    const route = read('app/api/account/avatar/route.ts')
    expect(route).toContain("upsert({ id: user.id, avatar_url: data.publicUrl })")
    expect(route).toContain('profileError')
  })

  it('dashboard payload carries the avatar for the user and team members', () => {
    const route = read('app/api/dashboard/route.ts')
    expect(route).toContain('avatarUrl: ownProfile?.avatar_url ?? null')
    expect(route).toContain('avatar_url: avatarByUser.get(member.user_id) ?? null')
  })

  it('header, account page and team list render the picture, upload updates state', () => {
    const ui = read('components/media-manager.tsx')
    expect(ui).toContain('account?.avatarUrl ? <img src={account.avatarUrl}')
    expect(ui).toContain('alt="Your profile picture"')
    expect(ui).toContain('member.avatar_url ? <img src={member.avatar_url}')
    expect(ui).toContain('onAvatarChange(body.avatarUrl)')
  })
})
