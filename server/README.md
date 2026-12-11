# TaskFlow Pro API

## Local setup

1. Install Node.js and PostgreSQL.
2. From this directory, install the server dependencies:

   ```sh
   npm install
   ```

3. Copy `.env.example` to `.env` and set `DATABASE_URL`, `FIREBASE_PROJECT_ID`, and `FIREBASE_SERVICE_ACCOUNT_JSON`. The service account JSON is a server-only credential; never commit it or expose it to the client.
4. Create the database named in `DATABASE_URL`, then initialize its tables:

   ```sh
   npm run db:init
   ```

5. Start the API:

   ```sh
   npm start
   ```

Run the automated API tests with `npm test`. To include the PostgreSQL integration tests, set `TEST_DATABASE_URL` (see the root [README](../README.md#3-run-the-tests)).

The API listens on port `5001` by default. The client development configuration points to the same host on port `5001`, so LAN access uses the server computer's address. Localhost and private network origins are allowed only when `NODE_ENV=development`, including when the static server chooses a different port because `5500` is busy. Set `CLIENT_ORIGIN` to the deployed client URL in production.

When deploying the static client, set the `taskflow-api-base-url` meta tag in `client/index.html` to the deployed API's base URL. The value in the repository is the current default.

`npm run db:init` creates missing tables and indexes, including the `project_members` table used for shared projects. It does not migrate or rename columns in an existing database. Back up an existing database and apply a schema-specific migration before using this app if its tables were created by an older version.

## Sharing a project

New accounts start without a project. They can create one or join with a project code from the first screen after signing in. Projects use four roles: Owner (full control), Admin (edit the board and manage the team and join codes), Editor (work on tasks), and Viewer (read-only). Owners and admins can invite existing accounts or issue seven-day join codes. Only owners can grant, change or remove the Admin role, delete a project or transfer ownership. Members can leave a project. When a member leaves or is removed, their tasks in that project become unassigned. Shared changes refresh on each open board about every 10 seconds.

## Firebase Authentication

Firebase Authentication handles email/password and Google sign-in, session tokens, and password reset emails. The Firebase web configuration in `client/js/config.js` is public client configuration; the Admin SDK credential must stay in the server environment. Add the deployed frontend hostname to Firebase Authentication's authorized domains.

Existing password accounts migrate on their first successful sign-in: TaskFlow checks the existing bcrypt password, creates or updates the corresponding Firebase account, and keeps the same PostgreSQL user ID and project membership. Users can also use Firebase's password reset flow to recover an account. Apply the files in `migrations/` in date order to an existing production database before deploying the new backend; a fresh database can use `npm run db:init`.

## Due-date reminders

Users can enable browser notifications from the board. Reminders run while the TaskFlow page is open and notify once per task and due date; browser notifications must be allowed. These are not background or email notifications.

## HTTPS on a trusted local network

The default local setup uses HTTP. To protect sign-in and API traffic over Wi-Fi, use a certificate trusted by each device and containing the server computer's current LAN IP address. For example, with `mkcert` installed:

```sh
mkcert -install
mkcert -key-file taskflow-key.pem -cert-file taskflow-cert.pem 10.0.4.5 localhost 127.0.0.1
```

Replace `10.0.4.5` with the Mac's current LAN address. Configure the API's `.env` with the full paths to these files:

```dotenv
HTTPS_KEY_PATH=/full/path/to/taskflow-key.pem
HTTPS_CERT_PATH=/full/path/to/taskflow-cert.pem
```

Start the API as usual, then serve `client/` with the same certificate:

```sh
npx serve -l 5500 --ssl-cert /full/path/to/taskflow-cert.pem --ssl-key /full/path/to/taskflow-key.pem
```

The client's Content-Security-Policy (`connect-src` in `client/index.html`) only allows the production API and `localhost:5001`. Add your LAN API origin, for example `https://10.0.4.5:5001`, to `connect-src` while testing on a LAN, and remove it afterwards.

Open the `https://` Network address printed by the static server. If port `5500` is busy, `serve` may choose another port; the client uses the displayed hostname and HTTPS scheme to reach the API on port `5001`. The certificate authority must also be trusted by the device opening the page. Keep the private key out of source control.

The static server's TLS flags are documented by [Vercel's `serve` CLI](https://github.com/vercel/serve/blob/main/source/utilities/cli.ts).

## Environment variables

See `.env.example` for the supported settings. `DATABASE_URL`, `FIREBASE_PROJECT_ID`, and `FIREBASE_SERVICE_ACCOUNT_JSON` must be configured before starting the server. Configure `CLIENT_ORIGIN` with the deployed client URL.
