// =====================================================
// « Défis de code » — verification worker (Phase 3C v1)
// Runs ONE student program on ONE test, then is terminated by the page (code-challenges.js). A fresh worker per test
// gives each test a clean interpreter; worker.terminate() stops infinite loops and runaway output for certain, which
// an in-page interpreter or an iframe timeout cannot do. Engine: Skulpt 1.2.0 served from our own origin
// (public/js/vendor/skulpt/, pinned and checksummed). Basic Python only: math and random are the only importable
// modules; anything else is refused with a clear message. No network, no DOM, no interactive input: input() reads the
// test's scripted lines and stops the program (« EOF when reading a line ») when they run out.
// =====================================================
'use strict';
importScripts('/js/vendor/skulpt/skulpt.min.js', '/js/vendor/skulpt/skulpt-stdlib.js');

var MAX_OUTPUT = 10000;
var ALLOWED_MODULE = /^src\/(builtin\/.*|lib\/(math|random)(\.js|\.py|\/__init__\.(js|py)))$/;

// Student code never needs the network or storage: remove them from this worker before anything runs.
['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'indexedDB', 'caches', 'importScripts', 'Worker', 'SharedWorker', 'BroadcastChannel']
  .forEach(function (name) { try { self[name] = undefined; } catch (_) {} });
if (Sk.builtins) { delete Sk.builtins.jseval; delete Sk.builtins.jsmillis; }

var started = false;
self.onmessage = function (event) {
  var data = event.data || {};
  if (data.type !== 'run' || started || typeof data.code !== 'string' || typeof data.runId !== 'string') return;
  started = true; // one program per worker: a second message is ignored
  var runId = data.runId;
  var lines = String(data.input || '').replace(/\r\n?/g, '\n').split('\n');
  if (lines.length && lines[lines.length - 1] === '') lines.pop();
  var next = 0;
  var output = '';
  var overflow = false;
  var missingInput = false;

  Sk.configure({
    __future__: Sk.python3,
    output: function (text) {
      if (overflow) return;
      output += text;
      if (output.length > MAX_OUTPUT) {
        overflow = true;
        output = output.slice(0, MAX_OUTPUT);
        self.postMessage({ type: 'overflow', runId: runId });
        throw new Error('output limit');
      }
    },
    read: function (path) {
      if (!ALLOWED_MODULE.test(path) || !Sk.builtinFiles || Sk.builtinFiles.files[path] === undefined) throw new Error('File not found: \'' + path + '\'');
      return Sk.builtinFiles.files[path];
    },
    inputfunTakesPrompt: true, // the prompt text of input("…") is not part of the compared output
    inputfun: function () {
      if (next < lines.length) return lines[next++];
      missingInput = true;
      // Skulpt 1.2 has no EOFError: a RuntimeError with the CPython message stops the program the same way.
      throw new Sk.builtin.RuntimeError('EOF when reading a line');
    },
    execLimit: null, yieldLimit: null, // the page enforces time by terminating this worker
  });

  Sk.misceval.asyncToPromise(function () {
    return Sk.importMainWithBody('<stdin>', false, data.code, true);
  }).then(function () {
    self.postMessage({ type: 'done', runId: runId, output: output, error: null, missingInput: missingInput });
  }, function (error) {
    if (overflow) return;
    self.postMessage({ type: 'done', runId: runId, output: output, error: describe(error), missingInput: missingInput });
  });
};

function describe(error) {
  var name = error && error.tp$name ? error.tp$name : 'Erreur';
  var message = '';
  try { message = error.args && error.args.v && error.args.v.length ? String(Sk.ffi.remapToJs(error.args.v[0])) : ''; } catch (_) {}
  if (!message) { try { message = String(error.toString ? error.toString() : error); } catch (_) { message = ''; } }
  var line = null;
  try { if (error.traceback && error.traceback.length) line = error.traceback[0].lineno || null; } catch (_) {}
  return { name: String(name).slice(0, 60), message: message.slice(0, 300), line: typeof line === 'number' ? line : null };
}

self.postMessage({ type: 'ready' });
