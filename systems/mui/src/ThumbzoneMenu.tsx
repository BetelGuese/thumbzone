import { useImperativeHandle, useMemo, useRef, useState } from 'react'
import type { Ref } from 'react'
import Box from '@mui/material/Box'
import Drawer from '@mui/material/Drawer'
import Fab from '@mui/material/Fab'
import List from '@mui/material/List'
import ListItem from '@mui/material/ListItem'
import ListItemButton from '@mui/material/ListItemButton'
import ListItemText from '@mui/material/ListItemText'
import type { PaperProps } from '@mui/material/Paper'
import SvgIcon from '@mui/material/SvgIcon'
import { ThemeProvider, alpha, useTheme } from '@mui/material/styles'
import { DESKTOP_BREAKPOINT, MAX_TRIGGER_BOTTOM_GAP, MIN_HIT_TARGET } from '../../../core/index.js'
import type { ContractAttributes } from '../../contract'
import { FAB_SIZE_PX, REDUCED_MOTION_RESET, SHEET_MAX_BLOCK_SIZE, extendThemeForThumbzone, sheetCornerRadius, sheetMotion } from './theme'
import type { ThumbzoneHandle } from './thumbzone'
import { useThumbzone } from './useThumbzone'

/** Target of the trigger's `aria-controls`, and the sheet's own `id`. */
const SHEET_ID = 'tz-mui-sheet'

/**
 * The sheet: MUI's `Drawer`, but its **docked** variant rather than the
 * temporary one, because the pattern and MUI's `Modal` cannot both own the
 * sheet.
 *
 * A temporary `Drawer` is a `Modal` wrapping a `Slide`, and each of those
 * takes something the contract requires the pattern to hold:
 *
 * - `Slide` writes the sheet's `transform` and its transition inline, for the
 *   duration of the animation only. The contract wants the travel *declared*
 *   as a CSS transition on `transform` — readable while the sheet is closed —
 *   and wants the inline `transform` free for a drag to track the finger with.
 * - `Modal` marks its container's other children `aria-hidden` while open.
 *   That would include the trigger, which has to stay a live, named control
 *   with a readable `aria-expanded` throughout — tapping it is a close path.
 * - Even with `keepMounted`, a closed `Modal` (and `Slide`'s own exited state)
 *   resolves to `visibility: hidden`, which already removes the sheet from the
 *   tab order and the accessibility tree. The contract deliberately keeps a
 *   closed sheet rendered so that `inert` is what does that, and so the open
 *   transition has something to animate.
 *
 * The docked variant renders the same `MuiDrawer-paper` in place, with no
 * portal, no `Modal` and no `Slide` — so the sheet is always in the DOM, its
 * transform is the port's, and `inert` is load-bearing. The portal was never
 * what put the sheet outside `[data-tz-app]` anyway: the island renders as a
 * sibling of it, exactly as vanilla's markup authors the sheet as a sibling of
 * `<main>`.
 */
const sheetSlotProps: PaperProps & ContractAttributes = {
  id: SHEET_ID,
  role: 'dialog',
  'aria-modal': true,
  // The dialog names itself in the port's own words, as the contract asks; the
  // trigger's name below is separate and stays put in both states.
  'aria-label': 'Site navigation',
  // Authored closed and inert, and rendered either way: this is also what a
  // reader gets before hydration, or with the bundle blocked entirely.
  inert: true,
  // Focusable only as the fallback a menu with nothing focusable in it needs,
  // and never a stop in the tab sequence. Authored rather than left to the
  // behaviour so that the served markup already matches what React renders —
  // MUI authors the same tabIndex on its temporary drawer's paper.
  tabIndex: -1,
  // The state attributes above are the pattern's from load onward, and by the
  // time this island hydrates the sheet may well have been opened already. React
  // would report that as a hydration mismatch on attributes it does not in fact
  // own; this says so, for this element only.
  suppressHydrationWarning: true,
  'data-tz-sheet': '',
  'data-tz-open': 'false',
  sx: (theme) => ({
    display: 'flex',
    flexDirection: 'column',
    maxBlockSize: SHEET_MAX_BLOCK_SIZE,
    // `MuiDrawer-paper` scrolls its own overflow. Here the menu does instead,
    // so that a menu taller than the sheet keeps scrolling by touch while the
    // sheet's own chrome stays a drag surface.
    overflow: 'hidden',
    // Reserves the trigger's own vertical footprint — its fixed size plus the
    // same spacing token that places it above the viewport's bottom edge (see
    // the Fab's own `bottom` below) — so the menu's last row never ends up
    // underneath it. The safe-area inset is added on top rather than folded
    // into the Fab's own (ceiling-clamped) offset: this only has to be at
    // least as large as the Fab's real clearance, and adding the inset
    // outright can only make that truer, never fall short of it.
    paddingBlockEnd: `calc(${FAB_SIZE_PX}px + ${theme.spacing(2)} + env(safe-area-inset-bottom, 0px))`,
    // A third artefact of the docked variant, and the one this port had been
    // living with rather than answering: MuiDrawer-paper is square, so this
    // sheet met the viewport's bottom edge with four square corners while
    // every other port rounded the two at the top. That was a divergence, not
    // a decision — nothing here had ever stated it — so it is corrected here
    // rather than preserved.
    //
    // The length comes from the theme (see `sheetCornerRadius`), not from a
    // literal here. Both pairs are declared and both are pinned, for the
    // reason the reference port states in full: an ordinary
    // `* { border-radius: 0 }` on the host page reaches this element, and a
    // value the port never states is one it cannot defend.
    borderStartStartRadius: `${sheetCornerRadius(theme)} !important`,
    borderStartEndRadius: `${sheetCornerRadius(theme)} !important`,
    borderEndStartRadius: '0 !important',
    borderEndEndRadius: '0 !important',
    // Two artefacts of the docked variant, both of which assume a drawer sitting
    // against page content rather than floating over a scrim: elevation is
    // forced to 0, and the edge facing the content gets a divider hairline. The
    // elevation the temporary variant defaults to is the right one here, and
    // the hairline reads as a stray line above a floating sheet.
    boxShadow: theme.shadows[16],
    borderBlockStart: 'none',
    // Static and explicit, not inherited: an ancestor's touch-action does not
    // change this element's own computed value, which is what a test reads and
    // what a pan starting here is arbitrated against. pinch-zoom rather than
    // none so a pinch that lands here still zooms the page (WCAG 1.4.4) —
    // panning is what has to stay ours.
    touchAction: 'pinch-zoom',
    transform: 'translateY(100%)',
    transition: theme.transitions.create('transform', sheetMotion(theme)),
    '&[data-tz-open="true"]': { transform: 'none' },
    // A drag is direct manipulation: the sheet has to sit under the finger,
    // not chase it a transition-duration behind.
    '&[data-tz-dragging="true"]': { transition: 'none' },
    [theme.breakpoints.up(DESKTOP_BREAKPOINT)]: { display: 'none' },
    '@media (prefers-reduced-motion: reduce)': {
      // No travel at all under the preference — the sheet stays where it rests
      // and only its opacity changes, instantly.
      ...REDUCED_MOTION_RESET,
      transform: 'none',
      opacity: 0,
      pointerEvents: 'none',
      '&[data-tz-open="true"]': { opacity: 1, pointerEvents: 'auto' },
    },
  }),
}

/**
 * Whether the menu already stands reordered in the DOM, exactly reversed against
 * `items`.
 *
 * The pattern owns the menu's order, and on a server-rendered page it takes it
 * before this component renders on the client at all: the page wires the
 * behaviour during load, so the thumb-first reorder is already in the served DOM
 * by the time React comes to hydrate it. Rendering the authored order into that
 * would leave React holding every item's label against the wrong node — its own
 * idea of which `<span>` says "Home" would be off by the length of the list — and
 * while nothing re-renders these items today, a component that quietly disagrees
 * with the DOM about which node is which is a trap rather than a steady state.
 *
 * So the render asks. One boolean, read once, and only trusted when the answer is
 * unambiguous: an exact reversal of the items this render was given. Anything else
 * — a menu that opted out, a consumer's own order, markup this component did not
 * produce, or a client render with no server markup to look at — reads as false
 * and renders the authored order, which is also what the server renders.
 *
 * (A client-only render has no DOM to consult and initialises from an effect
 * instead, so the reorder lands after the commit. React's idea of the order is
 * then the authored one for the rest of the tree's life. That is the pattern
 * owning the DOM, which is the arrangement everywhere else too, and no hydration
 * is involved for it to break.)
 */
function menuIsReversed(items: string[]): boolean {
  if (typeof document === 'undefined') return false
  const menu = document.querySelector('[data-tz-menu]')
  if (!menu) return false
  const rendered = Array.from(menu.querySelectorAll('a')).map((link) => link.textContent?.trim())
  if (rendered.length !== items.length) return false
  return items.every((item, index) => rendered[items.length - 1 - index] === item)
}

/**
 * The pattern's markup, in Material UI's components, wired to its behaviour.
 *
 * Attributes are authored explicitly rather than derived from styling hooks:
 * Emotion generates the class names, so nothing the contract is expressed in
 * can ride on them. Everything in the JSX renders the sheet's **closed** state
 * — which is also what a reader gets before hydration — and the behaviour takes
 * those same attributes over from there.
 */
export default function ThumbzoneMenu({
  items,
  ref,
}: {
  /** The menu's items, authored most-used-first. */
  items: string[]
  /**
   * Receives the sheet's `open`, `close` and `destroy`.
   *
   * The pattern is driven from the DOM — a tap, a swipe, a key — so nothing here
   * needs this; it is for the application around it, which may have its own
   * reason to open or dismiss the menu and no element of the pattern's to
   * dispatch through.
   */
  ref?: Ref<ThumbzoneHandle>
}) {
  const trigger = useRef<HTMLButtonElement>(null)
  const sheet = useRef<HTMLDivElement>(null)
  const scrim = useRef<HTMLDivElement>(null)
  const menu = useRef<HTMLUListElement>(null)

  const thumbzone = useThumbzone({ trigger, sheet, scrim, menu })
  useImperativeHandle(ref, () => thumbzone, [thumbzone])

  // The application's own theme, extended rather than replaced — see
  // `extendThemeForThumbzone`. `useTheme()` answers with MUI's defaults where an
  // application provides no theme at all, so there is one code path rather than a
  // themed one and an unthemed one.
  const outerTheme = useTheme()
  const theme = useMemo(() => extendThemeForThumbzone(outerTheme), [outerTheme])

  // Read once, on the first render, because that is the render that has to agree
  // with what is already on the page. Recomputing it later would let a re-render
  // reorder the DOM back to whatever the DOM happened to say at that moment —
  // React writing the pattern's order, which is the wrong way round. The
  // direction is captured rather than the list itself, so a consumer who does
  // change `items` still gets all of the current items, thumb-first.
  const [reversed] = useState(() => menuIsReversed(items))
  const order = reversed ? [...items].reverse() : items

  return (
    <ThemeProvider theme={theme}>
      {/* MUI's `Backdrop` fades through `Fade`, which writes its opacity
          inline from a React prop. The pattern's scrim is driven by
          `data-tz-open` on the element itself, so it is built from `Box` and
          MUI's own backdrop colour instead of fighting that. */}
      <Box
        ref={scrim}
        suppressHydrationWarning
        data-tz-scrim=""
        data-tz-open="false"
        sx={(theme) => ({
          position: 'fixed',
          inset: 0,
          // One step under the drawer level MUI gives the paper, so the scrim
          // covers the page and nothing else.
          zIndex: theme.zIndex.drawer - 1,
          bgcolor: alpha(theme.palette.common.black, 0.5),
          opacity: 0,
          pointerEvents: 'none',
          // The scrim scrolls nothing of its own but sits over a page that
          // does, and pointer-events alone does not stop a touch pan reaching
          // it. pinch-zoom, never none: this covers the whole viewport while
          // open, so blocking zoom here is a screen-wide regression
          // (WCAG 1.4.4).
          touchAction: 'pinch-zoom',
          transition: theme.transitions.create('opacity', sheetMotion(theme)),
          '&[data-tz-open="true"]': { opacity: 1, pointerEvents: 'auto' },
          [theme.breakpoints.up(DESKTOP_BREAKPOINT)]: { display: 'none' },
          '@media (prefers-reduced-motion: reduce)': REDUCED_MOTION_RESET,
        })}
      />

      <Drawer variant="permanent" anchor="bottom" slotProps={{ paper: { ...sheetSlotProps, ref: sheet } }}>
        {/* A sibling of the menu and authored above it: the menu owns the
            sheet's scrolling, so this is the one place a dismiss drag can
            start. aria-hidden because it says nothing the dialog's own name
            has not already said. */}
        <Box
          data-tz-handle=""
          aria-hidden="true"
          sx={{
            flex: '0 0 auto',
            display: 'grid',
            placeItems: 'center',
            // The whole drag target clears the pattern's minimum, not just the
            // pill drawn inside it.
            blockSize: `${MIN_HIT_TARGET}px`,
            boxSizing: 'border-box',
            cursor: 'grab',
            touchAction: 'pinch-zoom',
            '[data-tz-dragging="true"] &': { cursor: 'grabbing' },
          }}
        >
          <Box
            sx={(theme) => ({
              inlineSize: theme.spacing(5),
              blockSize: theme.spacing(0.5),
              borderRadius: '999px',
              // text.secondary rather than a dimmed text.primary: it clears
              // WCAG 1.4.11's 3:1 floor for a non-text control against the
              // paper behind it without a hand-picked opacity.
              bgcolor: 'text.secondary',
            })}
          />
        </Box>

        <List
          ref={menu}
          // The order opt-out the pattern honours is read from this element's
          // own attributes rather than passed as a prop, so a consumer who sets
          // it before the island hydrates has not created a mismatch for React
          // to report. This covers the `<ul>`'s own attributes and nothing
          // below it — React consults the flag on the fiber a mismatch is found
          // at, so the reordered items each carry their own (see ListItemText).
          suppressHydrationWarning
          data-tz-menu=""
          sx={{
            flex: '1 1 auto',
            // Without this a flex child's automatic minimum is its content's
            // height, so a long menu would push the sheet past its own
            // max-block-size instead of scrolling inside it.
            minBlockSize: 0,
            overflowY: 'auto',
            // Unconditional, unlike every other surface here: this region must
            // stay pannable by touch at every scroll position and on every
            // engine. A value that changed with scrollTop is what deadlocks —
            // it blocks the very scroll that would move scrollTop off zero.
            touchAction: 'pan-y pinch-zoom',
            // Keeps a scroll that reaches the boundary from chaining into the
            // page behind the sheet on iOS.
            overscrollBehavior: 'contain',
          }}
        >
          {order.map((item) => (
            <ListItem key={item} disablePadding>
              <ListItemButton
                component="a"
                href="#"
                sx={{ minBlockSize: `${MIN_HIT_TARGET}px` }}
              >
                {/* The last resort of the three things that keep the pattern's
                    order and React's hydration out of each other's way, and the
                    one that does the least.

                    Reordering the items moves the text inside each `<span>`
                    without moving any element type React expects, so hydrating
                    over a reordered menu reports exactly one kind of mismatch:
                    text. Left unannounced that is a *thrown* mismatch rather than
                    a warning — React discards the whole tree and re-renders it,
                    replacing nodes the page has already wired — and the flag has
                    to sit on the fiber whose `children` is the string that moved.
                    React consults it there and nowhere else: the `<ul>` is
                    several levels up and annotating it does nothing, while
                    `ListItemText` renders its primary text as the children of a
                    `Typography` (`component: 'span'`), which is what the
                    `primary` slot reaches.

                    What it is *not* is a licence to disagree with the DOM. On its
                    own it suppresses the report and leaves React binding every
                    label to the wrong node, which is silent rather than safe —
                    so `menuIsReversed` above is what actually resolves the
                    ordinary case, by rendering the order the DOM already has. And
                    it says nothing about the items having *moved*: React's
                    hydration holds a pointer into that sibling list across the
                    tasks it yields between, so a reorder arriving mid-hydration
                    still leaves it short of nodes, and nothing can annotate that
                    — which is why a page that wires the pattern early publishes a
                    readiness hook and waits on it before reordering again.

                    That leaves this covering only what the other two cannot: a
                    served menu whose order is neither the authored one nor an
                    exact reversal of it, so the render falls back to the authored
                    order and some text genuinely differs. Suppressed, because the
                    order was never React's to arbitrate. */}
                <ListItemText primary={item} slotProps={{ primary: { suppressHydrationWarning: true } }} />
              </ListItemButton>
            </ListItem>
          ))}
        </List>
      </Drawer>

      {/* A Fab is a real <button>, which the trigger has to be. Its name is
          the port's own and describes the menu rather than the state:
          aria-expanded reports open or closed, so a name that changed with it
          would say the same thing twice. */}
      <Fab
        ref={trigger}
        suppressHydrationWarning
        data-tz-trigger=""
        color="primary"
        aria-label="Browse menu"
        aria-expanded={false}
        aria-controls={SHEET_ID}
        // On the `!important` suffixes throughout the geometry below: this
        // pattern gets dropped into pages whose stylesheet it never sees, and
        // that stylesheet does not have to be hostile to break it. A plain
        // `:focus-visible { border-radius: 2px }` — an ordinary thing for a
        // site to write — ties with the class Emotion generates here and wins
        // on source order, squaring the Fab. It shows up the moment the sheet
        // closes, because that is when the pattern hands focus back to the
        // trigger. Specificity is not an answer: a host can always write a
        // heavier selector. The surface is left overridable on purpose; only
        // what the contract owns is pinned. `e2e/host-cascade.spec.ts` holds
        // this.
        sx={(theme) => ({
          position: 'fixed !important',
          left: '50% !important',
          // Placed on MUI's spacing scale, then clamped by the pattern's own
          // ceiling on how far a thumb-reachable trigger may sit from the
          // bottom edge — so neither a larger spacing token nor a tall
          // home-indicator inset can quietly push it out of the thumb zone.
          bottom: `min(calc(${theme.spacing(2)} + env(safe-area-inset-bottom, 0px)), ${MAX_TRIGGER_BOTTOM_GAP}px) !important`,
          // MUI's Fab is already 56px square, comfortably past the floor. The
          // floor is still declared from the constant, so a change to MUI's
          // own sizing cannot drop the trigger under it unnoticed.
          minInlineSize: `${MIN_HIT_TARGET}px !important`,
          minBlockSize: `${MIN_HIT_TARGET}px !important`,
          // Restates the Fab's own radius rather than reading a token, because
          // MUI publishes none for it — the value lives in the Fab's styles as
          // a literal. It has to be restated here to be pinned at all: a
          // declaration this component never makes is one it cannot defend.
          borderRadius: '50% !important',
          // Above the sheet, not at MUI's fab level below it: tapping the
          // trigger while the sheet is up is a close path, so it has to stay
          // hit-testable over it.
          zIndex: theme.zIndex.drawer + 1,
          // The trigger scrolls nothing, so this can be static: without it a
          // real swipe-to-open is read as an attempt to pan the page and the
          // pointer stream is cancelled before the gesture completes.
          touchAction: 'pinch-zoom',
          translate: '-50% !important',
          // Composed, not replaced: a bare `transform` declaration would drop
          // the Fab's own colour and elevation transitions, since one element
          // has a single transition list. MUI's half keeps its tokens.
          transition: [
            theme.transitions.create(['background-color', 'box-shadow', 'border-color'], {
              duration: theme.transitions.duration.short,
            }),
            theme.transitions.create('transform', sheetMotion(theme)),
          ].join(', '),
          '&[data-tz-tucked="true"]': {
            transform: `translateY(calc(100% + ${theme.spacing(4)} + env(safe-area-inset-bottom, 0px)))`,
          },
          [theme.breakpoints.up(DESKTOP_BREAKPOINT)]: { display: 'none' },
          '@media (prefers-reduced-motion: reduce)': REDUCED_MOTION_RESET,
        })}
      >
        {/* The Material "menu" glyph, drawn with SvgIcon rather than pulled
            from @mui/icons-material, which this project does not depend on. */}
        <SvgIcon>
          <path d="M3 18h18v-2H3v2zm0-5h18v-2H3v2zm0-7v2h18V6H3z" />
        </SvgIcon>
      </Fab>
    </ThemeProvider>
  )
}
