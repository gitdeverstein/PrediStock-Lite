/** Below this scroll position the floating button always shows. */
export const SCROLL_REVEAL_TOP = 80
/** Movements smaller than this are ignored, so a trackpad jitter does not toggle the button. */
export const SCROLL_THRESHOLD = 8

/**
 * Whether a floating button should be hidden after the page scrolled from `previousY` to `y`:
 * hidden while scrolling down past the top area, shown again on any real scroll up.
 */
export function nextHidden(previousY: number, y: number, hidden: boolean): boolean {
  if (y <= SCROLL_REVEAL_TOP) return false
  const delta = y - previousY
  if (Math.abs(delta) < SCROLL_THRESHOLD) return hidden
  return delta > 0
}
