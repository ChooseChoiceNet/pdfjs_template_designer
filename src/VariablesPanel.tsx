import { createDummyData, valuesOf, type TemplateDesign, type VariableDef } from '@pdfjs-template/core'
import { DataEditor } from './DataEditor'
import { Sel } from './fields'
import type { DesignerHost } from './host'
import { useT } from './i18n'

export type DataTarget = 'dummy' | 'value'

interface Props {
  design: TemplateDesign
  host: DesignerHost
  target: DataTarget
  onTarget: (t: DataTarget) => void
  onChange: (d: TemplateDesign) => void
  onMessage: (msg: string, error?: boolean) => void
}

/** Read and update dummy data / values (shared by the panel and the preview) */
export function dataOf(design: TemplateDesign, target: DataTarget): Record<string, unknown> {
  return target === 'dummy' ? design.dummy : valuesOf(design)
}

export function withData(design: TemplateDesign, target: DataTarget, data: Record<string, unknown>): TemplateDesign {
  if (target === 'dummy') return { ...design, dummy: data }
  return { ...design, variables: design.variables.map((v) => ({ ...v, value: data[v.name] })) }
}

export function VariablesPanel({ design, host, target, onTarget, onChange, onMessage }: Props) {
  const { tr, tx } = useT()
  const vars = design.variables
  const data = dataOf(design, target)
  const setDef = (name: string, patch: Partial<VariableDef>) =>
    onChange({ ...design, variables: design.variables.map((v) => (v.name === name ? { ...v, ...patch } : v)) })

  const importJson = async () => {
    const f = await host.openFile?.('.json,application/json')
    if (!f) return
    try {
      const obj = JSON.parse(f.text) as Record<string, unknown>
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error(tr('オブジェクト形式の JSON ではありません'))
      onChange(withData(design, target, { ...data, ...obj }))
      const unknown = Object.keys(obj).filter((k) => !vars.some((v) => v.name === k))
      onMessage(tr('{name} を読み込みました', { name: f.name }) + (unknown.length ? tr('（テンプレートに無い変数: {names}）', { names: unknown.join(', ') }) : ''))
    } catch (e) {
      onMessage(tr('JSON を読み込めません: ') + tx(e instanceof Error ? e.message : String(e)), true)
    }
  }

  return (
    <div className="pjd-inspector">
      <h3>{tr('変数とデータ')}</h3>
      <div className="pjd-tabs is-small">
        <button type="button" className={target === 'dummy' ? 'is-on' : ''} onClick={() => onTarget('dummy')}>
          {tr('ダミーデータ（プレビュー用）')}
        </button>
        <button type="button" className={target === 'value' ? 'is-on' : ''} onClick={() => onTarget('value')}>
          {tr('設定値（出力用）')}
        </button>
      </div>
      <p className="pjd-note">
        {target === 'dummy'
          ? tr('プレビューで使う仮の値です。自由に入力・追加でき、テンプレートに保存されます。')
          : tr('テンプレートの変数に設定する値です。保存したテンプレートを外部から読み込むと、この値で PDF を出力できます（ライブラリの setValue で上書き可）。')}
      </p>
      <div className="pjd-inline pjd-actions">
        {target === 'dummy' ? (
          <>
            <button type="button" className="pjd-btn" onClick={() => onChange({ ...design, dummy: createDummyData(design) })} title={tr('値が無い変数にだけサンプルを入れる')}>
              {tr('未入力を自動生成')}
            </button>
            <button
              type="button"
              className="pjd-btn"
              onClick={() => window.confirm(tr('入力済みのダミーデータを消して作り直しますか？')) && onChange({ ...design, dummy: createDummyData({ ...design, dummy: {} }) })}
            >
              {tr('すべて作り直す')}
            </button>
          </>
        ) : (
          <>
            <button type="button" className="pjd-btn" onClick={() => onChange(withData(design, 'value', { ...design.dummy }))}>
              {tr('ダミーをコピー')}
            </button>
            <button type="button" className="pjd-btn" onClick={() => onChange(withData(design, 'value', {}))}>
              {tr('すべてクリア')}
            </button>
          </>
        )}
        {host.openFile && (
          <button type="button" className="pjd-btn" onClick={importJson}>
            {tr('JSON 読込')}
          </button>
        )}
        <button
          type="button"
          className="pjd-btn"
          onClick={() => host.saveFile(`${design.name || 'template'}-${target === 'dummy' ? 'dummy' : 'values'}.json`, JSON.stringify(data, null, 2), 'application/json')}
        >
          {tr('JSON 書出')}
        </button>
      </div>

      {!vars.length && <p className="pjd-empty">{tr('パーツのテキストに {{変数名}} を書くと、ここに変数が表示されます。')}</p>}

      <DataEditor
        variables={vars}
        value={data}
        onChange={(d) => onChange(withData(design, target, d))}
        allowUnset={target === 'value'}
        allowExtra={target === 'dummy'}
        emptyText={target === 'value' ? tr('（未設定）') : ''}
        renderHead={(v) => (
          <>
            {v.type === 'array' ? (
              <span className="pjd-badge">{tr('表データ')}</span>
            ) : v.type === 'image' ? (
              <span className="pjd-badge">{tr('画像')}</span>
            ) : (
              <Sel
                value={v.type}
                options={[
                  ['string', tr('文字')],
                  ['number', tr('数値')],
                  ['date', tr('日付')],
                ]}
                onChange={(type) => setDef(v.name, { type })}
              />
            )}
            <input className="pjd-input pjd-var-label" placeholder={tr('説明（任意）')} value={v.label ?? ''} onChange={(e) => setDef(v.name, { label: e.target.value || undefined })} />
          </>
        )}
      />
    </div>
  )
}
