import type { Note, NoteDraft } from './api'

type DemoNote = Note & { attachment?: File }

const starterNotes = [
  {
    title: 'Studio planning',
    content: 'Revisit the workspace layout, clear the pinboard, and put together a short list of materials for the next round of prototypes.',
    tags: ['Work', 'Planning'],
  },
  {
    title: 'Ideas for a slow Sunday',
    content: 'Coffee before screens. Walk the long way to the market. Find something good to cook with whatever is in season.',
    tags: ['Personal'],
  },
  {
    title: 'Reading list',
    content: 'The Creative Act · A Pattern Language · A Field Guide to Getting Lost. Add a sentence about each one after finishing it.',
    tags: ['Reading'],
  },
  {
    title: 'Project kickoff',
    content: 'Collect open questions, confirm the first milestone, and share a short brief before the kickoff conversation.',
    tags: ['Work'],
  },
  {
    title: 'Kitchen experiments',
    content: 'Try the lemon olive oil cake, then compare the overnight focaccia dough with the same-day version.',
    tags: ['Personal', 'Ideas'],
  },
  {
    title: 'Small things to make',
    content: 'A risograph calendar, a shelf for the entryway, and a fold-out map for the neighborhood walk.',
    tags: ['Ideas'],
  },
].map((note, index): DemoNote => {
  const createdAt = new Date(Date.UTC(2026, 11, 10 - index, 12)).toISOString()
  return { ...note, _id: 'demo-' + index, createdAt, updatedAt: createdAt }
})

let database: Promise<IDBDatabase> | undefined

function openDatabase() {
  database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('gatekeeper-notebook', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('workspace')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(new Error('Could not open local demo storage.'))
  })
  return database
}

async function access<T>(read: (notes: DemoNote[]) => T, write?: (notes: DemoNote[]) => DemoNote[]) {
  const db = await openDatabase()
  return new Promise<T>((resolve, reject) => {
    const transaction = db.transaction('workspace', write ? 'readwrite' : 'readonly')
    const store = transaction.objectStore('workspace')
    const request = store.get('notes')
    let value: T
    request.onsuccess = () => {
      const notes = (request.result as DemoNote[] | undefined) ?? starterNotes
      try {
        value = read(notes)
        if (write) store.put(write(notes), 'notes')
      } catch (error) {
        reject(error)
        transaction.abort()
      }
    }
    transaction.oncomplete = () => resolve(value)
    transaction.onabort = () => reject(new Error('Could not update local demo storage.'))
  })
}

function metadata({ attachment, ...note }: DemoNote): Note {
  return { ...note, pdfFileName: attachment?.name }
}

function findDemoNote(notes: DemoNote[], id: string, trashed = false) {
  const note = notes.find((item) => item._id === id && Boolean(item.deletedAt) === trashed)
  if (!note) throw new Error('Note not found.')
  return note
}

function moveDemoNote(id: string, toTrash: boolean) {
  let updated: DemoNote
  return access((notes) => {
    const note = findDemoNote(notes, id, !toTrash)
    updated = { ...note, deletedAt: toTrash ? new Date().toISOString() : null }
    return metadata(updated)
  }, (notes) => notes.map((note) => note._id === id ? updated : note))
}

export const demoApi = {
  list: () => access((notes) => notes.filter((note) => !note.deletedAt).map(metadata)),
  listTrash: () => access((notes) => notes.filter((note) => note.deletedAt).map(metadata)),
  async save({ attachment, ...draft }: NoteDraft, id?: string) {
    const now = new Date().toISOString()
    let result: DemoNote
    return access(
      (notes) => {
        const previous = id ? findDemoNote(notes, id) : undefined
        result = {
          ...draft,
          _id: previous?._id ?? crypto.randomUUID(),
          createdAt: previous?.createdAt ?? now,
          updatedAt: now,
          attachment: attachment ?? previous?.attachment,
        }
        return metadata(result)
      },
      (notes) => [result, ...notes.filter((note) => note._id !== result._id)],
    )
  },
  async trash(id: string) {
    await moveDemoNote(id, true)
  },
  restore: (id: string) => moveDemoNote(id, false),
  deletePermanently: (id: string) => access((notes) => {
    findDemoNote(notes, id, true)
  }, (notes) => notes.filter((note) => note._id !== id)),
  async pdf(id: string, trashed = false) {
    const file = await access((notes) => findDemoNote(notes, id, trashed).attachment)
    if (!file) throw new Error('This note has no PDF.')
    return file
  },
}
