# TaskFlow Pro

A shared project task board with Firebase Authentication, PostgreSQL storage, and a static web client.

## Project layout

- `client/` — browser application
- `server/` — Express API, PostgreSQL schema, and migrations

## Local setup

See [server/README.md](server/README.md) for database setup, Firebase configuration, and API instructions. Open the `client/` folder with a static web server for local development.

Never commit `.env` files, service-account JSON files, private keys, or deployment credentials.
