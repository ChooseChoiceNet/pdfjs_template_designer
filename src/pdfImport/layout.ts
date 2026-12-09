/**
 * Layout analysis of a PDF page (shared with the PDF → Excel / Markdown converters it was ported from).
 *
 * All coordinates are in pt (1/72 inch) from the top-left of the page, with /Rotate applied.
 *  - Text: getTextContent items close to each other on the same line are merged into "text runs"
 *  - Rules: getOperatorList is followed with its CTM to collect horizontal / vertical segments and filled rectangles
 *  - Table cells: rectangles enclosed by rules on all four sides
 */
import * as pdfjs from 'pdfjs-dist'

type PdfPage = pdfjs.PDFPageProxy

export type Matrix = [number, number, number, number, number, number]

export interface TextRun {
  x0: number
  y0: number
  x1: number
  y1: number
  /** y of the baseline */
  base: number
  text: string
  size: number
  bold: boolean
  italic: boolean
  serif: boolean
  vertical: boolean
  /** Color as drawn (set when the text was checked against the rendered page) */
  color?: string
}

export interface Segment {
  /** Horizontal: y0 === y1, vertical: x0 === x1 */
  x0: number
  y0: number
  x1: number
  y1: number
  width: number
  color: string
}

export interface FillRect {
  x0: number
  y0: number
  x1: number
  y1: number
  color: string
}

export interface CellBox {
  x0: number
  y0: number
  x1: number
  y1: number
  runs: TextRun[]
  /** Text in the cell (lines separated by \n) */
  text: string
}

/** Vector path (curves are approximated by polylines) */
export interface VecPath {
  pts: [number, number][]
  closed: boolean
  curved: boolean
  /** Stroke color (null = not stroked) */
  stroke: string | null
  /** Fill color (null = not filled or white) */
  fill: string | null
  /** Filled white (with `fill` null) */
  whiteFill?: boolean
  width: number
  dashed: boolean
  /** Index of the drawing operation (in getOperatorList) */
  op: number
}

export interface PageLayout {
  pageNumber: number
  width: number
  height: number
  runs: TextRun[]
  hLines: Segment[]
  vLines: Segment[]
  fills: FillRect[]
  cells: CellBox[]
  /** Text that is in no cell */
  freeRuns: TextRun[]
  /** Shapes and lines */
  paths: VecPath[]
  /** Drawing operations with visible subpaths not recorded in `paths` (too large / too small / over the limit) */
  skippedOps: number[]
}

/* ------------------------------------------------------------------ */
/* Matrices and numbers                                                */
/* ------------------------------------------------------------------ */

/** Matrix applying m2 then m1 (same as pdf.js Util.transform) */
export function mul(m1: ArrayLike<number>, m2: ArrayLike<number>): Matrix {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ]
}

function apply(m: ArrayLike<number>, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
}

/** Merge close values; returns the representatives (averages) in ascending order */
export function cluster(values: number[], tol: number): number[] {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b)
  const out: number[] = []
  let group: number[] = []
  for (const v of sorted) {
    if (group.length && v - group[group.length - 1] > tol) {
      out.push(group.reduce((s, x) => s + x, 0) / group.length)
      group = []
    }
    group.push(v)
  }
  if (group.length) out.push(group.reduce((s, x) => s + x, 0) / group.length)
  return out
}

/** Index of the element of the ascending array arr closest to v */
export function nearestIndex(arr: number[], v: number): number {
  let lo = 0
  let hi = arr.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (arr[mid] < v) lo = mid + 1
    else hi = mid
  }
  if (lo > 0 && Math.abs(arr[lo - 1] - v) <= Math.abs(arr[lo] - v)) return lo - 1
  return lo
}

const CJK_RE = /[　-ヿ㐀-鿿豈-﫿＀-￯]/

export function isCjk(ch: string): boolean {
  return CJK_RE.test(ch)
}

/** Join two strings, with a space between Latin words */
export function joinText(a: string, b: string, spaced: boolean): string {
  if (!a) return b
  if (!b) return a
  if (!spaced || /\s$/.test(a) || /^\s/.test(b)) return a + b
  if (isCjk(a[a.length - 1]) && isCjk(b[0])) return a + b
  return `${a} ${b}`
}

/**
 * Join by the gap (pt). Between CJK text, a gap of 0.6 characters or more becomes a full-width space
 */
export function joinByGap(a: string, b: string, gap: number, size: number): string {
  if (a && b && gap > size * 0.6 && isCjk(a[a.length - 1]) && isCjk(b[0]) && !/\s$/.test(a)) return `${a}\u3000${b}`
  return joinText(a, b, gap > size * 0.18)
}

/** Normalize to '#rrggbb' */
function normColor(c: unknown): string | null {
  let hex: string | null = null
  if (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c)) hex = c.toLowerCase()
  else if (c && typeof c === 'object' && 'length' in c && (c as ArrayLike<number>).length >= 3) {
    const a = c as ArrayLike<number>
    hex = `#${[a[0], a[1], a[2]].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`
  }
  return hex
}

export function isWhitish(hex: string): boolean {
  const r = Number.parseInt(hex.slice(1, 3), 16)
  const g = Number.parseInt(hex.slice(3, 5), 16)
  const b = Number.parseInt(hex.slice(5, 7), 16)
  return r > 245 && g > 245 && b > 245
}

/* ------------------------------------------------------------------ */
/* Text                                                                */
/* ------------------------------------------------------------------ */

interface FontInfo {
  bold: boolean
  italic: boolean
  serif: boolean
}

function fontInfo(page: PdfPage, fontName: string, family: string): FontInfo {
  let name = ''
  let bold = false
  let italic = false
  let serif = /serif/i.test(family) && !/sans/i.test(family)
  try {
    if (page.commonObjs.has(fontName)) {
      const f = page.commonObjs.get(fontName) as {
        name?: string
        bold?: boolean
        black?: boolean
        italic?: boolean
        isSerifFont?: boolean
        fallbackName?: string
      }
      name = f.name ?? ''
      bold = !!(f.bold || f.black)
      italic = !!f.italic
      if (f.isSerifFont || f.fallbackName === 'serif') serif = true
    }
  } catch {
    // Font not loaded yet: guess from the name only
  }
  if (/bold|black|heavy|demi|semibold|w[6-9]\b|-w[6-9]|,bold/i.test(name)) bold = true
  if (/italic|oblique/i.test(name)) italic = true
  if (/mincho|minchou|明朝|serif|times|century|ming|song|batang/i.test(name) && !/sans|gothic/i.test(name))
    serif = true
  if (/gothic|ゴシック|sans|arial|helvetica|meiryo|メイリオ/i.test(name)) serif = false
  return { bold, italic, serif }
}

interface RawItem {
  x0: number
  x1: number
  y0: number
  y1: number
  base: number
  text: string
  size: number
  font: FontInfo
  vertical: boolean
  /** Text drawing operations the item comes from (indexes in getOperatorList) */
  ops: number[]
  color?: string
}

/**
 * Some PDFs map kanji to Kangxi / CJK radicals (⼒ for 力, ⾯ for 面) or to CJK compatibility ideographs
 * (U+F98A for 力): use the unified ideographs, which every Japanese font has
 */
const toIdeographs = (s: string) =>
  s
    .replace(/[\u2E80-\u2EFF\u2F00-\u2FDF\uF900-\uFAFF]/g, (c) => c.normalize('NFKC'))
    // Hyphenation point (drawn as a middle dot; Japanese fonts lack it)
    .replace(/\u2027/g, '\u30FB')

type OpList = Awaited<ReturnType<PdfPage['getOperatorList']>>

/**
 * The text drawing operations behind each getTextContent item. pdf.js builds the items from the text
 * operations in order, so the characters of both are matched in sequence (spaces ignored, as pdf.js adds some).
 */
function itemOps(items: readonly { str?: string }[], ops: OpList): number[][] {
  const { OPS } = pdfjs
  const TEXT = new Set<number>([OPS.showText, OPS.showSpacedText, OPS.nextLineShowText, OPS.nextLineSetSpacingShowText])
  const chars: { c: string; op: number }[] = []
  for (let i = 0; i < ops.fnArray.length; i++) {
    if (!TEXT.has(ops.fnArray[i])) continue
    const glyphs = (ops.argsArray[i] as unknown[]).find(Array.isArray) as ({ unicode?: string } | number | null)[] | undefined
    for (const g of glyphs ?? []) {
      if (!g || typeof g !== 'object') continue
      for (const c of toIdeographs(g.unicode ?? '').normalize('NFKC')) if (c.trim()) chars.push({ c, op: i })
    }
  }
  let p = 0
  return items.map((it) => {
    const found = new Set<number>()
    for (const c of toIdeographs(it.str ?? '').normalize('NFKC')) {
      if (!c.trim()) continue
      // Look a little ahead: text from annotations and the like is drawn but not in the text content
      for (let q = p; q < Math.min(chars.length, p + 400); q++) {
        if (chars[q].c === c) {
          found.add(chars[q].op)
          p = q + 1
          break
        }
      }
    }
    return [...found]
  })
}

async function extractItems(page: PdfPage, vt: Matrix, ops: OpList): Promise<RawItem[]> {
  const tc = await page.getTextContent({ includeMarkedContent: false })
  const items: RawItem[] = []
  const fontCache = new Map<string, FontInfo>()
  const opsOf = itemOps(tc.items as { str?: string }[], ops)

  for (const [index, it] of tc.items.entries()) {
    if (!('str' in it)) continue
    const str = toIdeographs(it.str)
    const itemOpList = opsOf[index]
    if (!str || !str.trim()) continue
    const style = tc.styles[it.fontName] ?? { ascent: 0.88, descent: -0.12, fontFamily: '' }
    let font = fontCache.get(it.fontName)
    if (!font) {
      font = fontInfo(page, it.fontName, style.fontFamily ?? '')
      fontCache.set(it.fontName, font)
    }
    const m = mul(vt, it.transform)
    const size = Math.hypot(m[2], m[3]) || Math.hypot(m[0], m[1])
    if (!(size > 0.5)) continue
    const ascent = style.ascent && style.ascent > 0.2 ? style.ascent : 0.88
    const descent = style.descent && style.descent < 0 ? style.descent : -0.12
    const dirLen = Math.hypot(m[0], m[1]) || 1
    const dx = m[0] / dirLen
    const dy = m[1] / dirLen
    const horizontal = Math.abs(dy) < 0.1 && dx > 0

    if (horizontal) {
      const x0 = m[4]
      const base = m[5]
      const width = it.width * (it.width > 0 ? 1 : 0)
      const w = width > 0 ? width : size * str.length * 0.6
      pushSplit(items, {
        x0,
        x1: x0 + w,
        y0: base - size * ascent,
        y1: base - size * descent,
        base,
        text: str,
        size,
        font,
        vertical: false,
        ops: itemOpList,
      })
    } else {
      // Vertical / rotated text: one run with its bounding box only
      const len = it.width > 0 ? it.width : size * str.length
      const [ex, ey] = [m[4] + dx * len, m[5] + dy * len]
      // (m[2], m[3]) points up the glyphs (one em); the descent goes the other way
      const xs = [m[4], ex, m[4] + m[2], ex + m[2], m[4] - m[2] * 0.25, ex - m[2] * 0.25]
      const ys = [m[5], ey, m[5] + m[3], ey + m[3], m[5] - m[3] * 0.25, ey - m[3] * 0.25]
      items.push({
        x0: Math.min(...xs),
        x1: Math.max(...xs),
        y0: Math.min(...ys),
        y1: Math.max(...ys),
        base: Math.min(...ys),
        text: str,
        size,
        font,
        vertical: true,
        ops: itemOpList,
      })
    }
  }
  return items
}

/** Split an item holding several columns separated by runs of spaces ("name     value") */
function pushSplit(out: RawItem[], item: RawItem) {
  const parts = item.text.split(/( {3,}|　{2,}|\t+)/)
  if (parts.length < 3) {
    out.push(item)
    return
  }
  const total = item.text.length
  const perChar = (item.x1 - item.x0) / total
  let offset = 0
  for (const part of parts) {
    if (part.trim()) {
      const lead = part.length - part.trimStart().length
      const text = part.trim()
      const x0 = item.x0 + (offset + lead) * perChar
      out.push({ ...item, x0, x1: x0 + text.length * perChar, text })
    }
    offset += part.length
  }
}

/** Merge items close to each other on the same line into runs */
/** Rough advance of a character, in units of the font size */
const advance = (c: string) => (/\s/.test(c) ? 0.35 : c.charCodeAt(0) >= 0x2e80 || /[\uFF01-\uFF60\u2460-\u24FF\u3000-\u303F]/.test(c) ? 1 : 0.55)

/**
 * Some PDFs draw a text with blanks and put the characters missing from its font into the blanks with
 * another font. Split such a text at the blanks that hold another item, so that the pieces join in order.
 */
function splitAtGaps(it: RawItem, all: RawItem[]): RawItem[] {
  if (!/\S\s+\S/.test(it.text)) return [it]
  const chars = [...it.text]
  const units = chars.map(advance)
  const total = units.reduce((a, b) => a + b, 0)
  const k = (it.x1 - it.x0) / total
  // x of each character
  const xs: number[] = []
  let x = it.x0
  for (const u of units) {
    xs.push(x)
    x += u * k
  }
  const filled = (a: number, b: number) =>
    all.some((o) => o !== it && o.text.trim() && Math.abs(o.base - it.base) < it.size * 0.35 && (o.x0 + o.x1) / 2 > a && (o.x0 + o.x1) / 2 < b)
  const out: RawItem[] = []
  let start = 0
  for (let i = 0; i < chars.length; i++) {
    if (!/\s/.test(chars[i])) continue
    let j = i
    while (j + 1 < chars.length && /\s/.test(chars[j + 1])) j++
    const gx0 = xs[i]
    const gx1 = j + 1 < chars.length ? xs[j + 1] : it.x1
    if (i > start && j + 1 < chars.length && filled(gx0 - it.size * 0.2, gx1 + it.size * 0.2)) {
      out.push({ ...it, text: chars.slice(start, i).join(''), x1: gx0 })
      start = j + 1
    }
    i = j
  }
  if (!out.length) return [it]
  out.push({ ...it, text: chars.slice(start).join(''), x0: xs[start] })
  return out
}

function buildRuns(items: RawItem[], vLines: Segment[] = []): TextRun[] {
  // A vertical rule between two texts (a table's column border) keeps them apart
  const ruled = (xa: number, xb: number, ya: number, yb: number) =>
    vLines.some((v) => v.x0 > xa - 0.5 && v.x0 < xb + 0.5 && v.y0 <= ya + 1 && v.y1 >= yb - 1)
  const toRun = (it: RawItem): TextRun => ({
    x0: it.x0,
    y0: it.y0,
    x1: it.x1,
    y1: it.y1,
    base: it.base,
    text: it.text,
    size: it.size,
    bold: it.font.bold,
    italic: it.font.italic,
    serif: it.font.serif,
    vertical: it.vertical,
    ...(it.color ? { color: it.color } : {}),
  })

  const vertical = items.filter((i) => i.vertical).map(toRun)
  const horiz = items.filter((i) => !i.vertical)

  // Remove overprinting (fake bold)
  const deduped: RawItem[] = []
  const seen = new Map<string, RawItem[]>()
  for (const it of horiz) {
    const key = `${it.text}@${Math.round(it.base)}`
    const same = seen.get(key) ?? []
    const prev = same.find((p) => Math.abs(p.x0 - it.x0) < Math.max(1.5, it.size * 0.15))
    if (prev) {
      prev.font = { ...prev.font, bold: true }
      continue
    }
    seen.set(key, [...same, it])
    deduped.push(...splitAtGaps(it, horiz))
  }

  // Group into lines (close baselines)
  const sorted = deduped.sort((a, b) => a.base - b.base || a.x0 - b.x0)
  const lines: RawItem[][] = []
  for (const it of sorted) {
    const line = lines.find(
      (l) => Math.abs(l[0].base - it.base) < Math.min(l[0].size, it.size) * 0.35,
    )
    if (line) line.push(it)
    else lines.push([it])
  }

  const runs: TextRun[] = []
  for (const line of lines) {
    line.sort((a, b) => a.x0 - b.x0)
    let cur: TextRun | null = null
    for (const it of line) {
      const size = Math.max(it.size, cur?.size ?? 0)
      const gap = cur ? it.x0 - cur.x1 : Infinity
      const sameStyle = cur && Math.abs(cur.size - it.size) < Math.max(1, size * 0.25) && cur.color === it.color
      if (cur && sameStyle && gap < size * 1.15 && gap > -size * 0.6 && !(gap > 0 && ruled(cur.x1, it.x0, Math.max(cur.y0, it.y0), Math.min(cur.y1, it.y1)))) {
        cur.text = joinByGap(cur.text, it.text, gap, size)
        cur.x1 = Math.max(cur.x1, it.x1)
        cur.y0 = Math.min(cur.y0, it.y0)
        cur.y1 = Math.max(cur.y1, it.y1)
        cur.bold = cur.bold && it.font.bold
        cur.size = Math.max(cur.size, it.size)
      } else {
        cur = toRun(it)
        runs.push(cur)
      }
    }
  }
  return [...runs, ...vertical].map((r) => ({ ...r, text: r.text.replace(/\s+$/, '') }))
}

/* ------------------------------------------------------------------ */
/* Rules and fills                                                     */
/* ------------------------------------------------------------------ */

type Ops = (typeof import('pdfjs-dist'))['OPS']

function paintOpSets(OPS: Ops) {
  return {
    STROKE_OPS: new Set<number>([
      OPS.stroke,
      OPS.closeStroke,
      OPS.fillStroke,
      OPS.eoFillStroke,
      OPS.closeFillStroke,
      OPS.closeEOFillStroke,
    ]),
    FILL_OPS: new Set<number>([
      OPS.fill,
      OPS.eoFill,
      OPS.fillStroke,
      OPS.eoFillStroke,
      OPS.closeFillStroke,
      OPS.closeEOFillStroke,
    ]),
  }
}

interface GState {
  ctm: Matrix
  lineWidth: number
  stroke: string | null
  fill: string | null
  dashed: boolean
  /** Opacity of strokes / fills (ExtGState CA / ca) */
  strokeAlpha: number
  fillAlpha: number
  /** A blend mode other than Normal, or a soft mask: drawn differently than a plain fill / stroke */
  special: boolean
  /** Bounding box of the clipping area (null = none) */
  clip: ClipBox | null
}

interface ClipBox {
  x0: number
  y0: number
  x1: number
  y1: number
}

const intersect = (a: ClipBox | null, b: ClipBox): ClipBox =>
  a ? { x0: Math.max(a.x0, b.x0), y0: Math.max(a.y0, b.y0), x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1) } : b

const boxOfPoints = (pts: [number, number][]): ClipBox => {
  const xs = pts.map((p) => p[0])
  const ys = pts.map((p) => p[1])
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) }
}

/** pdf.js DrawOPS (moveTo=0, lineTo=1, curveTo=2, quadraticCurveTo=3, closePath=4) */
function parsePath(data: ArrayLike<number> | undefined): { pts: [number, number][]; closed: boolean; curved: boolean }[] {
  const subs: { pts: [number, number][]; closed: boolean; curved: boolean }[] = []
  if (!data) return subs
  let cur: { pts: [number, number][]; closed: boolean; curved: boolean } | null = null
  for (let i = 0; i < data.length; ) {
    const op = data[i++]
    switch (op) {
      case 0:
        cur = { pts: [[data[i++], data[i++]]], closed: false, curved: false }
        subs.push(cur)
        break
      case 1:
        if (!cur) {
          cur = { pts: [], closed: false, curved: false }
          subs.push(cur)
        }
        cur.pts.push([data[i++], data[i++]])
        break
      case 2:
        if (cur) {
          cur.curved = true
          // Approximate Bézier curves by polylines so that shapes can be classified
          const [x0, y0] = cur.pts[cur.pts.length - 1] ?? [data[i], data[i + 1]]
          for (const t of [0.25, 0.5, 0.75]) {
            const u = 1 - t
            cur.pts.push([
              u * u * u * x0 + 3 * u * u * t * data[i] + 3 * u * t * t * data[i + 2] + t * t * t * data[i + 4],
              u * u * u * y0 + 3 * u * u * t * data[i + 1] + 3 * u * t * t * data[i + 3] + t * t * t * data[i + 5],
            ])
          }
          cur.pts.push([data[i + 4], data[i + 5]])
        }
        i += 6
        break
      case 3:
        if (cur) {
          cur.curved = true
          const [x0, y0] = cur.pts[cur.pts.length - 1] ?? [data[i], data[i + 1]]
          const u = 0.5
          cur.pts.push([u * u * x0 + 2 * u * u * data[i] + u * u * data[i + 2], u * u * y0 + 2 * u * u * data[i + 1] + u * u * data[i + 3]])
          cur.pts.push([data[i + 2], data[i + 3]])
        }
        i += 4
        break
      case 4:
        if (cur) cur.closed = true
        break
      default:
        return subs
    }
  }
  return subs
}

async function extractGraphics(page: PdfPage, vt: Matrix, pageW: number, pageH: number) {
  const { OPS } = pdfjs
  const { STROKE_OPS, FILL_OPS } = paintOpSets(OPS)
  const ops = await page.getOperatorList()
  const h: Segment[] = []
  const v: Segment[] = []
  const fills: FillRect[] = []
  const paths: VecPath[] = []
  const skippedOps = new Set<number>()
  const MAX_PATHS = 4000

  let gs: GState = { ctm: vt, lineWidth: 1, stroke: '#000000', fill: '#000000', dashed: false, strokeAlpha: 1, fillAlpha: 1, special: false, clip: null }
  let pendingClip = false
  const stack: GState[] = []

  const addLine = (ax: number, ay: number, bx: number, by: number, width: number, color: string) => {
    const len = Math.hypot(bx - ax, by - ay)
    if (len < 2) return
    if (Math.abs(ay - by) < 0.8) {
      const y = (ay + by) / 2
      h.push({ x0: Math.min(ax, bx), x1: Math.max(ax, bx), y0: y, y1: y, width, color })
    } else if (Math.abs(ax - bx) < 0.8) {
      const x = (ax + bx) / 2
      v.push({ x0: x, x1: x, y0: Math.min(ay, by), y1: Math.max(ay, by), width, color })
    }
  }

  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i]
    const args = ops.argsArray[i] as unknown[]
    switch (fn) {
      case OPS.save:
        stack.push({ ...gs })
        break
      case OPS.restore:
        gs = stack.pop() ?? gs
        break
      case OPS.transform:
        gs.ctm = mul(gs.ctm, args as number[])
        break
      case OPS.paintFormXObjectBegin: {
        stack.push({ ...gs })
        if (Array.isArray(args[0]) || ArrayBuffer.isView(args[0])) gs.ctm = mul(gs.ctm, args[0] as number[])
        // The form's /BBox clips it
        const bb = args[1] as ArrayLike<number> | null | undefined
        if (bb && bb.length === 4) {
          gs.clip = intersect(gs.clip, boxOfPoints([apply(gs.ctm, bb[0], bb[1]), apply(gs.ctm, bb[2], bb[1]), apply(gs.ctm, bb[2], bb[3]), apply(gs.ctm, bb[0], bb[3])]))
        }
        break
      }
      case OPS.clip:
      case OPS.eoClip:
        // Applies with the next path painting (usually "n")
        pendingClip = true
        break
      case OPS.paintFormXObjectEnd:
        gs = stack.pop() ?? gs
        break
      case OPS.setLineWidth:
        gs.lineWidth = Number(args[0]) || 0
        break
      case OPS.setGState: {
        const states = args[0] as [string, unknown][] | undefined
        for (const [key, value] of states ?? []) {
          if (key === 'CA') gs.strokeAlpha = Number(value)
          else if (key === 'ca') gs.fillAlpha = Number(value)
          else if (key === 'BM') gs.special = !!value && value !== 'source-over' && value !== 'normal'
          else if (key === 'SMask') gs.special = gs.special || !!value
        }
        break
      }
      case OPS.setDash: {
        const arr = args[0] as ArrayLike<number> | undefined
        gs.dashed = !!arr && arr.length > 0 && Array.from(arr).some((v) => v > 0)
        break
      }
      case OPS.setStrokeRGBColor:
        gs.stroke = normColor(args[0])
        break
      case OPS.setFillRGBColor:
        gs.fill = normColor(args[0])
        break
      case OPS.setStrokeTransparent:
        gs.stroke = null
        break
      case OPS.setFillTransparent:
        gs.fill = null
        break
      case OPS.constructPath: {
        const paintOp = args[0] as number
        const subs = parsePath((args[1] as ArrayLike<number>[] | undefined)?.[0])
        const scale = Math.sqrt(Math.abs(gs.ctm[0] * gs.ctm[3] - gs.ctm[1] * gs.ctm[2])) || 1
        const devPts = subs.flatMap((sub) => sub.pts.map(([x, y]) => apply(gs.ctm, x, y)))
        if (pendingClip) {
          pendingClip = false
          if (devPts.length) gs.clip = intersect(gs.clip, boxOfPoints(devPts))
        }
        if (!(STROKE_OPS.has(paintOp) || FILL_OPS.has(paintOp)) || !devPts.length) break
        // Clipped painting: nothing is drawn when it is outside the clipping area; when it is partly
        // outside, the parts cannot show what is drawn (it is left as it is drawn)
        if (gs.clip) {
          const b = boxOfPoints(devPts)
          const tol = Math.max(1, gs.lineWidth * scale)
          const c = gs.clip
          if (b.x0 > c.x1 + tol || b.x1 < c.x0 - tol || b.y0 > c.y1 + tol || b.y1 < c.y0 - tol || c.x1 <= c.x0 || c.y1 <= c.y0) break
          if (b.x0 < c.x0 - tol || b.x1 > c.x1 + tol || b.y0 < c.y0 - tol || b.y1 > c.y1 + tol) {
            skippedOps.add(i)
            break
          }
        }
        // Translucent / blended painting cannot be reproduced by rules or shapes: leave it as it is drawn
        const translucent =
          (STROKE_OPS.has(paintOp) && gs.strokeAlpha < 0.99) || (FILL_OPS.has(paintOp) && gs.fillAlpha < 0.99) || ((STROKE_OPS.has(paintOp) || FILL_OPS.has(paintOp)) && gs.special)
        if (translucent) {
          skippedOps.add(i)
          break
        }
        for (const sub of subs) {
          const pts = sub.pts.map(([x, y]) => apply(gs.ctm, x, y))
          if (pts.length < 2) continue

          // Record the path (except backgrounds covering the whole page)
          {
            const stroked = STROKE_OPS.has(paintOp) && !!gs.stroke && !isWhitish(gs.stroke)
            const filled = FILL_OPS.has(paintOp) && !!gs.fill
            if (stroked || filled) {
              const xs = pts.map((p) => p[0])
              const ys = pts.map((p) => p[1])
              const w = Math.max(...xs) - Math.min(...xs)
              const ht = Math.max(...ys) - Math.min(...ys)
              if (paths.length >= MAX_PATHS || (w > pageW * 0.9 && ht > pageH * 0.9) || !(w > 1 || ht > 1)) {
                skippedOps.add(i)
              } else {
                paths.push({
                  pts,
                  closed: sub.closed || paintOp === OPS.closeStroke || paintOp === OPS.closeFillStroke || filled,
                  curved: sub.curved,
                  stroke: stroked ? gs.stroke : null,
                  fill: filled && !isWhitish(gs.fill!) ? gs.fill : null,
                  whiteFill: filled && isWhitish(gs.fill!),
                  width: Math.max(0.25, gs.lineWidth * scale),
                  dashed: gs.dashed,
                  op: i,
                })
              }
            }
          }

          if (STROKE_OPS.has(paintOp) && gs.stroke && !isWhitish(gs.stroke) && !sub.curved) {
            const width = Math.max(0.25, gs.lineWidth * scale)
            const closed = sub.closed || paintOp === OPS.closeStroke || paintOp === OPS.closeFillStroke
            for (let k = 1; k < pts.length; k++) addLine(...pts[k - 1], ...pts[k], width, gs.stroke)
            if (closed) addLine(...pts[pts.length - 1], ...pts[0], width, gs.stroke)
          }

          if (FILL_OPS.has(paintOp) && gs.fill && !sub.curved && pts.length >= 4) {
            const xs = pts.map((p) => p[0])
            const ys = pts.map((p) => p[1])
            const x0 = Math.min(...xs)
            const x1 = Math.max(...xs)
            const y0 = Math.min(...ys)
            const y1 = Math.max(...ys)
            // Axis-aligned rectangles only
            const rect = pts.every(
              (p) =>
                (Math.abs(p[0] - x0) < 0.6 || Math.abs(p[0] - x1) < 0.6) &&
                (Math.abs(p[1] - y0) < 0.6 || Math.abs(p[1] - y1) < 0.6),
            )
            if (!rect) continue
            const w = x1 - x0
            const ht = y1 - y0
            if (isWhitish(gs.fill)) continue
            if (ht <= 2.5 && w >= 2) {
              // Thin filled rectangles are usually drawn as rules
              h.push({ x0, x1, y0: (y0 + y1) / 2, y1: (y0 + y1) / 2, width: Math.max(0.25, ht), color: gs.fill })
            } else if (w <= 2.5 && ht >= 2) {
              v.push({ x0: (x0 + x1) / 2, x1: (x0 + x1) / 2, y0, y1, width: Math.max(0.25, w), color: gs.fill })
            } else if (w > 2.5 && ht > 2.5 && !(w > pageW * 0.95 && ht > pageH * 0.95)) {
              fills.push({ x0, y0, x1, y1, color: gs.fill })
            }
          }
        }
        break
      }
      default:
        break
    }
  }

  return { hLines: mergeSegments(h, true), vLines: mergeSegments(v, false), fills, paths, skippedOps: [...skippedOps], ops }
}

/** Merge segments that overlap / touch on the same line */
function mergeSegments(segs: Segment[], horizontal: boolean): Segment[] {
  const pos = (s: Segment) => (horizontal ? s.y0 : s.x0)
  const start = (s: Segment) => (horizontal ? s.x0 : s.y0)
  const end = (s: Segment) => (horizontal ? s.x1 : s.y1)
  const sorted = [...segs].sort((a, b) => pos(a) - pos(b) || start(a) - start(b))
  const out: Segment[] = []
  const groups: Segment[][] = []
  for (const s of sorted) {
    const g = groups[groups.length - 1]
    if (g && Math.abs(pos(g[0]) - pos(s)) <= 1) g.push(s)
    else groups.push([s])
  }
  for (const g of groups) {
    g.sort((a, b) => start(a) - start(b))
    let cur: Segment | null = null
    for (const s of g) {
      if (cur && start(s) <= end(cur) + 1.5) {
        if (horizontal) cur.x1 = Math.max(cur.x1, s.x1)
        else cur.y1 = Math.max(cur.y1, s.y1)
        cur.width = Math.max(cur.width, s.width)
      } else {
        cur = { ...s }
        out.push(cur)
      }
    }
  }
  return out
}

/* ------------------------------------------------------------------ */
/* Table cells                                                         */
/* ------------------------------------------------------------------ */

const LINE_TOL = 2

/** Segment index: segments grouped by their (clustered) position */
export class LineIndex {
  readonly positions: number[]
  private readonly buckets: Segment[][]
  private readonly horizontal: boolean

  constructor(segs: Segment[], horizontal: boolean, positions?: number[]) {
    this.horizontal = horizontal
    this.positions = positions ?? cluster(segs.map((s) => (horizontal ? s.y0 : s.x0)), LINE_TOL)
    this.buckets = this.positions.map(() => [])
    if (!this.positions.length) return
    for (const s of segs) {
      const p = horizontal ? s.y0 : s.x0
      const idx = nearestIndex(this.positions, p)
      if (Math.abs(this.positions[idx] - p) <= LINE_TOL + 0.5) this.buckets[idx].push(s)
    }
  }

  /** The segment at position `index` covering [a, b], if any */
  covering(index: number, a: number, b: number): Segment | null {
    const tol = Math.min(LINE_TOL + 1, (b - a) / 3)
    for (const s of this.buckets[index] ?? []) {
      const s0 = this.horizontal ? s.x0 : s.y0
      const s1 = this.horizontal ? s.x1 : s.y1
      if (s0 <= a + tol && s1 >= b - tol) return s
    }
    return null
  }

  /** The segment at coordinate `pos` covering [a, b], if any */
  at(pos: number, a: number, b: number): Segment | null {
    if (!this.positions.length) return null
    const idx = nearestIndex(this.positions, pos)
    if (Math.abs(this.positions[idx] - pos) > LINE_TOL + 0.5) return null
    return this.covering(idx, a, b)
  }
}

function detectCells(hLines: Segment[], vLines: Segment[]): Omit<CellBox, 'runs' | 'text'>[] {
  const hi = new LineIndex(hLines, true)
  const vi = new LineIndex(vLines, false)
  const xs = vi.positions
  const ys = hi.positions
  const nx = xs.length - 1
  const ny = ys.length - 1
  if (nx < 1 || ny < 1 || nx * ny > 40000) return []

  const parent = Array.from({ length: nx * ny }, (_, i) => i)
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]]
      i = parent[i]
    }
    return i
  }
  const union = (a: number, b: number) => {
    const ra = find(a)
    const rb = find(b)
    if (ra !== rb) parent[ra] = rb
  }
  const id = (i: number, j: number) => j * nx + i

  // Join neighboring boxes not separated by a rule
  const vEdge = (i: number, j: number) => !!vi.covering(i, ys[j], ys[j + 1])
  const hEdge = (j: number, i: number) => !!hi.covering(j, xs[i], xs[i + 1])
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      if (i + 1 < nx && !vEdge(i + 1, j)) union(id(i, j), id(i + 1, j))
      if (j + 1 < ny && !hEdge(j + 1, i)) union(id(i, j), id(i, j + 1))
    }
  }

  const comps = new Map<number, { i0: number; i1: number; j0: number; j1: number; n: number }>()
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const r = find(id(i, j))
      const c = comps.get(r)
      if (c) {
        c.i0 = Math.min(c.i0, i)
        c.i1 = Math.max(c.i1, i)
        c.j0 = Math.min(c.j0, j)
        c.j1 = Math.max(c.j1, j)
        c.n++
      } else comps.set(r, { i0: i, i1: i, j0: j, j1: j, n: 1 })
    }
  }

  const cells: Omit<CellBox, 'runs' | 'text'>[] = []
  for (const c of comps.values()) {
    if (c.n !== (c.i1 - c.i0 + 1) * (c.j1 - c.j0 + 1)) continue
    // Only boxes with rules on all four sides are cells
    let enclosed = true
    for (let i = c.i0; i <= c.i1 && enclosed; i++) {
      if (!hEdge(c.j0, i) || !hEdge(c.j1 + 1, i)) enclosed = false
    }
    for (let j = c.j0; j <= c.j1 && enclosed; j++) {
      if (!vEdge(c.i0, j) || !vEdge(c.i1 + 1, j)) enclosed = false
    }
    if (!enclosed) continue
    const cell = { x0: xs[c.i0], x1: xs[c.i1 + 1], y0: ys[c.j0], y1: ys[c.j1 + 1] }
    if (cell.x1 - cell.x0 < 3 || cell.y1 - cell.y0 < 3) continue
    cells.push(cell)
  }
  return cells
}

/** Group runs into lines (text in cells / paragraphs) */
export function runsToLines(runs: TextRun[]): TextRun[][] {
  const sorted = [...runs].sort((a, b) => a.base - b.base || a.x0 - b.x0)
  const lines: TextRun[][] = []
  for (const r of sorted) {
    const line = lines[lines.length - 1]
    if (line && Math.abs(line[0].base - r.base) < Math.min(line[0].size, r.size) * 0.45) line.push(r)
    else lines.push([r])
  }
  for (const l of lines) l.sort((a, b) => a.x0 - b.x0)
  return lines
}

export function lineText(line: TextRun[]): string {
  let s = ''
  let prev: TextRun | null = null
  for (const r of line) {
    s = prev ? joinByGap(s, r.text, r.x0 - prev.x1, r.size) : r.text
    prev = r
  }
  return s
}

/* ------------------------------------------------------------------ */
/* Page analysis                                                       */
/* ------------------------------------------------------------------ */

/** A text item to check against the rendered page (pt, from the top-left) */
export interface TextItemBox {
  x0: number
  y0: number
  x1: number
  y1: number
  /** Text drawing operations it comes from (empty when they could not be told) */
  ops: number[]
}

export interface AnalyzeOptions {
  /**
   * Check the text items against how the page is drawn: returns, per item, its color as drawn,
   * or null when it cannot be seen (the item is dropped)
   */
  checkText?: (items: TextItemBox[], ops: OpList) => Promise<(string | null)[]>
}

export async function analyzePage(page: PdfPage, opts: AnalyzeOptions = {}): Promise<PageLayout> {
  const viewport = page.getViewport({ scale: 1 })
  const vt = viewport.transform as Matrix
  const width = viewport.width
  const height = viewport.height

  // Getting the operator list first loads the fonts into commonObjs (used to detect bold)
  const graphics = await extractGraphics(page, vt, width, height)
  let items = await extractItems(page, vt, graphics.ops)
  if (opts.checkText && items.length) {
    const colors = await opts.checkText(items, graphics.ops)
    items = items.filter((it, i) => {
      const c = colors[i]
      if (c === null) return false
      if (c) it.color = c
      return true
    })
  }
  const runs = buildRuns(items, graphics.vLines)

  const rawCells = detectCells(graphics.hLines, graphics.vLines)
  const cells: CellBox[] = rawCells.map((c) => ({ ...c, runs: [], text: '' }))
  // Assign to the smallest cell first (inner cells win over enclosing frames)
  const order = [...cells].sort((a, b) => (a.x1 - a.x0) * (a.y1 - a.y0) - (b.x1 - b.x0) * (b.y1 - b.y0))
  const freeRuns: TextRun[] = []
  for (const r of runs) {
    const cx = (r.x0 + Math.min(r.x1, r.x0 + r.size * 2)) / 2
    const cy = (r.y0 + r.y1) / 2
    const cell = order.find((c) => cx >= c.x0 - 1 && cx <= c.x1 + 1 && cy >= c.y0 - 1 && cy <= c.y1 + 1)
    if (cell) cell.runs.push(r)
    else freeRuns.push(r)
  }

  // "Cells" that are too large (a frame around the page, etc.) are free areas, not tables
  const kept: CellBox[] = []
  for (const c of cells) {
    const lines = runsToLines(c.runs)
    const big = c.y1 - c.y0 > Math.max(200, height * 0.3) && lines.length >= 8
    const huge = (c.x1 - c.x0) * (c.y1 - c.y0) > width * height * 0.5 && lines.length >= 4
    if (big || huge) {
      freeRuns.push(...c.runs)
      continue
    }
    c.text = lines.map(lineText).join('\n')
    kept.push(c)
  }

  return {
    pageNumber: page.pageNumber,
    width,
    height,
    runs,
    hLines: graphics.hLines,
    vLines: graphics.vLines,
    fills: graphics.fills,
    cells: kept,
    freeRuns,
    paths: graphics.paths,
    skippedOps: graphics.skippedOps,
  }
}
