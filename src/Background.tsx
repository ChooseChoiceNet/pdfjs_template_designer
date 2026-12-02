import { pdfDataUrlBytes, type PageBackground, type TemplateDesign } from '@pdfjs-template/core'
import * as pdfjs from 'pdfjs-dist'
import { useEffect, useRef, useState } from 'react'
import { Group, Num, Row, Sel } from './fields'
import type { DesignerHost } from './host'
import { useT } from './i18n'

export interface BackgroundImage {
  /** Image of the page used on the first output page (object URL) */
  url: string
  /** Page count of the background PDF */
  pages: number
}

/** Render the background PDF's page to an image for the canvas (null when there is no background) */
export function useBackgroundImage(bg: PageBackground | undefined, host: DesignerHost): BackgroundImage | null {
  const [img, setImg] = useState<BackgroundImage | null>(null)
  const src = bg?.src
  const page = Math.max(1, Math.floor(bg?.page ?? 1))
  useEffect(() => {
    const bytes = pdfDataUrlBytes(src)
    if (!bytes) {
      setImg(null)
      return
    }
    if (host.pdfWorkerSrc) pdfjs.GlobalWorkerOptions.workerSrc = host.pdfWorkerSrc
    let cancelled = false
    let url = ''
    const task = pdfjs.getDocument({ data: bytes, ...(host.pdfCMapUrl ? { cMapUrl: host.pdfCMapUrl, cMapPacked: true } : {}) })
    ;(async () => {
      const doc = await task.promise
      const p = await doc.getPage(Math.min(doc.numPages, page))
      const vp = p.getViewport({ scale: 2 })
      const canvas = document.createElement('canvas')
      canvas.width = Math.ceil(vp.width)
      canvas.height = Math.ceil(vp.height)
      await p.render({ canvas, viewport: vp }).promise
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'))
      if (cancelled || !blob) return
      url = URL.createObjectURL(blob)
      setImg({ url, pages: doc.numPages })
    })().catch(() => !cancelled && setImg(null))
    return () => {
      cancelled = true
      void task.destroy()
      if (url) URL.revokeObjectURL(url)
    }
  }, [src, page, host.pdfWorkerSrc, host.pdfCMapUrl])
  return img
}

const readDataUrl = (f: File) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = () => reject(r.error)
    r.readAsDataURL(f)
  })

/** Page setup: background PDF (an existing form drawn under the parts) */
export function BackgroundGroup({
  design,
  pages,
  onChange,
}: {
  design: TemplateDesign
  /** Page count of the loaded background (null while loading / none) */
  pages: number | null
  onChange: (d: TemplateDesign) => void
}) {
  const { tr } = useT()
  const input = useRef<HTMLInputElement>(null)
  const bg = design.page.background
  const set = (patch: Partial<PageBackground> | null) =>
    onChange({ ...design, page: { ...design.page, background: patch === null ? undefined : { ...bg, ...patch } } })
  const pick = async (f: File | undefined) => {
    if (!f) return
    const url = await readDataUrl(f)
    // Some browsers report PDFs as application/octet-stream
    set({ src: url.replace(/^data:[^;,]*/, 'data:application/pdf'), fileName: f.name, page: bg?.page ?? 1, apply: bg?.apply ?? 'all' })
  }
  return (
    <Group title={tr('背景 PDF')}>
      <p className="pjd-note">{tr('既存の PDF（申込書などの書式）を背景に敷き、その上にパーツを重ねて出力します。用紙サイズに合わせて拡大・縮小されます。')}</p>
      <Row label={tr('ファイル')}>
        <span className="pjd-inline">
          <button type="button" className="pjd-mini" onClick={() => input.current?.click()}>
            {bg?.src || bg?.fileName ? tr('変更…') : tr('PDF を選ぶ…')}
          </button>
          {(bg?.src || bg?.fileName) && (
            <button type="button" className="pjd-mini" onClick={() => set(null)}>
              {tr('外す')}
            </button>
          )}
          <input
            ref={input}
            type="file"
            accept=".pdf,application/pdf"
            hidden
            onChange={(e) => {
              void pick(e.target.files?.[0])
              e.target.value = ''
            }}
          />
        </span>
      </Row>
      {(bg?.src || bg?.fileName) && (
        <>
          <p className="pjd-note">
            {bg.fileName ?? ''}
            {pages ? tr('（{n} ページ）', { n: pages }) : ''}
            {!bg.src && bg.fileName ? ' ' + tr('（埋め込みなし：PHP ではテンプレートと同じフォルダーから読みます）') : ''}
          </p>
          <Row label={tr('使うページ')}>
            <Num value={bg.page ?? 1} min={1} max={pages ?? undefined} onChange={(page) => set({ page: Math.max(1, Math.round(page)) })} />
          </Row>
          <Row label={tr('適用')}>
            <Sel
              value={bg.apply ?? 'all'}
              options={[
                ['all', tr('全ページに同じページ')],
                ['first', tr('1 ページ目だけ')],
                ['sequence', tr('ページ順に対応させる')],
              ] as [NonNullable<PageBackground['apply']>, string][]}
              onChange={(apply) => set({ apply })}
            />
          </Row>
        </>
      )}
    </Group>
  )
}
