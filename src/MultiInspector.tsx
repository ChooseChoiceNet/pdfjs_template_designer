import { movePart, newId, type LineEnd, type Part, type Section, type TemplateDesign } from '@pdfjs-template/core'
import { Group, Num, Row, StyleEdit } from './fields'
import { PartFields } from './Inspector'
import { SectionFitButtons } from './SectionFitButtons'
import { alignParts, applyDiff, commonOf, resizable, updateSection, type AlignOp, type Selection } from './state'
import { useT, type MessageKey } from './i18n'

interface Props {
  parts: Part[]
  section: Section
  design: TemplateDesign
  selection: Selection
  onSelect: (s: Selection) => void
  onChange: (d: TemplateDesign) => void
}

const ALIGN: [AlignOp, string, MessageKey, MessageKey][] = [
  ['left', '⇤', '左揃え', '左'],
  ['hcenter', '↔', '左右中央揃え', '左右中央'],
  ['right', '⇥', '右揃え', '右'],
  ['top', '⤒', '上揃え', '上'],
  ['vcenter', '↕', '上下中央揃え', '上下中央'],
  ['bottom', '⤓', '下揃え', '下'],
]

/** Multi-selection: alignment and editing of the properties all parts share */
export function MultiInspector({ parts, section, design, selection, onSelect, onChange }: Props) {
  const { tr, L } = useT()
  const ids = parts.map((p) => p.id)
  const base = parts.find((p) => p.id === selection.partId) ?? parts[parts.length - 1]
  const align = (op: AlignOp) => onChange(alignParts(design, section.id, ids, op, base.id))
  const types = [...new Set(parts.map((p) => p.type))]
  const sameType = types.length === 1 ? types[0] : null
  const common = commonOf(parts) as Part
  const sizable = parts.filter(resizable)

  /** Apply only the changed properties to every part */
  const apply = (fn: (p: Part) => Part) =>
    onChange(updateSection(design, section.id, (s) => ({ ...s, parts: s.parts.map((p) => (ids.includes(p.id) ? fn(p) : p)) })))
  const setCommon = (patch: Partial<Part>) => apply((p) => applyDiff(p, common, { ...common, ...patch }))

  return (
    <div className="pjd-inspector">
      <h3>
        {tr('{n} 個のパーツ', { n: parts.length })}
        <span className="pjd-sub">（{L.section[section.kind]}{tr('・')}{sameType ? L.part[sameType] : types.map((t) => L.part[t]).join(tr('・'))}）</span>
      </h3>

      <Group title={tr('揃える')}>
        <Row label={tr('位置')}>
          <span className="pjd-toggles">
            {ALIGN.map(([op, icon, label, short]) => (
              <button key={op} type="button" className="pjd-toggle is-icon" title={tr(label)} onClick={() => align(op)}>
                {icon}
                <span>{tr(short)}</span>
              </button>
            ))}
          </span>
        </Row>
        {parts.length >= 3 && (
          <Row label={tr('間隔')}>
            <span className="pjd-toggles">
              <button type="button" className="pjd-toggle" onClick={() => align('hdist')} title={tr('左右の間隔を等しくする')}>
                {tr('⇹ 横に等間隔')}
              </button>
              <button type="button" className="pjd-toggle" onClick={() => align('vdist')} title={tr('上下の間隔を等しくする')}>
                {tr('⇳ 縦に等間隔')}
              </button>
            </span>
          </Row>
        )}
        <SectionFitButtons design={design} sectionId={section.id} ids={ids} onChange={onChange} multi />
        <Row label={tr('大きさ')}>
          <span className="pjd-toggles">
            <button type="button" className="pjd-toggle" disabled={sizable.length < 2} onClick={() => align('width')}>
              {tr('幅を揃える')}
            </button>
            <button type="button" className="pjd-toggle" disabled={sizable.length < 2} onClick={() => align('height')}>
              {tr('高さを揃える')}
            </button>
            <button type="button" className="pjd-toggle" disabled={sizable.length < 2} onClick={() => align('size')}>
              {tr('両方')}
            </button>
          </span>
        </Row>
        <p className="pjd-note">
          {tr('位置は選択範囲の端・中央に揃えます。大きさは基準のパーツ（{part}・点線の枠。最後にクリックしたもの）に合わせます', { part: L.part[base.type] })}
          {sizable.length < parts.length ? tr('（表・線は大きさを変えません）') : ''}{tr('。')}
        </p>
      </Group>

      <Group title={tr('位置・サイズ（共通）')}>
        <Row label="X / Y">
          <span className="pjd-inline">
            <Num value={common.x} min={0} step={0.5} onChange={(x) => apply((p) => movePart(p, x, p.y))} suffix="mm" />
            <Num value={common.y} min={0} step={0.5} onChange={(y) => apply((p) => movePart(p, p.x, y))} suffix="mm" />
          </span>
        </Row>
        {sizable.length === parts.length && (
          <Row label={tr('幅 / 高さ')}>
            <span className="pjd-inline">
              <Num value={common.w} min={0.5} step={0.5} onChange={(w) => apply((p) => ({ ...p, w }))} suffix="mm" />
              <Num value={common.h} min={0.5} step={0.5} onChange={(h) => apply((p) => ({ ...p, h }))} suffix="mm" />
            </span>
          </Row>
        )}
        <p className="pjd-note">{tr('空欄はパーツごとに値が違う項目です。入力すると全員に同じ値を設定します。')}</p>
      </Group>

      {sameType && sameType !== 'table' && <PartFields p={common} set={setCommon} section={section} multi />}
      {sameType === 'table' && <p className="pjd-note">{tr('表の列・セルの設定は 1 つずつ選択して変更してください。')}</p>}
      {!sameType && <p className="pjd-note">{tr('種類が違うパーツを選んでいるため、共通の書式だけを変更できます。')}</p>}

      {!types.includes('line') && (
        <Group title={tr('書式（共通）')}>
          <StyleEdit value={common.style} onChange={(style) => setCommon({ style })} padding={!types.includes('table')} />
        </Group>
      )}

      <div className="pjd-inline pjd-actions">
        <button
          type="button"
          className="pjd-btn"
          onClick={() => {
            const { next, copies } = duplicateParts(design, section.id, ids)
            onChange(next)
            onSelect({ sectionId: section.id, partId: copies[copies.length - 1], partIds: copies })
          }}
        >
          {tr('まとめて複製')}
        </button>
        <button
          type="button"
          className="pjd-btn is-danger"
          onClick={() => {
            onChange(updateSection(design, section.id, (s) => ({ ...s, parts: s.parts.filter((x) => !ids.includes(x.id)) })))
            onSelect({ sectionId: section.id })
          }}
        >
          {tr('まとめて削除')}
        </button>
        <button type="button" className="pjd-btn" onClick={() => onSelect({ sectionId: section.id, partId: base.id })}>
          {tr('選択を 1 つに')}
        </button>
      </div>
    </div>
  )
}

/** Duplicate parts (line connections between duplicated parts are reconnected to the copies) */
export function duplicateParts(d: TemplateDesign, sectionId: string, ids: string[]): { next: TemplateDesign; copies: string[] } {
  const sec = d.sections.find((s) => s.id === sectionId)
  if (!sec) return { next: d, copies: [] }
  const src = sec.parts.filter((p) => ids.includes(p.id))
  const map = new Map(src.map((p) => [p.id, newId('part')]))
  const copies = src.map((p) => {
    let c = movePart({ ...structuredClone(p), id: map.get(p.id)! }, p.x + 3, p.y + 3)
    if (c.type === 'line') {
      const fix = (e: LineEnd): LineEnd => {
        if (!e.attach) return e
        const to = map.get(e.attach.partId)
        if (to) return { ...e, attach: { ...e.attach, partId: to } }
        const { attach: _a, ...rest } = e
        return rest
      }
      c = { ...c, start: fix(c.start), end: fix(c.end) }
    }
    return c
  })
  const next = updateSection(d, sectionId, (s) => ({
    ...s,
    height: Math.max(s.height, ...copies.map((c) => c.y + c.h)),
    parts: [...s.parts, ...copies],
  }))
  return { next, copies: copies.map((c) => c.id) }
}
