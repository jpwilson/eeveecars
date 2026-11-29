// The index route `/`: the shared header with the four view tabs, then the active view
// (each a lazy chunk from views.ts). Which view: a valid `?view=` wins, else the
// remembered/assigned one (homeState.ts). Unknown `view` values are dropped from the URL.
// Canonical, title and the crawler HTML are the same for every view (SEO.md, "Home views").
import { Suspense, useEffect, useLayoutEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import NavBar from "../components/NavBar";
import useDocumentTitle from "../hooks/useDocumentTitle";
import { HomeViewContext } from "./context";
import { show, leave, takePendingTab, ShowEntry } from "./engagement";
import { EXPERIMENT, HomeView, parseView } from "./experiment";
import { currentView, getHomeState, setCurrentView } from "./homeState";
import { VIEW_COMPONENTS } from "./views";
import "./tokens.css";

/** Same as the prerendered home page and app.html. */
export const HOME_TITLE = "EV Lineup — Every Electric Vehicle, Compared";

/** False until the first view of this page load has been shown. */
let firstShowDone = false;

function entryFor(view: HomeView, hasParam: boolean, initialLoad: boolean): { entry: ShowEntry; requestedAt: number } {
  const tab = takePendingTab(view);
  if (tab) return { entry: "tab", requestedAt: tab.at };
  const requestedAt = initialLoad ? 0 : performance.now();
  if (hasParam && initialLoad) return { entry: "link", requestedAt };
  const s = getHomeState();
  if (s && s.source === "random" && !s.first_shown_at && view === s.assigned) return { entry: "assigned", requestedAt };
  return { entry: "remembered", requestedAt };
}

export default function HomeShell() {
  useDocumentTitle(HOME_TITLE);
  const location = useLocation();
  const navigate = useNavigate();
  const params = new URLSearchParams(location.search);
  const raw = params.get("view");
  const param = parseView(raw);
  const view: HomeView = param ?? (EXPERIMENT.enabled ? currentView() : "lineup");
  // The first location of the app has key "default"; later ones are in-app navigations.
  // Going Back to that first entry restores the key "default", so it only counts as the
  // page load until the first show has happened (see firstShowDone below).
  const initialLoad = location.key === "default" && !firstShowDone;

  // Unknown ?view= values are dropped (other parameters are kept).
  useEffect(() => {
    if (raw === null || param) return;
    const next = new URLSearchParams(location.search);
    next.delete("view");
    const search = next.toString();
    navigate({ pathname: "/", search: search ? `?${search}` : "" }, { replace: true });
  }, [raw, param, location.search, navigate]);

  // A ?view= link becomes what bare / shows next time.
  useEffect(() => {
    if (param) setCurrentView(param);
  }, [param]);

  // Exposure and engagement (deduped for StrictMode in engagement.ts).
  useLayoutEffect(() => {
    const { entry, requestedAt } = entryFor(view, !!param, initialLoad);
    show(view, entry, requestedAt);
    // After this commit (a timer, so StrictMode's immediate remount still sees the page load).
    setTimeout(() => {
      firstShowDone = true;
    }, 0);
    return () => leave(view);
    // entry is decided when the view changes, not on every search change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  const View = VIEW_COMPONENTS[view];
  return (
    <HomeViewContext.Provider value={view}>
      <NavBar />
      <div data-home-view={view}>
        <Suspense fallback={<div className="evl-view-loading" aria-busy="true" />}>
          <View />
        </Suspense>
      </div>
    </HomeViewContext.Provider>
  );
}
