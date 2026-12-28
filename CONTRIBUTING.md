# Contributing

Thanks for considering a contribution. This project has one job: prove that a
bottom-centre menu trigger is reachable, accessible and portable across every
major design system. Contributions are judged against that.

## Repository layout

```
core/               everything no design system gets to decide. Imports no
                    framework and no design system, anywhere.
  index.js          the maths, the tuned constants and the focusable
                    selector — touches no DOM, so it unit-tests without a
                    browser, which is what keeps it separate
  behaviour.js      the shared behaviour: lifecycle, focus trap, reorder,
  gestures.js       pointer state machine and scroll-aware tucking. These
  scroll.js         touch the DOM; a port drives them rather than porting them
shared/             the wiring between a port's markup and core/'s behaviour:
                    validation, and the initialiser a port publishes
  react/            the same for a port on React, plus the ownership registry
                    a late mount needs, the hook and the mount latch
systems/            one directory per design system
  vanilla/          the reference implementation — no dependencies
e2e/                Playwright specs, including the conformance suite
site/               the Astro showcase and the standalone demo routes
```

`systems/vanilla` is **normative**. Every other system is a port of it and must
behave identically where behaviour is observable. If you find the two
disagreeing, the vanilla implementation is right and the port is wrong.

## Adding a design system

1. Create `systems/<name>/`.
2. Add a standalone demo route under `site/src/pages/demo/<name>.astro`.
3. Register it in `systems/registry.ts`.
4. Run the conformance suite. It is parameterised over the registry, so your
   system is picked up automatically — no new test file needed.

A port is complete when the conformance suite passes against it on both device
projects and the accessibility gate reports zero violations. Use the target
system's own components and design tokens: the result should look native to
that system, not like a foreign widget dropped into it.

### What you inherit, and what you write

Import `createThumbzoneBehaviour` from `core/behaviour.js` and it wires itself
over your markup. You do **not** write a focus trap, an Escape handler, the
`inert` sequence, the thumb-first reorder, drag-to-dismiss, swipe-to-open, the
scroll-aware tucking, or the teardown that restores the DOM the markup
authored. Reimplementing any of them is how a port drifts.

```js
import { createThumbzoneBehaviour } from '../../../core/behaviour.js'

const behaviour = createThumbzoneBehaviour({ trigger, sheet, scrim, menu, inertRoot })
// → { open, close, destroy }
```

Calling it directly is what `systems/vanilla` does, and a new port should not.
It goes through a shared adapter instead — which one, and why there are two, is
the subject of "Which shared adapter your port builds on" below. The five
elements are a precondition, and the adapter validates them for you and fails
with a message naming what was missing; the framework-free one takes your rule
for what counts as an element you can wire, and nothing else.

The adapter also settles `destroy()`, which is not idempotent — it undoes
init-time DOM mutations, and undoing one twice puts them back. A handle with two
owners (a component's unmount and the published test hook, say) has to be
latched against that, and the React adapter latches it, because its adoption
design is what creates the second owner. A framework-free port has one owner and
is deliberately left un-latched, so a second `destroy()` there is a caller's
error rather than a case the shared code absorbs on its behalf.

What is yours to write: the markup, built from your system's own components;
the styling, tokens and motion; the framework binding, unless your system is on
React, where `shared/react/useThumbzone.ts` already is it; the hydration
strategy, including `__thumbzoneReady`; and anything your system's own rendering
leaves in the markup before the pattern reads it — hoisting Emotion's
server-rendered `<style>` elements out of the menu is the worked example, and
`shared/react/hoist-emotion.ts` means you import that one rather than write it.

### Expect to reach past your system's drawer component

Five ports built on a system that ships a drawer of its own have had to, for
the same structural reason each time, so a porter may as well know it before
starting rather than halfway through.

Material UI's temporary `Drawer` could not work: `Slide` writes the transform
imperatively and occupies the inline style the drag needs, and `Modal` sets
`aria-hidden` on its siblings — *including the trigger*, which has to stay
reachable, because tapping it is one of the close paths. The port uses
`variant="permanent"`, the only entry point to a drawer `Paper` with neither.

shadcn/ui's `Drawer` is Vaul, and the outcome was the same for a different
reason. The convergence deserves stating first, because it is the strongest
independent evidence this pattern has: Vaul arrives at the same 0.25 dismiss
ratio, the same `cubic-bezier(0.32, 0.72, 0, 1)` release curve, ships
handle-only dragging as a first-class prop, and carries an attribute
(`data-vaul-no-drag`) for the regions a drag must not begin in. Two
implementations reached those four decisions without consulting each other,
which says more for them than either could say alone. The divergence is a
single constant: Vaul flings at 0.4 where this contract's threshold is 0.5,
hard-coded with no way to configure it.

That constant is why this port drives `core/behaviour.js` rather than Vaul's
gesture engine — and it is worth being exact about what conformance would have
done about it, which is nothing. The suite asserts that a fast downward fling
dismisses the sheet; it does not assert the velocity at which one starts to,
and it has no way to ask whether a port's release went through the shared maths
at all rather than through a threshold of its own. The lower bound is pinned in
`core/test/logic.test.js`, against the maths, with no browser involved. Pinning
it at the port level was attempted and dropped: synthetic pointer input cannot
be paced finely enough to land inside a 0.4–0.5 window — a run targeting
0.3 px/ms measured between 0.19 and 0.28 px/ms across instances, a spread wider
than the window it needed to sit in. So a Vaul-based port would have passed
every assertion here while running a retuned feel, and `core/` is the only
thing standing in its way.

Bootstrap 5's `Offcanvas` is the third case, and it fails for a different kind
of reason than the two above it. Where MUI's `Drawer`
and Vaul each merely *hold* state — a transform, an ARIA attribute, a
hard-coded constant — Bootstrap's is the first primitive here that actively
*runs*. Opening one constructs a `Backdrop`, activates a `FocusTrap`, calls
`new ScrollBarHelper().hide()` to lock body scroll, sets `aria-modal`, and
binds `keydown.dismiss` for Escape: five responsibilities carried out by code
rather than merely represented in markup.

Four of the five are this pattern's own. The scroll lock is not, and the
difference is worth being exact about, because this document had it wrong until
a later port went looking: **this pattern never locks body scroll.** Nothing in
`core/` or `shared/` writes to `document.body` or `document.documentElement` at
all, and the only reference to either is a read of
`documentElement.scrollHeight` in `core/scroll.js`. The page stays scrollable
behind the scrim, and the scrim's own `touch-action` is what keeps a pan off
it. That makes a primitive's scroll lock worse rather than better as a
conflict: it is not contending for something the pattern holds, it is changing
the document underneath a pattern that decided not to touch it.

Its CSS conflicts just as hard, in three ways worth checking for in any
candidate primitive, not only this one. It is `visibility: hidden` while
closed, made visible only through `.showing`/`.hiding`/`.show` — exactly what
disqualified MUI's `Modal`, for the same reason: a hidden element makes
`inert` decorative, since the element was already unreachable, and leaves the
transition into view with nothing to animate from. It sizes itself in `vh` —
`30vh` for the panel, `100vh` for the backdrop — against a pattern that
forbids the unit outright, because iOS Safari's collapsing URL bar resolves
it to the expanded viewport height and pushes the sheet under the browser's
own chrome; Bootstrap has no `dvh` anywhere to fall back on. And
`.offcanvas-bottom` sizes that height as a fixed value rather than a
content-driven maximum, so it cannot be raised to fit a longer menu without
also giving up the very thing that makes it fixed.

Overriding all of that while keeping Bootstrap's own class names would be a
costume rather than a port, so the structure here is written by hand and
Bootstrap is left to supply only the vocabulary — colour, radius and border
width, each still read from a `--bs-*` token.

The `vh` guard earlier in this document scans a port's source files, not its
build output, so it catches what a porter writes and not what a porter
imports. This port imports Bootstrap's own stylesheet for that vocabulary, and
the stylesheet carries its own `vh` sizing straight through into the built
bundle regardless — four declarations reach it, none of them written by this
port: `--bs-offcanvas-height: 30vh`, `height: 100vh`, `min-height: 100vh`, and
`max-height: var(--bs-scroll-height, 75vh)`. All four are inert here, because
this port uses none of the classes that would apply them — no `.offcanvas`, no
`.vh-100`, no `.min-vh-100` — but the guard has no way to see that, and this is
the first port where the gap between what it scans and what ships is real
rather than hypothetical. That is a known limit of reading source rather than
a defect in the guard: the check that would close it reads the built CSS
instead, which is what verifying this port did by hand.

Chakra UI's `Drawer` is the fourth, and it is the one that could have been
talked round. It wraps Ark UI's `Dialog`, and every lifecycle responsibility it
takes on — the focus trap, Escape, the scroll lock, dismissal on an outside
press, hiding the content below — is a configurable flag rather than a fixed
behaviour, so disarming it was available in a way it never was for MUI's
`Modal`. It fails on markup instead. A closed `Dialog` server-renders no
content at all, and `unmountOnExit` left at its mounted default changes nothing
on the server: not hidden content, absent content. Against absent markup the
thumb-first reorder has nothing to reorder before hydration and the open
transition has nothing to move. `systems/chakra/src/ThumbzoneMenu.tsx` carries
the measurement.

Mantine's `Drawer` is the fifth, and its reason is one the four above do not
cover: a primitive that *offers* to keep a closed panel mounted and still
cannot be used. It offers twice, and loses both. Its default keep-mounted mode
server-renders nothing at all — the closed output is byte-identical to the same
drawer never asked to stay mounted, 1132 bytes around an empty
`mantine-Drawer-root` with no menu anchor in it, against an open render's 5190
bytes and five — and on the client it writes `display: none !important` inline
on the drawer's own inner element, the sheet's parent: an element the port does
not author, carrying a declaration author CSS cannot outrank. The other mode,
`keepMountedMode: 'display-none'`, does render the sheet, carrying the one
declaration `systems/registry.ts` forbids by name.
`systems/mantine/src/thumbzone.ts` records both in full. Read an offer as a
reason to check rather than a reason to relax: MUI's `Modal` takes a
`keepMounted` prop too, and a kept-mounted closed `Modal` resolves to
`visibility: hidden`.

Measure a portalled primitive with its portal turned off, or the measurement
tells you nothing about the closed state: at Mantine's default this `Drawer`
server-renders no drawer in *any* mode, open included, because a portal has no
DOM to reach on the server. Both figures above are from a render with the
portal disabled, which is the only configuration in which the closed state is
even a question.

Five systems, five primitives, five different reasons, one outcome. The lesson
worth carrying to the next one: **check a candidate primitive's closed state
before its open one.** Four of the five are disqualified by their closed state
on its own — `visibility: hidden` for MUI's `Modal` and Bootstrap's
`Offcanvas`, absent markup for Chakra's `Dialog`, and one of each for Mantine's
`Drawer`, one per keep-mounted mode. Several of them fail open as well, for
reasons of their own, as the cases above set out: MUI's `Modal` marks the
trigger `aria-hidden` and `Slide` occupies the inline transform, Bootstrap's
`Offcanvas` builds a backdrop and runs a focus trap, Mantine's `Drawer` locks
body scroll. The claim is not that the open state is clean — it is that the
closed state settles the question *before* a day has gone into configuring the
open one, and it is the state nobody thinks to inspect. The fifth, shadcn/ui's
Vaul, is the case neither state would have shown: a hard-coded constant, found
by reading the source.

The pattern is not being awkward. A design system's drawer owns open/close,
focus management and motion; this pattern already owns those, and two owners of
one lifecycle is not a thing that can be made to work. Take the system's
surface, its tokens and its components, and let `core/behaviour.js` drive.
**Reaching past the drawer primitive is the expected shape of a port, not a
sign that one has failed.**

### A utility-first system can say almost all of this

The Tailwind CSS port is the first here written in utility classes rather than
components, so it is the first that could answer whether this contract is
expressible in utilities at all. Nearly. Three requirements were not, and each
needed something that is not a class. This is one framework at one major
version rather than a general result about utility-first systems — but all
three follow from how such a system works rather than from Tailwind's
vocabulary, so expect to meet them again.

- **The breakpoint is not your framework's.** The pattern hides itself above
  `DESKTOP_BREAKPOINT` in `core/index.js`, which is 768. Tailwind states its own
  `md` breakpoint in its theme as 48rem — a different unit, resolved against the
  root font size, and free to move on a major release. The two agree today; a
  port leaning on `md:` would drift silently the moment either constant changed.
  Declare the pattern's own instead — this port writes
  `@custom-variant desktop (@media (min-width: 768px));` in its stylesheet, so
  the utilities using it still read as utilities.
- **A length two elements have to agree on.** The trigger floats above the open
  sheet, and the sheet has to reserve the trigger's own footprint or the menu's
  last row ends up underneath it — one rule on each element, depending on the
  same two lengths. A utility class carries a *value*, not a reference, so it
  cannot say "the same length as that other element's". Nor can you assemble the
  class name from a shared constant: the scanner reads source text, so a name
  built by interpolation never appears in it and nothing is emitted at all.
  Two custom properties on `[data-tz-trigger], [data-tz-sheet]` — the trigger's
  size and its gap from the edge — read from both elements' arbitrary values,
  is the answer.
- **A value that lives in JavaScript.** `MIN_HIT_TARGET` is the handle's height,
  and for the same scanning reason it cannot be a class either. It is an inline
  style. `--tz-trigger-max-bottom-gap` belongs in this category too, not the one
  above it: only the trigger reads it. It restates `MAX_TRIGGER_BOTTOM_GAP` from
  `core/index.js` as a third custom property alongside the two shared ones,
  because a stylesheet cannot import a JavaScript constant any more than it can
  assemble a class name from one.

**The failure mode of an invalid utility is silence.** It emits nothing, the
page still renders, and it renders almost right — a dropped
`env(safe-area-inset-bottom)` or a `touch-action` that never compiled looks
like nothing until the one device that needed it. A port on a utility system
therefore owes itself a read of the built CSS rather than a look at the screen.
This port verified every requirement that lives or dies on a class actually
compiling — a breakpoint, a shared length, a `touch-action` value, a timing
curve — the same way: by locating, in the built CSS, the rule its class should
have produced, rather than trusting that it did. Anchor those reads on
something the build does not rewrite: the pipeline minifies to the shortest
equivalent, so `duration-200` arrives as `.2s` rather than `200ms` and the
`768px` media query as range syntax, and a check pinned to the literal you
authored reports a failure that is only the serialisation.

**Two of this port's rules win on emit order rather than specificity.**
`motion-reduce:` utilities are emitted after their unvariant counterparts at
equal specificity, so `motion-reduce:duration-[1ms]` beats `duration-200` and
`motion-reduce:translate-y-0` beats `translate-y-full` by position alone. A
framework upgrade that reordered them would break reduced motion without failing
to compile. The reduced-motion specs are parameterised per system, so it would
redden loudly rather than ship — which is the reason to know the ordering is
load-bearing, not the reason to leave it unread.

**Physical and logical is where the vocabulary is thinnest.** `inset-x-*`,
`rounded-ss-*`/`rounded-se-*` and `pbe-*` are logical. The sizing utilities have
no logical form at all, so `max-h-`, `min-h-` and `size-` stand in where the
reference stylesheet writes `max-block-size`, `min-block-size` and
`inline-size`/`block-size`.

**Two Tailwind entries in one repository cross-pollinate their utility sets.** A
second Tailwind-based port is the first thing that could discover this, and it
did. Each entry scans the whole repository for candidate class names and
compiles every candidate valid under *its own* theme, regardless of which file
wrote it: shadcn/ui's CSS bundle is 17333 bytes with this port absent and
19756 with it present — a delta of 2423 bytes, all of it rules shadcn has no
element for. The delta is the more durable half of the measurement, not the
endpoints: the Bootstrap port shifted both figures by the same +117 bytes and
left the 2423-byte gap between them alone. That is one later port, not a
rule — re-measure the pair when the next one lands, and treat a moved delta as
a finding rather than a mistake. What does not cross is anything needing a
declaration the other entry lacks — this port's custom `desktop` variant,
shadcn's `@theme` colour tokens. It is inert on two independent grounds: no
element on the other route carries those classes, and the `--tz-*` custom
properties are referenced there but never defined — six references, no
definition, because the definition stays in this port's own
stylesheet. It does not touch the isolation that matters: vanilla and Material
UI import no Tailwind stylesheet at all, so nothing crosses into them. If you
add a second entry for a framework already present, expect the neighbour's
bundle to gain rules, and check that what arrived is unmatchable rather than a
restyle.

**And a utility-first system compiles your comments.** Two comments in this port
abbreviated a class in the bracketed arbitrary-value shorthand — a `pbe-` and a
`bottom-`, each with an ellipsis standing in for the length. The scanner reads
candidate class names out of raw file text and has no concept of a comment, so
both compiled: two real rules whose declared value was the ellipsis itself,
shipped in the built bundle and crossed into shadcn's alongside the rest. Dead,
because nothing carries those classes, but junk in a production build produced
by prose. Both are gone — the comments name the declaration now instead of
abbreviating the class, and no ellipsis-bearing rule survives in any demo
bundle. This and the crossover are the same property seen twice: the scanner
reads text, not code, and does not care which file the text is in or whether a
human would call it a comment. It reads this file too — which is why the
paragraph you are reading names those two classes without their brackets. Write
a class name in a comment either in full or not in brackets at all.

That framing understated it. The hazard is not particular to a utility-first
port at all — **any scanner anywhere in the repository compiles any file in
it**, regardless of which system wrote the file or whether the system doing
the scanning is itself utility-first. The Bootstrap 5 port ships no scanner of
its own and touches no Tailwind class deliberately, and it still grew both
Tailwind bundles: shadcn's from 19639 to 19756 bytes, tailwind's from 18275 to
18392 — +117 either way. Three selectors cross: `.flex-nowrap`, a class its
markup genuinely carries; `.flex-wrap`, from a comment explaining why
Bootstrap's `.nav` needs overriding; and `.border`, from the bare English word
sitting in prose, nowhere near a bracket or a class attribute. All three are
dead where they land — nothing on either Tailwind route carries them — but no
amount of careful writing would have stopped the third one, because `border`
is not a mistake to correct; it is an ordinary English word that also happens
to be a utility name. This cannot be fully avoided. The mitigation is knowing
that a scanner's rules for a file outside its own system are inert, and
checking that they stay that way, rather than trying to write around every
word one might recognise.

### Test hooks the demo route must expose

Three, on `window`. The doc comment on `System.route` in `systems/registry.ts` is
the normative version; this is the summary.

- `__thumbzone` — the live handle. `open()` and `destroy()` have no
  attribute-driven equivalent a test could reach from the DOM.
- `__initThumbzone` — the initialiser itself, so a test can tear an instance down,
  edit the markup it left behind, and re-create an instance over it. This is the
  only way to exercise init-time-only behaviour, the menu reorder included.
- `__thumbzoneReady` — a promise resolving once the instance is wired *and*
  anything that arrives after it has finished with the same markup.
  `Promise.resolve()` if nothing does — and only if nothing does: a hydrating
  port that reaches for it regardless is not caught by the suite in the act,
  since the promise resolves anyway, and the violation it hides resurfaces
  later as an intermittent flake rather than a clean failure. Publish it
  either way, and publish it no later than the document's own `load` event —
  the one `page.goto` resolves on — rather than from inside an async chunk,
  or the suite's wait for it can throw a "must expose" error against a port
  that was only ever late, not missing it.

### A CSS reset can leave your demo route too short to scroll

This symptom points squarely at the wrong place, so it is worth recognising by
shape. The scroll-aware tuck never engages: `data-tz-tucked` is never set, and
the scroll assertions fail against your system while passing against every
other one. It reads as broken tuck logic. It is usually a fixture that cannot
scroll far enough.

The suite scrolls a fixed distance and expects to land mid-document.
`e2e/scroll-and-order.spec.ts` documents the underlying rule in a comment on
the constant: a scroll that lands on the document's actual end trips the
tracker's "always visible at the end" behaviour, which untucks the trigger for
a reason that has nothing to do with the scroll under test. What the shadcn
port added is the name of the thing that causes it. Tailwind's preflight zeroes
the user-agent block margins on ordinary prose, so a demo route authoring the
same 40 paragraphs as the other two systems rendered 456px shorter — leaving
`maxScrollY` at 145 where the reference route's stood at 601 when both were
measured, under the scroll the suite performs. Every scroll landed at the end
of the document, and the first
conformance run produced six failures that all looked like a broken tuck and
were none of them in the pattern.

Bootstrap 5 ships Reboot, a global reset too, which made the same hazard look
likely to recur. It was tested rather than assumed, and the forecast did not
hold: Bootstrap's fixture measures `maxScrollY` of 902 on an iPhone 14 Pro Max
and 803 on a Pixel 7, comfortably clear of the 400px of the suite's largest
fixed-distance scroll. (Its scroll-to-the-end assertions travel
`document.body.scrollHeight`, which no fixture can be too short for.) The
reason is one line of difference between the two resets:
Reboot keeps `p { margin-bottom: 1rem }` where Tailwind's preflight zeroes the
same rule outright. The finding above is real, and it belongs to Tailwind's
reset specifically — "any CSS reset" was this document over-generalising from
one system to a category, and the honest correction is to say so rather than
carry a forecast the project's own evidence has since contradicted.

Mantine's stylesheet is the second reset held against that forecast, and the
second not to repeat it. It zeroes the body margin and sets its own font size
and a 1.55 line height, and it declares nothing at all for `p` — so the user
agent's paragraph margins survive, which is the single rule Tailwind's
preflight removes. Its fixture measures 984 and 885 on those same two devices,
and the Mantine port ships no demo-route spacing fix at all.

**Compare a fixture against the distance the suite scrolls, not against another
route.** This section used to compare against the reference instead, quoting it
at 700 and 601 and calling Bootstrap's fixture taller than it. Re-measured
alongside Mantine's, the reference route is now 1094 and 995 — it gained an
authored type stack of its own in `systems/vanilla/src/demo.css`, whose
`line-height: 1.6` added 394px on both devices — which makes both Bootstrap's
fixture and Mantine's shorter than the reference while leaving the only thing
that matters untouched. Nothing about the reference route's height is a
threshold; the 400px fixed scroll is.

It already came round again within this same branch, when the Tailwind CSS
port's own preflight hit its demo route the same way and took the same fix.

The third one is what a framework-based port needs, and it is worth understanding
before you write one. If your port renders its markup on the server and hydrates
it, two parties claim the same DOM: the pattern, wired during load so the sheet
works as soon as the document is loaded, and the framework, arriving later to
adopt what it rendered. The thumb-first reorder is what they collide over, in two
separate ways — and the hook answers only the second. **Implementing the hook
perfectly and skipping the first still fails.**

**The order your components render.** The reorder runs at init, so the served
menu is already thumb-first before your framework looks at it, while your
component still describes the authored order — every label held against the wrong
node. Reordering moves text between nodes without moving any element the
framework expects, so it surfaces as one kind of mismatch: text. Do not assume a
mismatch is a warning. React *throws* on an unannounced text mismatch, discards
the tree and renders a fresh one, which replaces the elements `__thumbzone`
holds. Two mitigations, and the first is the one that does the work:

- **Render the order the DOM already has.** Ask the DOM once, on the render that
  has to agree with the page, and trust the answer only when it is unambiguous —
  an exact reversal of the items that render was given. Anything else (an
  opted-out menu, a consumer's own order, a client-only render with no server
  markup to consult) renders the authored order, which is what the server
  rendered too. Capture the direction once rather than recomputing it, or a later
  re-render lets the framework write the order back — the wrong way round.
- **Annotate the moved text, on the node whose text moved.** The flag is consulted
  at the fiber the mismatch is found at and nowhere else, so annotating the menu
  several levels up does nothing. It covers only the residue the point above
  cannot — a served order that is neither authored nor an exact reversal. On its
  own it silences the report while leaving every label bound to the wrong node,
  so it is never a substitute for rendering the DOM's own order.

**When the reorder happens.** This is what the hook is for. Hydration walks the
menu's items as siblings and holds a pointer into that list across the tasks it
yields between. The reorder that runs at init is safe — the framework cannot have
started yet — but a reorder arriving mid-hydration leaves the framework short of
nodes, and it responds by discarding its tree and rendering a fresh one. No
annotation reaches that: a node which *moved* is not a text mismatch anything can
suppress. The page goes on working because the replacement wires itself over the
new nodes. A dead handle behind a live UI is not something an assertion about the
page can see, which is why the hook is part of the contract.

Resolve it from something that genuinely runs after the framework has committed —
an effect. Island markers tell you when hydration was *scheduled*; timers,
microtasks and animation frames all run between the framework's own tasks. None of
those is a barrier.

### Drag-to-dismiss and the handle

The reference implementation recognises a drag-to-dismiss gesture anywhere on
the panel *except* inside its scrollable menu. The handle is the panel's
dedicated, always-present drag target — and once the menu is tall enough to
fill the panel, the only place a touch can still start one.

This is a deliberate split, not a stylistic choice. No browser engine
reliably lets one element grant native scrolling in only one direction while
reserving the other for a custom gesture: Chromium supports
`touch-action: pan-up`/`pan-down`, but WebKit does not, and silently treats
them as `auto` (fully permissive) rather than honouring or rejecting them. A
single element that both scrolls and owns a dismiss-drag therefore either
blocks the one native-scroll direction that would ever move it away from the
top — a permanent deadlock once its content is taller than the panel — or
grants native panning in both directions and loses the dismiss gesture to it.
Splitting the two apart — a small, static, non-scrolling handle that always
owns the drag, and a scrollable region with static `touch-action` that
always permits panning, regardless of scroll position — is the only
combination that keeps both working on every engine.

Every port must reproduce this split: a non-scrolling drag target whose
`touch-action` blocks panning (but not pinch-zoom, per WCAG 1.4.4), and a
scrollable region with static, panning-permitting `touch-action` that never
changes with scroll position — changing it with scroll position is exactly
what reproduces the deadlock.

The handle is required markup, not an optimisation for tall menus. It is
listed under "What a port must provide" in `systems/registry.ts`, and the
conformance suite asserts it on every registered system whether or not that
system registers an overflowing fixture: its presence, its `aria-hidden`, its
position above the menu, and its hit target. (Its `touch-action` is checked
against the overflowing fixture, where the deadlock it exists to avoid is
observable.) A port whose menu is short today has no guarantee it stays
short: a consumer's own menu decides that, and the moment it overflows, a
panel with no handle has nowhere left for a touch-driven dismiss to begin.

### A design system's own defaults can sit under the contract's floor

Two of Bootstrap's stock components do, and nothing here would have caught it
without measuring. `.nav-link` renders at 40px with its default padding; `.btn`
renders at 36px. Both are under the pattern's 48px minimum, silently — neither
the conformance suite nor axe attributes a rendered height to the system's own
defaults, so a component that happens to clear the floor and one that happens
to fall short of it look identical from the outside.

The menu's fix raises Bootstrap's own token rather than reaching for a
`min-height` override: `--bs-nav-link-padding-y: 1rem` in place of the
default, which is how a Bootstrap developer would close the gap without
inventing a new declaration. Measured after the change: 56px, comfortably
above the floor rather than sitting on it. Check a system's stock interactive
defaults against the 48px minimum before trusting that a real component
clears it — a design system's own choices are not guaranteed to agree with
this pattern's floor any more than a bespoke one is.

### The host page's stylesheet can reach your trigger, and it does not have to be hostile

The demo route is a page this project controls. The pattern's actual job is to
work inside one it does not, and a host stylesheet that has never heard of it
can still take the trigger apart — not by targeting it, but by writing
perfectly ordinary things about its own buttons.

Two declarations, both found in the wild, both ordinary:

- `:focus-visible { border-radius: 2px }`, paired with a focus indicator. It ties
  with a single class on specificity and wins on source order, so it squares
  the trigger. The reason it shows up as a *closing* bug is that the pattern
  hands focus back to the trigger when the sheet closes — which is also why it
  looks intermittent: whether `:focus-visible` matches after a tap is a
  modality heuristic, so it depends on how the menu was opened.
- `button { width: auto; height: auto }`, in a reset. Against the ports that
  size the trigger with Tailwind utilities this collapsed it to 20×14 and
  24×24 — under the 48px floor, and in the same breath it dropped out of the
  thumb zone into document flow.

That second one is the instructive case, because no selector those ports could
have written would have stopped it. Tailwind v4 emits utilities inside
`@layer utilities`, and **an unlayered rule beats a layered one at any
specificity** — the host's declaration wins at (0,0,0) against anything. The
only mechanism that answers it is an important declaration, which reverses
layer order as well as winning a tie. Specificity is not a general answer
either, layers aside: whatever selector you write, a host can write a heavier
one.

So pin the geometry, in your system's idiom — `!important` in a stylesheet,
the `!` modifier on a Tailwind utility, a string suffix in `sx` or `css`. The
line is that **the host may restyle the trigger's surface and may not move,
change its size, or reshape it**: position, placement, size and shape are pinned;
colour, shadow and type stay overridable, deliberately.

Leave `transform` out of it. It is state-dependent — the tuck drives it, and so
does any press or active style your system composes onto it — so pinning it
makes those rules lose and disables the behaviour they implement.

That used to cost the centring, because the half-step which actually puts the
trigger on the centre line rode on the same property; `left: 50%` only places
its leading edge there, so a host rule replacing `transform` left the trigger
half its own width off centre, measured at exactly 28px in all seven ports. Put
the half-step on the standalone translation property instead and the cost goes
away: the individual transform properties apply *before* `transform` rather
than being overwritten by it, so the two compose instead of competing. Pin the
translation, leave `transform` carrying only motion. The check probes this
directly — do not reintroduce a centring translate inside `transform`.

One port passed before the check existed, and it is worth knowing why:
Bootstrap's `rounded-circle` is one of Bootstrap's own utilities, and Bootstrap
writes those `!important` by convention — so its shape was pinned without
anyone deciding to pin it. Treat that as the precedent rather than as luck: a
drop-in widget pinning its own invariants is the normal thing, not the
aggressive one. Its placement and size were pinned afterwards all the same,
because passing and being guaranteed are not the same thing — those
declarations had only outweighed the host rules that happened to be tried, and
a heavier host selector would have taken them.

Your sheet's corners need the same treatment, on all four. The top pair carries
your system's own length — from its scale where it has one, so a retuned token
still moves the corner — and the bottom pair is 0, because the sheet is flush
with the viewport's bottom edge. Declare both pairs even though one of them is
0: a value your port never states is one it cannot defend, and this defect has
two sides. A host reset squares a sheet that should meet that edge rounded at
the top; a host rule giving every corner a length lifts it off an edge it
should sit against. Only the first is obvious, and only the second is missed.

One thing to know before you reach for a selector instead: a host's `*` rule is
specificity 0,0,0 and loses to the single class you almost certainly wrote, so
a sheet can look safe against the universal reset while still being defenceless
against anything heavier. The check deliberately injects a `[role="dialog"]`
rule too — a site styling its own modals — which ties with that class and wins
on source order. If pinning feels excessive, that selector is why it is not.

`e2e/host-cascade.spec.ts` is the executable form of all of it. It injects a
stylesheet of exactly these ordinary declarations and asserts your trigger's
box and radius, and your open sheet's four corners, do not move. Note what it
cannot promise: it tests one sample host, and an `!important` declaration on
the host's side still outranks yours.

### The tall-menu fixture is not a formality

Every port is asked to ship an overflow fixture — a menu long enough to
exceed the sheet's own maximum height — and until this port, none of them had
found anything with it. Bootstrap did, on the first attempt.

Bootstrap's `.nav` sets `flex-wrap: wrap`, because it is built for horizontal
navbars that need to wrap onto a second line rather than run off the screen.
`.flex-column` only changes the axis; it does not reset the wrap it inherited.
A column flex container that is both height-bounded and allowed to wrap does
not overflow when its content exceeds its box — it lays the excess out in a
second column instead, so `scrollHeight` never grows past `clientHeight`
because nothing is ever asked to scroll. Measured against the sixteen-item
fixture, before the fix: `scrollHeight` equalled `clientHeight` — 508 against
508 on an iPhone 14 Pro Max, 592 against 592 on a Pixel 7 — a ratio of exactly
1.0 on both. Not marginal. Zero.

That is a real defect a real user would have seen: a long menu rendering as
two truncated columns rather than one scrollable list. The primary route's
five items can never reveal it, because five rows fit in a single column with
room to spare; the sixteen-item fixture reveals it on the first run, because
sixteen do not. That is the entire argument for requiring the fixture at
all — not that a short route might theoretically hide something, but that
this port's short route structurally could not have shown this one, no matter
how carefully it was reviewed.

The fix stayed inside Bootstrap's own vocabulary: `.flex-nowrap`, the system's
own answer to exactly this combination, added alongside `.flex-column` rather
than a raw `flex-wrap: nowrap` declaration dropped into the port's stylesheet.
Measured after: `scrollHeight` against `clientHeight` is 912 against 508 on an
iPhone 14 Pro Max — a 1.80× overflow ratio — and 912 against 592 on a Pixel 7,
a 1.54× ratio. Comfortably overflowing on both, as the fixture is meant to be.

One port finding this does not make it universal. It makes the fixture's
place in the contract something other than a formality for the next one.

### Which shared adapter your port builds on

Between your markup and `core/behaviour.js` sits a small module that validates
the five elements the port was handed and turns them into a live instance, under
the name `initThumbzone`. Every port used to write it. Tailwind's and
Bootstrap's were identical in every line that ran, and the two React ports'
versions differed by nine executable lines. It now lives in `shared/`, a sibling
of `core/`, and there are two entry points to choose between.

**A port with no framework** calls `createThumbzoneAdapter()` from
`shared/thumbzone-adapter.js` and passes nothing:

```js
import { createThumbzoneAdapter } from '../../../shared/thumbzone-adapter.js'

export const { initThumbzone } = createThumbzoneAdapter()
```

`validate` defaults to `instanceof HTMLElement`, and every current port leaves
it at that default: the refs are fed by `querySelector`, so a selector
matching nothing arrives as `null` and one matching the wrong kind of node
arrives without the properties the behaviour reaches for, and both should fail
at the call naming what was missing. The parameter exists for a port whose
markup is not produced by `querySelector` and needs a different rule.

**A port on React** calls `createReactThumbzoneAdapter()` from
`shared/react/adapter.ts` and binds the hook to what it hands back:

```ts
import { createReactThumbzoneAdapter } from '../../../shared/react/adapter'
import { createUseThumbzone } from '../../../shared/react/useThumbzone'

export const adapter = createReactThumbzoneAdapter()
export const useThumbzone = createUseThumbzone(adapter)
```

Pass `beforeInit` only if your styling system leaves real nodes inside the
pattern's own markup when it is rendered to a string. It runs against the
validated elements immediately before the shared behaviour captures the authored
DOM, which is the last moment such nodes can be moved out of the way.

**If your system styles with Emotion, do not write that hoist** — import it:

```ts
import { hoistServerRenderedStyles } from '../../../shared/react/hoist-emotion'

export const adapter = createReactThumbzoneAdapter({ beforeInit: hoistServerRenderedStyles })
```

Material UI and Chakra UI both pass it, and both style with Emotion. Chakra is
the measured case for why this is worth checking rather than assuming:
rendering a `Box as="nav"` of anchors plus a `Button` emits five
`<style data-emotion>` elements, one of them a child of the menu itself.

**The other two React ports pass nothing**, and they arrive there from opposite
directions: shadcn/ui's utilities are compiled to a stylesheet ahead of time
(`systems/shadcn/src/thumbzone.ts`), and Mantine has no styling runtime to
insert anything at the point of use at all — its component classes are
CSS-module hashes compiled at build time
(`systems/mantine/src/thumbzone.ts`). Two of the four, either way, so treat
neither the argument nor its absence as the default one.

Check your own system rather than reasoning from these four. Server-render your
markup, and look for elements your styling library put inside the sheet, the
menu, or the first item's anchor — and consider pinning the answer rather than
recording it in a comment. `systems/mantine/test/served-markup.test.js` is the
worked example: it asserts against the route's own served bytes that no
`<style>` element sits inside the sheet, the menu or the first item's anchor,
which is the fact its decision to pass nothing rests on.

**Nothing in the conformance suite will tell you whether you got this right.**
Removing the `beforeInit` call entirely leaves all shipped ports green, because
the hoisted node has no rendered box and is not focusable, so no assertion the
suite makes can see it. The requirement comes from the contract — `destroy()`
has to restore the menu's order including non-element nodes — not from a test.

Two factories rather than one with a mode flag, because the contracts genuinely
differ and not merely the language they are written in. A framework-free port
refuses a second init outright. A React port has to let a late mount *adopt* an
instance already running: the sheet's markup is server-rendered, so a page can
wire the pattern from a module script during load, before the island's framework
has finished downloading — and the component arriving afterwards must find the
sheet already claimed and leave it with its owner instead of putting a
replacement in place. That is what the React adapter's ownership registry is
for, and it is why its `destroy()` is latched and the other's is not.

Beside `core/` and not inside it, and the reason is not the usual one — that
`core/` is where DOM-touching behaviour lives and this touches the DOM too.
`core/index.js`'s own doc comment says nothing there touches the DOM at all,
which is precisely what keeps it separate from `behaviour.js`. `core/` is
already two halves on that line: DOM-free maths in `index.js`, DOM-touching
behaviour in `behaviour.js`. An adapter is neither. It does not compute the
pattern's maths and it does not run the pattern's lifecycle; it is the wiring
between a port's own markup and the behaviour layer, which is a third kind of
thing — hence a sibling directory rather than a third file inside an existing
one.

`systems/vanilla` is the deliberate exception and calls
`createThumbzoneBehaviour` directly. It is normative: a reader opens it to
settle a disagreement and to see the whole pattern in one place, and an import
of a shared factory would make it no longer self-contained. It is not the one
port nobody got around to updating.

### A local run can fail in a way your port did not cause

Run the whole suite on a workstation and you may see a handful of failures that
look exactly like the dead-handle failure the readiness hook exists to prevent.
They were chased down over four runs of the suite at two worker counts, plus a
control run, while the sixth port was being landed, and none of them was a
port's. What separates them from a real defect:

- **They die inside `page.goto`**, before any assertion in the spec runs — a
  starved navigation rather than a failed check.
- **They were confined to one project.** Every one landed on `mobile-safari`
  and none on `mobile-chrome`.
- **They are not contention.** Halving the worker count made them *more*
  frequent, not fewer: fewer workers means a longer wall clock, and they arrive
  periodically rather than in proportion to load.
- **They are not the newest port.** A control run with that port taken back out
  of `SHIPPED_SYSTEMS` reproduced the same shape.
- **Every readiness check passed in all of those runs**, for all seven systems:
  `__thumbzone`, `__initThumbzone`, `__thumbzoneReady`, and every
  destroy-and-re-init. That is the test to apply — a genuine dead handle fails
  an assertion about the page, and this fails before there is a page.

None of that makes a local run authoritative in either direction. CI is the
arbiter, and it is not one that launders a flake into a green build:
`playwright.config.ts` pairs its retries with `failOnFlakyTests`, so a test
passing only on its second attempt still fails the job. If your failures are in
assertions rather than in the navigation, or they reproduce on
`mobile-chrome` too, they are yours.

## Design principles

- **SOLID** — each module has one reason to change; depend on narrow interfaces
  rather than concrete implementations.
- **DRY** — within an implementation, and across systems for the part that is
  not a system's to decide. `core/` holds that part: the tuned constants, the
  drag and velocity maths, the scroll-direction tracker and the
  focusable-element definition. Every port and the reference implementation
  import them from there, so no port can quietly retune them.
  `core/behaviour.js` and the two modules beside it hold the rest: the
  lifecycle, the focus trap, the pointer state machine and the reorder. They
  touch the DOM but import no framework, which is the line that keeps them
  shareable — `core/index.js` touches no DOM at all, which is what lets it be
  unit-tested without a browser. `shared/` holds the wiring onto it — the
  validation and the `initThumbzone` a port publishes, and for a port on React
  the ownership registry a late mount needs and the hook that drives it — which
  two framework-free ports and two React ports had each been writing out
  separately. `systems/vanilla` stays normative: it is where a disagreement is
  settled, and it now delegates the same behaviour every port does rather than
  owning a second copy of it.
- **YAGNI** — build what is needed now, and extract only once there is evidence
  of what repeats. That judgement has been made three times here, and it is
  worth being honest about each. The maths and the constants came out while
  there was still one implementation, because they were separable without a
  second one to compare against: a number with no DOM and no framework in it —
  a dismiss ratio, a fling velocity, a hit target — either is the contract or
  is a port's own styling choice, and the specs had to import it from
  *somewhere* rather than restate it per assertion.

  The behaviour layer came out later, and the right way round. With two systems
  shipped, the same state machine existed twice under the same function names,
  and roughly 250 lines of order-dependent policy per port — the sequence
  `inert` comes off in, the focus trap's `-1` branch, committing a drag only
  after pointer capture succeeds, the order `destroy()` restores in. The
  conformance suite would catch most of a porter getting one wrong, which is
  exactly why the cost stayed invisible: it would have been paid eleven more
  times before anyone noticed. Extracting it then was the principle being
  satisfied, not broken.

  The wiring came out third, on the same evidence and with the same reasoning:
  four ports, two pairs, each pair writing one module twice. What is still
  per-system is what a system genuinely decides: its markup, its styling and
  motion tokens, its hydration strategy, its framework binding where `shared/`
  does not already carry one, and how it validates what it is handed.
- **KISS** — the simplest thing that works, then refactor for clarity.
- **Composition over inheritance.**

## Code

- Small functions with one responsibility. Clear, accurate names that describe
  what something does rather than how it works.
- Validate inputs. Fail with specific, actionable messages that include the
  offending value. Never swallow an error.
- Assume external systems fail: handle async properly, and degrade gracefully
  where a feature is not critical.
- Comments explain **why**, not what. If the "what" is unclear, fix the code
  instead. Document any workaround and what would let it be removed.
- JSDoc on public APIs.
- Prefer an existing dependency over adding a new one. The vanilla
  implementation must stay dependency-free — it is the reference every other
  system is measured against, and a dependency there would contradict the one
  thing it exists to demonstrate.
- **A port may take a dependency its design system genuinely requires**, and
  the worked example is a typeface. Material UI's theme names Roboto, so the
  port carries `@fontsource/roboto`: without it the port renders in the second
  entry of that stack and stops looking native, which is the only thing a port
  is for. Two conditions come with it. **Self-host rather than fetch** — a demo
  that reaches a third party on load is a privacy claim this project has not
  made, it fails offline, and it makes the pattern's readiness depend on
  somebody else's uptime. And **take the narrowest form that serves the
  fixture**: the Latin subset alone is 144K against 740K for the full family,
  and every subset carries a `unicode-range` so a reader pays nothing extra
  either way — but the unused ones are still built and deployed.
- **Load fonts from a module, never from a nested CSS `@import`.** An
  `@import` inside a route's style element is passed through without asset
  rewriting: the `@font-face` rules survive into the build pointing at files
  that were never emitted, the page requests a font that is not there, and it
  falls back silently. It looks entirely correct in the source and in the
  compiled CSS. `systems/mui/src/fonts.ts` is the shape that works.

## Accessibility

Non-negotiable, because it is the point of the project:

- The trigger is a real `<button>` with an accessible name, `aria-expanded` and
  `aria-controls`. Author that name yourself, in your own words and language.
  The pattern's own fallback name exists only for a *consumer's* unnamed
  markup — a port that relies on it is caught directly: the suite fails a
  trigger whose accessible name is exactly that fallback string, since axe and
  every other check here would otherwise wave it through as a name that
  happens to be in English.
- The panel is a `role="dialog"` with `aria-modal="true"` and an accessible name.
- Focus moves into the panel on open, is trapped while open, and returns to the
  trigger on close.
- A closed panel is unreachable by keyboard and absent from the accessibility
  tree — including before scripts run and with JavaScript disabled.
- Everything works by keyboard alone, and honours
  `prefers-reduced-motion: reduce`.

Do not rely on native tab order through links: WebKit omits un-tabindexed
anchors unless Full Keyboard Access is enabled. Manage focus explicitly.

## Tests

- Write tests as you implement, not afterwards.
- **Generate randomised values within the valid range rather than hardcoding
  fixtures.** Derive bounds from the exported constants so tests cannot drift
  out of step with the implementation.
- Cover edge cases and error paths, not just the happy path.
- Every assertion must be able to fail. Before trusting a new test, break the
  code it covers and confirm it goes red. Assertions that hold for every
  possible input are worse than no test, because they read as coverage.
- Test observable behaviour rather than implementation details where you can.

```bash
npm test          # unit
npm run test:e2e  # Playwright, both device projects
```

## Commits

- [Conventional Commits](https://www.conventionalcommits.org): `type: subject`,
  e.g. `feat:`, `fix:`, `chore:`, `test:`, `docs:`.
- Imperative subject under 72 characters. Explain *why* in the body when the
  change is not self-evident.
- One logical change per commit. Keep build and tooling fixes out of feature
  commits so either can be reverted alone.
