import { useEffect, useState } from "react"
import { nextHidden, SCROLL_THRESHOLD } from "@/lib/scroll-direction"

/** True while the window is being scrolled down (see nextHidden); false otherwise. */
export function useHideOnScroll(): boolean {
  const [hidden, setHidden] = useState(false)

  useEffect(() => {
    let lastY = window.scrollY
    let frame = 0
    const onScroll = () => {
      if (frame) return
      frame = window.requestAnimationFrame(() => {
        frame = 0
        const y = window.scrollY
        const previousY = lastY // React may run the updater later, after lastY moves on.
        setHidden(current => nextHidden(previousY, y, current))
        // Small moves are not recorded, so slow scrolling still adds up past the threshold.
        if (Math.abs(y - lastY) >= SCROLL_THRESHOLD) lastY = y
      })
    }
    window.addEventListener("scroll", onScroll, { passive: true })
    return () => {
      window.removeEventListener("scroll", onScroll)
      if (frame) window.cancelAnimationFrame(frame)
    }
  }, [])

  return hidden
}
