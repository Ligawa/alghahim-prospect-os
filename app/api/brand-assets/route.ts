import { del, put } from '@vercel/blob'
import { randomUUID } from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'

const MAX_BYTES = 5 * 1024 * 1024
const TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml', 'image/x-icon'])
const kinds = new Set(['logo', 'favicon'])

function jsonError(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status })
}

export async function GET() {
  const { data, error } = await (await createServerClient()).from('brand_assets').select('*').order('created_at', { ascending: false })
  if (error) { console.error('[v0] asset list failed', error); return jsonError('Unable to load assets.', 500) }
  return NextResponse.json({ assets: data ?? [] })
}

export async function POST(request: NextRequest) {
  try {
    const form = await request.formData()
    const file = form.get('file')
    const kind = String(form.get('kind') ?? '')
    const name = String(form.get('name') ?? '')
    if (!(file instanceof File) || !kinds.has(kind)) return jsonError('Choose a valid file and asset type.')
    if (!TYPES.has(file.type) || file.size > MAX_BYTES) return jsonError('Use a PNG, JPG, WebP, SVG, or ICO file under 5 MB.')
    const pathname = `brand-assets/${kind}/${randomUUID()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, '-')}`
    const blob = await put(pathname, file, { access: 'public', addRandomSuffix: false })
    const supabase = await createServerClient()
    const { data, error } = await supabase.from('brand_assets').insert({ kind, name: name || file.name, pathname: blob.pathname, url: blob.url, content_type: file.type, size_bytes: file.size, is_active: false }).select().single()
    if (error) { await del(blob.url); console.error('[v0] asset metadata insert failed', error); return jsonError('Unable to save asset.', 500) }
    return NextResponse.json({ asset: data }, { status: 201 })
  } catch (error) { console.error('[v0] asset upload failed', error); return jsonError('Upload failed.', 500) }
}

export async function PATCH(request: NextRequest) {
  const { id } = await request.json()
  if (!id) return jsonError('Missing asset id.')
  const supabase = await createServerClient()
  const { data: asset, error: findError } = await supabase.from('brand_assets').select('kind').eq('id', id).single()
  if (findError || !asset) return jsonError('Asset not found.', 404)
  const { error } = await supabase.from('brand_assets').update({ is_active: true, updated_at: new Date().toISOString() }).eq('kind', asset.kind).neq('id', id)
  if (error) return jsonError('Unable to activate asset.', 500)
  const result = await supabase.from('brand_assets').update({ is_active: true, updated_at: new Date().toISOString() }).eq('id', id).select().single()
  if (result.error) return jsonError('Unable to activate asset.', 500)
  return NextResponse.json({ asset: result.data })
}

export async function DELETE(request: NextRequest) {
  const { id } = await request.json()
  const supabase = await createServerClient()
  const { data: asset, error: findError } = await supabase.from('brand_assets').select('url').eq('id', id).single()
  if (findError || !asset) return jsonError('Asset not found.', 404)
  const { error } = await supabase.from('brand_assets').delete().eq('id', id)
  if (error) return jsonError('Unable to delete asset.', 500)
  try { await del(asset.url) } catch (error) { console.error('[v0] blob delete failed', error) }
  return NextResponse.json({ ok: true })
}
