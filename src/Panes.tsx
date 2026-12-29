/**
 * Widths of the side panes, and the splitters to change them.
 * Everything is measured on the designer itself (not on the window), because it is often only a part of the host's page.
 */
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react'
import { useT } from './i18n'

export type PaneSide = 'left' | 'right' | 'data'
type Widths = Record<PaneSide, number>

const KEY = 'pdfjs-template-designer.panes'
const DEFAULTS: Widths = { left: 168, right: 340, data: 380 }
const MIN: Widths = { left: 132, right: 260, data: 240 }
const MAX: Widths = { left: 480, right: 760, data: 900 }
/** Room that is always left for the page */
const STAGE_MIN = 260
/** Below this width the three columns are stacked */
const NARROW = 720

const clamp = (v: number, min: number, max: number) => Math.round(Math.max(min, Math.min(max, v)))

function load(): Widths {
  const out = { ...DEFAULTS }
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Record<PaneSide, unknown>> | null
    for (const side of Object.keys(DEFAULTS) as PaneSide[]) {
      const v = saved?.[side]
      if (typeof v === 'number' && Number.isFinite(v)) out[side] = clamp(v, MIN[side], MAX[side])
    }
  } catch {
    // Storage may be unavailable or broken: use the defaults
  }
  return out
}

function save(widths: Widths) {
  try {
    localStorage.setItem(KEY, JSON.stringify(widths))
  } catch {
    // The widths still work until the page is closed
  }
}

/** Fits the chosen widths into the current width of the designer; the chosen widths themselves are kept */
function fit(chosen: Widths, total: number): Widths {
  if (!total) return chosen
  const room = total - STAGE_MIN
  const right = clamp(chosen.right, MIN.right, Math.max(MIN.right, room - Math.min(chosen.left, DEFAULTS.left)))
  const left = clamp(chosen.left, MIN.left, Math.max(MIN.left, room - right))
  return { left, right, data: clamp(chosen.data, MIN.data, Math.max(MIN.data, room)) }
}

export interface Panes {
  widths: Widths
  narrow: boolean
  /** Largest width of a pane now */
  max(side: PaneSide): number
  resize(side: PaneSide, width: number): void
  reset(side: PaneSide): void
  /** Remember the widths (called at the end of a drag) */
  commit(): void
}

export function usePanes(root: RefObject<HTMLElement | null>): Panes {
  const [chosen, setChosen] = useState(load)
  const [total, setTotal] = useState(0)
  const latest = useRef(chosen)
  useLayoutEffect(() => {
    const el = root.current
    if (!el) return
    const measure = () => setTotal(el.clientWidth)
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [root])

  const widths = fit(chosen, total)
  const max = (side: PaneSide) => {
    if (!total) return MAX[side]
    const other = side === 'left' ? widths.right : side === 'right' ? widths.left : 0
    return clamp(total - STAGE_MIN - other, MIN[side], MAX[side])
  }
  const update = (next: Widths) => {
    latest.current = next
    setChosen(next)
  }
  return {
    widths,
    narrow: total > 0 && total < NARROW,
    max,
    // The other pane keeps the width it is shown with
    resize: (side, width) => update({ ...latest.current, ...(side === 'data' ? {} : { left: widths.left, right: widths.right }), [side]: clamp(width, MIN[side], max(side)) }),
    reset: (side) => {
      update({ ...latest.current, [side]: DEFAULTS[side] })
      save(latest.current)
    },
    commit: () => save(latest.current),
  }
}

/** Border between a pane and the page: drag to resize, double-click to reset, ← → to adjust */
export function Splitter({ side, panes }: { side: PaneSide; panes: Panes }) {
  const { tr } = useT()
  const drag = useRef<{ x: number; width: number; moved: boolean } | null>(null)
  const [dragging, setDragging] = useState(false)
  const width = panes.widths[side]
  const sign = side === 'right' ? -1 : 1

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button) return
    e.preventDefault()
    e.currentTarget.focus({ preventScroll: true })
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { x: e.clientX, width, moved: false }
    setDragging(true)
  }
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d) return
    const by = (e.clientX - d.x) * sign
    // Ignore the small shake of a double-click
    if (!d.moved && Math.abs(by) < 3) return
    d.moved = true
    panes.resize(side, d.width + by)
  }
  const end = () => {
    if (drag.current?.moved) panes.commit()
    drag.current = null
    setDragging(false)
  }
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === 'ArrowLeft' ? -16 : e.key === 'ArrowRight' ? 16 : 0
    if (!step && e.key !== 'Home') return
    e.preventDefault()
    // The arrow keys also move the selected parts
    e.stopPropagation()
    if (!step) return panes.reset(side)
    panes.resize(side, width + step * sign)
    panes.commit()
  }

  return (
    <div
      className={`pjd-splitter is-${side}` + (dragging ? ' is-dragging' : '')}
      style={{ [side === 'right' ? 'right' : 'left']: width - 4 }}
      role="separator"
      aria-orientation="vertical"
      aria-label={side === 'left' ? tr('左の欄の幅') : side === 'right' ? tr('右の欄の幅') : tr('データの欄の幅')}
      aria-valuemin={MIN[side]}
      aria-valuemax={panes.max(side)}
      aria-valuenow={width}
      tabIndex={0}
      title={tr('ドラッグで幅を変更（ダブルクリックで元の幅）')}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={end}
      onPointerCancel={end}
      onDoubleClick={() => panes.reset(side)}
      onKeyDown={onKeyDown}
    />
  )
}
