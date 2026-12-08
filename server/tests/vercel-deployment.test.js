import { after, before, it } from 'node:test';
import assert from 'node:assert/strict';
import app, { createApp } from '../src/app.js';
import { connectDb, disconnectDb } from '../src/config/db.js';

let server;
let baseUrl;

before(async () => {
  process.env.NODE_ENV = 'test';
  process.env.ALLOW_IN_MEMORY_DB = 'true';
  await connectDb('');
  server = app.listen(0);
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server?.listening) await new Promise((resolve) => server.close(resolve));
  await disconnectDb();
});

it('exports an Express callable by default and retains the createApp factory', () => {
  assert.equal(typeof app, 'function');
  assert.equal(typeof app.listen, 'function');
  assert.equal(typeof createApp, 'function');
});

it('connects to MongoDB and serves a ready health response', async () => {
  const response = await fetch(`${baseUrl}/api/health`);
  const payload = await response.json();
  assert.equal(response.status, 200);
  assert.equal(payload.data.ready, true);
  assert.equal(payload.data.db.connected, true);
});
