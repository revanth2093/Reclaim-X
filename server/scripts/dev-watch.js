import { watch } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const watchDirectory = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.join(serverRoot, 'src');
const watchers = [];

let backend = null;
let restartTimer = null;
let restartAfterExit = false;
let stopping = false;
let shutdownPromise = null;

function closeWatchers() {
  for (const watcher of watchers) watcher.close();
  watchers.length = 0;
}

function startBackend() {
  if (stopping || backend) return;

  const child = spawn(process.execPath, ['src/server.js'], {
    cwd: serverRoot,
    env: process.env,
    stdio: ['inherit', 'inherit', 'inherit', 'ipc'],
  });
  backend = child;

  child.on('error', (err) => {
    console.error(`Failed to start RECLAIM X backend: ${err.message}`);
    shutdown('backend spawn failure', 1).catch((shutdownError) => {
      console.error(`Backend watcher shutdown failed: ${shutdownError.message}`);
      process.exitCode = 1;
    });
  });

  child.on('exit', (code, signal) => {
    if (backend === child) backend = null;
    if (stopping) return;
    if (restartAfterExit) {
      restartAfterExit = false;
      startBackend();
      return;
    }

    console.error(`RECLAIM X backend exited unexpectedly (code ${code}, signal ${signal}).`);
    shutdown('backend exited unexpectedly', code || 1).catch((err) => {
      console.error(`Backend watcher shutdown failed: ${err.message}`);
      process.exitCode = 1;
    });
  });
}

function requestRestart() {
  if (stopping) return;
  if (restartTimer) clearTimeout(restartTimer);
  restartTimer = setTimeout(() => {
    restartTimer = null;
    if (stopping) return;
    if (!backend) {
      startBackend();
      return;
    }

    restartAfterExit = true;
    const activeBackend = backend;
    if (activeBackend.connected) {
      activeBackend.send({ type: 'shutdown', reason: 'watch restart' }, (err) => {
        if (err && backend === activeBackend) activeBackend.kill('SIGTERM');
      });
    } else {
      activeBackend.kill('SIGTERM');
    }
  }, 200);
  restartTimer.unref?.();
}

function shutdown(reason, exitCode = 0) {
  if (shutdownPromise) return shutdownPromise;
  stopping = true;
  if (restartTimer) {
    clearTimeout(restartTimer);
    restartTimer = null;
  }
  closeWatchers();

  shutdownPromise = (async () => {
    const activeBackend = backend;
    if (activeBackend && activeBackend.exitCode === null) {
      await new Promise((resolve) => {
        const timeout = setTimeout(() => {
          if (activeBackend.exitCode === null) activeBackend.kill('SIGTERM');
        }, 15000);
        activeBackend.once('exit', () => {
          clearTimeout(timeout);
          resolve();
        });

        if (activeBackend.connected) {
          activeBackend.send({ type: 'shutdown', reason }, (err) => {
            if (err && activeBackend.exitCode === null) activeBackend.kill('SIGTERM');
          });
        } else {
          activeBackend.kill('SIGTERM');
        }
      });
    }
    process.exitCode = exitCode;
    if (process.connected) process.disconnect();
  })();

  return shutdownPromise;
}

process.once('SIGINT', () => {
  shutdown('SIGINT').catch((err) => {
    console.error(`Backend watcher shutdown failed: ${err.message}`);
    process.exitCode = 1;
  });
});
process.once('SIGTERM', () => {
  shutdown('SIGTERM').catch((err) => {
    console.error(`Backend watcher shutdown failed: ${err.message}`);
    process.exitCode = 1;
  });
});
process.on('message', (message) => {
  if (message?.type === 'shutdown') {
    shutdown(message.reason || 'watcher shutdown').catch((err) => {
      console.error(`Backend watcher shutdown failed: ${err.message}`);
      process.exitCode = 1;
    });
  }
});

try {
  watchers.push(watch(watchDirectory, { recursive: true }, requestRestart));
} catch (err) {
  console.error(`Cannot watch backend source directory "${watchDirectory}": ${err.message}`);
  process.exitCode = 1;
}

if (watchers.length > 0) startBackend();
