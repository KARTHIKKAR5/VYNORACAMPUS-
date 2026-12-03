# VYNORA Campus+ Production Deployment

## Architecture

- Frontend: Vite/React deployed on Vercel.
- Backend: Express and Socket.IO deployed on Render.
- Database: MongoDB/Mongoose.
- Frontend API rewrites point to the existing Render backend.

## Vercel environment variables

Set only if overriding the existing Render backend:

- `VITE_API_URL=https://<render-host>/api/v1`
- `VITE_SOCKET_URL=https://<render-host>`

The frontend must not contain MongoDB credentials, SMTP passwords, session secrets, or Google client secrets.

## Render environment variables

Required:

- `NODE_ENV=production`
- `PORT=<host-assigned-port-or-8787>`
- `CLIENT_URL=https://<vercel-host>`
- `MONGODB_URI=replace-with-your-mongodb-connection-string
- `SESSION_SECRET=replace-with-a-random-session-secret
- `JWT_SECRET=replace-with-a-random-jwt-secret
- `ADMIN_BOOTSTRAP_KEY=replace-with-a-unique-bootstrap-key

Optional SMTP:

- `EMAIL_PROVIDER=smtp`
- `SMTP_HOST=<smtp-host>`
- `SMTP_PORT=587`
- `SMTP_SECURE=false`
- `SMTP_USER=<smtp-user>`
- `SMTP_PASSWORD=
- `SMTP_FROM=<verified-sender-address>`

For mock delivery only:

- `EMAIL_PROVIDER=mock`

Do not use `EMAIL_PROVIDER=smtp` until every SMTP variable is supplied and the sender is authorized.

## CORS and cookies

- Add each deployed frontend origin to `CLIENT_URL`.
- Vercel preview domains are handled by the backend's existing Vercel-origin allowance only when deployed as production.
- `vynora_session` must remain `HttpOnly`, `SameSite=Lax`, and secure over HTTPS.
- Do not accept user identity from `x-vynora-user-id` or socket `userId` fields.

## Socket.IO

- Render must enable WebSocket upgrades.
- Use the Render HTTPS host for `VITE_SOCKET_URL`.
- Do not create a second Socket.IO server.
- The browser sends credentials, and the backend validates the opaque MongoDB session.
- Polling fallback may remain enabled, but persistent WebSocket support is required for the production real-time experience.

## MongoDB

- Use the existing production cluster and database.
- Preserve all existing collections and records.
- Do not drop collections or reset data.
- Mongoose auto-index can remain enabled for backward-compatible indexes.
- Add indexes through backward-compatible Mongoose schema changes.

## Health checks

- Health: `/health`
- Readiness: `/api/ready`
- Socket.IO: `/socket.io/`

Configure Render readiness against `/api/ready` only after MongoDB connectivity is available.

## Frontend build

```powershell
npm install
npm run build
```

Deploy `dist/` as the Vite frontend build output.

## Rollback

1. Restore the previous Vercel deployment.
2. Restore the previous Render revision.
3. Verify `/health`, `/api/ready`, and `/socket.io/`.
4. Do not reset or restore MongoDB unless a reviewed migration explicitly requires it.

## Dependency security

Run `npm audit --omit=dev` before deployment. Upgrade only packages that have compatible patched releases and rerun the full build/test suite after each dependency change.
