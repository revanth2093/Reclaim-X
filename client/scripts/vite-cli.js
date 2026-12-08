import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const viteCli = [
  path.resolve('node_modules/vite/bin/vite.js'),
  path.resolve('../node_modules/vite/bin/vite.js'),
].find((candidate) => existsSync(candidate));

if (!viteCli) {
  throw new Error('Vite CLI was not found in the client or workspace dependencies.');
}

process.argv[1] = viteCli;
await import(pathToFileURL(viteCli).href);
