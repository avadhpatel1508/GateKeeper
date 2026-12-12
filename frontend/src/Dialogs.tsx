import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode, Ref } from 'react'
import { ArrowRight, ChevronLeft, Download, Eye, FileText, LoaderCircle, Maximize, Minimize, Paperclip, Pencil, RotateCcw, Trash2, X } from 'lucide-react'
import { accountApi } from './api'
import type { Note, NoteDraft, Session } from './api'

const PdfViewer = lazy(() => import('./PdfViewer').catch(() => ({
  default: () => <p className="form-error" role="alert">Could not load the PDF viewer. You can still download the attachment.</p>,
})))

export function messageOf(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.'
}

export function Dialog({ title, children, close, cancel, contentRef, busy = false, wide = false, expanded = false }: {
  title: string
  children: ReactNode
  close: () => void
  cancel?: () => void
  contentRef?: Ref<HTMLDivElement>
  busy?: boolean
  wide?: boolean
  expanded?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    const previous = document.activeElement
    dialog.showModal()
    dialog.querySelector<HTMLInputElement>('input:not([type=file])')?.focus()
    return () => {
      dialog.close()
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus()
    }
  }, [])

  return (
    <dialog ref={ref} className={wide ? (expanded ? 'pdf-dialog is-expanded' : 'pdf-dialog') : undefined}
      aria-labelledby="dialog-heading" onCancel={(event) => {
        event.preventDefault()
        if (!busy) (cancel ?? close)()
      }}>
      <div className="dialog-inner" ref={contentRef}>
        <div className="dialog-heading">
          <h2 id="dialog-heading">{title}</h2>
          <button type="button" className="icon-button" aria-label="Close dialog" onClick={close} disabled={busy}>
            <X size={19} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}

export function AccountDialog({ close, signedIn }: { close: () => void; signedIn: (session: Session) => void }) {
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const registering = mode === 'register'

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    const email = String(values.get('email')).trim()
    const password = String(values.get('password'))
    const name = String(values.get('name') ?? '').trim()
    setBusy(true)
    setProblem('')
    try {
      const session = await accountApi.authenticate(mode, { email, password, ...(registering ? { name } : {}) })
      signedIn(session)
    } catch (error) {
      setProblem(messageOf(error))
      setBusy(false)
    }
  }

  return (
    <Dialog title={registering ? 'Create an account' : 'Sign in to GateKeeper'} close={close} busy={busy}>
      <p className="dialog-description">Sign in to use the notes saved to your GateKeeper account.</p>
      <form className="dialog-form" onSubmit={submit}>
        {registering && <label>Name<input name="name" autoComplete="name" required minLength={2} maxLength={50} /></label>}
        <label>Email address<input name="email" type="email" autoComplete="email" required /></label>
        <label>Password<input name="password" type="password" autoComplete={registering ? 'new-password' : 'current-password'}
          required minLength={registering ? 6 : undefined} /></label>
        {problem && <p className="form-error" role="alert">{problem}</p>}
        <button type="submit" className="button primary" disabled={busy}>
          {registering ? 'Create account' : 'Sign in'}
          {busy ? <LoaderCircle className="spin" size={16} /> : <ArrowRight size={16} />}
        </button>
        <button type="button" className="text-button" disabled={busy} onClick={() => {
          setMode(registering ? 'login' : 'register')
          setProblem('')
        }}>{registering ? 'Already have an account? Sign in' : 'New to GateKeeper? Create an account'}</button>
      </form>
    </Dialog>
  )
}

const noteDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })

export function NoteViewDialog({ note, close, edit, loadPdf, download, trash, restore, deletePermanently }: {
  note: Note
  close: () => void
  edit: () => void
  loadPdf: (note: Note) => Promise<Blob>
  download: (note: Note, file?: Blob) => Promise<void>
  trash: (id: string) => Promise<void>
  restore: (id: string) => Promise<void>
  deletePermanently: (id: string) => Promise<void>
}) {
  const [previewOpen, setPreviewOpen] = useState(false)
  const [confirmRemoval, setConfirmRemoval] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const previewSurface = useRef<HTMLDivElement>(null)
  const wantsFullscreen = useRef(false)
  const [file, setFile] = useState<Blob>()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const previewButton = useRef<HTMLButtonElement>(null)
  const backButton = useRef<HTMLButtonElement>(null)
  const trashed = Boolean(note.deletedAt)
  const removeLabel = trashed ? 'Delete permanently' : 'Move to Trash'
  const timestamp = new Date(note.deletedAt || note.updatedAt || note.createdAt)

  useEffect(() => {
    if (previewOpen) backButton.current?.focus()
  }, [previewOpen])

  useEffect(() => {
    let wasNativeFullscreen = false

    function syncFullscreen() {
      const isNativeFullscreen = !!previewSurface.current && document.fullscreenElement === previewSurface.current
      if (wasNativeFullscreen && !isNativeFullscreen) {
        wantsFullscreen.current = false
        setExpanded(false)
      }
      wasNativeFullscreen = isNativeFullscreen
    }

    document.addEventListener('fullscreenchange', syncFullscreen)
    return () => {
      wantsFullscreen.current = false
      document.removeEventListener('fullscreenchange', syncFullscreen)
    }
  }, [])

  function exitFullscreen() {
    wantsFullscreen.current = false
    setExpanded(false)
    if (previewSurface.current && document.fullscreenElement === previewSurface.current) {
      void document.exitFullscreen().catch(() => undefined)
    }
  }

  function toggleFullscreen() {
    if (expanded) {
      exitFullscreen()
      return
    }

    wantsFullscreen.current = true
    setExpanded(true)
    const surface = previewSurface.current
    if (document.fullscreenEnabled && surface?.requestFullscreen) {
      void surface.requestFullscreen().then(() => {
        if (!wantsFullscreen.current && document.fullscreenElement === surface) return document.exitFullscreen()
      }).catch(() => { /* Keep the PDF expanded inside the app window. */ })
    }
  }

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setProblem('')
    try {
      await action()
    } catch (error) {
      setProblem(messageOf(error))
    } finally {
      setBusy(false)
    }
  }

  function useAttachment(shouldDownload = false) {
    return run(async () => {
      const attachment = file ?? await loadPdf(note)
      setFile(attachment)
      if (shouldDownload) await download(note, attachment)
    })
  }

  function askToRemove() {
    setProblem('')
    setConfirmRemoval(true)
  }

  function openPreview() {
    setPreviewOpen(true)
    setProblem('')
    if (!file) void useAttachment()
  }

  function backToNote() {
    exitFullscreen()
    setPreviewOpen(false)
    setProblem('')
    requestAnimationFrame(() => previewButton.current?.focus())
  }

  function closeNote() {
    exitFullscreen()
    close()
  }

  return (
    <Dialog title={confirmRemoval ? removeLabel + '?' : previewOpen ? note.pdfFileName || 'PDF preview' : note.title}
      close={closeNote} cancel={expanded ? exitFullscreen : closeNote} busy={busy && confirmRemoval}
      contentRef={previewSurface} wide={previewOpen} expanded={expanded}>
      {confirmRemoval ? (
        <div className="dialog-form">
          <p className="dialog-description">{trashed
            ? `“${note.title}” and its attachment will be permanently deleted.`
            : `“${note.title}” and its attachment will move to Trash. You can restore them later.`}</p>
          {problem && <p className="form-error" role="alert">{problem}</p>}
          <div className="dialog-actions">
            <button type="button" className="button secondary" autoFocus disabled={busy} onClick={() => {
              setConfirmRemoval(false)
              setProblem('')
            }}>Cancel</button>
            <button type="button" className="button danger" disabled={busy}
              onClick={() => void run(() => trashed ? deletePermanently(note._id) : trash(note._id))}>
              {removeLabel}
            </button>
          </div>
        </div>
      ) : previewOpen ? (
        <>
          <div className="pdf-dialog-actions">
            <button ref={backButton} type="button" className="button secondary" onClick={backToNote}>
              <ChevronLeft size={17} /> Back to note
            </button>
            <div className="pdf-dialog-options">
              <button type="button" className="button secondary" disabled={busy} onClick={() => void useAttachment(true)}>
                <Download size={16} /> Download PDF
              </button>
              <button type="button" className="button secondary" onClick={toggleFullscreen}>
                {expanded ? <Minimize size={16} /> : <Maximize size={16} />}
                {expanded ? 'Exit full screen' : 'Full screen'}
              </button>
            </div>
          </div>
          {file ? (
            <Suspense fallback={<p className="pdf-status" role="status">Opening PDF…</p>}>
              <PdfViewer file={file} fitPage={expanded} />
            </Suspense>
          ) : busy ? <p className="pdf-status" role="status">Loading attachment…</p> : (
            <button type="button" className="button secondary" onClick={() => void useAttachment()}>
              Retry preview
            </button>
          )}
          {problem && <p className="form-error" role="alert">{problem}</p>}
        </>
      ) : (
        <div className="note-reader">
          <div className="note-reader-toolbar">
            <div className="note-reader-meta">
              {!Number.isNaN(timestamp.getTime()) && (
                <time dateTime={timestamp.toISOString()}>{trashed ? 'Moved to Trash' : 'Last edited'} {noteDate.format(timestamp)}</time>
              )}
              {note.tags.length > 0 && (
                <ul className="note-reader-tags" aria-label="Tags">
                  {[...new Set(note.tags)].map((tag) => <li className="note-tag plain" key={tag}>{tag}</li>)}
                </ul>
              )}
            </div>
            <div className="note-reader-actions">
              {trashed ? (
                <button type="button" className="button secondary" disabled={busy} onClick={() => void run(() => restore(note._id))}>
                  <RotateCcw size={16} /> Restore note
                </button>
              ) : (
                <button type="button" className="button secondary" disabled={busy} onClick={edit}>
                  <Pencil size={16} /> Edit note
                </button>
              )}
              <button type="button" className="icon-button delete-button" aria-label={removeLabel}
                disabled={busy} onClick={askToRemove}><Trash2 size={17} /></button>
            </div>
          </div>
          <p className="note-reader-content">{note.content}</p>
          {note.pdfFileName && (
            <div className="note-reader-attachment-actions">
              <button ref={previewButton} type="button" className="button secondary note-reader-attachment"
                aria-label={'View PDF ' + note.pdfFileName} disabled={busy} onClick={openPreview}>
                <FileText size={17} />
                <span className="attachment-name" title={note.pdfFileName}>{note.pdfFileName}</span>
                <Eye size={17} />
              </button>
              <button type="button" className="icon-button" aria-label={'Download PDF ' + note.pdfFileName}
                disabled={busy} onClick={() => void useAttachment(true)}>
                {busy ? <LoaderCircle className="spin" size={16} /> : <Download size={17} />}
              </button>
            </div>
          )}
          {problem && <p className="form-error" role="alert">{problem}</p>}
        </div>
      )}
    </Dialog>
  )
}

export function NoteDialog({ note, close, save, remove, download }: {
  note?: Note
  close: () => void
  save: (draft: NoteDraft, id?: string) => Promise<void>
  remove: (id: string) => Promise<void>
  download: (note: Note) => Promise<void>
}) {
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [file, setFile] = useState<File>()
  const input = useRef<HTMLInputElement>(null)

  async function run(action: () => Promise<void>) {
    setProblem('')
    setBusy(true)
    try {
      await action()
    } catch (error) {
      setProblem(messageOf(error))
    } finally {
      setBusy(false)
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    const title = String(values.get('title')).trim()
    const content = String(values.get('content')).trim()
    const tags = [...new Set(String(values.get('tags')).split(',').map((tag) => tag.trim()).filter(Boolean))]
    if (title.length < 2 || content.length < 2) {
      setProblem('Enter at least two characters for both title and note.')
      return
    }
    void run(async () => {
      if (file && await file.slice(0, 5).text() !== '%PDF-') throw new Error('Choose a valid PDF file.')
      await save({ title, content, tags, attachment: file }, note?._id)
    })
  }

  return (
    <Dialog title={confirmDelete ? 'Move note to Trash?' : note ? 'Edit note' : 'New note'} close={close} busy={busy}>
      {confirmDelete && note ? (
        <div className="dialog-form">
          <p className="dialog-description">“{note.title}” and its attachment will move to Trash. You can restore them later.</p>
          {problem && <p className="form-error" role="alert">{problem}</p>}
          <div className="dialog-actions">
            <button className="button secondary" disabled={busy} onClick={() => setConfirmDelete(false)}>Keep note</button>
            <button className="button danger" disabled={busy} onClick={() => void run(() => remove(note._id))}>Move to Trash</button>
          </div>
        </div>
      ) : (
        <form className="dialog-form" onSubmit={submit}>
          <label>Title<input name="title" placeholder="Give it a title" defaultValue={note?.title}
            required minLength={2} maxLength={100} /></label>
          <label>Note<textarea name="content" placeholder="Write your note" defaultValue={note?.content}
            required minLength={2} rows={6} /></label>
          <label>Tags<input name="tags" placeholder="Ideas, planning" defaultValue={note?.tags.join(', ')} maxLength={300} />
            <span className="field-hint">Separate tags with commas.</span>
          </label>
          <input ref={input} type="file" accept=".pdf,application/pdf" hidden onChange={(event) => {
            const selected = event.target.files?.[0]
            event.target.value = ''
            if (!selected) return
            if (selected.size > 8 * 1024 * 1024) {
              setProblem('Choose a PDF no larger than 8 MiB.')
              return
            }
            setProblem('')
            setFile(selected)
          }} />
          <div className="attachment-row">
            <button type="button" className="button secondary" disabled={busy} onClick={() => input.current?.click()}>
              <Paperclip size={16} /> {file || note?.pdfFileName ? 'Replace PDF' : 'Attach PDF'}
            </button>
            {file && <span className="attachment-name" title={file.name}>{file.name}</span>}
            {file && <button type="button" className="icon-button" aria-label="Remove selected PDF" disabled={busy} onClick={() => setFile(undefined)}><X size={17} /></button>}
            {!file && note?.pdfFileName && (
              <button type="button" className="text-button attachment-name" disabled={busy} onClick={() => void run(() => download(note))}>
                <FileText size={15} /> {note.pdfFileName}
              </button>
            )}
          </div>
          {problem && <p className="form-error" role="alert">{problem}</p>}
          <div className="dialog-actions">
            {note && <button type="button" className="icon-button delete-button" aria-label="Move to Trash" disabled={busy}
              onClick={() => { setConfirmDelete(true); setProblem('') }}><Trash2 size={18} /></button>}
            <button type="button" className="button secondary" onClick={close} disabled={busy}>Cancel</button>
            <button type="submit" className="button primary" disabled={busy}>
              {busy && <LoaderCircle className="spin" size={16} />} Save note
            </button>
          </div>
        </form>
      )}
    </Dialog>
  )
}
