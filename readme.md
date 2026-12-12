# GateKeeper

GateKeeper is a backend-focused project built around an Express API gateway and two microservices for authentication and note management. It demonstrates a scalable service-oriented architecture where client requests flow through an API gateway featuring JWT authentication, Redis-based rate limiting, response caching with automatic invalidation, and request proxying before reaching the appropriate backend service.

## Features

- **API Gateway**: Centralized entry point with request routing, HTTP proxying, JWT validation, and Bearer token forwarding.
- **Redis Rate Limiting**: Request rate limiting (1500 requests/hour per user or IP) with rate limit headers (`X-RateLimit-Limit`, `X-RateLimit-Remaining`, `Retry-After`).
- **Redis Response Caching**: Automatic caching of user notes lists with a 300-second TTL and instant cache invalidation upon create, update, or delete actions.
- **Authentication Service**: User registration, login with bcrypt password hashing, input validation (`express-validator`), JWT token issuance, and authenticated user profile retrieval.
- **Notes Service**: Complete CRUD operations for user-isolated notes, request validation, and gateway-trusted user header integration.
- **Structured Logging & Error Handling**: Winston and Morgan logging across gateway and microservices, plus centralized error handling with custom `AppError` responses.
- **Latency Benchmarking**: Built-in benchmark script to measure Redis caching performance gains over backend round trips.

## Tech Stack

- **Backend Framework**: Node.js, Express
- **Authentication & Security**: JWT (`jsonwebtoken`), `bcrypt`, `helmet`, `express-validator`
- **Database**: MongoDB (Mongoose)
- **Caching & Throttling**: Redis (`redis` v4/v6 client)
- **Proxying & HTTP Client**: `http-proxy-middleware`, `axios`
- **Logging & Monitoring**: Winston, Morgan

## Project Structure

```text
GateKeeper/
├── Gateway/
│   ├── authService/
│   │   ├── src/
│   │   │   ├── config/
│   │   │   ├── controllers/
│   │   │   ├── middleware/
│   │   │   ├── models/
│   │   │   ├── routes/
│   │   │   ├── utils/
│   │   │   ├── validators/
│   │   │   ├── app.js
│   │   │   └── server.js
│   │   ├── package.json
│   │   ├── README.md
│   │   └── .env
│   ├── noteService/
│   │   ├── src/
│   │   │   ├── config/
│   │   │   ├── controllers/
│   │   │   ├── middleware/
│   │   │   ├── models/
│   │   │   ├── routes/
│   │   │   ├── utils/
│   │   │   ├── validators/
│   │   │   ├── app.js
│   │   │   └── server.js
│   │   ├── package.json
│   │   ├── README.md
│   │   └── .env
│   ├── scripts/
│   │   └── benchmark-latency.js
│   ├── src/
│   │   ├── config/
│   │   ├── middleware/
│   │   ├── routes/
│   │   ├── utils/
│   │   ├── app.js
│   │   └── server.js
│   ├── package.json
│   └── .env
├── LICENSE
└── readme.md
```

## Prerequisites

Before running the project, make sure you have:

- Node.js 20.19 or newer
- npm 9 or newer
- MongoDB running locally or a valid MongoDB Atlas connection string
- Redis running locally (port 6379) or a cloud-hosted Redis instance
- Git

## Environment Variables

Create a `.env` file in each service folder using the examples below.

### Gateway

Copy [Gateway/.env.example](Gateway/.env.example) to `Gateway/.env` and set `JWT_SECRET` to the same secret used by the auth and notes services.

For Redis Cloud, set `REDIS_URL` in `Gateway/.env` to the full connection URL from your provider, including the username and password. Paste the URL itself, without the `redis-cli -u` prefix. Use the scheme supplied by the provider (`redis://` or `rediss://`). Restart the gateway after changing it.

For local Redis, use `REDIS_URL=redis://127.0.0.1:6379`. The gateway also uses this address when `REDIS_URL` is absent. Keep credentials in the ignored `.env` file.

### Auth Service

File: `Gateway/authService/.env`

```env
PORT=5001
NODE_ENV=development
MONGO_URI=mongodb://127.0.0.1:27017/gatekeeper-auth
JWT_SECRET=change_this_to_a_long_random_secret
JWT_EXPIRES_IN=7d
LOG_LEVEL=info
```

### Notes Service

File: `Gateway/noteService/.env`

```env
PORT=5002
NODE_ENV=development
MONGO_URI=mongodb://127.0.0.1:27017/gatekeeper-notes
JWT_SECRET=change_this_to_a_long_random_secret
JWT_EXPIRES_IN=7d
LOG_LEVEL=info
```

> For MongoDB Atlas, set `MONGO_URI` in the auth and notes service environments. Use the same `JWT_SECRET` for all three services.

## Quick Start

### 1) Clone and install dependencies

```bash
git clone <your-repo-url>
cd GateKeeper

# Install Gateway dependencies
cd Gateway && npm install

# Install Auth Service dependencies
cd authService && npm install

# Install Notes Service dependencies
cd ../noteService && npm install
cd ..
```

### 2) Start the backend services

Open three terminal windows and start each service:

```bash
# Terminal 1 - API Gateway
cd Gateway
node src/server.js
```

```bash
# Terminal 2 - Auth Service
cd Gateway/authService
node src/server.js
```

```bash
# Terminal 3 - Notes Service
cd Gateway/noteService
node src/server.js
```

### 3) Open the services

- Gateway Base: http://localhost:3000
- Gateway Health: http://localhost:3000/health
- Gateway Docs: http://localhost:3000/docs
- Auth Service Health: http://localhost:5001/health
- Notes Service Health: http://localhost:5002/health

## API Overview

### Gateway endpoints

| Method | Endpoint | Description | Auth Required |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/register` | Register a new user and receive JWT | No |
| `POST` | `/api/auth/login` | Log in with credentials and receive JWT | No |
| `GET` | `/api/auth/profile` | Retrieve profile of authenticated user | Yes (`Bearer <token>`) |
| `GET` | `/api/notes` | Get active notes for the user (Redis-cached) | Yes (`Bearer <token>`) |
| `POST` | `/api/notes` | Create a new note (Invalidates cache) | Yes (`Bearer <token>`) |
| `GET` | `/api/notes/:id` | Get note by ID | Yes (`Bearer <token>`) |
| `GET` | `/api/notes/:id/pdf` | Download the note’s PDF | Yes (`Bearer <token>`) |
| `PATCH` | `/api/notes/:id` | Update note by ID (Invalidates cache) | Yes (`Bearer <token>`) |
| `DELETE` | `/api/notes/:id` | Move a note to Trash | Yes (`Bearer <token>`) |
| `GET` | `/api/notes/trash` | List your trashed notes | Yes (`Bearer <token>`) |
| `GET` | `/api/notes/trash/:id/pdf` | Get a trashed note’s PDF | Yes (`Bearer <token>`) |
| `POST` | `/api/notes/trash/:id/restore` | Restore a note and its attachment | Yes (`Bearer <token>`) |
| `DELETE` | `/api/notes/trash/:id` | Permanently delete a trashed note | Yes (`Bearer <token>`) |

### Health checks

- `GET /health` on the gateway (`http://localhost:3000/health`)
- `GET /health` on the auth service (`http://localhost:5001/health`)
- `GET /health` on the notes service (`http://localhost:5002/health`)

## Development Notes

- **Gateway Forwarding & Headers**: The gateway verifies client JWTs and forwards the Bearer token. The auth and notes services independently verify that token before using its identity claims.
- **Cache Management**: The gateway caches the notes list per user (`notes:user:<userId>`) with a 300s TTL. Creating, editing, moving to Trash, or restoring a note through the gateway invalidates the user’s active list. The Trash list is fetched directly from the notes service.
- **PDF Attachments**: Note creation and updates accept a base64-encoded `pdf` up to 8 MiB and an optional `pdfFileName`. The maximum JSON request size for a note write is 12 MiB.
- **Rate Limiting**: Rate limiting tracks requests in Redis using `rate:user:<userId>` for authenticated requests and `rate:anon:<ip>` for unauthenticated calls.
- **Benchmarking**: You can test cache latency improvement by running `node scripts/benchmark-latency.js` inside the `Gateway` directory.

## Troubleshooting

If the app does not start correctly:

- Verify that all required `.env` files exist in `Gateway/`, `Gateway/authService/`, and `Gateway/noteService/`.
- Ensure MongoDB is running and the `MONGO_URI` is accessible.
- Ensure Redis is running and the `REDIS_URL` is reachable from the Gateway.
- If a port is already in use, update the `PORT` value in the relevant `.env` file and service URLs in `Gateway/.env`.
- Ensure `JWT_SECRET` matches across all services so tokens signed by Auth can be verified by the Gateway.
- Re-run `npm install` in the affected folder if dependencies are missing.

## License

This project is licensed under the ISC License.
