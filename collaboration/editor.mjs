import { EditorState, Transaction } from '@codemirror/state';
import { EditorView, keymap, lineNumbers } from '@codemirror/view';
import { defaultKeymap } from '@codemirror/commands';
import { python } from '@codemirror/lang-python';
import { HocuspocusProvider } from '@hocuspocus/provider';
import { IndexeddbPersistence } from 'y-indexeddb';
import { yCollab, yUndoManagerKeymap } from 'y-codemirror.next';
import * as Y from 'yjs';
import { checkpointBytes } from './checkpoint.mjs';

const $ = id => document.getElementById(id);
const encoder = new TextEncoder();
let session;
let runId = 0;
let running = false;
let frame;
let runnerOrigin;
const status = value => { $('status').textContent = value; };
const print = value => { $('console').textContent = ($('console').textContent + value).slice(0, 18_432); };
const savedHash = async doc => {
  const bytes = await crypto.subtle.digest('SHA-256', checkpointBytes(doc));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
};
async function credential(room) {
  const response = await fetch('/credential/' + room, { method: 'POST' });
  if (!response.ok) throw Object.assign(new Error('Credential unavailable'), { status: response.status });
  return response.json();
}

function leave({ clear = false } = {}) {
  if (!session) return;
  const closing = session;
  session = undefined;
  clearInterval(closing.timer);
  closing.view?.destroy();
  closing.provider?.destroy();
  closing.undo?.destroy();
  if (closing.recovery) {
    void (clear ? closing.recovery.clearData() : closing.recovery.destroy()).catch(() => {});
  }
  closing.doc.destroy();
  if (running) frame?.contentWindow.postMessage({ type: 'stop', id: runId }, runnerOrigin);
  $('participants').replaceChildren();
  $('join').disabled = false;
  $('leave').disabled = true;
  $('run').disabled = true;
  $('room').disabled = false;
  $('recover').disabled = false;
  status('Hors salle');
}

function showParticipants(awareness) {
  $('participants').replaceChildren();
  for (const { user } of awareness.getStates().values()) {
    if (!user?.name) continue;
    const view = document.createElement('span');
    view.className = 'person';
    if (window.SyntaAvatar && user.avatar) view.append(window.SyntaAvatar.create(user.avatar, { size: "sm" }));
    view.append(document.createTextNode(user.name));
    view.style.borderColor = user.color;
    $('participants').append(view);
  }
}

function markState(current) {
  if (session !== current) return;
  if (!current.online) status('Hors ligne · non enregistré');
  else status('Modifications en cours · non enregistrées');
}

$('join').onclick = async () => {
  $('join').disabled = true;
  const room = $('room').value;
  try {
    const initial = await credential(room);
    runnerOrigin = initial.runnerOrigin;
    const doc = new Y.Doc();
    const text = doc.getText('python');
    const current = { doc, revision: 0, online: false };
    session = current;

    if ($('recover').checked) {
      current.recovery = new IndexeddbPersistence('ensemble-dev:' + initial.subject + ':' + room, doc);
      await current.recovery.whenSynced;
      if (Y.encodeStateAsUpdate(doc).byteLength > 256 * 1024) {
        leave({ clear: true });
        status('Récupération trop volumineuse.');
        return;
      }
    }
    let first = initial.token;
    const provider = new HocuspocusProvider({
      url: initial.url, name: room, document: doc,
      token: async () => {
        if (first) {
          const token = first;
          first = null;
          return token;
        }
        try {
          return (await credential(room)).token;
        } catch (error) {
          if (error.status === 401 || error.status === 403) {
            queueMicrotask(() => {
              if (session !== current) return;
              leave({ clear: true });
              status('Accès retiré.');
            });
          }
          return '';
        }
      },
      onAuthenticationFailed() {
        markState(current);
      },
      onAuthenticated() {
        current.online = true;
        markState(current);
      },
      onClose({ event }) {
        current.online = false;
        markState(current);
        if (event?.code === 4003) {
          void credential(room).catch(error => {
            if (session !== current || ![401,403].includes(error.status)) return;
            leave({ clear: true });
            status('Accès retiré.');
          });
        }
      },
      onSynced({ state }) {
        if (state) provider.sendStateless('checkpoint');
      },
      async onStateless({ payload }) {
        if (session !== current || !current.online) return;
        if (payload === 'unsaved') {
          status('Base indisponible · non enregistré');
          return;
        }
        if (!/^saved:[a-f0-9]{64}$/.test(payload)) return;
        const revision = current.revision;
        const hash = await savedHash(doc);
        if (session === current && current.online && current.revision === revision && payload === 'saved:' + hash) {
          status('Enregistré dans la base');
        }
      },
    });
    current.provider = provider;
    provider.setAwarenessField('user', { name: initial.identity.name, avatar: initial.identity.avatar, color: initial.identity.color,
      colorLight: initial.identity.color + '33' });
    provider.awareness.on('change', () => showParticipants(provider.awareness));
    showParticipants(provider.awareness);
    current.undo = new Y.UndoManager(text);
    current.view = new EditorView({
      parent: $('editor'),
      state: EditorState.create({
        doc: text.toString(),
        extensions: [
          lineNumbers(), python(), EditorView.lineWrapping,
          keymap.of([...yUndoManagerKeymap, ...defaultKeymap]),
          EditorState.changeFilter.of(transaction => !transaction.docChanged ||
            transaction.annotation(Transaction.remote) === true ||
            (transaction.newDoc.length <= 65536 && encoder.encode(transaction.newDoc.toString()).length <= 65536 &&
              Y.encodeStateAsUpdate(doc).byteLength <= 240 * 1024)),
          yCollab(text, provider.awareness, { undoManager: current.undo }),
        ],
      }),
    });
    doc.on('update', () => {
      current.revision++;
      markState(current);
    });
    current.timer = setInterval(() => {
      if (current.online && $('status').textContent !== 'Enregistré dans la base') provider.sendStateless('checkpoint');
    }, 1500);
    $('leave').disabled = false;
    $('room').disabled = true;
    $('recover').disabled = true;
    $('run').disabled = false;
    status('Connexion…');
  } catch {
    if (session) leave();
    $('join').disabled = false;
    status('Accès indisponible. Choisissez un compte de test autorisé.');
  }
};
$('leave').onclick = () => leave();

function send(type, more = {}) {
  frame.contentWindow.postMessage({ type, id: runId, ...more }, runnerOrigin);
}
$('run').onclick = () => {
  if (!session || running) return;
  const code = session.doc.getText('python').toString();
  running = true;
  runId++;
  $('console').textContent = '';
  $('run').disabled = true;
  $('stop').disabled = false;
  if (frame) {
    send('run', { code });
    return;
  }
  const id = runId;
  frame = document.createElement('iframe');
  frame.title = 'Moteur Python isolé';
  frame.allow = 'cross-origin-isolated ' + runnerOrigin;
  frame.src = runnerOrigin + '/';
  frame.onload = () => {
    if (running && id === runId) send('run', { code });
  };
  document.body.append(frame);
};
$('stop').onclick = () => send('stop');
$('stdin').onsubmit = event => {
  event.preventDefault();
  send('stdin', { text: $('input').value });
  $('input').value = '';
  $('stdin').hidden = true;
};
addEventListener('message', ({ source, origin, data }) => {
  if (!frame || source !== frame.contentWindow || origin !== runnerOrigin || !running || data?.id !== runId) return;
  if (data.type === 'output' && typeof data.text === 'string' && data.text.length <= 16_384) print(data.text);
  if (data.type === 'input') {
    $('stdin').hidden = false;
    $('input').focus();
  }
  if (data.type === 'done' && typeof data.message === 'string' && data.message.length <= 2048) {
    print('\n' + data.message);
    running = false;
    $('stdin').hidden = true;
    $('run').disabled = !session;
    $('stop').disabled = true;
  }
});
