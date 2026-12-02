import type { BoxStyle, FontDef, LineDef } from '@pdfjs-template/core'
import { useEffect, useState, type ReactNode } from 'react'
import { familyLabel, useFontChoices } from './fontChoices'
import { useT, type MessageKey } from './i18n'

export function Row({ label, children, wide }: { label: ReactNode; children: ReactNode; wide?: boolean }) {
  return (
    <label className={'pjd-row' + (wide ? ' is-wide' : '')}>
      <span className="pjd-row-label">{label}</span>
      <span className="pjd-row-body">{children}</span>
    </label>
  )
}

export function Group({ title, children, defaultOpen = true }: { title: ReactNode; children: ReactNode; defaultOpen?: boolean }) {
  return (
    <details className="pjd-group" open={defaultOpen}>
      <summary>{title}</summary>
      <div className="pjd-group-body">{children}</div>
    </details>
  )
}

/** Keeps the text while typing and applies it once it is a valid number */
export function Num({
  value,
  onChange,
  step = 1,
  min,
  max,
  suffix,
}: {
  value: number | undefined
  onChange: (v: number) => void
  step?: number
  min?: number
  max?: number
  suffix?: string
}) {
  const [text, setText] = useState(value === undefined ? '' : String(round(value)))
  useEffect(() => {
    setText((t) => (Number(t) === value ? t : value === undefined ? '' : String(round(value))))
  }, [value])
  return (
    <span className="pjd-num">
      <input
        type="number"
        value={text}
        step={step}
        min={min}
        max={max}
        onChange={(e) => {
          setText(e.target.value)
          const n = Number(e.target.value)
          if (e.target.value !== '' && Number.isFinite(n)) onChange(clamp(n, min, max))
        }}
      />
      {suffix && <span className="pjd-suffix">{suffix}</span>}
    </span>
  )
}
const round = (v: number) => Math.round(v * 100) / 100
const clamp = (v: number, min?: number, max?: number) => Math.min(max ?? Infinity, Math.max(min ?? -Infinity, v))

export function Txt({ value, onChange, placeholder }: { value: string | undefined; onChange: (v: string) => void; placeholder?: string }) {
  return <input type="text" className="pjd-input" value={value ?? ''} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
}

export function Area({ value, onChange, rows = 3 }: { value: string | undefined; onChange: (v: string) => void; rows?: number }) {
  return <textarea className="pjd-input" rows={rows} value={value ?? ''} onChange={(e) => onChange(e.target.value)} />
}

export function Sel<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: [T, string][] }) {
  return (
    <select className="pjd-input" value={value} onChange={(e) => onChange(e.target.value as T)}>
      {options.map(([v, l]) => (
        <option key={v} value={v}>
          {l}
        </option>
      ))}
    </select>
  )
}

export function Chk({ value, onChange, label }: { value: boolean | undefined; onChange: (v: boolean) => void; label: ReactNode }) {
  return (
    <label className="pjd-check">
      <input type="checkbox" checked={!!value} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  )
}

/** Color (can be set to none = transparent / default) */
export function ColorPick({ value, onChange, allowNone = true, noneLabel: noneLabelProp }: { value: string | undefined; onChange: (v: string | undefined) => void; allowNone?: boolean; noneLabel?: string }) {
  const { tr } = useT()
  const noneLabel = noneLabelProp ?? tr('なし')
  return (
    <span className="pjd-color">
      <input type="color" value={value ?? '#ffffff'} onChange={(e) => onChange(e.target.value)} />
      {allowNone && (
        <button type="button" className={'pjd-mini' + (!value ? ' is-on' : '')} onClick={() => onChange(undefined)}>
          {noneLabel}
        </button>
      )}
    </span>
  )
}

export const LINE_STYLES: [LineDef['style'], MessageKey][] = [
  ['solid', '実線'],
  ['dashed', '破線'],
  ['dotted', '点線'],
  ['double', '二重線'],
  ['none', 'なし'],
]

export function LineEdit({ value, onChange }: { value: LineDef; onChange: (v: LineDef) => void }) {
  const { tr } = useT()
  const styles = LINE_STYLES.map(([k, l]) => [k, tr(l)] as [LineDef['style'], string])
  return (
    <span className="pjd-inline">
      <Num value={value.width} step={0.1} min={0} onChange={(width) => onChange({ ...value, width })} suffix="pt" />
      <Sel value={value.style ?? ('' as 'solid')} options={value.style ? styles : [['' as 'solid', tr('（混在）')], ...styles]} onChange={(style) => onChange({ ...value, style })} />
      <input type="color" value={value.color ?? '#000000'} onChange={(e) => onChange({ ...value, color: e.target.value })} />
    </span>
  )
}

/** Border override (enabled with the checkbox) */
export function OptionalLine({ value, onChange, label: labelProp }: { value: LineDef | undefined; onChange: (v: LineDef | undefined) => void; label?: string }) {
  const { tr } = useT()
  const label = labelProp ?? tr('枠線')
  return (
    <>
      <Row label={label}>
        <Chk value={!!value} onChange={(on) => onChange(on ? { width: 0.5, style: 'solid', color: '#000000' } : undefined)} label={tr('指定する')} />
      </Row>
      {value && (
        <Row label="">
          <LineEdit value={value} onChange={onChange} />
        </Row>
      )}
    </>
  )
}

export function FontEdit({ value, onChange }: { value: FontDef | undefined; onChange: (v: FontDef) => void }) {
  const { tr } = useT()
  const f = value ?? {}
  const set = (patch: Partial<FontDef>) => onChange({ ...f, ...patch })
  return (
    <>
      <Row label={tr('サイズ')}>
        <span className="pjd-inline">
          <Num value={f.size} step={0.1} min={1} onChange={(size) => set({ size })} suffix="pt" />
          <button type="button" className="pjd-mini" onClick={() => set({ size: undefined })} title={tr('既定に戻す')}>
            {tr('既定')}
          </button>
        </span>
      </Row>
      <Row label={tr('ファミリー')}>
        <FamilySelect value={f.family} onChange={(family) => set({ family })} />
      </Row>
      <Row label={tr('装飾')}>
        <span className="pjd-toggles">
          <Toggle on={f.bold} onClick={() => set({ bold: !f.bold })} title={tr('太字')}>
            <b>B</b>
          </Toggle>
          <Toggle on={f.italic} onClick={() => set({ italic: !f.italic })} title={tr('イタリック')}>
            <i>I</i>
          </Toggle>
          <Toggle on={f.underline} onClick={() => set({ underline: !f.underline })} title={tr('下線')}>
            <u>U</u>
          </Toggle>
          <Toggle on={f.strike} onClick={() => set({ strike: !f.strike })} title={tr('取り消し線')}>
            <s>S</s>
          </Toggle>
        </span>
      </Row>
      <Row label={tr('文字色')}>
        <ColorPick value={f.color} onChange={(color) => set({ color })} noneLabel={tr('既定')} />
      </Row>
    </>
  )
}

export function Toggle({ on, onClick, title, children }: { on?: boolean; onClick: () => void; title: string; children: ReactNode }) {
  return (
    <button type="button" className={'pjd-toggle' + (on ? ' is-on' : '')} onClick={onClick} title={title} aria-pressed={!!on}>
      {children}
    </button>
  )
}

export function AlignEdit({ value, onChange }: { value: BoxStyle; onChange: (v: BoxStyle) => void }) {
  const { tr } = useT()
  return (
    <>
      <Row label={tr('横位置')}>
        <span className="pjd-toggles">
          {(
            [
              ['left', tr('左')],
              ['center', tr('中')],
              ['right', tr('右')],
            ] as const
          ).map(([a, l]) => (
            <Toggle key={a} on={value.align === a} onClick={() => onChange({ ...value, align: value.align === a ? undefined : a })} title={l}>
              {l}
            </Toggle>
          ))}
        </span>
      </Row>
      <Row label={tr('縦位置')}>
        <span className="pjd-toggles">
          {(
            [
              ['top', tr('上')],
              ['middle', tr('中')],
              ['bottom', tr('下')],
            ] as const
          ).map(([a, l]) => (
            <Toggle key={a} on={value.vAlign === a} onClick={() => onChange({ ...value, vAlign: value.vAlign === a ? undefined : a })} title={l}>
              {l}
            </Toggle>
          ))}
        </span>
      </Row>
    </>
  )
}

/** Edit font, alignment, background, border and padding together */
export function StyleEdit({
  value,
  onChange,
  padding = true,
  border = true,
}: {
  value: BoxStyle | undefined
  onChange: (v: BoxStyle) => void
  padding?: boolean
  /** Show the all-sides border (table cells use the border presets instead) */
  border?: boolean
}) {
  const { tr } = useT()
  const s = value ?? {}
  return (
    <>
      <FontEdit value={s.font} onChange={(font) => onChange({ ...s, font })} />
      <AlignEdit value={s} onChange={onChange} />
      <Row label={tr('背景色')}>
        <ColorPick value={s.bg} onChange={(bg) => onChange({ ...s, bg })} />
      </Row>
      {border && <OptionalLine value={s.border} onChange={(b) => onChange({ ...s, border: b })} />}
      {padding && (
        <Row label={tr('余白')}>
          <span className="pjd-inline">
            <Num value={s.padding} step={0.1} min={0} onChange={(p) => onChange({ ...s, padding: p })} suffix="mm" />
            <button type="button" className="pjd-mini" onClick={() => onChange({ ...s, padding: undefined })}>
              {tr('既定')}
            </button>
          </span>
        </Row>
      )}
    </>
  )
}

const LOAD_SYSTEM = '\u0000load'

/** Font family (the bundled Gothic / Mincho and system fonts) */
export function FamilySelect({ value, onChange, allowDefault = true }: { value: string | undefined; onChange: (v: string | undefined) => void; allowDefault?: boolean }) {
  const { tr, tx } = useT()
  const fc = useFontChoices()
  const sys = fc.system ?? []
  const known = !value || value === 'gothic' || value === 'mincho' || sys.some((x) => x.family === value)
  return (
    <span className="pjd-stack">
      <select
        className="pjd-input"
        value={value ?? ''}
        style={value && value !== 'gothic' && value !== 'mincho' ? { fontFamily: `"${value}"` } : undefined}
        onChange={(e) => {
          const v = e.target.value
          if (v === LOAD_SYSTEM) return fc.load()
          onChange(v || undefined)
        }}
      >
        {allowDefault && <option value="">{tr('（既定）')}</option>}
        <option value="gothic">{familyLabel('gothic', null, tr)}</option>
        <option value="mincho">{familyLabel('mincho', null, tr)}</option>
        {!known && <option value={value}>{familyLabel(value, sys, tr)}</option>}
        {sys.length > 0 && (
          <optgroup label={tr('システムのフォント（{n}）', { n: sys.length })}>
            {sys.map((x) => (
              <option key={x.family} value={x.family}>
                {familyLabel(x.family, sys, tr)}
              </option>
            ))}
          </optgroup>
        )}
        {(fc.status === 'idle' || fc.status === 'error') && <option value={LOAD_SYSTEM}>{tr('システムのフォントを読み込む…')}</option>}
      </select>
      {fc.status === 'loading' && <span className="pjd-note">{tr('システムのフォントを読み込み中…')}</span>}
      {fc.status === 'error' && <span className="pjd-warn">{tr('フォント一覧を取得できません: {error}', { error: tx(fc.error ?? '') })}</span>}
      {value && value !== 'gothic' && value !== 'mincho' && (
        <span className="pjd-note">{tr('システムのフォントです。PDF に埋め込むかはダウンロード時に選べます。')}</span>
      )}
    </span>
  )
}
