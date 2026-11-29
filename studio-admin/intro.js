(() => {
  const root = document.documentElement;
  const page = new URL(window.location.href);
  const navigationType = window.performance.getEntriesByType?.("navigation")[0]?.type;
  const returningToStudio = page.hash === "#retour-studio";
  const opensRouteStop = page.searchParams.get("ouvrir") === "routestop";

  if (!opensRouteStop && navigationType !== "back_forward" &&
      (navigationType === "reload" || !returningToStudio)) {
    root.setAttribute("data-studio-intro", "");
  }

  if (returningToStudio) {
    page.hash = "";
    window.history.replaceState(window.history.state, "", page);
  }

  window.addEventListener("pageshow", event => {
    if (event.persisted) root.removeAttribute("data-studio-intro");
  });
})();
