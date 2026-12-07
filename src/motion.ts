// Interaction layer: button ripples, card spotlight, staggered reveals and the request progress bar.
// Everything is decorative, uses transforms only and is skipped when the user prefers reduced motion.
export const reducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

let installed = false;
export function installMotion() {
  if (installed || typeof document === "undefined") return;
  installed = true;
  // Ink ripple from the pointer position on buttons.
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (reducedMotion()) return;
      const target = (e.target as HTMLElement)?.closest?.<HTMLElement>(
        ".button, .stat-card, .class-card, .teacher-card, .kind-filter, .segmented button, .module-tabs button, .register-tabs button",
      );
      if (!target || (target as HTMLButtonElement).disabled) return;
      const rect = target.getBoundingClientRect();
      const size = Math.max(rect.width, rect.height) * 2;
      const ink = document.createElement("span");
      ink.className = "ripple-ink";
      ink.setAttribute("aria-hidden", "true");
      ink.style.width = ink.style.height = size + "px";
      ink.style.left = e.clientX - rect.left - size / 2 + "px";
      ink.style.top = e.clientY - rect.top - size / 2 + "px";
      if (getComputedStyle(target).position === "static") target.style.position = "relative";
      // The ink lives in its own clipping layer, so it stays inside the control even when
      // React re-renders the control's classes mid-animation.
      const host = document.createElement("span");
      host.className = "ripple-host";
      host.setAttribute("aria-hidden", "true");
      host.appendChild(ink);
      target.appendChild(host);
      setTimeout(() => host.remove(), 650);
    },
    { passive: true },
  );
  // Soft light that follows the pointer across cards.
  let frame = 0;
  document.addEventListener(
    "pointermove",
    (e) => {
      if (frame || reducedMotion()) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const card = (e.target as HTMLElement)?.closest?.<HTMLElement>(
          ".stat-card, .class-card, .clergy-card, .teacher-card, .book-card, .hero-banner, .unit-hero, .clergy-hero, .login-story",
        );
        if (!card) return;
        const r = card.getBoundingClientRect();
        card.style.setProperty("--mx", ((e.clientX - r.left) / r.width) * 100 + "%");
        card.style.setProperty("--my", ((e.clientY - r.top) / r.height) * 100 + "%");
      });
    },
    { passive: true },
  );
  // Reveal panels as they scroll into view (transform only, so text contrast is never reduced).
  if ("IntersectionObserver" in window && !reducedMotion()) {
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries)
          if (entry.isIntersecting) {
            entry.target.classList.add("revealed");
            io.unobserve(entry.target);
          }
      },
      { rootMargin: "0px 0px -6% 0px" },
    );
    const watch = (root: ParentNode) =>
      root.querySelectorAll?.(".panel:not(.revealed), .clergy-card:not(.revealed), .mass-day:not(.revealed)").forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.top < window.innerHeight) el.classList.add("revealed");
        else {
          el.classList.add("reveal-pending");
          io.observe(el);
        }
      });
    new MutationObserver((list) => {
      for (const m of list) m.addedNodes.forEach((n) => n instanceof HTMLElement && watch(n.parentNode || n));
    }).observe(document.body, { childList: true, subtree: true });
    watch(document);
  }
}

/** Global request progress: a thin gold bar while the API is busy. */
let active = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
export function trackRequest<T>(promise: Promise<T>): Promise<T> {
  if (typeof window === "undefined") return promise;
  active++;
  clearTimeout(timer);
  window.dispatchEvent(new CustomEvent("vestry-busy", { detail: true }));
  const done = () => {
    active = Math.max(0, active - 1);
    if (!active)
      timer = setTimeout(() => window.dispatchEvent(new CustomEvent("vestry-busy", { detail: false })), 120);
  };
  promise.then(done, done);
  return promise;
}

/** Eases a number from its previous value; returns the final value immediately for reduced motion. */
export function animateNumber(from: number, to: number, onFrame: (v: number) => void, duration = 700) {
  if (reducedMotion() || from === to || !Number.isFinite(to)) {
    onFrame(to);
    return () => {};
  }
  let raf = 0;
  const start = performance.now();
  const step = (now: number) => {
    const t = Math.min(1, (now - start) / duration);
    const eased = 1 - Math.pow(1 - t, 3);
    onFrame(Math.round(from + (to - from) * eased));
    if (t < 1) raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
  return () => cancelAnimationFrame(raf);
}
