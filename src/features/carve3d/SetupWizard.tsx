// The 3D Carve setup: a new carve starts by choosing what the user is after, then the model, then
// its size. Step 1 is the goal (GoalPicker); step 2 the model drop zone; step 3 the size form in
// the side panel, beside a preview of the model in its stock (Carve3DDialog). Only once the
// setup is done does the dialog plan the carve.
import type { ReactNode } from 'react'
import { GOAL_LABEL, type CarveGoal } from './goal'

const STEPS = ['Goal', 'Model', 'Size'] as const

/**
 * "1 Goal · 2 Model · 3 Size", the current step highlighted and earlier ones done (the model step
 * too, when a model is loaded and step 1 was reopened).
 */
export function WizardSteps({ step, goal, hasModel = false }: { step: 1 | 2 | 3; goal: CarveGoal | null; hasModel?: boolean }) {
  return (
    <ol className="c3d-steps" aria-label="setup steps">
      {STEPS.map((label, i) => {
        const n = i + 1
        const name = n === 3 && goal === 'block' ? 'Block' : label
        return (
          <li key={label} className={n === step ? 'is-current' : n < step || (n === 2 && hasModel) ? 'is-done' : ''} aria-current={n === step ? 'step' : undefined}>
            <span className="c3d-steps__n">{n}</span>
            {name}
          </li>
        )
      })}
    </ol>
  )
}

/** A saved carve without its model: it is on its way, or the file has to be added again. */
export function ResumeModel({ name, thumb, opening }: { name: string; thumb: string | null; opening: boolean }) {
  return (
    <>
      {thumb && <img className="c3d-resume__thumb" src={thumb} alt="" />}
      <h2 className="c3d-wizard__title">{opening ? `Opening ${name}…` : `Add ${name} to carry on`}</h2>
      {!opening && (
        <p className="ss-muted c3d-wizard__lead">
          Your sizes, bits, sides and bridges are saved. The model was too large to save with them, so add the file again and the cut paths come back as you left them.
        </p>
      )}
    </>
  )
}

/** Step 1: the two ways into a carve. */
export function GoalPicker({ onPick, current, hasModel }: { onPick: (g: CarveGoal) => void; current: CarveGoal | null; hasModel: boolean }) {
  return (
    <div className="c3d-wizard">
      <WizardSteps step={1} goal={current} hasModel={hasModel} />
      <h2 className="c3d-wizard__title">What are you making?</h2>
      <div className="c3d-goals">
        <GoalCard
          on={current === 'size'}
          art={<SizeArt />}
          title={GOAL_LABEL.size}
          text="Set the finished size of the object. You get the cut paths and the size of stock to start from."
          onClick={() => onPick('size')}
        />
        <GoalCard
          on={current === 'block'}
          art={<BlockArt />}
          title={GOAL_LABEL.block}
          text="Enter the block you have. The model is scaled and turned to come out as large as the block allows."
          onClick={() => onPick('block')}
        />
      </div>
    </div>
  )
}

function GoalCard({ on, art, title, text, onClick }: { on: boolean; art: ReactNode; title: string; text: string; onClick: () => void }) {
  return (
    <button type="button" className={'c3d-goal' + (on ? ' is-on' : '')} onClick={onClick}>
      <span className="c3d-goal__art" aria-hidden>
        {art}
      </span>
      <strong className="c3d-goal__title">{title}</strong>
      <span className="c3d-goal__text">{text}</span>
    </button>
  )
}

// Line drawings in the current text colour; the wood fills use the dialog's accent tokens.

/** A part with its width and height measured. */
function SizeArt() {
  return (
    <svg viewBox="0 0 160 110" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round">
      {/* a little bowl-shaped part in isometric-ish view */}
      <path className="c3d-goal__wood" d="M40 50 Q80 34 120 50 L112 78 Q80 92 48 78 Z" />
      <path d="M40 50 Q80 66 120 50" />
      {/* width arrow */}
      <path d="M40 96 H120 M40 92 V100 M120 92 V100" />
      <path d="M46 93 L40 96 L46 99 M114 93 L120 96 L114 99" />
      {/* height arrow */}
      <path d="M136 50 V82 M132 50 H140 M132 82 H140" />
      <path d="M133 56 L136 50 L139 56 M133 76 L136 82 L139 76" />
    </svg>
  )
}

/** A block with a part fitted inside it. */
function BlockArt() {
  return (
    <svg viewBox="0 0 160 110" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round">
      {/* block */}
      <path className="c3d-goal__block" d="M24 44 L84 24 L136 40 L76 60 Z" />
      <path className="c3d-goal__block" d="M24 44 L76 60 L76 92 L24 76 Z" />
      <path className="c3d-goal__block" d="M76 60 L136 40 L136 72 L76 92 Z" />
      {/* part inside, dashed */}
      <path className="c3d-goal__wood" strokeDasharray="4 4" d="M42 46 Q80 30 118 42 L112 66 Q80 80 48 68 Z" />
    </svg>
  )
}
