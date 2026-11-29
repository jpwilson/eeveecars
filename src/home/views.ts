// The four home views, each its own lazy chunk (Lineup too, so no view has a head start).
// `loadView` memoises the import: main.tsx starts the chosen view's download alongside
// React, a tab's hover/focus prefetches, and React.lazy reuses the same promise.
import { ComponentType, LazyExoticComponent, lazy } from "react";
import { HomeView } from "./experiment";

type ViewModule = { default: ComponentType };

const loaders: Record<HomeView, () => Promise<ViewModule>> = {
  lineup: () => import("./views/lineup/LineupView"),
  magazine: () => import("./views/magazine/MagazineView"),
  finder: () => import("./views/finder/FinderView"),
  showroom: () => import("./views/showroom/ShowroomView"),
};

const cache: Partial<Record<HomeView, Promise<ViewModule>>> = {};

export function loadView(view: HomeView): Promise<ViewModule> {
  let p = cache[view];
  if (!p) {
    p = loaders[view]().catch((e) => {
      delete cache[view]; // a failed chunk can be retried
      throw e;
    });
    cache[view] = p;
  }
  return p;
}

/** Start downloading a view's chunk; errors surface later, when it renders. */
export function preloadView(view: HomeView) {
  loadView(view).catch(() => undefined);
}

export const VIEW_COMPONENTS: Record<HomeView, LazyExoticComponent<ComponentType>> = {
  lineup: lazy(() => loadView("lineup")),
  magazine: lazy(() => loadView("magazine")),
  finder: lazy(() => loadView("finder")),
  showroom: lazy(() => loadView("showroom")),
};
