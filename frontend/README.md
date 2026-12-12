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

## Build and deploy

```sh
npm run build
npm run preview
```

The production build is written to `dist/`. Serve that directory over HTTP and route the same origin's `/api/*` requests to the GateKeeper gateway. The Vite development and preview servers configure that proxy automatically. PDF attachments are limited to 8 MiB.
