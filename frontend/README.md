# GateKeeper frontend

A React and TypeScript workspace for GateKeeper notes. It opens in a local demo, so you can try search, tags, favorites, editing, and PDF attachments before starting the backend.

## Run locally

Use Node.js 22.13 or newer.

```sh
npm ci
npm run dev
```

Open [http://localhost:5173](http://localhost:5173). For real accounts, start the gateway, auth service, and notes service as described in the [repository setup guide](../readme.md), then choose **Sign in** or **Create an account**. The frontend's Vite proxy sends `/api` requests to `http://localhost:3000` by default. Set `GATEWAY_URL` in the frontend's `.env.local` to use a different gateway.

Demo notes and their attachments are saved to IndexedDB on the current browser. Demo notes do not migrate into signed-in accounts. Favorites and layout preferences are kept in the browser, with favorites scoped to the active account.

Open a note and select its PDF filename to preview it in the browser. Use **Full screen** to fill the display, the page and zoom controls to read it, or **Download PDF** to save a copy.

Move a note to **Trash** to remove it from your workspace. In Trash, you can preview the note and its PDF, restore it to your workspace, or permanently delete it. Trash works in the local demo and in signed-in accounts.

## Deploy to Vercel and Render

Push the version you want to deploy to GitHub. In Render, create three Node Web Services from this repository. Use the same region, choose `npm ci` as the build command, `node src/server.js` as the start command, and `/health` as the health check path. Render assigns `PORT`.

| Service | Root directory | Environment variables |
| --- | --- | --- |
| Auth | `Gateway/authService` | `MONGO_URI` for the auth database and `JWT_SECRET` |
| Notes | `Gateway/noteService` | `MONGO_URI` for the notes database and `JWT_SECRET` |
| Gateway | `Gateway` | `AUTH_SERVICE_URL`, `NOTES_SERVICE_URL`, `REDIS_URL`, and `JWT_SECRET` |

Set `NODE_VERSION=22.14.0` and `NODE_ENV=production` on all three services. Use the same `JWT_SECRET` across the backend. Deploy Auth and Notes first, then use their Render HTTPS origins as the gateway's service URLs. Set `REDIS_URL` to the connection URL supplied by Redis Cloud. Add the Auth and Notes services' [Render outbound IP ranges](https://render.com/docs/outbound-ip-addresses) to your MongoDB Atlas IP access list if needed.

Import the same repository into Vercel and set the root directory to `frontend`. Select Node.js 22.x. Set `GATEWAY_URL` for Production and any Preview environment you deploy, using the gateway's HTTPS origin without `/api`. The project's [Vercel configuration](vercel.ts) builds the Vite app and forwards browser requests under `/api` to that gateway. Configure database credentials and the JWT secret in Render.

Check `/health` on the gateway, then open the Vercel frontend and sign in. Try creating a note and opening a PDF. Free Render services can take about a minute to wake after going idle. Open the three services' `/health` URLs after inactivity if the first request times out. [Render free service behavior](https://render.com/docs/free#spinning-down-on-idle)

## Build and deploy

```sh
npm run build
npm run preview
```

The production build is written to `dist/`. Serve that directory over HTTP and route the same origin's `/api/*` requests to the GateKeeper gateway. The Vite development and preview servers configure that proxy automatically. PDF attachments are limited to 8 MiB.
