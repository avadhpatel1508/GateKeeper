import { useEffect, useRef, useState } from 'react'
import {
  ArrowDownWideNarrow, BookOpen, ChevronDown, ChevronRight, FileText, LayoutGrid,
  List, LogIn, LogOut, Menu, NotebookPen, Paperclip, Plus, Search, Star, Tag, Trash2, X,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { ApiError, notesApi } from './api'
import type { Note, NoteDraft, Session } from './api'
import { demoApi } from './demo'
import { AccountDialog, NoteDialog, NoteViewDialog, messageOf } from './Dialogs'

type View = 'all' | 'favorites' | 'attachments' | 'trash' | `tag:${string}`
type Sort = 'updated' | 'created' | 'title'
type NotePanel = { mode: 'view' | 'edit'; note: Note } | { mode: 'create' }

const navItems: { id: View; label: string; icon: LucideIcon }[] = [
  { id: 'all', label: 'All notes', icon: NotebookPen },
  { id: 'favorites', label: 'Favorites', icon: Star },
  { id: 'attachments', label: 'Attachments', icon: Paperclip },
  { id: 'trash', label: 'Trash', icon: Trash2 },
]

const colors: Record<string, string> = { Work: 'sage', Personal: 'clay', Reading: 'blue', Ideas: 'gold', Planning: 'gold' }
const dateFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })
const searchShortcut = /Macintosh|Mac OS/.test(navigator.userAgent) ? '⌘ K' : 'Ctrl K'

function stored<T>(storage: Storage, key: string, fallback: T): T {
  try { return JSON.parse(storage.getItem(key) ?? 'null') ?? fallback } catch { return fallback }
}

function store(storage: Storage, key: string, value: unknown) {
  try { storage.setItem(key, JSON.stringify(value)) } catch { /* The current view remains usable. */ }
}

function downloadFile(file: Blob, name: string) {
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

function NoteCard({ note, favorite, open, toggle }: {
  note: Note
  favorite: boolean
  open: () => void
  toggle?: () => void
}) {
  const color = colors[note.tags[0]] ?? 'sage'
  const preview = note.content.length > 140
    ? note.content.slice(0, 140).replace(/\s+\S*$/, '') + '…'
    : note.content
  const changed = new Date(note.deletedAt || note.updatedAt || note.createdAt)
  return (
    <article className="note-card">
      <div className="card-top">
        <span className={'note-icon ' + color}><FileText size={20} strokeWidth={1.65} aria-hidden="true" /></span>
        {toggle && (
          <button className={'icon-button star-button' + (favorite ? ' starred' : '')} aria-pressed={favorite}
            aria-label={'Favorite ' + note.title} onClick={toggle}>
            <Star size={18} strokeWidth={1.7} />
          </button>
        )}
      </div>
      <div className="card-copy">
        <h3>{note.title}</h3>
        <p>{preview}</p>
      </div>
      <div className="card-foot">
        <div className="card-tags">
          {note.tags.slice(0, 2).map((tag) => <span className={'note-tag ' + (colors[tag] ?? 'plain')} key={tag}>{tag}</span>)}
          {note.pdfFileName && <span className="note-tag plain" title={note.pdfFileName}><Paperclip size={12} /> PDF</span>}
        </div>
        {!Number.isNaN(changed.getTime()) && <time dateTime={changed.toISOString()}>{dateFormat.format(changed)}</time>}
      </div>
      <button className="card-hit" aria-label={'Open ' + note.title} onClick={open} />
    </article>
  )
}

export default function App() {
  const [session, setSession] = useState(() => stored<Session | null>(sessionStorage, 'gatekeeper:session', null))
  const [notes, setNotes] = useState<Note[]>([])
  const [trash, setTrash] = useState<Note[]>([])
  const [view, setView] = useState<View>('all')
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<Sort>('updated')
  const [layout, setLayout] = useState<'grid' | 'list'>(() => stored(localStorage, 'gatekeeper:layout', 'grid'))
  const [starred, setStarred] = useState(() => stored<Record<string, string[]>>(localStorage, 'gatekeeper:stars', { demo: ['demo-0'] }))
  const [notePanel, setNotePanel] = useState<NotePanel | null>(null)
  const [accountOpen, setAccountOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [load, setLoad] = useState({ pending: true, error: '' })
  const [reload, setReload] = useState(0)
  const [notice, setNotice] = useState('')
  const search = useRef<HTMLInputElement>(null)
  const scope = session?.user.id ?? 'demo'
  const favorites = starred[scope] ?? []
  const tagCounts = new Map<string, number>()
  for (const note of notes) for (const tag of new Set(note.tags)) tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1)
  const tags = [...tagCounts].sort(([a], [b]) => a.localeCompare(b))
  const title = view.startsWith('tag:') ? view.slice(4) : navItems.find((item) => item.id === view)?.label ?? 'All notes'
  const term = query.trim().toLowerCase()
  const showingTrash = view === 'trash'
  const CollectionHeading = showingTrash ? 'h1' : 'h2'
  const visible = (showingTrash ? trash : notes).filter((note) => {
    if (view === 'favorites' && !favorites.includes(note._id)) return false
    if (view === 'attachments' && !note.pdfFileName) return false
    if (view.startsWith('tag:') && !note.tags.includes(view.slice(4))) return false
    return !term || [note.title, note.content, ...note.tags].some((value) => value.toLowerCase().includes(term))
  }).sort((a, b) => {
    if (sort === 'title') return a.title.localeCompare(b.title)
    if (sort === 'created') return Date.parse(b.createdAt) - Date.parse(a.createdAt)
    return Date.parse(b.deletedAt || b.updatedAt) - Date.parse(a.deletedAt || a.updatedAt)
  })

  useEffect(() => {
    let current = true
    const pending = showingTrash
      ? (session ? notesApi.listTrash(session.token) : demoApi.listTrash())
      : (session ? notesApi.list(session.token) : demoApi.list())
    pending.then((result) => {
      if (!current) return
      if (showingTrash) setTrash(result)
      else setNotes(result)
      setLoad({ pending: false, error: '' })
    }, (error: unknown) => {
      if (!current) return
      if (session && error instanceof ApiError && error.status === 401) {
        store(sessionStorage, 'gatekeeper:session', null)
        setSession(null)
        setNotes([])
        setTrash([])
        setView('all')
        setQuery('')
        setLoad({ pending: true, error: '' })
        setNotice('Your session expired. Sign in again to access your account.')
        return
      }
      setLoad({ pending: false, error: messageOf(error) })
    })
    return () => { current = false }
  }, [session, reload, showingTrash])

  useEffect(() => {
    document.documentElement.classList.add('m-enter-done')
    document.dispatchEvent(new Event('gatekeeper:workspace-ready'))
  }, [])

  useEffect(() => {
    function handleShortcut(event: KeyboardEvent) {
      if (document.querySelector('dialog[open]')) return
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        search.current?.focus()
      }
      if (event.key === 'Escape') setMenuOpen(false)
    }
    window.addEventListener('keydown', handleShortcut)
    return () => window.removeEventListener('keydown', handleShortcut)
  }, [])

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 4200)
    return () => clearTimeout(timer)
  }, [notice])

  function chooseView(next: View) {
    if ((next === 'trash') !== showingTrash) setLoad({ pending: true, error: '' })
    setView(next)
    setQuery('')
    setMenuOpen(false)
  }

  function switchAccount(next: Session | null) {
    store(sessionStorage, 'gatekeeper:session', next)
    setSession(next)
    setNotes([])
    setTrash([])
    setLoad({ pending: true, error: '' })
    setNotePanel(null)
    setAccountOpen(false)
    chooseView('all')
    setNotice(next ? 'Signed in to GateKeeper.' : 'Signed out. You’re in the local demo.')
  }

  function updateFavorites(ids: string[]) {
    const next = { ...starred, [scope]: ids }
    setStarred(next)
    store(localStorage, 'gatekeeper:stars', next)
  }

  function newNote() {
    setNotePanel({ mode: 'create' })
  }

  async function protect<T>(action: () => Promise<T>) {
    try {
      return await action()
    } catch (error) {
      if (session && error instanceof ApiError && error.status === 401) {
        switchAccount(null)
        setNotice('Your session expired. Sign in again to access your account.')
      }
      throw error
    }
  }

  async function saveNote(draft: NoteDraft, id?: string) {
    const note = await protect(() => session ? notesApi.save(session.token, draft, id) : demoApi.save(draft, id))
    setNotes((current) => [note, ...current.filter((item) => item._id !== note._id)])
    setNotePanel(id ? { mode: 'view', note } : null)
    if (!id) chooseView('all')
    setNotice(id ? 'Note updated.' : 'Note created.')
  }

  async function trashNote(id: string) {
    await protect(() => session ? notesApi.trash(session.token, id) : demoApi.trash(id))
    setNotes((current) => current.filter((note) => note._id !== id))
    setNotePanel(null)
    setNotice('Note moved to Trash.')
  }

  async function restoreNote(id: string) {
    const restored = await protect(() => session ? notesApi.restore(session.token, id) : demoApi.restore(id))
    setTrash((current) => current.filter((note) => note._id !== id))
    setNotes((current) => [restored, ...current.filter((note) => note._id !== id)])
    setNotePanel(null)
    setNotice('Note restored.')
  }

  async function deletePermanently(id: string) {
    await protect(() => session ? notesApi.deletePermanently(session.token, id) : demoApi.deletePermanently(id))
    setTrash((current) => current.filter((note) => note._id !== id))
    updateFavorites(favorites.filter((favoriteId) => favoriteId !== id))
    setNotePanel(null)
    setNotice('Note permanently deleted.')
  }

  function loadPdf(note: Note) {
    const trashed = Boolean(note.deletedAt)
    return protect(() => session ? notesApi.pdf(session.token, note._id, trashed) : demoApi.pdf(note._id, trashed))
  }

  async function getPdf(note: Note, file?: Blob) {
    downloadFile(file ?? await loadPdf(note), note.pdfFileName || 'note.pdf')
  }

  return (
    <div className="workspace">
      <a href="#main" className="skip-link">Skip to notes</a>
      {menuOpen && <button className="sidebar-overlay" aria-label="Close workspace menu" onClick={() => setMenuOpen(false)} />}
      <aside id="workspace-menu" className={'sidebar' + (menuOpen ? ' menu-open' : '')}>
        <div className="wordmark"><span className="mark"><BookOpen size={20} strokeWidth={2} /></span> GateKeeper</div>
        <nav aria-label="Workspace">
          <p className="nav-label">Workspace</p>
          {navItems.map(({ id, label, icon: Icon }) => (
            <button key={id} className={'nav-item' + (view === id ? ' current' : '')}
              aria-current={view === id ? 'page' : undefined} onClick={() => chooseView(id)}>
              <Icon size={18} strokeWidth={1.85} /> <span>{label}</span>
              {id === 'all' && <span className="nav-count">{notes.length}</span>}
            </button>
          ))}
        </nav>
        {tags.length > 0 && <nav aria-label="Note tags" className="sidebar-tags">
          <p className="nav-label"><Tag size={13} /> Tags</p>
          {tags.map(([tag, count]) => (
            <button key={tag} className={'nav-item tag-link' + (view === 'tag:' + tag ? ' current' : '')}
              aria-current={view === 'tag:' + tag ? 'page' : undefined} onClick={() => chooseView(`tag:${tag}`)}>
              <span className={'tag-dot ' + (colors[tag] ?? 'sage')} aria-hidden="true" />
              <span>{tag}</span><span className="nav-count">{count}</span>
            </button>
          ))}
        </nav>}
        <div className="sidebar-footer">
          <span className="avatar">{session?.user.name.slice(0, 1).toUpperCase() ?? 'G'}</span>
          <div className="workspace-id">
            <strong>{session?.user.name ?? 'Personal workspace'}</strong>
            <span>{session?.user.email ?? 'Local demo'}</span>
          </div>
        </div>
      </aside>

      <div className="workspace-body">
        <header className="topbar">
          <div className="breadcrumbs">
            <button className="icon-button menu-button" aria-label="Open workspace menu" aria-controls="workspace-menu" aria-expanded={menuOpen}
              onClick={() => setMenuOpen(true)}><Menu size={21} /></button>
            <span>Workspace</span><ChevronRight size={14} aria-hidden="true" /><strong>{view === 'all' ? 'Notes' : title}</strong>
          </div>
          <div className="header-actions">
            <div className="search">
              <label htmlFor="note-search"><Search size={17} strokeWidth={1.8} aria-hidden="true" /> Search</label>
              <input ref={search} id="note-search" type="search" aria-keyshortcuts="Control+K Meta+K" placeholder="Title or tag…" value={query}
                onChange={(event) => setQuery(event.target.value)} />
              {query ? <button className="clear-search" aria-label="Clear search" onClick={() => {
                setQuery('')
                search.current?.focus()
              }}><X size={15} /></button> : <kbd>{searchShortcut}</kbd>}
            </div>
            {session ? <button className="button secondary account-button" onClick={() => switchAccount(null)}>
              <LogOut size={16} /> <span>Sign out</span>
            </button> : <button className="button secondary account-button" onClick={() => setAccountOpen(true)}>
              <LogIn size={16} /> <span>Sign in</span>
            </button>}
          </div>
        </header>

        <main id="main" tabIndex={-1} className="main-content">
          <section className="hero" hidden={showingTrash} aria-labelledby="workspace-title" data-enter data-moment="letters-assemble">
            <img className="banner-image" src="/notebook-banner.jpg" alt="" width="1984" height="793" fetchPriority="high" />
            <div className="banner-tint" />
            <div className="hero-copy">
              <h1 id="workspace-title">Make a note.</h1>
              <p>Write, organize, and attach PDFs.</p>
              <button className="button banner-button" onClick={newNote} disabled={load.pending || !!load.error}><Plus size={18} /> New note</button>
            </div>
          </section>

          <section className={'collection' + (showingTrash ? ' trash-collection' : '')} aria-labelledby="collection-heading">
            <div className="collection-header">
              <div className="collection-heading">
                <CollectionHeading id="collection-heading">{title}</CollectionHeading>
                {!load.pending && !load.error && <span className="result-count">{visible.length} {visible.length === 1 ? 'note' : 'notes'}</span>}
              </div>
              <div className="collection-actions">
                <label className="sort">
                  <ArrowDownWideNarrow size={16} aria-hidden="true" />
                  <select aria-label="Sort notes" value={sort} onChange={(event) => setSort(event.target.value as Sort)}>
                    <option value="updated">{showingTrash ? 'Recently deleted' : 'Last edited'}</option>
                    <option value="created">Date created</option>
                    <option value="title">Title A–Z</option>
                  </select>
                  <ChevronDown size={14} aria-hidden="true" />
                </label>
                <div className="view-toggle" role="group" aria-label="Note layout">
                  {([['grid', LayoutGrid], ['list', List]] as const).map(([mode, Icon]) => (
                    <button key={mode} className="icon-button" aria-label={mode === 'grid' ? 'Grid view' : 'List view'}
                      aria-pressed={layout === mode} onClick={() => { setLayout(mode); store(localStorage, 'gatekeeper:layout', mode) }}>
                      <Icon size={16} strokeWidth={1.8} />
                    </button>
                  ))}
                </div>
              </div>
            </div>
            {load.pending ? <div className="empty-state" role="status"><NotebookPen size={30} /><p>{showingTrash ? 'Loading Trash…' : 'Loading notes…'}</p></div> :
              load.error ? <div className="empty-state" role="alert"><NotebookPen size={30} /><p>{load.error}</p>
                <button className="button secondary" onClick={() => { setLoad({ pending: true, error: '' }); setReload(reload + 1) }}>Try again</button>
              </div> : visible.length ? (
                <div className={'note-grid layout-' + layout}>
                  {visible.map((note) => <NoteCard key={note._id} note={note} favorite={favorites.includes(note._id)}
                    open={() => setNotePanel({ mode: 'view', note })} toggle={showingTrash ? undefined : () => updateFavorites(favorites.includes(note._id)
                      ? favorites.filter((id) => id !== note._id) : [...favorites, note._id])} />)}
                </div>
              ) : <div className="empty-state">
                {showingTrash ? <Trash2 size={30} strokeWidth={1.6} /> : <NotebookPen size={30} strokeWidth={1.6} />}
                <h3>{term ? 'No matching notes' : showingTrash ? 'Trash is empty' : view === 'favorites' ? 'No favorites yet' : view === 'attachments' ? 'No PDFs yet' : 'No notes here yet'}</h3>
                <p>{term ? 'Try a different title, tag, or keyword.' : showingTrash ? 'Notes you move to Trash appear here.' :
                  view === 'favorites' ? 'Star a note to find it here.' :
                  view === 'attachments' ? 'Notes with a PDF attachment appear here.' : 'Create a note to get started.'}</p>
                {term && <button className="button secondary" onClick={() => setQuery('')}>Clear search</button>}
              </div>}
          </section>
        </main>
      </div>
      {notePanel?.mode === 'view' && (
        <NoteViewDialog note={notePanel.note} close={() => setNotePanel(null)}
          edit={() => setNotePanel({ ...notePanel, mode: 'edit' })} loadPdf={loadPdf} download={getPdf}
          trash={trashNote} restore={restoreNote} deletePermanently={deletePermanently} />
      )}
      {notePanel && notePanel.mode !== 'view' && (
        <NoteDialog note={notePanel.mode === 'edit' ? notePanel.note : undefined}
          close={() => setNotePanel(notePanel.mode === 'edit' ? { ...notePanel, mode: 'view' } : null)}
          save={saveNote} remove={trashNote} download={getPdf} />
      )}
      {accountOpen && <AccountDialog close={() => setAccountOpen(false)} signedIn={switchAccount} />}
      <div className="toast-region" role="status" aria-live="polite">{notice && <div className="toast">{notice}</div>}</div>
    </div>
  )
}
