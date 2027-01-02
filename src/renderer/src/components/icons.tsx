// Small stroke-based icons, minimal line style.
interface IconProps {
  size?: number
  className?: string
}

function Svg({
  size = 18,
  className,
  children
}: IconProps & { children: React.ReactNode }): React.JSX.Element {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      {children}
    </svg>
  )
}

export const IconChevronLeft = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M15 18l-6-6 6-6" />
  </Svg>
)

export const IconChevronDown = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M6 9l6 6 6-6" />
  </Svg>
)

/** Two chevrons apart: open every branch. Towards each other: fold them */
export const IconUnfoldAll = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M7 9l5-5 5 5M7 15l5 5 5-5" />
  </Svg>
)

export const IconFoldAll = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M7 4l5 5 5-5M7 20l5-5 5 5" />
  </Svg>
)

export const IconHeart = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M12 21C12 21 4 13.7 4 8.5 4 6 6 4 8.5 4 10.1 4 11.4 5 12 6.1 12.6 5 13.9 4 15.5 4 18 4 20 6 20 8.5 20 13.7 12 21 12 21Z" />
  </Svg>
)

export const IconMore = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <circle cx="5" cy="12" r="1.4" fill="currentColor" stroke="none" />
    <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
    <circle cx="19" cy="12" r="1.4" fill="currentColor" stroke="none" />
  </Svg>
)

export const IconPlus = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M12 5v14M5 12h14" />
  </Svg>
)

export const IconMinus = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M5 12h14" />
  </Svg>
)

export const IconFitWidth = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M7 8l-4 4 4 4M17 8l4 4-4 4M3 12h18" />
  </Svg>
)

export const IconFitPage = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <rect x="6.5" y="3.5" width="11" height="17" rx="1.5" />
    <path d="M2.5 8.5v-5h5" />
    <path d="M21.5 15.5v5h-5" />
  </Svg>
)

export const IconDocument = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
    <path d="M14 3v5h5" />
  </Svg>
)

export const IconFolderOpen = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v1H5.5a2 2 0 0 0-1.94 1.5L2 17.5V7z" />
    <path d="M2 17.5L3.56 11.5A2 2 0 0 1 5.5 10H21a1 1 0 0 1 .97 1.24l-1.4 5.76A2 2 0 0 1 18.63 19H4a2 2 0 0 1-2-1.5z" />
  </Svg>
)

/** A closed folder — the library's folders (not the file system's) */
export const IconFolder = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
  </Svg>
)

export const IconTextSettings =(p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M4 18L10.5 5h1L18 18M6.5 13.5h9" />
  </Svg>
)

export const IconFullscreen = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />
  </Svg>
)

/** Hand tool: an open palm, fingers up — the cursor the drag shows. Fingers
 *  3 wide rather than 4 and a smaller palm: the first drawing filled the box
 *  edge to edge and read heavy beside the pen (Emil, 2026-10-21); thinner
 *  still and the fingers run together at 15 px. */
export const IconHand = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M17.5 11V7a1.5 1.5 0 0 0-3 0v1M14.5 10V5a1.5 1.5 0 0 0-3 0v2M11.5 10.5V6.5a1.5 1.5 0 0 0-3 0v7.5" />
    <path d="M17.5 9a1.5 1.5 0 1 1 3 0v5a7 7 0 0 1-7 7h-1.5c-2.5 0-4-.8-5.3-2.1l-3.2-3.2a1.6 1.6 0 0 1 2.3-2.3L8.5 15" />
  </Svg>
)

/** Toolbar pinned: an angled thumbtack, driven in */
export const IconPin = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M9 4h6l-1 2v4l3 3H7l3-3V6z" />
    <path d="M12 16v5" />
  </Svg>
)

/** Bookmark: the ribbon. Filled when the current page carries one. */
export const IconBookmark = (p: IconProps & { filled?: boolean }): React.JSX.Element => (
  <Svg {...p}>
    <path d="M7 4h10v16l-5-4-5 4z" {...(p.filled ? { fill: 'currentColor' } : {})} />
  </Svg>
)

/** Toolbar unpinned: the tack lying on its side */
export const IconPinOff = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M4 9v6l2-1h4l3 3V6l-3 3H6z" />
    <path d="M16 12h5" />
  </Svg>
)

/** Presentation / slideshow: a screen with a play triangle */
export const IconPresent = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <rect x="3" y="4" width="18" height="12" rx="1.5" />
    <path d="M10 8.5l4 2.5-4 2.5z" fill="currentColor" stroke="none" />
    <path d="M12 16v4M9 20h6" />
  </Svg>
)

/** Edge rail toggle — reveal the left (contents) panel */
export const IconPanelLeft = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <path d="M9 4v16" />
    <path d="M9 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4z" fill="currentColor" stroke="none" opacity="0.28" />
  </Svg>
)

/** Edge rail toggle — reveal the right (assistant) panel */
export const IconPanelRight = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <path d="M15 4v16" />
    <path d="M15 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4z" fill="currentColor" stroke="none" opacity="0.28" />
  </Svg>
)

/** A results list: three rows with a short bullet each — read as "the list",
 *  never as a direction, which is why the find bar's fold toggle uses it and
 *  not a chevron (a chevron beside ↑ ↓ read as a third step arrow). */
export const IconList = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M9 6.5h11M9 12h11M9 17.5h11" />
    <path d="M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01" strokeWidth="2.6" />
  </Svg>
)

/** The library's grid of first pages (issue #28): four sheets, IconList's twin
 *  in the «Nylig lest» view switch */
export const IconGrid = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <rect x="4" y="4" width="6.5" height="6.5" rx="1.5" />
    <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5" />
    <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5" />
    <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5" />
  </Svg>
)

export const IconSidebar = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <path d="M9.5 4v16" />
  </Svg>
)

/** Where something is: a ring with a dot, and its four marks */
export const IconLocate = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="6.5" />
    <circle cx="12" cy="12" r="1.5" />
    <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3" />
  </Svg>
)

export const IconSearch = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <circle cx="11" cy="11" r="7" />
    <path d="M21 21l-4.8-4.8" />
  </Svg>
)

export const IconPen = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M17 3a2.8 2.8 0 0 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z" />
  </Svg>
)

export const IconMarker = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    {/* Chisel-tip highlighter over the line it just drew */}
    <path d="M14.5 4l5.5 5.5-8.5 8.5H7v-4.5z" />
    <path d="M12 6.5L17.5 12" />
    <path d="M4 21h16" />
  </Svg>
)

export const IconTextMarkup = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    {/* "A" over a highlight bar — the text-anchored markup tool */}
    <path d="M7 14.5L12 3.5l5 11" />
    <path d="M8.6 11h6.8" />
    <rect x="5" y="18" width="14" height="3.4" rx="1" fill="currentColor" stroke="none" />
  </Svg>
)

/* Text-markup family: the same letter "A" with each markup applied, so the
   four variants read as siblings in the markup menus. */

export const IconMarkupHighlight = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <rect x="4.5" y="7.5" width="15" height="8.8" rx="1.6" fill="currentColor" stroke="none" opacity="0.3" />
    <path d="M7.2 15.5L12 4.5l4.8 11" />
    <path d="M8.9 11.5h6.2" />
  </Svg>
)

export const IconMarkupUnderline = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M7.2 15.5L12 4.5l4.8 11" />
    <path d="M8.9 11.5h6.2" />
    <path d="M6 19.5h12" />
  </Svg>
)

export const IconMarkupStrikeout = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M7.2 15.5L12 4.5l4.8 11" />
    <path d="M5 11h14" />
  </Svg>
)

export const IconMarkupSquiggly = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M7.2 15.5L12 4.5l4.8 11" />
    <path d="M8.9 11.5h6.2" />
    <path d="M6 19.3q2-2.6 4 0t4 0t4 0" />
  </Svg>
)

export const IconEraser = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M20 20H8.5L3.5 15a2 2 0 0 1 0-2.8l8.7-8.7a2 2 0 0 1 2.8 0l5.5 5.5a2 2 0 0 1 0 2.8L14 18.3" />
    <path d="M7 11l6 6" />
  </Svg>
)

export const IconShapes = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <rect x="3" y="3" width="11" height="11" rx="1.5" />
    <circle cx="15.5" cy="15.5" r="5.5" />
  </Svg>
)

export const IconText = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M4 6V4h16v2M12 4v16M9 20h6" />
  </Svg>
)

export const IconShapeSquare = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <rect x="4" y="5" width="16" height="14" rx="1.5" />
  </Svg>
)

export const IconShapeCircle = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <ellipse cx="12" cy="12" rx="8.5" ry="7" />
  </Svg>
)

export const IconShapeLine = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M5 19L19 5" />
  </Svg>
)

export const IconShapeArrow = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M5 19L19 5M19 5h-7M19 5v7" />
  </Svg>
)

export const IconNote = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M4.5 6a2 2 0 0 1 2 -2h11a2 2 0 0 1 2 2v8.5L14 20H6.5a2 2 0 0 1 -2 -2z" />
    <path d="M14 20v-3.5a2 2 0 0 1 2 -2h3.5" />
  </Svg>
)

/** A signed line: the flourish above, the rule it sits on below. Reads as
 *  "signature" at 15px in a way a pen nib does not (that is IconPen's job). */
export const IconSignature = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M3 16c2.5 0 3-9 5-9s1.5 7 3.5 7 2-4 3.5-4 1.5 3 3 3 2-1 3-1" />
    <path d="M3 20h18" />
  </Svg>
)

export const IconTrash = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M4 7h16" />
    <path d="M9.5 7V5.5a1.5 1.5 0 0 1 1.5-1.5h2a1.5 1.5 0 0 1 1.5 1.5V7" />
    <path d="M6.5 7l.8 12a2 2 0 0 0 2 1.9h5.4a2 2 0 0 0 2-1.9l.8-12" />
  </Svg>
)

export const IconComment = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M4 6a2 2 0 0 1 2 -2h12a2 2 0 0 1 2 2v8a2 2 0 0 1 -2 2h-6.5L7 19.5V16H6a2 2 0 0 1 -2 -2z" />
  </Svg>
)

/** Margin view: a page with a comment block standing in its own column to the
 *  right — the text visibly OUTSIDE the page, which is the whole feature. */
export const IconMarginNotes = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <rect x="2.5" y="4" width="12" height="16" rx="2" />
    <path d="M5.5 8.5h6M5.5 12h6M5.5 15.5h4" />
    <path d="M18 8.5h3.5M18 12h3.5M18 15.5h2.5" />
  </Svg>
)

export const IconCopy = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <rect x="9" y="9" width="11" height="11" rx="2" />
    <path d="M5 15H4.5a2 2 0 0 1 -2 -2v-8.5a2 2 0 0 1 2 -2H13a2 2 0 0 1 2 2V5" />
  </Svg>
)

export const IconGlobe = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9" />
    <ellipse cx="12" cy="12" rx="4" ry="9" />
    <path d="M3.5 9h17" />
    <path d="M3.5 15h17" />
  </Svg>
)

/** Crossed-out globe — web search closed ("no coverage") */
export const IconGlobeOff = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9" />
    <ellipse cx="12" cy="12" rx="4" ry="9" />
    <path d="M3.5 9h17" />
    <path d="M3.5 15h17" />
    <path d="M4.2 4.2l15.6 15.6" />
  </Svg>
)

/** The default globe with rays at the top-right — web search live/proactive.
 *  Globe geometry is identical to IconGlobe so toggling never "shrinks" it;
 *  the rays sit on the diagonal, the only corner with viewBox room. */
export const IconGlobeLive = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9" />
    <ellipse cx="12" cy="12" rx="4" ry="9" />
    <path d="M3.5 9h17" />
    <path d="M3.5 15h17" />
    <path d="M20.9 6.9l2.2-1.3" />
    <path d="M19.3 4.7l1.7-1.7" />
    <path d="M17.2 3.1l1.2-2.2" />
  </Svg>
)

export const IconBook = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M12 6.5c-1.8 -1.6 -4.2 -2 -7.5 -2v13c3.3 0 5.7 .4 7.5 2c1.8 -1.6 4.2 -2 7.5 -2v-13c-3.3 0 -5.7 .4 -7.5 2z" />
    <path d="M12 6.5v13" />
  </Svg>
)

export const IconTally = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M5.5 5.5v13M9.5 5.5v13M13.5 5.5v13M17.5 5.5v13" />
    <path d="M3.5 16l17 -8" />
  </Svg>
)

export const IconTranslate = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M3.5 6h9" />
    <path d="M8 3.5V6" />
    <path d="M11 6c-.8 3.4 -3.2 6.4 -6.5 8" />
    <path d="M5.5 9.5c1.2 2.6 3.4 4.4 6 5" />
    <path d="M12.5 20.5L16.75 11l4.25 9.5" />
    <path d="M13.9 17.5h5.7" />
  </Svg>
)

export const IconSummary = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <rect x="4.5" y="3.5" width="15" height="17" rx="2" />
    <path d="M8 8h8" />
    <path d="M8 12h8" />
    <path d="M8 16h5" />
  </Svg>
)

export const IconSparkle = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M12 3.5c.7 3.6 2.4 5.3 6 6-3.6.7-5.3 2.4-6 6-.7-3.6-2.4-5.3-6-6 3.6-.7 5.3-2.4 6-6z" />
    <path d="M18.5 14.5c.35 1.8 1.2 2.65 3 3-1.8.35-2.65 1.2-3 3-.35-1.8-1.2-2.65-3-3 1.8-.35 2.65-1.2 3-3z" />
  </Svg>
)

export const IconGear = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 9 19.35a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.65 9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34H9a1.7 1.7 0 0 0 1.03-1.56V3a2 2 0 1 1 4 0v.09c0 .68.4 1.3 1.03 1.56a1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87V9c.26.63.88 1.03 1.56 1.03H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.56 1.03z" />
  </Svg>
)

export const IconHistory = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M3.5 12a8.5 8.5 0 1 0 2.5-6L3.5 8.5" />
    <path d="M3.5 4v4.5H8" />
    <path d="M12 8v4.5l3 2" />
  </Svg>
)

export const IconDetach = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M11 5H5.5A1.5 1.5 0 0 0 4 6.5v12A1.5 1.5 0 0 0 5.5 20h12a1.5 1.5 0 0 0 1.5-1.5V13" />
    <path d="M14 4h6v6" />
    <path d="M20 4l-8.5 8.5" />
  </Svg>
)

export const IconSave = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M5 3.5h11l4.5 4.5v11a1.5 1.5 0 0 1 -1.5 1.5h-14a1.5 1.5 0 0 1 -1.5 -1.5v-14A1.5 1.5 0 0 1 5 3.5z" />
    <path d="M7.5 3.5v5h8v-5" />
    <rect x="7" y="13" width="10" height="7.5" rx="1" />
  </Svg>
)

/** Save a copy to disk (download-style down arrow into a tray) */
export const IconSaveAs = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M12 3v11" />
    <path d="M7.5 9.5 12 14l4.5-4.5" />
    <path d="M4 20.5h16" />
  </Svg>
)

export const IconPrint = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M7 8V3.5h10V8" />
    <rect x="3.5" y="8" width="17" height="8.5" rx="2" />
    <rect x="7" y="13.5" width="10" height="7" />
  </Svg>
)

export const IconSpeaker = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M3.5 9v6h4l5 4.5v-15L7.5 9z" />
    <path d="M16 9.5a4 4 0 0 1 0 5" />
    <path d="M18.5 7a7.5 7.5 0 0 1 0 10" />
  </Svg>
)

export const IconPlay = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M7.5 4.5l12 7.5-12 7.5z" />
  </Svg>
)

export const IconPause = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M8 5v14" />
    <path d="M16 5v14" />
  </Svg>
)

/** Snip-to-explain: a scan-frame with a sparkle — "mark an area, ask AI" */
export const IconSnip = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8" />
    <path d="M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8" />
    <path d="M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16" />
    <path d="M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16" />
    <path d="M12 8.2l1 2.3 2.3 1-2.3 1-1 2.3-1-2.3-2.3-1 2.3-1 1-2.3z" />
  </Svg>
)

export const IconImage = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" />
    <circle cx="9" cy="10" r="1.6" />
    <path d="M3.5 17l4.8-4.5 3.6 3.3 3.5-3.2 5.1 4.6" />
  </Svg>
)

/** Grab a picture out of the page: the same scan-frame as IconSnip, with a
 *  little photo inside it instead of the assistant's sparkle — "mark an area,
 *  get an image". The two tools share the marquee, so they share the frame. */
export const IconImageGrab = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8" />
    <path d="M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8" />
    <path d="M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16" />
    <path d="M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16" />
    <rect x="7.5" y="8.5" width="9" height="7" rx="1.5" />
    <circle cx="10.2" cy="11.2" r="0.9" />
    <path d="M7.5 14.2l2.6-2.1 2 1.7 1.8-1.5 2.6 2.2" />
  </Svg>
)

export const IconSend = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M4.5 12L3 4.5 21 12 3 19.5 4.5 12z" />
    <path d="M4.5 12H12" />
  </Svg>
)

export const IconStop = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <rect x="6.5" y="6.5" width="11" height="11" rx="1.5" />
  </Svg>
)
export const IconEye = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12s-3.5 6.5-9.5 6.5S2.5 12 2.5 12z" />
    <circle cx="12" cy="12" r="3" />
  </Svg>
)

export const IconEyeOff = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M4 4l16 16" />
    <path d="M10.3 5.8A10 10 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-2.8 3.6" />
    <path d="M6.4 6.4A15.5 15.5 0 0 0 2.5 12s3.5 6.5 9.5 6.5a9.6 9.6 0 0 0 4.1-.9" />
    <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
  </Svg>
)

export const IconArrowLeft = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M19 12H5M11 6l-6 6 6 6" />
  </Svg>
)

export const IconArrowRight = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </Svg>
)

export const IconReload = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M21 12a9 9 0 1 1-2.64-6.36M21 3v5h-5" />
  </Svg>
)

/** A permission the browser holds back — the file-access notice */
export const IconLock = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <rect x="4" y="10.5" width="16" height="10" rx="2" />
    <path d="M8 10.5V7a4 4 0 0 1 8 0v3.5" />
  </Svg>
)

export const IconExternal = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M14 4h6v6M20 4l-9 9M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4" />
  </Svg>
)

/** A file carried by the document (attachments) — a plain paperclip, tilted
 *  the way the object is usually drawn */
export const IconPaperclip = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M16 7.5v8a4 4 0 0 1-8 0V6.5a2.5 2.5 0 0 1 5 0v8.5a1 1 0 0 1-2 0V8" transform="rotate(30 12 12)" />
  </Svg>
)

export const IconRotateCw = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M21 12a9 9 0 1 1-2.64-6.36M21 3v5h-5" />
  </Svg>
)

export const IconRotateCcw = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M3 12a9 9 0 1 0 2.64-6.36M3 3v5h5" />
  </Svg>
)

export const IconUndo = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M9 14L4 9l5-5" />
    <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
  </Svg>
)

export const IconRedo = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M15 14l5-5-5-5" />
    <path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />
  </Svg>
)

export const IconSpread = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <rect x="3" y="4" width="8" height="16" rx="1" />
    <rect x="13" y="4" width="8" height="16" rx="1" />
  </Svg>
)

/** «Bla side for side»: one page on its own, turned to either side */
export const IconPaged = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <rect x="7.5" y="3.5" width="9" height="17" rx="1" />
    <path d="M4.5 9.5 2 12l2.5 2.5M19.5 9.5 22 12l-2.5 2.5" />
  </Svg>
)

/** The spread's cover sub-option: page 1 alone on its own row, pairs below. */
export const IconCoverPage = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <rect x="8" y="2.5" width="8" height="8.5" rx="1" />
    <rect x="3" y="14" width="8" height="8" rx="1" />
    <rect x="13" y="14" width="8" height="8" rx="1" />
  </Svg>
)

/** The «Visning» menu: a page inside a frame — how the document is laid out in
 *  the window, as opposed to the gear's technical settings. */
export const IconView = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <rect x="2.5" y="4" width="19" height="16" rx="2" />
    <rect x="8.5" y="7.5" width="7" height="9" rx="0.8" />
  </Svg>
)

/** Split view: one frame divided into two reading columns */
export const IconSplit = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <rect x="2.5" y="4" width="19" height="16" rx="2" />
    {/* Dead centre of the frame (2.5 + 19/2), not off to one side: the two
        columns are equals, and the icon is the first place that is claimed. */}
    <path d="M12 4v16" />
  </Svg>
)

/** «Bytt plass»: two opposing arrows — the split's columns trading sides */
export const IconSwapPanes = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M16.5 6.5 20 10l-3.5 3.5" />
    <path d="M20 10H9" />
    <path d="M7.5 10.5 4 14l3.5 3.5" />
    <path d="M4 14h11" />
  </Svg>
)

/** Two chain links — the split columns scroll together (issue #221) */
export const IconScrollLock = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
    <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
  </Svg>
)

/** The user guide: a question mark in a ring */
/** A gift: what a version brought */
export const IconNews = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M4 11.5h16V20H4zM3 7.5h18v4H3zM12 7.5V20" />
    <path d="M12 7.5C10.5 4 6.5 3.6 6.5 5.8c0 1.2 1.6 1.7 5.5 1.7 3.9 0 5.5-.5 5.5-1.7C17.5 3.6 13.5 4 12 7.5" />
  </Svg>
)

export const IconHelp = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M9.4 9.3a2.7 2.7 0 1 1 4 2.4c-.9.5-1.4 1-1.4 2M12 16.9h.01" />
  </Svg>
)

/** Counter-clockwise arrow with a tick start — "back to how it shipped" */
export const IconKeyboard = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <rect x="2" y="6" width="20" height="12" rx="2" />
    <path d="M6 10h.01M9.5 10h.01M13 10h.01M16.5 10h.01M7.5 14h9" />
  </Svg>
)

export const IconReset = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="M3.5 12a8.5 8.5 0 1 0 2.49-6.01M3.5 4.5V10h5.5" />
    <path d="M12 8.5V12l2.5 1.6" />
  </Svg>
)

// The full-colour app mark: the scroll from scripts/icon.svg. This is a fixed
// brand icon (same in every theme), not a line icon — it does not use currentColor.
export const AppMark = ({
  size,
  className
}: {
  size?: number
  className?: string
}): React.JSX.Element => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 53.51 53.53"
    className={className}
    role="img"
    aria-label="PDF Scholar"
    fill="currentColor"
  >
    {/* Transparent-"S" badge: the disc is currentColor; the "S" is a hole, so
        the page background shows through and the mark matches any theme without
        a cream fill fighting the grey UI. Colour comes from CSS `color`
        (.welcome-mark → --wc-logo). Mirrors s-logo-ubakgrunn-*.svg. The full
        solid badge (dark disc + cream S) lives in scripts/icon.svg and drives
        every shipped raster icon. */}
    <path d="M7.86,42.75s.06.07.08.09v-.02s-.06-.05-.08-.07Z" />
    <path d="M2.03,27.69c-.03-.66-.03-1.32,0-1.97-.05.66-.05,1.31,0,1.97Z" />
    <path d="M8.7,43.67l-.03-.03s-.04-.02-.05-.03c.03.03.06.07.09.08t-.01-.02Z" />
    <path d="M53.49,25.53c-.19-4.08-1.29-7.91-3.09-11.29-.01-.02-.02-.03-.03-.04C45.66,5.37,36.17-.46,25.52.03,17.15.42,9.84,4.64,5.21,10.92,1.71,15.69-.26,21.63.03,28c.68,14.73,13.22,26.18,27.96,25.5,1.72-.08,3.38-.32,4.99-.7,8.83-2.11,15.9-8.58,18.93-16.92,1.17-3.22,1.74-6.71,1.58-10.35ZM36.24,40.15c-3.58,15.65-28.52,8.6-24.51-5.74,1.62-5.79,4.9,4.62,9.69,3.47,4.91-1.17,5.41-6.52,1.62-10.43-4.73-4.88-20.41-2.03-14.34,16.22l-.03-.03-.18-.18c-3.77-4.12-6.18-9.55-6.46-15.56v-.21c-.05-.66-.05-1.31,0-1.97h0C2.48,15.44,9.27,6.6,18.7,3.35c-8.47,6.99-4.45,15.8,3.44,20.01,6.53,3.49,16.44,6.59,14.1,16.79ZM45.82,42.54c.92-2.23,3.29-8.39-1.35-15.03-4.92-7.04-20.52-9.63-23.46-13.44-4.78-6.19,1.37-11.76,6.48-11.45,7.14.43,8.55,6.65,3.22,7.37-3.98.55-1.86,7.09,3.55,5.66,3.71-.98,4.41-4.34,4.51-5.16.21-1.8.18-4.08-2.28-6.48.01,0,.02.01.02.01,8.43,3.63,14.53,11.84,14.98,21.61.29,6.38-1.87,12.34-5.67,16.91Z" />
  </svg>
)

export const IconChevronRight = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="m9 6 6 6-6 6" />
  </Svg>
)

export const IconCheck = (p: IconProps): React.JSX.Element => (
  <Svg {...p}>
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  </Svg>
)
