// What RADAR's server talks to in the page tests. A Clerk of our own: it signs the session cookie, and the server checks
// it with the key it gets from here (CLERK_API_URL), so the signed-in pages open as they do for a real account. And an
// empty database: every read finds no row.
import { createServer } from 'node:http';
import { createSign, generateKeyPairSync } from 'node:crypto';
import { BACKEND_PORT, PORT } from './env.mjs';

const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const base64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

const session = () => {
  const now = Math.floor(Date.now() / 1000);
  const claims = {
    ...{ sub: 'user_e2e', sid: 'sess_e2e', iss: 'https://clerk.radar.test', azp: `http://localhost:${PORT}` },
    ...{ iat: now - 60, nbf: now - 60, exp: now + 3600 },
  };
  // `cat` is Clerk's mark for a session token; without it the server takes this for a machine's token.
  const body = base64({ alg: 'RS256', typ: 'JWT', kid: 'e2e', cat: 'cl_B7d4PD111AAA' }) + '.' + base64(claims);
  return body + '.' + createSign('RSA-SHA256').update(body).sign(privateKey, 'base64url');
};

const answers = {
  '/v1/jwks': () => ({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'e2e', alg: 'RS256', use: 'sig' }] }),
  '/session': () => ({ token: session() }),
  '/v1/users/user_e2e': () => ({ id: 'user_e2e', first_name: 'Asha', last_name: 'Rao', email_addresses: [] }),
};

createServer((req, res) => {
  const path = (req.url || '').split('?')[0];
  const answer = answers[path] ?? (path.startsWith('/rest/v1/') ? () => [] : null);
  res.writeHead(answer ? 200 : 404, { 'content-type': 'application/json', 'content-range': '*/0' });
  const body = JSON.stringify(answer ? answer() : { errors: [] });
  // Recon's page reads this one before it draws: slow enough to see the loading screen.
  setTimeout(() => res.end(body), path.endsWith('/source_state') ? 800 : 0);
}).listen(BACKEND_PORT, '127.0.0.1');
