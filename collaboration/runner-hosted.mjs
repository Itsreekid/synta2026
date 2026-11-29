// =====================================================
// Code Pratique Ensemble — HOSTED isolated Python runner (Coolify container).
// A separate cookie-free HTTPS origin (e.g. runner.staging.<domain>) serving only runner.html, the bridge, the worker
// and the pinned Pyodide/NumPy assets with COEP/CORP/CSP headers; frame-ancestors = the exact app origin.
// No database, no secret, no cookies, no application code. TLS is terminated by Coolify/Traefik.
// =====================================================
import { startRunner } from './runner-server.mjs';

function hostedRunnerConfig(env = process.env) {
  try {
    const app = new URL(env.PRACTICE_APP_ORIGIN);
    const runner = new URL(env.PRACTICE_RUNNER_ORIGIN);
    if (app.protocol !== 'https:' || runner.protocol !== 'https:' || runner.hostname === app.hostname ||
        app.pathname !== '/' || runner.pathname !== '/') return null;
    return { parentOrigin: app.origin, allowedHost: runner.host };
  } catch { return null; }
}

const config = hostedRunnerConfig();
if (!config) {
  console.error(JSON.stringify({ component: 'ensemble-runner', event: 'refused_start', reason: 'PRACTICE_APP_ORIGIN / PRACTICE_RUNNER_ORIGIN must be distinct https origins' }));
  process.exit(78);
}
const port = Number(process.env.PRACTICE_RUNNER_PORT || 4462);
const server = startRunner({ port, parentOrigin: config.parentOrigin, listenHost: '0.0.0.0', allowedHost: config.allowedHost });
server.on('listening', () => console.log(JSON.stringify({ component: 'ensemble-runner', event: 'listening', port, host: config.allowedHost })));
const stop = () => server.close(() => process.exit(0));
process.once('SIGTERM', stop);
process.once('SIGINT', stop);
