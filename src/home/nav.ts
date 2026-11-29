// The four view tabs for the NavBar (every page). Real links (`/?view=x`) handled
// client-side: on `/` the URL is replaced (Back leaves the page instead of stepping through
// tabs) and the page scrolls to the top; elsewhere it is a normal navigation.
import { MouseEvent, useCallback } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { EXPERIMENT, HOME_VIEWS, HomeView, VIEW_LABELS, parseView } from "./experiment";
import { currentView } from "./homeState";
import { switchTo } from "./engagement";
import { preloadView } from "./views";

export interface HomeTab {
  view: HomeView;
  label: string;
  short: string;
  href: string;
  /** only on `/`: the view on screen */
  active: boolean;
}

export function useHomeTabs() {
  const location = useLocation();
  const navigate = useNavigate();
  const onHome = location.pathname === "/";
  const shown = onHome ? parseView(new URLSearchParams(location.search).get("view")) ?? currentView() : null;

  const tabs: HomeTab[] = HOME_VIEWS.map((view) => ({
    view,
    label: VIEW_LABELS[view].label,
    short: VIEW_LABELS[view].short,
    href: `/?view=${view}`,
    active: view === shown,
  }));

  const onTabClick = useCallback(
    (view: HomeView, e: MouseEvent<HTMLAnchorElement>, after?: () => void) => {
      // new tab / window: let the browser open the link
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      after?.();
      if (onHome && view === shown) {
        window.scrollTo(0, 0);
        return;
      }
      switchTo(view, onHome ? "home" : "other");
      navigate(`/?view=${view}`, { replace: onHome });
      window.scrollTo(0, 0);
    },
    [navigate, onHome, shown]
  );

  const prefetch = useCallback((view: HomeView) => preloadView(view), []);

  return { enabled: EXPERIMENT.enabled, onHome, tabs, onTabClick, prefetch };
}
