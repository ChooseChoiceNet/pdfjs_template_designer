import { SHAPE_LABELS, shapePath, type PartType, type SectionKind, type ShapeKind } from '@pdfjs-template/core'
import { endToolboxDrag, startToolboxDrag } from './Canvas'
import { useT } from './i18n'

const SECTION_ICONS: Record<SectionKind, string> = { header: '▔', content: '▤', footer: '▁' }
const PART_ICONS: Record<PartType, string> = {
  label: 'A',
  datetime: '🕒',
  title: 'T',
  address: '〒',
  phone: '☎',
  recipient: '宛',
  table: '▦',
  line: '／',
  image: '🖼',
  shape: '◆',
}
const PART_ORDER: PartType[] = ['label', 'title', 'datetime', 'recipient', 'address', 'phone', 'table', 'line', 'image']
const SHAPES = Object.keys(SHAPE_LABELS) as ShapeKind[]

interface Props {
  onAddPart: (t: PartType, shape?: ShapeKind) => void
  onAddSection: (k: SectionKind) => void
}

export function Toolbox({ onAddPart, onAddSection }: Props) {
  const { tr, L } = useT()
  return (
    <div className="pjd-toolbox">
      <div className="pjd-box-title">{tr('セクション')}</div>
      <div className="pjd-box-grid">
        {(['header', 'content', 'footer'] as SectionKind[]).map((k) => (
          <button
            key={k}
            type="button"
            className="pjd-tool"
            draggable
            onDragStart={(e) => startToolboxDrag(e, { kind: 'section', section: k }, L.section[k])}
            onDragEnd={endToolboxDrag}
            onDoubleClick={() => onAddSection(k)}
            title={tr('ページへドラッグ（ダブルクリックで追加）')}
          >
            <span className="pjd-tool-icon">{SECTION_ICONS[k]}</span>
            {L.section[k]}
          </button>
        ))}
      </div>
      <div className="pjd-box-title">{tr('パーツ')}</div>
      <div className="pjd-box-grid">
        {PART_ORDER.map((t) => (
          <button
            key={t}
            type="button"
            className="pjd-tool"
            draggable
            onDragStart={(e) => startToolboxDrag(e, { kind: 'part', part: t }, L.part[t])}
            onDragEnd={endToolboxDrag}
            onDoubleClick={() => onAddPart(t)}
            title={t === 'image' ? tr('セクションへドラッグ（画像ファイルを直接ドロップしても配置できます）') : tr('セクションへドラッグ（ダブルクリックで選択中のセクションに追加）')}
          >
            <span className="pjd-tool-icon">{PART_ICONS[t]}</span>
            {L.part[t]}
          </button>
        ))}
      </div>
      <div className="pjd-box-title">{tr('図形')}</div>
      <div className="pjd-shape-grid">
        {SHAPES.map((k) => (
          <button
            key={k}
            type="button"
            className="pjd-shape-tool"
            draggable
            onDragStart={(e) => startToolboxDrag(e, { kind: 'part', part: 'shape', shape: k }, L.shape[k])}
            onDragEnd={endToolboxDrag}
            onDoubleClick={() => onAddPart('shape', k)}
            title={tr('{shape}（ドラッグで配置）', { shape: L.shape[k] })}
            aria-label={L.shape[k]}
          >
            <svg viewBox="-2 -2 28 24">
              <path d={shapePath(k, 24, k === 'balloon' ? 20 : 20, 0)} />
            </svg>
          </button>
        ))}
      </div>
      <p className="pjd-note">{tr('ドラッグ＆ドロップで配置。ダブルクリックでも追加できます。')}</p>
    </div>
  )
}
