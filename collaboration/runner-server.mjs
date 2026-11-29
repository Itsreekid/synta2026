import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const publicFiles = new Map([
  ['/', ['runner.html', 'text/html']], ['/bridge.js', ['runner-bridge.js', 'text/javascript']],
  ['/worker.js', ['runner-worker.js', 'text/javascript']],
]);
const runtimeFiles = new Set([
  'pyodide.mjs', 'pyodide.asm.js', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json',
  'numpy-2.2.5-cp313-cp313-pyodide_2025_0_wasm32.whl',
]);

// Local default: loopback, Host « localhost:<port> ». Hosted: listen on all interfaces inside the container and accept only the
// public runner host (behind Coolify/Traefik TLS). Cookie-free: never sets or reads cookies.
export function startRunner({ port, parentOrigin, listenHost = '127.0.0.1', allowedHost = 'localhost:' + port }) {
  const server = createServer(async (req, res) => {
    const name = req.url?.startsWith('/runtime/') ? req.url.slice(9) : '';
    const runtime = runtimeFiles.has(name);
    const asset = publicFiles.get(req.url);
    if (req.method === 'GET' && req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end('{"ok":true}');
      return;
    }
    if (req.method !== 'GET' || req.headers.host !== allowedHost || (!asset && !runtime)) {
      res.writeHead(404).end();
      return;
    }
    const path = runtime ? './dist/runtime/' + name : './' + asset[0];
    const contentType = runtime
      ? name.endsWith('.wasm') ? 'application/wasm' : /\.m?js$/.test(name) ? 'text/javascript' : 'application/octet-stream'
      : asset[1];
    const policy = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'; frame-ancestors " + parentOrigin + "; base-uri 'none'; form-action 'none'";
    try {
      const bytes = await readFile(new URL(path, import.meta.url));
      res.writeHead(200, {
        'Content-Type': contentType, 'Content-Security-Policy': policy,
        'Cross-Origin-Embedder-Policy': 'require-corp', 'Cross-Origin-Resource-Policy': 'cross-origin',
        'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
        'Cache-Control': runtime ? 'public, max-age=86400' : 'no-store',
      }).end(req.url === '/bridge.js' ? 'const expectedOrigin = ' + JSON.stringify(parentOrigin) + ';\n' + bytes.toString('utf8') : bytes);
    } catch {
      res.writeHead(404).end();
    }
  });
  return server.listen(port, listenHost);
}
