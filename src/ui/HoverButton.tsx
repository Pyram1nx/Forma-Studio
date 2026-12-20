import type { CSSProperties, ReactNode } from 'react'

/** Studio's round button with its name revealed beside it on hover (the left rail, top bar and action bar). */
export function HoverButton(props: {
  label: string
  onClick: () => void
  children: ReactNode
  className?: string
  active?: boolean
  labelSide?: 'right' | 'top'
  pressed?: boolean
  style?: CSSProperties
  collapsed?: boolean
  /** Extra class on the wrapper. */
  wrapClass?: string
  /** Out of reach (laddered off with its toolbar). */
  inert?: boolean
  /** The browser's own tooltip (a shortcut, say); the label is Studio's hover name. */
  title?: string
}) {
  const side = props.labelSide ?? 'right'
  return (
    <div
      className={'hover-btn hover-btn--' + side + (props.active ? ' is-active' : '') + (props.collapsed ? ' is-collapsed' : '') + (props.wrapClass ? ' ' + props.wrapClass : '')}
      style={props.style}
      inert={props.collapsed || props.inert || undefined}
    >
      <button className={props.className ?? 'ui-round'} onClick={props.onClick} aria-label={props.label} aria-pressed={props.pressed} title={props.title}>
        {props.children}
      </button>
      <span className="hover-btn__label" aria-hidden="true">
        {props.label}
      </span>
    </div>
  )
}
