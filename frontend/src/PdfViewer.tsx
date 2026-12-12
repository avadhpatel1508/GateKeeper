import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Minus, Plus } from 'lucide-react'
import { getDocument, GlobalWorkerOptions, PasswordException } from 'pdfjs-dist'
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import rendererUrl from 'pdfjs-dist/build/pdf.renderer.min.mjs?url'

GlobalWorkerOptions.workerSrc = workerUrl
GlobalWorkerOptions.rendererSrc = rendererUrl

const assetBase = new URL(import.meta.env.BASE_URL + 'assets/pdfjs/', window.location.href).href
const MAX_CANVAS_EDGE = 4096
const ZOOM_STEP = 25
const MIN_ZOOM = 75
const MAX_ZOOM = 200

export default function PdfViewer({ file, fitPage }: { file: Blob; fitPage: boolean }) {
  const [pdf, setPdf] = useState<PDFDocumentProxy>()
  const [problem, setProblem] = useState('')
  const [pageProblem, setPageProblem] = useState('')
  const [page, setPage] = useState(1)
  const [zoom, setZoom] = useState(100)
  const [{ width, height }, setSize] = useState({ width: 0, height: 0 })
  const [rendering, setRendering] = useState(true)
  const stage = useRef<HTMLDivElement>(null)
  const pageLayer = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let active = true
    let task: PDFDocumentLoadingTask | undefined
    async function load() {
      try {
        const data = new Uint8Array(await file.arrayBuffer())
        if (!active) return
        task = getDocument({
          data,
          cMapUrl: assetBase + 'cmaps/',
          iccUrl: assetBase + 'iccs/',
          standardFontDataUrl: assetBase + 'standard_fonts/',
          wasmUrl: assetBase + 'wasm/',
        })
        const loaded = await task.promise
        if (active) setPdf(loaded)
      } catch (error) {
        if (active) setProblem(error instanceof PasswordException
          ? 'This PDF is password protected. Download it to open it with your password.'
          : 'Could not preview this PDF. You can still download it.')
      }
    }
    void load()
    return () => {
      active = false
      void task?.destroy().catch(() => undefined)
    }
  }, [file])

  useEffect(() => {
    const element = stage.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      setSize({ width: Math.floor(width), height: Math.floor(height) })
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const layer = pageLayer.current
    if (!pdf || !layer || width < 1 || height < 1) return
    let active = true
    let task: RenderTask | undefined
    setRendering(true)
    setPageProblem('')
    async function render(documentPdf: PDFDocumentProxy, target: HTMLDivElement) {
      const pageCanvas = document.createElement('canvas')
      try {
        const pdfPage = await documentPdf.getPage(page)
        if (!active) return
        const original = pdfPage.getViewport({ scale: 1 })
        const fit = Math.min(width / original.width, (fitPage ? height : MAX_CANVAS_EDGE) / original.height)
        const viewport = pdfPage.getViewport({ scale: fit * zoom / 100 })
        const resolution = Math.min(window.devicePixelRatio || 1, 2,
          MAX_CANVAS_EDGE / Math.max(viewport.width, viewport.height))
        pageCanvas.width = Math.max(1, Math.floor(viewport.width * resolution))
        pageCanvas.height = Math.max(1, Math.floor(viewport.height * resolution))
        pageCanvas.style.width = viewport.width + 'px'
        pageCanvas.style.height = viewport.height + 'px'
        pageCanvas.setAttribute('role', 'img')
        pageCanvas.setAttribute('aria-label', 'PDF page ' + page + ' of ' + documentPdf.numPages)
        task = pdfPage.render({ canvas: pageCanvas, viewport, transform: [resolution, 0, 0, resolution, 0, 0] })
        await task.promise
        if (active) target.replaceChildren(pageCanvas)
      } catch {
        if (active) {
          target.replaceChildren()
          setPageProblem('Could not display this page.')
        }
      } finally {
        if (active) setRendering(false)
      }
    }
    void render(pdf, layer)
    return () => {
      active = false
      task?.cancel()
    }
  }, [fitPage, height, page, pdf, width, zoom])

  function changePage(next: number) {
    stage.current?.scrollTo({ top: 0, left: 0 })
    setPage(next)
  }

  return (
    <div className="pdf-viewer">
      {pdf && (
        <div className="pdf-controls">
          <div className="pdf-control-group" role="group" aria-label="PDF pages">
            <button type="button" className="icon-button" aria-label="Previous page" disabled={page === 1}
              onClick={() => changePage(page - 1)}><ChevronLeft size={19} /></button>
            <span role="status">Page {page} of {pdf.numPages}</span>
            <button type="button" className="icon-button" aria-label="Next page" disabled={page === pdf.numPages}
              onClick={() => changePage(page + 1)}><ChevronRight size={19} /></button>
          </div>
          <div className="pdf-control-group" role="group" aria-label="PDF zoom">
            <button type="button" className="icon-button" aria-label="Zoom out" disabled={zoom === MIN_ZOOM}
              onClick={() => setZoom(zoom - ZOOM_STEP)}><Minus size={17} /></button>
            <button type="button" className="text-button pdf-zoom-reset" aria-label={'Reset zoom, currently ' + zoom + '%'}
              onClick={() => setZoom(100)}>{zoom}%</button>
            <button type="button" className="icon-button" aria-label="Zoom in" disabled={zoom === MAX_ZOOM}
              onClick={() => setZoom(zoom + ZOOM_STEP)}><Plus size={17} /></button>
          </div>
        </div>
      )}
      <div ref={stage} className="pdf-stage" role="region" aria-label="PDF page preview" tabIndex={0}
        aria-busy={rendering && !problem}>
        <div ref={pageLayer} className="pdf-page-layer" hidden={rendering || Boolean(problem || pageProblem)} />
        {problem || pageProblem ? <p className="form-error" role="alert">{problem || pageProblem}</p>
          : rendering && <p className="pdf-status" role="status">{pdf ? 'Rendering page…' : 'Opening PDF…'}</p>}
      </div>
    </div>
  )
}
