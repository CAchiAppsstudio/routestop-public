(() => {
  const root = document.documentElement;
  const page = new URL(window.location.href);
  const navigationType = window.performance.getEntriesByType?.("navigation")[0]?.type;
  const returningToStudio = page.hash === "#retour-studio";
  const opensRouteStop = page.searchParams.get("ouvrir") === "routestop";
  const showIntro = !opensRouteStop && page.hash !== "#main" && navigationType !== "back_forward" &&
    (navigationType === "reload" || !returningToStudio);

  if (returningToStudio) {
    page.hash = "";
    window.history.replaceState(window.history.state, "", page);
  }

  const motion = window.matchMedia("(prefers-reduced-motion: no-preference)");
  if (!showIntro || !motion.matches) return;

  root.setAttribute("data-studio-intro", "");
  let holdTimer;
  let dockAnimation;
  // Reveal the portal even if the browser never reports the end of the SVG animation.
  const fallbackTimer = window.setTimeout(() => finishIntro(), 6500);

  function finishIntro(reveal = false) {
    window.clearTimeout(fallbackTimer);
    window.clearTimeout(holdTimer);
    document.removeEventListener("animationend", onDrawingEnd);
    if (reveal) root.setAttribute("data-studio-intro", "complete");
    else root.removeAttribute("data-studio-intro");
    dockAnimation?.cancel();
  }

  function dockLogo(duration = 480) {
    const logo = document.querySelector(".ink-signature");
    const frame = logo?.closest(".ink-frame");
    if (!frame || typeof logo.animate !== "function") {
      finishIntro(true);
      return;
    }

    const target = frame.getBoundingClientRect();
    const style = window.getComputedStyle(logo);
    const x = target.left + target.width / 2 - parseFloat(style.left);
    const y = target.top + target.height / 2 - parseFloat(style.top);
    const scale = target.width / parseFloat(style.width);
    if (!Number.isFinite(x + y + scale) || scale <= 0) {
      finishIntro(true);
      return;
    }

    const previous = dockAnimation;
    dockAnimation = logo.animate([
      { transform: style.transform },
      { transform: `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${scale})` },
    ], { duration, easing: "cubic-bezier(.24, .7, .24, 1)", fill: "forwards" });
    previous?.cancel();
    dockAnimation.addEventListener("finish", () => {
      const actual = logo.getBoundingClientRect();
      const destination = frame.getBoundingClientRect();
      const moved = ["left", "top", "width"].some(key => Math.abs(actual[key] - destination[key]) > 1);
      if (moved) dockLogo(220);
      else finishIntro(true);
    }, { once: true });
  }

  function onDrawingEnd(event) {
    if (!event.target.matches(".ink-wordmark")) return;
    document.removeEventListener("animationend", onDrawingEnd);
    holdTimer = window.setTimeout(() => dockLogo(), 300);
  }

  document.addEventListener("animationend", onDrawingEnd);
  window.addEventListener("pageshow", event => { if (event.persisted) finishIntro(); });
  window.addEventListener("hashchange", () => { if (window.location.hash === "#main") finishIntro(); });
  motion.addEventListener("change", event => { if (!event.matches) finishIntro(); });
})();
