import { SHAPE_LABELS, shapePath, type CellGraphic, type ShapeKind } from '@pdfjs-template/core'
import { useState } from 'react'
import { ColorPick, LineEdit, Num, Row, Sel, Txt } from './fields'
import { loadImageFile, pickImageFile } from './imageFile'
import { useT } from './i18n'

const SHAPES = Object.keys(SHAPE_LABELS) as ShapeKind[]

/** Pick a shape kind by icon */
export function ShapePicker({ value, onChange }: { value: ShapeKind | undefined; onChange: (k: ShapeKind) => void }) {
  const { L } = useT()
  return (
    <div className="pjd-shape-grid is-picker">
      {SHAPES.map((k) => (
        <button key={k} type="button" className={'pjd-shape-tool' + (value === k ? ' is-on' : '')} title={L.shape[k]} onClick={() => onChange(k)}>
          <svg viewBox="-2 -2 28 24">
            <path d={shapePath(k, 24, 20, 0)} />
          </svg>
        </button>
      ))}
    </div>
  )
}

/** Button that picks an image and returns a data URL */
export function ImagePickButton({ label: labelProp, onPick }: { label?: string; onPick: (img: { src: string; fileName: string; width: number; height: number }) => void }) {
  const { tr, tx } = useT()
  const label = labelProp ?? tr('画像を選択…')
  const [err, setErr] = useState('')
  return (
    <span className="pjd-stack">
      <button
        type="button"
        className="pjd-btn"
        onClick={async () => {
          const f = await pickImageFile()
          if (!f) return
          try {
            onPick(await loadImageFile(f))
            setErr('')
          } catch (e) {
            setErr(tx(e instanceof Error ? e.message : String(e)))
          }
        }}
      >
        {label}
      </button>
      {err && <span className="pjd-warn">{err}</span>}
      <span className="pjd-note">{tr('JPEG / PNG / BMP / SVG（BMP・SVG は PNG に変換して保存）')}</span>
    </span>
  )
}

/** Image or shape drawn in a table cell */
export function GraphicEdit({ value, onChange, body }: { value: CellGraphic | undefined; onChange: (g: CellGraphic | undefined) => void; body?: boolean }) {
  const { tr } = useT()
  const kind = value?.kind ?? ''
  const set = (patch: Partial<CellGraphic>) => onChange({ ...(value as CellGraphic), ...patch })
  return (
    <>
      <Row label={tr('セルに描く')}>
        <Sel
          value={kind as 'image'}
          options={[
            ['' as 'image', tr('なし（文字だけ）')],
            ['image', tr('画像')],
            ['shape', tr('図形')],
          ]}
          onChange={(k) =>
            onChange(
              !k
                ? undefined
                : k === 'image'
                  ? { kind: 'image', src: '', variable: '', fit: 'contain', inset: 0.5 }
                  : { kind: 'shape', shape: 'ellipse', fill: undefined, stroke: { width: 0.75, style: 'solid', color: '#000000' }, inset: 0.8 },
            )
          }
        />
      </Row>
      {value?.kind === 'image' && (
        <>
          <Row label={tr('画像')}>
            <span className="pjd-stack">
              {value.src && <img className="pjd-thumb" src={value.src} alt="" />}
              <span className="pjd-inline">
                <ImagePickButton onPick={(img) => set({ src: img.src })} />
                {value.src && (
                  <button type="button" className="pjd-mini" onClick={() => set({ src: '' })}>
                    {tr('外す')}
                  </button>
                )}
              </span>
            </span>
          </Row>
          <Row label={body ? tr('変数 / 項目') : tr('変数')}>
            <Txt value={value.variable} onChange={(variable) => set({ variable: variable.trim() })} placeholder={body ? tr('行の項目名または変数名') : tr('値（data URL）を受け取る変数')} />
          </Row>
          <Row label={tr('合わせ方')}>
            <Sel
              value={value.fit ?? 'contain'}
              options={[
                ['contain', tr('縦横比を保つ')],
                ['stretch', tr('セルいっぱい')],
              ]}
              onChange={(fit) => set({ fit })}
            />
          </Row>
        </>
      )}
      {value?.kind === 'shape' && (
        <>
          <Row label={tr('図形')} wide>
            <ShapePicker value={value.shape} onChange={(shape) => set({ shape })} />
          </Row>
          <Row label={tr('塗り')}>
            <ColorPick value={value.fill} onChange={(fill) => set({ fill })} />
          </Row>
          <Row label={tr('枠線')}>
            <LineEdit value={value.stroke ?? { width: 0.75, style: 'solid', color: '#000000' }} onChange={(stroke) => set({ stroke })} />
          </Row>
          {body && <p className="pjd-note">{tr('データ行では、データがある行にだけ描きます（空行には描きません）。')}</p>}
        </>
      )}
      {value && (
        <Row label={tr('セル内の余白')}>
          <Num value={value.inset ?? 0.5} min={0} step={0.5} onChange={(inset) => set({ inset })} suffix="mm" />
        </Row>
      )}
    </>
  )
}
