// The app's slider, first made for Trace: a thick filled track with a round thumb, optionally
// with a dot at every step. Shared by Trace, the pen's Pencil bar and the Scribble pad.

/** A range slider in the Trace style. `dots` marks every whole step (for short ranges). */
export function TraceSlider({ value, min, max, onChange, label, dots }: { value: number; min: number; max: number; onChange: (v: number) => void; label: string; dots?: boolean }) {
  const frac = (value - min) / (max - min)
  return (
    <label className="trace-slider" style={{ ['--p' as string]: `${frac * 100}%` }}>
      <input type="range" min={min} max={max} step={1} value={value} onChange={(e) => onChange(Number(e.target.value))} aria-label={label} />
      {dots &&
        Array.from({ length: max - min + 1 }, (_, i) =>
          i + min === value ? null : <i key={i} className="trace-slider__dot" style={{ left: `calc(11px + (100% - 22px) * ${i / (max - min)})` }} />,
        )}
    </label>
  )
}
