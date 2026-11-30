import assert from 'node:assert/strict';
import test from 'node:test';
import { isOriginAllowed } from '../config/origin-policy.mjs';

test('allows only the exact configured production client origin', () => {
  const options = {
    environment: 'production',
    clientUrl: ' https://vynora.example.com/ '
  };

  assert.equal(isOriginAllowed('https://vynora.example.com', options), true);
  assert.equal(isOriginAllowed('https://preview.vercel.app', options), false);
  assert.equal(isOriginAllowed('http://localhost:5173', options), false);
});

test('fails closed for production origins when CLIENT_URL is absent', () => {
  assert.equal(
    isOriginAllowed('https://vynora.example.com', {
      environment: 'production',
      clientUrl: ''
    }),
    false
  );
  assert.equal(isOriginAllowed(undefined, { environment: 'production' }), true);
});

test('preserves permissive development origin behavior', () => {
  assert.equal(
    isOriginAllowed('https://preview.vercel.app', {
      environment: 'development'
    }),
    true
  );
});
