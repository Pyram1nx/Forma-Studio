// Outline icon set (24px grid, one 1.75 stroke weight, round ends). The app's own drawings are also
// kept as files in brand/new-icons/. A few small glyphs use a tighter viewBox than their file, so they
// fill the 11-22px boxes they are shown in.
import type { ReactNode, SVGProps } from 'react'

type P = SVGProps<SVGSVGElement> & { size?: number }

const I = (children: ReactNode, vb = '0 0 24 24') =>
  function Icon({ size = 24, ...rest }: P) {
    return (
      <svg
        className="icon"
        width={size}
        height={size}
        viewBox={vb}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
        {...rest}
      >
        {children}
      </svg>
    )
  }

// Filled glyphs. Those with an original in brand/original-icons/ (bits, cut types, offset, origin anchor,
// trace) are taken from Shaper Studio's own SVGs.
// They use currentColor so they follow the surrounding text colour like the outline set.
const F = (children: ReactNode, vb = '0 0 24 24') =>
  function Icon({ size = 24, ...rest }: P) {
    return (
      <svg
        className="icon"
        width={size}
        height={size}
        viewBox={vb}
        fill="currentColor"
        aria-hidden="true"
        focusable="false"
        {...rest}
      >
        {children}
      </svg>
    )
  }

export const IconLogo = F(
  <>
    <path d="M17.9959 0L33.5839 9V27L17.9959 36L2.4079 27V9L17.9959 0Z" />
    <path d="M10.86 22.81L18 10.39L25.14 22.81" fill="none" stroke="var(--white)" strokeWidth="1.82" strokeLinecap="round" strokeLinejoin="round" />
  </>,
  '0 0 36 36',
)

// Full-colour Forma Studio logo (hexagon + white open "A" chevron with round ends); standalone copy in brand/forma-logo.svg.
// Colours come from --logo-disc / --logo-mark so themes can invert it.
const LOGO_A = 'M10.86 22.81L18 10.39L25.14 22.81'
export function FormaLogo({ size = 40, ...rest }: P) {
  return (
    <svg className="forma-logo" width={size} height={size} viewBox="0 0 36 36" aria-hidden="true" focusable="false" {...rest}>
      <path fill="var(--logo-disc, #0a0a0b)" d="M17.9959 0L33.5839 9V27L17.9959 36L2.4079 27V9L17.9959 0Z" />
      <path d={LOGO_A} fill="none" stroke="var(--logo-mark, #fdfdfe)" strokeWidth="1.82" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}
export const IconUndo = I(<><path d="M10 3.5l-5 5 5 5" /><path d="M5 8.5h8.5a5.5 5.5 0 0 1 0 11H10" /></>)
// Redo is the undo glyph mirrored left-to-right.
export const IconRedo = I(<><path d="M14 3.5l5 5-5 5" /><path d="M19 8.5h-8.5a5.5 5.5 0 0 0 0 11H14" /></>)
export const IconCustomize = I(<>
  <path d="M12 3a9 9 0 0 0 0 18c1.1 0 1.8-.8 1.8-1.7 0-.5-.2-.9-.5-1.2-.3-.3-.5-.7-.5-1.2 0-.9.8-1.7 1.7-1.7H16a5 5 0 0 0 5-5c0-4-4-7.2-9-7.2Z" />
  <circle cx="7.5" cy="11.5" r="1" fill="currentColor" />
  <circle cx="9.5" cy="7.5" r="1" fill="currentColor" />
  <circle cx="14.5" cy="7.5" r="1" fill="currentColor" />
</>)
export const IconSearch = I(<><circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.1 15.1L20 20" /></>)
/** Pen tool: a nib over a Bézier anchor with its handle. */
export const IconMoon = I(<><path d="M20.5 13.8A8.75 8.75 0 1 1 10.2 3.5a7 7 0 0 0 10.3 10.3Z" /></>)
export const IconSun = I(<><circle cx="12" cy="12" r="4" /><path d="M19.25 12L21 12M17.13 17.13L18.36 18.36M12 19.25L12 21M6.87 17.13L5.64 18.36M4.75 12L3 12M6.87 6.87L5.64 5.64M12 4.75L12 3M17.13 6.87L18.36 5.64" /></>)
/** Mouse with its scroll wheel, for the editor-controls preset. */
export const IconMouse = I(
  <>
    <rect x="7" y="2.75" width="10" height="18.5" rx="5" />
    <path d="M12 6.5V10" />
  </>,
)
export const IconPen = I(<><path d="M12 3.5 7.5 11l1.75 6.5h5.5L16.5 11Z" /><path d="M12 3.5v6.25" /><circle cx="12" cy="11.25" r="1.5" /><path d="M8.5 20.5h7" /></>)
export const IconDraw = I(<><path d="M4 20l1-4.5L15.5 5a2.47 2.47 0 0 1 3.5 3.5L8.5 19ZM13 7.5l3.5 3.5" /><path d="M13 20c1.2-2.4 2.7-2.4 3.8-1s2.4 1.4 3.7-1" /></>)
// A scribble: one smooth zigzag stroke.
export const IconScribble = I(<path d="M3.5 16.5C5 11 7 6 8.5 7s-1.5 9 .5 10 4.5-11 6.5-10-1.5 9.5.5 10S19.5 12 20.5 9" />)
export const IconCurve = I(<><path d="M3.5 17C6 7.5 18 7.5 20.5 17" /><path d="M6.5 6.5 8 9.5M12 4.5V8M17.5 6.5 16 9.5" /></>)
export const IconShapes = I(<><path d="M12 3l4 6.5H8Z" /><circle cx="6.5" cy="17" r="3.5" /><rect x="14" y="13.5" width="7" height="7" rx="1" /></>)
export const IconText = I(<path d="M5 7V4h14v3M12 4v16" />)
export const IconUpload = I(<><path d="M12 15V4M7.5 8.5 12 4l4.5 4.5" /><path d="M4.5 14v5.5h15V14" /></>)
// File Import: an arrow down into a document.
export const IconImportFile = I(<><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z" /><path d="M14 3v4a1 1 0 0 0 1 1h4" /><path d="M12 10L12 17M9.53 14.53L12 17L14.47 14.53" /></>)
export const IconPaste = I(<><rect x="4.5" y="5" width="15" height="16.5" rx="2" /><path d="M9 5V4a3 3 0 0 1 6 0v1" /><path d="M8.5 11.5h7M8.5 15.5h4.5" /></>)
export const IconFullscreen = I(<><path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2" /><rect x="8" y="9" width="8" height="6" rx="1" /></>)
export const IconZoomSel = I(<><circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.1 15.1L20 20" /><rect x="8.5" y="8.5" width="4" height="4" rx="1" /></>)
export const IconChevronDown = I(<path d="M6 9l6 6 6-6" />, '4 4 16 16')
export const IconChevronRight = I(<path d="m9 6 6 6-6 6" />)
export const IconChevronLeft = I(<path d="m15 6-6 6 6 6" />)
export const IconDesignMode = I(<><path d="M4.5 19C4.5 11 7 6 12 6s7.5 5 7.5 13M4.5 6h15" /><circle cx="4.5" cy="6" r="1.5" fill="currentColor" stroke="none" /><circle cx="19.5" cy="6" r="1.5" fill="currentColor" stroke="none" /></>)
export const IconPlanMode = I(<path d="M7 5H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2v10h-5v-5H7Z" />)
export const IconReviewMode = I(<><path d="M4.21 16.5L4.21 7.5L12 3L15.9 5.25L15.9 9.75L19.79 12L19.79 16.5L12 21Z" /><path d="M4.21 7.5L8.1 9.75L8.1 14.25L12 16.5L12 21M15.9 5.25L8.1 9.75M19.79 12L12 16.5" /></>)
export const IconClose = I(<path d="M6 6l12 12M18 6 6 18" />)
// Generic bit outline for the bit-library button (the engraving glyph is reserved for the 0.02 in / 0.5 mm presets).
export const IconBitLibrary = I(<><path d="M9.5 9V4a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v5" /><path d="M8 9h8a1 1 0 0 1 1 1v7l-5 4-5-4v-7a1 1 0 0 1 1-1Z" /><path d="M7 16l10-4" /></>)
// Bit-diameter glyphs for the Plan-mode presets (Studio originals).
export const IconBitEngraveMm = F(<path fillRule="evenodd" clipRule="evenodd" d="M1.5 2.36963H18.5V13.3504L10 18.2672L1.5 13.3504V2.36963ZM10 20.0001L20 14.2156V2.36963V0.869629H18.5H1.5H0V2.36963V14.2156L10 20.0001ZM10.4798 7.13911H13.1214V5.99998H9.56309L9.34642 9.43476L10.3714 9.58259C10.4492 9.48983 10.5603 9.39708 10.7048 9.30433C10.8548 9.20578 11.0436 9.1565 11.2714 9.1565C11.5436 9.1565 11.7575 9.23766 11.9131 9.39998C12.0686 9.5623 12.1464 9.78259 12.1464 10.0608V10.1304C12.1464 10.4261 12.0686 10.6637 11.9131 10.8435C11.7631 11.0232 11.5381 11.113 11.2381 11.113C10.9381 11.113 10.6992 11.0319 10.5214 10.8695C10.3436 10.7014 10.1909 10.4985 10.0631 10.2608L9.15475 11.0087C9.24364 11.1652 9.3492 11.313 9.47142 11.4522C9.59364 11.5913 9.73809 11.7159 9.90475 11.8261C10.0714 11.9304 10.2631 12.0145 10.4798 12.0782C10.6964 12.142 10.9464 12.1739 11.2298 12.1739C11.5853 12.1739 11.902 12.1217 12.1798 12.0174C12.4575 11.9072 12.6909 11.7565 12.8798 11.5652C13.0742 11.3739 13.2186 11.1478 13.3131 10.8869C13.4131 10.6203 13.4631 10.3333 13.4631 10.0261C13.4631 9.72462 13.4159 9.45505 13.3214 9.21737C13.227 8.97389 13.0992 8.77099 12.9381 8.60867C12.777 8.44056 12.5881 8.31302 12.3714 8.22607C12.1548 8.13911 11.9214 8.09563 11.6714 8.09563C11.4881 8.09563 11.3298 8.11882 11.1964 8.1652C11.0631 8.21157 10.9492 8.27824 10.8548 8.3652C10.7603 8.44636 10.677 8.5478 10.6048 8.66954C10.5381 8.78549 10.477 8.91592 10.4214 9.06085H10.3548L10.4798 7.13911ZM6.84167 11.9739C6.96389 12.1014 7.15 12.1652 7.4 12.1652C7.65 12.1652 7.83333 12.1014 7.95 11.9739C8.07222 11.8406 8.13333 11.6724 8.13333 11.4695V11.2956C8.13333 11.0927 8.07222 10.9275 7.95 10.8C7.83333 10.6666 7.65 10.6 7.4 10.6C7.15 10.6 6.96389 10.6666 6.84167 10.8C6.725 10.9275 6.66667 11.0927 6.66667 11.2956V11.4695C6.66667 11.6724 6.725 11.8406 6.84167 11.9739Z" />, '0 0 20 20')
export const IconBitEighth = F(<><path d="M8.78725 17.078V15.962H10.6233V11.57H10.5153L9.12925 13.136L8.22925 12.38L9.93925 10.436H12.0453V15.962H13.6833V17.078H8.78725ZM10.9646 23L20.0546 10.436H21.6386L12.5666 23H10.9646ZM21.4792 23.108C20.6272 23.108 19.9672 22.928 19.4992 22.568C19.0432 22.196 18.8152 21.734 18.8152 21.182C18.8152 20.762 18.9472 20.42 19.2112 20.156C19.4752 19.88 19.8172 19.688 20.2372 19.58V19.508C19.8892 19.388 19.6012 19.202 19.3732 18.95C19.1572 18.698 19.0492 18.38 19.0492 17.996C19.0492 17.48 19.2592 17.06 19.6792 16.736C20.0992 16.412 20.6992 16.25 21.4792 16.25C22.2592 16.25 22.8592 16.412 23.2792 16.736C23.6992 17.06 23.9092 17.48 23.9092 17.996C23.9092 18.38 23.7952 18.698 23.5672 18.95C23.3512 19.202 23.0692 19.388 22.7212 19.508V19.58C23.1412 19.688 23.4832 19.88 23.7472 20.156C24.0112 20.42 24.1432 20.762 24.1432 21.182C24.1432 21.734 23.9092 22.196 23.4412 22.568C22.9852 22.928 22.3312 23.108 21.4792 23.108ZM21.4792 22.046C21.8512 22.046 22.1332 21.968 22.3252 21.812C22.5292 21.656 22.6312 21.446 22.6312 21.182V20.984C22.6312 20.72 22.5292 20.51 22.3252 20.354C22.1332 20.198 21.8512 20.12 21.4792 20.12C21.1072 20.12 20.8192 20.198 20.6152 20.354C20.4232 20.51 20.3272 20.72 20.3272 20.984V21.182C20.3272 21.446 20.4232 21.656 20.6152 21.812C20.8192 21.968 21.1072 22.046 21.4792 22.046ZM21.4792 19.094C21.8272 19.094 22.0912 19.022 22.2712 18.878C22.4632 18.734 22.5592 18.536 22.5592 18.284V18.14C22.5592 17.888 22.4632 17.69 22.2712 17.546C22.0912 17.402 21.8272 17.33 21.4792 17.33C21.1312 17.33 20.8612 17.402 20.6692 17.546C20.4892 17.69 20.3992 17.888 20.3992 18.14V18.284C20.3992 18.536 20.4892 18.734 20.6692 18.878C20.8612 19.022 21.1312 19.094 21.4792 19.094Z" /></>, '0 0 33 32')
export const IconBitQuarter = F(<path d="M9.12075 17.078V15.962H10.9567V11.57H10.8487L9.46275 13.136L8.56275 12.38L10.2727 10.436H12.3787V15.962H14.0167V17.078H9.12075ZM11.2981 23L20.3881 10.436H21.9721L12.9001 23H11.2981ZM21.7483 23V21.722H18.5263V20.534L21.3523 16.358H23.1163V20.642H24.0523V21.722H23.1163V23H21.7483ZM21.7483 17.798H21.6583L19.6963 20.642H21.7483V17.798Z" />, '0 0 33 32')
export const IconBitHalf = F(<path d="M8.454 17.078V15.962H10.29V11.57H10.182L8.796 13.136L7.896 12.38L9.606 10.436H11.712V15.962H13.35V17.078H8.454ZM10.6314 23L19.7214 10.436H21.3054L12.2334 23H10.6314ZM23.5919 23H18.5699V21.74L20.7479 20.012C21.1439 19.7 21.4319 19.424 21.6119 19.184C21.8039 18.932 21.8999 18.662 21.8999 18.374V18.302C21.8999 18.014 21.8039 17.798 21.6119 17.654C21.4319 17.51 21.1919 17.438 20.8919 17.438C20.5319 17.438 20.2619 17.528 20.0819 17.708C19.9019 17.888 19.7639 18.116 19.6679 18.392L18.4259 17.924C18.5939 17.468 18.8819 17.078 19.2899 16.754C19.6979 16.418 20.2739 16.25 21.0179 16.25C21.7859 16.25 22.3799 16.436 22.7999 16.808C23.2199 17.18 23.4299 17.66 23.4299 18.248C23.4299 18.524 23.3819 18.782 23.2859 19.022C23.1899 19.262 23.0579 19.484 22.8899 19.688C22.7219 19.892 22.5239 20.09 22.2959 20.282C22.0679 20.462 21.8279 20.642 21.5759 20.822L20.1179 21.848H23.5919V23Z" />, '0 0 32 32')
export const IconPlus = I(<path d="M6 12h12M12 6v12" />, '4 4 16 16')
export const IconMinus = I(<path d="M5 12h14" />)
export const IconOffset = F(<><path d="M15 5V2H17V5H15Z" /><path d="M15 11V7H17V11H15Z" /><path d="M15 13V17H17V13H15Z" /><path d="M15 22V19H17V22H15Z" /><path d="M19 2L19 22.25H21L21 2H19Z" /><path d="M9.58579 11H3V13H9.58579L7.29289 15.2929L8.70711 16.7071L13.4142 12L8.70711 7.29289L7.29289 8.70711L9.58579 11Z" /></>)
// Two arrows pointing away from each other: flips the offset direction.
export const IconFlipOffset = I(<><path d="M10 8h11M17 4l4 4-4 4" /><path d="M14 16H3M7 12l-4 4 4 4" /></>, '2 2 20 20')
export const IconShapeShifter = I(<><rect x="4" y="4" width="11" height="11" rx="2" /><circle cx="14.5" cy="14.5" r="5.5" /></>)
export const IconMirrorV = I(<><path d="M6 8L18 8L18 2.5Z" /><path d="M6 16L18 16L18 21.5Z" /><path d="M3.5 12h17" strokeDasharray="2.5 3" pathLength={19} /></>)
export const IconMirrorH = I(<><path d="M8 6L8 18L2.5 18Z" /><path d="M16 6L16 18L21.5 18Z" /><path d="M12 3.5v17" strokeDasharray="2.5 3" pathLength={19} /></>)
// Align: a guide line with two bars set against (or centred on) it.
export const IconAlignLeft = F(<path d="M3 2H5V22H3ZM7 6H21V10H7ZM7 14H15V18H7Z" />)
export const IconAlignCenter = F(<path d="M11 2H13V6H19V10H13V14H17V18H13V22H11V18H7V14H11V10H5V6H11Z" />)
export const IconAlignRight = F(<path d="M19 2H21V22H19ZM3 6H17V10H3ZM9 14H17V18H9Z" />)
export const IconAlignTop = F(<path d="M2 3H22V5H2ZM6 7H10V21H6ZM14 7H18V15H14Z" />)
export const IconAlignMiddle = F(<path d="M2 11H6V5H10V11H14V7H18V11H22V13H18V17H14V13H10V19H6V13H2Z" />)
export const IconAlignBottom = F(<path d="M2 19H22V21H2ZM6 3H10V17H6ZM14 9H18V17H14Z" />)
// Point types of the pen editor: a sharp corner, then an anchor with equal, unequal and independent arms.
export const IconPointCorner = I(<><path d="M4 19 12 7l8 12" /><rect x="10" y="5" width="4" height="4" fill="currentColor" /></>)
export const IconPointMirrored = I(<><path d="M3 8h18M4 19c2-7 5-10 8-10s6 3 8 10" /><rect x="10" y="6" width="4" height="4" fill="currentColor" /><circle cx="3.5" cy="8" r="1.5" /><circle cx="20.5" cy="8" r="1.5" /></>)
export const IconPointAligned = I(<><path d="M3 8h13M4 19c0-7 2-11 5-11 5 0 9 4 11 11" /><rect x="7" y="6" width="4" height="4" fill="currentColor" /><circle cx="3.5" cy="8" r="1.5" /><circle cx="17" cy="8" r="1.5" /></>)
export const IconPointFree = I(<><path d="M4 5l8 8 8-5M4 20c2-4 5-6 8-7 3 1 6 3 8 7" /><rect x="10" y="11" width="4" height="4" fill="currentColor" /><circle cx="4" cy="5" r="1.5" /><circle cx="20" cy="8" r="1.5" /></>)
export const IconDuplicate = I(<><rect x="7" y="7" width="14" height="14" rx="2" /><path d="M11 14h6M14 11v6" /><path d="M3 15V5a2 2 0 0 1 2-2h10" /></>)
export const IconDuplicateInPlace = I(<><rect x="4" y="4" width="16" height="16" rx="2" /><path d="M9 12h6M12 9v6" /></>)
export const IconDelete = I(<path d="M4 6.5h16M9 6.5V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v1.5M6 6.5V19a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V6.5M10 10.5v6.5M14 10.5v6.5" />)
// A dashed box with a pointer at its corner: drag to marquee select.
export const IconMarquee = I(<><path d="M10 18H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v4" strokeDasharray="2.5 3" /><path d="M12.5 12.5L21 15.5L17.25 17.25L15.5 21Z" fill="currentColor" /></>)
// A dashed square with a padlock (Set As Reference & Lock / Make Editable).
export const IconPathTypeLock = I(<><path strokeDasharray="2.5 3" d="M9 18H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v2" /><rect x="12.5" y="15" width="8.5" height="6" rx="1" /><path d="M14.5 15v-1.5a2.25 2.25 0 0 1 4.5 0V15" /></>)
// The info button on toasts.
export const IconInfoOutline = I(<><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="7.75" r="1.5" fill="currentColor" stroke="none" /><path d="M12 12v4.5" /></>, '2 2 20 20')
// Warning triangle: the unsaved-progress warning (editor/UnsavedWarning).
export const IconWarning = I(<><path d="M12 3.75 2.8 19.75h18.4Z" /><path d="M12 9.5v4.5" /><path d="M12 17h.01" /></>)
export const IconLock = I(<><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>)
export const IconUnlock = I(<><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 7.5-2" /></>)
// Linked dimensions: a chain link (the unlinked state is IconUnlink).
export const IconLink = I(<path d="M10.5 7.5H7.5a4.5 4.5 0 0 0 0 9h3M13.5 7.5h3a4.5 4.5 0 0 1 0 9h-3M8.5 12h7" />)
export const IconUnlink = I(<><path d="M10.5 16.5h-3A4.5 4.5 0 0 1 3.94 9.24M13.5 7.5h3A4.5 4.5 0 0 1 20.06 14.76" /><path d="M5 5l14 14" /></>)
export const IconPencil = I(<path d="M4 20l1-4.5L15.5 5a2.47 2.47 0 0 1 3.5 3.5L8.5 19ZM13 7.5l3.5 3.5" />)
export const IconGitHub = F(<path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8z" />, '0 0 16 16')
export const IconMobile = I(<><rect x="7" y="2.5" width="10" height="19" rx="2" /><path d="M11 18.5h2" /></>)
export const IconDesktop = I(<><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8M12 16v4" /></>)
export const IconApple = F(<path d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701" />, '0 0 24 24')
export const IconWindows = F(<path d="M0 3.449L9.75 2.1v9.451H0m10.949-9.602L24 0v11.4H10.949M0 12.6h9.75v9.451L0 20.699M10.949 12.6H24V24l-12.9-1.801" />, '0 0 24 24')
export const IconLinux = F(
  <>
    <path fillRule="evenodd" d="M12 1.5C8.9 1.5 7.4 4 7.4 7.2v4.6c-1.6 1.8-2.3 3.8-2 5.6l-.8 1.3c-.2.3 0 .6.4.7l1.4.4c.4.9 1.4 1.5 2.8 1.6 1.2.1 2.4-.2 3.8-.9 1.4.7 2.6 1 3.8.9 1.4-.1 2.4-.7 2.8-1.6l1.4-.4c.4-.1.6-.4.4-.7l-.8-1.3c.3-1.8-.4-3.8-2-5.6V7.2c0-3.2-1.5-5.7-4.6-5.7zM10 6.6a1 1 0 1 1 0 2 1 1 0 0 1 0-2zm4 0a1 1 0 1 1 0 2 1 1 0 0 1 0-2zm-2 3.2c1.6 0 3 .5 3.2 1.2.1.5-.3 1.1-.9 1.5-.7.5-1.6.8-2.3.8s-1.6-.3-2.3-.8c-.6-.4-1-1-.9-1.5.2-.7 1.6-1.2 3.2-1.2z" />
    <path d="M10.7 9.6h2.6L12 11.2z" />
    <path d="M7.6 21.2c-.9.4-1.2 1.3-.7 1.7.6.5 2.6.3 4.3-.5l.2-.7c-1.3-.3-2.6-.6-3.8-.5zm8.8 0c.9.4 1.2 1.3.7 1.7-.6.5-2.6.3-4.3-.5l-.2-.7c1.3-.3 2.6-.6 3.8-.5z" />
  </>, '0 0 24 24')
// Outline brand glyphs for marketing use: Unicons Line (Iconscout) via Iconify, so all three share one style.
export const IconAppleOutline = F(<><path d="M14.94 5.19A4.38 4.38 0 0 0 16 2a4.44 4.44 0 0 0-3 1.52a4.17 4.17 0 0 0-1 3.09a3.69 3.69 0 0 0 2.94-1.42m2.52 7.44a4.51 4.51 0 0 1 2.16-3.81a4.66 4.66 0 0 0-3.66-2c-1.56-.16-3 .91-3.83.91s-2-.89-3.3-.87a4.92 4.92 0 0 0-4.14 2.53C2.93 12.45 4.24 17 6 19.47c.8 1.21 1.8 2.58 3.12 2.53s1.75-.82 3.28-.82s2 .82 3.3.79s2.22-1.24 3.06-2.45a11 11 0 0 0 1.38-2.85a4.41 4.41 0 0 1-2.68-4.04" /></>, '0 0 24 24')
export const IconWindowsOutline = F(<><path d="M22 2L11.2 3.6v8l10.8-.1zM10.2 12.5L2 12.4v6.8l8.1 1.1zM2 4.8v6.8h8.1V3.7zm9.1 7.7v7.9L22 22v-9.4z" /></>, '0 0 24 24')
export const IconLinuxOutline = F(<><path d="M19.7 17.6c-.1-.2-.2-.4-.2-.6c0-.4-.2-.7-.5-1c-.1-.1-.3-.2-.4-.2c.6-1.8-.3-3.6-1.3-4.9c-.8-1.2-2-2.1-1.9-3.7c0-1.9.2-5.4-3.3-5.1c-3.6.2-2.6 3.9-2.7 5.2c0 1.1-.5 2.2-1.3 3.1c-.2.2-.4.5-.5.7c-1 1.2-1.5 2.8-1.5 4.3c-.2.2-.4.4-.5.6c-.1.1-.2.2-.2.3c-.1.1-.3.2-.5.3c-.4.1-.7.3-.9.7c-.1.3-.2.7-.1 1.1c.1.2.1.4 0 .7c-.2.4-.2.9 0 1.4c.3.4.8.5 1.5.6c.5 0 1.1.2 1.6.4c.5.3 1.1.5 1.7.5c.3 0 .7-.1 1-.2c.3-.2.5-.4.6-.7c.4 0 1-.2 1.7-.2c.6 0 1.2.2 2 .1c0 .1 0 .2.1.3c.2.5.7.9 1.3 1h.2c.8-.1 1.6-.5 2.1-1.1c.4-.4.9-.7 1.4-.9c.6-.3 1-.5 1.1-1c.1-.7-.1-1.1-.5-1.7M12.8 4.8c.6.1 1.1.6 1 1.2q0 .45-.3.9h-.1c-.2-.1-.3-.1-.4-.2c.1-.1.1-.3.2-.5c0-.4-.2-.7-.4-.7c-.3 0-.5.3-.5.7v.1c-.1-.1-.3-.1-.4-.2V6c-.1-.5.3-1.1.9-1.2m-.3 2c.1.1.3.2.4.2s.3.1.4.2c.2.1.4.2.4.5s-.3.6-.9.8c-.2.1-.3.1-.4.2c-.3.2-.6.3-1 .3c-.3 0-.6-.2-.8-.4c-.1-.1-.2-.2-.4-.3c-.1-.1-.3-.3-.4-.6c0-.1.1-.2.2-.3c.3-.2.4-.3.5-.4l.1-.1c.2-.3.6-.5 1-.5c.3.1.6.2.9.4M10.4 5c.4 0 .7.4.8 1.1v.2c-.1 0-.3.1-.4.2v-.2c0-.3-.2-.6-.4-.5c-.2 0-.3.3-.3.6c0 .2.1.3.2.4c0 0-.1.1-.2.1c-.2-.2-.4-.5-.4-.8c0-.6.3-1.1.7-1.1m-1 16.1c-.7.3-1.6.2-2.2-.2c-.6-.3-1.1-.4-1.8-.4c-.5-.1-1-.1-1.1-.3s-.1-.5.1-1q.15-.45 0-.9c-.1-.3-.1-.5 0-.8s.3-.4.6-.5s.5-.2.7-.4c.1-.1.2-.2.3-.4c.3-.4.5-.6.8-.6c.6.1 1.1 1 1.5 1.9c.2.3.4.7.7 1c.4.5.9 1.2.9 1.6c0 .5-.2.8-.5 1m4.9-2.2c0 .1 0 .1-.1.2c-1.2.9-2.8 1-4.1.3l-.6-.9c.9-.1.7-1.3-1.2-2.5c-2-1.3-.6-3.7.1-4.8c.1-.1.1 0-.3.8c-.3.6-.9 2.1-.1 3.2c0-.8.2-1.6.5-2.4c.7-1.3 1.2-2.8 1.5-4.3c.1.1.1.1.2.1c.1.1.2.2.3.2c.2.3.6.4.9.4h.1c.4 0 .8-.1 1.1-.4c.1-.1.2-.2.4-.2q.45-.15.9-.6c.4 1.3.8 2.5 1.4 3.6c.4.8.7 1.6.9 2.5c.3 0 .7.1 1 .3c.8.4 1.1.7 1 1.2H18c0-.3-.2-.6-.9-.9s-1.3-.3-1.5.4c-.1 0-.2.1-.3.1c-.8.4-.8 1.5-.9 2.6c.1.4 0 .7-.1 1.1m4.6.6c-.6.2-1.1.6-1.5 1.1c-.4.6-1.1 1-1.9.9c-.4 0-.8-.3-.9-.7c-.1-.6-.1-1.2.2-1.8c.1-.4.2-.7.3-1.1c.1-1.2.1-1.9.6-2.2c0 .5.3.8.7 1c.5 0 1-.1 1.4-.5h.2c.3 0 .5 0 .7.2s.3.5.3.7c0 .3.2.6.3.9c.5.5.5.8.5.9c-.1.2-.5.4-.9.6m-9-12c-.1 0-.1 0-.1.1c0 0 0 .1.1.1s.1.1.1.1c.3.4.8.6 1.4.7c.5-.1 1-.2 1.5-.6l.6-.3c.1 0 .1-.1.1-.1c0-.1 0-.1-.1-.1c-.2.1-.5.2-.7.3c-.4.3-.9.5-1.4.5s-.9-.3-1.2-.6c-.1 0-.2-.1-.3-.1" /></>, '0 0 24 24')
export const IconMobileOutline = F(<><path d="m12.71 16.29l-.15-.12a.8.8 0 0 0-.18-.09L12.2 16a1 1 0 0 0-.91.27a1.2 1.2 0 0 0-.21.33a1 1 0 0 0 1.3 1.31a1.5 1.5 0 0 0 .33-.22a1 1 0 0 0 .21-1.09a1 1 0 0 0-.21-.31M16 2H8a3 3 0 0 0-3 3v14a3 3 0 0 0 3 3h8a3 3 0 0 0 3-3V5a3 3 0 0 0-3-3m1 17a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1Z" /></>, '0 0 24 24')
export const IconDesktopOutline = F(<><path d="M19 3H5a3 3 0 0 0-3 3v8a3 3 0 0 0 3 3h6v2H7a1 1 0 0 0 0 2h10a1 1 0 0 0 0-2h-4v-2h6a3 3 0 0 0 3-3V6a3 3 0 0 0-3-3m1 11a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1Z" /></>, '0 0 24 24')
export const IconDownload = I(<><path d="M12 4L12 15M9.53 12.53L12 15L14.47 12.53" /><path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" /></>)
const CLOUD = <path d="M7 18.75h10a4 4 0 0 0 .8-7.92A6 6 0 0 0 6.3 9.8 4.5 4.5 0 0 0 7 18.75Z" />
/** Cloud saving (account/CloudStatus): changes waiting, all saved, saving (spins), and trouble. */
export const IconCloud = I(CLOUD)
export const IconCloudCheck = I(<>{CLOUD}<path d="m9.2 13.4 2.1 2.1 3.7-3.9" /></>)
export const IconCloudOff = I(<>{CLOUD}<path d="M4.5 4.5l15 16" /></>)
export const IconCloudAlert = I(<>{CLOUD}<path d="M12 10.5v3M12 16v.01" /></>)
export const IconSyncArrows = I(<><path d="M19.5 12a7.5 7.5 0 0 1-13.2 4.9M4.5 12a7.5 7.5 0 0 1 13.2-4.9" /><path d="M17.9 3.4v3.8h-3.8M6.1 20.6v-3.8h3.8" /></>)
/** Tape generator: a printer with its sheet. */
export const IconPrint = I(<><path d="M7 8.5V4h10v4.5" /><path d="M7 17H5.5a2 2 0 0 1-2-2v-4.5a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2V15a2 2 0 0 1-2 2H17" /><path d="M7 13.5h10V20H7Z" /></>)
export const IconSave = I(<><path d="M5 4h11l3 3v13H5Z" /><path d="M8 4v5h7V4M8 20v-6h8v6" /></>)
export const IconFolderOpen = I(<><path d="M5 19a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h3.5a2 2 0 0 1 1.6.8L11.75 8H17a2 2 0 0 1 2 2v2" /><path d="M5 19l2.45-5.75A2 2 0 0 1 9.3 12H20a1 1 0 0 1 .92 1.4l-1.9 4.4A2 2 0 0 1 17.2 19Z" /></>)
export const IconNewFile = I(<><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z" /><path d="M14 3v4a1 1 0 0 0 1 1h4" /><path d="M9 14h6M12 11v6" /></>)
// A copy of the whole design.
export const IconCopyDesign = I(<><path d="M16 3H9a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z" /><path d="M16 3v4a1 1 0 0 0 1 1h4" /><path d="M3 7v10" /></>)
export const IconRecent = I(<><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>)
// Heading of the Recents list: a clock.
export const IconRecents = I(<><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>)
/** Opens in another window or tab. */
export const IconOpenExternal = I(<><path d="M10 5H6.5A1.5 1.5 0 0 0 5 6.5v11A1.5 1.5 0 0 0 6.5 19h11a1.5 1.5 0 0 0 1.5-1.5V14" /><path d="M14 5h5v5M19 5l-8 8" /></>)
export const IconPlay = I(<path d="M8 5v14l11-7z" />)
export const IconPause = I(<path d="M9 5v14M15 5v14" />)
export const IconRestart = I(<><path d="M4 12a8 8 0 1 0 2.3-5.7" /><path d="M4 4v4h4" /></>)
export const IconCube = I(<><path d="M12 3 20 7.5v9L12 21l-8-4.5v-9Z" /><path d="M4 7.5 12 12l8-4.5M12 12v9" /></>)
/** 3D Carve: a ball-nose cutter over the bowl it has carved. */
export const IconCarve = I(<><path d="M9.5 3v6.5a2.5 2.5 0 0 0 5 0V3" /><path d="M3 12h4a5 5 0 0 0 10 0h4v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" /></>)
/** 3D Carve's rail: the size (a box measured along two edges), the faces to carve, and the bridges. */
export const IconCarveSize = I(<><rect x="8" y="3" width="13" height="13" rx="1.5" /><path d="M8 20.5h13M8 19v3M21 19v3M3.5 3v13M2 3h3M2 16h3" /></>)
export const IconCarveSides = I(<><path d="M12 3 20 7.5v9L12 21l-8-4.5v-9Z" /><path d="M4 7.5 12 12v9l-8-4.5Z" fill="currentColor" fillOpacity={0.35} /><path d="m12 12 8-4.5" /></>)
export const IconCarveBridge = I(<><rect x="3" y="4" width="18" height="16" rx="2" /><rect x="8" y="8.5" width="8" height="7" rx="1" fill="currentColor" fillOpacity={0.2} /><path d="M3 12h5M16 12h5" strokeWidth={3} /></>)
/** Joinery: two boards meeting in a dovetail. */
export const IconDovetail = I(<><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 14.5h5.5L7 9.5h10l-1.5 5H21" /></>)
/** A Systainer: the contour of the turning catch on its front, with a thin line near the top. */
export const IconSystainer = I(<><path d="M19.2 5.75C20.3 5.75 21 6.5 21 7.6C21 10.8 20.6 13 18.7 14C17.8 14.5 17.4 14.9 16.9 15.8C15.9 17.6 14.6 18.25 12 18.25C9.4 18.25 8.1 17.6 7.1 15.8C6.6 14.9 6.2 14.5 5.3 14C3.4 13 3 10.8 3 7.6C3 6.5 3.7 5.75 4.8 5.75Z" /><path strokeWidth={1.25} d="M6.5 9h11" /></>)
/** A strip of ShaperTape: a roll's end with domino markers. */
export const IconTape = I(<><path d="M3 8.5h18v7H3Z" /><path d="M6 11h3M6 13h3M11 11h2M11 13h2M15 11h3M15 13h3" /></>)
export const IconPaper = I(<><path d="M6 3.5h8.5L18 7v13.5H6Z" /><path d="M14 3.5V7.5h4" /><path d="M8.5 14c1.5-3 3-3 4 0s2.5 2.5 3-1" /></>)
export const IconHelp = I(<><circle cx="12" cy="12" r="8.5" /><path d="M9.5 9.25a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .6-1 1.2" /><circle cx="12" cy="16.5" r="1.5" fill="currentColor" stroke="none" /></>, '2 2 20 20')
/** Orbit: an ellipse round a centre dot with an arrowhead, for 3D-view navigation. */
export const IconOrbit = I(<><ellipse cx="12" cy="12" rx="9" ry="4.5" /><path d="m15.5 5.5 2.5 2-3 1.2" /><circle cx="12" cy="12" r="1.5" /></>)
/** A trackpad with two finger dots, for the two-finger scroll setting. */
export const IconTrackpad = I(<><rect x="3.5" y="5" width="17" height="14" rx="2" /><circle cx="10" cy="11" r="1" /><circle cx="14" cy="11" r="1" /><path d="M12 15.5v-2" /></>)
/** Two opposing arrows, for inverting a direction. */
export const IconSwapDir = I(<><path d="M4 8.5h14M14.5 5 18 8.5 14.5 12" /><path d="M20 15.5H6M9.5 12 6 15.5 9.5 19" /></>)
/** A pointer over a magnifier's plus, for zoom to pointer. */
export const IconZoomPointer = I(<><circle cx="10" cy="10" r="6" /><path d="M10 7.5v5M7.5 10h5" /><path d="m14.5 14.5 5.5 5.5" /></>)
/** A gauge, for navigation speed. */
export const IconSpeed = I(<><path d="M4.5 17a8 8 0 1 1 15 0" /><path d="m12 13 4-4.5" /><circle cx="12" cy="13" r="1.2" /></>)
/** A curve easing to rest, for the smooth (damped) orbit. */
export const IconGlide = I(<><path d="M3.5 18c5 0 6-12 17-12" /><path d="M3.5 21h17" /></>)
export const IconKeyboard = I(<><rect x="3" y="6" width="18" height="12" rx="2" /><path d="M7 10h.01M10 10h.01M13 10h.01M16 10h.01M8 14h8" /></>)
export const IconUser = I(<><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7" /></>)
/** Three sliders: the account's Settings (presets) page. */
export const IconSliders = I(<><path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1" /><circle cx="15" cy="6" r="2" /><circle cx="9" cy="12" r="2" /><circle cx="17" cy="18" r="2" /></>)
export const IconUnits = I(<path d="M4 7h16M4 12h16M4 17h16M8 5v4M12 10v4M16 15v4" />)
export const IconMagnet = I(<><path d="M6 4v8a6 6 0 0 0 12 0V4" /><path d="M6 8h3M15 8h3" /><path d="M9 4v8a3 3 0 0 0 6 0V4" /></>)
// Position: X and Y axes with a point.
export const IconPosition = I(<><path d="M5 4v15h15M7.47 6.47L5 4L2.53 6.47M17.53 21.47L20 19L17.53 16.53" /><circle cx="14" cy="10" r="1.5" fill="currentColor" stroke="none" /></>)
// Shaper Origin glyph, used for the origin-anchor setting.
export const IconAnchor = F(<g transform="translate(-0.75)"><path fillRule="evenodd" clipRule="evenodd" d="M7.81494 5C7.81494 3.89543 8.71037 3 9.81494 3H15.8149C16.9195 3 17.8149 3.89543 17.8149 5V15H18.792C19.3442 15 19.792 15.4477 19.792 16C19.792 16 20.4174 15.8889 20.6058 15.5821C20.8034 15.2601 20.7726 14.8941 20.74 14.5081C20.7051 14.0943 20.6682 13.6575 20.9088 13.2271C21.4589 12.2431 22.668 12.1179 23.4816 12.9044C24.5496 13.9367 24.9703 15.7918 24.6791 16.792C24.3684 17.859 23.5924 17.7563 22.8667 17.5017C22.7345 17.4554 22.6013 17.3896 22.4686 17.324C22.0904 17.1371 21.7169 16.9525 21.3868 17.2289C21.0375 17.5212 20.294 17.8618 20.0475 17.9337C19.9629 17.9583 19.792 18 19.792 18V21H5.79196V18C5.79196 18 5.62104 17.9583 5.53647 17.9337C5.28995 17.8618 4.54647 17.5212 4.19716 17.2289C3.86701 16.9525 3.49351 17.1371 3.11531 17.324C2.98264 17.3896 2.8494 17.4554 2.71724 17.5017C1.9915 17.7563 1.2155 17.859 0.904842 16.792C0.613629 15.7918 1.03435 13.9367 2.1023 12.9044C2.91596 12.1179 4.12502 12.2431 4.67517 13.2271C4.91574 13.6575 4.87887 14.0943 4.84395 14.5081C4.81137 14.8941 4.78049 15.2601 4.97814 15.5821C5.16648 15.8889 5.79196 16 5.79196 16C5.79196 15.4477 6.23968 15 6.79196 15H7.81494V5ZM9.81494 5L15.8149 5V8H9.81494V5Z" /></g>)
export const IconArrowDown = I(<path d="M12 4v15M6.5 13.5 12 19l5.5-5.5" />)
export const IconBit = F(<path fillRule="evenodd" clipRule="evenodd" d="M1.5 2.36963H18.5V13.3504L10 18.2672L1.5 13.3504V2.36963ZM10 20.0001L20 14.2156V2.36963V0.869629H18.5H1.5H0V2.36963V14.2156L10 20.0001ZM8.77142 12.1479C8.01031 12.1479 7.44642 11.8725 7.07975 11.3218C6.71309 10.7711 6.52975 10.0001 6.52975 9.00876C6.52975 8.01746 6.71309 7.24644 7.07975 6.69572C7.44642 6.14499 8.01031 5.86963 8.77142 5.86963C9.53253 5.86963 10.0964 6.14499 10.4631 6.69572C10.8298 7.24644 11.0131 8.01746 11.0131 9.00876C11.0131 10.0001 10.8298 10.7711 10.4631 11.3218C10.0964 11.8725 9.53253 12.1479 8.77142 12.1479ZM8.77142 11.0435C9.10475 11.0435 9.33531 10.916 9.46309 10.6609C9.59086 10.4059 9.65475 10.0464 9.65475 9.58267V8.43485C9.65475 7.97108 9.59086 7.61166 9.46309 7.35659C9.33531 7.10151 9.10475 6.97398 8.77142 6.97398C8.43809 6.97398 8.20753 7.10151 8.07975 7.35659C7.95197 7.61166 7.88809 7.97108 7.88809 8.43485V9.58267C7.88809 10.0464 7.95197 10.4059 8.07975 10.6609C8.20753 10.916 8.43809 11.0435 8.77142 11.0435ZM4.9 12.1392C4.65 12.1392 4.46389 12.0754 4.34167 11.9479C4.225 11.8146 4.16667 11.6464 4.16667 11.4435V11.2696C4.16667 11.0667 4.225 10.9015 4.34167 10.774C4.46389 10.6406 4.65 10.574 4.9 10.574C5.15 10.574 5.33333 10.6406 5.45 10.774C5.57222 10.9015 5.63333 11.0667 5.63333 11.2696V11.4435C5.63333 11.6464 5.57222 11.8146 5.45 11.9479C5.33333 12.0754 5.15 12.1392 4.9 12.1392ZM11.8265 12.0435H15.9432V10.9479H13.1932L14.2765 10.0609C14.4821 9.88702 14.6793 9.71601 14.8682 9.54789C15.0571 9.37977 15.2209 9.20296 15.3598 9.01746C15.5043 8.82615 15.6182 8.62325 15.7015 8.40876C15.7848 8.19427 15.8265 7.95659 15.8265 7.69572C15.8265 7.43485 15.7821 7.19427 15.6932 6.97398C15.6043 6.74789 15.4737 6.55369 15.3015 6.39137C15.1348 6.22905 14.9293 6.10151 14.6848 6.00876C14.4404 5.91601 14.1598 5.86963 13.8432 5.86963C13.5432 5.86963 13.2737 5.91021 13.0348 5.99137C12.7959 6.07253 12.5876 6.18557 12.4098 6.3305C12.2376 6.46963 12.0932 6.63485 11.9765 6.82615C11.8598 7.01166 11.7682 7.20876 11.7015 7.41746L12.7932 7.85224C12.8209 7.7363 12.8598 7.62905 12.9098 7.5305C12.9598 7.42615 13.0209 7.3363 13.0932 7.26093C13.1709 7.17977 13.2598 7.11601 13.3598 7.06963C13.4654 7.02325 13.5876 7.00006 13.7265 7.00006C13.8209 7.00006 13.9126 7.01456 14.0015 7.04354C14.0959 7.07253 14.1793 7.11601 14.2515 7.17398C14.3237 7.23195 14.3821 7.30441 14.4265 7.39137C14.4709 7.47832 14.4932 7.57977 14.4932 7.69572V7.81746C14.4932 7.94499 14.4765 8.06383 14.4432 8.17398C14.4154 8.28412 14.3654 8.39717 14.2932 8.51311C14.2265 8.62325 14.1376 8.73919 14.0265 8.86093C13.9154 8.97688 13.7793 9.10731 13.6182 9.25224L11.8265 10.8522V12.0435Z" />, '0 0 20 20')
export const IconLayers = I(<><path d="m12 4 8.5 4.5L12 13 3.5 8.5Z" /><path d="m3.5 12.5 8.5 4.5 8.5-4.5" /><path d="m3.5 16 8.5 4.5 8.5-4.5" /></>)
// Eye: almond outline with a pupil.
export const IconEye = I(<><path d="M3 12C5 8 8.2 5.5 12 5.5C15.8 5.5 19 8 21 12C19 16 15.8 18.5 12 18.5C8.2 18.5 5 16 3 12Z" /><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none" /></>)
export const IconEyeOff = I(<><path d="M3 12C5 8 8.2 5.5 12 5.5M12 5.5C15.8 5.5 19 8 21 12M21 12C19 16 15.8 18.5 12 18.5M12 18.5C8.2 18.5 5 16 3 12" /><path d="M5 5l14 14" /></>)
export const IconUnion = I(<path d="M4 4h10v6h6v10H10v-6H4Z" fill="currentColor" fillOpacity={0.2} />)
export const IconSubtract = I(<><path d="M4 4h10v6h-4v4H4Z" fill="currentColor" fillOpacity={0.2} /><path d="M10 10h10v10H10Z" strokeDasharray="2 2" /></>)
export const IconIntersect = I(<><path d="M4 4h10v10H4Z" strokeDasharray="2 2" /><path d="M10 10h10v10H10Z" strokeDasharray="2 2" /><path d="M10 10h4v4h-4Z" fill="currentColor" /></>)
export const IconExclude = I(<><path d="M4 4h10v6h-4v4H4ZM14 10h6v10H10v-6h4Z" fill="currentColor" fillOpacity={0.2} /></>)
export const IconFront = I(<><rect x="4" y="4" width="10" height="10" rx="1" /><rect x="10" y="10" width="10" height="10" rx="1" fill="currentColor" fillOpacity={0.3} /></>)
// Group: two objects inside one set of selection corners. Ungroup: the same two objects, apart, each with its own.
export const IconGroup = I(<><path d="M3 7V3h4M17 3h4v4M21 17v4h-4M7 21H3v-4" /><rect x="7" y="7" width="6.5" height="6.5" rx="1" /><rect x="10.5" y="10.5" width="6.5" height="6.5" rx="1" fill="currentColor" fillOpacity={0.3} /></>)
export const IconUngroup = I(<><rect x="3.5" y="3.5" width="7.5" height="7.5" rx="1" /><rect x="13" y="13" width="7.5" height="7.5" rx="1" fill="currentColor" fillOpacity={0.3} /><path d="M14 3.5h6.5V10M3.5 14V20.5H10" strokeDasharray="2 2.25" /></>)
export const IconBack = I(<><rect x="10" y="10" width="10" height="10" rx="1" /><rect x="4" y="4" width="10" height="10" rx="1" fill="currentColor" fillOpacity={0.3} /></>)

// Studio's cut-type glyphs from its Plan-mode selector (originals in brand/original-icons/cut-*.svg).
export const IconCutOnline = F(
  <>
    <path d="M20 2.001V0L23.0011 0.0006L23.001 3H21L21.0001 2.0016L20 2.001Z" />
    <path d="M21.5 17C22.881 17 24 15.881 24 14.5C24 13.119 22.881 12 21.5 12C20.119 12 19 13.119 19 14.5C19 15.881 20.119 17 21.5 17Z" />
    <path d="M21.001 9H23.002V6H21.001V9Z" />
    <path d="M2.001 10H0V7H2.001V10Z" />
    <path d="M0 16H2.001V13H0V16Z" />
    <path d="M21.0006 21.0008L20.999 20H23L23.0016 23.0008L20 23V21L21.0006 21.0008Z" />
    <path d="M15.358 23.001H17.929V21.001H15.358V23.001Z" />
    <path d="M12.786 23.001H10.214V21.001H12.786V23.001Z" />
    <path d="M5.072 23.001H7.643V21.001H5.072V23.001Z" />
    <path d="M0 23.0008V19H2V21.0008L3 21V23L0 23.0008Z" />
    <path d="M0 0.0006V4H2V2.0016L3 2.001V0L0 0.0006Z" />
    <path d="M17.93 2.001H15.358V0H17.93V2.001Z" />
    <path d="M10.215 2.001H12.786V0H10.215V2.001Z" />
    <path d="M7.644 2.001H5.072V0H7.644V2.001Z" />
  </>,
  '0 0 24 23',
)
export const IconCutGuide = F(
  <>
    <path d="M6 0H22V16H20V2H6V0Z" />
    <path d="M16 22V20H2V6H0V22H16Z" />
  </>,
  '0 0 22 22',
)
export const IconCutInside = F(
  <>
    <path d="M15 16V18H18V16H15Z" />
    <path d="M13 18H10V16H13V18Z" />
    <path d="M8 18H5V15H7V16H8V18Z" />
    <path d="M7 13H5V10H7V13Z" />
    <path d="M7 8H5V5H8V7H7V8Z" />
    <path d="M13.167 7H10V5H13.167V7Z" />
    <path d="M18 7H15V5H18V7Z" />
    <path d="M16.5 14C17.881 14 19 12.881 19 11.5C19 10.119 17.881 9 16.5 9C15.119 9 14 10.119 14 11.5C14 12.881 15.119 14 16.5 14Z" />
    <path fillRule="evenodd" clipRule="evenodd" d="M0 23H23.001V0H0V23ZM2 21H21.001V2H2V21Z" />
  </>,
  '0 0 23 23',
)
export const IconCutPocket = F(
  <>
    <path d="M4.30916 2.87194L2.81638 4.36472L5.80194 7.35029L7.29472 5.8575L4.30916 2.87194Z" />
    <path d="M8.81638 10.3647L10.3092 8.87193L14.2947 12.8575L12.8019 14.3503L8.81638 10.3647Z" />
    <path d="M4.36244 15L3 16.3624L6.72488 20.0873L8.08731 18.7249L4.36244 15Z" />
    <path d="M15 4.36244L16.3624 3L20.0873 6.72488L18.7249 8.08731L15 4.36244Z" />
    <path d="M5.80194 8.87193L7.29472 10.3647L4.30916 13.3503L2.81638 11.8575L5.80194 8.87193Z" />
    <path d="M13.2947 4.36472L11.8019 2.87194L8.81638 5.8575L10.3092 7.35028L13.2947 4.36472Z" />
    <path d="M15.8164 17.3647L17.3092 15.8719L20.2947 18.8575L18.8019 20.3503L15.8164 17.3647Z" />
    <path d="M14.2947 17.3647L12.8019 15.8719L9.81638 18.8575L11.3092 20.3503L14.2947 17.3647Z" />
    <path d="M18.8019 9.87193L20.2947 11.3647L17.3092 14.3503L15.8164 12.8575L18.8019 9.87193Z" />
    <path fillRule="evenodd" clipRule="evenodd" d="M23 0V23H0V0H23ZM21 2H2V21H21V2Z" />
  </>,
  '0 0 23 23',
)
export const IconCutOutside = F(
  <>
    <path d="M20 0V2.001L21.0001 2.0016L21 3H23.001L23.0011 0.0006L20 0Z" />
    <path d="M21.001 9H23.002V6H21.001V9Z" />
    <path d="M2.001 10H0V7H2.001V10Z" />
    <path d="M0 16H2.001V13H0V16Z" />
    <path d="M21.0006 21.0008L20.999 20H23L23.0016 23.0008L20 23V21L21.0006 21.0008Z" />
    <path d="M15.358 23.001H17.929V21.001H15.358V23.001Z" />
    <path d="M12.786 23.001H10.214V21.001H12.786V23.001Z" />
    <path d="M5.072 23.001H7.643V21.001H5.072V23.001Z" />
    <path d="M0 23.0008V19H2V21.0008L3 21V23L0 23.0008Z" />
    <path d="M0 0.0006V4H2V2.0016L3 2.001V0L0 0.0006Z" />
    <path d="M17.93 2.001H15.358V0H17.93V2.001Z" />
    <path d="M10.215 2.001H12.786V0H10.215V2.001Z" />
    <path d="M7.644 2.001H5.072V0H7.644V2.001Z" />
    <path fillRule="evenodd" clipRule="evenodd" d="M5 18V5H18V18H5ZM7 16H16V7H7V16Z" />
    <path d="M21.5 17C22.881 17 24 15.881 24 14.5C24 13.119 22.881 12 21.5 12C20.119 12 19 13.119 19 14.5C19 15.881 20.119 17 21.5 17Z" />
  </>,
  '0 0 24 23',
)
// Neutral glyph for a selection with mixed cut types (no single cut type to show).
export const IconCutMixed = I(
  <>
    <circle cx="6" cy="12" r="1.6" fill="currentColor" stroke="none" />
    <circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none" />
    <circle cx="18" cy="12" r="1.6" fill="currentColor" stroke="none" />
  </>,
)

// Paper Scan glyphs (previously inlined in PaperScanDialog).
export const IconUploadArrow = I(<><path d="M12 16V4M7 9l5-5 5 5" /><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" /></>)
export const IconCamera = I(<><path d="M4 8h3l1.5-2.5h7L17 8h3v11H4Z" /><circle cx="12" cy="13.5" r="3.5" /></>)
export const IconCapture = I(<circle cx="12" cy="12" r="6" fill="currentColor" />)
// Trace mobile controls (originals drawn in brand/original-icons/trace-*.svg).
export const IconTraceEditScan = I(<><path d="M21.3 13V17.85A3 3 0 0 1 18.3 20.85H6.6A3 3 0 0 1 3.6 17.85V9.4A3 3 0 0 1 6.6 6.4H8.4L9.9 3.4H12.8" /><circle cx="11.8" cy="13.3" r="3.2" /><path d="M22.1 6.3H14.3M17.6 3.5 14.3 6.3 17.6 9.1" /></>)
export const IconTraceModify = I(<><path d="M15 4.4H6.2a2.2 2.2 0 0 0 0 4.4H15" /><circle cx="18" cy="6.6" r="3.1" /><path d="M9.1 15.4h9.3a2.2 2.2 0 0 1 0 4.4H9.1" /><circle cx="6" cy="17.6" r="3.1" /></>)
export const IconTracePick = I(<><path d="M10.5 20.5H6a3 3 0 0 1-3-3V5.8a3 3 0 0 1 3-3H18.5a3 3 0 0 1 3 3V11" /><path d="M11.5 11 22.3 14.7 14.8 21.8Z" fill="currentColor" fillOpacity=".12" /></>)
export const IconTraceLasso = I(<><rect x="3" y="3" width="18" height="18" rx="3.5" /><path d="M5.9 20.5C5.9 15 6.5 13 10 12C13 11.3 14.5 11 16 9.5C17.5 8 17.5 6.5 20 4.5" /></>)
export const IconTraceSimplify = I(<><rect x="3" y="3" width="18" height="18" rx="3.5" /><circle cx="9" cy="9" r="2.6" /><path d="M13.5 17.5H18V13" /><path d="M6 18 12 12" /></>)
export const IconTraceDetail = I(<><rect x="3" y="3" width="18" height="18" rx="3.5" /><path d="M17.5 3.9V20.1" strokeWidth="0" /><path d="M18 4H17.5a3 3 0 0 0-.5 0V20H18A3 3 0 0 0 21 17V7A3 3 0 0 0 18 4Z" fill="currentColor" stroke="none" /><g fill="currentColor" stroke="none"><circle cx="12.5" cy="12" r=".9" /><circle cx="14.5" cy="9.5" r=".9" /><circle cx="14.5" cy="14.5" r=".9" /><circle cx="15.5" cy="7" r=".8" /><circle cx="15.5" cy="12" r=".8" /><circle cx="15.5" cy="17" r=".8" /></g></>)
// Trace glyph: Studio's own Trace icon (original in brand/original-icons/trace.svg).
export const IconTrace = F(
  <>
    <circle cx="9" cy="12" r="3" />
    <circle cx="3" cy="12" r="1" />
    <circle cx="21" cy="12" r="1" />
    <circle cx="16" cy="12" r="2" />
    <path d="M4 18C4 17.4477 3.55228 17 3 17C2.44772 17 2 17.4477 2 18V20C2 21.1 2.9 22 4 22H6C6.55229 22 7 21.5523 7 21C7 20.4477 6.55229 20 6 20H4V18Z" />
    <path d="M4 4H6C6.55229 4 7 3.55228 7 3C7 2.44772 6.55229 2 6 2H4C2.9 2 2 2.9 2 4V6C2 6.55229 2.44772 7 3 7C3.55228 7 4 6.55229 4 6V4Z" />
    <path d="M20 2H18C17.4477 2 17 2.44772 17 3C17 3.55228 17.4477 4 18 4H20V6C20 6.55229 20.4477 7 21 7C21.5523 7 22 6.55229 22 6V4C22 2.9 21.1 2 20 2Z" />
    <path d="M20 20H18C17.4477 20 17 20.4477 17 21C17 21.5523 17.4477 22 18 22H20C21.1 22 22 21.1 22 20V18C22 17.4477 21.5523 17 21 17C20.4477 17 20 17.4477 20 18V20Z" />
  </>,
)
export const IconCheck = I(<path d="m5 12.5 4.5 4.5L19 7.5" />)

// Plan mode cut-properties tabs (mobile sheet): dashed rule for cut type, offset arrow, diameter slash.
export const IconCutLines = I(
  <>
    <path d="M3 6.5h18M3 12h18M3 17.5h18" strokeDasharray="3 2.5" />
  </>,
)
export const IconOffsetArrow = I(<><path d="M3 12h12M10.5 7.5 15 12l-4.5 4.5" /><path d="M20 5v14" /></>)
export const IconDiameter = I(<><circle cx="12" cy="12" r="7.5" /><path d="M6 18 18 6" /></>)
// A stack of adjustable steps.
export const IconModifiers = I(<><path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h9M17 18h3" /><circle cx="15" cy="6" r="2" /><circle cx="9" cy="12" r="2" /><circle cx="15" cy="18" r="2" /></>)
export const IconArray = I(<><rect x="3" y="9" width="5" height="6" rx="1" /><rect x="10" y="9" width="5" height="6" rx="1" strokeDasharray="2 2" /><rect x="17" y="9" width="4" height="6" rx="1" strokeDasharray="2 2" /></>)
export const IconRadialArray = I(<><circle cx="12" cy="5" r="2.5" /><circle cx="18" cy="15.5" r="2.5" /><circle cx="6" cy="15.5" r="2.5" /><circle cx="12" cy="12" r="1" /></>)
