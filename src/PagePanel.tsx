import { PAGE_SIZES, PDF_VERSIONS, type PageSettings, type PdfVersion, type TemplateDesign } from '@pdfjs-template/core'
import { BackgroundGroup } from './Background'
import { FontEdit, Group, Num, Row, Sel, Txt } from './fields'
import { useT } from './i18n'

export function PagePanel({
  design,
  onChange,
  backgroundPages = null,
}: {
  design: TemplateDesign
  onChange: (d: TemplateDesign) => void
  /** Page count of the background PDF (null = none / loading) */
  backgroundPages?: number | null
}) {
  const { tr } = useT()
  const p = design.page
  const set = (patch: Partial<PageSettings>) => onChange({ ...design, page: { ...p, ...patch } })
  const setMargin = (k: keyof PageSettings['margin'], v: number) => set({ margin: { ...p.margin, [k]: v } })
  return (
    <div className="pjd-inspector">
      <h3>{tr('ページ設定')}</h3>
      <Group title={tr('テンプレート')}>
        <Row label={tr('テンプレート名')}>
          <Txt value={design.name} onChange={(name) => onChange({ ...design, name })} />
        </Row>
        <p className="pjd-note">{tr('ファイル名とは別に保存されます。PDF のタイトル（文書のプロパティ）と、保存するときの既定のファイル名に使います。')}</p>
      </Group>
      <Group title={tr('PDF 出力')}>
        <Row label={tr('バージョン')}>
          <Sel
            value={design.output?.pdfVersion ?? '1.7'}
            options={PDF_VERSIONS.map((v) => [v, `PDF ${v}${v === '1.7' ? tr('（既定）') : ''}`] as [PdfVersion, string])}
            onChange={(pdfVersion) => onChange({ ...design, output: { ...design.output, pdfVersion } })}
          />
        </Row>
        <p className="pjd-note">{tr('フォントを埋め込むかは、プレビューの「PDF をダウンロード」で選べます。')}</p>
      </Group>
      <Group title={tr('用紙')}>
        <Row label={tr('サイズ')}>
          <Sel
            value={p.size}
            options={[
              ...Object.entries(PAGE_SIZES).map(([k, [w, h]]) => [k, `${k}（${w}×${h}mm）`] as [PageSettings['size'], string]),
              ['custom', tr('ユーザー定義')],
            ]}
            onChange={(size) => set({ size })}
          />
        </Row>
        {p.size === 'custom' ? (
          <Row label={tr('幅 / 高さ')}>
            <span className="pjd-inline">
              <Num step={0.1} value={p.width} min={20} onChange={(width) => set({ width })} suffix="mm" />
              <Num step={0.1} value={p.height} min={20} onChange={(height) => set({ height })} suffix="mm" />
            </span>
          </Row>
        ) : (
          <Row label={tr('向き')}>
            <Sel
              value={p.orientation}
              options={[
                ['portrait', tr('縦')],
                ['landscape', tr('横')],
              ]}
              onChange={(orientation) => set({ orientation })}
            />
          </Row>
        )}
      </Group>
      <BackgroundGroup design={design} pages={backgroundPages} onChange={onChange} />
      <Group title={tr('余白')}>
        <Row label={tr('上 / 下')}>
          <span className="pjd-inline">
            <Num step={0.1} value={p.margin.top} min={0} onChange={(v) => setMargin('top', v)} suffix="mm" />
            <Num step={0.1} value={p.margin.bottom} min={0} onChange={(v) => setMargin('bottom', v)} suffix="mm" />
          </span>
        </Row>
        <Row label={tr('左 / 右')}>
          <span className="pjd-inline">
            <Num step={0.1} value={p.margin.left} min={0} onChange={(v) => setMargin('left', v)} suffix="mm" />
            <Num step={0.1} value={p.margin.right} min={0} onChange={(v) => setMargin('right', v)} suffix="mm" />
          </span>
        </Row>
      </Group>
      <Group title={tr('改ページ時のヘッダー・フッター')}>
        <Row label={tr('ヘッダー')}>
          <Sel
            value={p.headerOn}
            options={[
              ['all', tr('全ページに出力')],
              ['first', tr('1 ページ目だけ')],
              ['notFirst', tr('2 ページ目以降')],
              ['none', tr('出力しない')],
            ]}
            onChange={(headerOn) => set({ headerOn })}
          />
        </Row>
        <Row label={tr('フッター')}>
          <Sel
            value={p.footerOn}
            options={[
              ['all', tr('全ページに出力')],
              ['last', tr('最終ページだけ')],
              ['notLast', tr('最終ページ以外')],
              ['none', tr('出力しない')],
            ]}
            onChange={(footerOn) => set({ footerOn })}
          />
        </Row>
        <p className="pjd-note">{tr('ヘッダーを出さないページは本文が上に詰まります。フッターの領域は全ページで確保されます。')}</p>
      </Group>
      <Group title={tr('既定のフォント')}>
        <FontEdit value={design.defaults.font} onChange={(font) => onChange({ ...design, defaults: { ...design.defaults, font } })} />
      </Group>
    </div>
  )
}
