import type { LineDef, TablePart } from '@pdfjs-template/core'
import { useState } from 'react'
import { Row } from './fields'
import { applyBorderPreset, type BorderPreset, type CellRange } from './tableRange'
import { useT, type MessageKey } from './i18n'

/** Line kinds offered for drawing (Excel's line style list) */
const PENS: [string, MessageKey, Omit<LineDef, 'color'>][] = [
  ['thin', '細線', { width: 0.5, style: 'solid' }],
  ['medium', '中線', { width: 1, style: 'solid' }],
  ['thick', '太線', { width: 1.5, style: 'solid' }],
  ['dashed', '破線', { width: 0.5, style: 'dashed' }],
  ['dotted', '点線', { width: 0.75, style: 'dotted' }],
  ['double', '二重線', { width: 1.5, style: 'double' }],
]

/** Edges drawn in a preset's icon: T / B / L / R = outline sides, H / V = inside lines; thick / double variants */
const PRESETS: [BorderPreset, MessageKey, string][] = [
  ['bottom', '下罫線', 'B'],
  ['top', '上罫線', 'T'],
  ['left', '左罫線', 'L'],
  ['right', '右罫線', 'R'],
  ['none', '枠なし', ''],
  ['all', '格子', 'TBLRHV'],
  ['outline', '外枠', 'TBLR'],
  ['thickOutline', '太い外枠', 'TBLR!'],
  ['inside', '内側', 'HV'],
  ['insideH', '内側の横線', 'H'],
  ['insideV', '内側の縦線', 'V'],
  ['doubleBottom', '下二重罫線', 'B='],
]

/** Remember the pen between selections */
let lastPen: { kind: string; color: string } = { kind: 'thin', color: '#000000' }

function PresetIcon({ edges }: { edges: string }) {
  const on = (k: string) => edges.includes(k)
  const w = edges.includes('!') ? 2.4 : 1.4
  const faint = { stroke: '#b9c0cc', strokeWidth: 0.8, strokeDasharray: '1.5 1.5' }
  const solid = { stroke: 'currentColor', strokeWidth: w, strokeLinecap: 'square' as const }
  const L = (k: string, x1: number, y1: number, x2: number, y2: number) =>
    on(k) ? (
      k === 'B' && edges.includes('=') ? (
        <g key={k}>
          <line x1={x1} y1={y2 - 1.2} x2={x2} y2={y2 - 1.2} {...solid} strokeWidth={0.9} />
          <line x1={x1} y1={y2 + 0.8} x2={x2} y2={y2 + 0.8} {...solid} strokeWidth={0.9} />
        </g>
      ) : (
        <line key={k} x1={x1} y1={y1} x2={x2} y2={y2} {...solid} />
      )
    ) : (
      <line key={k} x1={x1} y1={y1} x2={x2} y2={y2} {...faint} />
    )
  return (
    <svg viewBox="0 0 18 18" width="18" height="18" aria-hidden>
      {L('H', 2, 9, 16, 9)}
      {L('V', 9, 2, 9, 16)}
      {L('T', 2, 2, 16, 2)}
      {L('B', 2, 16, 16, 16)}
      {L('L', 2, 2, 2, 16)}
      {L('R', 16, 2, 16, 16)}
    </svg>
  )
}

/** Excel-like borders of the selected cell range: pick the line, then a preset */
export function BorderEdit({ t, range, count, onChange }: { t: TablePart; range: CellRange; count: number; onChange: (t: TablePart) => void }) {
  const { tr } = useT()
  const [pen, setPenState] = useState(lastPen)
  const setPen = (p: typeof pen) => {
    lastPen = p
    setPenState(p)
  }
  const kind = PENS.find(([k]) => k === pen.kind) ?? PENS[0]
  const line: LineDef = { ...kind[2], color: pen.color }
  const v = t.direction === 'vertical'
  const rows = range.r2 - range.r1 + 1
  const fields = range.f2 - range.f1 + 1
  return (
    <>
      <p className="pjd-note">
        {tr('選択範囲: {rows} × {cols}（{n} セル）。Shift+クリック / Shift+ドラッグで範囲を選べます。', {
          rows: v ? fields : rows,
          cols: v ? rows : fields,
          n: count,
        })}
      </p>
      <Row label={tr('線の種類')}>
        <span className="pjd-toggles">
          {PENS.map(([k, label, def]) => (
            <button
              key={k}
              type="button"
              className={'pjd-toggle pjd-pen' + (pen.kind === k ? ' is-on' : '')}
              title={tr(label)}
              aria-pressed={pen.kind === k}
              onClick={() => setPen({ ...pen, kind: k })}
            >
              <svg viewBox="0 0 28 10" width="28" height="10" aria-hidden>
                {def.style === 'double' ? (
                  <>
                    <line x1="2" y1="3.5" x2="26" y2="3.5" stroke="currentColor" strokeWidth="1" />
                    <line x1="2" y1="6.5" x2="26" y2="6.5" stroke="currentColor" strokeWidth="1" />
                  </>
                ) : (
                  <line
                    x1="2"
                    y1="5"
                    x2="26"
                    y2="5"
                    stroke="currentColor"
                    strokeWidth={def.width * 1.6}
                    strokeDasharray={def.style === 'dashed' ? '4 2.5' : def.style === 'dotted' ? '0.1 2.6' : undefined}
                    strokeLinecap={def.style === 'dotted' ? 'round' : undefined}
                  />
                )}
              </svg>
            </button>
          ))}
        </span>
      </Row>
      <Row label={tr('線の色')}>
        <input type="color" value={pen.color} onChange={(e) => setPen({ ...pen, color: e.target.value })} />
      </Row>
      <Row label={tr('罫線')} wide>
        <span className="pjd-toggles pjd-border-presets">
          {PRESETS.map(([p, label, edges]) => (
            <button key={p} type="button" className="pjd-toggle is-icon" title={tr(label)} onClick={() => onChange(applyBorderPreset(t, range, p, line))}>
              <PresetIcon edges={edges} />
              <span>{tr(label)}</span>
            </button>
          ))}
          <button type="button" className="pjd-toggle is-icon" title={tr('選んだセルの罫線の指定を消して、表の外枠・内側の設定に戻す')} onClick={() => onChange(applyBorderPreset(t, range, 'reset', line))}>
            <span>{tr('既定に戻す')}</span>
          </button>
        </span>
      </Row>
    </>
  )
}
