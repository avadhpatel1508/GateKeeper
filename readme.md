# GateKeeper

GateKeeper is a full-stack notes workspace. A React and TypeScript frontend connects to an Express API gateway that routes requests to separate Auth and Notes services. MongoDB stores accounts, notes, and PDF attachments. Redis handles rate limiting and caches each user's active notes list.

[Open the live app](https://gatekeeper-avadh.vercel.app/)

## Features

- Create, edit, search, and tag notes. Mark favorites and switch between grid and list views.
- Attach a PDF up to 8 MiB, read it in the browser with zoom and full-screen controls, or download it.
- Move notes to Trash, preview their PDFs, restore them, or permanently delete them.
- Try the workspace in demo mode with browser-local storage, or sign in to access notes saved to your account. Demo notes stay in the browser where they were created.
- Authenticate with a bearer JWT issued by the Auth service. The gateway and downstream services verify tokens on protected routes.
- Rate-limit requests in Redis to 1,500 per hour per authenticated user or anonymous IP. Cache each active notes list for 300 seconds and invalidate it on create, edit, trash, or restore.

## Architecture

```mermaid
flowchart LR
    UI["React + TypeScript"] -->|"/api/*"| Gateway["Express API gateway"]
    Gateway --> Auth["Auth service"]
    Gateway --> Notes["Notes service"]
    Gateway --> Redis["Redis"]
    Auth --> Mongo["MongoDB"]
    Notes --> Mongo
```

| Directory | Role |
| --- | --- |
| [`frontend/`](frontend/) | Vite frontend, demo storage, and PDF viewer |
| [`Gateway/`](Gateway/) | API routing, JWT validation, rate limiting, and caching |
| [`Gateway/authService/`](Gateway/authService/) | Registration, login, password hashing, and profiles |
| [`Gateway/noteService/`](Gateway/noteService/) | User-scoped notes, PDF attachments, and Trash |

## Run locally

Use Node.js 22.13 or newer and npm. For signed-in mode, run MongoDB and Redis locally or use MongoDB Atlas and Redis Cloud.

### Demo mode

From the repository root, run the commands below and open [localhost:5173](http://localhost:5173).

```sh
npm ci --prefix frontend
npm run dev --prefix frontend
```

### Signed-in mode

1. Install the backend dependencies from the repository root.

   ```sh
   npm ci --prefix Gateway
   npm ci --prefix Gateway/authService
   npm ci --prefix Gateway/noteService
   ```

2. Create the backend environment files. Generate one long random `JWT_SECRET` and use the same value in all three files.

   | File | Local configuration |
   | --- | --- |
   | `Gateway/.env` | Copy [`Gateway/.env.example`](Gateway/.env.example) and set `JWT_SECRET`. Defaults point to Auth on port `5001`, Notes on port `5002`, and Redis at `redis://127.0.0.1:6379`. |
   | `Gateway/authService/.env` | Set `PORT=5001`, `MONGO_URI=mongodb://127.0.0.1:27017/gatekeeper-auth`, and `JWT_SECRET`. |
   | `Gateway/noteService/.env` | Set `PORT=5002`, `MONGO_URI=mongodb://127.0.0.1:27017/gatekeeper-notes`, and `JWT_SECRET`. |

   For MongoDB Atlas, use the Atlas connection strings in the Auth and Notes files. For Redis Cloud, set the provider's full connection URL as `REDIS_URL` in the Gateway file. Enter the URL by itself and preserve its `redis://` or `rediss://` scheme.

3. Start each backend service in its own terminal. Run each row from the repository root.

   | Terminal | Commands |
   | --- | --- |
   | Auth | `cd Gateway/authService`, then `npm start` |
   | Notes | `cd Gateway/noteService`, then `npm start` |
   | Gateway | `cd Gateway`, then `node src/server.js` |

4. Start the frontend as shown above, then choose **Create an account** or **Sign in**. Vite proxies `/api` to `http://localhost:3000`. If you change the gateway port, set `GATEWAY_URL` in `frontend/.env.local` and restart Vite.

Verify the backend at the [Gateway](http://localhost:3000/health), [Auth](http://localhost:5001/health), and [Notes](http://localhost:5002/health) health endpoints.

## Deploy to Vercel and Render

1. On Render, create three Node web services from this repository using the settings below. For each service, use `npm ci` as the build command, `node src/server.js` as the start command, and `/health` as the health check path. Set `NODE_VERSION=22.14.0` and `NODE_ENV=production`. Render supplies `PORT`.

   | Service | Root directory | Environment variables |
   | --- | --- | --- |
   | Auth | `Gateway/authService` | `MONGO_URI`, `JWT_SECRET` |
   | Notes | `Gateway/noteService` | `MONGO_URI`, `JWT_SECRET` |
   | Gateway | `Gateway` | `AUTH_SERVICE_URL`, `NOTES_SERVICE_URL`, `REDIS_URL`, `JWT_SECRET` |

2. Deploy Auth and Notes first. Set their Render HTTPS origins as `AUTH_SERVICE_URL` and `NOTES_SERVICE_URL` on the gateway. Use the same JWT secret on all three services.
3. On Vercel, set the root directory to `frontend` and select Node.js 22.x. Set `GATEWAY_URL` to the Render gateway's HTTPS origin without an `/api` suffix. The [Vercel configuration](frontend/vercel.ts) builds the Vite app and rewrites `/api/*` to the gateway. Apply the variable to each environment you deploy.
4. Check the gateway's `/health` endpoint. Open the frontend and verify sign-in, note creation, and PDF preview.

On Render Free, the first backend request after inactivity can take about a minute. If a request returns Bad Gateway or times out, check the gateway and relevant service at `/health`, then retry once they respond. [Render Free service behavior](https://render.com/docs/free#spinning-down-on-idle)

## Gateway API

Send `Authorization: Bearer <token>` with profile and notes requests. Registration and login return a token and a user profile.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `POST` | `/api/auth/register` | Create an account |
| `POST` | `/api/auth/login` | Sign in |
| `GET` | `/api/auth/profile` | Retrieve the signed-in user's profile |
| `GET` | `/api/notes` | List active notes |
| `POST` | `/api/notes` | Create a note |
| `GET` | `/api/notes/:id` | Retrieve a note |
| `PATCH` | `/api/notes/:id` | Update a note |
| `DELETE` | `/api/notes/:id` | Move a note to Trash |
| `GET` | `/api/notes/:id/pdf` | Retrieve a note's PDF |
| `GET` | `/api/notes/trash` | List trashed notes |
| `GET` | `/api/notes/trash/:id/pdf` | Retrieve a trashed note's PDF |
| `POST` | `/api/notes/trash/:id/restore` | Restore a trashed note |
| `DELETE` | `/api/notes/trash/:id` | Permanently delete a trashed note |

For uploads, send a base64-encoded `pdf` and an optional `pdfFileName` in the note's JSON body. The API accepts up to 8 MiB of decoded PDF data and a 12 MiB JSON body.

## Development checks

From the repository root:

```sh
npm test --prefix Gateway
npm run build --prefix frontend
```

With Redis configured, run `node scripts/benchmark-latency.js` from `Gateway/` to compare a simulated backend call with a Redis cache hit.

If a local port is occupied, update the affected service's `PORT` and the corresponding upstream URL in `Gateway/.env`. For startup connection errors, check `MONGO_URI` or `REDIS_URL` in the affected service's environment.

## License

[MIT](LICENSE)
