const assert = require('node:assert/strict');
const { once } = require('node:events');
const { after, before, test } = require('node:test');
const jwt = require('jsonwebtoken');

const userId = '507f1f77bcf86cd799439011';
const noteId = '507f1f77bcf86cd799439012';
const secret = 'regression-test-only-secret';
const token = jwt.sign({ id: userId, email: 'owner@example.com', role: 'user' }, secret);
const servers = [];
const cache = new Map();

function replaceModule(path, exports) {
  const filename = require.resolve(path);
  require.cache[filename] = { id: filename, filename, exports, loaded: true };
}

function deferred() {
  let resolve;
  const promise = new Promise((finish) => { resolve = finish; });
  return { promise, resolve };
}

async function listen(app) {
  const server = app.listen(0, '127.0.0.1');
  servers.push(server);
  await once(server, 'listening');
  return 'http://127.0.0.1:' + server.address().port;
}

function request(baseUrl, route, options = {}) {
  const { method = 'GET', body, authenticated = true, bearerToken = token } = options;
  const headers = {};
  if (authenticated) headers.authorization = 'Bearer ' + bearerToken;
  if (body) headers['content-type'] = 'application/json';
  return fetch(baseUrl + route, { method, headers, body: body && JSON.stringify(body) });
}

let gatewayUrl;
let authUrl;
let notesUrl;
let User;
let Note;

before(async () => {
  process.env.JWT_SECRET = secret;
  const logger = { info() {}, warn() {}, error() {}, http() {} };
  replaceModule('../src/config/logger', logger);
  replaceModule('../authService/src/config/logger', logger);
  replaceModule('../noteService/src/config/logger', logger);
  replaceModule('../src/config/redis', {
    // These operations model the atomic Redis transitions for the HTTP tests.
    async eval(script, { keys: [key], arguments: args }) {
      if (args.length === 2) {
        assert.match(script, /if value then return value end/);
        if (!cache.has(key)) cache.set(key, args[0]);
        return cache.get(key);
      }
      assert.match(script, /~= ARGV\[1\] then return 0 end/);
      if (cache.get(key) !== args[0]) return 0;
      cache.set(key, args[1]);
      return 1;
    },
    async del(key) { cache.delete(key); },
    async set() { return 'OK'; },
  });

  User = require('../authService/src/models/User');
  Note = require('../noteService/src/models/Note');
  authUrl = await listen(require('../authService/src/app'));
  notesUrl = await listen(require('../noteService/src/app'));
  process.env.AUTH_SERVICE_URL = authUrl;
  process.env.NOTES_SERVICE_URL = notesUrl;
  gatewayUrl = await listen(require('../src/app'));
});

after(async () => {
  await Promise.all(servers.map((server) => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  })));
});

test('the gateway forwards Bearer authentication to the auth service', async () => {
  const response = await request(gatewayUrl, '/api/auth/profile');
  assert.equal(response.status, 200);
  assert.equal((await response.json()).user.id, userId);
});

test('both downstream services require a bearer token', async () => {
  const profile = await request(authUrl, '/api/auth/profile', { authenticated: false });
  const notes = await request(notesUrl, '/api/notes', { authenticated: false });
  assert.equal(profile.status, 401);
  assert.equal(notes.status, 401);
  await Promise.all([profile.json(), notes.json()]);
});

test('registration maps a duplicate insert to 409 and reports validation fields', async (t) => {
  const duplicate = Object.assign(new Error('duplicate email'), { code: 11000 });
  t.mock.method(User, 'findOne', async () => null);
  const create = t.mock.method(User, 'create', async () => { throw duplicate; });
  const body = { name: 'Example User', email: 'owner@example.com', password: 'test-password' };
  const rejected = await request(gatewayUrl, '/api/auth/register', {
    method: 'POST', body: { ...body, role: 'admin' }, authenticated: false,
  });
  assert.equal(rejected.status, 400);
  assert.equal((await rejected.json()).errors[0].field, 'role');
  assert.equal(create.mock.callCount(), 0);
  const conflict = await request(gatewayUrl, '/api/auth/register', {
    method: 'POST', body, authenticated: false,
  });
  assert.equal(conflict.status, 409);
  assert.match((await conflict.json()).error, /already exists/);
});

test('note edits save without a PDF, and PDF replacements reach the download route', async (t) => {
  const ownerId = new Note.base.Types.ObjectId(userId);
  const note = { _id: noteId, user: ownerId, async save() {} };
  const save = t.mock.method(note, 'save');
  t.mock.method(Note, 'findById', async () => note);
  const route = '/api/notes/' + noteId;
  const edited = await request(gatewayUrl, route, { method: 'PATCH', body: { title: 'Edited title' } });
  assert.equal(edited.status, 200);
  assert.equal((await edited.json()).data.title, 'Edited title');
  assert.equal(save.mock.callCount(), 1);
  assert.deepEqual(note.$where, { user: ownerId, deletedAt: null });

  const pdf = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(110_000, 1)]);
  const upload = await request(gatewayUrl, route, {
    method: 'PATCH', body: { pdf: pdf.toString('base64'), pdfFileName: 'meeting notes.pdf' },
  });
  assert.equal(upload.status, 200);
  await upload.json();
  assert.equal(save.mock.callCount(), 2);

  const download = await request(gatewayUrl, route + '/pdf');
  assert.equal(download.status, 200);
  assert.match(download.headers.get('content-type'), /^application\/pdf/);
  assert.match(download.headers.get('content-disposition'), /meeting notes\.pdf/);
  assert.deepEqual(Buffer.from(await download.arrayBuffer()), pdf);
});

test('malformed note IDs return 400', async () => {
  const response = await request(gatewayUrl, '/api/notes/invalid-id');
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error, 'Invalid note ID');
});

test('a read started before invalidation cannot reseed the list cache', async (t) => {
  cache.clear();
  const firstRead = deferred();
  const started = deferred();
  const newNote = { _id: noteId, user: userId, title: 'New note' };
  const find = t.mock.method(Note, 'find', () => ({
    sort() {
      if (find.mock.callCount() === 1) {
        started.resolve();
        return firstRead.promise;
      }
      return Promise.resolve([newNote]);
    },
  }));
  t.mock.method(Note, 'create', async () => newNote);
  const oldResponsePromise = request(gatewayUrl, '/api/notes');
  try {
    await Promise.race([started.promise, oldResponsePromise.then((response) => {
      assert.fail('The cache miss did not reach the note lookup. Status ' + response.status);
    })]);
    const write = await request(gatewayUrl, '/api/notes', {
      method: 'POST', body: { title: 'New note', content: 'Note content' },
    });
    assert.equal(write.status, 201);
    await write.json();
  } finally {
    firstRead.resolve([]);
  }
  const oldResponse = await oldResponsePromise;
  assert.equal((await oldResponse.json()).count, 0);
  assert.equal(cache.size, 0);

  const fresh = await request(gatewayUrl, '/api/notes');
  assert.deepEqual((await fresh.json()).data, [newNote]);
  const cached = await request(gatewayUrl, '/api/notes');
  assert.deepEqual((await cached.json()).data, [newNote]);
  assert.equal(find.mock.callCount(), 2);
});

test('Trash isolates deleted notes, restores cached notes, and removes attachments only on permanent deletion', async (t) => {
  cache.clear();
  const pdf = Buffer.from('%PDF-1.7\n');
  let stored = { _id: noteId, user: userId, title: 'Recoverable note', pdfData: pdf, pdfFileName: 'note.pdf' };
  const otherId = '507f1f77bcf86cd799439019';
  const otherToken = jwt.sign({ id: otherId, email: 'other@example.com', role: 'user' }, secret);
  const matches = (filter) => stored && (!filter._id || filter._id === stored._id) && filter.user === stored.user &&
    Boolean(stored.deletedAt) === (filter.deletedAt !== null);

  t.mock.method(Note, 'findById', async () => stored);
  t.mock.method(Note, 'find', (filter) => {
    let omitPdf = false;
    return {
      select(projection) {
        assert.equal(projection, '-pdfData');
        omitPdf = true;
        return this;
      },
      async sort() {
        if (!matches(filter)) return [];
        return [omitPdf ? { ...stored, pdfData: undefined } : stored];
      },
    };
  });
  t.mock.method(Note, 'updateOne', async (filter, update) => {
    if (!matches(filter)) return { matchedCount: 0 };
    Object.assign(stored, update.$set);
    return { matchedCount: 1 };
  });
  t.mock.method(Note, 'findOneAndUpdate', (filter, update) => ({
    async select() {
      if (!matches(filter)) return null;
      Object.assign(stored, update.$set);
      return { ...stored, pdfData: undefined };
    },
  }));
  t.mock.method(Note, 'deleteOne', async (filter) => {
    if (!matches(filter)) return { deletedCount: 0 };
    stored = null;
    return { deletedCount: 1 };
  });

  const activeRoute = '/api/notes/' + noteId;
  const trashRoute = '/api/notes/trash/' + noteId;
  async function call(route, status = 200, method = 'GET', options = {}) {
    const response = await request(gatewayUrl, route, { method, ...options });
    assert.equal(response.status, status, method + ' ' + route);
    return response;
  }

  assert.equal((await (await call('/api/notes')).json()).count, 1);
  await (await call(trashRoute, 404, 'DELETE')).json();
  await (await call(activeRoute, 200, 'DELETE')).json();
  assert.equal((await (await call('/api/notes')).json()).count, 0);
  await (await call(activeRoute, 404)).json();
  await (await call(activeRoute + '/pdf', 404)).json();
  await (await call(activeRoute, 404, 'PATCH', { body: { title: 'Edited' } })).json();

  const list = await (await call('/api/notes/trash')).json();
  assert.equal(list.count, 1);
  assert.ok(list.data[0].deletedAt);
  assert.equal(list.data[0].pdfFileName, 'note.pdf');
  assert.equal(list.data[0].pdfData, undefined);
  assert.deepEqual(Buffer.from(await (await call(trashRoute + '/pdf')).arrayBuffer()), pdf);

  assert.equal((await (await call('/api/notes/trash', 200, 'GET', { bearerToken: otherToken })).json()).count, 0);
  await (await call(trashRoute + '/restore', 403, 'POST', { bearerToken: otherToken })).json();

  const restored = await (await call(trashRoute + '/restore', 200, 'POST')).json();
  assert.equal(restored.data._id, noteId);
  assert.equal(restored.data.deletedAt, null);
  assert.equal((await (await call('/api/notes')).json()).count, 1);
  assert.equal((await (await call('/api/notes/trash')).json()).count, 0);
  assert.deepEqual(Buffer.from(await (await call(activeRoute + '/pdf')).arrayBuffer()), pdf);

  await (await call(activeRoute, 200, 'DELETE')).json();
  await (await call(trashRoute, 200, 'DELETE')).json();
  await (await call(trashRoute + '/restore', 404, 'POST')).json();
  assert.equal((await (await call('/api/notes/trash')).json()).count, 0);
  assert.equal(stored, null);
});
