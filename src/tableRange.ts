/**
 * Cell ranges of a table in the designer, and Excel-like border presets applied to a range.
 * Rows are counted through header lines → the data row (one template row) → footer lines, in logical order
 * (a vertical table shows them as columns).
 */
import { layoutBand, type BoxStyle, type CellSide, type LineDef, type TableCell, type TablePart } from '@pdfjs-template/core'
import type { CellRef } from './state'

interface Owner {
  band: CellRef['band']
  /** Line within the band and field of the cell that is drawn there */
  line: number
  field: number
  /** Row range (through all bands) and field range it covers */
  r0: number
  r1: number
  f0: number
  f1: number
}

export interface CellRange {
  r1: number
  r2: number
  f1: number
  f2: number
}

/** Owner of every position (row, field) */
function ownerGrid(t: TablePart): Owner[][] {
  const n = t.columns.length
  const rows: Owner[][] = []
  const addBand = (band: CellRef['band'], lines: { size: number; cells: TableCell[] }[]) => {
    const base = rows.length
    lines.forEach(() => rows.push([]))
    for (const g of layoutBand(lines, n)) {
      const o: Owner = { band, line: g.line, field: g.field, r0: base + g.line, r1: base + g.line + g.lineSpan - 1, f0: g.field, f1: g.field + g.fieldSpan - 1 }
      for (let r = o.r0; r <= o.r1; r++) for (let f = o.f0; f <= o.f1; f++) rows[r][f] = o
    }
  }
  addBand('header', t.header)
  addBand('body', [{ size: t.rowSize, cells: t.columns.map(() => ({ text: '' })) }])
  addBand('footer', t.footer)
  return rows
}

export function rowOf(t: TablePart, c: CellRef): number {
  return c.band === 'header' ? c.line : c.band === 'body' ? t.header.length : t.header.length + 1 + c.line
}

/** The rectangle spanned by two cells, grown so that merged cells are inside it as a whole */
export function cellRange(t: TablePart, a: CellRef, b: CellRef = a): CellRange {
  const own = ownerGrid(t)
  const maxR = own.length - 1
  const maxF = t.columns.length - 1
  const clamp = (v: number, hi: number) => Math.max(0, Math.min(hi, v))
  const ra = clamp(rowOf(t, a), maxR)
  const rb = clamp(rowOf(t, b), maxR)
  const r: CellRange = { r1: Math.min(ra, rb), r2: Math.max(ra, rb), f1: clamp(Math.min(a.field, b.field), maxF), f2: clamp(Math.max(a.field, b.field), maxF) }
  for (let grew = true; grew; ) {
    grew = false
    for (let i = r.r1; i <= r.r2; i++)
      for (let f = r.f1; f <= r.f2; f++) {
        const o = own[i]?.[f]
        if (!o) continue
        if (o.r0 < r.r1 || o.r1 > r.r2 || o.f0 < r.f1 || o.f1 > r.f2) {
          r.r1 = Math.min(r.r1, o.r0)
          r.r2 = Math.max(r.r2, o.r1)
          r.f1 = Math.min(r.f1, o.f0)
          r.f2 = Math.max(r.f2, o.f1)
          grew = true
        }
      }
  }
  return r
}

/** Number of cells (merged cells count once) in a range */
export function rangeCellCount(t: TablePart, r: CellRange): number {
  const own = ownerGrid(t)
  const seen = new Set<Owner>()
  for (let i = r.r1; i <= r.r2; i++) for (let f = r.f1; f <= r.f2; f++) if (own[i]?.[f]) seen.add(own[i][f])
  return seen.size
}

export function inRange(t: TablePart, r: CellRange, c: CellRef): boolean {
  const row = rowOf(t, c)
  return row >= r.r1 && row <= r.r2 && c.field >= r.f1 && c.field <= r.f2
}

export type BorderPreset =
  | 'bottom'
  | 'top'
  | 'left'
  | 'right'
  | 'none'
  | 'all'
  | 'outline'
  | 'thickOutline'
  | 'inside'
  | 'insideH'
  | 'insideV'
  | 'doubleBottom'
  | 'reset'

const SIDE_KEY = { top: 'borderTop', right: 'borderRight', bottom: 'borderBottom', left: 'borderLeft' } as const

/**
 * Apply a border preset to a range (Excel-like). `pen` = the line to draw.
 * Edges inside the range are written on both cells; on the range's edge, the cell outside is also updated when it
 * sets that edge itself (so that the new line is what shows). `reset` clears the range's own settings.
 */
export function applyBorderPreset(t: TablePart, range: CellRange, preset: BorderPreset, pen: LineDef): TablePart {
  const own = ownerGrid(t)
  const v = t.direction === 'vertical'
  // Logical sides ↔ physical sides
  const [lineStart, lineEnd, fieldStart, fieldEnd]: CellSide[] = v ? ['left', 'right', 'top', 'bottom'] : ['top', 'bottom', 'left', 'right']
  const header = t.header.map((l) => ({ ...l, cells: l.cells.map((c) => ({ ...c })) }))
  const footer = t.footer.map((l) => ({ ...l, cells: l.cells.map((c) => ({ ...c })) }))
  const columns = t.columns.map((c) => ({ ...c }))
  const holder = (o: Owner): { style?: BoxStyle } | undefined =>
    o.band === 'body' ? columns[o.field] : (o.band === 'header' ? header : footer)[o.line]?.cells[o.field]
  const touched = new Set<Owner>()
  const styleOf = (o: Owner): BoxStyle => {
    const h = holder(o)!
    if (!touched.has(o)) {
      touched.add(o)
      // Copy the style; an older all-sides border becomes the four sides, so that it keeps showing as before
      const s: BoxStyle = { ...h.style }
      if (s.border) {
        for (const k of Object.values(SIDE_KEY)) s[k] ??= s.border
        delete s.border
      }
      h.style = s
    }
    return h.style!
  }
  const hasSide = (o: Owner, side: CellSide) => {
    const s = holder(o)?.style
    return !!(s && (s[SIDE_KEY[side]] || s.border))
  }
  const write = (o: Owner | undefined, side: CellSide, line: LineDef | undefined) => {
    if (!o || !holder(o)) return
    const s = styleOf(o)
    if (line) s[SIDE_KEY[side]] = { ...line }
    else delete s[SIDE_KEY[side]]
  }
  const none: LineDef = { ...pen, style: 'none' }
  const thick: LineDef = { ...pen, style: 'solid', width: Math.max(1.5, pen.width) }
  const dbl: LineDef = { ...pen, style: 'double', width: Math.max(1.5, pen.width) }
  const { r1, r2, f1, f2 } = range

  /** Edge between rows (logical) at row position `r` (before row r), across fields f1…f2 */
  const rowEdge = (r: number, line: LineDef | undefined) => {
    for (let f = f1; f <= f2; f++) {
      const up = own[r - 1]?.[f]
      const down = own[r]?.[f]
      if (up && up === down) continue
      const inside = (row: number) => row >= r1 && row <= r2
      if (inside(r - 1) || (up && hasSide(up, lineEnd) && line !== undefined)) write(up, lineEnd, line)
      if (inside(r) || (down && hasSide(down, lineStart) && line !== undefined)) write(down, lineStart, line)
    }
  }
  /** Edge between fields at field position `f` (before field f), along rows r1…r2 */
  const fieldEdge = (f: number, line: LineDef | undefined) => {
    for (let r = r1; r <= r2; r++) {
      const left = own[r]?.[f - 1]
      const right = own[r]?.[f]
      if (left && left === right) continue
      const inside = (field: number) => field >= f1 && field <= f2
      if (inside(f - 1) || (left && hasSide(left, fieldEnd) && line !== undefined)) write(left, fieldEnd, line)
      if (inside(f) || (right && hasSide(right, fieldStart) && line !== undefined)) write(right, fieldStart, line)
    }
  }
  // Physical edges of the range → logical edges
  const top = (l: LineDef | undefined) => (v ? fieldEdge(f1, l) : rowEdge(r1, l))
  const bottom = (l: LineDef | undefined) => (v ? fieldEdge(f2 + 1, l) : rowEdge(r2 + 1, l))
  const left = (l: LineDef | undefined) => (v ? rowEdge(r1, l) : fieldEdge(f1, l))
  const right = (l: LineDef | undefined) => (v ? rowEdge(r2 + 1, l) : fieldEdge(f2 + 1, l))
  const insideH = (l: LineDef | undefined) => {
    if (v) for (let f = f1 + 1; f <= f2; f++) fieldEdge(f, l)
    else for (let r = r1 + 1; r <= r2; r++) rowEdge(r, l)
  }
  const insideV = (l: LineDef | undefined) => {
    if (v) for (let r = r1 + 1; r <= r2; r++) rowEdge(r, l)
    else for (let f = f1 + 1; f <= f2; f++) fieldEdge(f, l)
  }
  const outline = (l: LineDef | undefined) => (top(l), bottom(l), left(l), right(l))

  switch (preset) {
    case 'top':
      top(pen)
      break
    case 'bottom':
      bottom(pen)
      break
    case 'left':
      left(pen)
      break
    case 'right':
      right(pen)
      break
    case 'outline':
      outline(pen)
      break
    case 'thickOutline':
      outline(thick)
      break
    case 'doubleBottom':
      bottom(dbl)
      break
    case 'insideH':
      insideH(pen)
      break
    case 'insideV':
      insideV(pen)
      break
    case 'inside':
      insideH(pen)
      insideV(pen)
      break
    case 'all':
      outline(pen)
      insideH(pen)
      insideV(pen)
      break
    case 'none':
      outline(none)
      insideH(none)
      insideV(none)
      break
    case 'reset':
      // Clear the range's own sides (the cells outside keep theirs)
      for (let r = r1; r <= r2; r++)
        for (let f = f1; f <= f2; f++) {
          const o = own[r]?.[f]
          if (!o || !holder(o)) continue
          const s = styleOf(o)
          for (const k of Object.values(SIDE_KEY)) delete s[k]
        }
      break
  }
  // Drop styles left empty
  for (const o of touched) {
    const h = holder(o)!
    if (h.style && !Object.values(h.style).some((x) => x !== undefined)) delete h.style
  }
  return { ...t, header, footer, columns }
}
