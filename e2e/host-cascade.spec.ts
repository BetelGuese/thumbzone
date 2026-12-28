import { test, expect } from '@playwright/test'
// The floor comes from core rather than being restated here, so this spec and
// the ports cannot drift apart about what "big enough for a thumb" means.
import { MIN_HIT_TARGET } from '../core/index.js'
import { openSheetAndSettle } from './support/sheet'
import { describeForEachSystem } from './support/systems'

/**
 * A stylesheet belonging to the page the pattern was dropped into.
 *
 * Nothing in it is adversarial in intent. Every declaration is one a real site
 * writes for its own buttons, in a file that has never heard of this pattern.
 * That is the point: the trigger has to survive a host that is merely
 * indifferent, not one that is attacking it.
 *
 * Each line earned its place by breaking a shipped port, not by seeming
 * plausible:
 *
 * - `button { width: auto; height: auto }` collapsed the Tailwind trigger to
 *   20x14 and the shadcn trigger to 24x24 — both far under MIN_HIT_TARGET,
 *   which makes it a conformance failure rather than a cosmetic one. Those
 *   two ports size the trigger with utilities, and Tailwind v4 emits
 *   utilities inside `@layer utilities`. An unlayered host rule beats a
 *   layered one at *any* specificity, so no selector those ports could have
 *   written would have held; only an important declaration reverses layer
 *   order.
 *
 * - `:focus-visible { border-radius }` squared the trigger in every port but
 *   Bootstrap. It ties with a single class on specificity and wins on source
 *   order. This is not a corner case: the pattern hands focus back to the
 *   trigger when the sheet closes, so it is what a user sees every time they
 *   close the menu — which is how it was reported.
 *
 * - `* { border-radius: 0 }` is that same hazard with the focus step removed,
 *   for the layered ports where specificity never came into it.
 *
 * - `[role="dialog"] { border-radius: 0 }` squares the *sheet* — the less
 *   obvious half of the same report, since a panel meeting the viewport's
 *   bottom edge with four square corners reads as one that failed to open.
 *   It needs its own line because the universal selector above cannot do this
 *   job: at 0,0,0 it loses to the single class every unlayered port writes, so
 *   with only that line this fixture went red for the two layered ports and
 *   passed the other five whether or not they were pinned at all. Measured,
 *   not reasoned about — unpinning the reference port left it green.
 *
 *   At 0,1,0 this ties with that class and wins on source order, which is the
 *   same weight-matching the radius hazard above relies on. A site styling its
 *   own modals is where it comes from, and the contract requires this role, so
 *   the fixture reaches every port rather than only the ones that happened to
 *   use a layer.
 *
 * Bootstrap passed all of this before any port was hardened, for a reason
 * worth keeping in view: its `rounded-circle` is one of Bootstrap's own
 * utilities, and Bootstrap writes those `!important` by convention. The fix
 * the other ports needed was the one Bootstrap already had by accident.
 */
// Written without the focus indicator that accompanies the radius in the wild.
// That indicator is not what breaks anything, and naming its property here
// would compile a dead rule into every Tailwind bundle in the repository —
// the scanner reads this file like any other, prose included.
// `site/test/bundle-surface.test.ts` is what catches that, and it caught
// exactly this, three words over.
const INDIFFERENT_HOST_STYLESHEET = `
  button { width: auto; height: auto; min-width: 0; padding: 0; position: static; }
  :focus-visible { border-radius: 2px; transform: none; translate: none; }
  [role="dialog"] { border-radius: 0; }
  * { border-radius: 0; }
`

/**
 * The trigger's geometry as rendered — not as authored. Rounded, because a
 * subpixel difference between two reads of an unchanged box is not what this
 * spec is about.
 */
async function triggerGeometry(page: import('@playwright/test').Page) {
  return page.locator('[data-tz-trigger]').evaluate((element) => {
    const box = element.getBoundingClientRect()
    return {
      width: Math.round(box.width),
      height: Math.round(box.height),
      x: Math.round(box.x),
      y: Math.round(box.y),
      borderRadius: getComputedStyle(element).borderRadius,
    }
  })
}

/**
 * The sheet's four corners as rendered.
 *
 * The logical longhands rather than the `borderRadius` shorthand: a shorthand
 * read collapses to a single string whose format differs between engines once
 * the corners stop matching, which is exactly the case here — rounded at the
 * top, flush at the bottom. The longhands compare cleanly.
 *
 * Read logically even though one port authors its corner physically. In the
 * left-to-right demos these resolve to the same corners, and the contract is
 * about the shape the user sees rather than about which pair of property names
 * a port reached for.
 */
async function sheetCorners(page: import('@playwright/test').Page) {
  return page.locator('[data-tz-sheet]').evaluate((element) => {
    const style = getComputedStyle(element)
    return {
      startStart: style.borderStartStartRadius,
      startEnd: style.borderStartEndRadius,
      endStart: style.borderEndStartRadius,
      endEnd: style.borderEndEndRadius,
    }
  })
}

/**
 * Lets any transition the injected stylesheet started run to completion.
 *
 * Without this the second measurement is taken off a moving element. Every
 * port transitions `transform`, so a host rule that replaces it starts a
 * 240ms animation, and the read lands wherever that animation happens to be:
 * 1px of travel on one run, 17px on the next, a different set of ports
 * failing each time. That is worse than either outcome it stands between —
 * a flake that is sometimes green hides the bug, and one that is red with a
 * different number each time says nothing about how far the trigger moved.
 */
async function settleTransitions(
  page: import('@playwright/test').Page,
  selector = '[data-tz-trigger]',
) {
  await page.locator(selector).evaluate(async (element) => {
    // Two frames: one for the injected rule to be styled, one for the
    // transition it starts to exist. Sampling in the same task as the
    // injection finds an empty list and settles before anything has moved.
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve)),
    )
    const finished = Promise.all(
      element.getAnimations().map((animation) => animation.finished.catch(() => undefined)),
    )
    // Bounded, so a transition that never finishes fails this spec on its own
    // assertions rather than timing the whole run out with no diagnosis.
    await Promise.race([finished, new Promise((resolve) => setTimeout(resolve, 1000))])
  })
}

describeForEachSystem('host cascade', (system) => {
  test("the trigger's geometry survives a host stylesheet that knows nothing about it", async ({
    page,
  }) => {
    await page.goto(system.route)
    const trigger = page.locator('[data-tz-trigger]')
    await expect(trigger).toBeVisible()

    // Not a claim that a trigger must be a `<button>` — the contract does not
    // say that, and this spec is not the place to add it. It is the guard that
    // stops this test passing vacuously: the host rules above are written
    // against `button`, so a port that rendered anything else would sail
    // through every assertion below without a single host declaration ever
    // reaching the element. If this ever fails, the finding is that the
    // stylesheet needs widening, not that the port is wrong.
    await expect(
      trigger,
      'the host stylesheet is written against `button`, so it must reach the trigger for this spec to mean anything',
    ).toHaveJSProperty('tagName', 'BUTTON')

    // Focused before the baseline is taken, and left focused across both
    // reads. The pattern returns focus to the trigger when the sheet closes,
    // so `:focus-visible` is the state a real user lands in — and taking both
    // measurements in it keeps the host stylesheet the only thing that
    // differs between them. Measure unfocused and the focus rule's effect
    // would be indistinguishable from the host's.
    await trigger.focus()
    const authored = await triggerGeometry(page)

    await page.addStyleTag({ content: INDIFFERENT_HOST_STYLESHEET })
    await settleTransitions(page)
    const underHostStyles = await triggerGeometry(page)

    expect(
      underHostStyles,
      'a host stylesheet must not be able to move the trigger, change its size, or reshape it',
    ).toEqual(authored)

    // Stated again as a hard floor, and deliberately not folded into the
    // comparison above. The equality check only says the host changed
    // nothing; it would hold just as happily for a port whose trigger was
    // already too small to tap. This line is the one that fails for that
    // port, and it fails naming the constant rather than a baseline.
    expect(underHostStyles.width).toBeGreaterThanOrEqual(MIN_HIT_TARGET)
    expect(underHostStyles.height).toBeGreaterThanOrEqual(MIN_HIT_TARGET)
  })

  test("the sheet's corners survive a host stylesheet that knows nothing about it", async ({
    page,
  }) => {
    await page.goto(system.route)
    // Measured open, which is the only state the corners are visible in and
    // the state the report came from. It also catches a port that applies its
    // corner only while closed, which reading a hidden element would not.
    await openSheetAndSettle(page)

    // The counterpart of the trigger clause's `tagName` check, and needed for
    // the same reason: the host rule that reaches this element is written
    // against `[role="dialog"]`, so a sheet without that role would pass every
    // assertion below without one host declaration ever landing on it. The
    // contract already requires the role; this is the line that notices if a
    // port stops honouring it, and the finding would be about the port.
    await expect(
      page.locator('[data-tz-sheet]'),
      'the host stylesheet is written against `[role="dialog"]`, so the sheet must carry it for this spec to mean anything',
    ).toHaveAttribute('role', 'dialog')

    const authored = await sheetCorners(page)

    // The guard against a vacuous pass, and the direct analogue of the
    // trigger clause's `tagName` check. "The host changed nothing" is equally
    // true of a sheet that had no corner to lose, so a port that never
    // rounded its top edge would otherwise sail through the comparison below.
    // If this fails, the finding is about that port's shape, not about the
    // host stylesheet.
    expect(
      Number.parseFloat(authored.startStart),
      'the sheet has to be rounded at the top for this spec to be measuring anything',
    ).toBeGreaterThan(0)
    expect(Number.parseFloat(authored.startEnd)).toBeGreaterThan(0)

    await page.addStyleTag({ content: INDIFFERENT_HOST_STYLESHEET })
    await settleTransitions(page, '[data-tz-sheet]')
    const underHostStyles = await sheetCorners(page)

    // All four, not only the two that carry a length. The flush bottom pair is
    // as much the sheet's shape as the rounded top pair: a host stylesheet
    // giving every corner a radius would lift the sheet off the viewport's
    // bottom edge, which is the same defect seen from the other side.
    expect(
      underHostStyles,
      'a host stylesheet must not be able to reshape the sheet',
    ).toEqual(authored)
  })
})
