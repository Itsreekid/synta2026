// =====================================================
// Code Pratique « C »: module worker used by js/c-mode.js, in two roles.
//  { type: 'compile', id, code }          → real Clang in the browser (pinned YoWASP build from jsDelivr, about 20 MB the first time)
//  { type: 'run', wasm, inputs, skip, seed } → runs the compiled program with a small WASI (console only: no files, no network)
// A worker cannot wait for an answer typed on the page. When the program reads and nothing is left to read, the run stops with
// 'input'; the page asks, then runs the same program again with every answer so far. `skip` hides what was already shown, and
// the clock and random values are the same in every pass, so the replay takes the same path.
// =====================================================
const CLANG = 'https://cdn.jsdelivr.net/npm/@yowasp/clang@22.0.0-git20695-13/gen/bundle.js';
const OUTPUT_LIMIT = 30000; // characters: far more than an exercise prints, little enough for a phone

// Habits of first-year courses that standard C or a browser does not have: gets, conio.h, system("pause").
const HEADER = 'int system(const char *);\nchar *gets(char *);\n';
const CONIO = 'int getch(void);\nint getche(void);\n#define clrscr() ((void)0)\n';
const SUPPORT = `#include <stdio.h>
#include <string.h>
__attribute__((import_module("synta"), import_name("fault"))) void synta_fault(int);
__attribute__((constructor)) static void synta_start(void) { setvbuf(stdout, NULL, _IONBF, 0); }
int system(const char *command) { return 0; }
int getch(void) { return 10; }
int getche(void) { return 10; }
char *gets(char *s) { if (!fgets(s, 1 << 20, stdin)) return NULL; s[strcspn(s, "\\n")] = 0; return s; }
void __ubsan_handle_out_of_bounds_minimal_abort(void) { synta_fault(1); }
void __ubsan_handle_type_mismatch_minimal_abort(void) { synta_fault(2); }
void __ubsan_handle_divrem_overflow_minimal_abort(void) { synta_fault(3); }`;
const FLAGS = ['-std=gnu17', '-O0', '-Wno-unused', '-Wformat', '-Wparentheses', '-Wuninitialized', '-Wno-error=return-mismatch',
  '-fno-color-diagnostics', '-fno-caret-diagnostics', '-I.', '-include', 'synta.h',
  '-fsanitize=bounds,null,integer-divide-by-zero', '-fno-sanitize-recover=all', '-fsanitize-minimal-runtime',
  '-Wl,-z,stack-size=1048576', '-Wl,--stack-first'];

let clang = null;
async function compile({ id, code }) {
  try {
    clang ??= await import(CLANG);
  } catch { return postMessage({ type: 'unavailable', id }); }
  let log = '', started = false;
  const decoder = new TextDecoder();
  const listen = bytes => { if (bytes) { started = true; log += decoder.decode(bytes, { stream: true }); } };
  try {
    const files = await clang.runClang(['clang', ...FLAGS, 'main.c', 'synta.c', '-lm', '-lc-printscan-long-double', '-o', 'a.wasm'],
      { 'main.c': code, 'synta.c': SUPPORT, 'synta.h': HEADER, 'conio.h': CONIO },
      { stdout: listen, stderr: listen, fetchProgress: ({ totalLength, doneLength }) => postMessage({ type: 'progress', id, percent: totalLength ? Math.round(doneLength / totalLength * 100) : 0 }) });
    postMessage({ type: 'compiled', id, wasm: files['a.wasm'], log });
  } catch (error) {
    // Clang itself ends with an Exit error and its messages; anything else means it could not be downloaded or started.
    postMessage(started || (clang.Exit && error instanceof clang.Exit) ? { type: 'compiled', id, wasm: null, log } : { type: 'unavailable', id });
  }
}

class Stop { constructor(type, detail) { this.type = type; this.detail = detail; } }

async function run({ wasm, inputs, skip, seed }) {
  const stdin = new TextEncoder().encode(inputs.map(line => line + '\n').join(''));
  let read = 0, shown = 0, memory, ticks = 0, random = (seed % 2147483646) + 1;
  let waiting = [], waitingSize = 0, lastSent = Date.now();
  const flush = () => {
    if (!waitingSize) return;
    const bytes = new Uint8Array(waitingSize);
    let at = 0;
    for (const part of waiting) { bytes.set(part, at); at += part.length; }
    waiting = []; waitingSize = 0; lastSent = Date.now();
    postMessage({ type: 'output', bytes });
  };
  const write = part => {
    const hidden = Math.max(0, Math.min(part.length, skip - shown));
    shown += part.length;
    if (hidden < part.length) { waiting.push(part.slice(hidden)); waitingSize += part.length - hidden; }
    if (waitingSize > 4000 || (waitingSize && Date.now() - lastSent > 60)) flush();
    if (shown > OUTPUT_LIMIT) throw new Stop('flood');
  };
  const view = () => new DataView(memory.buffer);
  const nanoseconds = () => BigInt(seed) * 1000000n + BigInt(++ticks) * 1000000n;
  const buffers = (at, count) => Array.from({ length: count }, (_, i) => [view().getUint32(at + i * 8, true), view().getUint32(at + i * 8 + 4, true)]);
  const wasi = {
    fd_write(fd, at, count, result) {
      let total = 0;
      for (const [start, length] of buffers(at, count)) { write(new Uint8Array(memory.buffer, start, length).slice()); total += length; }
      view().setUint32(result, total, true);
      return 0;
    },
    fd_read(fd, at, count, result) {
      if (read >= stdin.length) throw new Stop('input');
      let total = 0;
      for (const [start, length] of buffers(at, count)) {
        const part = stdin.subarray(read, read + length);
        new Uint8Array(memory.buffer).set(part, start);
        read += part.length; total += part.length;
      }
      view().setUint32(result, total, true);
      return 0;
    },
    fd_fdstat_get(fd, at) {
      if (fd > 2) return 8;
      new Uint8Array(memory.buffer, at, 24).fill(0);
      view().setUint8(at, 2); // a terminal
      return 0;
    },
    fd_prestat_get: () => 8,
    fd_close: () => 0,
    fd_seek: () => 29,
    args_sizes_get(count, size) { view().setUint32(count, 0, true); view().setUint32(size, 0, true); return 0; },
    environ_sizes_get(count, size) { view().setUint32(count, 0, true); view().setUint32(size, 0, true); return 0; },
    args_get: () => 0,
    environ_get: () => 0,
    clock_time_get(clock, precision, at) { view().setBigUint64(at, nanoseconds(), true); return 0; },
    clock_res_get(clock, at) { view().setBigUint64(at, 1000000n, true); return 0; },
    random_get(at, length) {
      const bytes = new Uint8Array(memory.buffer, at, length);
      for (let i = 0; i < length; i++) { random = random * 48271 % 2147483647; bytes[i] = random & 255; }
      return 0;
    },
    poll_oneoff(subscriptions, events, count, result) { // sleep(): answered at once
      for (let i = 0; i < count; i++) {
        new Uint8Array(memory.buffer, events + i * 32, 32).fill(0);
        view().setBigUint64(events + i * 32, view().getBigUint64(subscriptions + i * 48, true), true);
      }
      view().setUint32(result, count, true);
      return 0;
    },
    sched_yield: () => 0,
    proc_exit(code) { throw new Stop('exit', code); },
  };
  let end;
  try {
    const module = await WebAssembly.compile(wasm);
    const imports = { synta: { fault(kind) { throw new Stop('fault', kind); } }, wasi_snapshot_preview1: {} };
    for (const { module: from, name } of WebAssembly.Module.imports(module)) if (from !== 'synta') (imports[from] ??= {})[name] = wasi[name] || (() => 52);
    const instance = await WebAssembly.instantiate(module, imports);
    memory = instance.exports.memory;
    postMessage({ type: 'started' });
    instance.exports._start();
    end = { type: 'exit', detail: 0 };
  } catch (error) {
    if (error instanceof Stop) end = error;
    else if (error instanceof RangeError || /call stack|recursion/i.test(error.message)) end = { type: 'fault', detail: 4 };
    else if (/by zero/i.test(error.message)) end = { type: 'fault', detail: 3 };
    else end = { type: 'fault', detail: 5 };
  }
  flush();
  postMessage({ type: 'end', reason: end.type, detail: end.detail });
}

self.onmessage = event => { if (event.data.type === 'compile') compile(event.data); else if (event.data.type === 'run') run(event.data); };
