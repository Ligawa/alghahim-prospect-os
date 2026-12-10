'use client'

import { useState } from 'react'
import { ListPlus } from 'lucide-react'
import { Button } from '@/components/ui/button'

export type ListSummary = { id: string; name: string }

/**
 * Shared "Add to list" control (Phase 1 §3.3): a select of the user's
 * lists plus an Add button. A prospect may belong to more than one list.
 * The parent owns the lists and the add handler; this component only
 * renders the picker.
 */
export function ListPicker({ lists, onAdd, busy = false, disabled = false }: {
  lists: ListSummary[]
  onAdd: (listId: string) => void
  busy?: boolean
  disabled?: boolean
}) {
  const [selected, setSelected] = useState('')

  if (!lists.length) {
    return <p className="text-xs text-muted-foreground">Create a list first to add prospects to it.</p>
  }

  return (
    <span className="inline-flex items-center gap-2">
      <select
        aria-label="Choose a list"
        className="h-8 max-w-44 rounded-lg border border-input bg-background px-2 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
        value={selected}
        disabled={busy || disabled}
        onChange={(event) => setSelected(event.target.value)}
      >
        <option value="">Add to list…</option>
        {lists.map((list) => <option key={list.id} value={list.id}>{list.name}</option>)}
      </select>
      <Button
        size="sm"
        variant="outline"
        disabled={!selected || busy || disabled}
        onClick={() => {
          if (selected) {
            onAdd(selected)
            setSelected('')
          }
        }}
      >
        <ListPlus data-icon="inline-start" />{busy ? 'Adding…' : 'Add'}
      </Button>
    </span>
  )
}
