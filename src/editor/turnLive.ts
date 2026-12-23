// While a turn handle is dragged the design itself is left alone until release: the canvas previews the turn,
// and the few panel fields that show it read these numbers, so nothing else has to render.
import { create } from 'zustand'

export interface TurnLive {
  rotation: number | null
  w: number | null
  h: number | null
}

const NONE: TurnLive = { rotation: null, w: null, h: null }
export const useTurnLive = create<TurnLive>(() => NONE)
export const setTurnLive = (v: Partial<TurnLive>) => useTurnLive.setState({ ...NONE, ...v })
export const clearTurnLive = () => {
  if (useTurnLive.getState() !== NONE) useTurnLive.setState(NONE, true)
}
