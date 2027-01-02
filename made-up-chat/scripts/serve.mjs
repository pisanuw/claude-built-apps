#!/usr/bin/env node
/**
 * Serves the built app for Playwright with the headers of the built `_headers` applied, as Netlify does (AC-25):
 * `vite preview` does not apply them. Only what the app needs: `/*` and exact paths, GET and HEAD, the files in the
 * folder, and 404 for anything else.
 *
 * Usage: node scripts/serve.mjs <dir> <port>
 */
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.map': 'application/json',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

/** The blocks of a `_headers` file: a path pattern, then indented `Name: value` lines. */
export function parseHeaders(text) {
  const blocks = [];
  for (const raw of text.split('\n')) {
    if (!raw.trim() || raw.trim().startsWith('#')) continue;
    if (!/^\s/.test(raw)) blocks.push({ pattern: raw.trim(), headers: [] });
    else if (blocks.length) {
      const line = raw.trim();
      const at = line.indexOf(':');
      if (at > 0) blocks.at(-1).headers.push([line.slice(0, at).trim(), line.slice(at + 1).trim()]);
    }
  }
  return blocks;
}

export function headersFor(blocks, pathname) {
  const out = [];
  for (const b of blocks) {
    const match = b.pattern.endsWith('/*') ? pathname.startsWith(b.pattern.slice(0, -1)) : pathname === b.pattern;
    if (match) out.push(...b.headers);
  }
  return out;
}

export function serve(dir, port) {
  const root = path.resolve(dir);
  const headersPath = path.join(root, '_headers');
  const blocks = existsSync(headersPath) ? parseHeaders(readFileSync(headersPath, 'utf8')) : [];
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    let pathname;
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch {
      res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('Bad path');
      return;
    }
    if (pathname.endsWith('/')) pathname += 'index.html';
    const file = path.join(root, pathname);
    const ok = (req.method === 'GET' || req.method === 'HEAD') && file.startsWith(root + path.sep) && pathname !== '/_headers' && existsSync(file) && statSync(file).isFile();
    const headers = Object.fromEntries(headersFor(blocks, url.pathname));
    if (!ok) {
      res.writeHead(404, { ...headers, 'content-type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    res.writeHead(200, { ...headers, 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(req.method === 'HEAD' ? undefined : readFileSync(file));
  });
  server.listen(port);
  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const [dir = 'dist', port = '4263'] = process.argv.slice(2);
  serve(dir, Number(port));
  console.log(`Serving ${dir} with its _headers on http://localhost:${port}`);
}
