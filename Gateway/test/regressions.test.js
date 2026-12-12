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
  const { method = 'GET', body, authenticated = true } = options;
  const headers = {};
  if (authenticated) headers.authorization = 'Bearer ' + token;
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
  const note = { _id: noteId, user: userId, async save() {} };
  const save = t.mock.method(note, 'save');
  t.mock.method(Note, 'findById', async () => note);
  const route = '/api/notes/' + noteId;
  const edited = await request(gatewayUrl, route, { method: 'PATCH', body: { title: 'Edited title' } });
  assert.equal(edited.status, 200);
  assert.equal((await edited.json()).data.title, 'Edited title');
  assert.equal(save.mock.callCount(), 1);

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
