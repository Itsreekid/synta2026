import * as Y from 'yjs';

// Undo managers may retain deleted item bodies locally. A checkpoint compares the
// causal insert/delete coverage and visible source, which remain independent of GC.
export function checkpointBytes(document) {
  const vector = [...Y.decodeStateVector(Y.encodeStateVector(document))].sort(([a], [b]) => a - b);
  const { ds } = Y.decodeUpdate(Y.encodeStateAsUpdate(document));
  const deletes = [...ds.clients].sort(([a], [b]) => a - b)
    .map(([id, ranges]) => [id, ranges.map(({ clock, len }) => [clock, len])]);
  return new TextEncoder().encode(JSON.stringify([vector, deletes, document.getText('python').toString()]));
}
