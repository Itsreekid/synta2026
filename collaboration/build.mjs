import { build } from 'esbuild';

await build({
  entryPoints: {'editor-v1':'editor.mjs','room-editor-v2':'room-editor.mjs'}, outdir: 'dist',
  bundle: true, minify: true, format: 'esm', target: ['chrome112', 'safari16.4'],
});
