import { createRelay } from './relay.mjs';
import { startRunner } from './runner-server.mjs';
import { practiceEnsembleConfig } from '../backend/services/practice-ensemble-config.js';
import { ensembleEnabled, ensembleReady, roomAccess, starterFor } from '../backend/services/practice-ensemble.js';

const config = practiceEnsembleConfig();
const database = new URL(process.env.DATABASE_URL);
if (!config || !ensembleEnabled() || database.hostname !== '127.0.0.1' || !/^\/ensemble_qa_[a-z0-9_]+$/.test(database.pathname)) {
  throw new Error('Phase 4C requires a disposable local ensemble_qa database');
}
const db = (await import('../backend/config/db.js')).default;
if (!await ensembleReady(db)) throw new Error('Apply the pending room migration only to this disposable database');
const relay = createRelay({db, origin:config.origin, key:config.key,
  authorize:(room,student)=>roomAccess(db,room.slice(5),student),
  initialSource:room=>starterFor(db,room.slice(5)),
});
relay.server.listen(Number(new URL(config.socket).port),'127.0.0.1');
const runner = startRunner({port:Number(new URL(config.runner).port),parentOrigin:config.origin});
async function stop() {
  runner.close();
  await relay.close();
  await db.end();
}
process.once('SIGINT',stop);
process.once('SIGTERM',stop);
