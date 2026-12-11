import { NextResponse } from 'next/server'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'

/** Profile picture upload to the public 'avatars' storage bucket
 *  (created by migration 202612110006); URL stored on profiles.avatar_url. */
export async function POST(request: Request) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 })
  const form = await request.formData().catch(() => null)
  const file = form?.get('file')
  if (!(file instanceof File)) return NextResponse.json({ error: 'Choose an image file.' }, { status: 400 })
  if (!file.type.startsWith('image/') || file.size > 2_000_000) return NextResponse.json({ error: 'Use an image under 2 MB.' }, { status: 400 })
  const service = createServiceClient()
  const path = `${user.id}/${Date.now()}-${file.name.replace(/[^\w.-]/g, '')}`
  const { error: uploadError } = await service.storage.from('avatars').upload(path, file, { contentType: file.type, upsert: true })
  if (uploadError) return NextResponse.json({ error: `Upload failed (avatars bucket may not exist yet): ${uploadError.message}` }, { status: 502 })
  const { data } = service.storage.from('avatars').getPublicUrl(path)
  await service.from('profiles').update({ avatar_url: data.publicUrl }).eq('id', user.id)
  return NextResponse.json({ ok: true, avatarUrl: data.publicUrl })
}
