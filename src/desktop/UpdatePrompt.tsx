import { useEffect } from 'react'
import { isDesktop } from './runtime'
import { checkForUpdates, dismissPrompt, installUpdate, setAutoCheck, startUpdateChecks, useUpdater, CHECK_UPDATES_EVENT } from './updater'
import * as Ic from '../ui/icons'
import '../styles/desktop.css'

export { CHECK_UPDATES_EVENT }

/** "Downloading 42%", "Installing…" and so on, for buttons and the prompt. */
function busyLabel(phase: string, progress: number | null): string | null {
  if (phase === 'downloading') return progress == null ? 'Downloading…' : `Downloading ${Math.round(progress * 100)}%`
  if (phase === 'installing') return 'Installing…'
  return null
}

/**
 * Runs this window's update checks (desktop only) and asks once per new version whether
 * to install it. Manual checks from the menu report their outcome through `report`.
 */
export default function UpdatePrompt({ report }: { report?: (message: string) => void }) {
  const u = useUpdater()

  useEffect(() => startUpdateChecks(report), [report])

  if (!isDesktop() || !u.prompt || !u.version) return null
  const busy = busyLabel(u.phase, u.progress)

  return (
    <div className="modal-backdrop">
      <div className="modal-card update-card" role="dialog" aria-modal="true" aria-label="Update available">
        <div className="modal-card__head">Update available</div>
        <p>
          Forma Studio {u.version} is available{u.current ? `. You have ${u.current}` : ''}. Installing it takes a moment: the app saves your designs, updates
          itself and opens again.
        </p>
        <details className="update-card__notes">
          <summary>What’s new</summary>
          <div className="update-card__body">{u.notes || 'No release notes were published for this version.'}</div>
        </details>
        {busy && (
          <div className="update-card__progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={u.progress == null ? undefined : Math.round(u.progress * 100)}>
            <span style={{ width: `${Math.round((u.progress ?? 1) * 100)}%` }} className={u.progress == null ? 'is-indeterminate' : undefined} />
          </div>
        )}
        {u.phase === 'error' && u.error && <p className="update-card__error">The update could not be installed. {u.error}</p>}
        <div className="update-card__actions">
          <button className="ss-btn" disabled={!!busy} onClick={dismissPrompt}>
            Later
          </button>
          <button className="ss-btn ss-btn--primary" disabled={!!busy} onClick={() => void installUpdate()}>
            {busy ?? (u.phase === 'error' ? 'Try again' : 'Update now')}
          </button>
        </div>
      </div>
    </div>
  )
}

/**
 * One-click update: shows only while a newer version is waiting. Clicking it downloads,
 * installs and restarts straight away, with the progress in the button.
 */
export function UpdateButton({ className = '' }: { className?: string }) {
  const phase = useUpdater((s) => s.phase)
  const version = useUpdater((s) => s.version)
  const progress = useUpdater((s) => s.progress)
  if (!isDesktop() || !version || !(phase === 'available' || phase === 'downloading' || phase === 'installing' || phase === 'error')) return null
  const busy = busyLabel(phase, progress)
  return (
    <button
      type="button"
      className={'update-button ' + className}
      disabled={!!busy}
      onClick={() => void installUpdate()}
      title={`Install Forma Studio ${version} and restart`}
    >
      <Ic.IconDownload size={16} />
      <span>{busy ?? (phase === 'error' ? 'Retry update' : `Update to ${version}`)}</span>
    </button>
  )
}

/** Settings card: this version, the last check, Check Now and the automatic-check switch. */
export function UpdatesSettings() {
  const u = useUpdater()
  if (!isDesktop()) return null
  const checking = u.phase === 'checking'
  const status =
    u.phase === 'checking'
      ? 'Checking…'
      : u.phase === 'uptodate'
        ? 'You have the latest version.'
        : u.phase === 'error'
          ? u.error
          : u.version
            ? `Version ${u.version} is ready to install.`
            : u.checkedAt
              ? 'You have the latest version.'
              : 'Not checked yet.'
  return (
    <div className="update-settings">
      <div className="update-settings__row">
        <span className="update-settings__text">
          <span className="update-settings__label">Forma Studio {u.current ?? ''}</span>
          <span className="update-settings__hint" role="status">
            {status}
          </span>
        </span>
        <span className="update-settings__actions">
          <UpdateButton />
          {!u.version && (
            <button type="button" className="ss-btn" disabled={checking} onClick={() => void checkForUpdates(true)}>
              Check now
            </button>
          )}
        </span>
      </div>
      <label className="update-settings__auto">
        <input type="checkbox" checked={u.auto} onChange={(e) => setAutoCheck(e.target.checked)} />
        Check for updates automatically
      </label>
    </div>
  )
}
