/**
 * Turn image files into data URLs (PNG / JPEG) that can be embedded in a PDF.
 * BMP, GIF and WebP are converted to PNG; SVG is rasterized at high resolution to PNG.
 */

export const IMAGE_ACCEPT = '.png,.jpg,.jpeg,.bmp,.svg,.gif,.webp,image/png,image/jpeg,image/bmp,image/svg+xml'

export interface LoadedImage {
  src: string
  fileName: string
  /** Pixel size of the original image (for the aspect ratio) */
  width: number
  height: number
}

/** Long-side pixel size when rasterizing SVG */
const SVG_RASTER = 2400
/** Larger images are scaled down to keep the PDF small */
const MAX_SIDE = 3000

function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = () => reject(r.error ?? new Error('読み込めません'))
    r.readAsDataURL(blob)
  })
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('画像として読み込めません'))
    img.src = url
  })
}

function toPng(img: HTMLImageElement, w: number, h: number): string {
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w))
  c.height = Math.max(1, Math.round(h))
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
  return c.toDataURL('image/png')
}

export function isImageFile(f: File): boolean {
  return /^image\//.test(f.type) || /\.(png|jpe?g|bmp|svg|gif|webp)$/i.test(f.name)
}

export async function loadImageFile(file: File): Promise<LoadedImage> {
  const isSvg = file.type === 'image/svg+xml' || /\.svg$/i.test(file.name)
  const isPngJpeg = /^image\/(png|jpeg)$/.test(file.type) || /\.(png|jpe?g)$/i.test(file.name)
  const url = URL.createObjectURL(file)
  try {
    const img = await loadImage(url)
    let w = img.naturalWidth
    let h = img.naturalHeight
    if (isSvg) {
      // Some SVGs have no size, so set a default and scale the long side to SVG_RASTER
      if (!w || !h) [w, h] = [300, 150]
      const k = SVG_RASTER / Math.max(w, h)
      return { src: toPng(img, w * k, h * k), fileName: file.name, width: w, height: h }
    }
    if (isPngJpeg && Math.max(w, h) <= MAX_SIDE) {
      const src = await readAsDataUrl(file)
      return { src: src.replace(/^data:image\/jpg/, 'data:image/jpeg'), fileName: file.name, width: w, height: h }
    }
    const k = Math.min(1, MAX_SIDE / Math.max(w, h))
    return { src: toPng(img, w * k, h * k), fileName: file.name, width: w, height: h }
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** File picker (an input[type=file], which also works in VS Code webviews) */
export function pickImageFile(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = IMAGE_ACCEPT
    input.onchange = () => resolve(input.files?.[0] ?? null)
    input.addEventListener('cancel', () => resolve(null))
    input.click()
  })
}

/** Part size (mm) that keeps the image's aspect ratio */
export function fitSize(img: { width: number; height: number }, maxW = 60, maxH = 40): { w: number; h: number } {
  const k = Math.min(maxW / img.width, maxH / img.height)
  return { w: Math.round(img.width * k * 10) / 10, h: Math.round(img.height * k * 10) / 10 }
}
