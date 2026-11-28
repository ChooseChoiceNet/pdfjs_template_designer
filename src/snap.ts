/** Snapping between parts (while dragging, stick to the edges / corners of nearby parts and to the section edges) */

export interface Box {
  x1: number
  y1: number
  x2: number
  y2: number
}

export interface SnapResult {
  /** Position correction (mm). Undefined for an axis that does not snap */
  dx?: number
  dy?: number
  /** Position of the guide line (section mm) */
  gx?: number
  gy?: number
}

/** Snapping is disabled while ⌘ (Mac) or Alt (others) is held */
export const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)
export const noSnapKey = (e: { metaKey: boolean; altKey: boolean }) => (IS_MAC ? e.metaKey : e.altKey)
export const NO_SNAP_LABEL = IS_MAC ? '⌘' : 'Alt'
/** Key that adds to the multi-selection (⌘ is used to disable snapping, so on Mac it is Shift only) */
export const additiveKey = (e: { shiftKey: boolean; ctrlKey: boolean }) => e.shiftKey || (!IS_MAC && e.ctrlKey)

interface Cand {
  adj: number
  at: number
}

const best = (cs: Cand[], th: number): Cand | undefined => {
  let b: Cand | undefined
  for (const c of cs) if (Math.abs(c.adj) <= th && (!b || Math.abs(c.adj) < Math.abs(b.adj))) b = c
  return b
}

/**
 * Snap `box` (the moving parts) to the edges of `targets` (other parts) and to the section edges.
 * - Snaps both when adjacent (left edge ↔ right edge) and when aligned (left edge ↔ left edge)
 * - Snaps to another part only when it is also near on the other axis
 * - When one part is snappable on both axes, it wins (corners meet)
 */
export function snapBox(box: Box, targets: Box[], section: { w: number; h: number }, th: number): SnapResult {
  type Pair = { x?: Cand; y?: Cand }
  const per: Pair[] = targets.map((t) => {
    const nearY = box.y1 <= t.y2 + th && box.y2 >= t.y1 - th
    const nearX = box.x1 <= t.x2 + th && box.x2 >= t.x1 - th
    return {
      x: nearY
        ? best(
            [
              { adj: t.x2 - box.x1, at: t.x2 },
              { adj: t.x1 - box.x2, at: t.x1 },
              { adj: t.x1 - box.x1, at: t.x1 },
              { adj: t.x2 - box.x2, at: t.x2 },
            ],
            th,
          )
        : undefined,
      y: nearX
        ? best(
            [
              { adj: t.y2 - box.y1, at: t.y2 },
              { adj: t.y1 - box.y2, at: t.y1 },
              { adj: t.y1 - box.y1, at: t.y1 },
              { adj: t.y2 - box.y2, at: t.y2 },
            ],
            th,
          )
        : undefined,
    }
  })
  // Corner: snappable to the same part on both axes
  let corner: Pair | undefined
  for (const p of per) {
    if (p.x && p.y && (!corner || Math.abs(p.x.adj) + Math.abs(p.y.adj) < Math.abs(corner.x!.adj) + Math.abs(corner.y!.adj))) corner = p
  }
  if (corner) return { dx: corner.x!.adj, dy: corner.y!.adj, gx: corner.x!.at, gy: corner.y!.at }
  // Per axis (the section edges are candidates too)
  const xs = per.flatMap((p) => (p.x ? [p.x] : []))
  const ys = per.flatMap((p) => (p.y ? [p.y] : []))
  xs.push({ adj: -box.x1, at: 0 }, { adj: section.w - box.x2, at: section.w })
  ys.push({ adj: -box.y1, at: 0 }, { adj: section.h - box.y2, at: section.h })
  const bx = best(xs, th)
  const by = best(ys, th)
  return { dx: bx?.adj, dy: by?.adj, gx: bx?.at, gy: by?.at }
}
