# GateKeeper

GateKeeper is a backend-focused project built around an Express API gateway and two microservices for authentication and note management. It demonstrates a simple service-oriented architecture where requests flow through a gateway before reaching the appropriate backend service.

## Features

- API gateway with request routing and middleware
- Authentication service with user registration, login, and JWT-based profile access
- Notes service for creating, reading, updating, and deleting notes
- Environment-based configuration for local development
- Logging and basic error handling across services

## Tech Stack

- Backend: Node.js, Express
- Authentication: JWT, bcrypt
- Database: MongoDB
- Caching and throttling: Redis
- Logging: Winston

## Project Structure

```text
GateKeeper/
├── Gateway/
│   ├── authService/
│   │   ├── src/
│   │   ├── package.json
│   │   └── .env
│   ├── noteService/
│   │   ├── src/
│   │   ├── package.json
│   │   └── .env
│   ├── src/
│   │   ├── routes/
│   │   ├── middleware/
│   │   └── proxy
│   ├── package.json
│   ├── .env
│   └── docker-compose.yaml
├── LICENSE
└── readme.md
```

## Prerequisites

Before running the project, make sure you have:

- Node.js 18 or newer
- npm 9 or newer
- MongoDB running locally or a valid MongoDB Atlas connection string
- Redis running locally or a reachable Redis URL
- Git

## Environment Variables

Create a `.env` file in each service folder using the examples below.

### Gateway

```env
PORT=3000
AUTH_SERVICE_URL=http://localhost:5001
NOTES_SERVICE_URL=http://localhost:5002
LOG_LEVEL=info
NODE_ENV=development
REDIS_URL=redis://localhost:6379
```

### Auth Service

```env
PORT=5001
NODE_ENV=development
MONGO_URI=mongodb://127.0.0.1:27017/gateway-auth
JWT_SECRET=replace_with_a_long_random_secret
JWT_EXPIRES_IN=7d
LOG_LEVEL=info
```

### Notes Service

```env
PORT=5002
NODE_ENV=development
MONGO_URI=mongodb://127.0.0.1:27017/gateway-notes
JWT_SECRET=replace_with_a_long_random_secret
JWT_EXPIRES_IN=7d
LOG_LEVEL=info
```

> If you are using MongoDB Atlas, replace `MONGO_URI` with your Atlas connection string.

## Quick Start

### 1) Clone and install dependencies

```bash
git clone <your-repo-url>
cd GateKeeper

cd Gateway && npm install
cd authService && npm install
cd noteService && npm install
```

### 2) Start the backend services

Open three terminals and run:

```bash
# Terminal 1
cd Gateway
node src/server.js
```

```bash
# Terminal 2
cd Gateway/authService
node src/server.js
```

```bash
# Terminal 3
cd Gateway/noteService
node src/server.js
```

### 3) Open the services

- Gateway: http://localhost:3000
- Auth service health: http://localhost:5001/health
- Notes service health: http://localhost:5002/health

## API Overview

### Gateway endpoints

- `POST /api/auth/register`
- `POST /api/auth/login`
- `GET /api/auth/profile`
- `GET /api/notes`
- `POST /api/notes`
- `GET /api/notes/:id`
- `PATCH /api/notes/:id`
- `DELETE /api/notes/:id`

### Health checks

- `GET /health` on the gateway
- `GET /health` on the auth service
- `GET /health` on the notes service

## Development Notes

- The gateway proxies requests to the auth and notes services.
- JWT authentication is required for protected note routes.
- Redis should be available for gateway rate limiting and middleware features.

## Troubleshooting

If the app does not start correctly:

- Verify that all required `.env` files exist and contain valid values.
- Ensure MongoDB is running and the `MONGO_URI` is correct.
- Ensure Redis is running and the `REDIS_URL` is reachable.
- If a port is already in use, update the `PORT` value in the relevant `.env` file.
- Re-run `npm install` in the affected folder if dependencies are missing.

## License

This project is licensed under the ISC License.
