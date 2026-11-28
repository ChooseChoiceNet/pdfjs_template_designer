import type { TemplateDesign } from '@pdfjs-template/core'
import { Row } from './fields'
import { fitToSection, type SectionFit } from './state'
import { useT, type MessageKey } from './i18n'

const OPS: [SectionFit, string, MessageKey, MessageKey][] = [
  ['fullWidth', '⟷', '幅いっぱい', 'セクションの幅いっぱいに広げる（表は列幅で決まるので左右中央へ）'],
  ['centerH', '⇹', '左右中央', 'セクションの左右中央に置く'],
  ['centerV', '⇳', '上下中央', 'セクションの上下中央に置く'],
]

/** Fit parts to the section (full width, center horizontally, center vertically) */
export function SectionFitButtons({ design, sectionId, ids, onChange, multi }: { design: TemplateDesign; sectionId: string; ids: string[]; onChange: (d: TemplateDesign) => void; multi?: boolean }) {
  const { tr } = useT()
  return (
    <>
      <Row label={tr('セクション内')}>
        <span className="pjd-toggles">
          {OPS.map(([op, icon, label, title]) => (
            <button key={op} type="button" className="pjd-toggle is-icon" title={tr(title)} onClick={() => onChange(fitToSection(design, sectionId, ids, op))}>
              {icon}
              <span>{tr(label)}</span>
            </button>
          ))}
        </span>
      </Row>
      {multi && <p className="pjd-note">{tr('中央へは選んだパーツをまとめて動かします（並びはそのまま）。幅いっぱいはパーツごとに広げます。')}</p>}
    </>
  )
}
