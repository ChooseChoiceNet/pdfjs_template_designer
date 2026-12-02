import {
  anchorPoint,
  createPart,
  createSection,
  lineBox,
  movePart,
  pageSizeMm,
  type LineAnchor,
  type LineEnd,
  type LinePart,
  type Part,
  type PartType,
  type Section,
  type SectionKind,
  type ShapeKind,
  type TablePart,
  type TemplateDesign,
} from '@pdfjs-template/core'
import { fitSize, isImageFile, loadImageFile } from './imageFile'
import { Fragment, useRef, useState, type CSSProperties, type DragEvent, type PointerEvent as RPointerEvent } from 'react'
import { PartView, PX_PER_MM } from './PartView'
import { movedIndex, moveTableColumn, orderSections, selectedIds, updatePart, updateSection, type CellRef, type Selection } from './state'
import { additiveKey, NO_SNAP_LABEL, noSnapKey, snapBox, type Box } from './snap'
import { useT } from './i18n'

/** Distance at which parts snap to other parts (screen px) */
const SNAP_PX = 8

/** What is being dragged from the toolbox (kept here because dataTransfer cannot be read during dragover) */
export type DragPayload = { kind: 'section'; section: SectionKind } | { kind: 'part'; part: PartType; shape?: ShapeKind }
let currentDrag: DragPayload | null = null
export const DRAG_MIME = 'application/x-pdfjs-template'

export function startToolboxDrag(e: DragEvent, payload: DragPayload, label: string) {
  currentDrag = payload
  e.dataTransfer.setData(DRAG_MIME, JSON.stringify(payload))
  e.dataTransfer.setData('text/plain', label)
  e.dataTransfer.effectAllowed = 'copy'
}
export function endToolboxDrag() {
  currentDrag = null
}

interface Layout {
  section: Section
  top: number
}

/** Page position of each section (mm). Content sections stack below the header; the footer sits at the page bottom */
export function layoutSections(d: TemplateDesign): { items: Layout[]; pageH: number; bodyTop: number; bodyBottom: number } {
  const { height } = pageSizeMm(d.page)
  const m = d.page.margin
  const header = d.sections.find((s) => s.kind === 'header')
  const footer = d.sections.find((s) => s.kind === 'footer')
  const items: Layout[] = []
  let y = m.top
  if (header) {
    items.push({ section: header, top: y })
    y += header.height
  }
  const bodyTop = y
  for (const s of d.sections.filter((s) => s.kind === 'content')) {
    items.push({ section: s, top: y })
    y += s.height
  }
  const pageH = Math.max(height, y + (footer?.height ?? 0) + m.bottom)
  const bodyBottom = pageH - m.bottom - (footer?.height ?? 0)
  if (footer) items.push({ section: footer, top: bodyBottom })
  return { items, pageH, bodyTop, bodyBottom }
}

interface CanvasProps {
  design: TemplateDesign
  zoom: number
  grid: number
  showGrid: boolean
  selection: Selection
  onSelect: (s: Selection) => void
  onChange: (d: TemplateDesign, merge?: boolean) => void
  onMessage: (msg: string) => void
  /** Image of the background PDF page (drawn under the first page) */
  background?: string
}

const ANCHORS: LineAnchor[] = ['tl', 't', 'tr', 'r', 'br', 'b', 'bl', 'l', 'c']
/** Distance at which line ends snap to connection points (screen px) */
const LINK_PX = 10

/** Round to the grid spacing (mm). 0 = no grid snapping (0.1 mm steps) */
const snapTo = (v: number, g: number) => (g > 0 ? Math.round(v / g) * g : Math.round(v * 10) / 10)

export function Canvas({ design, zoom, grid, showGrid, selection, onSelect, onChange, onMessage, background }: CanvasProps) {
  const { tr, L, locale } = useT()
  const scale = PX_PER_MM * zoom
  const { width } = pageSizeMm(design.page)
  const m = design.page.margin
  const { items, pageH, bodyBottom } = layoutSections(design)
  const pageRef = useRef<HTMLDivElement>(null)
  const innerW = width - m.left - m.right
  // Keep the latest design available to drag handlers
  const designRef = useRef(design)
  designRef.current = design
  /** A line end is being dragged (show the connection candidates) */
  const [linking, setLinking] = useState<{ sectionId: string; lineId: string; hover?: { partId: string; anchor: LineAnchor } } | null>(null)
  /** Snap guide lines (section mm) */
  const [guides, setGuides] = useState<{ sectionId: string; x?: number; y?: number } | null>(null)
  /** A table column is being dragged to a new position */
  const [colDrag, setColDrag] = useState<{ partId: string; from: number } | null>(null)
  /** Marquee selection box (section mm) */
  const [marquee, setMarquee] = useState<{ sectionId: string; x: number; y: number; w: number; h: number } | null>(null)

  const topOf = (sectionId: string) => items.find((i) => i.section.id === sectionId)?.top ?? 0
  /** The grid is anchored at the page's top-left, so section coordinates are snapped in page coordinates */
  const snapX = (x: number) => snapTo(x + m.left, grid) - m.left
  const snapY = (y: number, sectionId: string) => {
    const top = topOf(sectionId)
    return snapTo(y + top, grid) - top
  }

  const ids = selectedIds(selection)

  /* ---------- Drops from the toolbox ---------- */

  const sectionAt = (clientX: number, clientY: number): { el: HTMLElement; id: string } | null => {
    for (const el of document.elementsFromPoint(clientX, clientY)) {
      const h = el as HTMLElement
      if (h.dataset?.sectionId && pageRef.current?.contains(h)) return { el: h, id: h.dataset.sectionId }
    }
    return null
  }

  const onDragOver = (e: DragEvent) => {
    if (!currentDrag && !e.dataTransfer.types.includes(DRAG_MIME) && !e.dataTransfer.types.includes('Files')) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    // An image file dropped from the OS → image part
    const files = [...e.dataTransfer.files].filter(isImageFile)
    if (!currentDrag && files.length) {
      const { clientX, clientY } = e
      void (async () => {
        try {
          const img = await loadImageFile(files[0])
          placePart({ ...createPart('image'), ...fitSize(img), src: img.src, fileName: img.fileName } as Part, clientX, clientY)
          if (files.length > 1) onMessage(tr('画像は 1 枚ずつドロップしてください（最初の 1 枚を配置しました）'))
        } catch (err) {
          onMessage(err instanceof Error ? err.message : String(err))
        }
      })()
      return
    }
    let payload = currentDrag
    try {
      payload ??= JSON.parse(e.dataTransfer.getData(DRAG_MIME)) as DragPayload
    } catch {
      return
    }
    currentDrag = null
    if (!payload) return
    const d = designRef.current
    const rect = pageRef.current!.getBoundingClientRect()
    const yMm = (e.clientY - rect.top) / scale

    if (payload.kind === 'section') {
      const kind = payload.section
      if (kind !== 'content' && d.sections.some((s) => s.kind === kind)) {
        onMessage(tr('{kind}は 1 つだけ配置できます', { kind: L.section[kind] }))
        return
      }
      const s = createSection(kind)
      let sections = [...d.sections, s]
      if (kind === 'content') {
        // Insert after the content sections above the drop position
        const contents = items.filter((i) => i.section.kind === 'content')
        const before = contents.filter((i) => i.top + i.section.height / 2 < yMm).length
        const others = d.sections.filter((x) => x.kind !== 'content')
        const cs = d.sections.filter((x) => x.kind === 'content')
        cs.splice(before, 0, s)
        sections = [...others, ...cs]
      }
      onChange({ ...d, sections: orderSections(sections) })
      onSelect({ sectionId: s.id })
      return
    }

    // Part: into the section under the drop (a content section is created when there is none)
    const part = createPart(payload.part, locale)
    placePart(payload.shape && part.type === 'shape' ? { ...part, shape: payload.shape } : part, e.clientX, e.clientY)
  }

  /** Place a part at a screen position */
  const placePart = (part: Part, clientX: number, clientY: number) => {
    const d = designRef.current
    const rect = pageRef.current!.getBoundingClientRect()
    let target = sectionAt(clientX, clientY)
    let next = d
    let x: number
    let y: number
    if (target) {
      const r = target.el.getBoundingClientRect()
      x = (clientX - r.left) / scale
      y = (clientY - r.top) / scale
    } else {
      const s = createSection('content')
      next = { ...d, sections: orderSections([...d.sections, s]) }
      target = { el: pageRef.current!, id: s.id }
      x = (clientX - rect.left) / scale - m.left
      y = 0
      onMessage(tr('コンテンツセクションを追加して配置しました'))
    }
    const sec = next.sections.find((s) => s.id === target!.id)!
    let p = part
    if (p.w > innerW && p.type !== 'line') p = { ...p, w: innerW }
    p = movePart(p, Math.max(0, Math.min(snapX(x - p.w / 2), innerW - Math.min(p.w, innerW))), Math.max(0, snapY(y - p.h / 2, sec.id)))
    // Grow the section when the part sticks out
    const grow = Math.max(sec.height, p.y + p.h)
    next = updateSection(next, sec.id, (s) => ({ ...s, height: grow, parts: [...s.parts, p] }))
    onChange(next)
    onSelect({ sectionId: sec.id, partId: p.id })
  }

  /* ---------- Moving and resizing parts ---------- */

  const beginPointer = (
    e: RPointerEvent,
    onMove: (dxMm: number, dyMm: number, ev: PointerEvent) => TemplateDesign | null,
    onEnd?: (ev: PointerEvent, moved: boolean) => void,
  ) => {
    e.preventDefault()
    e.stopPropagation()
    const sx = e.clientX
    const sy = e.clientY
    let first = true
    let moved = false
    const move = (ev: PointerEvent) => {
      const dx = (ev.clientX - sx) / scale
      const dy = (ev.clientY - sy) / scale
      if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 3) return
      moved = true
      const next = onMove(dx, dy, ev)
      if (next) {
        onChange(next, !first)
        first = false
      }
    }
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      onEnd?.(ev, moved)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  /** Cell under a point, inside the given part element */
  const cellAt = (partEl: HTMLElement, clientX: number, clientY: number): CellRef | undefined => {
    for (const el of document.elementsFromPoint(clientX, clientY)) {
      const c = (el as HTMLElement).closest?.<HTMLElement>('[data-cell]')
      if (c && partEl.contains(c)) {
        const [band, line, field] = c.dataset.cell!.split(',')
        return { band, line: +line, field: +field } as CellRef
      }
    }
    return undefined
  }

  const startMove = (e: RPointerEvent, s: Section, p: Part) => {
    if (e.button !== 0) return
    // Shift+click / Shift+drag on a cell of the selected table: select a cell range (from the selected cell)
    if (e.shiftKey && p.type === 'table' && selection.sectionId === s.id && selection.partId === p.id && !selection.partIds && selection.cell) {
      const partEl = e.currentTarget as HTMLElement
      const to = cellAt(partEl, e.clientX, e.clientY)
      if (to) {
        const anchor = selection.cell
        const pick = (c: CellRef | undefined) => c && onSelect({ sectionId: s.id, partId: p.id, cell: anchor, cellTo: c })
        pick(to)
        beginPointer(e, (_dx, _dy, ev) => {
          pick(cellAt(partEl, ev.clientX, ev.clientY))
          return null
        })
        return
      }
    }
    const additive = additiveKey(e)
    // Shift (also Ctrl on Windows) + click: add to / remove from the multi-selection
    if (additive) {
      e.preventDefault()
      e.stopPropagation()
      const cur = selection.sectionId === s.id ? ids : []
      const nextIds = cur.includes(p.id) ? cur.filter((x) => x !== p.id) : [...cur, p.id]
      if (!nextIds.length) onSelect({ sectionId: s.id })
      else
        onSelect({
          sectionId: s.id,
          partId: nextIds.includes(p.id) ? p.id : nextIds[nextIds.length - 1],
          partIds: nextIds.length > 1 ? nextIds : undefined,
        })
      return
    }
    const group = selection.sectionId === s.id && ids.length > 1 && ids.includes(p.id) ? ids : [p.id]
    if (group.length > 1) onSelect({ sectionId: s.id, partId: p.id, partIds: group })
    else {
      // Clicking a table cell also selects the cell
      const cellEl = (e.target as HTMLElement).closest<HTMLElement>('[data-cell]')
      const [band, line, field] = cellEl?.dataset.cell?.split(',') ?? []
      const cell = band ? ({ band, line: +line, field: +field } as CellRef) : undefined
      onSelect({ sectionId: s.id, partId: p.id, cell })
    }
    const base = designRef.current
    const baseSec = base.sections.find((x) => x.id === s.id)!
    const moving = baseSec.parts.filter((q) => group.includes(q.id))
    const minX = Math.min(...moving.map((q) => q.x))
    const maxX = Math.max(...moving.map((q) => q.x + q.w))
    const minY = Math.min(...moving.map((q) => q.y))
    const maxY = Math.max(...moving.map((q) => q.y + q.h))
    const targets = boxesOf(baseSec.parts.filter((q) => !group.includes(q.id)))
    const ox = p.x
    const oy = p.y
    beginPointer(
      e,
      (dx, dy, ev) => {
        // Snap the grabbed part's top-left to the grid and move the whole group by the same amount
        let ddx = snapX(ox + dx) - ox
        let ddy = snapY(oy + dy, s.id) - oy
        // Stick to nearby parts / section edges (disabled while ⌘ on Mac or Alt on Windows is held)
        if (!noSnapKey(ev)) {
          const r = snapBox({ x1: minX + dx, y1: minY + dy, x2: maxX + dx, y2: maxY + dy }, targets, { w: innerW, h: baseSec.height }, SNAP_PX / scale)
          if (r.dx !== undefined) ddx = dx + r.dx
          if (r.dy !== undefined) ddy = dy + r.dy
          setGuides(r.gx !== undefined || r.gy !== undefined ? { sectionId: s.id, x: r.gx, y: r.gy } : null)
        } else setGuides(null)
        ddx = Math.max(-minX, Math.min(ddx, innerW - maxX))
        return updateSection(base, s.id, (sec) => ({
          ...sec,
          parts: sec.parts.map((q) => {
            if (!group.includes(q.id)) return q
            let r = movePart(q, q.x + ddx, q.y + ddy)
            // Detach connections to parts that are not moving with the group
            if (r.type === 'line') r = detachFrom(r, group)
            return r
          }),
        }))
      },
      (ev, moved) => {
        setGuides(null)
        if (!moved) return
        const d = designRef.current
        const sec = d.sections.find((x) => x.id === s.id)
        if (!sec) return
        const cur = sec.parts.filter((x) => group.includes(x.id))
        if (!cur.length) return
        const hit = group.length === 1 ? sectionAt(ev.clientX, ev.clientY) : null
        if (hit && hit.id !== s.id) {
          // Released over another section → move the part there (connections are detached)
          const one = cur[0]
          let movedPart = movePart(one, one.x, Math.max(0, snapY(one.y + topOf(s.id) - topOf(hit.id), hit.id)))
          if (movedPart.type === 'line') movedPart = detachFrom(movedPart, [])
          let next = updateSection(d, s.id, (x) => ({ ...x, parts: x.parts.filter((q) => q.id !== one.id) }))
          next = updateSection(next, hit.id, (x) => ({ ...x, height: Math.max(x.height, movedPart.y + movedPart.h), parts: [...x.parts, movedPart] }))
          onChange(next, true)
          onSelect({ sectionId: hit.id, partId: one.id })
          return
        }
        const top = Math.min(...cur.map((q) => q.y))
        const bottom = Math.max(...cur.map((q) => q.y + q.h))
        if (top < 0 || bottom > sec.height) {
          // Keep the parts inside the section / grow the section
          const shift = top < 0 ? -top : 0
          onChange(
            updateSection(d, s.id, (x) => ({
              ...x,
              height: Math.max(x.height, bottom + shift),
              parts: x.parts.map((q) => (group.includes(q.id) && shift ? movePart(q, q.x, q.y + shift) : q)),
            })),
            true,
          )
        }
      },
    )
  }

  const startResize = (e: RPointerEvent, s: Section, p: Part, dir: 'e' | 's' | 'se') => {
    const base = designRef.current
    const min = 3
    const targets = boxesOf(s.parts.filter((q) => q.id !== p.id))
    beginPointer(
      e,
      (dx, dy, ev) => {
        // Snap the right / bottom edge to the grid
        let right = snapX(p.x + p.w + dx)
        let bottom = snapY(p.y + p.h + dy, s.id)
        if (!noSnapKey(ev)) {
          // Stick the right / bottom edge to nearby parts (checked with a box made of the moving edge only)
          const rx = dir !== 's' ? snapBox({ x1: p.x + p.w + dx, x2: p.x + p.w + dx, y1: p.y, y2: p.y + p.h }, targets, { w: innerW, h: s.height }, SNAP_PX / scale) : {}
          const ry = dir !== 'e' ? snapBox({ x1: p.x, x2: p.x + p.w, y1: p.y + p.h + dy, y2: p.y + p.h + dy }, targets, { w: innerW, h: s.height }, SNAP_PX / scale) : {}
          if (rx.dx !== undefined) right = p.x + p.w + dx + rx.dx
          if (ry.dy !== undefined) bottom = p.y + p.h + dy + ry.dy
          setGuides(rx.dx !== undefined || ry.dy !== undefined ? { sectionId: s.id, x: rx.dx !== undefined ? rx.gx : undefined, y: ry.dy !== undefined ? ry.gy : undefined } : null)
        } else setGuides(null)
        return updatePart(base, s.id, p.id, (q) => ({
          ...q,
          w: dir === 's' ? p.w : Math.max(min, Math.min(right - p.x, innerW - q.x)),
          h: dir === 'e' ? p.h : Math.max(min, bottom - p.y),
        }))
      },
      () => setGuides(null),
    )
  }

  /**
   * Drag a column boundary in the table header. `i` = the column left of (above, in a vertical table) the boundary.
   * The columns after it move along; with Shift the width is traded with the next column, so the table keeps its width.
   */
  const startColResize = (e: RPointerEvent, s: Section, t: TablePart, i: number) => {
    if (e.button !== 0) return
    const base = designRef.current
    const MIN = 3
    const vertical = t.direction === 'vertical'
    const sizes = t.columns.map((c) => c.size)
    const before = sizes.slice(0, i).reduce((a, b) => a + b, 0)
    const total = sizes.reduce((a, b) => a + b, 0)
    const origin = vertical ? t.y : t.x
    const r2 = (v: number) => Math.round(v * 100) / 100
    beginPointer(
      e,
      (dx, dy, ev) => {
        let edge = origin + before + sizes[i] + (vertical ? dy : dx)
        if (!noSnapKey(ev)) edge = vertical ? snapY(edge, s.id) : snapX(edge)
        let size = edge - origin - before
        const trade = ev.shiftKey && i < sizes.length - 1
        if (trade) size = Math.max(MIN, Math.min(size, sizes[i] + sizes[i + 1] - MIN))
        else {
          // A horizontal table stays inside the section width
          const max = vertical ? Infinity : innerW - t.x - (total - sizes[i])
          size = Math.max(MIN, Math.min(size, Math.max(MIN, max)))
        }
        size = r2(size)
        const next = [...sizes]
        if (trade) next[i + 1] = r2(sizes[i] + sizes[i + 1] - size)
        next[i] = size
        const at = origin + before + size
        setGuides(vertical ? { sectionId: s.id, y: at } : { sectionId: s.id, x: at })
        return updatePart(base, s.id, t.id, (q) => ({ ...(q as TablePart), columns: (q as TablePart).columns.map((c, j) => ({ ...c, size: next[j] })) }))
      },
      () => setGuides(null),
    )
  }

  /** Drag a column's grip to another position (the drop point is shown with a guide line) */
  const startColMove = (e: RPointerEvent, s: Section, t: TablePart, from: number) => {
    if (e.button !== 0) return
    const vertical = t.direction === 'vertical'
    const sizes = t.columns.map((c) => c.size)
    const starts = sizes.map((_, i) => sizes.slice(0, i).reduce((a, b) => a + b, 0))
    const origin = vertical ? t.y : t.x
    const grab = starts[from] + sizes[from] / 2
    // Insertion slot 0…n (before column k); from / from + 1 = no change
    let slot = from
    setColDrag({ partId: t.id, from })
    beginPointer(
      e,
      (dx, dy) => {
        const at = grab + (vertical ? dy : dx)
        slot = sizes.length
        for (let k = 0; k < sizes.length; k++)
          if (at < starts[k] + sizes[k] / 2) {
            slot = k
            break
          }
        const edge = origin + (slot < sizes.length ? starts[slot] : starts[sizes.length - 1] + sizes[sizes.length - 1])
        setGuides(vertical ? { sectionId: s.id, y: edge } : { sectionId: s.id, x: edge })
        return null
      },
      (_ev, moved) => {
        setGuides(null)
        setColDrag(null)
        if (!moved || slot === from || slot === from + 1) return
        const to = slot > from ? slot - 1 : slot
        const base = designRef.current
        onChange(updatePart(base, s.id, t.id, (q) => moveTableColumn(q as TablePart, from, to)))
        const c = selection.cell
        onSelect({ sectionId: s.id, partId: t.id, cell: c ? { ...c, field: movedIndex(c.field, from, to) } : undefined })
      },
    )
  }

  /** Drag a line end (connects when brought near a corner, edge midpoint or center of another part) */
  const startEndDrag = (e: RPointerEvent, s: Section, line: LinePart, which: 'start' | 'end') => {
    const sectionEl = (e.currentTarget as HTMLElement).closest<HTMLElement>('[data-section-id]')!
    const base = designRef.current
    const other = which === 'start' ? line.end : line.start
    setLinking({ sectionId: s.id, lineId: line.id })
    beginPointer(
      e,
      (_dx, _dy, ev) => {
        const r = sectionEl.getBoundingClientRect()
        let x = (ev.clientX - r.left) / scale
        let y = (ev.clientY - r.top) / scale
        // Connection candidates
        let best: { partId: string; anchor: LineAnchor; d: number; x: number; y: number } | null = null
        if (!noSnapKey(ev)) {
          for (const q of s.parts) {
            if (q.type === 'line' || q.id === line.id) continue
            for (const a of ANCHORS) {
              const pt = anchorPoint(q, a)
              const d = Math.hypot(pt.x - x, pt.y - y) * scale
              if (d <= LINK_PX && (!best || d < best.d)) best = { partId: q.id, anchor: a, d, ...pt }
            }
          }
        }
        let end: LineEnd
        const prev = which === 'start' ? line.start : line.end
        if (best) {
          end = { x: best.x, y: best.y, arrow: prev.arrow, attach: { partId: best.partId, anchor: best.anchor } }
        } else {
          if (ev.shiftKey) {
            // Shift: constrain the angle to 15° steps
            const len = Math.hypot(x - other.x, y - other.y)
            const ang = Math.round(Math.atan2(y - other.y, x - other.x) / (Math.PI / 12)) * (Math.PI / 12)
            x = other.x + Math.cos(ang) * len
            y = other.y + Math.sin(ang) * len
          } else {
            x = snapX(x)
            y = snapY(y, s.id)
          }
          end = { x: Math.max(0, Math.min(x, innerW)), y: Math.max(0, y), arrow: prev.arrow }
        }
        setLinking({ sectionId: s.id, lineId: line.id, hover: best ? { partId: best.partId, anchor: best.anchor } : undefined })
        return updatePart(base, s.id, line.id, (q) => {
          const l = q as LinePart
          const start = which === 'start' ? end : l.start
          const fin = which === 'end' ? end : l.end
          return { ...l, start, end: fin, ...lineBox(start, fin) }
        })
      },
      () => setLinking(null),
    )
  }

  const startSectionResize = (e: RPointerEvent, s: Section) => {
    onSelect({ sectionId: s.id })
    const base = designRef.current
    const oh = s.height
    const need = Math.max(5, ...s.parts.map((p) => p.y + p.h))
    beginPointer(e, (_dx, dy) =>
      updateSection(base, s.id, (x) => ({ ...x, height: Math.max(need, snapTo(oh + (s.kind === 'footer' ? -dy : dy), grid || 1)) })),
    )
  }

  /** Drag from an empty spot of a section → marquee selection */
  const startMarquee = (e: RPointerEvent, s: Section) => {
    if (e.button !== 0) return
    const el = e.currentTarget as HTMLElement
    const r = el.getBoundingClientRect()
    const x0 = (e.clientX - r.left) / scale
    const y0 = (e.clientY - r.top) / scale
    const additive = additiveKey(e)
    const keep = additive && selection.sectionId === s.id ? ids : []
    let box = { x: x0, y: y0, w: 0, h: 0 }
    beginPointer(
      e,
      (_dx, _dy, ev) => {
        const x1 = (ev.clientX - r.left) / scale
        const y1 = (ev.clientY - r.top) / scale
        box = { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) }
        setMarquee({ sectionId: s.id, ...box })
        return null
      },
      (_ev, moved) => {
        setMarquee(null)
        if (!moved) {
          if (!additive) onSelect({ sectionId: s.id })
          return
        }
        const sec = designRef.current.sections.find((x) => x.id === s.id)
        const hit = (sec?.parts ?? [])
          .filter((p) => p.x < box.x + box.w && p.x + Math.max(p.w, 0.5) > box.x && p.y < box.y + box.h && p.y + Math.max(p.h, 0.5) > box.y)
          .map((p) => p.id)
        const all = [...new Set([...keep, ...hit])]
        if (!all.length) onSelect({ sectionId: s.id })
        else onSelect({ sectionId: s.id, partId: all[all.length - 1], partIds: all.length > 1 ? all : undefined })
      },
    )
  }

  // Draw the grid at the snapping interval (5 mm when that would be too dense)
  const gridMm = grid > 0 && grid * scale >= 6 ? grid : 5
  const pageStyle: CSSProperties = {
    width: width * scale,
    height: pageH * scale,
    backgroundSize: showGrid ? `${scale * gridMm}px ${scale * gridMm}px` : undefined,
  }

  return (
    <div
      className="pjd-dropzone"
      onDragOver={onDragOver}
      onDrop={onDrop}
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onSelect({})
      }}
    >
      <div
        ref={pageRef}
        className={'pjd-page' + (showGrid ? ' has-grid' : '')}
        style={pageStyle}
        onPointerDown={(e) => {
          if (e.target === e.currentTarget) onSelect({})
        }}
      >
        {background && (
          <img className="pjd-background" src={background} alt="" draggable={false} style={{ width: width * scale, height: pageSizeMm(design.page).height * scale }} />
        )}
        <div
          className="pjd-margin"
          style={{ left: m.left * scale, top: m.top * scale, width: innerW * scale, height: (pageH - m.top - m.bottom) * scale }}
        />
        {pageH > pageSizeMm(design.page).height + 0.01 && (
          <div className="pjd-overflow" style={{ top: pageSizeMm(design.page).height * scale }}>
            {tr('ここから下は 1 ページに入りきりません（出力時は改ページされます）')}
          </div>
        )}
        {!design.sections.length && (
          <div className="pjd-placeholder" style={{ top: 40 * scale }}>
            {tr('左の「セクション」をここへドラッグ＆ドロップ')}
            <br />
            {tr('（パーツを直接ドロップするとコンテンツが作られます）')}
          </div>
        )}
        {items.map(({ section: s, top }) => {
          const selected = selection.sectionId === s.id && !selection.partId
          const multi = selection.sectionId === s.id && ids.length > 1
          return (
            <div
              key={s.id}
              data-section-id={s.id}
              className={`pjd-section is-${s.kind}` + (selection.sectionId === s.id ? ' is-active' : '') + (selected ? ' is-selected' : '')}
              style={{ left: m.left * scale, top: top * scale, width: innerW * scale, height: s.height * scale }}
              onPointerDown={(e) => {
                if (e.target === e.currentTarget) startMarquee(e, s)
              }}
            >
              <div className="pjd-section-tag" onPointerDown={() => onSelect({ sectionId: s.id })}>
                {L.section[s.kind]}
                {s.pageBreakBefore ? tr('（改ページ）') : ''}
              </div>
              {s.parts.map((p) => {
                const sel = selection.sectionId === s.id && ids.includes(p.id)
                const single = sel && !multi
                if (p.type === 'line') {
                  return (
                    <div
                      key={p.id}
                      className={'pjd-part is-line' + (sel ? ' is-selected' : '') + (multi && sel && selection.partId === p.id ? ' is-key' : '')}
                      style={{ left: p.x * scale, top: p.y * scale, width: p.w * scale, height: p.h * scale }}
                      onPointerDown={(e) => startMove(e, s, p)}
                      title={L.part[p.type]}
                    >
                      <PartView part={p} design={design} scale={scale} selected={sel} />
                      {single &&
                        (['start', 'end'] as const).map((w) => (
                          <span
                            key={w}
                            className={'pjd-end-handle' + (p[w].attach ? ' is-attached' : '')}
                            style={{ left: (p[w].x - p.x) * scale, top: (p[w].y - p.y) * scale }}
                            title={tr('{end}：ドラッグで移動。図形などの角・辺の中央に近づけると接続（Shift: 15° 単位 / {key}: 接続しない）', { end: w === 'start' ? tr('始点') : tr('終点'), key: NO_SNAP_LABEL })}
                            onPointerDown={(e) => startEndDrag(e, s, p, w)}
                          />
                        ))}
                    </div>
                  )
                }
                return (
                  <div
                    key={p.id}
                    className={'pjd-part' + (sel ? ' is-selected' : '') + (multi && sel && selection.partId === p.id ? ' is-key' : '') + ` is-${p.type}`}
                    style={{ left: p.x * scale, top: p.y * scale, width: p.w * scale, height: p.h * scale }}
                    onPointerDown={(e) => startMove(e, s, p)}
                    title={L.part[p.type]}
                  >
                    <PartView part={p} design={design} scale={scale} selectedCell={single ? selection.cell : undefined} selectedCellTo={single ? selection.cellTo : undefined} />
                    {single && p.type === 'table' && (
                      <ColumnHandles
                        t={p}
                        scale={scale}
                        title={tr('ドラッグで列幅を変更（Shift: 隣の列と幅をやり取り / {key}: グリッドに合わせない）', { key: NO_SNAP_LABEL })}
                        gripTitle={tr('ドラッグで列の場所を移動')}
                        dragging={colDrag?.partId === p.id ? colDrag.from : undefined}
                        onStart={(e, i) => startColResize(e, s, p, i)}
                        onGrip={(e, i) => startColMove(e, s, p, i)}
                      />
                    )}
                    {single && p.type !== 'table' && (
                      <>
                        <span className="pjd-handle is-e" onPointerDown={(e) => startResize(e, s, p, 'e')} />
                        <span className="pjd-handle is-s" onPointerDown={(e) => startResize(e, s, p, 's')} />
                        <span className="pjd-handle is-se" onPointerDown={(e) => startResize(e, s, p, 'se')} />
                      </>
                    )}
                    {linking?.sectionId === s.id &&
                      ANCHORS.map((a) => {
                        const pt = anchorPoint({ x: 0, y: 0, w: p.w, h: p.h }, a)
                        const on = linking.hover?.partId === p.id && linking.hover.anchor === a
                        return <span key={a} className={'pjd-anchor' + (on ? ' is-on' : '')} style={{ left: pt.x * scale, top: pt.y * scale }} />
                      })}
                  </div>
                )
              })}
              {guides?.sectionId === s.id && guides.x !== undefined && <div className="pjd-guide is-v" style={{ left: guides.x * scale }} />}
              {guides?.sectionId === s.id && guides.y !== undefined && <div className="pjd-guide is-h" style={{ top: guides.y * scale }} />}
              {marquee?.sectionId === s.id && (
                <div className="pjd-marquee" style={{ left: marquee.x * scale, top: marquee.y * scale, width: marquee.w * scale, height: marquee.h * scale }} />
              )}
              <div
                className={`pjd-section-resize is-${s.kind === 'footer' ? 'top' : 'bottom'}`}
                onPointerDown={(e) => startSectionResize(e, s)}
                title={tr('ドラッグで高さを変更')}
              />
            </div>
          )
        })}
        {/* Bottom of the body area (just above the footer) */}
        <div className="pjd-body-bottom" style={{ top: bodyBottom * scale, left: m.left * scale, width: innerW * scale }} />
      </div>
    </div>
  )
}

/** Grab areas on the column boundaries of a table's header (the whole table when it has no header) */
function ColumnHandles({
  t,
  scale,
  title,
  gripTitle,
  dragging,
  onStart,
  onGrip,
}: {
  t: TablePart
  scale: number
  title: string
  gripTitle: string
  /** Index of the column being moved */
  dragging?: number
  onStart: (e: RPointerEvent, i: number) => void
  onGrip: (e: RPointerEvent, i: number) => void
}) {
  const vertical = t.direction === 'vertical'
  const head = t.header.reduce((a, l) => a + l.size, 0)
  const band = (head > 0 ? head : vertical ? t.w : t.h) * scale
  let at = 0
  return (
    <>
      {t.columns.map((c, i) => {
        const start = at
        at += c.size
        const pos: CSSProperties = vertical ? { top: at * scale, left: 0, width: band } : { left: at * scale, top: 0, height: band }
        // Grip just outside the table (above a horizontal table, left of a vertical one)
        const grip: CSSProperties = vertical ? { top: start * scale, height: c.size * scale } : { left: start * scale, width: c.size * scale }
        return (
          <Fragment key={c.id}>
            <span
              className={'pjd-col-grip' + (vertical ? ' is-row' : '') + (dragging === i ? ' is-dragging' : '')}
              style={grip}
              title={gripTitle}
              onPointerDown={(e) => onGrip(e, i)}
            />
            <span className={'pjd-col-handle' + (vertical ? ' is-row' : '')} style={pos} title={title} onPointerDown={(e) => onStart(e, i)} />
          </Fragment>
        )
      })}
      {dragging !== undefined && (
        // Shade the column being moved
        <span
          className="pjd-col-moving"
          style={
            vertical
              ? { top: t.columns.slice(0, dragging).reduce((a, c) => a + c.size, 0) * scale, height: t.columns[dragging].size * scale, left: 0, right: 0 }
              : { left: t.columns.slice(0, dragging).reduce((a, c) => a + c.size, 0) * scale, width: t.columns[dragging].size * scale, top: 0, bottom: 0 }
          }
        />
      )}
    </>
  )
}

/** Boxes of parts (snap targets) */
function boxesOf(parts: Part[]): Box[] {
  return parts.map((q) => ({ x1: q.x, y1: q.y, x2: q.x + q.w, y2: q.y + q.h }))
}

/** Detach connections to parts that are not moving with the group */
function detachFrom(l: LinePart, group: string[]): LinePart {
  const fix = (e: LineEnd): LineEnd => {
    if (!e.attach || group.includes(e.attach.partId)) return e
    const { attach: _a, ...rest } = e
    return rest
  }
  const start = fix(l.start)
  const end = fix(l.end)
  return start === l.start && end === l.end ? l : { ...l, start, end }
}
