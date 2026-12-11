'use client'

import { useEffect, useState } from 'react'
import { Bell, BellOff, Play } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  NOTIFICATION_SOUNDS,
  armSoundUnlock,
  loadSoundPrefs,
  playNotificationSound,
  saveSoundPrefs,
  type SoundPrefs,
} from '@/lib/notification-sounds'

/** Tone choice + preview + mute for agent notifications (chat/tickets). */
export function NotificationSoundSettings() {
  const [prefs, setPrefs] = useState<SoundPrefs>({ soundId: 'notification', muted: false })

  useEffect(() => {
    setPrefs(loadSoundPrefs())
    armSoundUnlock()
  }, [])

  function update(next: SoundPrefs) {
    setPrefs(next)
    saveSoundPrefs(next)
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="flex items-center gap-1.5 text-sm font-medium">
        {prefs.muted ? <BellOff className="size-4" /> : <Bell className="size-4" />}
        Notification sound
      </span>
      <select
        aria-label="Notification sound"
        className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
        value={prefs.soundId}
        onChange={(event) => update({ ...prefs, soundId: event.target.value })}
      >
        {NOTIFICATION_SOUNDS.map((sound) => (
          <option key={sound.id} value={sound.id}>{sound.label}</option>
        ))}
      </select>
      <Button size="sm" variant="outline" onClick={() => playNotificationSound(prefs.soundId, { force: true })}>
        <Play data-icon="inline-start" />Preview
      </Button>
      <Button size="sm" variant="outline" onClick={() => update({ ...prefs, muted: !prefs.muted })}>
        {prefs.muted ? 'Unmute' : 'Mute'}
      </Button>
    </div>
  )
}
