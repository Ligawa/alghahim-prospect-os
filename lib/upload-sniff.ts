// M6: never trust the client-supplied MIME type or extension.
export function sniffImage(bytes: Uint8Array): { ext: string; contentType: string } | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return { ext: 'png', contentType: 'image/png' }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { ext: 'jpg', contentType: 'image/jpeg' }
  if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP') return { ext: 'webp', contentType: 'image/webp' }
  if (bytes.length >= 6 && ['GIF87a', 'GIF89a'].includes(String.fromCharCode(...bytes.slice(0, 6)))) return { ext: 'gif', contentType: 'image/gif' }
  return null // SVG deliberately excluded: it can carry script.
}
export function looksLikeActiveContent(bytes: Uint8Array): boolean {
  const head = new TextDecoder().decode(bytes.slice(0, 512)).trimStart().toLowerCase()
  return head.startsWith('<') || head.startsWith('#!') || head.includes('<script') || head.includes('<svg') || head.includes('<?php')
}
