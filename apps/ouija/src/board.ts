// Ouija board geometry — the single source of truth for target positions.
// Imported by the server reducer and the browser renderer so both always agree
// on which letter the planchette is over.
//
// Coordinates are normalised to [0, 1] in both axes; the renderer maps them
// onto a 1000 × 600 SVG viewBox.

export interface BoardTarget {
  /** "A"–"Z", "0"–"9", "YES", "NO" or "GOODBYE". */
  label: string;
  cx: number;
  cy: number;
}

export interface Point {
  x: number;
  y: number;
}

/** How close (normalised units) the planchette must be to a target to summon it. */
export const PROXIMITY = 0.06;

/** Where the planchette rests when nobody has a hand on the board. */
export const REST_POSITION: Point = { x: 0.5, y: 0.45 };

export const BOARD_TARGETS: readonly BoardTarget[] = [
  // A–M: upper arc
  { label: "A", cx: 0.08, cy: 0.26 },
  { label: "B", cx: 0.14, cy: 0.22 },
  { label: "C", cx: 0.2, cy: 0.19 },
  { label: "D", cx: 0.26, cy: 0.17 },
  { label: "E", cx: 0.32, cy: 0.16 },
  { label: "F", cx: 0.38, cy: 0.15 },
  { label: "G", cx: 0.44, cy: 0.15 },
  { label: "H", cx: 0.5, cy: 0.15 },
  { label: "I", cx: 0.56, cy: 0.15 },
  { label: "J", cx: 0.62, cy: 0.15 },
  { label: "K", cx: 0.68, cy: 0.16 },
  { label: "L", cx: 0.74, cy: 0.17 },
  { label: "M", cx: 0.8, cy: 0.19 },
  // N–Z: lower arc
  { label: "N", cx: 0.14, cy: 0.38 },
  { label: "O", cx: 0.2, cy: 0.34 },
  { label: "P", cx: 0.26, cy: 0.31 },
  { label: "Q", cx: 0.32, cy: 0.3 },
  { label: "R", cx: 0.38, cy: 0.29 },
  { label: "S", cx: 0.44, cy: 0.29 },
  { label: "T", cx: 0.5, cy: 0.29 },
  { label: "U", cx: 0.56, cy: 0.29 },
  { label: "V", cx: 0.62, cy: 0.3 },
  { label: "W", cx: 0.68, cy: 0.31 },
  { label: "X", cx: 0.74, cy: 0.34 },
  { label: "Y", cx: 0.8, cy: 0.37 },
  { label: "Z", cx: 0.86, cy: 0.4 },
  // 1–9, 0: number row
  { label: "1", cx: 0.14, cy: 0.54 },
  { label: "2", cx: 0.22, cy: 0.54 },
  { label: "3", cx: 0.3, cy: 0.54 },
  { label: "4", cx: 0.38, cy: 0.54 },
  { label: "5", cx: 0.46, cy: 0.54 },
  { label: "6", cx: 0.54, cy: 0.54 },
  { label: "7", cx: 0.62, cy: 0.54 },
  { label: "8", cx: 0.7, cy: 0.54 },
  { label: "9", cx: 0.78, cy: 0.54 },
  { label: "0", cx: 0.86, cy: 0.54 },
  // Words
  { label: "YES", cx: 0.25, cy: 0.74 },
  { label: "NO", cx: 0.5, cy: 0.74 },
  { label: "GOODBYE", cx: 0.75, cy: 0.74 },
];

/** Average position of the given points, or null when there are none. */
export function centroid(points: readonly Point[]): Point | null {
  if (points.length === 0) return null;
  let x = 0;
  let y = 0;
  for (const p of points) {
    x += p.x;
    y += p.y;
  }
  return { x: x / points.length, y: y / points.length };
}

/** The target within PROXIMITY of `p` that is closest to it, or null. */
export function targetAt(p: Point): BoardTarget | null {
  let best: BoardTarget | null = null;
  let bestDist = Infinity;
  for (const t of BOARD_TARGETS) {
    const d = Math.hypot(p.x - t.cx, p.y - t.cy);
    if (d < bestDist) {
      bestDist = d;
      best = t;
    }
  }
  return best !== null && bestDist <= PROXIMITY ? best : null;
}
