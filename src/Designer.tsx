import {
  createEmptyDesign,
  defaultTemplateName,
  createPart,
  createSampleDesign,
  createSection,
  parseDesign,
  movePart,
  stringifyDesign,
  TEMPLATE_EXTENSION,
  usedFontFamilies,
  type FontSet,
  type PartType,
  type SectionKind,
  type ShapeKind,
  type TemplateDesign,
} from '@pdfjs-template/core'
import * as pdfjs from 'pdfjs-dist'
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Canvas } from './Canvas'
import { FontChoicesContext, type FontChoices } from './fontChoices'
import { duplicateParts } from './MultiInspector'
import type { DesignerHost, SystemFont } from './host'
import { Inspector } from './Inspector'
import { PagePanel } from './PagePanel'
import { Splitter, usePanes } from './Panes'
import { Preview } from './Preview'
import { findPart, movePartZ, orderSections, selectedIds, updateSection, useDesignHistory, type Selection } from './state'
import { Toolbox } from './Toolbox'
import { VariablesPanel, type DataTarget } from './VariablesPanel'
import { getI18n, I18nContext, loadLocaleChoice, LOCALE_NAMES, LOCALES, resolveLocale, saveLocaleChoice, type Locale } from './i18n'
import { useBackgroundImage } from './Background'
import './designer.css'

export interface PdfTemplateDesignerProps {
  host: DesignerHost
  /** Initial template (when omitted: autosave → sample) */
  initialDesign?: TemplateDesign
  /** Called on every change (e.g. to update the document in a VS Code custom editor) */
  onChange?: (design: TemplateDesign) => void
  /**
   * UI language: 'ja' (Japanese) or 'en' (English).
   * It also picks the language of the default texts of new parts and of the sample template.
   * When given, the designer is shown in this language and the language toggle is hidden.
   * When omitted, the toolbar shows a toggle (日本語 / English); see `defaultLocale`.
   */
  locale?: Locale
  /**
   * First language when `locale` is omitted. The user's last choice of the toggle (kept in localStorage)
   * comes first; then this; then the browser's language.
   */
  defaultLocale?: Locale
  /** Called when the user switches the language with the toggle */
  onLocaleChange?: (locale: Locale) => void
  /** File extension used when saving / opening templates (default ".pdfjs") */
  fileExtension?: string
  className?: string
  style?: CSSProperties
}

type Tab = 'props' | 'page' | 'vars'

const isTyping = (el: EventTarget | null) =>
  el instanceof HTMLElement && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))

export function PdfTemplateDesigner({
  host,
  initialDesign,
  onChange,
  locale: fixedLocale,
  defaultLocale,
  onLocaleChange,
  fileExtension = TEMPLATE_EXTENSION,
  className,
  style,
}: PdfTemplateDesignerProps) {
  const [chosenLocale, setChosenLocale] = useState<Locale>(() => loadLocaleChoice() ?? defaultLocale ?? resolveLocale(navigator.language))
  const locale = fixedLocale ?? chosenLocale
  const switchLocale = (l: Locale) => {
    if (l === locale) return
    setChosenLocale(l)
    saveLocaleChoice(l)
    onLocaleChange?.(l)
  }
  const i18n = getI18n(locale)
  const { tr, tx, L } = i18n
  const h = useDesignHistory(() => {
    if (initialDesign) return initialDesign
    const saved = host.storage?.load()
    if (saved) {
      try {
        return parseDesign(saved)
      } catch {
        // Ignore a broken autosave
      }
    }
    return createSampleDesign(locale)
  })
  const { design } = h
  const root = useRef<HTMLDivElement>(null)
  const panes = usePanes(root)
  const [selection, setSelection] = useState<Selection>({})
  const [tab, setTab] = useState<Tab>('props')
  const [dataTarget, setDataTarget] = useState<DataTarget>('dummy')
  const [zoom, setZoom] = useState(1)
  const [grid, setGrid] = useState(1)
  const [showGrid, setShowGrid] = useState(true)
  const [preview, setPreview] = useState(false)
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null)
  const [fonts, setFonts] = useState<FontSet | null>(null)

  const notify = useCallback((text: string, error = false) => setMessage({ text, error }), [])
  useEffect(() => {
    if (!message || message.error) return
    const t = window.setTimeout(() => setMessage(null), 3500)
    return () => window.clearTimeout(t)
  }, [message])

  /* Fonts: loaded for PDF output, and the same glyphs are used on the canvas */
  useEffect(() => {
    let alive = true
    host
      .loadFonts()
      .then(async (f) => {
        if (!alive) return
        setFonts(f)
        const faces: [string, ArrayBuffer | Uint8Array | undefined, string][] = [
          ['PJD Gothic', f.gothic, '400'],
          ['PJD Gothic', f.gothicBold, '700'],
          ['PJD Mincho', f.mincho, '400'],
          ['PJD Mincho', f.minchoBold, '700'],
        ]
        for (const [family, data, weight] of faces) {
          if (!data) continue
          const buf = data instanceof Uint8Array ? data.slice().buffer : data
          const face = new FontFace(family, buf, { weight })
          await face.load()
          document.fonts.add(face)
        }
      })
      .catch((e) => notify(tr('フォントを読み込めません: ') + tx(e instanceof Error ? e.message : String(e)), true))
    return () => {
      alive = false
    }
  }, [host, notify])

  /* System fonts: the list (loaded on demand) and the font files for PDF output */
  const [sysFonts, setSysFonts] = useState<{ list: SystemFont[] | null; status: FontChoices['status']; error?: string }>({
    list: null,
    status: host.listSystemFonts ? 'idle' : 'unsupported',
  })
  const loadSystemList = useCallback(() => {
    if (!host.listSystemFonts) return
    setSysFonts((s) => ({ ...s, status: 'loading' }))
    host
      .listSystemFonts()
      .then((list) =>
        list.length
          ? setSysFonts({ list, status: 'ready' })
          : setSysFonts({ list: null, status: 'error', error: tr('フォントが見つかりません（ブラウザでフォントへのアクセスが許可されていない可能性があります）') }),
      )
      .catch((e) => setSysFonts({ list: null, status: 'error', error: e instanceof Error ? e.message : String(e) }))
  }, [host])
  useEffect(() => {
    if (host.systemFontsAuto) loadSystemList()
  }, [host, loadSystemList])
  const fontChoices = useMemo<FontChoices>(
    () => ({ system: sysFonts.list, status: sysFonts.status, error: sysFonts.error, load: loadSystemList }),
    [sysFonts, loadSystemList],
  )
  const sysFileCache = useRef(new Map<string, Promise<Uint8Array | null>>())
  const getFonts = useCallback(
    async (d: TemplateDesign): Promise<FontSet> => {
      const base = fonts ?? (await host.loadFonts().catch(() => ({}) as FontSet))
      const custom: NonNullable<FontSet['custom']> = {}
      for (const family of usedFontFamilies(d)) {
        if (family === 'gothic' || family === 'mincho' || !host.loadSystemFont) continue
        const get = (bold: boolean) => {
          const key = `${family}:${bold}`
          let p = sysFileCache.current.get(key)
          if (!p) {
            p = host.loadSystemFont!(family, bold).catch(() => null)
            sysFileCache.current.set(key, p)
          }
          return p
        }
        const [regular, bold] = await Promise.all([get(false), get(true)])
        custom[family] = { regular: regular ?? undefined, bold: bold ?? undefined }
      }
      return { ...base, custom }
    },
    [fonts, host],
  )

  /* Autosave / change notification */
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  useEffect(() => {
    onChangeRef.current?.(design)
    if (!host.storage) return
    const t = window.setTimeout(() => host.storage!.save(stringifyDesign(design, false)), 400)
    return () => window.clearTimeout(t)
  }, [design, host])

  const set = h.set

  const addSection = (kind: SectionKind) => {
    if (kind !== 'content' && design.sections.some((s) => s.kind === kind)) return notify(tr('{kind}は 1 つだけ配置できます', { kind: L.section[kind] }))
    const s = createSection(kind)
    set({ ...design, sections: orderSections([...design.sections, s]) })
    setSelection({ sectionId: s.id })
  }

  const addPart = (type: PartType, shape?: ShapeKind) => {
    let d = design
    let sec = d.sections.find((s) => s.id === selection.sectionId) ?? d.sections.find((s) => s.kind === 'content')
    if (!sec) {
      sec = createSection('content')
      d = { ...d, sections: orderSections([...d.sections, sec]) }
    }
    const bottom = Math.max(0, ...sec.parts.map((p) => p.y + p.h))
    const base = createPart(type, locale)
    const p = { ...(shape && base.type === 'shape' ? { ...base, shape } : base), x: 0, y: bottom ? bottom + 2 : 0 }
    const id = sec.id
    set(updateSection(d, id, (s) => ({ ...s, height: Math.max(s.height, p.y + p.h), parts: [...s.parts, p] })))
    setSelection({ sectionId: id, partId: p.id })
  }

  /* Keyboard shortcuts */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (preview || isTyping(e.target)) return
      const mod = e.metaKey || e.ctrlKey
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        if (e.shiftKey) h.redo()
        else h.undo()
        return
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault()
        h.redo()
        return
      }
      const sec = design.sections.find((x) => x.id === selection.sectionId)
      if (mod && e.key.toLowerCase() === 'a' && sec) {
        // Select all parts in the section
        e.preventDefault()
        const all = sec.parts.map((p) => p.id)
        if (all.length) setSelection({ sectionId: sec.id, partId: all[all.length - 1], partIds: all.length > 1 ? all : undefined })
        return
      }
      const ids = selectedIds(selection)
      if (!sec || !ids.length) {
        if (e.key === 'Escape') setSelection({})
        return
      }
      const found = findPart(design, selection)
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault()
        set(updateSection(design, sec.id, (s) => ({ ...s, parts: s.parts.filter((p) => !ids.includes(p.id)) })))
        setSelection({ sectionId: sec.id })
      } else if (mod && (e.key === ']' || e.key === '[' || e.code === 'BracketRight' || e.code === 'BracketLeft')) {
        // Stacking order: ⌘] forward / ⌘[ backward (with Shift: to front / to back)
        e.preventDefault()
        if (!found || ids.length > 1) return
        const front = e.key === ']' || e.code === 'BracketRight'
        set(movePartZ(design, sec.id, found.part.id, front ? (e.shiftKey ? 'front' : 'forward') : e.shiftKey ? 'back' : 'backward'))
      } else if (mod && e.key.toLowerCase() === 'd') {
        e.preventDefault()
        const { next, copies } = duplicateParts(design, sec.id, ids)
        set(next)
        setSelection({ sectionId: sec.id, partId: copies[copies.length - 1], partIds: copies.length > 1 ? copies : undefined })
      } else if (e.key.startsWith('Arrow')) {
        e.preventDefault()
        const step = e.shiftKey ? 5 : grid || 0.5
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0
        set(
          updateSection(design, sec.id, (s) => ({
            ...s,
            parts: s.parts.map((p) => (ids.includes(p.id) ? movePart(p, Math.max(0, p.x + dx), Math.max(0, p.y + dy)) : p)),
          })),
        )
      } else if (e.key === 'Escape') setSelection({})
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [design, selection, grid, preview, h, set])

  const background = useBackgroundImage(design.page.background, host)
  const fileName = `${(design.name || 'template').replace(/[\\/:*?"<>|]/g, '_')}${fileExtension}`

  const save = async () => {
    await host.saveFile(fileName, stringifyDesign(design), 'application/json')
    notify(tr('{name} を保存しました', { name: fileName }))
  }

  const open = async () => {
    const f = await host.openFile?.([...new Set([fileExtension, TEMPLATE_EXTENSION, '.json'])].join(','))
    if (!f) return
    try {
      h.reset(parseDesign(f.text))
      setSelection({})
      notify(tr('{name} を開きました', { name: f.name }))
    } catch (e) {
      notify(tx(e instanceof Error ? e.message : String(e)), true)
    }
  }

  // Import a PDF: its page is broken down into parts (see pdfImport/convert.ts)
  const pdfInput = useRef<HTMLInputElement>(null)
  const [importing, setImporting] = useState(false)
  const importPdf = async (f: File | undefined) => {
    if (!f) return
    setImporting(true)
    notify(tr('PDF を解析しています…'))
    try {
      if (host.pdfWorkerSrc) pdfjs.GlobalWorkerOptions.workerSrc = host.pdfWorkerSrc
      const { openPdf, importPdfPage } = await import('./pdfImport/convert')
      const task = openPdf(new Uint8Array(await f.arrayBuffer()), host.pdfCMapUrl)
      try {
        const doc = await task.promise
        let pageNo = 1
        if (doc.numPages > 1) {
          const t0 = performance.now()
          const ans = window.prompt(tr('読み込むページの番号（1〜{n}）', { n: doc.numPages }), '1')
          // An answer this fast means the dialog cannot be shown (VS Code webviews): read the first page
          const noDialog = ans === null && performance.now() - t0 < 50
          if (ans === null && !noDialog) return notify(tr('読み込みをやめました'))
          pageNo = noDialog ? 1 : Math.min(doc.numPages, Math.max(1, Math.round(Number(ans)) || 1))
        }
        const name = f.name.replace(/\.pdf$/i, '') || defaultTemplateName(locale)
        const { design: d, stats } = await importPdfPage(doc, pageNo, { name })
        // Not reset: "undo" brings back the template that was being edited
        h.set(d)
        setSelection({})
        notify(
          tr('{name} を読み込みました（文字 {labels}・表 {tables}・図形 {shapes}・線 {lines}・画像 {images}）。元に戻すで取り消せます', {
            name: f.name,
            ...stats,
          }),
        )
      } finally {
        void task.destroy()
      }
    } catch (e) {
      notify(tr('PDF を読み込めません: ') + tx(e instanceof Error ? e.message : String(e)), true)
    } finally {
      setImporting(false)
    }
  }

  const newDesign = (sample: boolean) => {
    if (!window.confirm(tr('編集中のテンプレートを破棄して新しく作りますか？'))) return
    h.reset(sample ? createSampleDesign(locale) : createEmptyDesign(defaultTemplateName(locale)))
    setSelection({})
  }

  return (
    <I18nContext.Provider value={i18n}>
    <FontChoicesContext.Provider value={fontChoices}>
    <div ref={root} className={'pjd-root' + (panes.narrow ? ' is-narrow' : '') + (className ? ' ' + className : '')} style={style}>
      <div className="pjd-toolbar">
        <div className="pjd-group-btns">
          <button type="button" className="pjd-btn" onClick={() => newDesign(false)}>
            {tr('新規')}
          </button>
          <button type="button" className="pjd-btn" onClick={() => newDesign(true)} title={tr('請求書のサンプルから始める')}>
            {tr('サンプル')}
          </button>
          {host.openFile && (
            <button type="button" className="pjd-btn" onClick={open}>
              {tr('開く')}
            </button>
          )}
          <button
            type="button"
            className="pjd-btn"
            onClick={() => pdfInput.current?.click()}
            disabled={importing}
            title={tr('PDF を読み込み、文字・表・線・図形をパーツに分解します（パーツにできない部分は画像になります）')}
          >
            {tr('PDF から作成')}
          </button>
          <input
            ref={pdfInput}
            type="file"
            accept=".pdf,application/pdf"
            hidden
            onChange={(e) => {
              void importPdf(e.target.files?.[0])
              e.target.value = ''
            }}
          />
          <button type="button" className="pjd-btn is-primary" onClick={save} title={tr('テンプレートを {ext}（JSON）で保存', { ext: fileExtension })}>
            {tr('保存（{ext}）', { ext: fileExtension })}
          </button>
        </div>
        <div className="pjd-group-btns">
          <button type="button" className="pjd-btn" onClick={h.undo} disabled={!h.canUndo} title={tr('元に戻す（⌘/Ctrl+Z）')}>
            ↶
          </button>
          <button type="button" className="pjd-btn" onClick={h.redo} disabled={!h.canRedo} title={tr('やり直し（⌘/Ctrl+Shift+Z）')}>
            ↷
          </button>
        </div>
        <div className="pjd-group-btns">
          <button type="button" className="pjd-btn" onClick={() => setZoom((z) => Math.max(0.3, +(z - 0.1).toFixed(2)))}>
            －
          </button>
          <span className="pjd-zoom">{Math.round(zoom * 100)}%</span>
          <button type="button" className="pjd-btn" onClick={() => setZoom((z) => Math.min(3, +(z + 0.1).toFixed(2)))}>
            ＋
          </button>
          <label className="pjd-check">
            <input type="checkbox" checked={showGrid} onChange={(e) => setShowGrid(e.target.checked)} />
            {tr('方眼')}
          </label>
          <label className="pjd-check">
            {tr('吸着')}
            <select className="pjd-input pjd-auto" value={grid} onChange={(e) => setGrid(Number(e.target.value))}>
              <option value={0}>{tr('なし')}</option>
              <option value={0.5}>0.5mm</option>
              <option value={1}>1mm</option>
              <option value={2}>2mm</option>
              <option value={5}>5mm</option>
            </select>
          </label>
        </div>
        <label className="pjd-title" title={tr('テンプレート名（ファイル名とは別。PDF のタイトルにも使われます）')}>
          <span className="pjd-title-label">{tr('テンプレート名')}</span>
          <input
            className="pjd-input pjd-title-input"
            value={design.name}
            placeholder={tr('テンプレート名')}
            onChange={(e) => set({ ...design, name: e.target.value }, true)}
            onBlur={(e) => set({ ...design, name: e.target.value.trim() || tr('新しいテンプレート') })}
          />
        </label>
        <button
          type="button"
          className="pjd-btn"
          onClick={() => {
            setDataTarget('dummy')
            setTab('vars')
          }}
          title={tr('プレビュー用のダミーデータを入力')}
        >
          {tr('ダミーデータ')}
        </button>
        <button type="button" className="pjd-btn is-primary" onClick={() => setPreview(true)}>
          {tr('プレビュー')}
        </button>
        {!fixedLocale && (
          <div className="pjd-lang" role="group" aria-label={tr('表示言語')}>
            {LOCALES.map((l) => (
              <button
                key={l}
                type="button"
                lang={l}
                className={'pjd-toggle' + (l === locale ? ' is-on' : '')}
                aria-pressed={l === locale}
                onClick={() => switchLocale(l)}
              >
                {LOCALE_NAMES[l]}
              </button>
            ))}
          </div>
        )}
      </div>
      {message && (
        <div className={'pjd-message' + (message.error ? ' is-error' : '')} onClick={() => setMessage(null)}>
          {message.text}
        </div>
      )}
      <div className="pjd-main" style={panes.narrow ? undefined : { gridTemplateColumns: `${panes.widths.left}px minmax(0, 1fr) ${panes.widths.right}px` }}>
        <aside className="pjd-left">
          <Toolbox onAddPart={addPart} onAddSection={addSection} />
        </aside>
        <div className="pjd-stage" onPointerDown={(e) => e.target === e.currentTarget && setSelection({})}>
          <Canvas
            background={background?.url}
            design={design}
            zoom={zoom}
            grid={grid}
            showGrid={showGrid}
            selection={selection}
            onSelect={(s) => {
              setSelection(s)
              if (s.sectionId) setTab('props')
            }}
            onChange={set}
            onMessage={notify}
          />
        </div>
        <aside className="pjd-right">
          <div className="pjd-tabs">
            <button type="button" className={tab === 'props' ? 'is-on' : ''} onClick={() => setTab('props')}>
              {tr('プロパティ')}
            </button>
            <button type="button" className={tab === 'page' ? 'is-on' : ''} onClick={() => setTab('page')}>
              {tr('ページ設定')}
            </button>
            <button type="button" className={tab === 'vars' ? 'is-on' : ''} onClick={() => setTab('vars')}>
              {tr('変数（{n}）', { n: design.variables.length })}
            </button>
          </div>
          <div className="pjd-right-body">
            {tab === 'props' && <Inspector design={design} selection={selection} onSelect={setSelection} onChange={set} />}
            {tab === 'page' && <PagePanel design={design} onChange={set} backgroundPages={background?.pages ?? null} />}
            {tab === 'vars' && (
              <VariablesPanel design={design} host={host} target={dataTarget} onTarget={setDataTarget} onChange={set} onMessage={notify} />
            )}
          </div>
        </aside>
        {!panes.narrow && (
          <>
            <Splitter side="left" panes={panes} />
            <Splitter side="right" panes={panes} />
          </>
        )}
      </div>
      {preview && <Preview panes={panes} design={design} host={host} getFonts={getFonts} onClose={() => setPreview(false)} onChange={set} onMessage={notify} />}
    </div>
    </FontChoicesContext.Provider>
    </I18nContext.Provider>
  )
}
