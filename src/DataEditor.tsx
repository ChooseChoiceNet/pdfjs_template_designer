import type { VariableDef } from '@pdfjs-template/core'
import { useEffect, useState, type ReactNode } from 'react'
import { loadImageFile, pickImageFile } from './imageFile'
import { useT } from './i18n'

type Data = Record<string, unknown>
type Row = Record<string, unknown>

interface Props {
  variables: readonly VariableDef[]
  value: Data
  onChange: (v: Data) => void
  /** Extra controls next to the variable name (type selection, etc.) */
  renderHead?: (v: VariableDef) => ReactNode
  /** What to show when there is no value */
  emptyText?: string
  /** Show a "clear" button per value (resets to unset; for values) */
  allowUnset?: boolean
  /** Also add / show values that the template does not use */
  allowExtra?: boolean
}

function text(v: unknown): string {
  if (v === undefined || v === null) return ''
  return typeof v === 'object' ? JSON.stringify(v) : String(v)
}

/** Input string → value. Number-like strings become numbers (codes with a leading 0 stay strings) */
function autoValue(s: string): unknown {
  const t = s.trim()
  if (t !== '' && /^-?(0|[1-9]\d*)(\.\d+)?$/.test(t)) return Number(t)
  return s
}

const isoDate = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : '')

/** Editor for freely entering variable values (dummy data / values) */
export function DataEditor({ variables, value, onChange, renderHead, emptyText = '', allowUnset, allowExtra = true }: Props) {
  const { tr } = useT()
  const [mode, setMode] = useState<'form' | 'json'>('form')
  const put = (name: string, v: unknown) => {
    const next = { ...value }
    if (v === undefined) delete next[name]
    else next[name] = v
    onChange(next)
  }
  const known = new Set(variables.map((v) => v.name))
  const extra = allowExtra ? Object.keys(value).filter((k) => !known.has(k)) : []

  return (
    <div className="pjd-data">
      <div className="pjd-tabs is-small">
        <button type="button" className={mode === 'form' ? 'is-on' : ''} onClick={() => setMode('form')}>
          {tr('フォームで入力')}
        </button>
        <button type="button" className={mode === 'json' ? 'is-on' : ''} onClick={() => setMode('json')}>
          {tr('JSON で入力')}
        </button>
      </div>

      {mode === 'json' ? (
        <JsonEditor value={value} onChange={onChange} />
      ) : (
        <>
          {variables.map((v) => (
            <div key={v.name} className="pjd-var">
              <div className="pjd-var-head">
                <code title={v.name}>{v.name}</code>
                {v.label && !renderHead && <span className="pjd-note">{v.label}</span>}
                {renderHead?.(v)}
                {allowUnset && value[v.name] !== undefined && (
                  <button type="button" className="pjd-mini" title={tr('未設定に戻す')} onClick={() => put(v.name, undefined)}>
                    {tr('クリア')}
                  </button>
                )}
              </div>
              <ValueInput def={v} value={value[v.name]} onChange={(x) => put(v.name, x)} placeholder={emptyText} />
            </div>
          ))}
          {extra.length > 0 && <p className="pjd-sub-title">{tr('テンプレートで使っていない値')}</p>}
          {extra.map((k) => (
            <div key={k} className="pjd-var">
              <div className="pjd-var-head">
                <code>{k}</code>
                <span className="pjd-spacer" />
                <button type="button" className="pjd-mini is-danger" onClick={() => put(k, undefined)}>
                  {tr('削除')}
                </button>
              </div>
              {Array.isArray(value[k]) ? (
                <ArrayEditor rows={value[k] as Row[]} fields={[]} onChange={(x) => put(k, x)} />
              ) : (
                <textarea className="pjd-input" rows={1} value={text(value[k])} onChange={(e) => put(k, autoValue(e.target.value))} />
              )}
            </div>
          ))}
          {allowExtra && <AddValue onAdd={(name, isArray) => !(name in value) && put(name, isArray ? [] : '')} />}
        </>
      )}
    </div>
  )
}

function AddValue({ onAdd }: { onAdd: (name: string, isArray: boolean) => void }) {
  const { tr } = useT()
  const [name, setName] = useState('')
  const ok = /^[^\s{}|.]+$/.test(name)
  return (
    <div className="pjd-inline pjd-add-value">
      <input className="pjd-input" placeholder={tr('値を追加（変数名）')} value={name} onChange={(e) => setName(e.target.value)} />
      <button type="button" className="pjd-mini" disabled={!ok} onClick={() => (onAdd(name, false), setName(''))}>
        {tr('＋ 値')}
      </button>
      <button type="button" className="pjd-mini" disabled={!ok} onClick={() => (onAdd(name, true), setName(''))}>
        {tr('＋ 表データ')}
      </button>
    </div>
  )
}

function ValueInput({ def, value, onChange, placeholder }: { def: VariableDef; value: unknown; onChange: (v: unknown) => void; placeholder?: string }) {
  const { tr } = useT()
  switch (def.type) {
    case 'array':
      return <ArrayEditor rows={Array.isArray(value) ? (value as Row[]) : []} fields={def.fields ?? []} onChange={onChange} />
    case 'image':
      return <ImageValue value={typeof value === 'string' ? value : ''} onChange={onChange} />
    case 'number':
      return (
        <input
          type="number"
          className="pjd-input"
          value={typeof value === 'number' ? value : text(value)}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))}
        />
      )
    case 'date':
      return (
        <span className="pjd-inline">
          <input className="pjd-input" value={text(value)} placeholder={placeholder || tr('例: 2026-11-28 / 2026/11/28 10:00')} onChange={(e) => onChange(e.target.value)} />
          <input type="date" className="pjd-date" value={isoDate(value)} onChange={(e) => onChange(e.target.value)} title={tr('カレンダーから選ぶ')} />
        </span>
      )
    default:
      return (
        <textarea
          className="pjd-input"
          rows={Math.min(6, Math.max(1, text(value).split('\n').length))}
          value={text(value)}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
        />
      )
  }
}

function ImageValue({ value, onChange }: { value: string; onChange: (v: unknown) => void }) {
  const { tr, tx } = useT()
  const [err, setErr] = useState('')
  return (
    <div className="pjd-image-value">
      {value ? <img src={value} alt="" /> : <span className="pjd-note">{tr('（画像なし：パーツの画像を使います）')}</span>}
      <span className="pjd-inline">
        <button
          type="button"
          className="pjd-mini"
          onClick={async () => {
            const f = await pickImageFile()
            if (!f) return
            try {
              onChange((await loadImageFile(f)).src)
              setErr('')
            } catch (e) {
              setErr(tx(e instanceof Error ? e.message : String(e)))
            }
          }}
        >
          {tr('画像を選択…')}
        </button>
        {value && (
          <button type="button" className="pjd-mini" onClick={() => onChange('')}>
            {tr('外す')}
          </button>
        )}
      </span>
      {err && <span className="pjd-warn">{err}</span>}
    </div>
  )
}

/** Edit table data (an array) by rows and fields */
function ArrayEditor({ rows, fields, onChange }: { rows: Row[]; fields: string[]; onChange: (v: Row[]) => void }) {
  const { tr } = useT()
  const [newField, setNewField] = useState('')
  // Fields used by the template + fields present in the data
  const cols = [...new Set([...fields, ...rows.flatMap((r) => (r && typeof r === 'object' ? Object.keys(r) : []))])]
  const set = (i: number, f: string, s: string) => onChange(rows.map((r, j) => (j === i ? { ...r, [f]: autoValue(s) } : r)))
  const blank = () => Object.fromEntries(cols.map((f) => [f, '']))
  const move = (i: number, d: -1 | 1) => {
    const j = i + d
    if (j < 0 || j >= rows.length) return
    const a = [...rows]
    ;[a[i], a[j]] = [a[j], a[i]]
    onChange(a)
  }
  return (
    <div className="pjd-array">
      <div className="pjd-array-scroll">
        <table>
          <thead>
            <tr>
              <th>#</th>
              {cols.map((f) => (
                <th key={f} className={fields.includes(f) ? '' : 'is-extra'} title={fields.includes(f) ? tr('テンプレートで使う項目') : tr('テンプレートで使っていない項目')}>
                  {f}
                  {!fields.includes(f) && (
                    <button type="button" className="pjd-x" title={tr('この項目を削除')} onClick={() => onChange(rows.map(({ [f]: _, ...r }) => r))}>
                      ×
                    </button>
                  )}
                </th>
              ))}
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <td className="pjd-array-no">{i + 1}</td>
                {cols.map((f) => (
                  <td key={f}>
                    <input value={text(r?.[f])} onChange={(e) => set(i, f, e.target.value)} />
                  </td>
                ))}
                <td className="pjd-row-ops">
                  <button type="button" className="pjd-x" title={tr('上へ')} disabled={i === 0} onClick={() => move(i, -1)}>
                    ↑
                  </button>
                  <button type="button" className="pjd-x" title={tr('下へ')} disabled={i === rows.length - 1} onClick={() => move(i, 1)}>
                    ↓
                  </button>
                  <button type="button" className="pjd-x" title={tr('この行を複製')} onClick={() => onChange([...rows.slice(0, i + 1), { ...r }, ...rows.slice(i + 1)])}>
                    ⎘
                  </button>
                  <button type="button" className="pjd-x" title={tr('下に空の行を挿入')} onClick={() => onChange([...rows.slice(0, i + 1), blank(), ...rows.slice(i + 1)])}>
                    ＋
                  </button>
                  <button type="button" className="pjd-x is-danger" title={tr('削除')} onClick={() => onChange(rows.filter((_, j) => j !== i))}>
                    ×
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="pjd-inline">
        <button type="button" className="pjd-mini" onClick={() => onChange([...rows, blank()])}>
          {tr('＋ 行を追加')}
        </button>
        <button type="button" className="pjd-mini" onClick={() => onChange([...rows, ...rows.map((r) => ({ ...r }))])} disabled={!rows.length} title={tr('改ページの確認用')}>
          {tr('行を倍に')}
        </button>
        <button type="button" className="pjd-mini is-danger" onClick={() => onChange([])} disabled={!rows.length}>
          {tr('全行削除')}
        </button>
        <span className="pjd-note">{tr('{n} 行', { n: rows.length })}</span>
      </div>
      <div className="pjd-inline">
        <input className="pjd-input" placeholder={tr('項目を追加')} value={newField} onChange={(e) => setNewField(e.target.value)} />
        <button
          type="button"
          className="pjd-mini"
          disabled={!newField.trim() || cols.includes(newField.trim())}
          onClick={() => {
            const f = newField.trim()
            onChange(rows.length ? rows.map((r) => ({ ...r, [f]: '' })) : [{ ...blank(), [f]: '' }])
            setNewField('')
          }}
        >
          {tr('＋ 項目')}
        </button>
      </div>
    </div>
  )
}

/** Edit everything as JSON (applied as soon as it is valid JSON) */
function JsonEditor({ value, onChange }: { value: Data; onChange: (v: Data) => void }) {
  const { tr } = useT()
  const [src, setSrc] = useState(() => JSON.stringify(value, null, 2))
  const [error, setError] = useState('')
  const [focused, setFocused] = useState(false)
  useEffect(() => {
    // Apply external changes unless the user is typing
    if (!focused) setSrc(JSON.stringify(value, null, 2))
  }, [value, focused])
  return (
    <div className="pjd-stack">
      <textarea
        className="pjd-input pjd-json"
        spellCheck={false}
        rows={18}
        value={src}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChange={(e) => {
          setSrc(e.target.value)
          try {
            const v = JSON.parse(e.target.value)
            if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error(tr('{ "変数名": 値, … } の形にしてください'))
            setError('')
            onChange(v)
          } catch (err) {
            setError(err instanceof Error ? err.message : String(err))
          }
        }}
      />
      {error ? <span className="pjd-warn">{error}</span> : <span className="pjd-note">{tr('正しい JSON になった時点で反映されます')}</span>}
    </div>
  )
}
