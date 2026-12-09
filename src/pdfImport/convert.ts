/**
 * Import a PDF page as a template: the page is broken down into parts.
 *
 *  - Rules enclosing cells        → table (or a rectangle shape for a single cell)
 *  - Other horizontal / vertical / diagonal lines → line
 *  - Filled rectangles, ellipses, rounded rectangles, diamonds, triangles → shape
 *  - Text                          → label (text in a cell / shape goes into it)
 *  - Everything else (raster images, curves, gradients, vertical text, …) → image parts cut out of the page.
 *    The page is rendered without the operations that became parts and without text, and each visible area
 *    becomes a transparent PNG (or a JPEG when opaque) placed at the same position.
 *
 * Positions are in mm from the top-left of the page; the template gets no margins and one content section,
 * so section coordinates are page coordinates.
 */
import {
  createEmptyDesign,
  createLine,
  line,
  newId,
  PAGE_SIZES,
  type BoxStyle,
  type FontDef,
  type HAlign,
  type ImagePart,
  type LineDef,
  type Part,
  type ShapeKind,
  type ShapePart,
  type TableCell,
  type TableLine,
  type TablePart,
  type TemplateDesign,
} from '@pdfjs-template/core'
import * as pdfjs from 'pdfjs-dist'
import { fontCss } from '../PartView'
import { analyzePage, cluster, lineText, nearestIndex, runsToLines, type CellBox, type FillRect, type PageLayout, type Segment, type TextItemBox, type TextRun, type VecPath } from './layout'

/** pt → mm */
const MM = 25.4 / 72
const mm = (pt: number) => Math.round(pt * MM * 100) / 100
/** Render scale of the cut-out images (3 = 216 dpi) */
const IMAGE_SCALE = 3
/** Longest side of the rendered page (px), to keep the canvas within browser limits */
const MAX_CANVAS = 8000

export interface PdfImportStats {
  labels: number
  tables: number
  shapes: number
  lines: number
  images: number
}

export interface PdfImportResult {
  design: TemplateDesign
  stats: PdfImportStats
}

export interface PdfImportOptions {
  /** Template name */
  name: string
  /** pdf.js CMaps (for PDFs whose fonts are not embedded) */
  cMapUrl?: string
}

/** Open a PDF for import (call `destroy()` on the result when done) */
export function openPdf(bytes: Uint8Array, cMapUrl?: string) {
  // fontExtraProperties: font names are needed to tell bold fonts
  return pdfjs.getDocument({ data: bytes, fontExtraProperties: true, ...(cMapUrl ? { cMapUrl, cMapPacked: true } : {}) })
}

/** Break page `pageNumber` (1-based) of `doc` down into a template */
export async function importPdfPage(doc: pdfjs.PDFDocumentProxy, pageNumber: number, opts: PdfImportOptions): Promise<PdfImportResult> {
  const page = await doc.getPage(pageNumber)
  try {
    // The page as it is drawn: what parts may show is checked against it
    const px = new PagePixels(await renderPage(page, TEXT_SCALE, () => true))
    const layout = await analyzePage(page, { checkText: (items) => checkText(page, items, px) })
    const b = new Builder(layout, px)
    b.build()
    const images = await cutOutImages(page, layout, b)
    // An image that lies on a filled shape (much larger than it) goes right above that shape, so that it
    // shows on it but stays under the shapes drawn on it
    const shapes: (ShapePart | ImagePart)[] = [...b.fillShapes, ...b.shapes]
    const back: ImagePart[] = []
    for (const img of images) {
      let at = -1
      shapes.forEach((s, k) => {
        if (s.type !== 'shape' || !s.fill || s.w * s.h < img.w * img.h * 2) return
        if (img.x >= s.x - 0.3 && img.y >= s.y - 0.3 && img.x + img.w <= s.x + s.w + 0.3 && img.y + img.h <= s.y + s.h + 0.3) at = k
      })
      if (at < 0) back.push(img)
      else shapes.splice(at + 1, 0, img)
    }
    const design = createEmptyDesign(opts.name)
    design.page = { ...design.page, ...pageSize(layout.width, layout.height), margin: { top: 0, right: 0, bottom: 0, left: 0 } }
    design.sections = [
      {
        id: newId('sec'),
        kind: 'content',
        height: Math.floor(mm(layout.height) * 10) / 10,
        // Stacking order: images at the back, then filled shapes, tables, lines and text on top
        parts: [...back, ...shapes, ...b.tables, ...b.lines, ...b.labels],
      },
    ]
    return {
      design,
      stats: {
        labels: b.labels.length,
        tables: b.tables.length,
        shapes: b.fillShapes.length + b.shapes.length,
        lines: b.lines.length,
        images: images.length,
      },
    }
  } finally {
    page.cleanup()
  }
}

/* ------------------------------------------------------------------ */
/* Page size                                                           */
/* ------------------------------------------------------------------ */

function pageSize(wPt: number, hPt: number): Pick<TemplateDesign['page'], 'size' | 'orientation' | 'width' | 'height'> {
  const w = mm(wPt)
  const h = mm(hPt)
  const orientation = w > h ? 'landscape' : 'portrait'
  for (const [name, [a, b]] of Object.entries(PAGE_SIZES)) {
    const [pw, ph] = orientation === 'landscape' ? [Math.max(a, b), Math.min(a, b)] : [Math.min(a, b), Math.max(a, b)]
    if (Math.abs(pw - w) < 1.5 && Math.abs(ph - h) < 1.5) {
      return { size: name as keyof typeof PAGE_SIZES, orientation, width: pw, height: ph }
    }
  }
  return { size: 'custom', orientation, width: Math.round(w * 10) / 10, height: Math.round(h * 10) / 10 }
}

/* ------------------------------------------------------------------ */
/* Geometry helpers                                                    */
/* ------------------------------------------------------------------ */

interface Box {
  x0: number
  y0: number
  x1: number
  y1: number
}

type Pt = [number, number]

const bboxOf = (pts: Pt[]): Box => {
  const xs = pts.map((p) => p[0])
  const ys = pts.map((p) => p[1])
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) }
}

const inside = (x: number, y: number, b: Box, tol = 0) => x >= b.x0 - tol && x <= b.x1 + tol && y >= b.y0 - tol && y <= b.y1 + tol

const area = (b: Box) => Math.max(0, b.x1 - b.x0) * Math.max(0, b.y1 - b.y0)

const overlapArea = (a: Box, b: Box) =>
  Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0))

/** Polyline edges of a path (closing edge included when closed) */
function edgesOf(p: VecPath): [Pt, Pt][] {
  const out: [Pt, Pt][] = []
  for (let i = 1; i < p.pts.length; i++) out.push([p.pts[i - 1], p.pts[i]])
  if (p.closed && p.pts.length > 2) out.push([p.pts[p.pts.length - 1], p.pts[0]])
  return out.filter(([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]) > 0.01)
}

const isAxisEdge = ([a, b]: [Pt, Pt]) => Math.abs(a[1] - b[1]) < 0.8 || Math.abs(a[0] - b[0]) < 0.8

/** Points of a closed polyline without duplicates (the closing point removed) */
function vertices(pts: Pt[]): Pt[] {
  const out: Pt[] = []
  for (const p of pts) if (!out.length || Math.hypot(out[out.length - 1][0] - p[0], out[out.length - 1][1] - p[1]) > 0.6) out.push(p)
  if (out.length > 2 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) < 0.6) out.pop()
  // Drop points on a straight line between their neighbors
  for (let i = 0; out.length > 3 && i < out.length; ) {
    const a = out[(i - 1 + out.length) % out.length]
    const c = out[(i + 1) % out.length]
    const p = out[i]
    const cross = (c[0] - a[0]) * (p[1] - a[1]) - (c[1] - a[1]) * (p[0] - a[0])
    if (Math.abs(cross) < Math.hypot(c[0] - a[0], c[1] - a[1]) * 0.6) out.splice(i, 1)
    else i++
  }
  return out
}

const isAxisRect = (pts: Pt[]) => {
  const b = bboxOf(pts)
  return pts.every((p) => (Math.abs(p[0] - b.x0) < 0.6 || Math.abs(p[0] - b.x1) < 0.6) && (Math.abs(p[1] - b.y0) < 0.6 || Math.abs(p[1] - b.y1) < 0.6))
}

/** Shape of a closed path, or null when it is none of the supported ones */
function classifyShape(p: VecPath): { kind: ShapeKind; box: Box; radius?: number } | null {
  const box = bboxOf(p.pts)
  const w = box.x1 - box.x0
  const h = box.y1 - box.y0
  if (w < 2 || h < 2) return null
  if (p.curved) {
    const cx = (box.x0 + box.x1) / 2
    const cy = (box.y0 + box.y1) / 2
    const ellipse = p.pts.every((q) => {
      const v = ((q[0] - cx) / (w / 2)) ** 2 + ((q[1] - cy) / (h / 2)) ** 2
      return v > 0.8 && v < 1.2
    })
    if (ellipse) return { kind: 'ellipse', box }
    // Rounded rectangle: straight parts on all four sides, corners cut by the radius
    const tol = Math.max(0.8, Math.min(w, h) * 0.04)
    const onTop = p.pts.filter((q) => Math.abs(q[1] - box.y0) < tol)
    const onBottom = p.pts.filter((q) => Math.abs(q[1] - box.y1) < tol)
    const onLeft = p.pts.filter((q) => Math.abs(q[0] - box.x0) < tol)
    const onRight = p.pts.filter((q) => Math.abs(q[0] - box.x1) < tol)
    if (!onTop.length || !onBottom.length || !onLeft.length || !onRight.length) return null
    const r = Math.min(...onTop.map((q) => q[0])) - box.x0
    const r2 = Math.min(...onLeft.map((q) => q[1])) - box.y0
    const radius = Math.max(0, Math.min((r + r2) / 2, Math.min(w, h) / 2))
    // Every point must lie on the rounded outline
    const ok = p.pts.every((q) => {
      const dx = Math.max(box.x0 + radius - q[0], 0, q[0] - (box.x1 - radius))
      const dy = Math.max(box.y0 + radius - q[1], 0, q[1] - (box.y1 - radius))
      if (dx === 0 && dy === 0) return Math.min(q[0] - box.x0, box.x1 - q[0], q[1] - box.y0, box.y1 - q[1]) < tol
      return Math.abs(Math.hypot(dx, dy) - radius) < Math.max(tol, radius * 0.2)
    })
    return ok ? { kind: 'roundRect', box, radius: mm(radius) } : null
  }
  const v = vertices(p.pts)
  const at = (q: Pt, x: number, y: number) => Math.abs(q[0] - x) < Math.max(1.5, w * 0.06) && Math.abs(q[1] - y) < Math.max(1.5, h * 0.06)
  const cx = (box.x0 + box.x1) / 2
  const cy = (box.y0 + box.y1) / 2
  if (v.length === 4) {
    if (isAxisRect(v)) return { kind: 'rect', box }
    const mids: Pt[] = [[cx, box.y0], [box.x1, cy], [cx, box.y1], [box.x0, cy]]
    if (mids.every((m) => v.some((q) => at(q, m[0], m[1])))) return { kind: 'diamond', box }
  }
  if (v.length === 3) {
    if (v.some((q) => at(q, cx, box.y0)) && v.some((q) => at(q, box.x0, box.y1)) && v.some((q) => at(q, box.x1, box.y1))) return { kind: 'triangle', box }
    if (v.some((q) => at(q, box.x0, box.y0)) && v.some((q) => at(q, box.x0, box.y1)) && v.some((q) => at(q, box.x1, box.y1))) {
      return { kind: 'rightTriangle', box }
    }
  }
  return null
}

/* ------------------------------------------------------------------ */
/* Text style                                                          */
/* ------------------------------------------------------------------ */

const roundSize = (pt: number) => Math.round(pt * 2) / 2

function fontOf(runs: TextRun[]): FontDef {
  const size = roundSize(Math.max(...runs.map((r) => r.size)))
  const f: FontDef = { size }
  if (runs.every((r) => r.bold)) f.bold = true
  if (runs.every((r) => r.italic)) f.italic = true
  if (runs.filter((r) => r.serif).length * 2 > runs.length) f.family = 'mincho'
  const color = runs[0].color
  if (color && color !== '#000000') f.color = color
  return f
}

/** Horizontal alignment of text inside a box, from the free space on both sides */
function alignIn(runs: TextRun[], b: Box): HAlign {
  const left = Math.min(...runs.map((r) => r.x0)) - b.x0
  const right = b.x1 - Math.max(...runs.map((r) => r.x1))
  const size = Math.max(...runs.map((r) => r.size))
  if (Math.abs(left - right) < Math.max(2, size * 0.6)) return 'center'
  return right < left ? 'right' : 'left'
}

/* ------------------------------------------------------------------ */
/* Builder                                                             */
/* ------------------------------------------------------------------ */

class Builder {
  readonly labels: Part[] = []
  readonly tables: TablePart[] = []
  readonly shapes: ShapePart[] = []
  /** Filled rectangles (drawn under everything else) */
  readonly fillShapes: ShapePart[] = []
  readonly lines: Part[] = []
  /** Drawing operations whose every subpath became a part (left out of the cut-out images) */
  readonly consumedOps = new Set<number>()
  /** Areas of text that stays as an image (vertical / rotated text) */
  readonly textImageAreas: Box[] = []

  private readonly usedFills = new Set<FillRect>()
  private readonly usedRuns = new Set<TextRun>()

  private readonly L: PageLayout
  private readonly px: PagePixels

  constructor(layout: PageLayout, px: PagePixels) {
    this.L = layout
    this.px = px
  }

  build() {
    this.cells()
    this.paths()
    this.fills()
    this.segments()
    this.texts()
  }

  /* ---------- Tables (cells enclosed by rules) ---------- */

  private cells() {
    const cells = this.L.cells
    const parent = cells.map((_, i) => i)
    const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])))
    const touch = (a: CellBox, b: CellBox) => {
      const tol = 1.5
      const xOverlap = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)
      const yOverlap = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0)
      return (
        (yOverlap > 1 && (Math.abs(a.x1 - b.x0) < tol || Math.abs(b.x1 - a.x0) < tol)) ||
        (xOverlap > 1 && (Math.abs(a.y1 - b.y0) < tol || Math.abs(b.y1 - a.y0) < tol))
      )
    }
    for (let i = 0; i < cells.length; i++) {
      for (let j = i + 1; j < cells.length; j++) if (touch(cells[i], cells[j])) parent[find(i)] = find(j)
    }
    const groups = new Map<number, CellBox[]>()
    cells.forEach((c, i) => {
      const r = find(i)
      groups.set(r, [...(groups.get(r) ?? []), c])
    })
    for (const g of groups.values()) {
      if (g.length === 1) this.boxShape(g[0])
      else this.table(g)
    }
  }

  /** The rule on one side of a cell (and mark it as used) */
  private edge(c: Box, side: 'top' | 'right' | 'bottom' | 'left'): LineDef | undefined {
    const horizontal = side === 'top' || side === 'bottom'
    const pos = side === 'top' ? c.y0 : side === 'bottom' ? c.y1 : side === 'left' ? c.x0 : c.x1
    const [a, b] = horizontal ? [c.x0, c.x1] : [c.y0, c.y1]
    const list = horizontal ? this.L.hLines : this.L.vLines
    let best: Segment | undefined
    let bestLen = 0
    for (const s of list) {
      const at = horizontal ? s.y0 : s.x0
      if (Math.abs(at - pos) > 2) continue
      const [s0, s1] = horizontal ? [s.x0, s.x1] : [s.y0, s.y1]
      const len = Math.min(b, s1) - Math.max(a, s0)
      if (len <= 0) continue
      this.markSegment(s, a, b)
      if (len > bestLen) {
        best = s
        bestLen = len
      }
    }
    return best ? line(Math.round(best.width * 100) / 100, 'solid', best.color) : undefined
  }

  /** Parts of each segment covered by cell edges / shapes; a segment covered almost entirely is not a line part */
  private readonly covered = new Map<Segment, [number, number][]>()

  private markSegment(s: Segment, a: number, b: number) {
    const list = this.covered.get(s) ?? []
    list.push([a, b])
    this.covered.set(s, list)
  }

  private fillIn(b: Box): string | undefined {
    for (const f of this.L.fills) {
      if (this.usedFills.has(f)) continue
      if (overlapArea(f, b) >= area(b) * 0.8 && area(f) <= area(b) * 1.3) {
        this.usedFills.add(f)
        return f.color
      }
    }
    return undefined
  }

  private cellStyle(c: CellBox): BoxStyle {
    const s: BoxStyle = { vAlign: 'middle' }
    if (c.runs.length) {
      s.font = fontOf(c.runs)
      const a = alignIn(c.runs, c)
      if (a !== 'left') s.align = a
    }
    return s
  }

  /** A single enclosed box → rectangle shape (its text inside) */
  private boxShape(c: CellBox) {
    const sides = (['top', 'right', 'bottom', 'left'] as const).map((s) => this.edge(c, s))
    const stroke = sides.reduce<LineDef | undefined>((m, l) => (l && (!m || l.width > m.width) ? l : m), undefined) ?? line(0.5)
    c.runs.forEach((r) => this.usedRuns.add(r))
    const style = this.cellStyle(c)
    this.shapes.push({
      id: newId('part'),
      type: 'shape',
      shape: 'rect',
      x: mm(c.x0),
      y: mm(c.y0),
      w: mm(c.x1 - c.x0),
      h: mm(c.y1 - c.y0),
      fill: this.fillIn(c),
      stroke,
      text: c.text,
      style: { ...style, align: style.align ?? 'left' },
    })
  }

  private table(group: CellBox[]) {
    const xs = cluster(group.flatMap((c) => [c.x0, c.x1]), 1.5)
    const ys = cluster(group.flatMap((c) => [c.y0, c.y1]), 1.5)
    const nx = xs.length - 1
    const ny = ys.length - 1
    if (nx < 1 || ny < 1) return
    const none = line(0, 'none')
    const filler = (): TableCell => ({ text: '', style: { borderTop: none, borderRight: none, borderBottom: none, borderLeft: none } })
    const grid: TableCell[][] = Array.from({ length: ny }, () => Array.from({ length: nx }, filler))
    for (const c of group) {
      const i0 = nearestIndex(xs, c.x0)
      const i1 = nearestIndex(xs, c.x1)
      const j0 = nearestIndex(ys, c.y0)
      const j1 = nearestIndex(ys, c.y1)
      if (i1 <= i0 || j1 <= j0) continue
      c.runs.forEach((r) => this.usedRuns.add(r))
      const style: BoxStyle = this.cellStyle(c)
      const [top, right, bottom, left] = (['top', 'right', 'bottom', 'left'] as const).map((s) => this.edge(c, s) ?? none)
      Object.assign(style, { borderTop: top, borderRight: right, borderBottom: bottom, borderLeft: left })
      const bg = this.fillIn(c)
      if (bg) style.bg = bg
      const cell: TableCell = { text: c.text, style }
      if (i1 - i0 > 1) cell.colSpan = i1 - i0
      if (j1 - j0 > 1) cell.rowSpan = j1 - j0
      grid[j0][i0] = cell
    }
    const header: TableLine[] = grid.map((cells, j) => ({ size: mm(ys[j + 1] - ys[j]), cells }))
    this.tables.push({
      id: newId('part'),
      type: 'table',
      x: mm(xs[0]),
      y: mm(ys[0]),
      w: mm(xs[nx] - xs[0]),
      h: mm(ys[ny] - ys[0]),
      style: {},
      direction: 'horizontal',
      dataVar: '',
      columns: Array.from({ length: nx }, (_, i) => ({ id: newId('col'), size: mm(xs[i + 1] - xs[i]), field: `col${i + 1}` })),
      header,
      footer: [],
      rowSize: 7,
      minRows: 0,
      repeatHeader: false,
      outerBorder: line(0.5),
      innerBorder: line(0.5),
      headerStyle: {},
      bodyStyle: {},
      footerStyle: {},
    })
  }

  /* ---------- Vector paths ---------- */

  private paths() {
    const byOp = new Map<number, VecPath[]>()
    for (const p of this.L.paths) byOp.set(p.op, [...(byOp.get(p.op) ?? []), p])
    const skipped = new Set(this.L.skippedOps)
    for (const [op, paths] of byOp) {
      const results = paths.map((p) => this.path(p))
      if (!skipped.has(op) && results.every(Boolean)) this.consumedOps.add(op)
    }
  }

  /** Turn one path into parts. false = it cannot be (left to the cut-out images) */
  private path(p: VecPath): boolean {
    // White paths are not parts, but they stay in the cut-out images: they may cover what is drawn under them
    if (!p.stroke && !p.fill) return false
    const edges = edgesOf(p)
    const axis = !p.curved && edges.every(isAxisEdge)
    // Painting covered by something drawn later is left to the cut-out images (drawn with what covers it)
    if (p.fill ? !this.px.fillShows(bboxOf(p.pts), 'rect', p.fill, p.closed && !p.curved && isAxisRect(p.pts) ? 0.4 : 0.25) : !this.px.strokeShows(edges, p.stroke!)) {
      return false
    }
    if (axis) {
      // Handled by the rule / filled rectangle analysis (lines, tables, filled rectangles)
      if (!p.fill) return true
      return isAxisRect(p.pts)
    }
    if (p.closed) {
      const s = classifyShape(p)
      if (!s) return false
      this.addShape(s.kind, s.box, p, s.radius)
      // Its horizontal / vertical sides are not separate lines
      for (const e of edges.filter(isAxisEdge)) this.coverEdge(e)
      return true
    }
    // Open polyline without curves: its diagonal segments become lines (horizontal / vertical ones are rules already)
    if (!p.curved && p.stroke && !p.fill && edges.length <= 8) {
      for (const [a, b] of edges) {
        if (isAxisEdge([a, b])) continue
        this.lines.push(createLine(mm(a[0]), mm(a[1]), mm(b[0]), mm(b[1]), line(Math.round(p.width * 100) / 100, p.dashed ? 'dashed' : 'solid', p.stroke)))
      }
      return true
    }
    return false
  }

  private coverEdge([a, b]: [Pt, Pt]) {
    const horizontal = Math.abs(a[1] - b[1]) < 0.8
    const list = horizontal ? this.L.hLines : this.L.vLines
    const pos = horizontal ? (a[1] + b[1]) / 2 : (a[0] + b[0]) / 2
    const [lo, hi] = horizontal ? [Math.min(a[0], b[0]), Math.max(a[0], b[0])] : [Math.min(a[1], b[1]), Math.max(a[1], b[1])]
    for (const s of list) {
      if (Math.abs((horizontal ? s.y0 : s.x0) - pos) > 1) continue
      this.markSegment(s, lo, hi)
    }
  }

  private addShape(kind: ShapeKind, box: Box, p: VecPath, radius?: number) {
    const stroke = p.stroke ? line(Math.round(p.width * 100) / 100, p.dashed ? 'dashed' : 'solid', p.stroke) : line(0, 'none')
    // The fill and the outline are often drawn as two paths: merge them
    const same = this.shapes.find(
      (s) => s.shape === kind && Math.abs(s.x - mm(box.x0)) < 0.5 && Math.abs(s.y - mm(box.y0)) < 0.5 && Math.abs(s.w - mm(box.x1 - box.x0)) < 0.8 && Math.abs(s.h - mm(box.y1 - box.y0)) < 0.8,
    )
    const fill = p.fill ?? (p.whiteFill && p.stroke ? '#ffffff' : undefined)
    if (same) {
      if (fill && !same.fill) same.fill = fill
      if (p.stroke && same.stroke.style === 'none') same.stroke = stroke
      return
    }
    const shape: ShapePart = {
      id: newId('part'),
      type: 'shape',
      shape: kind,
      x: mm(box.x0),
      y: mm(box.y0),
      w: mm(box.x1 - box.x0),
      h: mm(box.y1 - box.y0),
      fill,
      stroke,
      text: '',
      style: { align: 'center', vAlign: 'middle' },
    }
    if (radius !== undefined) shape.radius = radius
    this.shapes.push(shape)
  }

  /* ---------- Filled rectangles ---------- */

  private fills() {
    for (const f of this.L.fills) {
      if (this.usedFills.has(f)) continue
      if (!this.px.fillShows(f, 'rect', f.color, 0.4)) continue
      this.fillShapes.push({
        id: newId('part'),
        type: 'shape',
        shape: 'rect',
        x: mm(f.x0),
        y: mm(f.y0),
        w: mm(f.x1 - f.x0),
        h: mm(f.y1 - f.y0),
        fill: f.color,
        stroke: line(0, 'none'),
        text: '',
        style: { align: 'center', vAlign: 'middle' },
      })
    }
  }

  /* ---------- Rules that are not part of a table / shape ---------- */

  private segments() {
    const covered = (s: Segment) => {
      const parts = this.covered.get(s)
      if (!parts) return false
      const horizontal = s.y0 === s.y1
      const [a, b] = horizontal ? [s.x0, s.x1] : [s.y0, s.y1]
      // Length of the union of the covered intervals
      const iv = parts.map(([x, y]) => [Math.max(a, x), Math.min(b, y)]).filter(([x, y]) => y > x).sort((p, q) => p[0] - q[0])
      let len = 0
      let end = -Infinity
      for (const [x, y] of iv) {
        if (y <= end) continue
        len += y - Math.max(x, end)
        end = y
      }
      return len >= (b - a) * 0.9 - 1
    }
    for (const s of [...this.L.hLines, ...this.L.vLines]) {
      if (covered(s)) continue
      if (!this.px.strokeShows([[[s.x0, s.y0], [s.x1, s.y1]]], s.color)) continue
      this.lines.push(createLine(mm(s.x0), mm(s.y0), mm(s.x1), mm(s.y1), line(Math.round(s.width * 100) / 100, 'solid', s.color)))
    }
  }

  /* ---------- Text ---------- */

  private texts() {
    const free = this.L.freeRuns.filter((r) => !this.usedRuns.has(r))
    // Text inside a shape goes into the shape
    const rest: TextRun[] = []
    for (const r of free) {
      if (r.vertical) {
        this.textImageAreas.push({ x0: r.x0 - 1, y0: r.y0 - 1, x1: r.x1 + 1, y1: r.y1 + 1 })
        continue
      }
      const cx = (r.x0 + r.x1) / 2
      const cy = (r.y0 + r.y1) / 2
      // Only text that fits in the shape (not text that merely overlaps it)
      const shape = this.shapes.find(
        (s) =>
          s.shape !== 'rect' &&
          inside(cx * MM, cy * MM, { x0: s.x, y0: s.y, x1: s.x + s.w, y1: s.y + s.h }) &&
          r.x0 * MM >= s.x - 0.5 &&
          r.x1 * MM <= s.x + s.w + 0.5 &&
          r.y0 * MM >= s.y - 0.5 &&
          r.y1 * MM <= s.y + s.h + 0.5,
      )
      if (shape) {
        ;(shape as ShapePart & { _runs?: TextRun[] })._runs = [...((shape as ShapePart & { _runs?: TextRun[] })._runs ?? []), r]
        continue
      }
      rest.push(r)
    }
    for (const s of this.shapes as (ShapePart & { _runs?: TextRun[] })[]) {
      if (!s._runs) continue
      s.text = runsToLines(s._runs).map(lineText).join('\n')
      s.style = { ...s.style, font: fontOf(s._runs) }
      delete s._runs
    }
    for (const para of paragraphs(rest)) this.labels.push(labelOf(para))
  }
}

let measureCtx: CanvasRenderingContext2D | null = null

/** Width (pt) of `text` in the font the designer shows (the bundled fonts are registered as CSS fonts) */
function measureText(text: string, f: FontDef): number {
  measureCtx ??= document.createElement('canvas').getContext('2d')
  if (!measureCtx) return 0
  const size = f.size ?? 10
  // Measure at 10× and scale down, for precision
  measureCtx.font = `${f.italic ? 'italic ' : ''}${f.bold ? 700 : 400} ${size * 10}px ${fontCss(f.family)}`
  return measureCtx.measureText(text).width / 10
}

/** Group runs into paragraphs: lines starting at the same x with the same style and normal line spacing */
function paragraphs(runs: TextRun[]): TextRun[][] {
  const sorted = [...runs].sort((a, b) => a.base - b.base || a.x0 - b.x0)
  const out: TextRun[][] = []
  for (const r of sorted) {
    const para = out.find((p) => {
      const last = p[p.length - 1]
      const gap = r.base - last.base
      return (
        Math.abs(last.x0 - r.x0) < 2 &&
        Math.abs(last.size - r.size) < 0.5 &&
        last.bold === r.bold &&
        gap > r.size * 0.9 &&
        gap < r.size * 1.8
      )
    })
    if (para) para.push(r)
    else out.push([r])
  }
  return out
}

function labelOf(runs: TextRun[]): Part {
  const font = fontOf(runs)
  const size = font.size ?? 10
  const x0 = Math.min(...runs.map((r) => r.x0))
  const x1 = Math.max(...runs.map((r) => r.x1))
  // The renderer puts the first baseline at top + 0.985 × size (line height 1.25 × size)
  const top = runs[0].base - size * 0.985
  const lineH = runs.length > 1 ? (runs[runs.length - 1].base - runs[0].base) / (runs.length - 1) : size * 1.25
  const lh = size * 1.25
  const text = runs.map((r) => r.text).join('\n')
  // Fonts differ from the original: make the box as wide as the text in the template's font, with some room
  const measured = Math.max(...runs.map((r) => measureText(r.text, font)))
  const w = Math.max(x1 - x0, measured) * 1.05 + size * 0.5
  return {
    id: newId('part'),
    type: 'label',
    x: mm(x0),
    y: mm(top),
    w: mm(w),
    h: mm(Math.max(lh, lineH) * runs.length),
    text,
    style: { font, padding: 0, vAlign: 'top' },
  }
}

/* ------------------------------------------------------------------ */
/* Text color and visibility                                           */
/* ------------------------------------------------------------------ */

/** Scale of the renders used to check text */
const TEXT_SCALE = 2

/**
 * Check the text items against how the page is drawn. Returns each item's color, or null for an item that
 * cannot be seen: invisible text (render mode 3, OCR layers), text clipped away, and text covered by
 * images or fills drawn after it.
 *
 * Items that do not overlap are drawn together, alone (their own text operations only, with clipping but
 * no paths, images or shadings), so that the pixels in an item's box are its own glyphs. An item is visible
 * when it leaves pixels and most of them look the same on the fully drawn page.
 */
/** Whether operation `i` only sets state (draws nothing itself) */
function notPainting(i: number, o: OpList): boolean {
  const { OPS } = pdfjs
  const fn = o.fnArray[i]
  if (fn === OPS.constructPath) {
    const p = (o.argsArray[i] as unknown[])[0] as number
    return ![OPS.stroke, OPS.closeStroke, OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke].includes(p)
  }
  return ![
    OPS.showText,
    OPS.showSpacedText,
    OPS.nextLineShowText,
    OPS.nextLineSetSpacingShowText,
    OPS.paintImageXObject,
    OPS.paintImageXObjectRepeat,
    OPS.paintInlineImageXObject,
    OPS.paintInlineImageXObjectGroup,
    OPS.paintImageMaskXObject,
    OPS.paintImageMaskXObjectGroup,
    OPS.paintImageMaskXObjectRepeat,
    OPS.paintSolidColorImageMask,
    OPS.shadingFill,
  ].includes(fn)
}

async function checkText(page: pdfjs.PDFPageProxy, items: TextItemBox[], px: PagePixels): Promise<(string | null)[]> {
  const { OPS } = pdfjs
  const TEXT = new Set<number>([OPS.showText, OPS.showSpacedText, OPS.nextLineShowText, OPS.nextLineSetSpacingShowText])

  // Batches of items that do not overlap. Items whose operations are unknown go together in a last
  // batch drawn with all text (their boxes may then hold other glyphs too)
  const overlap = (a: Box, b: Box) => a.x0 < b.x1 - 0.5 && b.x0 < a.x1 - 0.5 && a.y0 < b.y1 - 0.5 && b.y0 < a.y1 - 0.5
  const batches: { items: number[]; ops: Set<number> | null }[] = []
  const unknown: number[] = []
  items.forEach((it, i) => {
    if (!it.ops.length) return unknown.push(i)
    let b = batches.find((x) => x.items.every((j) => !overlap(items[j], it)))
    if (!b) batches.push((b = { items: [], ops: new Set() }))
    b.items.push(i)
    it.ops.forEach((op) => b.ops!.add(op))
  })
  if (unknown.length) batches.push({ items: unknown, ops: null })

  const { W, H, data: f } = px
  const out: (string | null)[] = items.map(() => null)
  for (const batch of batches) {
    const only = batch.ops
    const canvas = await renderPage(page, TEXT_SCALE, (i, o) => (TEXT.has(o.fnArray[i]) ? !only || only.has(i) : notPainting(i, o)))
    const t = canvas.getContext('2d')!.getImageData(0, 0, W, H).data
    for (const i of batch.items) out[i] = inkColor(items[i], t, f, W, H)
  }
  return out
}

/** The page as it is drawn (at TEXT_SCALE), to check what parts would show */
class PagePixels {
  readonly W: number
  readonly H: number
  readonly data: Uint8ClampedArray

  constructor(canvas: HTMLCanvasElement) {
    this.W = canvas.width
    this.H = canvas.height
    this.data = canvas.getContext('2d')!.getImageData(0, 0, this.W, this.H).data
  }

  /**
   * Whether the pixel at (x, y) pt looks like `hex` (transparent = the white page). With `near`, the closest
   * of the pixels around it counts (thin lines are drawn anti-aliased, a little off their position)
   */
  private looksLike(x: number, y: number, hex: string, near = 0): boolean {
    const cr = Number.parseInt(hex.slice(1, 3), 16)
    const cg = Number.parseInt(hex.slice(3, 5), 16)
    const cb = Number.parseInt(hex.slice(5, 7), 16)
    const px0 = Math.round(x * TEXT_SCALE)
    const py0 = Math.round(y * TEXT_SCALE)
    for (let dy = -near; dy <= near; dy++) {
      for (let dx = -near; dx <= near; dx++) {
        const px = Math.min(this.W - 1, Math.max(0, px0 + dx))
        const py = Math.min(this.H - 1, Math.max(0, py0 + dy))
        const k = (py * this.W + px) * 4
        const [r, g, b] = this.data[k + 3] < 128 ? [255, 255, 255] : [this.data[k], this.data[k + 1], this.data[k + 2]]
        if ((r - cr) ** 2 + (g - cg) ** 2 + (b - cb) ** 2 < 90 * 90) return true
      }
    }
    return false
  }

  /**
   * Whether a fill of `hex` shows in box `b`: samples a grid over its middle (`spread` = half of the sampled
   * part of the width / height) — text drawn on the fill may hide a few samples
   */
  fillShows(b: Box, _kind: 'rect', hex: string, spread = 0.4): boolean {
    const cx = (b.x0 + b.x1) / 2
    const cy = (b.y0 + b.y1) / 2
    const w = (b.x1 - b.x0) * spread
    const h = (b.y1 - b.y0) * spread
    let n = 0
    let ok = 0
    for (let i = -2; i <= 2; i++) {
      for (let j = -2; j <= 2; j++) {
        n++
        if (this.looksLike(cx + (w * i) / 2, cy + (h * j) / 2, hex)) ok++
      }
    }
    return ok >= n * 0.6
  }

  /** Whether a stroke of `hex` shows along the edges (sampled at a few points of each) */
  strokeShows(edges: [Pt, Pt][], hex: string): boolean {
    let n = 0
    let ok = 0
    for (const [a, b] of edges.slice(0, 24)) {
      for (const t of [0.25, 0.5, 0.75]) {
        n++
        if (this.looksLike(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, hex, 1)) ok++
      }
    }
    return !n || ok >= n * 0.6
  }
}

/** Color of the glyph pixels of `b` in `t` (text only), or null when there are none or they are hidden in `f` (full page) */
function inkColor(b: Box, t: Uint8ClampedArray, f: Uint8ClampedArray, W: number, H: number): string | null {
  const x0 = Math.max(0, Math.floor(b.x0 * TEXT_SCALE))
  const y0 = Math.max(0, Math.floor(b.y0 * TEXT_SCALE))
  const x1 = Math.min(W, Math.ceil(b.x1 * TEXT_SCALE))
  const y1 = Math.min(H, Math.ceil(b.y1 * TEXT_SCALE))
  let ink = 0
  let seen = 0
  let cr = 0
  let cg = 0
  let cb = 0
  let solid = 0
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const k = (y * W + x) * 4
      const a = t[k + 3]
      if (a < 128) continue
      // An anti-aliased edge pixel is mixed with what is under it on the page: allow for that
      const w = a / 255
      ink += w
      const dr = t[k] - f[k]
      const dg = t[k + 1] - f[k + 1]
      const db = t[k + 2] - f[k + 2]
      const tol = 70 + (1 - w) * 441
      if (f[k + 3] > 0 && dr * dr + dg * dg + db * db < tol * tol) seen += w
      if (a > 230) {
        cr += t[k]
        cg += t[k + 1]
        cb += t[k + 2]
        solid++
      }
    }
  }
  if (!ink || seen < ink * 0.4) return null
  if (!solid) return '#000000'
  // Anti-aliasing makes black glyphs a little gray: snap dark grays to black
  if (Math.max(cr, cg, cb) / solid < 40) return '#000000'
  const hex = (v: number) => Math.round(v / solid).toString(16).padStart(2, '0')
  return `#${hex(cr)}${hex(cg)}${hex(cb)}`
}

/* ------------------------------------------------------------------ */
/* Cut-out images                                                      */
/* ------------------------------------------------------------------ */

async function cutOutImages(page: pdfjs.PDFPageProxy, layout: PageLayout, b: Builder): Promise<ImagePart[]> {
  const { OPS } = pdfjs
  const TEXT_OPS = new Set<number>([OPS.showText, OPS.showSpacedText, OPS.nextLineShowText, OPS.nextLineSetSpacingShowText])
  const scale = Math.min(IMAGE_SCALE, MAX_CANVAS / Math.max(layout.width, layout.height))
  const out: ImagePart[] = []

  // 1. Everything that did not become a part, without text
  const rest = await renderPage(page, scale, (i, ops) => !TEXT_OPS.has(ops.fnArray[i]) && !b.consumedOps.has(i))
  // What the parts draw under it: white is visible on a dark part
  const parts = await renderPage(page, scale, (i, ops) => b.consumedOps.has(i) || notPainting(i, ops))
  for (const r of visibleAreas(rest, scale, parts)) out.push(imagePart(rest, r, scale))

  // 2. Vertical / rotated text (cut out of the page with its text)
  if (b.textImageAreas.length) {
    const full = await renderPage(page, scale, (i) => !b.consumedOps.has(i))
    for (const a of mergeBoxes(b.textImageAreas, 2)) out.push(imagePart(full, a, scale))
  }
  return out
}

type OpList = Awaited<ReturnType<pdfjs.PDFPageProxy['getOperatorList']>>

async function renderPage(page: pdfjs.PDFPageProxy, scale: number, filter: (i: number, ops: OpList) => boolean) {
  const vp = page.getViewport({ scale })
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(vp.width)
  canvas.height = Math.ceil(vp.height)
  // Pass a context with alpha: given only the canvas, pdf.js draws into an opaque one
  const canvasContext = canvas.getContext('2d', { alpha: true, willReadFrequently: true })!
  await page.render({ canvas, canvasContext, viewport: vp, background: 'rgba(0,0,0,0)', operationsFilter: filter }).promise
  return canvas
}

/**
 * Areas (pt) of the canvas with visible pixels. Transparent and near-white pixels count as empty;
 * pixels closer than about 3 pt are joined into one area.
 */
function visibleAreas(canvas: HTMLCanvasElement, scale: number, under?: HTMLCanvasElement): Box[] {
  const { width, height } = canvas
  const data = canvas.getContext('2d')!.getImageData(0, 0, width, height).data
  const bg = under?.getContext('2d')!.getImageData(0, 0, width, height).data
  const B = Math.max(2, Math.round(scale * 1.5)) // block size (px)
  const gw = Math.ceil(width / B)
  const gh = Math.ceil(height / B)
  const occ = new Uint8Array(gw * gh)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const k = (y * width + x) * 4
      if (data[k + 3] < 16) continue
      if (data[k] > 240 && data[k + 1] > 240 && data[k + 2] > 240 && !(bg && bg[k + 3] > 128 && bg[k] + bg[k + 1] + bg[k + 2] < 600)) continue
      occ[Math.floor(y / B) * gw + Math.floor(x / B)] = 1
    }
  }
  // Connected blocks, joining neighbors up to 2 blocks apart
  const seen = new Uint8Array(gw * gh)
  const boxes: Box[] = []
  const R = 2
  for (let s = 0; s < occ.length; s++) {
    if (!occ[s] || seen[s]) continue
    const stack = [s]
    seen[s] = 1
    let bx0 = Infinity
    let by0 = Infinity
    let bx1 = -Infinity
    let by1 = -Infinity
    while (stack.length) {
      const c = stack.pop()!
      const cx = c % gw
      const cy = (c - cx) / gw
      bx0 = Math.min(bx0, cx)
      by0 = Math.min(by0, cy)
      bx1 = Math.max(bx1, cx)
      by1 = Math.max(by1, cy)
      for (let dy = -R; dy <= R; dy++) {
        for (let dx = -R; dx <= R; dx++) {
          const nx = cx + dx
          const ny = cy + dy
          if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue
          const n = ny * gw + nx
          if (occ[n] && !seen[n]) {
            seen[n] = 1
            stack.push(n)
          }
        }
      }
    }
    boxes.push({ x0: (bx0 * B) / scale, y0: (by0 * B) / scale, x1: Math.min(width, (bx1 + 1) * B) / scale, y1: Math.min(height, (by1 + 1) * B) / scale })
  }
  return mergeBoxes(boxes, 0)
}

/** Merge boxes that overlap (or are closer than `gap`) until none do */
function mergeBoxes(boxes: Box[], gap: number): Box[] {
  const list = boxes.map((b) => ({ ...b }))
  for (let changed = true; changed; ) {
    changed = false
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i]
        const c = list[j]
        if (a.x0 - gap <= c.x1 && c.x0 - gap <= a.x1 && a.y0 - gap <= c.y1 && c.y0 - gap <= a.y1) {
          list[i] = { x0: Math.min(a.x0, c.x0), y0: Math.min(a.y0, c.y0), x1: Math.max(a.x1, c.x1), y1: Math.max(a.y1, c.y1) }
          list.splice(j, 1)
          changed = true
          j--
        }
      }
    }
  }
  return list
}

function imagePart(canvas: HTMLCanvasElement, b: Box, scale: number): ImagePart {
  const px0 = Math.max(0, Math.floor(b.x0 * scale))
  const py0 = Math.max(0, Math.floor(b.y0 * scale))
  const px1 = Math.min(canvas.width, Math.ceil(b.x1 * scale))
  const py1 = Math.min(canvas.height, Math.ceil(b.y1 * scale))
  const w = Math.max(1, px1 - px0)
  const h = Math.max(1, py1 - py0)
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d')!
  ctx.drawImage(canvas, px0, py0, w, h, 0, 0, w, h)
  // Opaque areas (photos, etc.) are much smaller as JPEG; anything with transparency stays PNG
  const px = ctx.getImageData(0, 0, w, h).data
  let opaque = true
  for (let k = 3; k < px.length; k += 4) {
    if (px[k] < 255) {
      opaque = false
      break
    }
  }
  const src = opaque && w * h > 40000 ? c.toDataURL('image/jpeg', 0.9) : c.toDataURL('image/png')
  return {
    id: newId('part'),
    type: 'image',
    x: mm(px0 / scale),
    y: mm(py0 / scale),
    w: mm(w / scale),
    h: mm(h / scale),
    style: {},
    src,
    variable: '',
    fit: 'stretch',
  }
}
