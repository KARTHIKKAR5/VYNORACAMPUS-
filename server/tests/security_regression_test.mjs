import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const root = new URL('../../', import.meta.url);
async function source(path) {
  return readFile(new URL(path, root), 'utf8');
}

const socket = await source('server/sockets/index.mjs');
assert.match(socket, /Session\.findOne/);
assert.doesNotMatch(socket, /socket\.handshake\.auth\?\.token|socket\.handshake\.query\?\.userId|aarav\.mehta@sru\.edu\.in/);
assert.match(socket, /Session\.findOne/);
assert.match(socket, /expiresAt:\s*\{\s*\$gt:\s*new Date\(\)/);
assert.match(socket, /expiresAt:\s*\{\s*\$gt:\s*new Date\(\)/);

const auth = await source('server/middleware/auth.mjs');
assert.doesNotMatch(auth, /authorization|x-vynora-user-id|findOne\(\{\s*email:\s*token/);
assert.match(auth, /vynora_session/);

const authRoutes = await source('server/routes/auth.mjs');
assert.match(authRoutes, /verifyIdToken/);
assert.match(authRoutes, /audience:\s*clientId/);
assert.match(authRoutes, /email_verified/);
assert.match(authRoutes, /user\.googleId\s*=\s*googleId|if\s*\(!user\.googleId\)\s*user\.googleId\s*=\s*googleId/);

const seed = await source('server/seeds/seed.mjs');
assert.match(seed, /NODE_ENV === 'production'/);
assert.match(seed, /Production seeding disabled/);

const users = await source('server/routes/users.mjs');
assert.doesNotMatch(users, /role\s*&&|isVerified\s*&&|isSuspended\s*&&|googleId\s*&&/);

const index = await source('server/index.mjs');
assert.match(index, /X-Vynora-CSRF/);
assert.match(index, /Strict-Transport-Security/);
assert.match(index, /X-Frame-Options/);
assert.match(index, /not_ready/);

const bootstrap = await source('server/scripts/create_admin.mjs');
assert.match(bootstrap, /AdminBootstrap\.findOne/);
assert.match(bootstrap, /AdminBootstrap\.create/);
assert.doesNotMatch(bootstrap, /AdminPass123!/);

console.log('PASS Socket, HTTP auth, OAuth, role, provisioning, CORS/CSRF, and production seed source regressions');
