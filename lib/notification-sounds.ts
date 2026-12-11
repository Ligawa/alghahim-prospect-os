/**
 * Agent notification sounds (Wilson, 11 Dec 2026): a tone when a new
 * website chat, visitor message or support ticket arrives. Tones are
 * the four uploaded by Wilson, served from /public/sounds.
 *
 * Tones ship as base64 text (/public/sounds/*.mp3.b64, decoded to a
 * blob at runtime) because the repo snapshot push is UTF-8 only.
 * Preferences are per-browser (localStorage): chosen tone + mute.
 * Playback is autoplay-safe — browsers block audio before the first
 * user interaction, so we unlock on the first pointer/key press and
 * silently skip playback if the browser still refuses.
 */

export type NotificationSound = { id: string; label: string; src: string }

export const NOTIFICATION_SOUNDS: NotificationSound[] = [
  { id: 'notification', label: 'Notification (default)', src: '/sounds/notification.mp3.b64' },
  { id: 'whatsapp', label: 'WhatsApp tone', src: '/sounds/whatsapp.mp3.b64' },
  { id: 'chime', label: 'Chime', src: '/sounds/chime.mp3.b64' },
  { id: 'click', label: 'Soft click', src: '/sounds/click.mp3.b64' },
]

export const DEFAULT_SOUND_ID = 'notification'
export const SOUND_PREFS_KEY = 'prospect-os-notification-sound'

export type SoundPrefs = { soundId: string; muted: boolean }

export function soundById(id: string | null | undefined): NotificationSound {
  return NOTIFICATION_SOUNDS.find((sound) => sound.id === id) ?? NOTIFICATION_SOUNDS[0]
}

/** Parse stored prefs defensively; anything unknown falls back to defaults. */
export function parseSoundPrefs(raw: string | null | undefined): SoundPrefs {
  if (!raw) return { soundId: DEFAULT_SOUND_ID, muted: false }
  try {
    const parsed = JSON.parse(raw) as Partial<SoundPrefs>
    return {
      soundId: soundById(typeof parsed.soundId === 'string' ? parsed.soundId : null).id,
      muted: parsed.muted === true,
    }
  } catch {
    return { soundId: DEFAULT_SOUND_ID, muted: false }
  }
}

export function loadSoundPrefs(): SoundPrefs {
  if (typeof window === 'undefined') return { soundId: DEFAULT_SOUND_ID, muted: false }
  try {
    return parseSoundPrefs(window.localStorage.getItem(SOUND_PREFS_KEY))
  } catch {
    return { soundId: DEFAULT_SOUND_ID, muted: false }
  }
}

export function saveSoundPrefs(prefs: SoundPrefs): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(SOUND_PREFS_KEY, JSON.stringify(prefs))
  } catch {
    // Private mode etc. — preference simply does not persist.
  }
}

const blobUrls = new Map<string, string>()
let unlocked = false
let unlockArmed = false

/** Arm a one-time unlock so later programmatic playback is allowed. */
export function armSoundUnlock(): void {
  if (typeof window === 'undefined' || unlocked || unlockArmed) return
  unlockArmed = true
  const unlock = () => {
    unlocked = true
    window.removeEventListener('pointerdown', unlock)
    window.removeEventListener('keydown', unlock)
  }
  window.addEventListener('pointerdown', unlock)
  window.addEventListener('keydown', unlock)
}

/** Play a tone by id. Never throws; respects mute unless forced (preview). */
export function playNotificationSound(soundId?: string, options: { force?: boolean } = {}): void {
  if (typeof window === 'undefined') return
  const prefs = loadSoundPrefs()
  if (prefs.muted && !options.force) return
  void (async () => {
    try {
      const src = soundById(soundId ?? prefs.soundId).src
      let url = blobUrls.get(src)
      if (!url) {
        const encoded = await (await fetch(src)).text()
        const binary = atob(encoded.replace(/\s/g, ''))
        const bytes = new Uint8Array(binary.length)
        for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
        url = URL.createObjectURL(new Blob([bytes], { type: 'audio/mpeg' }))
        blobUrls.set(src, url)
      }
      const audio = new Audio(url)
      audio.volume = 0.8
      await audio.play()
    } catch {
      // Autoplay policy / fetch failure: stay visual, next event retries.
    }
  })()
}
