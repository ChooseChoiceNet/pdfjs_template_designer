import { SHAPE_LABELS, shapePath, type CellGraphic, type CellTextPos, type ShapeKind } from '@pdfjs-template/core'
import { useState } from 'react'
import { ColorPick, LineEdit, Num, Row, Sel, Toggle, Txt } from './fields'
import { loadImageFile, pickImageFile } from './imageFile'
import { useT } from './i18n'

const SHAPES = Object.keys(SHAPE_LABELS) as ShapeKind[]
/** Settings that only apply to a graphic placed as a box (cleared when going back to fill) */
const BOX_KEYS = ['place', 'w', 'h', 'align', 'vAlign', 'dx', 'dy', 'textPos', 'gap'] as const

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
                ['stretch', value.place === 'box' ? tr('枠いっぱい') : tr('セルいっぱい')],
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
        <>
          <Row label={tr('配置')}>
            <Sel
              value={value.place ?? 'fill'}
              options={[
                ['fill', tr('セルいっぱい')],
                ['box', tr('大きさと位置を指定')],
              ]}
              onChange={(place) =>
                set(
                  place === 'box'
                    ? { place, w: value.w ?? 8, h: value.h ?? 8, align: value.align ?? 'left', vAlign: value.vAlign ?? 'middle', textPos: value.textPos ?? 'right', gap: value.gap ?? 1 }
                    : Object.fromEntries(BOX_KEYS.map((k) => [k, undefined])),
                )
              }
            />
          </Row>
          {value.place === 'box' && <BoxPlaceEdit value={value} set={set} />}
          <Row label={tr('セル内の余白')}>
            <Num value={value.inset ?? 0.5} min={0} step={0.5} onChange={(inset) => set({ inset })} suffix="mm" />
          </Row>
        </>
      )}
    </>
  )
}

/** Size, position and text placement of a graphic placed as a box inside the cell */
function BoxPlaceEdit({ value, set }: { value: CellGraphic; set: (patch: Partial<CellGraphic>) => void }) {
  const { tr } = useT()
  const textPos = value.textPos ?? 'over'
  return (
    <>
      <Row label={tr('幅 / 高さ')}>
        <span className="pjd-inline">
          <Num value={value.w ?? 10} min={0.5} step={0.5} onChange={(w) => set({ w })} suffix="mm" />
          <Num value={value.h ?? 10} min={0.5} step={0.5} onChange={(h) => set({ h })} suffix="mm" />
        </span>
      </Row>
      <Row label={tr('横位置')}>
        <span className="pjd-toggles">
          {(
            [
              ['left', tr('左')],
              ['center', tr('中')],
              ['right', tr('右')],
            ] as const
          ).map(([a, l]) => (
            <Toggle key={a} on={(value.align ?? 'center') === a} onClick={() => set({ align: a })} title={l}>
              {l}
            </Toggle>
          ))}
        </span>
      </Row>
      <Row label={tr('縦位置')}>
        <span className="pjd-toggles">
          {(
            [
              ['top', tr('上')],
              ['middle', tr('中')],
              ['bottom', tr('下')],
            ] as const
          ).map(([a, l]) => (
            <Toggle key={a} on={(value.vAlign ?? 'middle') === a} onClick={() => set({ vAlign: a })} title={l}>
              {l}
            </Toggle>
          ))}
        </span>
      </Row>
      <Row label={tr('ずらす（右 / 下）')}>
        <span className="pjd-inline">
          <Num value={value.dx ?? 0} step={0.5} onChange={(dx) => set({ dx: dx || undefined })} suffix="mm" />
          <Num value={value.dy ?? 0} step={0.5} onChange={(dy) => set({ dy: dy || undefined })} suffix="mm" />
        </span>
      </Row>
      <Row label={tr('文字の位置')}>
        <Sel
          value={textPos}
          options={
            [
              ['over', tr('図に重ねる')],
              ['top', tr('図の上')],
              ['bottom', tr('図の下')],
              ['left', tr('図の左')],
              ['right', tr('図の右')],
            ] as [CellTextPos, string][]
          }
          onChange={(p) => set({ textPos: p === 'over' ? undefined : p })}
        />
      </Row>
      {textPos !== 'over' && (
        <Row label={tr('図との間隔')}>
          <Num value={value.gap ?? 1} min={0} step={0.5} onChange={(gap) => set({ gap })} suffix="mm" />
        </Row>
      )}
      <p className="pjd-note">{tr('位置はセル内の余白の内側が基準です。ずらす量は右・下がプラスです。')}</p>
    </>
  )
}
