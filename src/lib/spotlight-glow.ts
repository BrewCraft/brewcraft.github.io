const GLOW_SELECTOR = [
  '[data-sidebar="menu-button"]',
  '[data-glow="true"]',
  '.glow-border',
  '[data-glow-card="true"]',
].join(", ");

/**
 * Tracks pointer movement globally and updates `--glow-x` / `--glow-y`
 * on hovered menu buttons and clickable cards/windows for a subtle
 * border spotlight effect.
 */
export function initSpotlightGlow(): () => void {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return () => {};
  }

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const finePointer = window.matchMedia("(pointer: fine)");
  if (reducedMotion.matches || !finePointer.matches) {
    return () => {};
  }

  let rafId: number | null = null;
  let lastEvent: PointerEvent | null = null;
  let activeElements = new Set<HTMLElement>();

  const clearInactive = (nextActive: Set<HTMLElement>) => {
    for (const el of activeElements) {
      if (!nextActive.has(el)) {
        el.removeAttribute("data-glow-active");
      }
    }
    activeElements = nextActive;
  };

  const flush = () => {
    rafId = null;
    const event = lastEvent;
    if (!event) return;

    const nextActive = new Set<HTMLElement>();
    const target = event.target instanceof Element ? event.target : null;

    let current: Element | null = target;
    while (current) {
      if (current instanceof HTMLElement && current.matches(GLOW_SELECTOR)) {
        const rect = current.getBoundingClientRect();
        const x = event.clientX - rect.left;
        const y = event.clientY - rect.top;
        current.style.setProperty("--glow-x", `${x.toFixed(1)}px`);
        current.style.setProperty("--glow-y", `${y.toFixed(1)}px`);
        current.setAttribute("data-glow-active", "true");
        nextActive.add(current);
      }
      current = current.parentElement;
    }

    clearInactive(nextActive);
  };

  const handlePointerMove = (event: PointerEvent) => {
    lastEvent = event;
    if (rafId === null) {
      rafId = window.requestAnimationFrame(flush);
    }
  };

  const handlePointerLeave = () => {
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
    lastEvent = null;
    clearInactive(new Set());
  };

  document.addEventListener("pointermove", handlePointerMove, { passive: true });
  document.documentElement.addEventListener("mouseleave", handlePointerLeave);
  window.addEventListener("blur", handlePointerLeave);

  return () => {
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
    clearInactive(new Set());
    document.removeEventListener("pointermove", handlePointerMove);
    document.documentElement.removeEventListener("mouseleave", handlePointerLeave);
    window.removeEventListener("blur", handlePointerLeave);
  };
}
