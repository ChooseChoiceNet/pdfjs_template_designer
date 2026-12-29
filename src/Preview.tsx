import { PDF_VERSIONS, renderPdf, usedFontFamilies, type FontSet, type PdfVersion, type TemplateDesign } from '@pdfjs-template/core'
import * as pdfjs from 'pdfjs-dist'
import { useEffect, useRef, useState } from 'react'
import { DataEditor } from './DataEditor'
import { familyLabel, useFontChoices } from './fontChoices'
import type { DesignerHost } from './host'
import { Splitter, type Panes } from './Panes'
import { dataOf, withData } from './VariablesPanel'
import { useT, type MessageKey } from './i18n'

interface Props {
  panes: Panes
  design: TemplateDesign
  host: DesignerHost
  /** Prepare the fonts used by the template (including system fonts) */
  getFonts: (d: TemplateDesign) => Promise<FontSet>
  onClose: () => void
  /** Changes made in the data panel */
  onChange: (d: TemplateDesign) => void
  onMessage?: (msg: string, error?: boolean) => void
}

const SOURCE_SUFFIX: Record<'dummy' | 'value' | 'both', string> = { dummy: '_dummy', value: '', both: '' }

const stamp = (d = new Date()) =>
  `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}_${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`

type Source = 'dummy' | 'value' | 'both'

/** Render the generated PDF with pdf.js to check it */
export function Preview({ panes, design, host, getFonts, onClose, onChange, onMessage }: Props) {
  const { tr, tx } = useT()
  const [source, setSource] = useState<Source>('dummy')
  const [editing, setEditing] = useState(true)
  const [bytes, setBytes] = useState<Uint8Array | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [pages, setPages] = useState(0)
  const [zoom, setZoom] = useState(1)
  const [fonts, setFonts] = useState<FontSet | null>(null)
  const [dialog, setDialog] = useState(false)
  const holder = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (host.pdfWorkerSrc) pdfjs.GlobalWorkerOptions.workerSrc = host.pdfWorkerSrc
  }, [host.pdfWorkerSrc])

  useEffect(() => {
    let cancelled = false
    const values = Object.fromEntries(design.variables.filter((v) => v.value !== undefined).map((v) => [v.name, v.value]))
    const data = source === 'dummy' ? design.dummy : source === 'value' ? values : { ...design.dummy, ...values }
    setBusy(true)
    // Wait a little so that the PDF is not regenerated on every keystroke
    const t = window.setTimeout(() => {
      getFonts(design)
        .then((f) => {
          if (!cancelled) setFonts(f)
          return host.renderPdf ? host.renderPdf(design, data) : renderPdf(design, data, { fonts: f })
        })
        .then((b) => {
          if (cancelled) return
          setBytes(b)
          setError('')
        })
        .catch((e) => !cancelled && setError(tx(e instanceof Error ? e.message : String(e))))
        .finally(() => !cancelled && setBusy(false))
    }, 350)
    return () => {
      cancelled = true
      window.clearTimeout(t)
    }
  }, [design, source, getFonts, host])

  useEffect(() => {
    if (!bytes || !holder.current) return
    let cancelled = false
    const el = holder.current
    const task = pdfjs.getDocument({ data: bytes.slice(), ...(host.pdfCMapUrl ? { cMapUrl: host.pdfCMapUrl, cMapPacked: true } : {}) })
    ;(async () => {
      const doc = await task.promise
      if (cancelled) return
      setPages(doc.numPages)
      // Swap in the pages after they are drawn (prevents flicker and scroll jumps)
      const canvases: HTMLCanvasElement[] = []
      const dpr = window.devicePixelRatio || 1
      for (let i = 1; i <= doc.numPages; i++) {
        const page = await doc.getPage(i)
        if (cancelled) return
        const vp = page.getViewport({ scale: 1.4 * zoom })
        const canvas = document.createElement('canvas')
        canvas.width = Math.floor(vp.width * dpr)
        canvas.height = Math.floor(vp.height * dpr)
        canvas.style.width = `${vp.width}px`
        canvas.style.height = `${vp.height}px`
        canvas.className = 'pjd-preview-page'
        await page.render({ canvas, viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined }).promise
        canvases.push(canvas)
      }
      if (!cancelled) el.replaceChildren(...canvases)
    })().catch((e) => !cancelled && setError(tx(e instanceof Error ? e.message : String(e))))
    return () => {
      cancelled = true
      void task.destroy()
    }
  }, [bytes, zoom, host.pdfCMapUrl])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const download = async () => {
    if (!bytes) return
    const name = `${(design.name || 'output').replace(/[\\/:*?"<>|]/g, '_')}${SOURCE_SUFFIX[source]}_${stamp()}.pdf`
    try {
      await host.saveFile(name, bytes, 'application/pdf')
      setDialog(false)
      onMessage?.(tr('{name} を保存しました（{pages} ページ・{mb} MB・PDF {version}）', { name, pages, mb: (bytes.length / 1024 / 1024).toFixed(1), version: design.output?.pdfVersion ?? '1.7' }))
    } catch (e) {
      onMessage?.(tr('PDF を保存できません: ') + tx(e instanceof Error ? e.message : String(e)), true)
    }
  }

  return (
    <div className="pjd-modal" role="dialog" aria-label={tr('プレビュー')}>
      <div className="pjd-modal-bar">
        <strong>{tr('プレビュー')}</strong>
        <select className="pjd-input pjd-auto" value={source} onChange={(e) => setSource(e.target.value as Source)}>
          <option value="dummy">{tr('ダミーデータ')}</option>
          <option value="value">{tr('設定値')}</option>
          <option value="both">{tr('設定値（未設定はダミー）')}</option>
        </select>
        <span className="pjd-inline">
          <button type="button" className="pjd-mini" onClick={() => setZoom((z) => Math.max(0.4, z - 0.2))}>
            －
          </button>
          <span className="pjd-note">{Math.round(zoom * 100)}%</span>
          <button type="button" className="pjd-mini" onClick={() => setZoom((z) => Math.min(3, z + 0.2))}>
            ＋
          </button>
        </span>
        <span className="pjd-note">{busy ? tr('生成中…') : pages ? tr('{n} ページ', { n: pages }) : ''}</span>
        <button type="button" className={'pjd-btn' + (editing ? ' is-on' : '')} onClick={() => setEditing((v) => !v)} title={tr('プレビューを見ながら値を入力')}>
          {tr('✎ データを編集')}
        </button>
        {host.rendererName && <span className="pjd-note">{tr('{name} で生成', { name: host.rendererName })}</span>}
        {fonts && !fonts.gothic && !host.renderPdf && <span className="pjd-warn">{tr('日本語フォント未読込（英数字のみ出力）')}</span>}
        <span className="pjd-spacer" />
        <button
          type="button"
          className="pjd-btn is-primary"
          disabled={!bytes || busy}
          title={tr('表示中のプレビューを PDF ファイルとしてダウンロード')}
          onClick={() => setDialog(true)}
        >
          {tr('⤓ PDF をダウンロード')}
        </button>
        <button type="button" className="pjd-btn" onClick={onClose}>
          {tr('閉じる')}
        </button>
      </div>
      {error && <div className="pjd-error">{error}</div>}
      <div className="pjd-preview-body">
        {editing && (
          <aside className="pjd-preview-data" style={panes.narrow ? { width: 'auto' } : { width: panes.widths.data }}>
            <p className="pjd-note">
              {tr('{source}を編集しています。入力するとプレビューに反映されます（テンプレートに保存されます）。', { source: source === 'dummy' ? tr('ダミーデータ') : tr('設定値') })}
            </p>
            <DataEditor
              variables={design.variables}
              value={dataOf(design, source === 'dummy' ? 'dummy' : 'value')}
              onChange={(d) => onChange(withData(design, source === 'dummy' ? 'dummy' : 'value', d))}
              allowUnset={source !== 'dummy'}
              allowExtra={source === 'dummy'}
              emptyText={source === 'dummy' ? '' : source === 'both' ? tr('（未設定：ダミーを使用）') : tr('（未設定）')}
            />
          </aside>
        )}
        <div className="pjd-preview" ref={holder} />
        {editing && !panes.narrow && <Splitter side="data" panes={panes} />}
      </div>
      {dialog && (
        <OutputDialog
          design={design}
          fonts={fonts}
          busy={busy || !bytes}
          size={bytes?.length ?? 0}
          onChange={onChange}
          onDownload={download}
          onClose={() => setDialog(false)}
        />
      )}
    </div>
  )
}

const VERSION_NOTE: Record<PdfVersion, MessageKey | ''> = {
  '1.3': '古い環境向け（Acrobat 4 相当）',
  '1.4': '古い環境向け（Acrobat 5 相当）',
  '1.5': 'オブジェクトストリームで小さく',
  '1.6': '',
  '1.7': '既定・ISO 32000-1',
  '2.0': 'ISO 32000-2',
}

/** Settings before downloading: PDF version and font embedding */
function OutputDialog({
  design,
  fonts,
  busy,
  size,
  onChange,
  onDownload,
  onClose,
}: {
  design: TemplateDesign
  fonts: FontSet | null
  busy: boolean
  size: number
  onChange: (d: TemplateDesign) => void
  onDownload: () => void
  onClose: () => void
}) {
  const { tr } = useT()
  const fc = useFontChoices()
  const out = design.output ?? {}
  const families = usedFontFamilies(design)
  const setOut = (patch: Partial<NonNullable<TemplateDesign['output']>>) => onChange({ ...design, output: { ...out, ...patch } })
  const hasFile = (f: string) =>
    f === 'gothic' ? !!(fonts?.gothic) : f === 'mincho' ? !!(fonts?.mincho ?? fonts?.gothic) : !!(fonts?.custom?.[f]?.regular ?? fonts?.custom?.[f]?.bold)
  const embedded = (f: string) => out.embedFonts?.[f] !== false
  return (
    <div className="pjd-dialog-back" onClick={onClose}>
      <div className="pjd-dialog" role="dialog" aria-label={tr('PDF の出力設定')} onClick={(e) => e.stopPropagation()}>
        <h3>{tr('PDF をダウンロード')}</h3>
        <label className="pjd-row">
          <span className="pjd-row-label">{tr('PDF のバージョン')}</span>
          <span className="pjd-row-body">
            <select className="pjd-input" value={out.pdfVersion ?? '1.7'} onChange={(e) => setOut({ pdfVersion: e.target.value as PdfVersion })}>
              {PDF_VERSIONS.map((v) => (
                <option key={v} value={v}>
                  PDF {v}
                  {VERSION_NOTE[v] ? tr('（{note}）', { note: tr(VERSION_NOTE[v] as MessageKey) }) : ''}
                </option>
              ))}
            </select>
          </span>
        </label>
        <h4>{tr('使用しているフォント（{n}）', { n: families.length })}</h4>
        <table className="pjd-font-table">
          <thead>
            <tr>
              <th>{tr('フォント')}</th>
              <th>{tr('埋め込む')}</th>
              <th>{tr('状態')}</th>
            </tr>
          </thead>
          <tbody>
            {families.map((f) => {
              const file = hasFile(f)
              const builtin = f === 'gothic' || f === 'mincho'
              return (
                <tr key={f}>
                  <td style={builtin ? undefined : { fontFamily: `"${f}"` }}>{familyLabel(f, fc.system, tr)}</td>
                  <td>
                    <input
                      type="checkbox"
                      checked={embedded(f) && file}
                      disabled={!file}
                      onChange={(e) => setOut({ embedFonts: { ...out.embedFonts, [f]: e.target.checked } })}
                    />
                  </td>
                  <td className="pjd-note">
                    {!file
                      ? builtin
                        ? tr('フォント未読込（英数字のみ・標準フォント）')
                        : tr('フォントファイルが見つからないため名前だけを指定')
                      : embedded(f)
                        ? tr('埋め込む')
                        : tr('埋め込まない（名前だけを指定）')}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        <p className="pjd-note">
          {tr('埋め込まないと PDF は小さくなりますが、開く環境にそのフォントが無いと別のフォントで表示されます（文字幅も変わることがあります）。システムのフォントを埋め込むときは、フォントのライセンスを確認してください。設定はテンプレートに保存されます。')}
        </p>
        <div className="pjd-inline pjd-actions">
          <span className="pjd-note">{busy ? tr('生成中…') : tr('約 {mb} MB', { mb: (size / 1024 / 1024).toFixed(2) })}</span>
          <span className="pjd-spacer" />
          <button type="button" className="pjd-btn" onClick={onClose}>
            {tr('キャンセル')}
          </button>
          <button type="button" className="pjd-btn is-primary" disabled={busy} onClick={onDownload}>
            {tr('⤓ ダウンロード')}
          </button>
        </div>
      </div>
    </div>
  )
}
