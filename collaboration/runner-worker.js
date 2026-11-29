import { loadPyodide } from '/runtime/pyodide.mjs';

const report = self.postMessage.bind(self);
const decode = new TextDecoder();
let engine;
let busy = false;

self.onmessage = async ({ data }) => {
  if (busy || !Number.isSafeInteger(data?.id) || typeof data.code !== 'string' ||
      data.code.length > 65536 || !(data.buffer instanceof SharedArrayBuffer) || data.buffer.byteLength !== 4104) return;
  busy = true;
  const { id, code, buffer } = data;
  const send = (type, message = {}) => report({ id, type, ...message });
  let namespace;
  let makeDict;
  let emitted = 0;
  const output = text => {
    if (emitted >= 16384) return;
    const chunk = String(text).slice(0, 16383 - emitted) + '\n';
    emitted += chunk.length;
    send('output', { text: chunk });
  };
  try {
    engine ||= await loadPyodide({ indexURL: '/runtime/' });
    engine.setStdout({ batched: output });
    engine.setStderr({ batched: output });
    engine.setStdin({ stdin: () => {
      const signal = new Int32Array(buffer, 0, 2);
      Atomics.store(signal, 0, 0);
      send('input');
      if (Atomics.wait(signal, 0, 0, 60_000) === 'timed-out') return null;
      return decode.decode(new Uint8Array(buffer, 8, Atomics.load(signal, 1)).slice()) + '\n';
    } });
    if (/\bnumpy\b/.test(code)) await engine.loadPackage('numpy');
    makeDict = engine.globals.get('dict');
    namespace = makeDict();
    send('ready');
    await engine.runPythonAsync(code, { globals: namespace });
    const table = engine.runPython(
      "import reprlib\n" +
      "'\\n'.join(f'{n}: {type(v).__name__} = {reprlib.repr(v)}' " +
      "for n,v in list(globals().items())[:40] if not n.startswith('_') and type(v).__name__ not in ('module','function'))",
      { globals: namespace },
    );
    if (data.structured) {
      const json = engine.runPython(
        "import json, reprlib\n" +
        "json.dumps([dict(name=n[:80], type=type(v).__name__[:80], value=reprlib.repr(v)[:1024]) " +
        "for n,v in list(globals().items())[:40] if not n.startswith('_') and type(v).__name__ not in ('module','function')])",
        { globals: namespace },
      );
      send('variables', { items: JSON.parse(json) });
    } else if (table) output('\nVariables\n' + table);
    send('done', { message: 'Terminé.' });
  } catch (error) {
    output(String(error).slice(0, 2048));
    send('done', { message: 'Erreur Python.' });
  } finally {
    namespace?.destroy();
    makeDict?.destroy();
    busy = false;
  }
};
