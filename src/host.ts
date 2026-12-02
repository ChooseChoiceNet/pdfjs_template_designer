import { extractFont, pickFace, type BuiltinFontKey, type FontSet, type TemplateDesign } from '@pdfjs-template/core'

/** A system font (per family) */
export interface SystemFont {
  /** Family name (stored in the template and also used as the CSS font-family) */
  family: string
  /** Display name (e.g. a Japanese name) */
  label?: string
}

/**
 * Things the designer delegates to its environment (a browser, a VS Code / Cursor webview, etc.).
 * In the VS Code extension, an implementation that forwards to the extension via postMessage is passed in.
 */
export interface DesignerHost {
  /** Fonts used for PDF output and on-screen display */
  loadFonts(): Promise<FontSet>
  /** Save a file (a download in browsers) */
  saveFile(fileName: string, data: string | Uint8Array, mime: string): Promise<void>
  /** Open a file. Undefined when unsupported (the button is hidden) */
  openFile?(accept: string): Promise<{ name: string; text: string } | null>
  /** Where the template being edited is autosaved */
  storage?: { load(): string | null; save(text: string): void }
  /** URL of the pdf.js worker (used by the preview) */
  pdfWorkerSrc?: string
  /**
   * URL of the pdf.js CMaps (pdfjs-dist/cmaps/), ending with "/".
   * Required to preview PDFs whose fonts are not embedded (UniJIS-UCS2-H).
   */
  pdfCMapUrl?: string
  /** Load the system font list on startup (for environments that need no permission; by default it is loaded on demand) */
  systemFontsAuto?: boolean
  /** List the system fonts (undefined when unsupported) */
  listSystemFonts?(): Promise<SystemFont[]>
  /** Font file of a system font (for a TTC, the face is extracted as a standalone font). null when not found */
  loadSystemFont?(family: string, bold: boolean): Promise<Uint8Array | null>
  /**
   * Create the PDF for the preview / download somewhere else (e.g. a PHP server or the PHP CLI with TCPDF).
   * When omitted, the PDF is created in the browser with @pdfjs-template/core.
   */
  renderPdf?(design: TemplateDesign, data: Record<string, unknown>): Promise<Uint8Array>
  /** Name of the renderer shown in the preview (e.g. "TCPDF"). Used with renderPdf */
  rendererName?: string
}

interface LocalFontData {
  family: string
  fullName: string
  postscriptName: string
  style: string
  blob(): Promise<Blob>
}

/** The browser's Local Font Access API (Chrome / Edge; asks for permission the first time) */
function localFonts(): (() => Promise<LocalFontData[]>) | undefined {
  const q = (globalThis as { queryLocalFonts?: () => Promise<LocalFontData[]> }).queryLocalFonts
  return q ? () => q.call(globalThis) : undefined
}

export interface BrowserHostOptions {
  /** Font file URLs */
  fonts: Partial<Record<BuiltinFontKey, string>>
  /** localStorage key (omit to disable autosave) */
  storageKey?: string
  pdfWorkerSrc?: string
  pdfCMapUrl?: string
}

/** Default host for browsers */
export function createBrowserHost(opts: BrowserHostOptions): DesignerHost {
  let fontsPromise: Promise<FontSet> | null = null
  return {
    loadFonts() {
      fontsPromise ??= (async () => {
        const out: FontSet = {}
        await Promise.all(
          Object.entries(opts.fonts).map(async ([k, url]) => {
            if (!url) return
            const res = await fetch(url)
            if (res.ok) out[k as BuiltinFontKey] = await res.arrayBuffer()
          }),
        )
        return out
      })()
      return fontsPromise
    },
    async saveFile(fileName, data, mime) {
      const blob = new Blob([typeof data === 'string' ? data : new Uint8Array(data)], { type: mime })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = fileName
      a.rel = 'noopener'
      document.body.appendChild(a)
      a.click()
      a.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    },
    openFile(accept) {
      return new Promise((resolve) => {
        const input = document.createElement('input')
        input.type = 'file'
        input.accept = accept
        input.onchange = async () => {
          const f = input.files?.[0]
          resolve(f ? { name: f.name, text: await f.text() } : null)
        }
        input.addEventListener('cancel', () => resolve(null))
        input.click()
      })
    },
    storage: opts.storageKey
      ? {
          load() {
            try {
              return localStorage.getItem(opts.storageKey!)
            } catch {
              return null
            }
          },
          save(text) {
            try {
              localStorage.setItem(opts.storageKey!, text)
            } catch {
              // Ignore quota errors, etc. (autosave is a convenience)
            }
          },
        }
      : undefined,
    pdfWorkerSrc: opts.pdfWorkerSrc,
    pdfCMapUrl: opts.pdfCMapUrl,
    ...browserSystemFonts(),
  }
}

/** System fonts via queryLocalFonts */
export function browserSystemFonts(): Pick<DesignerHost, 'listSystemFonts' | 'loadSystemFont'> {
  const query = localFonts()
  if (!query) return {}
  let all: Promise<LocalFontData[]> | null = null
  const load = () =>
    (all ??= query().then(
      (list) => {
        // The list is empty when permission was denied, so ask again next time
        if (!list.length) all = null
        return list
      },
      (e) => {
        all = null
        throw e
      },
    ))
  return {
    async listSystemFonts() {
      const list = await load()
      const map = new Map<string, SystemFont>()
      for (const f of list) if (!map.has(f.family)) map.set(f.family, { family: f.family })
      return [...map.values()].sort((a, b) => a.family.localeCompare(b.family))
    },
    async loadSystemFont(family, bold) {
      const faces = (await load()).filter((f) => f.family === family)
      const face = pickFace(
        faces.map((f) => ({ ...f, italic: /italic|oblique/i.test(f.style) })),
        bold,
      )
      if (!face) return null
      const bytes = new Uint8Array(await (await face.blob()).arrayBuffer())
      return extractFont(bytes, face.postscriptName)
    },
  }
}
