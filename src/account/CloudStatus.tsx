// The little cloud that shows work reaching the account: beside the Forma logo in the studio,
// Systainer Insert, Joinery and 3D Carve, and in the bit gallery's header. Plain cloud = changes
// about to be saved, turning arrows = saving, cloud with a check = everything is in the account.
import * as Ic from '../ui/icons'
import { openHome } from '../desktop/windows'
import { syncNow } from '../storage/sync'
import { useCloud, type Cloud, type CloudState } from './useCloud'
import './cloud.css'

const ICON: Record<CloudState, typeof Ic.IconCloud> = {
  saved: Ic.IconCloudCheck,
  waiting: Ic.IconCloud,
  saving: Ic.IconSyncArrows,
  offline: Ic.IconCloudOff,
  signin: Ic.IconCloudAlert,
  error: Ic.IconCloudAlert,
}

export function CloudIcon({ state, size = 22 }: { state: CloudState; size?: number }) {
  const Icon = ICON[state]
  return (
    <span key={state} className={`cloud-icon cloud-icon--${state}`} aria-hidden="true">
      <Icon size={size} />
    </span>
  )
}

/** Clicking saves now, or goes to the account to sign in again. */
export const cloudAction = (c: Cloud) => () => void (c.state === 'signin' ? openHome() : syncNow())

/** Nothing without an account in use. `showLabel` spells the state out beside the icon. */
export default function CloudStatus({ showLabel = false, className = '' }: { showLabel?: boolean; className?: string }) {
  const cloud = useCloud()
  if (!cloud) return null
  const { state, label, detail } = cloud
  return (
    <button type="button" className={`cloud-status ${showLabel ? 'has-label ' : ''}${className}`} title={`${label}. ${detail}`} aria-label={`${label}. ${detail}`} onClick={cloudAction(cloud)}>
      <CloudIcon state={state} />
      {showLabel && <span className="cloud-status__label">{label}</span>}
    </button>
  )
}
