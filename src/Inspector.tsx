import {
  lineBox,
  lineVector,
  movePart,
  newId,
  setLineVector,
  type ArrowHead,
  type LineEnd,
  type LinePart,
  type Part,
  type Section,
  type TableCell,
  type TableColumn,
  type TableLine,
  type TablePart,
  type TemplateDesign,
  type TemplateLabels,
} from '@pdfjs-template/core'
import { Area, Chk, ColorPick, Group, LineEdit, Num, Row, Sel, StyleEdit, Txt } from './fields'
import { BorderEdit } from './BorderEdit'
import { GraphicEdit, ImagePickButton, ShapePicker } from './GraphicEdit'
import { fitSize } from './imageFile'
import { MultiInspector } from './MultiInspector'
import { SectionFitButtons } from './SectionFitButtons'
import { NO_SNAP_LABEL } from './snap'
import { findPart, movePartZ, moveTableColumn, selectedIds, updatePart, updateSection, type CellRef, type Selection, type ZOrder } from './state'
import { cellRange, rangeCellCount } from './tableRange'
import { useT, type MessageKey } from './i18n'

interface Props {
  design: TemplateDesign
  selection: Selection
  onSelect: (s: Selection) => void
  onChange: (d: TemplateDesign) => void
}

const VAR_HINT: MessageKey = '{{変数名}} で変数、{{変数名|書式}} で書式指定（例: {{price|#,##0}}）'

export function Inspector({ design, selection, onSelect, onChange }: Props) {
  const { tr } = useT()
  const ids = selectedIds(selection)
  const multiSection = design.sections.find((s) => s.id === selection.sectionId)
  if (ids.length > 1 && multiSection) {
    const parts = multiSection.parts.filter((p) => ids.includes(p.id))
    if (parts.length > 1) return <MultiInspector parts={parts} section={multiSection} design={design} selection={selection} onSelect={onSelect} onChange={onChange} />
  }
  const found = findPart(design, selection)
  const section = design.sections.find((s) => s.id === selection.sectionId)
  if (found) {
    const setPart = (p: Part) => onChange(updatePart(design, found.section.id, p.id, () => p))
    return <PartInspector part={found.part} section={found.section} design={design} selection={selection} onSelect={onSelect} onChange={onChange} setPart={setPart} />
  }
  if (section) return <SectionInspector section={section} design={design} onSelect={onSelect} onChange={onChange} />
  return (
    <div className="pjd-empty">
      <p>{tr('パーツまたはセクションを選択すると、ここで設定を変更できます。')}</p>
      <ul>
        <li>{tr('左の「セクション」をページへドラッグして配置')}</li>
        <li>{tr('「パーツ」をセクションの上へドラッグして配置')}</li>
        <li>{tr('パーツはドラッグで移動、右下のハンドルでサイズ変更')}</li>
        <li>{tr('Shift+クリック（Windows は Ctrl+クリックも可）、または空いている所からドラッグで複数選択（揃える・まとめて変更）')}</li>
        <li>{tr('ドラッグ中は近くのパーツの辺・角やセクションの端にくっつきます（{key} を押しながらでくっつかない）', { key: NO_SNAP_LABEL })}</li>
        <li>{tr('Delete で削除 / ⌘(Ctrl)+D で複製 / ⌘(Ctrl)+A で全選択 / 矢印キーで微調整')}</li>
        <li>{tr('線は端の ○ をドラッグして向きを変え、図形の角・辺の中央に付けると一緒に動きます')}</li>
        <li>{tr('表はセルをクリックするとセルごとの書式を設定できます')}</li>
      </ul>
    </div>
  )
}

function SectionInspector({ section: s, design, onSelect, onChange }: { section: Section; design: TemplateDesign; onSelect: (s: Selection) => void; onChange: (d: TemplateDesign) => void }) {
  const { tr, L } = useT()
  const set = (patch: Partial<Section>) => onChange(updateSection(design, s.id, (x) => ({ ...x, ...patch })))
  const contents = design.sections.filter((x) => x.kind === 'content')
  const idx = contents.findIndex((x) => x.id === s.id)
  const move = (dir: -1 | 1) => {
    const cs = [...contents]
    const j = idx + dir
    if (j < 0 || j >= cs.length) return
    ;[cs[idx], cs[j]] = [cs[j], cs[idx]]
    onChange({ ...design, sections: [...design.sections.filter((x) => x.kind === 'header'), ...cs, ...design.sections.filter((x) => x.kind === 'footer')] })
  }
  const minH = Math.max(1, ...s.parts.map((p) => p.y + p.h))
  return (
    <div className="pjd-inspector">
      <h3>{tr('{kind}セクション', { kind: L.section[s.kind] })}</h3>
      <Row label={tr('高さ')}>
        <Num value={s.height} min={minH} step={0.1} onChange={(height) => set({ height: Math.max(minH, height) })} suffix="mm" />
      </Row>
      {s.kind === 'content' && (
        <>
          <Row label={tr('改ページ')}>
            <Chk value={s.pageBreakBefore} onChange={(v) => set({ pageBreakBefore: v })} label={tr('このセクションの前で改ページ')} />
          </Row>
          <Row label={tr('並び順')}>
            <span className="pjd-inline">
              <button type="button" className="pjd-btn" disabled={idx <= 0} onClick={() => move(-1)}>
                {tr('↑ 上へ')}
              </button>
              <button type="button" className="pjd-btn" disabled={idx >= contents.length - 1} onClick={() => move(1)}>
                {tr('↓ 下へ')}
              </button>
            </span>
          </Row>
        </>
      )}
      <p className="pjd-note">
        {s.kind === 'header' && tr('各ページの上部に出力されます。出力するページは「ページ設定」で選べます。')}
        {s.kind === 'footer' && tr('各ページの下部に出力されます。{{_page}} / {{_pages}} でページ番号を出せます。')}
        {s.kind === 'content' && tr('表のデータが増えると、表より下のパーツが押し下げられ、入りきらなければ自動で改ページします。')}
      </p>
      <Group title={tr('パーツと重なり順（{n}）', { n: s.parts.length })}>
        <LayerList section={s} design={design} onSelect={onSelect} onChange={onChange} />
      </Group>
      <button
        type="button"
        className="pjd-btn is-danger"
        onClick={() => {
          if (s.parts.length && !window.confirm(tr('{kind}セクションと中のパーツ {n} 個を削除しますか？', { kind: L.section[s.kind], n: s.parts.length }))) return
          onChange({ ...design, sections: design.sections.filter((x) => x.id !== s.id) })
          onSelect({})
        }}
      >
        {tr('セクションを削除')}
      </button>
    </div>
  )
}

interface PartProps {
  part: Part
  section: Section
  design: TemplateDesign
  selection: Selection
  onSelect: (s: Selection) => void
  onChange: (d: TemplateDesign) => void
  setPart: (p: Part) => void
}

function PartInspector({ part: p, section, design, selection, onSelect, onChange, setPart }: PartProps) {
  const { tr, L } = useT()
  const set = (patch: Partial<Part>) => setPart({ ...p, ...patch } as Part)
  return (
    <div className="pjd-inspector">
      <h3>
        {L.part[p.type]}
        <span className="pjd-sub">（{L.section[section.kind]}）</span>
      </h3>
      <Group title={tr('位置・サイズ')}>
        <Row label="X / Y">
          <span className="pjd-inline">
            <Num value={p.x} min={0} step={0.1} onChange={(x) => setPart(movePart(p, x, p.y))} suffix="mm" />
            <Num value={p.y} min={0} step={0.1} onChange={(y) => setPart(movePart(p, p.x, y))} suffix="mm" />
          </span>
        </Row>
        {p.type === 'line' ? (
          <p className="pjd-note">{tr('線を囲む枠の左上です（両端の位置は「線」で設定）')}</p>
        ) : p.type !== 'table' ? (
          <Row label={tr('幅 / 高さ')}>
            <span className="pjd-inline">
              <Num value={p.w} min={0.5} step={0.1} onChange={(w) => set({ w })} suffix="mm" />
              <Num value={p.h} min={0.5} step={0.1} onChange={(h) => set({ h })} suffix="mm" />
            </span>
          </Row>
        ) : (
          <p className="pjd-note">
            {tr('表の大きさは列幅・行高から決まります（{w} × {h} mm）', { w: p.w.toFixed(1), h: p.h.toFixed(1) })}
          </p>
        )}
      </Group>

      <Group title={tr('セクションに合わせる')}>
        <SectionFitButtons design={design} sectionId={section.id} ids={[p.id]} onChange={onChange} />
      </Group>

      <Group title={tr('重なり順')}>
        <ZOrderButtons onMove={(op) => onChange(movePartZ(design, section.id, p.id, op))} index={section.parts.findIndex((x) => x.id === p.id)} count={section.parts.length} />
      </Group>

      <PartFields p={p} set={set} section={section} />
      {p.type === 'table' && <TableInspector t={p} selection={selection} onSelect={onSelect} set={(t) => setPart(t)} />}

      {p.type !== 'line' && (
        <Group title={p.type === 'table' ? tr('表全体の書式') : tr('書式')} defaultOpen={p.type !== 'table'}>
          <StyleEdit value={p.style} onChange={(style) => set({ style })} padding={p.type !== 'table'} />
        </Group>
      )}

      <div className="pjd-inline pjd-actions">
        <button
          type="button"
          className="pjd-btn"
          onClick={() => {
            const copy = { ...structuredClone(p), id: newId('part'), x: p.x + 3, y: p.y + 3 }
            onChange(updateSection(design, section.id, (s) => ({ ...s, height: Math.max(s.height, copy.y + copy.h), parts: [...s.parts, copy] })))
            onSelect({ sectionId: section.id, partId: copy.id })
          }}
        >
          {tr('複製')}
        </button>
        <button
          type="button"
          className="pjd-btn is-danger"
          onClick={() => {
            onChange(updateSection(design, section.id, (s) => ({ ...s, parts: s.parts.filter((x) => x.id !== p.id) })))
            onSelect({ sectionId: section.id })
          }}
        >
          {tr('削除')}
        </button>
      </div>
    </div>
  )
}

/** Settings per part type (also used for a multi-selection of the same type) */
export function PartFields({ p, set, section, multi }: { p: Part; set: (patch: Partial<Part>) => void; section: Section; multi?: boolean }) {
  const { tr, L } = useT()
  return (
    <>
      {p.type === 'label' && (
        <Group title={tr('内容')}>
          <Row label={tr('テキスト')} wide>
            <Area value={p.text} onChange={(text) => set({ text })} />
          </Row>
          <p className="pjd-note">{tr('{hint}。{{_page}} = ページ番号、{{_pages}} = 総ページ数', { hint: tr(VAR_HINT) })}</p>
        </Group>
      )}
      {p.type === 'title' && (
        <Group title={tr('内容')}>
          <Row label={tr('タイトル')} wide>
            <Txt value={p.text} onChange={(text) => set({ text })} />
          </Row>
          <p className="pjd-note">{tr(VAR_HINT)}</p>
        </Group>
      )}
      {p.type === 'datetime' && (
        <Group title={tr('日時')}>
          <Row label={tr('変数')}>
            <Txt value={p.variable} onChange={(variable) => set({ variable: variable.trim() })} placeholder={tr('空 = 出力時の現在日時')} />
          </Row>
          <Row label={tr('書式')}>
            <span className="pjd-stack">
              <Txt value={p.format} onChange={(format) => set({ format })} />
              <Sel
                value={'' as string}
                options={[
                  ['', tr('よく使う書式…')],
                  ['yyyy/MM/dd', '2026/11/28'],
                  ['yyyy年M月d日', '2026年11月28日'],
                  ['yyyy年M月d日(ddd)', '2026年11月28日(土)'],
                  ['ggee年M月d日', '令和08年11月28日'],
                  ['gge年M月d日', '令和8年11月28日'],
                  ['yyyy/MM/dd HH:mm', '2026/11/28 09:05'],
                  ['yyyy-MM-dd HH:mm:ss', '2026-11-28 09:05:30'],
                  ['tth時m分', '午前9時5分'],
                ]}
                onChange={(format) => format && set({ format })}
              />
            </span>
          </Row>
          <Row label={tr('前に付ける文字')}>
            <Txt value={p.prefix} onChange={(prefix) => set({ prefix })} placeholder={tr('例: 発行日：')} />
          </Row>
          <p className="pjd-note">{tr('yyyy 年 / MM 月 / dd 日 / HH 時 / mm 分 / ss 秒 / ddd 曜 / dddd 曜日 / gg 元号 / ee 和暦年 / tt 午前午後')}</p>
        </Group>
      )}
      {p.type === 'address' && (
        <Group title={tr('住所')}>
          <Row label={tr('郵便番号')}>
            <Txt value={p.postal} onChange={(postal) => set({ postal })} />
          </Row>
          <Row label={tr('〒マーク')}>
            <Chk value={p.postalMark} onChange={(postalMark) => set({ postalMark })} label={tr('付ける')} />
          </Row>
          <Row label={tr('住所')} wide>
            <Area value={p.address} onChange={(address) => set({ address })} />
          </Row>
          <p className="pjd-note">{tr(VAR_HINT)}</p>
        </Group>
      )}
      {p.type === 'phone' && (
        <Group title={tr('電話番号')}>
          <Row label="TEL">
            <span className="pjd-inline">
              <Txt value={p.telLabel} onChange={(telLabel) => set({ telLabel })} />
              <Txt value={p.tel} onChange={(tel) => set({ tel })} />
            </span>
          </Row>
          <Row label="FAX">
            <span className="pjd-inline">
              <Txt value={p.faxLabel} onChange={(faxLabel) => set({ faxLabel })} />
              <Txt value={p.fax} onChange={(fax) => set({ fax })} />
            </span>
          </Row>
          <Row label={tr('並べ方')}>
            <Sel
              value={p.layout}
              options={[
                ['inline', tr('横に並べる')],
                ['stack', tr('縦に並べる')],
              ]}
              onChange={(layout) => set({ layout })}
            />
          </Row>
          <p className="pjd-note">{tr('値が空の項目は出力しません')}</p>
        </Group>
      )}
      {p.type === 'recipient' && (
        <Group title={tr('宛先')}>
          <Row label={tr('会社名')}>
            <Txt value={p.company} onChange={(company) => set({ company })} />
          </Row>
          <Row label={tr('部署')}>
            <Txt value={p.department} onChange={(department) => set({ department })} />
          </Row>
          <Row label={tr('氏名')}>
            <Txt value={p.name} onChange={(name) => set({ name })} />
          </Row>
          <Row label={tr('敬称')}>
            <span className="pjd-stack">
              <Txt value={p.honorific} onChange={(honorific) => set({ honorific })} />
              <span className="pjd-toggles">
                {['様', '御中', '殿', '各位'].map((h) => (
                  <button key={h} type="button" className={'pjd-toggle' + (p.honorific === h ? ' is-on' : '')} onClick={() => set({ honorific: h })}>
                    {h}
                  </button>
                ))}
              </span>
            </span>
          </Row>
          <p className="pjd-note">{tr('値が空の行は詰めて出力します')}</p>
        </Group>
      )}
      {p.type === 'line' && <LineFields p={p} set={set} section={section} multi={multi} />}
      {p.type === 'image' && (
        <Group title={tr('画像')}>
          <Row label={tr('画像')}>
            <span className="pjd-stack">
              {p.src && <img className="pjd-thumb" src={p.src} alt="" />}
              {p.fileName && <span className="pjd-note">{p.fileName}</span>}
              <span className="pjd-inline">
                <ImagePickButton
                  label={p.src ? tr('画像を変更…') : tr('画像を選択…')}
                  onPick={(img) => set({ src: img.src, fileName: img.fileName, ...(p.src ? {} : fitSize(img, p.w, p.h)) } as Partial<Part>)}
                />
                {p.src && (
                  <button type="button" className="pjd-mini" onClick={() => set({ src: '', fileName: undefined } as Partial<Part>)}>
                    {tr('外す')}
                  </button>
                )}
              </span>
            </span>
          </Row>
          <Row label={tr('変数')}>
            <Txt value={p.variable} onChange={(variable) => set({ variable: variable.trim() } as Partial<Part>)} placeholder={tr('外から画像を差し替えるとき')} />
          </Row>
          <Row label={tr('合わせ方')}>
            <Sel
              value={p.fit}
              options={[
                ['contain', tr('縦横比を保って収める')],
                ['stretch', tr('枠いっぱいに伸ばす')],
              ]}
              onChange={(fit) => set({ fit } as Partial<Part>)}
            />
          </Row>
          <p className="pjd-note">{tr('変数に PNG / JPEG の data URL を渡すと、その画像に差し替わります（無ければ上の画像）。位置揃えは「書式」の横位置・縦位置。')}</p>
        </Group>
      )}
      {p.type === 'shape' && (
        <Group title={tr('図形（{shape}）', { shape: L.shape[p.shape] ?? tr('混在') })}>
          <Row label={tr('形')} wide>
            <ShapePicker value={p.shape} onChange={(shape) => set({ shape } as Partial<Part>)} />
          </Row>
          <Row label={tr('塗り')}>
            <ColorPick value={p.fill} onChange={(fill) => set({ fill } as Partial<Part>)} />
          </Row>
          <Row label={tr('枠線')}>
            <LineEdit value={p.stroke} onChange={(stroke) => set({ stroke } as Partial<Part>)} />
          </Row>
          {(p.shape === 'roundRect' || p.shape === 'balloon') && (
            <Row label={tr('角の丸み')}>
              <span className="pjd-inline">
                <Num value={p.radius} min={0} step={0.1} onChange={(radius) => set({ radius } as Partial<Part>)} suffix="mm" />
                <button type="button" className="pjd-mini" onClick={() => set({ radius: undefined } as Partial<Part>)}>
                  {tr('自動')}
                </button>
              </span>
            </Row>
          )}
          <Row label={tr('中の文字')} wide>
            <Area value={p.text} rows={2} onChange={(text) => set({ text } as Partial<Part>)} />
          </Row>
          <p className="pjd-note">{tr(VAR_HINT)}</p>
        </Group>
      )}
    </>
  )
}


function LineFields({ p, set, section, multi }: { p: LinePart; set: (patch: Partial<Part>) => void; section: Section; multi?: boolean }) {
  const { tr, L } = useT()
  const ARROWS = Object.entries(L.arrow) as [ArrowHead, string][]
  const v = lineVector(p)
  const setEnd = (w: 'start' | 'end', patch: Partial<LineEnd>) => {
    const e = { ...p[w], ...patch }
    // Editing the position directly detaches the connection
    if ('x' in patch || 'y' in patch) delete e.attach
    const start = w === 'start' ? e : p.start
    const end = w === 'end' ? e : p.end
    set({ [w]: e, ...lineBox(start, end) } as Partial<Part>)
  }
  const attachLabel = (e: LineEnd) => {
    if (!e.attach) return null
    const t = section.parts.find((q) => q.id === e.attach!.partId)
    if (!t) return null
    return (
      <span className="pjd-inline">
        <span className="pjd-note">
          {tr('{part}の{anchor}に接続', { part: t.type === 'shape' ? L.shape[t.shape] : L.part[t.type], anchor: L.anchor[e.attach.anchor] })}
        </span>
        <button type="button" className="pjd-mini" onClick={() => setEnd(e === p.start ? 'start' : 'end', { attach: undefined })}>
          {tr('外す')}
        </button>
      </span>
    )
  }
  return (
    <Group title={tr('線')}>
      {!multi && (
        <>
          {(['start', 'end'] as const).map((w) => (
            <Row key={w} label={w === 'start' ? tr('始点 X / Y') : tr('終点 X / Y')}>
              <span className="pjd-stack">
                <span className="pjd-inline">
                  <Num value={p[w].x} step={0.1} min={0} onChange={(x) => setEnd(w, { x })} suffix="mm" />
                  <Num value={p[w].y} step={0.1} min={0} onChange={(y) => setEnd(w, { y })} suffix="mm" />
                </span>
                {attachLabel(p[w])}
              </span>
            </Row>
          ))}
          <Row label={tr('長さ / 角度')}>
            <span className="pjd-inline">
              <Num value={v.length} step={0.1} min={0} onChange={(length) => set(setLineVector(p, length, v.angle))} suffix="mm" />
              <Num value={Math.round(v.angle * 10) / 10} step={15} min={-180} max={360} onChange={(angle) => set(setLineVector(p, v.length, angle))} suffix="°" />
            </span>
          </Row>
          <Row label="">
            <span className="pjd-toggles">
              {(
                [
                  [0, tr('→ 水平')],
                  [-90, tr('↓ 垂直')],
                  [-45, '↘ 45°'],
                  [45, '↗ 45°'],
                ] as const
              ).map(([a, l]) => (
                <button key={a} type="button" className="pjd-toggle" onClick={() => set(setLineVector(p, v.length, a))} title={tr('始点を基準に、長さを保ったまま向きを変える')}>
                  {l}
                </button>
              ))}
              <button
                type="button"
                className="pjd-toggle"
                title={tr('始点と終点を入れ替える')}
                onClick={() => set({ start: { ...p.end, arrow: p.start.arrow }, end: { ...p.start, arrow: p.end.arrow } } as Partial<Part>)}
              >
                {tr('⇄ 反転')}
              </button>
            </span>
          </Row>
          <p className="pjd-note">{tr('角度は右 = 0°、上 = 90°。始点を基準に、長さを保ったまま向きを変えます。キャンバスでは端の ○ をドラッグ（Shift で 15° 単位、{key} で接続しない）。', { key: NO_SNAP_LABEL })}</p>
        </>
      )}
      <Row label={tr('始点の形')}>
        <Sel value={p.start?.arrow ?? 'none'} options={ARROWS} onChange={(arrow) => set({ start: { ...p.start, arrow } } as Partial<Part>)} />
      </Row>
      <Row label={tr('終点の形')}>
        <Sel value={p.end?.arrow ?? 'none'} options={ARROWS} onChange={(arrow) => set({ end: { ...p.end, arrow } } as Partial<Part>)} />
      </Row>
      <Row label={tr('太さ・線種・色')}>
        <LineEdit value={p.line} onChange={(line) => set({ line })} />
      </Row>
      {!multi && <p className="pjd-note">{tr('端を図形などの角・辺の中央・中心へドラッグすると接続し、相手を動かすと線が付いてきます。')}</p>}
    </Group>
  )
}

/* ---------- Tables ---------- */

function TableInspector({ t, selection, onSelect, set }: { t: TablePart; selection: Selection; onSelect: (s: Selection) => void; set: (t: TablePart) => void }) {
  const { tr } = useT()
  const v = t.direction === 'vertical'
  const fieldWord = v ? tr('行') : tr('列')
  const lineWord = v ? tr('列') : tr('行')
  const sizeWord = v ? tr('高さ') : tr('幅')
  const lineSizeWord = v ? tr('幅') : tr('高さ')
  const patch = (x: Partial<TablePart>) => set({ ...t, ...x })

  const addColumn = () => {
    const col: TableColumn = { id: newId('col'), size: 25, field: `field${t.columns.length + 1}` }
    const add = (ls: TableLine[]) => ls.map((l) => ({ ...l, cells: [...l.cells, { text: ls === t.header ? tr('項目{n}', { n: t.columns.length + 1 }) : '' }] }))
    patch({ columns: [...t.columns, col], header: add(t.header), footer: add(t.footer) })
  }
  const removeColumn = (i: number) => {
    if (t.columns.length <= 1) return
    const rm = (ls: TableLine[]) => ls.map((l) => ({ ...l, cells: l.cells.filter((_, j) => j !== i) }))
    patch({ columns: t.columns.filter((_, j) => j !== i), header: rm(t.header), footer: rm(t.footer) })
    onSelect({ sectionId: selection.sectionId, partId: selection.partId })
  }
  const moveColumn = (i: number, dir: -1 | 1) => {
    const j = i + dir
    if (j < 0 || j >= t.columns.length) return
    set(moveTableColumn(t, i, j))
  }
  const setColumn = (i: number, c: Partial<TableColumn>) => patch({ columns: t.columns.map((x, j) => (j === i ? { ...x, ...c } : x)) })
  const lines = (band: 'header' | 'footer') => t[band]
  const setLines = (band: 'header' | 'footer', ls: TableLine[]) => patch({ [band]: ls } as Partial<TablePart>)
  const addLine = (band: 'header' | 'footer') =>
    setLines(band, [...lines(band), { size: t.rowSize, cells: t.columns.map(() => ({ text: '' })) }])
  const removeLine = (band: 'header' | 'footer', i: number) => {
    setLines(band, lines(band).filter((_, j) => j !== i))
    onSelect({ sectionId: selection.sectionId, partId: selection.partId })
  }

  const cell = selection.cell
  return (
    <>
      <Group title={tr('データ')}>
        <Row label={tr('データ変数')}>
          <Txt value={t.dataVar} onChange={(dataVar) => patch({ dataVar: dataVar.trim() })} placeholder={tr('例: items')} />
        </Row>
        <Row label={tr('見出しの向き')}>
          <Sel
            value={t.direction}
            options={[
              ['horizontal', tr('横方向（見出しが上・データは下へ）')],
              ['vertical', tr('縦方向（見出しが左・データは右へ）')],
            ]}
            onChange={(direction) => patch({ direction })}
          />
        </Row>
        <Row label={tr('データ{line}の{size}', { line: lineWord, size: lineSizeWord })}>
          <Num value={t.rowSize} min={2} step={0.1} onChange={(rowSize) => patch({ rowSize })} suffix="mm" />
        </Row>
        <Row label={tr('最低{line}数', { line: lineWord })}>
          <Num value={t.minRows} min={0} step={1} onChange={(minRows) => patch({ minRows: Math.round(minRows) })} />
        </Row>
        {!v && (
          <Row label={tr('改ページ')}>
            <Chk value={t.repeatHeader} onChange={(repeatHeader) => patch({ repeatHeader })} label={tr('各ページで見出しを繰り返す')} />
          </Row>
        )}
        <Row label={tr('縞模様')}>
          <ColorPick value={t.stripe} onChange={(stripe) => patch({ stripe })} />
        </Row>
      </Group>

      <Group title={tr('項目（{field}）', { field: fieldWord })}>
        <div className="pjd-cols">
          {t.columns.map((c, i) => (
            <div key={c.id} className={'pjd-col' + (cell?.field === i ? ' is-active' : '')}>
              <span className="pjd-col-no">{i + 1}</span>
              <Txt value={c.field} onChange={(field) => setColumn(i, { field: field.trim() })} placeholder={tr('項目名')} />
              <Num value={c.size} min={3} step={0.1} onChange={(size) => setColumn(i, { size })} suffix="mm" />
              <button type="button" className="pjd-mini" onClick={() => moveColumn(i, -1)} disabled={i === 0} title={tr('前へ')}>
                ←
              </button>
              <button type="button" className="pjd-mini" onClick={() => moveColumn(i, 1)} disabled={i === t.columns.length - 1} title={tr('後ろへ')}>
                →
              </button>
              <button type="button" className="pjd-mini is-danger" onClick={() => removeColumn(i)} disabled={t.columns.length <= 1} title={tr('削除')}>
                ×
              </button>
            </div>
          ))}
        </div>
        <button type="button" className="pjd-btn" onClick={addColumn}>
          {tr('＋ {field}を追加', { field: fieldWord })}
        </button>
        <p className="pjd-note">{tr('項目名 = データ（配列の各要素）から読むキー。{size}は mm', { size: sizeWord })}</p>
      </Group>

      {(['header', 'footer'] as const).map((band) => (
        <Group key={band} title={tr(band === 'header' ? '見出し（{n} {line}）' : 'フッター（{n} {line}）', { n: lines(band).length, line: lineWord })}>
          {lines(band).map((l, i) => (
            <Row key={i} label={tr('{n} {line}目の{size}', { n: i + 1, line: lineWord, size: lineSizeWord })}>
              <span className="pjd-inline">
                <Num value={l.size} min={2} step={0.1} onChange={(size) => setLines(band, lines(band).map((x, j) => (j === i ? { ...x, size } : x)))} suffix="mm" />
                <button type="button" className="pjd-mini is-danger" onClick={() => removeLine(band, i)}>
                  {tr('削除')}
                </button>
              </span>
            </Row>
          ))}
          <button type="button" className="pjd-btn" onClick={() => addLine(band)}>
            {tr('＋ {line}を追加', { line: lineWord })}
          </button>
          {band === 'footer' && <p className="pjd-note">{tr('集計: {{sum:項目}} 合計 / {{avg:項目}} 平均 / {{max:項目}} / {{min:項目}} / {{count}} 件数')}</p>}
        </Group>
      ))}

      <Group title={tr('罫線')}>
        <p className="pjd-note">{tr('表全体の既定の線です。セルごとの罫線は、セルを選んで「セルの罫線」で引きます。')}</p>
        <Row label={tr('外枠')}>
          <LineEdit value={t.outerBorder} onChange={(outerBorder) => patch({ outerBorder })} />
        </Row>
        <Row label={tr('内側')}>
          <LineEdit value={t.innerBorder} onChange={(innerBorder) => patch({ innerBorder })} />
        </Row>
      </Group>

      <Group title={tr('帯ごとの書式')} defaultOpen={false}>
        <p className="pjd-sub-title">{tr('見出し')}</p>
        <StyleEdit value={t.headerStyle} onChange={(headerStyle) => patch({ headerStyle })} />
        <p className="pjd-sub-title">{tr('データ')}</p>
        <StyleEdit value={t.bodyStyle} onChange={(bodyStyle) => patch({ bodyStyle })} />
        <p className="pjd-sub-title">{tr('フッター')}</p>
        <StyleEdit value={t.footerStyle} onChange={(footerStyle) => patch({ footerStyle })} />
      </Group>

      {cell ? (
        <CellArea t={t} cell={cell} cellTo={selection.cellTo} set={set} patch={patch} />
      ) : (
        <p className="pjd-note">{tr('キャンバス上のセルをクリックすると、セルの設定ができます。')}</p>
      )}
    </>
  )
}

/** Borders of the selected cell range, then the settings of the cell (when one cell is selected) */
function CellArea({ t, cell, cellTo, set, patch }: { t: TablePart; cell: CellRef; cellTo?: CellRef; set: (t: TablePart) => void; patch: (x: Partial<TablePart>) => void }) {
  const { tr } = useT()
  const range = cellRange(t, cell, cellTo ?? cell)
  const count = rangeCellCount(t, range)
  return (
    <>
      <Group title={tr('セルの罫線')}>
        <BorderEdit t={t} range={range} count={count} onChange={set} />
      </Group>
      {count === 1 ? <CellInspector t={t} cell={cell} patch={patch} /> : <p className="pjd-note">{tr('文字・背景などのセルの設定は、セルを 1 つだけ選ぶと表示されます。')}</p>}
    </>
  )
}

function CellInspector({ t, cell, patch }: { t: TablePart; cell: CellRef; patch: (x: Partial<TablePart>) => void }) {
  const { tr } = useT()
  const v = t.direction === 'vertical'
  if (cell.band === 'body') {
    const c = t.columns[cell.field]
    if (!c) return null
    const setCol = (x: Partial<TableColumn>) => patch({ columns: t.columns.map((y, j) => (j === cell.field ? { ...y, ...x } : y)) })
    return (
      <Group title={tr('データセル（{n} {line}目）', { n: cell.field + 1, line: v ? tr('行') : tr('列') })}>
        <Row label={tr('項目名')}>
          <Txt value={c.field} onChange={(field) => setCol({ field: field.trim() })} />
        </Row>
        <Row label={tr('書式')}>
          <span className="pjd-stack">
            <Txt value={c.format} onChange={(format) => setCol({ format: format || undefined })} placeholder={tr('例: #,##0 / yyyy/MM/dd')} />
            <Sel
              value={'' as string}
              options={[
                ['', tr('よく使う書式…')],
                ['#,##0', '1,234'],
                ['#,##0.00', '1,234.50'],
                ['¥#,##0', '¥1,234'],
                ['#,##0円', '1,234円'],
                ['0.0%', '12.5%'],
                ['yyyy/MM/dd', '2026/11/28'],
                ['M/d', '11/28'],
              ]}
              onChange={(format) => format && setCol({ format })}
            />
          </span>
        </Row>
        <Row label={tr('表示内容')} wide>
          <Txt value={c.text} onChange={(text) => setCol({ text: text || undefined })} placeholder={tr('空 = {field}（{{_no}} で行番号）', { field: `{{${c.field}}}` })} />
        </Row>
        <StyleEdit value={c.style} onChange={(style) => setCol({ style })} border={false} />
        <p className="pjd-sub-title">{tr('画像・図形')}</p>
        <GraphicEdit value={c.graphic} body onChange={(graphic) => setCol({ graphic })} />
      </Group>
    )
  }
  const band = cell.band
  const line = t[band][cell.line]
  const c: TableCell | undefined = line?.cells[cell.field]
  if (!c) return null
  const setCell = (x: Partial<TableCell>) =>
    patch({
      [band]: t[band].map((l, i) => (i !== cell.line ? l : { ...l, cells: l.cells.map((y, j) => (j === cell.field ? { ...y, ...x } : y)) })),
    } as Partial<TablePart>)
  const maxField = t.columns.length - cell.field
  const maxLine = t[band].length - cell.line
  return (
    <Group title={tr(band === 'header' ? '見出しセル（{pos}）' : 'フッターセル（{pos}）', { pos: `${cell.line + 1}-${cell.field + 1}` })}>
      <Row label={tr('テキスト')} wide>
        <Area value={c.text} rows={2} onChange={(text) => setCell({ text })} />
      </Row>
      <Row label={v ? tr('縦に結合') : tr('横に結合')}>
        <Num value={c.colSpan ?? 1} min={1} max={maxField} step={1} onChange={(n) => setCell({ colSpan: Math.round(n) > 1 ? Math.round(n) : undefined })} />
      </Row>
      <Row label={v ? tr('横に結合') : tr('縦に結合')}>
        <Num value={c.rowSpan ?? 1} min={1} max={maxLine} step={1} onChange={(n) => setCell({ rowSpan: Math.round(n) > 1 ? Math.round(n) : undefined })} />
      </Row>
      <StyleEdit value={c.style} onChange={(style) => setCell({ style })} border={false} />
      <p className="pjd-sub-title">{tr('画像・図形')}</p>
      <GraphicEdit value={c.graphic} onChange={(graphic) => setCell({ graphic })} />
    </Group>
  )
}

/* ---------- Stacking order ---------- */

function ZOrderButtons({ onMove, index, count }: { onMove: (op: ZOrder) => void; index: number; count: number }) {
  const { tr } = useT()
  const top = index === count - 1
  const bottom = index === 0
  return (
    <div className="pjd-stack">
      <span className="pjd-inline">
        <button type="button" className="pjd-btn" disabled={top} onClick={() => onMove('front')} title="⌘/Ctrl+Shift+]">
          {tr('最前面へ')}
        </button>
        <button type="button" className="pjd-btn" disabled={top} onClick={() => onMove('forward')} title="⌘/Ctrl+]">
          {tr('前面へ')}
        </button>
        <button type="button" className="pjd-btn" disabled={bottom} onClick={() => onMove('backward')} title="⌘/Ctrl+[">
          {tr('背面へ')}
        </button>
        <button type="button" className="pjd-btn" disabled={bottom} onClick={() => onMove('back')} title="⌘/Ctrl+Shift+[">
          {tr('最背面へ')}
        </button>
      </span>
      <span className="pjd-note">
        {tr('{i} / {n} 番目（上ほど手前）。PDF もこの順で重ねて描きます。', { i: count - index, n: count })}
      </span>
    </div>
  )
}

/** Parts in the section (front-most first). Used to select hidden parts and reorder them */
function LayerList({ section, design, onSelect, onChange }: { section: Section; design: TemplateDesign; onSelect: (s: Selection) => void; onChange: (d: TemplateDesign) => void }) {
  const { tr, L } = useT()
  const items = [...section.parts].reverse()
  if (!items.length) return <p className="pjd-note">{tr('パーツはまだありません')}</p>
  return (
    <ol className="pjd-layers">
      {items.map((p, i) => (
        <li key={p.id}>
          <button type="button" className="pjd-layer-name" onClick={() => onSelect({ sectionId: section.id, partId: p.id })}>
            {L.part[p.type]}
            <span className="pjd-note">{layerHint(p, L)}</span>
          </button>
          <button type="button" className="pjd-x" disabled={i === 0} title={tr('前面へ')} onClick={() => onChange(movePartZ(design, section.id, p.id, 'forward'))}>
            ↑
          </button>
          <button type="button" className="pjd-x" disabled={i === items.length - 1} title={tr('背面へ')} onClick={() => onChange(movePartZ(design, section.id, p.id, 'backward'))}>
            ↓
          </button>
        </li>
      ))}
    </ol>
  )
}

function layerHint(p: Part, L: TemplateLabels): string {
  switch (p.type) {
    case 'label':
    case 'title':
      return p.text.slice(0, 16)
    case 'shape':
      return L.shape[p.shape] + (p.text ? ` ${p.text.slice(0, 10)}` : '')
    case 'image':
      return p.fileName ?? (p.variable ? `{{${p.variable}}}` : '')
    case 'table':
      return p.dataVar
    default:
      return ''
  }
}
