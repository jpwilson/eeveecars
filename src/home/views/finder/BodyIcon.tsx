// Small body-style silhouettes for the Finder's body chips (decorative: aria-hidden).
// The first five are the approved mock's; the rest follow the same 50x23 grid.
const PATHS: Record<string, string> = {
  suv: "M3 18V11q1-5 6-5h22q4 0 7 4l6 1.4q3 .8 3 3.6V18Z",
  sedan: "M3 18v-2.5q0-2.5 3-3.3L12 11q5-5 11-5h5q4 0 8 4.3L44 11.5q3 .7 3 3.5V18Z",
  hatchback: "M3 18v-3q0-2.6 3-3.4L11 10q4-4 10-4h8q4 0 7 5l6 1q4 .8 4 3.6V18Z",
  pickup: "M3 18v-7h20l1.5-4.5q.6-1.5 2.5-1.5h8q3 0 5 4l5 1.2q2 .5 2 3.3V18Z",
  minivan: "M3 18V8q0-4 5-4h29q4 0 6 5l3 4q1 1.5 1 3V18Z",
  van: "M3 18V8q0-4 5-4h29q4 0 6 5l3 4q1 1.5 1 3V18Z",
  coupe: "M3 18v-2.5q0-2.5 3-3.3L13 11q5-4.5 11-4.5h3q4 0 9 4.5L44 12q3 .7 3 3.5V18Z",
  wagon: "M3 18v-3q0-2.6 3-3.4L11 10q4-4 10-4h17q3 0 4 3l2 3q3 .8 3 3.6V18Z",
  convertible: "M3 18v-3q0-2.5 3-3l10-1.5 4-3h2l-2 3h18q3 .5 7 2q3 1 3 3.5V18Z",
  microcar: "M8 18V10q1-5 7-5h12q5 0 8 5l3 3q2 1.5 2 3V18Z",
};

export function BodyIcon({ body }: { body: string }) {
  const d = PATHS[body] ?? PATHS.sedan;
  return (
    <svg className="fv-chip__svg" viewBox="0 0 50 23" fill="currentColor" aria-hidden="true" focusable="false">
      <path d={d} />
      <circle cx="13" cy="18" r="3.6" stroke="#fff" strokeWidth="1.6" />
      <circle cx="37" cy="18" r="3.6" stroke="#fff" strokeWidth="1.6" />
    </svg>
  );
}
