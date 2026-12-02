import {
  detectVariables,
  layoutBand,
  lineBox,
  movePart,
  pageSizeMm,
  normalizeTable,
  syncLines,
  tableDesignSize,
  type Part,
  type Section,
  type TableCell,
  type TableLine,
  type TablePart,
  type TemplateDesign,
} from '@pdfjs-template/core'
import { useCallback, useMemo, useReducer } from 'react'

export interface CellRef {
  band: 'header' | 'body' | 'footer'
  line: number
  field: number
}

export interface Selection {
  sectionId?: string
  /** The primary part (in a multi-selection, the last one picked = the reference for size matching) */
  partId?: string
  cell?: CellRef
  /** Other corner of a cell range (Shift+click / Shift+drag); the range is cell … cellTo */
  cellTo?: CellRef
  /** Multi-selection (within one section, two or more parts) */
  partIds?: string[]
}

/** IDs of the selected parts */
export function selectedIds(sel: Selection): string[] {
  return sel.partIds?.length ? sel.partIds : sel.partId ? [sel.partId] : []
}

interface History {
  past: TemplateDesign[]
  present: TemplateDesign
  future: TemplateDesign[]
}

type Action =
  | { type: 'set'; design: TemplateDesign; merge?: boolean }
  | { type: 'reset'; design: TemplateDesign }
  | { type: 'undo' }
  | { type: 'redo' }

const LIMIT = 100

/** On every change, update table sizes and the variable list */
export function finalize(d: TemplateDesign): TemplateDesign {
  const sections = d.sections.map((s) => {
    const parts0 = s.parts.map((p) => {
      if (p.type !== 'table') return p
      const t = normalizeTable(p)
      const size = tableDesignSize(t)
      return t.w === size.w && t.h === size.h && t.header === p.header && t.footer === p.footer ? p : { ...t, w: size.w, h: size.h }
    })
    // Move attached line ends to their targets
    const parts = syncLines(parts0)
    // Grow the section so that its parts fit
    const height = Math.max(s.height, ...parts.map((p) => p.y + p.h))
    return { ...s, height, parts }
  })
  const next = { ...d, sections }
  return { ...next, variables: detectVariables(next) }
}

function reducer(h: History, a: Action): History {
  switch (a.type) {
    case 'set':
      if (a.design === h.present) return h
      if (a.merge) return { ...h, present: a.design, future: [] }
      return { past: [...h.past, h.present].slice(-LIMIT), present: a.design, future: [] }
    case 'reset':
      return { past: [], present: a.design, future: [] }
    case 'undo':
      if (!h.past.length) return h
      return { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] }
    case 'redo':
      if (!h.future.length) return h
      return { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) }
  }
}

export function useDesignHistory(initial: () => TemplateDesign) {
  const [h, dispatch] = useReducer(reducer, undefined, () => ({ past: [], present: finalize(initial()), future: [] }))
  /** merge = true does not push a history entry (continuous updates while dragging, etc.) */
  const set = useCallback((d: TemplateDesign, merge = false) => dispatch({ type: 'set', design: finalize(d), merge }), [])
  const reset = useCallback((d: TemplateDesign) => dispatch({ type: 'reset', design: finalize(d) }), [])
  const undo = useCallback(() => dispatch({ type: 'undo' }), [])
  const redo = useCallback(() => dispatch({ type: 'redo' }), [])
  return useMemo(
    () => ({ design: h.present, set, reset, undo, redo, canUndo: h.past.length > 0, canRedo: h.future.length > 0 }),
    [h, set, reset, undo, redo],
  )
}

/* ---------- Immutable update helpers ---------- */

export function updateSection(d: TemplateDesign, id: string, fn: (s: Section) => Section): TemplateDesign {
  return { ...d, sections: d.sections.map((s) => (s.id === id ? fn(s) : s)) }
}

export function updatePart(d: TemplateDesign, sectionId: string, partId: string, fn: (p: Part) => Part): TemplateDesign {
  return updateSection(d, sectionId, (s) => ({ ...s, parts: s.parts.map((p) => (p.id === partId ? fn(p) : p)) }))
}

export function findPart(d: TemplateDesign, sel: Selection): { section: Section; part: Part } | null {
  const section = d.sections.find((s) => s.id === sel.sectionId)
  const part = section?.parts.find((p) => p.id === sel.partId)
  return section && part ? { section, part } : null
}

/** Keep the section order (header → content → footer) */
export function orderSections(sections: Section[]): Section[] {
  const rank = { header: 0, content: 1, footer: 2 }
  return [...sections].sort((a, b) => rank[a.kind] - rank[b.kind])
}

export type ZOrder = 'front' | 'forward' | 'backward' | 'back'

/** Change the stacking order (later parts in `parts` are drawn on top) */
export function movePartZ(d: TemplateDesign, sectionId: string, partId: string, op: ZOrder): TemplateDesign {
  return updateSection(d, sectionId, (s) => {
    const i = s.parts.findIndex((p) => p.id === partId)
    if (i < 0) return s
    const parts = [...s.parts]
    const [p] = parts.splice(i, 1)
    const j = op === 'front' ? parts.length : op === 'back' ? 0 : op === 'forward' ? Math.min(parts.length, i + 1) : Math.max(0, i - 1)
    parts.splice(j, 0, p)
    return { ...s, parts }
  })
}

export type AlignOp = 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom' | 'hdist' | 'vdist' | 'width' | 'height' | 'size'

/** Parts whose size can be changed (tables are sized by their columns, lines by their ends) */
export const resizable = (p: Part) => p.type !== 'table' && p.type !== 'line'

/** Align several parts. Positions align to the selection's edges / center; sizes match the reference part (baseId) */
export function alignParts(d: TemplateDesign, sectionId: string, ids: string[], op: AlignOp, baseId?: string): TemplateDesign {
  return updateSection(d, sectionId, (s) => {
    const sel = s.parts.filter((p) => ids.includes(p.id))
    if (sel.length < 2) return s
    const minX = Math.min(...sel.map((p) => p.x))
    const maxX = Math.max(...sel.map((p) => p.x + p.w))
    const minY = Math.min(...sel.map((p) => p.y))
    const maxY = Math.max(...sel.map((p) => p.y + p.h))
    const base = sel.find((p) => p.id === baseId) ?? sel[0]
    const next = new Map<string, Part>()
    const dist = (axis: 'x' | 'y') => {
      const size = axis === 'x' ? 'w' : 'h'
      const sorted = [...sel].sort((a, b) => a[axis] + a[size] / 2 - (b[axis] + b[size] / 2))
      const total = sorted.reduce((n, p) => n + p[size], 0)
      const span = axis === 'x' ? maxX - minX : maxY - minY
      const gap = (span - total) / (sorted.length - 1)
      let pos = axis === 'x' ? minX : minY
      for (const p of sorted) {
        next.set(p.id, axis === 'x' ? movePart(p, pos, p.y) : movePart(p, p.x, pos))
        pos += p[size] + gap
      }
    }
    if (op === 'hdist') dist('x')
    else if (op === 'vdist') dist('y')
    else
      for (const p of sel) {
        let q = p
        switch (op) {
          case 'left':
            q = movePart(p, minX, p.y)
            break
          case 'hcenter':
            q = movePart(p, (minX + maxX) / 2 - p.w / 2, p.y)
            break
          case 'right':
            q = movePart(p, maxX - p.w, p.y)
            break
          case 'top':
            q = movePart(p, p.x, minY)
            break
          case 'vcenter':
            q = movePart(p, p.x, (minY + maxY) / 2 - p.h / 2)
            break
          case 'bottom':
            q = movePart(p, p.x, maxY - p.h)
            break
          default:
            if (!resizable(p)) break
            q = { ...p, w: op === 'height' ? p.w : base.w, h: op === 'width' ? p.h : base.h }
        }
        if (q !== p) next.set(p.id, q)
      }
    return { ...s, parts: s.parts.map((p) => next.get(p.id) ?? p) }
  })
}

/* ---------- Editing shared properties (multi-selection) ---------- */

const isPlain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== typeof b || !a || !b || typeof a !== 'object') return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const ka = Object.keys(a as object).filter((k) => (a as Record<string, unknown>)[k] !== undefined)
  const kb = Object.keys(b as object).filter((k) => (b as Record<string, unknown>)[k] !== undefined)
  if (ka.length !== kb.length) return false
  return ka.every((k) => deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
}

/** An object keeping only the values that all items share (others are undefined; nested objects are compared per property) */
export function commonOf<T extends object>(items: T[]): Partial<T> {
  const out: Record<string, unknown> = {}
  const keys = new Set(items.flatMap((x) => Object.keys(x)))
  for (const k of keys) {
    const vals = items.map((x) => (x as Record<string, unknown>)[k])
    if (vals.every((v) => deepEqual(v, vals[0]))) out[k] = vals[0]
    else if (vals.every(isPlain)) out[k] = commonOf(vals as Record<string, unknown>[])
  }
  return out as Partial<T>
}

/** Apply to `target` only the properties that changed from `before` to `after` */
export function applyDiff<T>(target: T, before: unknown, after: unknown): T {
  const out: Record<string, unknown> = { ...(target as Record<string, unknown>) }
  const b = isPlain(before) ? before : {}
  const a = isPlain(after) ? after : {}
  for (const k of new Set([...Object.keys(b), ...Object.keys(a)])) {
    if (deepEqual(a[k], b[k])) continue
    if (isPlain(a[k]) && isPlain(b[k])) out[k] = applyDiff(isPlain(out[k]) ? out[k] : {}, b[k], a[k])
    else if (a[k] === undefined) delete out[k]
    else out[k] = a[k]
  }
  return out as T
}

/** Move a table column (with its header / footer cells) from index `from` to index `to` (positions in the result) */
export function moveTableColumn(t: TablePart, from: number, to: number): TablePart {
  const n = t.columns.length
  if (from === to || from < 0 || to < 0 || from >= n || to >= n) return t
  const order = t.columns.map((_, i) => i)
  const [x] = order.splice(from, 1)
  order.splice(to, 0, x)
  return {
    ...t,
    columns: order.map((i) => t.columns[i]),
    header: reorderBand(t.header, order),
    footer: reorderBand(t.footer, order),
  }
}

/**
 * Reorder the cells of header / footer lines (`order` = original field indices in their new order), keeping merged cells:
 * a merged cell spans the run of columns it still covers next to each other (the first run, when the move splits it;
 * the rest become plain cells).
 */
function reorderBand(lines: TableLine[], order: number[]): TableLine[] {
  const n = order.length
  // Owner of every position (line, field) = the cell drawn there
  const owner = lines.map(() => Array.from({ length: n }, () => ''))
  for (const g of layoutBand(lines, n))
    for (let a = 0; a < g.lineSpan; a++) for (let b = 0; b < g.fieldSpan; b++) owner[g.line + a][g.field + b] = `${g.line},${g.field}`
  const plain = (c: TableCell | undefined): TableCell => {
    const { colSpan: _c, rowSpan: _r, ...rest } = c ?? { text: '' }
    return rest
  }
  return lines.map((l, li) => {
    const cells: TableCell[] = []
    const placed = new Set<string>()
    for (let j = 0; j < n; ) {
      const key = owner[li][order[j]]
      let len = 1
      while (j + len < n && owner[li][order[j + len]] === key) len++
      const [ol, of] = key.split(',').map(Number)
      // The merged cell's own content goes only to its first run; its old position elsewhere becomes an empty cell
      const at = (p: number): TableCell => (ol === li && p === of ? { text: '' } : plain(l.cells[p]))
      if (ol === li && !placed.has(key)) {
        placed.add(key)
        cells.push({ ...plain(l.cells[of]), colSpan: len > 1 ? len : undefined, rowSpan: l.cells[of]?.rowSpan })
        for (let k = 1; k < len; k++) cells.push(at(order[j + k]))
      } else for (let k = 0; k < len; k++) cells.push(at(order[j + k]))
      j += len
    }
    return { ...l, cells }
  })
}

/** Where index `i` ends up after moving `from` to `to` */
export function movedIndex(i: number, from: number, to: number): number {
  if (i === from) return to
  if (from < to && i > from && i <= to) return i - 1
  if (to < from && i >= to && i < from) return i + 1
  return i
}

export type SectionFit = 'fullWidth' | 'centerH' | 'centerV'

/** Body width of a section (mm) */
export const sectionWidth = (d: TemplateDesign) => pageSizeMm(d.page).width - d.page.margin.left - d.page.margin.right

const r2 = (v: number) => Math.round(v * 100) / 100

/**
 * Scale a table's columns so that it is `W` wide, keeping their ratio, and put it at the left edge.
 * Horizontal: the field columns (the last one takes the rounding). Vertical: the header / footer columns and the data column width.
 */
function fitTableWidth(t: TablePart, W: number): TablePart {
  const cur = tableDesignSize(t).w
  if (!(cur > 0)) return movePart(t, 0, t.y)
  const k = W / cur
  let next: TablePart
  if (t.direction === 'horizontal') {
    const sizes = t.columns.map((c) => r2(c.size * k))
    sizes[sizes.length - 1] = r2(W - sizes.slice(0, -1).reduce((a, b) => a + b, 0))
    next = { ...t, columns: t.columns.map((c, i) => ({ ...c, size: sizes[i] })) }
  } else {
    const scale = (ls: TableLine[]) => ls.map((l) => ({ ...l, size: r2(l.size * k) }))
    next = { ...t, header: scale(t.header), footer: scale(t.footer), rowSize: r2(t.rowSize * k) }
  }
  const size = tableDesignSize(next)
  return { ...next, x: 0, w: size.w, h: size.h }
}

/**
 * Fit parts to the section.
 * fullWidth = full width (tables scale their columns, keeping their ratio) / centerH = center horizontally / centerV = center vertically.
 * With several parts, the group (the selection's bounding box) is centered as a whole and the arrangement is kept.
 */
export function fitToSection(d: TemplateDesign, sectionId: string, ids: string[], op: SectionFit): TemplateDesign {
  const W = sectionWidth(d)
  return updateSection(d, sectionId, (s) => {
    const sel = s.parts.filter((p) => ids.includes(p.id))
    if (!sel.length) return s
    const next = new Map<string, Part>()
    if (op === 'fullWidth') {
      for (const p of sel) {
        if (p.type === 'table') next.set(p.id, fitTableWidth(p, W))
        else if (p.type === 'line') {
          // Stretch lines horizontally to the body width (vertical lines are centered)
          const k = p.w > 0 ? W / p.w : 0
          const fx = (x: number) => (k ? (x - p.x) * k : W / 2)
          const start = { ...p.start, x: fx(p.start.x) }
          const end = { ...p.end, x: fx(p.end.x) }
          delete start.attach
          delete end.attach
          next.set(p.id, { ...p, start, end, ...lineBox(start, end) })
        } else next.set(p.id, { ...p, x: 0, w: W })
      }
    } else {
      const minX = Math.min(...sel.map((p) => p.x))
      const maxX = Math.max(...sel.map((p) => p.x + p.w))
      const minY = Math.min(...sel.map((p) => p.y))
      const maxY = Math.max(...sel.map((p) => p.y + p.h))
      const dx = op === 'centerH' ? (W - (maxX - minX)) / 2 - minX : 0
      const dy = op === 'centerV' ? (s.height - (maxY - minY)) / 2 - minY : 0
      for (const p of sel) next.set(p.id, movePart(p, p.x + dx, Math.max(0, p.y + dy)))
    }
    return { ...s, parts: s.parts.map((p) => next.get(p.id) ?? p) }
  })
}
