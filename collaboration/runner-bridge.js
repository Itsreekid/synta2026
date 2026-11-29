
const encoder = new TextEncoder();
let origin;
let worker;
let current = null;
let deadline;
let absoluteDeadline;
const send = (type, data = {}) => {
  if (origin) parent.postMessage({ type, id: current?.id, ...data }, origin);
};
function finish(message, terminate = false) {

  clearTimeout(deadline);
  clearTimeout(absoluteDeadline);
  send('done', { message });
  current = null;
  if (terminate) {
    worker?.terminate();
    worker = null;
  }
}
const wait = (ms, message) => {

  clearTimeout(deadline);
  deadline = setTimeout(() => finish(message, true), ms);
};
function createWorker() {
  const next = new Worker('/worker.js', { type: 'module' });
  next.onmessage = ({ data }) => {
    if (!current || next !== worker || data?.id !== current.id) return;
    if (data.type === 'ready' && !current.executionStarted) { current.executionStarted = true; wait(5_000, 'Temps d’exécution dépassé.'); }
    if (data.type === 'output' && typeof data.text === 'string') {
      const remaining = 16_384 - current.output;
      if (remaining <= 0) return;
      const text = data.text.slice(0, remaining);
      current.output += text.length;
      send('output', { text });
    }
    if (data.type === 'input' && current.executionStarted && !current.waiting) {
      current.waiting = true;
      wait(60_000, 'Entrée expirée.');
      send('input');
    }
    if (data.type === 'variables' && current.structured && Array.isArray(data.items) && data.items.length <= 40) {
      const items = data.items.filter(item => item && ['name','type','value'].every(key => typeof item[key] === 'string' && item[key].length <= 1024));
      send('variables', {items});
    }
    if (data.type === 'done') finish(typeof data.message === 'string' ? data.message.slice(0, 2048) : 'Terminé.');
  };
  next.onerror = () => finish('Échec du moteur Python.', true);
  return next;
}
addEventListener('message', ({ source, origin: sender, data }) => {
  if (source !== parent || sender !== expectedOrigin || !data) return; origin = sender;
  if (data.type === 'hello') {
    origin = sender;
    send('hello', { isolated: crossOriginIsolated && typeof SharedArrayBuffer !== 'undefined' });
    return;
  }
  if (!origin || !Number.isSafeInteger(data.id)) return;
  if (data.type === 'run' && !current && typeof data.code === 'string' && encoder.encode(data.code).length <= 65536) {
    current = { id: data.id, output: 0, structured: data.structured === true };
    if (!crossOriginIsolated || typeof SharedArrayBuffer === 'undefined') {
      finish('Isolation indisponible dans ce navigateur.');
      return;
    }
    current.buffer = new SharedArrayBuffer(4104);
    worker ||= createWorker();
    wait(30_000, 'Chargement Python expiré.'); absoluteDeadline = setTimeout(() => finish('Temps maximal dépassé.', true), 75_000);
    worker.postMessage({ id: data.id, code: data.code, buffer: current.buffer, structured: current.structured });
  }
  if (data.id !== current?.id) return;
  if (data.type === 'stop') finish('Exécution arrêtée.', true);
  if (data.type === 'stdin' && current.waiting && typeof data.text === 'string') {
    const bytes = encoder.encode(data.text);
    if (bytes.length > 4096) return;
    new Uint8Array(current.buffer, 8).set(bytes);
    const signal = new Int32Array(current.buffer, 0, 2);
    current.waiting = false;
    wait(5_000, 'Temps d’exécution dépassé.');
    Atomics.store(signal, 1, bytes.length);
    Atomics.store(signal, 0, 1);
    Atomics.notify(signal, 0);
  }
});
