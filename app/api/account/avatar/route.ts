import { NextResponse } from 'next/server'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'
import { sniffImage } from '@/lib/upload-sniff'

/** Profile picture upload to the public 'avatars' storage bucket
 *  (created by migration 202612110006); URL stored on profiles.avatar_url. */
export async function POST(request: Request) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 })
  const form = await request.formData().catch(() => null)
  const file = form?.get('file')
  if (!(file instanceof File)) return NextResponse.json({ error: 'Choose an image file.' }, { status: 400 })
  if (file.size > 2_000_000 || file.size === 0) return NextResponse.json({ error: 'Use an image under 2 MB.' }, { status: 400 })
  const bytes = new Uint8Array(await file.arrayBuffer())
  const sniffed = sniffImage(bytes)
  if (!sniffed) return NextResponse.json({ error: 'Use a PNG, JPEG, WebP or GIF image.' }, { status: 415 })
  const service = createServiceClient()
  const path = `${user.id}/${Date.now()}.${sniffed.ext}`
  const { error: uploadError } = await service.storage.from('avatars').upload(path, bytes, { contentType: sniffed.contentType, upsert: true })
  if (uploadError) { console.error('[avatar] upload failed', uploadError); return NextResponse.json({ error: 'Upload failed. Please retry.' }, { status: 502 }) }
  const { data } = service.storage.from('avatars').getPublicUrl(path)
  // Upsert (not update): a user without a profiles row yet would otherwise
  // match zero rows and the picture would silently never show anywhere.
  const { error: profileError } = await service.from('profiles').upsert({ id: user.id, avatar_url: data.publicUrl })
  if (profileError) { console.error('[avatar] profile save failed', profileError); return NextResponse.json({ error: 'Picture uploaded but could not be saved to your profile.' }, { status: 502 }) }
  return NextResponse.json({ ok: true, avatarUrl: data.publicUrl })
}
