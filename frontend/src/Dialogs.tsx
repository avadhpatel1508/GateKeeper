import { useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { ArrowRight, FileText, LoaderCircle, Paperclip, Trash2, X } from 'lucide-react'
import { accountApi } from './api'
import type { Note, NoteDraft, Session } from './api'

export function messageOf(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.'
}

export function Dialog({ title, children, close, busy = false }: {
  title: string
  children: ReactNode
  close: () => void
  busy?: boolean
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
    <dialog ref={ref} aria-labelledby="dialog-heading" onCancel={(event) => {
      event.preventDefault()
      if (!busy) close()
    }}>
      <div className="dialog-inner">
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
    <Dialog title={confirmDelete ? 'Delete note?' : note ? 'Edit note' : 'New note'} close={close} busy={busy}>
      {confirmDelete && note ? (
        <div className="dialog-form">
          <p className="dialog-description">“{note.title}” and its attachment will be permanently deleted.</p>
          {problem && <p className="form-error" role="alert">{problem}</p>}
          <div className="dialog-actions">
            <button className="button secondary" disabled={busy} onClick={() => setConfirmDelete(false)}>Keep note</button>
            <button className="button danger" disabled={busy} onClick={() => void run(() => remove(note._id))}>Delete note</button>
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
            {note && <button type="button" className="icon-button delete-button" aria-label="Delete note" disabled={busy}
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
