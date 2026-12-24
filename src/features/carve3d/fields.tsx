// The labelled field shared by the tool dialogs and their cards.
import type { ReactNode } from 'react'

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="ss-field">
      <span className="ss-label">{label}</span>
      {children}
    </div>
  )
}
