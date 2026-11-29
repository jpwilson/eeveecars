import { createContext, useContext, useEffect } from "react";
import { HomeView } from "./experiment";
import { ready } from "./engagement";

/** Which home view is rendering. Provided by HomeShell around the active view. */
export const HomeViewContext = createContext<HomeView | null>(null);

/** The view this component renders inside (throws outside HomeShell: a programming error). */
export function useHomeView(): HomeView {
  const v = useContext(HomeViewContext);
  if (!v) throw new Error("useHomeView() must be used inside a home view (HomeShell)");
  return v;
}

/**
 * Call once at the top of a view with `true` when its first screen shows real content
 * (data loaded, or its query failed and the error state is on screen). `home_view_shown`
 * waits for this to report `ready_ms`; if it never comes, the event goes out after 15 s
 * (or when the visitor leaves) with `ready_ms: null`.
 */
export function useHomeViewReady(isReady: boolean) {
  const view = useContext(HomeViewContext);
  useEffect(() => {
    if (!isReady || !view) return;
    // after the browser has painted the ready state
    const id = requestAnimationFrame(() => ready(view));
    return () => cancelAnimationFrame(id);
  }, [isReady, view]);
}
