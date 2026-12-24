// What a 3D Carve is set up for (the Size card's two ways, CarvePanels.tsx).

/**
 * 'size': "I want a wooden object this big" — the user sets the finished size and gets the
 * stock it needs. 'block': "I have this block of wood" — the model is fitted to it, as large as
 * it goes.
 */
export type CarveGoal = 'size' | 'block'
