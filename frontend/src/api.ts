export interface Account {
  id: string
  name: string
  email: string
}

export interface Session {
  token: string
  user: Account
}

export interface Note {
  _id: string
  title: string
  content: string
  tags: string[]
  pdfFileName?: string | null
  deletedAt?: string | null
  createdAt: string
  updatedAt: string
}

export interface NoteDraft {
  title: string
  content: string
  tags: string[]
  attachment?: File
}

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message)
  }
}

async function request(path: string, options: RequestInit = {}, token?: string) {
  const headers = new Headers(options.headers)
  if (options.body) headers.set('Content-Type', 'application/json')
  if (token) headers.set('Authorization', 'Bearer ' + token)
  const isNotesRequest = path === '/notes' || path.startsWith('/notes/')
  // Let the hosted gateway finish waiting for a cold Notes service.
  const signal = AbortSignal.timeout(import.meta.env.PROD && isNotesRequest ? 90_000 : 15_000)
  let response: Response
  try {
    response = await fetch('/api' + path, { ...options, headers, signal })
  } catch {
    const message = signal.aborted && isNotesRequest
      ? 'The Notes service took too long to respond. Try again.'
      : 'Could not reach GateKeeper. Check that the gateway is running and try again.'
    throw new ApiError(0, message)
  }
  if (response.ok) return response

  const problem = await response.json().catch(() => null) as null | {
    error?: string
    message?: string
    errors?: { field: string; message: string }[]
  }
  const validationMessage = problem?.errors?.map(({ message }) => message).join(' ')
  throw new ApiError(
    response.status,
    validationMessage || problem?.error || problem?.message ||
      (response.status >= 500 ? 'GateKeeper is temporarily unavailable.' : 'The request could not be completed.'),
  )
}

function encodePdf(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',', 2)[1])
    reader.onerror = () => reject(new Error('Could not read the PDF. Choose the file again.'))
    reader.readAsDataURL(file)
  })
}

export const accountApi = {
  async authenticate(mode: 'login' | 'register', details: { name?: string; email: string; password: string }): Promise<Session> {
    const response = await request('/auth/' + mode, { method: 'POST', body: JSON.stringify(details) })
    const { user, token } = await response.json() as Session
    return { user, token }
  },
}

function normalizeNote(note: Note): Note {
  return { ...note, tags: Array.isArray(note.tags) ? note.tags : [] }
}

async function fetchNotes(path: string, token: string): Promise<Note[]> {
  const response = await request(path, {}, token)
  const { data } = await response.json() as { data: Note[] }
  return data.map(normalizeNote)
}

export const notesApi = {
  list: (token: string) => fetchNotes('/notes', token),
  listTrash: (token: string) => fetchNotes('/notes/trash', token),
  async save(token: string, { attachment, ...draft }: NoteDraft, id?: string): Promise<Note> {
    const pdf = attachment ? { pdf: await encodePdf(attachment), pdfFileName: attachment.name } : {}
    const response = await request(id ? '/notes/' + encodeURIComponent(id) : '/notes', {
      method: id ? 'PATCH' : 'POST',
      body: JSON.stringify({ ...draft, ...pdf }),
    }, token)
    return normalizeNote((await response.json()).data)
  },
  async trash(token: string, id: string) {
    await request('/notes/' + encodeURIComponent(id), { method: 'DELETE' }, token)
  },
  async restore(token: string, id: string): Promise<Note> {
    const response = await request('/notes/trash/' + encodeURIComponent(id) + '/restore', { method: 'POST' }, token)
    return normalizeNote((await response.json()).data)
  },
  async deletePermanently(token: string, id: string) {
    await request('/notes/trash/' + encodeURIComponent(id), { method: 'DELETE' }, token)
  },
  async pdf(token: string, id: string, trashed = false) {
    const prefix = trashed ? '/notes/trash/' : '/notes/'
    const response = await request(prefix + encodeURIComponent(id) + '/pdf', {}, token)
    return response.blob()
  },
}
