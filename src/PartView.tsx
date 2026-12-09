import {
  arrowHead,
  bandEdges,
  type CellGraphic,
  cellGraphicLayout,
  type EdgeSegment,
  type GridCell,
  type SideInfo,
  formatDate,
  layoutBand,
  tableDesignRows,
  shapePath,
  shapeTextBox,
  mergeStyle,
  type BoxStyle,
  type LineDef,
  type Part,
  type TableLine,
  type TablePart,
  type TemplateDesign,
} from '@pdfjs-template/core'
import type { CSSProperties } from 'react'
import type { CellRef } from './state'
import { cellRange, inRange } from './tableRange'
import { useT } from './i18n'

export const PX_PER_MM = 96 / 25.4
const PT_TO_MM = 25.4 / 72

export const FONT_CSS = {
  gothic: "'PJD Gothic', 'BIZ UDPGothic', 'Hiragino Sans', 'Yu Gothic', sans-serif",
  mincho: "'PJD Mincho', 'BIZ UDPMincho', 'Hiragino Mincho ProN', 'Yu Mincho', serif",
}

/** Font family → CSS font-family (system fonts by name, falling back to Gothic) */
export function fontCss(family: string | undefined): string {
  if (!family || family === 'gothic') return FONT_CSS.gothic
  if (family === 'mincho') return FONT_CSS.mincho
  return `"${family.replace(/"/g, '')}", ${FONT_CSS.gothic}`
}

export function borderCss(ln: LineDef | undefined, scale: number): string | undefined {
  if (!ln || ln.style === 'none' || !(ln.width > 0)) return undefined
  const px = Math.max(ln.style === 'double' ? 3 : 1, ln.width * PT_TO_MM * scale)
  return `${px.toFixed(2)}px ${ln.style} ${ln.color}`
}

export function textCss(s: BoxStyle, scale: number, pad: [number, number]): CSSProperties {
  const f = s.font ?? {}
  const size = (f.size ?? 10) * PT_TO_MM * scale
  const deco = [f.underline && 'underline', f.strike && 'line-through'].filter(Boolean).join(' ')
  const padX = (s.padding ?? pad[0]) * scale
  const padY = (s.padding ?? pad[1]) * scale
  return {
    fontFamily: fontCss(f.family),
    fontSize: size,
    lineHeight: 1.25,
    fontWeight: f.bold ? 700 : 400,
    fontStyle: f.italic ? 'italic' : undefined,
    textDecoration: deco || undefined,
    color: f.color ?? '#000',
    backgroundColor: s.bg,
    display: 'flex',
    flexDirection: 'column',
    justifyContent: s.vAlign === 'bottom' ? 'flex-end' : s.vAlign === 'middle' ? 'center' : 'flex-start',
    textAlign: s.align ?? 'left',
    padding: `${padY}px ${padX}px`,
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-all',
    overflow: 'hidden',
  }
}

/** Text of a part (variables are shown as {{name}}) */
function previewText(p: Part): string {
  switch (p.type) {
    case 'label':
    case 'title':
      return p.text
    case 'datetime':
      return `${p.prefix}${p.variable ? `{{${p.variable}}}` : formatDate(new Date(), p.format || 'yyyy/MM/dd')}`
    case 'address':
      return [p.postal ? (p.postalMark ? '〒' : '') + p.postal : '', p.address].filter(Boolean).join('\n')
    case 'phone': {
      const items = [
        [p.telLabel, p.tel],
        [p.faxLabel, p.fax],
      ]
        .filter(([, v]) => v)
        .map(([l, v]) => (l ? `${l}: ${v}` : v))
      return items.join(p.layout === 'stack' ? '\n' : '　')
    }
    case 'recipient':
      return [p.company, p.department, p.name ? `${p.name} ${p.honorific}` : ''].filter(Boolean).join('\n')
    default:
      return ''
  }
}

/** Image or shape inside a table cell. `box` = where it goes in the cell (px, from the cell's top-left) */
function CellGraphicView({ g, design, scale, box }: { g: CellGraphic; design: TemplateDesign; scale: number; box: { x: number; y: number; w: number; h: number } }) {
  const { tr } = useT()
  const pos: CSSProperties = { left: box.x, top: box.y, width: box.w, height: box.h }
  if (g.kind === 'image') {
    const v = g.variable ? design.dummy[g.variable] : undefined
    const src = typeof v === 'string' && v.startsWith('data:') ? v : g.src
    const objectPosition =
      g.place === 'box' ? `${g.align ?? 'center'} ${g.vAlign === 'top' ? 'top' : g.vAlign === 'bottom' ? 'bottom' : 'center'}` : undefined
    return (
      <span className="pjd-cell-graphic" style={pos}>
        {src ? (
          <img src={src} alt="" draggable={false} style={{ width: '100%', height: '100%', objectFit: g.fit === 'stretch' ? 'fill' : 'contain', objectPosition }} />
        ) : (
          <span className="pjd-image-empty">{g.variable ? `{{${g.variable}}}` : tr('画像')}</span>
        )}
      </span>
    )
  }
  if (!g.shape) return null
  const ln = g.stroke
  const sw = !ln || ln.style === 'none' ? 0 : Math.max(1, ln.width * PT_TO_MM * scale)
  return (
    <span className="pjd-cell-graphic" style={pos}>
      <svg width={Math.max(0, box.w)} height={Math.max(0, box.h)} style={{ overflow: 'visible', display: 'block' }}>
        <path
          d={shapePath(g.shape, box.w, box.h, g.radius !== undefined ? g.radius * scale : 0)}
          fill={g.fill ?? 'none'}
          stroke={sw ? ln!.color : 'none'}
          strokeWidth={sw}
          strokeDasharray={ln?.style === 'dashed' ? `${sw * 4} ${sw * 2.5}` : ln?.style === 'dotted' ? `0.1 ${sw * 2.2}` : undefined}
          strokeLinecap={ln?.style === 'dotted' ? 'round' : undefined}
        />
      </svg>
    </span>
  )
}

function LineView({ p, scale, selected }: { p: Extract<Part, { type: 'line' }>; scale: number; selected?: boolean }) {
  const ln = p.line
  const unit = PT_TO_MM * scale
  const sw = Math.max(1, ln.width * unit)
  let a = { x: (p.start.x - p.x) * scale, y: (p.start.y - p.y) * scale }
  let b = { x: (p.end.x - p.x) * scale, y: (p.end.y - p.y) * scale }
  const hit = { x1: a.x, y1: a.y, x2: b.x, y2: b.y }
  const visible = ln.style !== 'none'
  const ha = visible ? arrowHead(p.start.arrow, a, b, sw, unit) : null
  const hb = visible ? arrowHead(p.end.arrow, b, a, sw, unit) : null
  const len = Math.hypot(b.x - a.x, b.y - a.y)
  if (len > 0) {
    const ux = (b.x - a.x) / len
    const uy = (b.y - a.y) / len
    const ca = Math.min(ha?.cut ?? 0, len / 2)
    const cb = Math.min(hb?.cut ?? 0, len / 2)
    a = { x: a.x + ux * ca, y: a.y + uy * ca }
    b = { x: b.x - ux * cb, y: b.y - uy * cb }
  }
  const dash = ln.style === 'dashed' ? `${sw * 4} ${sw * 2.5}` : ln.style === 'dotted' ? `0.1 ${sw * 2.2}` : undefined
  const common = { stroke: ln.color, strokeDasharray: dash, strokeLinecap: ln.style === 'dotted' ? ('round' as const) : undefined }
  let body = null
  if (visible && ln.style === 'double') {
    const nx = (-(b.y - a.y) / (len || 1)) * sw
    const ny = ((b.x - a.x) / (len || 1)) * sw
    body = (
      <>
        <line x1={a.x + nx} y1={a.y + ny} x2={b.x + nx} y2={b.y + ny} strokeWidth={Math.max(1, sw / 2)} {...common} />
        <line x1={a.x - nx} y1={a.y - ny} x2={b.x - nx} y2={b.y - ny} strokeWidth={Math.max(1, sw / 2)} {...common} />
      </>
    )
  } else if (visible) body = <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} strokeWidth={sw} {...common} />
  return (
    <svg className="pjd-line-svg" width={Math.max(1, p.w * scale)} height={Math.max(1, p.h * scale)}>
      {selected && <line {...hit} className="pjd-line-sel" strokeWidth={sw + 6} />}
      {body}
      {[ha, hb].map(
        (h, i) =>
          h && <path key={i} d={h.d} fill={h.filled ? ln.color : 'none'} stroke={h.filled ? 'none' : ln.color} strokeWidth={sw} strokeLinejoin="round" />,
      )}
      {/* A thick transparent line that makes the line easy to click */}
      <line {...hit} className="pjd-line-hit" strokeWidth={Math.max(12, sw + 8)} />
    </svg>
  )
}

interface TableViewProps {
  t: TablePart
  design: TemplateDesign
  scale: number
  selectedCell?: CellRef
  selectedCellTo?: CellRef
}

/** One border segment as SVG lines (same look as the PDF: dashed / dotted / double) */
function EdgeLine({ e, scale }: { e: EdgeSegment; scale: number }) {
  const ln = e.line
  const unit = PT_TO_MM * scale
  const sw = Math.max(1, ln.width * unit)
  const common = { stroke: ln.color, fill: 'none' }
  if (ln.style === 'double') {
    const len = Math.hypot(e.x2 - e.x1, e.y2 - e.y1) || 1
    const nx = -(e.y2 - e.y1) / len
    const ny = (e.x2 - e.x1) / len
    const t = Math.max(0.3, ln.width / 3)
    const off = Math.max(t * 1.5, ln.width / 2) * unit
    const tw = Math.max(1, t * unit)
    return (
      <>
        <line x1={e.x1 + nx * off} y1={e.y1 + ny * off} x2={e.x2 + nx * off} y2={e.y2 + ny * off} strokeWidth={tw} {...common} />
        <line x1={e.x1 - nx * off} y1={e.y1 - ny * off} x2={e.x2 - nx * off} y2={e.y2 - ny * off} strokeWidth={tw} {...common} />
      </>
    )
  }
  return (
    <line
      x1={e.x1}
      y1={e.y1}
      x2={e.x2}
      y2={e.y2}
      strokeWidth={sw}
      strokeDasharray={ln.style === 'dashed' ? `${sw * 4} ${sw * 2.5}` : ln.style === 'dotted' ? `0.1 ${sw * 2.2}` : undefined}
      strokeLinecap={ln.style === 'dotted' ? 'round' : 'square'}
      {...common}
    />
  )
}

function TableView({ t, design, scale, selectedCell, selectedCellTo }: TableViewProps) {
  const { tr } = useT()
  const transpose = t.direction === 'vertical'
  const bodyCount = tableDesignRows(t)
  const bodyLine: TableLine = {
    size: t.rowSize,
    cells: t.columns.map((c) => ({ text: c.text || (c.field ? `{{${c.field}}}` : '') })),
  }
  const bands: { band: CellRef['band']; lines: TableLine[]; offset: number }[] = []
  let offset = 0
  const push = (band: CellRef['band'], lines: TableLine[]) => {
    if (!lines.length) return
    bands.push({ band, lines, offset })
    offset += lines.length
  }
  push('header', t.header)
  push('body', Array.from({ length: bodyCount }, () => bodyLine))
  push('footer', t.footer)
  const lineSizes = bands.flatMap((b) => b.lines.map((l) => l.size * scale))
  const fieldSizes = t.columns.map((c) => c.size * scale)
  const grid: CSSProperties = {
    display: 'grid',
    gridTemplateColumns: (transpose ? lineSizes : fieldSizes).map((v) => `${v}px`).join(' '),
    gridTemplateRows: (transpose ? fieldSizes : lineSizes).map((v) => `${v}px`).join(' '),
    width: 'max-content',
    position: 'relative',
  }
  /** Style of a cell (rowIndex = data row, for stripes) */
  const cellStyle = (band: CellRef['band'], rowIndex: number, g: GridCell) =>
    mergeStyle(
      design.defaults,
      t.style,
      band === 'header' ? t.headerStyle : band === 'footer' ? t.footerStyle : t.bodyStyle,
      band === 'body' && t.stripe && rowIndex % 2 === 1 ? { bg: t.stripe } : undefined,
      band === 'body' ? t.columns[g.field]?.style : g.cell.style,
    )
  // Borders: unit by unit (header / each data row / footer), as in the PDF
  type Unit = { band: CellRef['band']; lines: TableLine[]; row: number }
  const units = bands.flatMap(({ band, lines }): Unit[] =>
    band === 'body' ? lines.map((l, i) => ({ band, lines: [l], row: i })) : [{ band, lines, row: 0 }],
  )
  const edges: EdgeSegment[] = []
  let before: (SideInfo | undefined)[] | null = null
  let at = 0
  units.forEach((u, k) => {
    const ls = u.lines.map((l) => l.size * scale)
    const r = bandEdges({
      lines: u.lines,
      fieldSizes,
      lineSizes: ls,
      style: (g) => cellStyle(u.band, u.band === 'body' ? u.row : g.line, g),
      transpose,
      before,
      last: k === units.length - 1,
      inner: t.innerBorder,
      outer: t.outerBorder,
    })
    for (const e of r.segments) edges.push(transpose ? { ...e, x1: e.x1 + at, x2: e.x2 + at } : { ...e, y1: e.y1 + at, y2: e.y2 + at })
    before = r.after
    at += ls.reduce((a, b) => a + b, 0)
  })
  const range = selectedCell ? cellRange(t, selectedCell, selectedCellTo ?? selectedCell) : undefined
  const totalLine = lineSizes.reduce((a, b) => a + b, 0)
  const totalField = fieldSizes.reduce((a, b) => a + b, 0)
  return (
    <div style={grid} className="pjd-table">
      {bands.flatMap(({ band, lines, offset }) =>
        layoutBand(lines, t.columns.length).map((g) => {
          const line = offset + g.line
          const rowIndex = g.line
          const s = cellStyle(band, rowIndex, g)
          const ref: CellRef = { band, line: band === 'body' ? 0 : g.line, field: g.field }
          const selected = !!range && inRange(t, range, ref)
          const pos: CSSProperties = transpose
            ? { gridColumn: `${line + 1} / span ${g.lineSpan}`, gridRow: `${g.field + 1} / span ${g.fieldSpan}` }
            : { gridRow: `${line + 1} / span ${g.lineSpan}`, gridColumn: `${g.field + 1} / span ${g.fieldSpan}` }
          const graphic = band === 'body' ? t.columns[g.field]?.graphic : g.cell.graphic
          const text = band === 'body' && rowIndex > 0 ? '' : g.cell.text
          const sum = (arr: number[], from: number, n: number) => arr.slice(from, from + n).reduce((acc, v) => acc + v, 0)
          const along = sum(fieldSizes, g.field, g.fieldSpan)
          const across = sum(lineSizes, line, g.lineSpan)
          const cellBox = transpose ? { x: 0, y: 0, w: across, h: along } : { x: 0, y: 0, w: along, h: across }
          const lay = graphic ? cellGraphicLayout(graphic, cellBox, scale) : undefined
          // Text beside the graphic: an absolutely placed box with the cell's text style (the background stays on the cell)
          const placedText = lay && lay.text !== cellBox
          return (
            <div
              key={`${band}-${g.line}-${g.field}`}
              className={'pjd-cell' + (selected ? ' is-selected' : '') + (band === 'body' && rowIndex > 0 ? ' is-ghost' : '')}
              data-cell={`${ref.band},${ref.line},${ref.field}`}
              style={{ ...pos, ...textCss({ vAlign: 'middle', ...s }, scale, [1, 0.4]) }}
              title={band === 'body' ? tr('データ: {field}', { field: t.columns[g.field]?.field ?? '' }) : undefined}
            >
              {graphic && lay && <CellGraphicView g={graphic} design={design} scale={scale} box={lay.graphic} />}
              {placedText ? (
                <span
                  className="pjd-cell-text is-placed"
                  style={{ ...textCss({ vAlign: 'middle', ...s, bg: undefined }, scale, [1, 0.4]), left: lay.text.x, top: lay.text.y, width: lay.text.w, height: lay.text.h }}
                >
                  {text}
                </span>
              ) : (
                <span className="pjd-cell-text">{text}</span>
              )}
            </div>
          )
        }),
      )}
      <svg className="pjd-table-lines" width={transpose ? totalLine : totalField} height={transpose ? totalField : totalLine}>
        {edges.map((e, i) => (
          <EdgeLine key={i} e={e} scale={scale} />
        ))}
      </svg>
    </div>
  )
}

interface PartViewProps {
  part: Part
  design: TemplateDesign
  scale: number
  selectedCell?: CellRef
  selectedCellTo?: CellRef
  /** Selection display for lines */
  selected?: boolean
}

function ImageView({ p, design, scale }: { p: Extract<Part, { type: 'image' }>; design: TemplateDesign; scale: number }) {
  const { tr } = useT()
  const s = mergeStyle(design.defaults, p.style)
  // Show the variable's (dummy) value when there is one
  const v = p.variable ? design.dummy[p.variable] : undefined
  const src = typeof v === 'string' && v.startsWith('data:') ? v : p.src
  const pos = `${s.align === 'left' ? 'left' : s.align === 'right' ? 'right' : 'center'} ${s.vAlign === 'top' ? 'top' : s.vAlign === 'bottom' ? 'bottom' : 'center'}`
  return (
    <div className="pjd-image" style={{ width: '100%', height: '100%', backgroundColor: s.bg, border: borderCss(s.border, scale) }}>
      {src ? (
        <img src={src} alt="" draggable={false} style={{ width: '100%', height: '100%', objectFit: p.fit === 'stretch' ? 'fill' : 'contain', objectPosition: pos }} />
      ) : (
        <span className="pjd-image-empty">{p.variable ? tr('画像 {name}', { name: `{{${p.variable}}}` }) : tr('画像を選択')}</span>
      )}
    </div>
  )
}

function ShapeView({ p, design, scale }: { p: Extract<Part, { type: 'shape' }>; design: TemplateDesign; scale: number }) {
  const w = p.w * scale
  const h = p.h * scale
  const s = mergeStyle(design.defaults, p.style)
  const ln = p.stroke
  const sw = ln.style === 'none' ? 0 : Math.max(1, ln.width * PT_TO_MM * scale)
  const dash = ln.style === 'dashed' ? `${sw * 4} ${sw * 2.5}` : ln.style === 'dotted' ? `0.1 ${sw * 2.2}` : undefined
  const tb = shapeTextBox(p.shape, w, h)
  return (
    <div style={{ position: 'relative', width: '100%', height: '100%', backgroundColor: s.bg, border: borderCss(s.border, scale) }}>
      <svg width={w} height={h} style={{ position: 'absolute', inset: 0, overflow: 'visible' }}>
        <path
          d={shapePath(p.shape, w, h, p.radius !== undefined ? p.radius * scale : 0)}
          fill={p.fill ?? 'none'}
          stroke={sw ? ln.color : 'none'}
          strokeWidth={sw}
          strokeDasharray={dash}
          strokeLinecap={ln.style === 'dotted' ? 'round' : undefined}
          strokeLinejoin="round"
        />
      </svg>
      {p.text && (
        <div
          className="pjd-text"
          style={{
            ...textCss({ align: 'center', vAlign: 'middle', ...s, bg: undefined }, scale, [1, 0.5]),
            position: 'absolute',
            left: tb.x,
            top: tb.y,
            width: tb.w,
            height: tb.h,
            boxSizing: 'border-box',
          }}
        >
          {p.text}
        </div>
      )}
    </div>
  )
}

export function PartView({ part, design, scale, selectedCell, selectedCellTo, selected }: PartViewProps) {
  if (part.type === 'line') return <LineView p={part} scale={scale} selected={selected} />
  if (part.type === 'image') return <ImageView p={part} design={design} scale={scale} />
  if (part.type === 'shape') return <ShapeView p={part} design={design} scale={scale} />
  if (part.type === 'table')
    return <TableView t={part} design={design} scale={scale} selectedCell={selectedCell} selectedCellTo={selectedCellTo} />
  const s = mergeStyle(design.defaults, part.style)
  return (
    <div
      className="pjd-text"
      style={{ ...textCss(s, scale, [0.5, 0.3]), width: '100%', height: '100%', boxSizing: 'border-box', border: borderCss(s.border, scale) }}
    >
      {previewText(part)}
    </div>
  )
}
