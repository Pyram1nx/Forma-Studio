// What a 3D Carve is set up for (the setup wizard's first step, SetupWizard.tsx).

/**
 * 'size': "I want a wooden object this big" — the user sets the finished size and gets the
 * stock it needs. 'block': "I have this block of wood" — the model is fitted to it, as large as
 * it goes.
 */
export type CarveGoal = 'size' | 'block'

export const GOAL_LABEL: Record<CarveGoal, string> = {
  size: 'Make an object this size',
  block: 'Fit it to my block of wood',
}
