import { after, before, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import mongoose from 'mongoose';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { connectDb, disconnectDb } from '../src/config/db.js';

const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../');
const children = new Set();
let testMongoUri;
let watchDirectory;

before(async () => {
  process.env.ALLOW_IN_MEMORY_DB = 'true';
  process.env.NODE_ENV = 'test';
  await connectDb('');
  testMongoUri = `mongodb://${mongoose.connection.host}:${mongoose.connection.port}/${mongoose.connection.name}`;
});

after(async () => {
  for (const child of children) {
    if (child.exitCode === null) child.kill('SIGKILL');
  }
  if (watchDirectory) await rm(watchDirectory, { recursive: true, force: true });
  await disconnectDb();
});

function listenOnAvailablePort(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, () => {
      server.removeAllListeners('error');
      resolve(server.address().port);
    });
  });
}

function closeServer(server) {
  return new Promise((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
}

function startBackend(port) {
  const child = spawn(process.execPath, ['src/server.js'], {
    cwd: serverRoot,
    env: {
      ...process.env,
      NODE_ENV: 'development',
      PORT: String(port),
      MONGODB_URI: testMongoUri,
      ALLOW_IN_MEMORY_DB: 'false',
      JWT_SECRET: 'server_lifecycle_test_jwt_secret',
      HMAC_SECRET: 'server_lifecycle_test_hmac_secret',
      GEMINI_API_KEY: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  children.add(child);
  let output = '';
  child.stdout.on('data', (chunk) => {
    output += chunk.toString();
  });
  child.stderr.on('data', (chunk) => {
    output += chunk.toString();
  });
  child.once('exit', () => children.delete(child));
  return { child, getOutput: () => output };
}

function startWatcher(port, directory) {
  const child = spawn(process.execPath, ['scripts/dev-watch.js', directory], {
    cwd: serverRoot,
    env: {
      ...process.env,
      NODE_ENV: 'development',
      PORT: String(port),
      MONGODB_URI: testMongoUri,
      ALLOW_IN_MEMORY_DB: 'false',
      JWT_SECRET: 'server_lifecycle_test_jwt_secret',
      HMAC_SECRET: 'server_lifecycle_test_hmac_secret',
      GEMINI_API_KEY: '',
    },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  children.add(child);
  let output = '';
  child.stdout.on('data', (chunk) => {
    output += chunk.toString();
  });
  child.stderr.on('data', (chunk) => {
    output += chunk.toString();
  });
  child.once('exit', () => children.delete(child));
  return { child, getOutput: () => output };
}

async function waitForHealth(child, port, getOutput) {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Backend exited before becoming ready:\n${getOutput()}`);
    }

    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/health`, {
        signal: AbortSignal.timeout(1000),
      });
      const payload = await response.json();
      if (response.ok && payload.data?.ready) return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  throw new Error(`Backend did not become ready:\n${getOutput()}`);
}

async function waitForStartCount(child, expectedCount, getOutput) {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Backend watcher exited before restart:\n${getOutput()}`);
    }
    const starts = getOutput().match(/RECLAIM X API listening on/g) || [];
    if (starts.length >= expectedCount) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Expected ${expectedCount} backend starts:\n${getOutput()}`);
}

async function waitForWorkerStartCount(child, expectedCount, getOutput) {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Backend watcher exited before worker startup:\n${getOutput()}`);
    }
    const starts = getOutput().split('Durable investigation worker started').length - 1;
    if (starts >= expectedCount) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Expected ${expectedCount} worker starts:\n${getOutput()}`);
}

function waitForExit(child, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    if (child.closed) {
      resolve({ code: child.exitCode, signal: child.signalCode });
      return;
    }
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('Backend did not exit after SIGTERM'));
    }, timeoutMs);
    child.once('close', (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal });
    });
  });
}

it('handles port conflicts clearly and survives repeated graceful restarts on the same port', async () => {
  const probeServer = createServer();
  const port = await listenOnAvailablePort(probeServer);
  const { child: conflictingChild, getOutput: getConflictOutput } = startBackend(port);

  const conflictExit = await waitForExit(conflictingChild);
  assert.equal(conflictExit.code, 1);
  assert.match(getConflictOutput(), /port .* is already in use/i);
  assert.doesNotMatch(getConflictOutput(), /Connected to MongoDB|worker started/i);
  await closeServer(probeServer);

  watchDirectory = await mkdtemp(path.join(os.tmpdir(), 'reclaim-x-watch-'));
  const { child: watcher, getOutput } = startWatcher(port, watchDirectory);
  await waitForHealth(watcher, port, getOutput);
  await waitForWorkerStartCount(watcher, 1, getOutput);

  for (let restart = 1; restart <= 3; restart += 1) {
    await writeFile(path.join(watchDirectory, 'restart-trigger.txt'), String(restart));
    await waitForStartCount(watcher, restart + 1, getOutput);
    await waitForHealth(watcher, port, getOutput);
    await waitForWorkerStartCount(watcher, restart + 1, getOutput);
  }

  const watcherExit = waitForExit(watcher);
  watcher.send({ type: 'shutdown', reason: 'lifecycle test complete' });
  assert.equal((await watcherExit).code, 0, getOutput());
  assert.equal((getOutput().match(/Durable investigation worker started/g) || []).length, 4);
  assert.equal((getOutput().match(/Durable investigation worker stopped/g) || []).length, 4);
});
