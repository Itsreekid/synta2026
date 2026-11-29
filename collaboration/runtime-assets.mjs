import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const base = 'https://cdn.jsdelivr.net/pyodide/v0.29.2/full/';
const assets = {
  'pyodide.mjs': 'cf13ac3ec56d4a77acb5968d0b8be3ca15a023a9cce79748672079c024c97cec',
  'pyodide.asm.js': '3a8657ad4a902da2bd49eac9296959ad7f4401e58b272392f8784700a90288b3',
  'pyodide.asm.wasm': '4ba24b3c4d03f47074fa91f833769d81108dbca40c22fb104030a48fce95c95d',
  'pyodide-lock.json': '3256ffc76388de0e37f4b34d42ab484268d1afc675179ff97b2a5bb14f84ccac',
  'python_stdlib.zip': '18950b4ee5e9e75b16e58d73c2c069c588ff5b613794057a9854d91a8c332628',
  'numpy-2.2.5-cp313-cp313-pyodide_2025_0_wasm32.whl': '6eaab6a7bb658d71ebe702911a3deab715323642462eb41b65565ca6a7cc23f1',
};
const directory = new URL('./dist/runtime/', import.meta.url);
const hash = value => createHash('sha256').update(value).digest('hex');
await mkdir(directory, { recursive: true });
for (const [name, checksum] of Object.entries(assets)) {
  const file = new URL(name, directory);
  let bytes = await readFile(file).catch(error => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (!bytes || hash(bytes) !== checksum) {
    const response = await fetch(base + name, { redirect: 'error', signal: AbortSignal.timeout(35_000) });
    if (!response.ok) throw new Error('Runtime download failed for ' + name);
    bytes = Buffer.from(await response.arrayBuffer());
    if (hash(bytes) !== checksum) throw new Error('Runtime checksum mismatch for ' + name);
    await writeFile(file, bytes);
  }
  console.log(name + ' ' + bytes.length + ' bytes');
}
