import { Router } from 'express';
import { fileURLToPath } from 'node:url';
import { createHmac, randomUUID } from 'node:crypto';
import pool from '../config/db.js';
import { authApiMiddleware } from '../middleware/requireAuth.js';
import { authRateLimit } from '../middleware/authRateLimit.js';
import { socialPilotGate } from '../services/social/flags.js';
import { requireUuid, SocialError } from '../services/social/db.js';
import * as practice from '../services/practice-ensemble.js';
import { practiceEnsembleConfig } from '../services/practice-ensemble-config.js';

export function createPracticeEnsembleRouter(db = pool) {
  const router = Router();
  const api = Router();
  const handle = fn => async (req,res,next) => {
    try { await fn(req,res,next); }
    catch (error) {
      if (error instanceof SocialError) return res.status(error.status).json({ error:error.message, code:error.code });
      console.error('[practice-ensemble]', error.code || error.name);
      res.status(503).json({error:'Mode Ensemble momentanément indisponible.'});
    }
  };
  router.use('/api/practice-ensemble', (req,res,next) => {
    req.ensembleConfig = practiceEnsembleConfig();
    if (!req.ensembleConfig || !practice.ensembleEnabled()) return res.sendStatus(404);
    res.set('Cache-Control','private, no-store');
    next();
  },authApiMiddleware,socialPilotGate,handle(async (req,res,next) => {
    if (req.method !== 'GET' && req.get('origin') !== req.ensembleConfig.origin) return res.sendStatus(403);
    if (!await practice.ensembleReady(db)) return res.sendStatus(404);
    next();
  }),authRateLimit(240,60_000,req=>req.user.id),api);
  const user = req=>req.user.id;
  const room = req=>requireUuid(req.params.room);
  const id = req=>requireUuid(req.params.id);
  api.get('/editor-v2.js',handle(async (req,res) => {
    res.sendFile(fileURLToPath(new URL('../../collaboration/dist/room-editor-v2.js',import.meta.url)),
      error => { if(error && !res.headersSent) res.sendStatus(503); });
  }));
  api.get('/rooms',handle(async (req,res)=>res.json(await practice.listRooms(db,user(req)))));
  api.post('/rooms',handle(async (req,res)=>res.status(201).json(await practice.createRoom(db,user(req),req.body?.starter))));
  api.get('/rooms/:room',handle(async (req,res)=>res.json(await practice.roomInfo(db,room(req),user(req)))));
  api.get('/rooms/:room/candidates',handle(async (req,res)=>res.json(await practice.candidates(db,room(req),user(req),req.query))));
  api.post('/rooms/:room/invitations',handle(async (req,res)=>res.status(201).json(await practice.invite(db,room(req),user(req),requireUuid(req.body?.studentId)))));
  api.get('/invitations/:id',handle(async (req,res)=>res.json(await practice.invitationInfo(db,id(req),user(req)))));
  for (const action of ['accept','decline','cancel']) {
    api.post('/invitations/:id/'+action,handle(async (req,res)=>res.json(await practice.respond(db,id(req),user(req),action))));
  }
  for (const action of ['leave','close','remove']) {
    api.post('/rooms/:room/'+action,handle(async (req,res)=>res.json(await practice.changeMembership(db,room(req),user(req),action,
      action==='remove'?requireUuid(req.body?.studentId):user(req)))));
  }
  api.post('/rooms/:room/credential',handle(async (req,res)=>{
    const identity = await practice.roomAccess(db,room(req),user(req));
    if (!identity) return res.sendStatus(403);
    const document = 'room-'+room(req);
    const body=Buffer.from(JSON.stringify({aud:req.ensembleConfig.audience, room:document, sub:user(req), exp:Date.now()+45000, nonce:randomUUID()})).toString('base64url');
    const sig=createHmac('sha256',req.ensembleConfig.key).update(body).digest('base64url');
    res.json({document,url:req.ensembleConfig.socket+'/'+document,runner:req.ensembleConfig.runner,token:body+'.'+sig,identity});
  }));
  api.get('/copies',handle(async(req,res)=>res.json(await practice.personalCopies(db,user(req)))));
  api.get('/copies/:id',handle(async(req,res)=>res.json(await practice.personalCopies(db,user(req),id(req)))));
  api.put('/rooms/:room/copies/:id',handle(async(req,res)=>res.json(await practice.saveCopy(db,room(req),user(req),id(req),req.body?.source))));
  return router;
}
export default createPracticeEnsembleRouter();
