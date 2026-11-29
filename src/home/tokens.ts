// Design tokens shared by the four home views. The CSS custom properties in tokens.css
// carry the same values (tests/home/tokens.test.ts checks they match), and src/theme.ts
// exposes them to Chakra as `evl.*` colours and radii. Pure: no runtime imports.
export const EVL_TOKENS = {
  /** fills and large type (3:1 on white is fine for those) */
  "--evl-green": "#16a34a",
  /** green text, and buttons with white text (white on #16a34a fails AA for body text) */
  "--evl-green-ink": "#12863d",
  "--evl-green-soft": "#e9f6ee",
  "--evl-ink": "#0c0f13",
  "--evl-ink-2": "#444b55",
  /** captions and secondary text (6.1:1 on white; --evl-green-ink is 4.7:1) */
  "--evl-muted": "#5c636e",
  "--evl-hairline": "#e4e4de",
  "--evl-hairline-2": "#d3d3cb",
  "--evl-bg": "#ffffff",
  "--evl-bg-soft": "#f5f5f1",
  "--evl-r-card": "18px",
  "--evl-r-pill": "999px",
  "--evl-gutter": "clamp(16px, 4vw, 56px)",
  "--evl-max": "1320px",
  "--evl-font-sans": 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  "--evl-focus": "0 0 0 3px rgba(22, 163, 74, 0.45)",
} as const;

export type EvlToken = keyof typeof EVL_TOKENS;
