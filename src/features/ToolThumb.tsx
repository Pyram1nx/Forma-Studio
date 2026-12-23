// A saved tool design's picture: a carve's own thumbnail, else the tool's icon.
import { useMemo } from 'react'
import * as Ic from '../ui/icons'
import type { DesignTool, ToolDesign } from './toolDesigns'

const ICON: Record<DesignTool, typeof Ic.IconCarve> = { systainer: Ic.IconSystainer, joinery: Ic.IconDovetail, carve: Ic.IconCarve }

function pictureOf(tool: DesignTool, data: string | null | undefined): string | null {
  if (tool !== 'carve' || !data) return null
  try {
    const t = (JSON.parse(data) as { thumb?: unknown }).thumb
    return typeof t === 'string' && t.startsWith('data:image/') ? t : null
  } catch {
    return null
  }
}

export default function ToolThumb({ tool, design, className, size = 28 }: { tool: DesignTool; design: Pick<ToolDesign, 'data'>; className: string; size?: number }) {
  const src = useMemo(() => pictureOf(tool, design.data), [tool, design.data])
  const Icon = ICON[tool]
  return (
    <span className={className} aria-hidden="true">
      {src ? <img src={src} alt="" /> : <Icon size={size} />}
    </span>
  )
}
