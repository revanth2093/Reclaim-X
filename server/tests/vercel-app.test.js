import { after, before, it } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import app, { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { disconnectDb } from '../src/config/db.js';
import {
  deletePrivateMedia,
  openPrivateMediaStream,
  readPrivateMedia,
  savePrivateMedia,
} from '../src/services/private-media.service.js';

let server;

before(() => {
  process.env.NODE_ENV = 'test';
  env.mongodbUri = '';
  env.isVercel = false;
});

after(async () => {
  if (server?.listening) {
    server.close();
    await once(server, 'close');
  }
  await disconnectDb();
});

it('exports a usable Express app and initializes MongoDB for health requests', async () => {
  assert.equal(typeof app, 'function');
  assert.equal(typeof app.listen, 'function');
  assert.notEqual(createApp(), app);

  server = app.listen(0);
  await once(server, 'listening');
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/health`);
  const payload = await response.json();

  assert.equal(response.status, 200);
  assert.equal(payload.data.ready, true);
  assert.equal(payload.data.db.connected, true);
  assert.equal(payload.data.db.mode, 'mongodb-memory-server');
});

it('stores and reads Vercel private media through GridFS', async () => {
  const filename = `${randomUUID()}.png`;
  const buffer = Buffer.from('private-gridfs-test');
  env.isVercel = true;

  try {
    await savePrivateMedia({ filename, mimeType: 'image/png', buffer });
    assert.deepEqual(await readPrivateMedia(filename), buffer);

    const stream = await openPrivateMediaStream(filename);
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    assert.deepEqual(Buffer.concat(chunks), buffer);

    await deletePrivateMedia(filename);
    assert.equal(await readPrivateMedia(filename), null);
  } finally {
    env.isVercel = false;
  }
});

it('allows only explicitly configured frontend origins for credentialed CORS', async () => {
  const previousClientOrigin = env.clientOrigin;
  env.clientOrigin = 'https://reclaim-x.example, https://preview.reclaim-x.example';
  const corsServer = createApp().listen(0);
  await once(corsServer, 'listening');

  try {
    const response = await fetch(`http://127.0.0.1:${corsServer.address().port}/api/auth/login`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://preview.reclaim-x.example',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'authorization,content-type',
      },
    });

    assert.equal(response.status, 204);
    assert.equal(
      response.headers.get('access-control-allow-origin'),
      'https://preview.reclaim-x.example'
    );
    assert.equal(response.headers.get('access-control-allow-credentials'), 'true');
    assert.match(response.headers.get('access-control-allow-headers'), /authorization/i);

    const productionResponse = await fetch(
      `http://127.0.0.1:${corsServer.address().port}/api/auth/signup`,
      {
        method: 'OPTIONS',
        headers: {
          Origin: 'https://reclaim-x-client.vercel.app',
          'Access-Control-Request-Method': 'POST',
          'Access-Control-Request-Headers': 'content-type',
        },
      }
    );
    assert.equal(
      productionResponse.headers.get('access-control-allow-origin'),
      'https://reclaim-x-client.vercel.app'
    );
  } finally {
    env.clientOrigin = previousClientOrigin;
    await new Promise((resolve, reject) => {
      corsServer.close((err) => (err ? reject(err) : resolve()));
    });
  }
});
