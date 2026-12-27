import {runMigrations} from './migration-runner-fixture.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import pg from 'pg';
import ejs from 'ejs';
import * as access from '../utils/offerAccess.js';
import { safeReturnPath } from '../utils/returnPath.js';
import { withTimedOfferBrowser } from './timed-offer-browser.js';

test('campaign return paths remain restricted to local known URLs', () => {
  for (const value of ['/session', '/session/3eme-info', '/session/bac-sciences']) assert.equal(safeReturnPath(value), value);
  for (const value of ['//evil.test', '/session/../admin', '/session/admin', '/session/login', '/session/register', '/session/api', '/session/admin/questions', '/session/slug#evil', '/session/%2fadmin']) assert.equal(safeReturnPath(value), null);
});

test('aborted visual transitions are handled on outgoing and incoming navigation', async () => {
  const listeners = {};
  vm.runInNewContext(await readFile(new URL('../public/js/auth-transitions.js', import.meta.url), 'utf8'), {
    window: { addEventListener: (name, handler) => { listeners[name] = handler; } },
    location: { origin: 'https://synthetic.test' }, URL
  });
  for (const name of ['pageswap', 'pagereveal']) {
    let handled = 0, skipped = 0;
    listeners[name]({ viewTransition: { ready: { catch: () => { handled++; } }, skipTransition: () => { skipped++; } },
      activation: { entry: { url: 'https://synthetic.test/session/3eme-info' } } });
    assert.ok(handled > 0);
    assert.equal(skipped, name === 'pageswap' ? 1 : 0);
  }
});

test('free funnel on disposable PostgreSQL: guest proof, ownership, occurrences and public UI', {
  skip: !process.env.BUGI_QA_POSTGRES_PORT, timeout: 120000
}, async t => {
  const connection = { host: '127.0.0.1', port: Number(process.env.BUGI_QA_POSTGRES_PORT), user: 'bugi_qa', password: 'bugi-synthetic-local-only', ssl: false };
  const maintenance = new pg.Pool({ ...connection, database: 'postgres' });
  const name = 'free_funnel_' + randomUUID().replaceAll('-', '');
  const keys = ['DATABASE_URL', 'DB_SSL', 'JWT_SECRET', 'CLOUDFLARE_ACCOUNT_ID', 'R2_ACCESS_KEY', 'R2_SECRET_KEY', 'R2_BUCKET'];
  const beforeEnv = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  let db, server, routePool;
  const emails = [], zoomCalls = [], zoomDeletes = [], zoomUpdates = [];
  try {
    await maintenance.query(`CREATE DATABASE "${name}"`);
    db = new pg.Pool({ ...connection, database: name });
    await db.query(await readFile(new URL('../../database/schema_postgres.sql', import.meta.url), 'utf8'));
    const databaseUrl = `postgresql://${connection.user}:${connection.password}@127.0.0.1:${connection.port}/${name}`;
    // Rehearse upgrading the pre-promotion database before testing the new release.
    const files=new Map();for(const file of await readdir(new URL('../../database/migrations/',import.meta.url)))if(file.endsWith('.sql')&&!['202611250004_free_session_funnel.sql','202611260005_free_campaign_public_occurrence.sql'].includes(file))files.set(file,await readFile(new URL('../../database/migrations/'+file,import.meta.url),'utf8'));
    const themeFile='202612190001_dashboard_theme.sql';
    const beforeTheme=new Map([...files].filter(([file])=>file<themeFile));
    assert.equal((await runMigrations(db,beforeTheme)).code,0);
    const probe=await db.connect();
    try {
      await probe.query('BEGIN');
      await probe.query(files.get(themeFile));
      assert.equal((await probe.query('SELECT active_theme FROM platform_settings')).rows[0].active_theme,'default');
      await assert.rejects(probe.query("UPDATE platform_settings SET active_theme='invalid'"),{code:'23514'});
    } finally {
      await probe.query('ROLLBACK');
      probe.release();
    }
    await db.query('UPDATE platform_settings SET winter_theme_enabled=true');
    assert.equal((await runMigrations(db,files)).code,0);
    assert.equal((await db.query('SELECT active_theme FROM platform_settings')).rows[0].active_theme,'winter');
    await db.query("UPDATE platform_settings SET active_theme='default',winter_theme_enabled=false");
    const oldUser=(await db.query("INSERT INTO users(email,name,password_hash,email_verified,balance) VALUES('old-free@example.invalid','Historical','old-hash',true,123.45) RETURNING id")).rows[0].id;
    const oldCampaign=(await db.query('SELECT id FROM free_sessions WHERE is_default')).rows[0].id;
    const oldSession=(await db.query("INSERT INTO live_sessions(free_session_id,title,scheduled_at,status) VALUES($1,'Old session',now()-interval '10 days','completed') RETURNING id",[oldCampaign])).rows[0].id;
    await db.query("INSERT INTO free_session_participants(free_session_id,user_id,source,score,total) VALUES($1,$2,'existing_student',1,2)",[oldCampaign,oldUser]);
    const beforeLegacy=(await db.query('SELECT to_jsonb(p) AS row FROM free_session_participants p WHERE user_id=$1',[oldUser])).rows;
    const missingDependency=new Map(files);
    missingDependency.set('202611260005_free_campaign_public_occurrence.sql',await readFile(new URL('../../database/migrations/202611260005_free_campaign_public_occurrence.sql',import.meta.url),'utf8'));
    assert.notEqual((await runMigrations(db,missingDependency)).code,0,'publication migration refuses missing guest/reservation dependency');
    assert.equal((await db.query("SELECT count(*)::int n FROM information_schema.columns WHERE table_schema='public' AND table_name='free_sessions' AND column_name='published_occurrence_id'")).rows[0].n,0);
    const funnelFile='202611250004_free_session_funnel.sql';files.set(funnelFile,await readFile(new URL('../../database/migrations/'+funnelFile,import.meta.url),'utf8'));
    const aliasFile='202611260002_free_session_slug_aliases.sql';files.set(aliasFile,await readFile(new URL('../../database/migrations/'+aliasFile,import.meta.url),'utf8'));
    const applied=await runMigrations(db,files);assert.equal(applied.code,0,applied.logs.join('\n'));
    const repeated=await runMigrations(db,files);assert.equal(repeated.code,0);assert.ok(repeated.logs.some(line=>line==='[migrate] already applied: '+funnelFile));
    assert.equal((await db.query('SELECT count(*)::int AS n FROM schema_migrations WHERE filename=$1',[funnelFile])).rows[0].n,1);
    assert.deepEqual((await db.query('SELECT to_jsonb(p) AS row FROM free_session_participants p WHERE user_id=$1',[oldUser])).rows,beforeLegacy);
    assert.equal((await db.query('SELECT free_reservation_required FROM live_sessions WHERE id=$1',[oldSession])).rows[0].free_reservation_required,false);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM free_session_attempts')).rows[0].n,0);
    await db.query(await readFile(new URL('../../database/migrations/202611200002_extend_live_session_access.sql',import.meta.url),'utf8'));
    Object.assign(process.env, { DATABASE_URL: databaseUrl, DB_SSL: 'false', JWT_SECRET: 'synthetic-free-funnel',
      CLOUDFLARE_ACCOUNT_ID: 'synthetic', R2_ACCESS_KEY: 'synthetic', R2_SECRET_KEY: 'synthetic', R2_BUCKET: 'synthetic' });
    const createUser = async (email, role = 'user', verified = true) => (await db.query(`INSERT INTO users(email,name,password_hash,role,email_verified,phone,class,branch,balance)
      VALUES($1,'Student','original-password-hash',$2,$3,'22123456','bac','sciences',300) RETURNING *`, [email, role, verified])).rows[0];
    const admin = await createUser('admin@example.invalid', 'admin'), existing = await createUser('existing@example.invalid');
    const stranger = await createUser('stranger@example.invalid');
    const campaign = (await db.query("UPDATE free_sessions SET title='Découvre ton informatique',subject='Informatique' WHERE is_default RETURNING *")).rows[0];
    const mc = (await db.query(`INSERT INTO session_questions(text,type,options,correct_answer,explanation,free_session_id)
      VALUES('Une question en français et بالعربية','multiple_choice','[{"id":"a","label":"Choix A"},{"id":"b","label":"Choix B"}]','"a"','SECRET EXPLANATION',$1) RETURNING id`, [campaign.id])).rows[0].id;
    const ordering = (await db.query(`INSERT INTO session_questions(text,type,options,correct_answer,free_session_id,order_index)
      VALUES('Mets ces étapes dans le bon ordre','drag_drop','[{"id":"1","label":"Étape un"},{"id":"2","label":"Étape deux"}]','["2","1"]',$1,1) RETURNING id`, [campaign.id])).rows[0].id;
    let failCreate=false,failReschedule=false;
    const zoom = {
      createZoomMeeting: async input => { if(failCreate)throw new Error('synthetic Zoom outage');zoomCalls.push(input); return { zoom_meeting_id: String(1000 + zoomCalls.length), zoom_join_url: 'https://zoom.us/j/synthetic', zoom_start_url: 'PRIVATE-HOST', zoom_password: 'synthetic' }; },
      deleteZoomMeeting: async id => zoomDeletes.push(id), rescheduleZoomMeeting: async (...args) => {if(failReschedule)throw new Error('synthetic Zoom outage');zoomUpdates.push(args);}
    };
    let googlePayload = { sub: 'google-new', email: 'google-new@gmail.com', email_verified: true, name: 'Google Student' };
    async function loadRoute(file) {
      const context = vm.createContext({ process: { env: { ...process.env, GOOGLE_CLIENT_ID: 'synthetic-client' } }, console, Buffer });
      const source = new vm.SourceTextModule(await readFile(new URL('../routes/' + file + '.js', import.meta.url), 'utf8'), { context, initializeImportMeta:meta=>{meta.url=new URL('../routes/'+file+'.js',import.meta.url).href;} });
      await source.link(async specifier => {
        const values = specifier === '../config/db.js' ? { default: db }
          : specifier === '../services/email.js' ? {
              sendPlacementVerificationEmail: async (email, token) => emails.push({ email, token }),
              generateVerificationToken:()=>({token:randomUUID().replaceAll('-','').repeat(2),expiresAt:new Date(Date.now()+86400000)}),
              sendVerificationEmail:async(email,name,token)=>emails.push({email,token,accountVerification:true}),
              sendPasswordResetEmail:async()=>{},sendPasswordChangedEmail:async()=>{}
            }
          : specifier === '../services/sessions.js' ? { ...await import('../services/sessions.js'), startSession: async (_db, res, user) => res.cookie('synta_access', jwt.sign(user, process.env.JWT_SECRET)) }
          : specifier === '../utils/zoomClient.js' ? zoom
          : specifier === 'google-auth-library' ? { OAuth2Client: class { async verifyIdToken() { return { getPayload: () => googlePayload }; } } }
          : await import(specifier.startsWith('.') ? new URL(specifier, new URL('../routes/' + file + '.js', import.meta.url)).href : specifier);
        return new vm.SyntheticModule(Object.keys(values), function () { for (const [key, value] of Object.entries(values)) this.setExport(key, value); }, { context });
      });
      await source.evaluate(); return source.namespace.default;
    }
    const app = express(); app.set('trust proxy','loopback'); app.set('views',fileURLToPath(new URL('../views',import.meta.url)));app.set('view engine','ejs');app.locals.googleClientId='synthetic-client'; app.use(express.json({ limit: '128kb' }), cookieParser());
    app.use('/api/session', await loadRoute('session')); app.use(await loadRoute('google-auth'));
    routePool = (await import('../config/db.js')).default;
    await (await import('../services/live-features.js')).detectLiveFeatures(db);
    app.use(await loadRoute('auth-api'));
    app.use((await import('../routes/timed-offers.js')).default);
    app.use('/api/purchase',(await import('../routes/purchase.js')).default);
    app.use((await import('../routes/admin-api.js')).default);
    app.use('/api/courses',(await import('../routes/courses.js')).default);
    app.use('/api/live', (await import('../routes/live.js')).default);
    app.use((await import('../routes/user-api.js')).default);
    app.use(express.static(fileURLToPath(new URL('../public', import.meta.url))));
    app.use(await loadRoute('pages'));
    app.use('/api/offers',(await import('../routes/offers.js')).default);
    server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
    const origin = 'http://127.0.0.1:' + server.address().port;
    const token = user => jwt.sign({ id: user.id, role: user.role }, process.env.JWT_SECRET);
    const jar = user => new Map(user ? [['synta_access', token(user)]] : []);
    const visitorIps=new WeakMap();let visitorNumber=0;
    async function call(path, cookies = new Map(), body, method = body ? 'POST' : 'GET') {
      // Separate synthetic visitors keep the real rate limiter enabled without
      // treating every independent test student as one loopback attacker.
      if(!visitorIps.has(cookies))visitorIps.set(cookies,'192.0.2.'+(++visitorNumber));
      const response = await fetch(origin + path, { method, redirect: 'manual', headers: { 'X-Forwarded-For':visitorIps.get(cookies), Cookie: [...cookies].map(([key, value]) => key + '=' + value).join('; '), 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
      for (const value of response.headers.getSetCookie()) { const pair = value.split(';')[0], index = pair.indexOf('='); cookies.set(pair.slice(0, index), pair.slice(index + 1)); }
      return response;
    }
    const adminJar = jar(admin), existingJar = jar(existing), visitor = jar();
    await t.test('dashboard theme: persistent, admin-only, strict selection and same-origin writes',async()=>{
      const path='/api/admin/settings/theme';
      const write=(user,value)=>fetch(origin+path,{method:'PUT',headers:{
        Cookie:'synta_access='+token(user),'Content-Type':'application/json',
        'X-Requested-With':'XMLHttpRequest'},body:JSON.stringify({active_theme:value})});
      const read=async()=> (await (await call(path,adminJar)).json()).active_theme;
      assert.equal(await read(),'default');
      assert.equal((await call(path,visitor,{},'PUT')).status,401);
      assert.equal((await write(existing,'ramadan')).status,403);
      assert.equal((await call(path,adminJar,{active_theme:'winter'},'PUT')).status,403);
      assert.equal((await write(admin,'invalid')).status,400);
      assert.equal((await write(admin,'ramadan')).status,200);
      assert.equal(await read(),'ramadan');
      // A new process reads the same value with an empty module cache.
      await promisify(execFile)(process.execPath,['--input-type=module','-e',
        "import db from './config/db.js'; import {dashboardTheme} from './services/dashboard-theme.js'; if(await dashboardTheme(db)!=='ramadan')process.exitCode=1; await db.end()"],
        {cwd:fileURLToPath(new URL('../',import.meta.url)),env:{...process.env,DATABASE_URL:databaseUrl,DB_SSL:'false'}});
      assert.equal((await db.query('SELECT winter_theme_enabled FROM platform_settings')).rows[0].winter_theme_enabled,false);
      assert.equal((await write(admin,'default')).status,200);
      assert.equal(await read(),'default');
    });
    await t.test('incomplete students must finish their saved profile before accessing learning',async()=>{
      const {configureAccountChecks}=await import('../middleware/requireAuth.js');
      configureAccountChecks(db);
      try {
        const student=await createUser('unfinished@example.invalid');
        const cookies=jar(student);
        await db.query('UPDATE users SET phone=NULL WHERE id=$1',[student.id]);
        const badge=async()=> {
          const response=await call('/api/admin/students?searchTerm=unfinished',adminJar);
          assert.equal(response.status,200);
          return (await response.json()).data.find(row=>row.id===student.id).profile_incomplete;
        };
        assert.equal(await badge(),true);
        assert.equal((await call('/app/calendar',cookies)).headers.get('location'),'/auth/complete-profile?next=%2Fapp%2Fcalendar');
        assert.equal((await call('/api/user/me',cookies)).status,403);
        assert.match((await call('/api/live/'+randomUUID()+'/join',cookies)).headers.get('location'),/^\/auth\/complete-profile\?next=/);
        const submit=body=>call('/api/auth/complete-profile',cookies,body);
        assert.equal((await submit({user_class:'bac',user_branch:'sciences'})).status,400);
        assert.equal((await submit({phone:'22334455',user_class:'bac',user_branch:'lettres'})).status,400);
        if(process.env.TIMED_QA_CHROME)await withTimedOfferBrowser(process.env.TIMED_QA_CHROME,origin,async({command,evaluate,until})=>{
          await command('Network.setCookie',{name:'synta_access',value:token(student),url:origin,httpOnly:true});
          await command('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
          await command('Page.navigate',{url:origin+'/app/calendar'});
          await until(()=>evaluate("location.pathname==='/auth/complete-profile' && !!document.querySelector('#userBranch:disabled')"),'profile form');
          assert.equal(await evaluate("document.querySelector('#userBranch').value"),'sciences');
          await evaluate("document.querySelector('#phone').value='22334455';document.querySelector('#completeProfileForm').requestSubmit()");
          await until(()=>evaluate("location.pathname==='/app/calendar'"),'return to calendar');
        });
        else assert.equal((await submit({phone:'22334455',user_class:'bac',user_branch:'sciences'})).status,200);
        assert.equal(await badge(),false);
        assert.equal((await call('/api/user/me',cookies)).status,200);
        assert.equal((await call('/auth/complete-profile',cookies)).headers.get('location'),'/dashboard');
        if(process.env.TIMED_QA_CHROME) {
          const legacy=await createUser('legacy-profile@example.invalid');
          const hash=await (await import('bcrypt')).default.hash('local-profile-test',4);
          await db.query('UPDATE users SET password_hash=$1,class=NULL,branch=NULL WHERE id=$2',[hash,legacy.id]);
          await withTimedOfferBrowser(process.env.TIMED_QA_CHROME,origin,async({open,evaluate,until})=>{
            await open('/login','',1440);
            await evaluate("document.querySelector('#email').value='legacy-profile@example.invalid';document.querySelector('#password').value='local-profile-test';document.querySelector('#loginForm').requestSubmit()");
            await until(()=>evaluate("location.pathname==='/auth/complete-profile' && document.querySelector('#phone')?.readOnly"),'desktop profile after email login');
            assert.equal(await evaluate("document.querySelector('#phone').value"),'22123456');
            await evaluate("document.querySelector('#userClass').value='bac';document.querySelector('#userBranch').value='mathematiques';document.querySelector('#completeProfileForm').requestSubmit()");
            await until(()=>evaluate("location.pathname==='/dashboard' && document.readyState==='complete'"),'dashboard after completing class and section');
          });
          assert.deepEqual((await db.query('SELECT phone,class,branch FROM users WHERE id=$1',[legacy.id])).rows[0],{phone:'22123456',class:'bac',branch:'mathematiques'});
        }
      } finally {configureAccountChecks(null);}
    });
    const independentCampaigns=[];
    const startPath = '/api/session/guest/start', submitPath = '/api/session/guest/submit';
    const firstStart = new Date(Date.now() + 86400000).toISOString(), secondStart = new Date(Date.now() + 172800000).toISOString();
    const createOccurrence = async startTime => {
      const id = randomUUID(), input = { id, startTime, duration: 60 };
      const path = '/api/session/admin/campaigns/' + campaign.id + '/occurrences';
      assert.equal((await call(path, existingJar, input)).status, 403);
      const response = await call(path, adminJar, input); assert.equal(response.status, 201, await response.clone().text());
      assert.equal((await call(path, adminJar, input)).status, 201); return (await response.json()).session;
    };
    const one = await createOccurrence(firstStart), two = await createOccurrence(secondStart);
    assert.equal((await call('/api/live/session/'+oldSession,jar({id:oldUser,role:'user'}))).status,200);
    await db.query('UPDATE live_sessions SET granted_student_ids=$2 WHERE id=$1',[one.id,[stranger.id]]);
    assert.equal((await call('/api/live/session/'+one.id,jar(stranger))).status,404,'invitations cannot bypass free-occurrence reservations');
    await db.query('UPDATE live_sessions SET granted_student_ids=NULL WHERE id=$1',[one.id]);
    assert.equal(zoomCalls.length, 2);

    await t.test('guest scoring is private, snapshotted, resumable and immutable', async () => {
      const response = await call(startPath, visitor, { slug: campaign.slug }); assert.equal(response.status, 200);
      const data = await response.json(); assert.equal(data.questions.length, 2);
      assert.ok(!JSON.stringify(data).includes('correct_answer')); assert.ok(!JSON.stringify(data).includes('SECRET EXPLANATION'));
      assert.equal((await (await call(startPath, visitor, { slug: campaign.slug })).json()).attempt.id, data.attempt.id);
      await db.query('UPDATE session_questions SET correct_answer=$2 WHERE id=$1', [mc, '"b"']);
      const submitted = await (await call(submitPath, visitor, { slug: campaign.slug, answers: { [mc]: 'a', [ordering]: ['2', '1'] }, score: 999 })).json();
      assert.equal(submitted.attempt.score, 2); assert.equal(submitted.attempt.level, 'advanced');
      assert.equal((await (await call(submitPath, visitor, { slug: campaign.slug, answers: {} })).json()).attempt.score, 2);
      await assert.rejects(db.query('UPDATE free_session_attempts SET score=0 WHERE id=$1', [data.attempt.id]), { code: '23514' });
      const anonymous = await call('/api/session/guest/claim', visitor, { slug: campaign.slug, occurrenceId: one.id }); assert.equal(anonymous.status, 401);
      assert.equal((await call('/api/live/session/' + one.id, jar(stranger))).status, 404);
    });

    let created;
    await t.test('result survives email proof and exactly-once account activation on another device', async () => {
      const response = await call('/api/session/register', visitor, { slug: campaign.slug, full_name: 'New student', email: 'new@example.invalid', phone: '22123456', track: '2eme', branch: 'informatique', occurrenceId: one.id });
      assert.equal(response.status, 202, await response.clone().text()); assert.equal(emails.length, 1);
      const anotherDevice = jar();
      assert.equal((await call('/api/session/verify', anotherDevice, { token: emails[0].token })).status, 200);
      assert.equal((await call('/api/session/verify', anotherDevice, { token: emails[0].token })).status, 400);
      const results = await Promise.all([1, 2].map(() => call('/api/session/set-password', anotherDevice, { password: 'secure-test-password' })));
      assert.deepEqual(results.map(result => result.status).sort(), [200, 409]);
      created = (await db.query("SELECT * FROM users WHERE email='new@example.invalid'")).rows[0];
      assert.equal(created.class, '2eme'); assert.equal(created.branch, 'informatique'); assert.equal(created.signup_source, 'free_session');
      assert.equal((await db.query('SELECT count(*)::int AS n FROM free_session_reservations WHERE user_id=$1', [created.id])).rows[0].n, 1);
      assert.equal((await call('/api/live/session/' + one.id, jar(created))).status, 200);
      assert.equal((await call('/api/live/session/' + two.id, jar(created))).status, 404);
      assert.equal((await call('/api/live/' + one.id + '/join', jar(created))).status, 403);
      await db.query("UPDATE live_sessions SET scheduled_at=now()+interval '4 minutes' WHERE id=$1", [one.id]);
      assert.equal((await call('/api/live/' + one.id + '/join', jar(created))).status, 302);
      await db.query('UPDATE live_sessions SET scheduled_at=$2 WHERE id=$1', [one.id, firstStart]);
      const stolenJar = new Map(visitor); stolenJar.set('synta_access', token(existing));
      assert.equal((await call('/api/session/guest/claim', stolenJar, { slug: campaign.slug, occurrenceId: one.id, userId: created.id })).status, 403);
      assert.equal((await db.query('SELECT count(*)::int AS n FROM enrollments WHERE user_id=$1', [created.id])).rows[0].n, 0);
    });

    await t.test('per-date duplicate protection, reuse policy and occurrence audit preserve history', async () => {
      const userJar = jar(created), reservePath = '/api/session/member/reserve';
      assert.equal((await call(reservePath, userJar, { slug: campaign.slug, occurrenceId: two.id })).status, 409);
      const settingsPath = '/api/session/admin/campaigns/' + campaign.id + '/funnel-settings';
      assert.equal((await call(settingsPath, adminJar, { reuse: true, intermediate: 50, advanced: 80 }, 'PUT')).status, 200);
      const results = await Promise.all([1, 2].map(() => call(reservePath, userJar, { slug: campaign.slug, occurrenceId: two.id })));
      assert.ok(results.every(result => result.status === 200));
      assert.equal((await db.query('SELECT count(*)::int AS n FROM free_session_reservations WHERE user_id=$1', [created.id])).rows[0].n, 2);
      const changePath = '/api/session/admin/campaigns/' + campaign.id + '/occurrences/' + two.id;
      const changedTime = new Date(Date.now() + 259200000).toISOString();
      failReschedule=true;assert.equal((await call(changePath,adminJar,{action:'rescheduled',expectedStartTime:secondStart,startTime:changedTime},'PATCH')).status,500);failReschedule=false;
      assert.equal((await db.query('SELECT scheduled_at FROM live_sessions WHERE id=$1',[two.id])).rows[0].scheduled_at.toISOString(),secondStart);
      const { setSessionEmailSender } = await import('../services/session-changes.js');
      const sessionMails = [];
      setSessionEmailSender(async messages => { sessionMails.push(...messages); return { refused: 0 }; });
      const { email_verified: wasVerified } = (await db.query('SELECT email_verified FROM users WHERE id=$1', [created.id])).rows[0];
      await db.query('UPDATE users SET email_verified=true WHERE id=$1', [created.id]);
      assert.equal((await call(changePath, adminJar, { action: 'rescheduled', expectedStartTime: secondStart, startTime: changedTime }, 'PATCH')).status, 200);
      assert.equal(zoomUpdates.length, 1);
      assert.equal((await db.query('SELECT count(*)::int AS n FROM notifications WHERE user_id=$1', [created.id])).rows[0].n, 1);
      assert.equal((await call(changePath, adminJar, { action: 'cancelled', expectedStartTime: changedTime }, 'PATCH')).status, 200);
      assert.equal((await db.query("SELECT count(*)::int AS n FROM notifications WHERE user_id=$1 AND title='Séance annulée'", [created.id])).rows[0].n, 1);
      await new Promise(resolve => setTimeout(resolve, 100));
      setSessionEmailSender(null);
      await db.query('UPDATE users SET email_verified=$2 WHERE id=$1', [created.id, wasVerified]);
      assert.deepEqual(sessionMails.map(mail => mail.subject.split(' :')[0]), ['Séance reportée', 'Séance annulée']);
      assert.equal((await call('/api/live/session/' + two.id, userJar)).status, 404);
      assert.equal((await db.query('SELECT count(*)::int AS n FROM free_session_occurrence_events WHERE live_session_id=$1', [two.id])).rows[0].n, 3);
      await assert.rejects(db.query("UPDATE free_session_occurrence_events SET event_type='created' WHERE live_session_id=$1", [two.id]), { code: '23514' });
      assert.equal((await db.query('SELECT count(*)::int AS n FROM free_session_reservations WHERE user_id=$1', [created.id])).rows[0].n, 2);
    });

    await t.test('Google refuses unverified email/account linking and retains verified identity safeguards', async () => {
      const vulnerable = await createUser('unverified@gmail.com', 'user', false);
      googlePayload = { sub: 'google-unverified', email: vulnerable.email, email_verified: true, name: 'Google' };
      assert.equal((await call('/api/auth/google', jar(), { credential: 'mock-google-token' })).status, 409);
      assert.equal((await db.query('SELECT google_id FROM users WHERE id=$1', [vulnerable.id])).rows[0].google_id, null);
      googlePayload.email_verified = false;
      assert.equal((await call('/api/auth/google', jar(), { credential: 'mock-google-token' })).status, 400);
      await db.query('UPDATE users SET email_verified=true WHERE id=$1', [vulnerable.id]); googlePayload.email_verified = true;
      assert.equal((await call('/api/auth/google', jar(), { credential: 'mock-google-token' })).status, 200);
      googlePayload.sub = 'different-google-owner';
      assert.equal((await call('/api/auth/google', jar(), { credential: 'mock-google-token' })).status, 409);
      assert.equal((await db.query('SELECT password_hash FROM users WHERE id=$1', [vulnerable.id])).rows[0].password_hash, vulnerable.password_hash);
    });

    await t.test('mocked Google registration saves the guest result after normal profile completion',async()=>{
      const googleCampaign=(await db.query("INSERT INTO free_sessions(slug,title,target_class,target_branch) VALUES('google-3eme','Google 3ème','3eme','informatique') RETURNING *")).rows[0];
      const q=(await db.query(`INSERT INTO session_questions(text,type,options,correct_answer,free_session_id) VALUES('Google question','multiple_choice','["a","b"]','"a"',$1) RETURNING id`,[googleCampaign.id])).rows[0].id;
      const googleGuest=jar();await call(startPath,googleGuest,{slug:googleCampaign.slug});
      await call(submitPath,googleGuest,{slug:googleCampaign.slug,answers:{[q]:'a'}});
      googlePayload={sub:'google-funnel-new',email:'google-funnel-new@gmail.com',email_verified:true,name:'Google new student'};
      const signed=await call('/api/auth/google',googleGuest,{credential:'mock-google-token'});assert.equal(signed.status,200);assert.equal((await signed.json()).needsOnboarding,true);
      assert.equal((await call('/api/session/guest/claim',googleGuest,{slug:googleCampaign.slug})).status,409);
      if(process.env.TIMED_QA_CHROME)await withTimedOfferBrowser(process.env.TIMED_QA_CHROME,origin,async({open,evaluate,until,command,errors})=>{
        for(const [name,value]of googleGuest)if(name.startsWith('synta_free_'))await command('Network.setCookie',{name,value,url:origin,path:'/api/session',httpOnly:true});
        await open('/auth/complete-profile',googleGuest.get('synta_access'),390);
        await command('Page.navigate',{url:origin+'/auth/complete-profile?next='+encodeURIComponent('/session/'+googleCampaign.slug)});
        await until(()=>evaluate("document.querySelector('#completeProfileForm')?.dataset.next==='/session/google-3eme' && Boolean(document.querySelector('[data-campaign-profile]'))"),'Google campaign profile');
        assert.equal(await evaluate("document.querySelector('#userClass').disabled && document.querySelector('#userClass').value==='3eme'"),true);
        assert.equal(await evaluate("document.querySelector('#userBranch').disabled && document.querySelector('#userBranch').value==='informatique'"),true);
        assert.equal(await evaluate("document.querySelector('#userClass').closest('.form-group').hidden && document.querySelector('#userBranch').closest('.form-group').hidden"),true);
        assert.equal(await evaluate('document.documentElement.scrollWidth>innerWidth+1'),false);
        assert.deepEqual(errors,[]);
      });
      assert.equal((await call('/api/session/member/profile',jar(),{slug:googleCampaign.slug,phone:'22123456'})).status,401);
      assert.equal((await call('/api/session/member/profile',googleGuest,{slug:googleCampaign.slug,phone:'22123456',user_class:'bac',user_branch:'sciences',userId:existing.id})).status,200);
      assert.equal((await call('/api/session/guest/claim',googleGuest,{slug:googleCampaign.slug})).status,200);
      assert.equal((await call('/api/session/guest/claim',googleGuest,{slug:googleCampaign.slug})).status,200);
      const user=(await db.query('SELECT signup_source,signup_free_session_id,class,branch FROM users WHERE email=$1',[googlePayload.email])).rows[0];
      assert.deepEqual(user,{signup_source:'free_session',signup_free_session_id:googleCampaign.id,class:'3eme',branch:'informatique'});
      await call('/api/auth/google',googleGuest,{credential:'mock-google-token'});
      assert.equal((await db.query('SELECT count(*)::int AS n FROM users WHERE email=$1',[googlePayload.email])).rows[0].n,1);
    });
    await t.test('provider creation failure leaves no occurrence or audit row',async()=>{
      const id=randomUUID();failCreate=true;
      assert.equal((await call('/api/session/admin/campaigns/'+campaign.id+'/occurrences',adminJar,{id,startTime:new Date(Date.now()+345600000).toISOString(),duration:60})).status,500);
      failCreate=false;assert.equal((await db.query('SELECT count(*)::int AS n FROM live_sessions WHERE id=$1',[id])).rows[0].n,0);
      assert.equal((await db.query('SELECT count(*)::int AS n FROM free_session_occurrence_events WHERE live_session_id=$1',[id])).rows[0].n,0);
    });

    await t.test('guest expiry and existing-member participation across campaigns preserve identity',async()=>{
      const memberGuest=jar(existing);
      const started=await (await call(startPath,memberGuest,{slug:campaign.slug})).json();
      await call(submitPath,memberGuest,{slug:campaign.slug,answers:{[mc]:'b',[ordering]:['2','1']}});
      assert.equal((await call('/api/session/guest/claim',memberGuest,{slug:campaign.slug,occurrenceId:one.id})).status,200);
      const original=(await db.query('SELECT * FROM users WHERE id=$1',[existing.id])).rows[0];
      const targeted=(await db.query("INSERT INTO free_sessions(slug,title,target_class,target_branch) VALUES('2eme-info','Découverte 2ème','2eme','informatique') RETURNING *")).rows[0];
      const q=(await db.query(`INSERT INTO session_questions(text,type,options,correct_answer,free_session_id) VALUES('Choix','multiple_choice','["a","b"]','"a"',$1) RETURNING id`,[targeted.id])).rows[0].id;
      await call(startPath,memberGuest,{slug:targeted.slug});await call(submitPath,memberGuest,{slug:targeted.slug,answers:{[q]:'a'}});
      assert.equal((await call('/api/session/guest/claim',memberGuest,{slug:targeted.slug})).status,200);
      assert.deepEqual((await db.query('SELECT * FROM users WHERE id=$1',[existing.id])).rows[0],original);
      assert.equal((await db.query('SELECT count(*)::int AS n FROM free_session_participants WHERE user_id=$1',[existing.id])).rows[0].n,2);
      const newVisitor=jar();await call(startPath,newVisitor,{slug:targeted.slug});await call(submitPath,newVisitor,{slug:targeted.slug,answers:{[q]:'a'}});
      assert.equal((await call('/api/session/register',newVisitor,{slug:targeted.slug,full_name:'Targeted student',email:'targeted@example.invalid',phone:'22123456',track:'bac',branch:'sciences'})).status,202);
      const targetMail=emails.find(mail=>mail.email==='targeted@example.invalid');await call('/api/session/verify',newVisitor,{token:targetMail.token});
      assert.equal((await call('/api/session/set-password',newVisitor,{password:'secure-test-password'})).status,200);
      const profile=(await db.query("SELECT class,branch FROM users WHERE email='targeted@example.invalid'")).rows[0];assert.deepEqual(profile,{class:'2eme',branch:'informatique'});
      const expired=jar();const prior=(await (await call(startPath,expired,{slug:campaign.slug})).json()).attempt;
      await db.query("UPDATE free_session_attempts SET created_at=now()-interval '3 hours',expires_at=now()-interval '1 hour' WHERE id=$1",[prior.id]);
      assert.equal((await call('/api/session/guest/status?slug='+campaign.slug,expired)).status,401);
      assert.equal((await call('/api/session/guest/submit',expired,{slug:campaign.slug,answers:{}})).status,401);
      assert.notEqual((await (await call(startPath,expired,{slug:campaign.slug})).json()).attempt.id,prior.id);
      assert.equal((await db.query('SELECT count(*)::int AS n FROM free_session_attempts WHERE id=$1',[prior.id])).rows[0].n,1);
    });

    await t.test('unlimited same-class campaigns keep URLs, questions, profiles, offers and dated reservations independent',async()=>{
      const create=async(slug,targetClass,targetBranch)=>{
        const body={slug,title:'Découverte '+slug,subject:'Informatique',description:'Révision indépendante',target_class:targetClass,target_branch:targetBranch,scheduled_at:null,duration_minutes:60,is_active:true,is_default:false};
        assert.equal((await call('/api/session/admin/campaigns',existingJar,body)).status,403);
        const response=await call('/api/session/admin/campaigns',adminJar,body);assert.equal(response.status,201,await response.clone().text());
        const row=(await response.json()).campaign;independentCampaigns.push(row);return row;
      };
      for(const slug of ['3eme-info-weekend','3eme-info-revision','3eme-info-introduction'])await create(slug,'3eme','informatique');
      await create('bac-sciences-weekend','bac','sciences');
      const allSections=await create('3eme-toutes-sections','3eme',null);
      assert.equal(allSections.target_branch,null);
      assert.equal(independentCampaigns.filter(row=>row.target_class==='3eme').length,4);
      const questionIds=[];
      for(const row of independentCampaigns){
        const response=await call('/api/session/admin/questions',adminJar,{campaignId:row.id,text:'Question '+row.slug,type:'multiple_choice',options:['a','b'],correct_answer:'a',order_index:0});
        assert.equal(response.status,201,await response.clone().text());
        const questions=(await(await call('/api/session/questions?slug='+row.slug)).json()).questions;
        assert.equal(questions.length,1);assert.equal(questions[0].text,'Question '+row.slug);questionIds.push(questions[0].id);
        const page=await call('/session/'+row.slug);assert.equal(page.status,200);assert.ok((await page.text()).includes(row.title));
      }
      assert.equal(new Set(questionIds).size,independentCampaigns.length);
      const first=independentCampaigns[0],second=independentCampaigns[1],guest=jar(existing);
      const firstAttempt=(await(await call(startPath,guest,{slug:first.slug})).json()).attempt;
      const secondAttempt=(await(await call(startPath,guest,{slug:second.slug})).json()).attempt;
      assert.notEqual(firstAttempt.id,secondAttempt.id);
      assert.equal((await call(submitPath,guest,{slug:first.slug,answers:{[questionIds[1]]:'a'}})).status,400);
      assert.equal((await call(submitPath,guest,{slug:first.slug,answers:{[questionIds[0]]:'a'}})).status,200);
      assert.equal((await db.query('SELECT submitted_at FROM free_session_attempts WHERE id=$1',[secondAttempt.id])).rows[0].submitted_at,null);
      const profileBefore=(await db.query('SELECT * FROM users WHERE id=$1',[existing.id])).rows[0];
      assert.equal((await call('/api/session/member/profile',guest,{slug:first.slug,phone:'99123456',user_class:'1ere',user_branch:'lettres'})).status,200);
      assert.deepEqual((await db.query('SELECT * FROM users WHERE id=$1',[existing.id])).rows[0],profileBefore);
      const date=new Date(Date.now()+5*86400000).toISOString();
      const occurrence=async row=>{
        const response=await call('/api/session/admin/campaigns/'+row.id+'/occurrences',adminJar,{id:randomUUID(),startTime:date,duration:60});
        assert.equal(response.status,201,await response.clone().text());return(await response.json()).session;
      };
      const firstDate=await occurrence(first),secondDate=await occurrence(second);
      assert.notEqual(firstDate.id,secondDate.id);
      const meetings=(await db.query('SELECT zoom_meeting_id FROM live_sessions WHERE id=ANY($1)',[[firstDate.id,secondDate.id]])).rows;
      assert.equal(new Set(meetings.map(row=>row.zoom_meeting_id)).size,2);
      assert.equal((await call('/api/session/guest/claim',guest,{slug:first.slug,occurrenceId:secondDate.id})).status,409);
      assert.equal((await call('/api/session/guest/claim',guest,{slug:first.slug,occurrenceId:firstDate.id})).status,200);
      assert.equal((await call('/api/live/session/'+secondDate.id,guest)).status,404);
      const history=(await db.query('SELECT to_jsonb(a) row FROM free_session_attempts a WHERE id=$1',[firstAttempt.id])).rows;
      await db.query("UPDATE live_sessions SET status='completed' WHERE id=$1",[firstDate.id]);
      const future=await occurrence(first);assert.notEqual(future.id,firstDate.id);
      assert.deepEqual((await db.query('SELECT to_jsonb(a) row FROM free_session_attempts a WHERE id=$1',[firstAttempt.id])).rows,history);
      assert.equal((await db.query('SELECT count(*)::int n FROM free_session_reservations WHERE live_session_id=$1',[firstDate.id])).rows[0].n,1);
      assert.equal((await call('/api/session/register',jar(),{slug:campaign.slug,full_name:'Missing profile',email:'missing-profile@example.invalid',phone:'22123456'})).status,400);
      assert.equal((await db.query("SELECT count(*)::int n FROM session_registrations WHERE email='missing-profile@example.invalid'")).rows[0].n,0);
      assert.equal((await call('/api/session/register',jar(),{slug:allSections.slug,full_name:'Open section',email:'open-section@example.invalid',phone:'22123456',branch:'sciences'})).status,202);
      assert.deepEqual((await db.query("SELECT track,filier FROM session_registrations WHERE email='open-section@example.invalid'")).rows[0],{track:'3eme',filier:'sciences'});
      // Existing offer targeting consumes the exact saved users.class/users.branch fields.
      const eligible=(await db.query("INSERT INTO offers(title,fixed_price,target_classes,target_branches) VALUES('2ème Info compatible',60,ARRAY['2eme'],ARRAY['informatique']) RETURNING id")).rows[0].id;
      const other=(await db.query("INSERT INTO offers(title,fixed_price,target_classes,target_branches) VALUES('Bac only',60,ARRAY['bac'],ARRAY['sciences']) RETURNING id")).rows[0].id;
      const targeted=(await db.query("SELECT id FROM users WHERE email='targeted@example.invalid'")).rows[0];
      const {offers}=await(await call('/api/offers',jar({...targeted,role:'user'}))).json();
      assert.ok(offers.some(row=>row.id===eligible));assert.ok(!offers.some(row=>row.id===other));
      assert.equal((await db.query('SELECT count(*)::int n FROM enrollments WHERE user_id=$1',[targeted.id])).rows[0].n,0);
    });

    await t.test('historical slugs redirect directly, cannot be hijacked and survive concurrent admin renames',async()=>{
      const first=independentCampaigns[0],other=independentCampaigns[1];
      const update=(row,slug,is_active=true)=>call('/api/session/admin/campaigns/'+row.id,adminJar,{slug,title:row.title,description:row.description,subject:row.subject,target_class:row.target_class,target_branch:row.target_branch,scheduled_at:null,duration_minutes:60,is_active,is_default:false},'PUT');
      const before=(await db.query('SELECT to_jsonb(a) row FROM free_session_attempts a WHERE campaign_id=$1 ORDER BY id',[first.id])).rows;
      for(const slug of ['3eme-info-weekend-v2','3eme-info-weekend-v3'])assert.equal((await update(first,slug)).status,200);
      for(const old of [first.slug,'3eme-info-weekend-v2']){
        const response=await call('/session/'+old+'?utm_source=advert&next=https%3A%2F%2Fevil.invalid');
        assert.equal(response.status,302);assert.match(response.headers.get('cache-control'),/no-store/);assert.equal(response.headers.get('location'),'/session/3eme-info-weekend-v3?utm_source=advert&next=https%3A%2F%2Fevil.invalid');
        const meta=await(await call('/api/session/campaign?slug='+old)).json();assert.equal(meta.campaign.id,first.id);
      }
      assert.equal((await update(other,first.slug)).status,409);
      assert.equal((await update(first,first.slug)).status,200,'rename back to own old slug is allowed');
      const concurrent=await Promise.all([update(first,'3eme-info-concurrent-one'),update(first,'3eme-info-concurrent-two')]);
      assert.ok(concurrent.every(response=>response.status===200));
      const current=(await db.query('SELECT slug FROM free_sessions WHERE id=$1',[first.id])).rows[0].slug;
      for(const old of [first.slug,'3eme-info-weekend-v2','3eme-info-weekend-v3','3eme-info-concurrent-one','3eme-info-concurrent-two']){
        const response=await call('/session/'+old);assert.equal(response.status,old===current?200:302);
        if(old!==current)assert.equal(response.headers.get('location'),'/session/'+current);
      }
      const collisions=await Promise.all([update(other,'unique-shared-alias'),update(independentCampaigns[2],'unique-shared-alias')]);
      assert.deepEqual(collisions.map(response=>response.status).sort(),[200,409]);
      for(const slug of ['admin','api','login','register','//evil.invalid','https://evil.invalid'])assert.equal((await update(first,slug)).status,400);
      const multiBranch=await call('/api/session/admin/campaigns/'+first.id,adminJar,{slug:current,title:first.title,target_class:'3eme',target_branch:['informatique','sciences'],scheduled_at:null,duration_minutes:60,is_active:true,is_default:false},'PUT');
      assert.equal(multiBranch.status,400,'specific branch lists cannot be silently stored in target_branch TEXT');
      for(const slug of ['admin','api','login','register'])await assert.rejects(db.query('UPDATE free_sessions SET slug=$2 WHERE id=$1',[first.id,slug]),{code:'23514'});
      await assert.rejects(db.query('UPDATE free_session_slug_aliases SET free_session_id=$2 WHERE slug=$1',[first.slug,other.id]),{code:'23514'});
      assert.deepEqual((await db.query('SELECT to_jsonb(a) row FROM free_session_attempts a WHERE campaign_id=$1 ORDER BY id',[first.id])).rows,before);
      assert.equal((await update(first,current,false)).status,200);
      assert.equal((await update(other,first.slug)).status,409,'inactive campaigns keep their historical namespace');
      assert.equal((await call('/session/'+first.slug)).status,404);
      assert.equal((await call('/api/session/questions?slug='+first.slug)).status,404);
      assert.equal((await update(first,current,true)).status,200);
    });

    if(process.env.TIMED_QA_CHROME)await t.test('existing admin campaign editor includes responsive occurrence controls',async()=>{
      await withTimedOfferBrowser(process.env.TIMED_QA_CHROME,origin,async({open,evaluate,until,errors,screenshot})=>{
        for(const width of [360,390,1440]){
          await open('/admin/pages/free-session.html',token(admin),width);
          await until(()=>evaluate("typeof campaigns!=='undefined' && campaigns.length>0 && typeof loadCampaignFunnel==='function'"),'admin campaigns');
          await evaluate("selectCampaign('"+campaign.id+"')");
          await until(()=>evaluate("!document.querySelector('#campaign-funnel-manager').hidden && document.querySelector('#campaign-funnel-manager h2')"),'occurrence manager');
          assert.equal(await evaluate(`(() => {
            const rows=Array.from({length:60},(_,i)=>({full_name:'Test '+i,email:'test'+i+'@example.invalid'}));
            studentsData={participants:rows,pending:rows};
            renderStudents();
            const roster=document.querySelector('#student-roster');
            roster.classList.remove('expanded');
            document.querySelector('.student-jump').click();
            return getComputedStyle(document.body).overflowY==='auto' && roster.classList.contains('expanded')
              && document.querySelector('#participants-count').textContent==='60'
              && [...roster.querySelectorAll('.admin-table-scroll')].every(box=>{
                const head=box.querySelector('th');
                const start=head.getBoundingClientRect().top;
                box.scrollTop=box.scrollHeight;
                return box.scrollTop>0 && Math.abs(head.getBoundingClientRect().top-start)<2
                  && box.querySelector('tbody tr:last-child').getBoundingClientRect().bottom<=box.getBoundingClientRect().bottom+1;
              });
          })()`),true,'scrollable roster and sticky headings at '+width);
          await until(()=>evaluate("window.scrollY>0 && document.querySelector('#student-roster').getBoundingClientRect().top<innerHeight"),'jump to roster');
          await evaluate('fetchStudents()');
          assert.equal(await evaluate("document.querySelector('#campaign-funnel-manager').scrollWidth>document.querySelector('#campaign-funnel-manager').clientWidth+1"),false);
          await evaluate("document.querySelector('#campaign-funnel-manager').scrollIntoView({block:'start'})");
          if(process.env.FREE_QA_SCREENSHOTS)await screenshot(process.env.FREE_QA_SCREENSHOTS+'-admin-'+width+'.png');
        }
        assert.deepEqual(errors,[]);
      });
    });

    if(process.env.TIMED_QA_CHROME)await t.test('friendly question editor preserves object/string answers and ordering without JSON at mobile and desktop widths',async()=>{
      const response=await call('/api/session/admin/campaigns',adminJar,{slug:'question-editor',title:'Éditeur',subject:'Informatique',target_class:'3eme',target_branch:'informatique',scheduled_at:null,duration_minutes:60,is_active:true,is_default:false});
      assert.equal(response.status,201);const editorCampaign=(await response.json()).campaign;
      const add=async body=>{const res=await call('/api/session/admin/questions',adminJar,{campaignId:editorCampaign.id,text:'Question test',order_index:0,...body});assert.equal(res.status,201);return(await res.json()).question;};
      const mcq=await add({type:'multiple_choice',options:[{id:'a',label:'6'},{id:'b',label:'10'}],correct_answer:'b'});
      const legacy=await add({type:'multiple_choice',options:['Oui','Non'],correct_answer:'Non'});
      const order=await add({type:'drag_drop',options:[{id:'one',label:'Écrire'},{id:'two',label:'Exécuter'}],correct_answer:['two','one']});
      await withTimedOfferBrowser(process.env.TIMED_QA_CHROME,origin,async({open,evaluate,until,pressKey,errors})=>{
        const edit=async id=>{await evaluate('editQuestion('+JSON.stringify(id)+')');await until(()=>evaluate("document.querySelector('#questionModalOverlay').classList.contains('active')"),'question dialog');};
        const save=async()=>{await evaluate('saveQuestion()');await until(()=>evaluate("!document.querySelector('#questionModalOverlay').classList.contains('active')"),'saved question');await until(()=>evaluate("!document.querySelector('#btnSaveQuestion').disabled"),'save settled');};
        for(const width of [320,390,1440]){
          await open('/admin/pages/free-session.html',token(admin),width);await until(()=>evaluate("typeof campaigns!=='undefined'&&campaigns.length>0"),'campaign editor');
          await evaluate('selectCampaign('+JSON.stringify(editorCampaign.id)+')');await until(()=>evaluate('questions.some(q=>q.id==='+JSON.stringify(mcq.id)+')'),'questions loaded');await edit(mcq.id);
          assert.equal(await evaluate("document.querySelector('#q-correct')"),null);
          assert.equal(await evaluate("document.querySelector('#q-options textarea')"),null);
          assert.deepEqual(await evaluate("[...document.querySelectorAll('#q-options input[type=text]')].map(i=>i.value)"),['6','10']);
          assert.equal(await evaluate("document.querySelectorAll('#q-options input[type=radio]')[1].checked"),true);
          assert.equal(await evaluate('document.documentElement.scrollWidth>innerWidth+1'),false);
          await pressKey('Escape',27);assert.equal(await evaluate("document.querySelector('#questionModalOverlay').classList.contains('active')"),false);
        }
        await edit(mcq.id);await save();
        let stored=(await(await call('/api/session/admin/questions?campaignId='+editorCampaign.id,adminJar)).json()).questions.find(q=>q.id===mcq.id);
        assert.deepEqual(stored.options,mcq.options);assert.equal(stored.correct_answer,'b','no-op preserves existing IDs and correct answer');
        await edit(mcq.id);await evaluate("document.querySelector('#q-options input[type=text]').value='ستة';document.querySelector('#q-options input[type=text]').dispatchEvent(new Event('input'));document.querySelector('#q-options input[type=radio]').click()");await save();
        stored=(await(await call('/api/session/admin/questions?campaignId='+editorCampaign.id,adminJar)).json()).questions.find(q=>q.id===mcq.id);
        assert.deepEqual(stored.options,[{id:'a',label:'ستة'},{id:'b',label:'10'}]);assert.equal(stored.correct_answer,'a');
        await edit(legacy.id);await save();
        stored=(await(await call('/api/session/admin/questions?campaignId='+editorCampaign.id,adminJar)).json()).questions.find(q=>q.id===legacy.id);
        assert.deepEqual(stored.options,['Oui','Non']);assert.equal(stored.correct_answer,'Non');
        await edit(order.id);assert.deepEqual(await evaluate("[...document.querySelectorAll('#q-options input[type=text]')].map(i=>i.value)"),['Exécuter','Écrire']);
        await evaluate("document.querySelector('#q-options button[aria-label=\"Descendre l’étape 1\"]').click()");await save();
        stored=(await(await call('/api/session/admin/questions?campaignId='+editorCampaign.id,adminJar)).json()).questions.find(q=>q.id===order.id);
        assert.deepEqual(stored.options,order.options);assert.deepEqual(stored.correct_answer,['one','two']);
        await evaluate('openModal()');await evaluate("document.querySelector('#q-text').value='Nouvelle question';saveQuestion()");
        assert.match(await evaluate("document.querySelector('#q-editor-error').textContent"),/Complète/);
        await evaluate("document.querySelectorAll('#q-options input[type=text]').forEach((input,i)=>{input.value='Choix '+i;input.dispatchEvent(new Event('input'))});saveQuestion()");
        assert.match(await evaluate("document.querySelector('#q-editor-error').textContent"),/Coche/);
        await evaluate("document.querySelector('#q-options input[type=radio]').click();addQuestionOption()");
        await evaluate("document.querySelectorAll('#q-options input[type=text]')[2].value='Troisième';document.querySelectorAll('#q-options input[type=text]')[2].dispatchEvent(new Event('input'))");await save();
        assert.deepEqual(errors,[]);
      });
    });

    if (process.env.TIMED_QA_CHROME) await t.test('empty campaign shows preparation instead of an endless loading cursor', async () => {
      const response=await call('/api/session/admin/campaigns',adminJar,{slug:'empty-challenge',title:'Défi en préparation',subject:'Informatique',target_class:'3eme',target_branch:'informatique',scheduled_at:null,duration_minutes:90,is_active:true,is_default:false});
      assert.equal(response.status,201,await response.clone().text());
      assert.equal((await(await call('/api/session/campaign?slug=empty-challenge')).json()).count,0);
      await withTimedOfferBrowser(process.env.TIMED_QA_CHROME,origin,async({open,evaluate,until,errors})=>{
        // 2026-12-08: no quiz is needed; an undated campaign says the date comes soon and never shows a quiz to visitors.
        for(const width of [320,390,1440]){
          await open('/session/empty-challenge','',width);
          await until(()=>evaluate("document.querySelector('#booking-status').textContent.includes('annoncée')"),'empty campaign ready');
          assert.equal(await evaluate("document.querySelector('#experience').hidden"),true);
          assert.equal(await evaluate('document.documentElement.scrollWidth>innerWidth+1'),false);
        }
        assert.deepEqual(errors,[]);
      });
    });

    if (process.env.TIMED_QA_CHROME) await t.test('optional member diagnostic at 320/375/390/430/768/1440px with keyboard ordering and resume', async () => {
      await withTimedOfferBrowser(process.env.TIMED_QA_CHROME, origin, async ({ open, evaluate, until, errors, screenshot,pressKey,command }) => {
        await open('/session/' + campaign.slug, '', 390);
        await until(() => evaluate("document.querySelector('#booking-status').textContent.length>0"), 'visitor landing');
        assert.equal(await evaluate("document.querySelector('#experience').hidden"),true,'visitors are not asked to take a quiz');
        assert.equal(await evaluate("performance.getEntriesByType('resource').some(r=>new URL(r.name).pathname==='/api/session/status')"),false,'new guest does not probe protected placement status');
        const member=token(existing);
        await open('/session/' + campaign.slug, member, 390);
        await until(() => evaluate("document.querySelector('#challenge-start').disabled===false && !document.querySelector('#experience').hidden"), 'optional diagnostic offered');
        await evaluate("document.querySelector('#challenge-start').click()");
        await until(() => evaluate("document.querySelectorAll('.option-card').length===2"), 'question cards');
        await evaluate("document.querySelector('.option-card input').click();document.querySelector('#btn-next').click()");
        for (const width of [320, 375, 390, 430, 768, 1440]) {
          await open('/session/' + campaign.slug, member, width);
          await until(() => evaluate("document.querySelectorAll('.order-row').length===2"), 'resumed ordering question');
          assert.equal(await evaluate('document.documentElement.scrollWidth>innerWidth+1'), false);
          if (process.env.FREE_QA_SCREENSHOTS) await screenshot(process.env.FREE_QA_SCREENSHOTS + '-' + width + '.png');
        }
        const renamed='decouverte-renamed';
        assert.equal((await call('/api/session/admin/campaigns/'+campaign.id,adminJar,{slug:renamed,title:campaign.title,description:campaign.description,subject:campaign.subject,target_class:null,target_branch:null,scheduled_at:null,duration_minutes:60,is_active:true,is_default:true},'PUT')).status,200);
        await command('Page.navigate',{url:origin+'/session/'+campaign.slug});
        await until(()=>evaluate("location.pathname==='/session/decouverte-renamed' && document.querySelectorAll('.order-row').length===2"),'quiz survives slug rename');
        await evaluate("document.querySelector('.order-row button:not(:disabled)').focus()");
        await pressKey("ArrowDown",40);
        assert.equal(await evaluate("document.querySelector('#btn-submit').disabled"),false,"keyboard ordering confirms an answer");
        await evaluate("document.querySelector('#btn-submit').click()");
        await until(() => evaluate("!document.querySelector('#result-panel').hidden || document.querySelector('#quiz-error').textContent"), 'server result');
        assert.equal(await evaluate("document.querySelector('#result-panel').hidden"),false,await evaluate("document.querySelector('#quiz-error').textContent"));
        assert.ok(!await evaluate("document.querySelector('#result-panel').textContent.includes('20%')"));
        assert.equal(await evaluate("document.querySelector('#identity-panel').hidden"), true, 'members never see a registration form');
        assert.equal(await evaluate('document.documentElement.scrollWidth>innerWidth+1'),false);
        assert.deepEqual(errors, []);
      });
    });
    await t.test('published occurrence migration, server-owned reservations and final registration journey',async()=>{
      const publicationFile='202611260005_free_campaign_public_occurrence.sql';
      const beforeHistory=(await db.query('SELECT to_jsonb(r) AS row FROM free_session_reservations r ORDER BY live_session_id,user_id')).rows;
      files.set(publicationFile,await readFile(new URL('../../database/migrations/'+publicationFile,import.meta.url),'utf8'));
      const groupsFile='202612170001_free_campaign_class_groups.sql';
      files.set(groupsFile,await readFile(new URL('../../database/migrations/'+groupsFile,import.meta.url),'utf8'));
      const runs=await Promise.all([runMigrations(db,files),runMigrations(db,files)]);
      runs.forEach(result=>assert.equal(result.code,0,result.logs.join('\n')));
      assert.equal((await db.query('SELECT count(*)::int n FROM schema_migrations WHERE filename=$1',[publicationFile])).rows[0].n,1);
      assert.equal((await db.query('SELECT count(*)::int n FROM schema_migrations WHERE filename=$1',[groupsFile])).rows[0].n,1);
      assert.deepEqual((await db.query('SELECT to_jsonb(r) AS row FROM free_session_reservations r ORDER BY live_session_id,user_id')).rows,beforeHistory);
      const response=await call('/api/session/admin/campaigns',adminJar,{slug:'published-flow',title:'Algorithmique — 3ème',subject:'Informatique',target_class:'3eme',target_branch:'informatique',scheduled_at:null,duration_minutes:90,is_active:true,is_default:false});
      assert.equal(response.status,201);const c=(await response.json()).campaign;
      const question=(await db.query(`INSERT INTO session_questions(text,type,options,correct_answer,free_session_id) VALUES('Quelle réponse ?','multiple_choice','["a","b"]','"a"',$1) RETURNING id`,[c.id])).rows[0].id;
      const occurrence=async days=>{const res=await call('/api/session/admin/campaigns/'+c.id+'/occurrences',adminJar,{id:randomUUID(),startTime:new Date(Date.now()+days*86400000).toISOString(),duration:90});assert.equal(res.status,201);return(await res.json()).session;};
      const first=await occurrence(7),second=await occurrence(14),third=await occurrence(21);
      const publication='/api/session/admin/campaigns/'+c.id+'/public-occurrence';
      const metadata=async()=> (await(await call('/api/session/campaign?slug='+c.slug)).json());
      assert.equal((await metadata()).session,null,'no implicit earliest date');
      assert.equal((await call(publication,jar(existing),{occurrenceId:first.id},'PUT')).status,403);
      assert.equal((await call(publication,adminJar,{occurrenceId:one.id},'PUT')).status,409,'other campaign rejected');
      await assert.rejects(db.query('UPDATE free_sessions SET published_occurrence_id=$2 WHERE id=$1',[c.id,one.id]),error=>error.code==='23503');
      assert.equal((await call(publication,adminJar,{occurrenceId:first.id},'PUT')).status,200);
      assert.equal((await metadata()).session.id,first.id);
      assert.equal((await call('/api/session/register',jar(),{slug:c.slug,full_name:'Too early',email:'before-quiz@example.invalid',phone:'22112236'})).status,401,'registration requires submitted owned result');
      const submit=async visitor=>{assert.equal((await call(startPath,visitor,{slug:c.slug})).status,200);assert.equal((await call(submitPath,visitor,{slug:c.slug,answers:{[question]:'a'}})).status,200);};
      const member=jar(existing),profile=(await db.query('SELECT to_jsonb(u) AS row FROM users u WHERE id=$1',[existing.id])).rows;
      await submit(member);
      const confirmations=await Promise.all([1,2].map(()=>call('/api/session/guest/claim',member,{slug:c.slug,occurrenceId:third.id})));
      for(const res of confirmations){assert.equal(res.status,200);assert.equal((await res.json()).session.id,first.id,'client cannot choose a date');}
      assert.deepEqual((await db.query('SELECT to_jsonb(u) AS row FROM users u WHERE id=$1',[existing.id])).rows,profile);
      assert.equal((await db.query('SELECT count(*)::int n FROM free_session_reservations WHERE live_session_id=$1 AND user_id=$2',[first.id,existing.id])).rows[0].n,1);
      await call(publication,adminJar,{occurrenceId:second.id},'PUT');
      assert.equal((await(await call('/api/session/guest/claim',member,{slug:c.slug})).json()).session.id,first.id,'confirmed reservation never moved');
      const newcomer=jar();await submit(newcomer);
      await call(publication,adminJar,{occurrenceId:third.id},'PUT');
      const mailBefore=emails.length;
      const registration=await call('/api/session/register',newcomer,{slug:c.slug,full_name:'Final student',email:'final-flow@example.invalid',phone:'22112233',occurrenceId:first.id,track:'1ere',branch:'lettres'});
      assert.equal(registration.status,202,await registration.clone().text());assert.equal(emails.length,mailBefore+1);
      const verifiedJar=jar();assert.equal((await call('/api/session/verify',verifiedJar,{token:emails.at(-1).token})).status,200);
      await call(publication,adminJar,{occurrenceId:second.id},'PUT');
      const activations=await Promise.all([1,2].map(()=>call('/api/session/set-password',verifiedJar,{password:'final-test-password'})));
      assert.deepEqual(activations.map(res=>res.status).sort(),[200,409],'concurrent registration creates one account');
      const activated=activations.find(res=>res.status===200);
      const confirmation=await activated.json();assert.equal(confirmation.reserved,true);assert.equal(confirmation.session.id,second.id,'finalization uses latest publication');
      const finalUser=(await db.query("SELECT * FROM users WHERE email='final-flow@example.invalid'")).rows[0];assert.equal(finalUser.class,'3eme');assert.equal(finalUser.branch,'informatique');
      assert.equal((await call('/api/live/session/'+second.id,jar(finalUser))).status,200);
      assert.equal((await call('/api/live/session/'+third.id,jar(finalUser))).status,404);
      assert.equal((await db.query('SELECT count(*)::int n FROM enrollments WHERE user_id=$1',[finalUser.id])).rows[0].n,0);
      const loggedOut=jar();await submit(loggedOut);
      const signed=await call('/api/auth/login',loggedOut,{email:'final-flow@example.invalid',password:'final-test-password'});assert.equal(signed.status,200,await signed.clone().text());
      assert.equal((await call('/api/session/guest/claim',loggedOut,{slug:c.slug})).status,200,'guest result survives existing-account login');
      assert.equal((await db.query("SELECT count(*)::int n FROM users WHERE email='final-flow@example.invalid'")).rows[0].n,1);
      const sections='/api/session/admin/campaigns/'+c.id+'/target-sections';
      assert.equal((await call(sections,adminJar,{sections:['informatique','sciences']},'PUT')).status,200);
      assert.deepEqual((await metadata()).campaign.target_branches,['informatique','sciences']);
      const branchGuest=jar();await submit(branchGuest);
      const payload={slug:c.slug,full_name:'Section student',email:'section-flow@example.invalid',phone:'22112234',track:'1ere'};
      assert.equal((await call('/api/session/register',branchGuest,{...payload,branch:'lettres'})).status,400);
      assert.equal((await call('/api/session/register',branchGuest,{...payload,branch:'sciences'})).status,202);
      const branchVerified=jar();await call('/api/session/verify',branchVerified,{token:emails.at(-1).token});
      assert.equal((await call('/api/session/set-password',branchVerified,{password:'section-test-password'})).status,200);
      assert.deepEqual((await db.query("SELECT class,branch FROM users WHERE email='section-flow@example.invalid'")).rows[0],{class:'3eme',branch:'sciences'});
      const googleSections=jar();await submit(googleSections);
      googlePayload={sub:'google-subset-final',email:'google-subset-final@gmail.com',email_verified:true,name:'Google section student'};
      assert.equal((await call('/api/auth/google',googleSections,{credential:'mock-google-token'})).status,200);
      assert.equal((await call('/api/session/member/profile',googleSections,{slug:c.slug,phone:'22112235',user_class:'1ere',user_branch:'lettres'})).status,400);
      assert.equal((await call('/api/session/member/profile',googleSections,{slug:c.slug,phone:'22112235',user_class:'1ere',user_branch:'sciences'})).status,200);
      assert.equal((await call('/api/session/guest/claim',googleSections,{slug:c.slug})).status,200);
      assert.deepEqual((await db.query('SELECT class,branch FROM users WHERE email=$1',[googlePayload.email])).rows[0],{class:'3eme',branch:'sciences'});
      await assert.rejects(db.query("UPDATE free_sessions SET target_branches=ARRAY['forged'] WHERE id=$1",[c.id]),error=>error.code==='23514');
      if(process.env.TIMED_QA_CHROME)await withTimedOfferBrowser(process.env.TIMED_QA_CHROME,origin,async({open,evaluate,until,errors,command})=>{
        for(const width of [320,375,390,430,768,1440]){
          await open('/session/'+c.slug,'',width);await until(()=>evaluate("document.querySelector('#booking-actions a.primary')!==null"),'published card');
          assert.equal(await evaluate("document.querySelector('#occurrence-select')"),null);
          assert.match(await evaluate("document.querySelector('#public-session-duration').textContent"),/90 min/);
          assert.equal(await evaluate("document.querySelector('#experience').hidden"),true,'reservation is not gated by the quiz');
          assert.equal(await evaluate('document.documentElement.scrollWidth>innerWidth+1'),false);
        }
        // An earlier guest result on this device still finishes through the preserved registration step.
        const legacyGuest=jar();await submit(legacyGuest);
        for(const [name,value]of legacyGuest)if(name.startsWith('synta_free_'))await command('Network.setCookie',{name,value,url:origin,path:'/api/session',httpOnly:true});
        await open('/session/'+c.slug,'',390);await until(()=>evaluate("!document.querySelector('#result-panel').hidden"),'resumed earlier result');
        await evaluate("document.querySelector('#save-result').click()");
        assert.equal(await evaluate("document.querySelector('#profile-class').closest('label').hidden"),true);
        assert.equal(await evaluate("[...document.querySelector('#profile-branch').options].filter(o=>o.value&&!o.disabled).map(o=>o.value).join(',')"),'informatique,sciences');
        await command('Network.deleteCookies',{name:'synta_free_'+c.id.replaceAll('-',''),url:origin+'/api/session'});
        // A member of another class is told why and is never moved to this class.
        await open('/session/'+c.slug,token(stranger),390);await until(()=>evaluate("document.querySelector('#booking-status').textContent.includes('autre classe')"),'member audience');
        assert.equal(await evaluate("document.querySelector('#identity-panel').hidden"),true);
        assert.deepEqual(errors,[]);
      });
      if(process.env.TIMED_QA_CHROME)await withTimedOfferBrowser(process.env.TIMED_QA_CHROME,origin,async({open,evaluate,until,command,errors})=>{
        const earlier=jar();await submit(earlier);
        for(const [name,value]of earlier)if(name.startsWith('synta_free_'))await command('Network.setCookie',{name,value,url:origin,path:'/api/session',httpOnly:true});
        await open('/session/'+c.slug,'',390);await until(()=>evaluate("!document.querySelector('#result-panel').hidden"),'new student result');
        await evaluate("document.querySelector('#save-result').click();document.querySelector('#full_name').value='Browser student';document.querySelector('#email').value='browser-final@example.invalid';document.querySelector('#phone').value='22112236';document.querySelector('#profile-branch').value='sciences';document.querySelector('#identity-form').requestSubmit()");
        await until(()=>evaluate("!document.querySelector('#identity-notice').hidden && document.querySelector('#identity-notice').textContent.includes('confirmation')"),'verification email sent');
        assert.match(await evaluate("document.querySelector('#identity-notice strong').textContent"),/confirmer ton e-mail.*plus tard/);
        assert.match(await evaluate("document.querySelector('#identity-notice').textContent"),/spams/);
        assert.equal(emails.at(-1).email,'browser-final@example.invalid');
        await command('Page.navigate',{url:origin+'/session/'+c.slug+'#placement='+encodeURIComponent(emails.at(-1).token)});
        await until(()=>evaluate("!document.querySelector('#result-panel').hidden || document.querySelector('#experience-error').textContent"),'email preserves result');
        assert.equal(await evaluate("document.querySelector('#result-panel').hidden"),false,await evaluate("JSON.stringify({error:document.querySelector('#experience-error').textContent,identity:document.querySelector('#identity-panel').hidden,url:location.pathname,errors:document.querySelector('#identity-error').textContent})"));
        await command('Page.reload');
        await until(()=>evaluate("!document.querySelector('#result-panel').hidden && document.querySelector('#save-result').textContent.includes('Créer mon compte')"),'verified recovery after refresh');
        await evaluate("document.querySelector('#save-result').click();document.querySelector('#modal-password').value='browser-final-password';document.querySelector('#modal-password-confirm').value='browser-final-password';document.querySelector('#password-form').requestSubmit()");
        await until(()=>evaluate("document.querySelector('#reservation-confirmation').textContent.includes('réservée')"),'email account automatically reserved');
        assert.equal(await evaluate("document.querySelector('#identity-panel').hidden"),true);
        assert.deepEqual(errors,[]);
      });
      if(process.env.TIMED_QA_CHROME)await withTimedOfferBrowser(process.env.TIMED_QA_CHROME,origin,async({open,evaluate,until,command,errors})=>{
        const earlier=jar();await submit(earlier);
        for(const [name,value]of earlier)if(name.startsWith('synta_free_'))await command('Network.setCookie',{name,value,url:origin,path:'/api/session',httpOnly:true});
        await open('/session/'+c.slug,'',390);await until(()=>evaluate("!document.querySelector('#result-panel').hidden"),'logged-out result');
        await command('Page.navigate',{url:origin+'/login?next='+encodeURIComponent('/session/'+c.slug)});
        await until(()=>evaluate("document.readyState==='complete' && !!document.querySelector('#loginForm')"),'normal login');
        await evaluate("document.querySelector('#email').value='final-flow@example.invalid';document.querySelector('#password').value='final-test-password';document.querySelector('#loginForm').requestSubmit()");
        await until(()=>evaluate("location.pathname==='/session/published-flow' && document.querySelector('#reservation-confirmation')?.textContent.includes('Ta place est réservée')"),'login claims guest result without registration');
        assert.equal(await evaluate("document.querySelector('#identity-panel').hidden"),true);
        assert.deepEqual(errors,[]);
      });
      if(process.env.TIMED_QA_CHROME)await withTimedOfferBrowser(process.env.TIMED_QA_CHROME,origin,async({open,evaluate,until,errors})=>{
        for(const width of [360,390,1440]){
          await open('/admin/pages/free-session.html',token(admin),width);
          await until(()=>evaluate("typeof loadCampaignFunnel==='function' && typeof campaigns!=='undefined' && campaigns.length>0"),'admin publication loaded');
          await evaluate('selectCampaign('+JSON.stringify(c.id)+')');
          await until(()=>evaluate("document.querySelector('#campaign-funnel-manager').dataset.campaignId==="+JSON.stringify(c.id)+" && !!document.querySelector('.campaign-sections-form')"),'allowed section controls');
          assert.equal(await evaluate("document.querySelectorAll('.campaign-sections-form input:checked').length"),2);
          await evaluate("openCampaignModal(campaigns.find(x=>x.id===selectedId))");
          assert.equal(await evaluate("document.querySelectorAll('#c-sections input:checked').length"),2);
          await evaluate("const cls=document.querySelector('#c-class');cls.value='bac';cls.dispatchEvent(new Event('change'));document.querySelector('#c-scientific').click()");
          assert.equal(await evaluate("Array.from(document.querySelectorAll('#c-sections input:checked'),x=>x.value).join(',')"),'mathematiques,sciences,technique');
          await evaluate("document.querySelector('#c-subject').value='Mathématiques';document.querySelector('#c-sections [value=sciences]').click();document.querySelector('#c-sections [value=technique]').click()");
          assert.equal(await evaluate("Array.from(document.querySelectorAll('#c-sections input:checked'),x=>x.value).join(',')"),'mathematiques');
          assert.equal(await evaluate("document.querySelector('#c-sections').getBoundingClientRect().right<=innerWidth+1"),true);
          await evaluate("document.querySelector('#add-class').click()");
          assert.equal(await evaluate("document.querySelectorAll('#extra-classes select').length"),1);
          assert.equal(await evaluate("document.querySelector('#extra-classes fieldset').getBoundingClientRect().right<=innerWidth+1"),true);
          await evaluate("document.querySelector('#extra-classes input[value=sciences]').click();document.querySelector('#remove-class').click()");
          assert.equal(await evaluate("document.querySelector('#c-sections input:checked').value"),'sciences');
          await evaluate("closeCampaignModal()");
          assert.equal(await evaluate("[...document.querySelectorAll('#campaign-funnel-manager button')].some(b=>b.textContent==='Date publiée sur le lien public')"),true);
          assert.equal(await evaluate("document.querySelector('#campaign-funnel-manager').scrollWidth>document.querySelector('#campaign-funnel-manager').clientWidth+1"),false);
        }
        await evaluate("[...document.querySelectorAll('#campaign-funnel-manager button')].find(b=>b.textContent==='Ne publier aucune date').click()");
        await until(()=>evaluate("[...document.querySelectorAll('#campaign-funnel-manager button')].some(b=>b.textContent==='Ne publier aucune date'&&b.disabled)"),'unpublish works');
        await evaluate("[...document.querySelectorAll('#campaign-funnel-manager button')].find(b=>b.textContent==='Publier cette date').click()");
        await until(()=>evaluate("[...document.querySelectorAll('#campaign-funnel-manager button')].some(b=>b.textContent==='Date publiée sur le lien public')"),'publish works');
        assert.deepEqual(errors,[]);
      });
      await call(publication,adminJar,{occurrenceId:second.id},'PUT');
      const raceGuest=jar();await submit(raceGuest);raceGuest.set('synta_access',token(created));
      const raced=await Promise.all([call(publication,adminJar,{occurrenceId:first.id},'PUT'),call('/api/session/guest/claim',raceGuest,{slug:c.slug,occurrenceId:third.id})]);
      raced.forEach(res=>assert.equal(res.status,200));const racedResult=await raced[1].json();assert.ok([first.id,second.id].includes(racedResult.session.id));
      const cancel='/api/session/admin/campaigns/'+c.id+'/occurrences/'+first.id;
      const cancellationStudent=await createUser('cancel-race@example.invalid'),cancellationGuest=jar(cancellationStudent);await submit(cancellationGuest);
      const cancelled=await Promise.all([call(publication,adminJar,{occurrenceId:first.id},'PUT'),call(cancel,adminJar,{action:'cancelled',expectedStartTime:new Date(first.scheduled_at).toISOString()},'PATCH'),call('/api/session/guest/claim',cancellationGuest,{slug:c.slug})]);
      assert.equal(cancelled[1].status,200);assert.ok([200,409].includes(cancelled[0].status));assert.equal((await metadata()).session,null);
      assert.equal(cancelled[2].status,200);
      assert.equal((await db.query("SELECT count(*)::int n FROM free_session_reservations WHERE live_session_id=$1 AND status='reserved'",[first.id])).rows[0].n,0,'cancellation leaves no active reservations regardless of claim order');
      assert.equal((await call(publication,adminJar,{occurrenceId:first.id},'PUT')).status,409);
      await db.query("UPDATE live_sessions SET scheduled_at=now()-interval '1 day' WHERE id=$1",[third.id]);
      assert.equal((await call(publication,adminJar,{occurrenceId:third.id},'PUT')).status,409);
      assert.equal((await call(publication,adminJar,{occurrenceId:null},'PUT')).status,200);
      const noDate=jar();await submit(noDate);noDate.set('synta_access',token(admin));assert.equal((await call('/api/session/guest/claim',noDate,{slug:c.slug})).status,403);
      noDate.set('synta_access',token(finalUser));const absent=await call('/api/session/guest/claim',noDate,{slug:c.slug});assert.equal(absent.status,200);assert.equal((await absent.json()).reserved,false);
      const undatedGuest=jar();await submit(undatedGuest);
      assert.equal((await call('/api/session/register',undatedGuest,{slug:c.slug,full_name:'No date student',email:'no-date-final@example.invalid',phone:'22112237',branch:'sciences'})).status,202);
      const undatedVerified=jar();await call('/api/session/verify',undatedVerified,{token:emails.at(-1).token});
      const undatedActivation=await call('/api/session/set-password',undatedVerified,{password:'no-date-final-password'});assert.equal(undatedActivation.status,200);
      const undatedResult=await undatedActivation.json();assert.equal(undatedResult.reserved,false);assert.equal(undatedResult.session,null,'unpublished dates never leak through activation response');
      if(process.env.TIMED_QA_CHROME)await withTimedOfferBrowser(process.env.TIMED_QA_CHROME,origin,async({open,evaluate,until})=>{await open('/session/'+c.slug,'',390);await until(()=>evaluate("document.querySelector('#upcoming-date').textContent.includes('Bientôt annoncée') && document.querySelector('#booking-status').textContent.includes('annoncée')"),'no published date');assert.equal(await evaluate("document.querySelector('#occurrence-select')"),null);});
    });
    let simple;
    await t.test('simple booking (2026-12-08): one account, no quiz, audience rules, duplicates, calendar and join timing',async()=>{
      const created=await call('/api/session/admin/campaigns',adminJar,{slug:'simple-booking',title:'Révision Python — Bac Sciences',subject:'Informatique',description:'Boucles et listes.',target_class:'bac',target_branch:'sciences',scheduled_at:null,duration_minutes:60,is_active:true,is_default:false});
      assert.equal(created.status,201,await created.clone().text());const c=(await created.json()).campaign;
      assert.equal((await db.query('SELECT count(*)::int n FROM session_questions WHERE free_session_id=$1',[c.id])).rows[0].n,0,'no quiz configured at all');
      const occ=await call('/api/session/admin/campaigns/'+c.id+'/occurrences',adminJar,{id:randomUUID(),startTime:new Date(Date.now()+3*86400000).toISOString(),duration:60});
      assert.equal(occ.status,201);const session=(await occ.json()).session;
      const book=(cookies,body={slug:c.slug})=>call('/api/session/member/book',cookies,body);
      const status=async cookies=>(await call('/api/session/member/booking?slug='+c.slug,cookies)).json();
      // Before publication: nothing to book.
      const unpublishedStudent=await createUser('simple-unpublished@example.invalid');
      const early=await book(jar(unpublishedStudent));assert.equal(early.status,200);assert.equal((await early.json()).reserved,false);
      assert.equal((await call('/api/session/admin/campaigns/'+c.id+'/public-occurrence',adminJar,{occurrenceId:session.id},'PUT')).status,200);
      assert.equal((await call('/api/session/member/booking?slug='+c.slug,jar())).status,401);
      assert.equal((await book(jar())).status,401,'visitors must sign in or create a normal account');
      const science = ['mathematiques','sciences','technique'];
      const adminPath='/api/session/admin/campaigns';
      const form={slug:'bac-scientifique-test',title:'Bac scientifique',subject:'Info',target_class:'bac',target_branches:science,duration_minutes:60};
      const saved=await call(adminPath,adminJar,form);
      assert.equal(saved.status,201);
      const scientific=(await saved.json()).campaign;
      assert.deepEqual(scientific.target_branches,science);
      const editPath=adminPath+'/'+scientific.id;
      const live=await call(editPath+'/occurrences',adminJar,{id:randomUUID(),startTime:new Date(Date.now()+4*86400000).toISOString(),duration:60});
      const liveId=(await live.json()).session.id;
      assert.equal((await call(editPath+'/public-occurrence',adminJar,{occurrenceId:liveId},'PUT')).status,200);
      for(const branch of [...science,'informatique','economie','lettres']) {
        const pupil=await createUser('bac-'+branch+'@example.invalid');
        await db.query('UPDATE users SET branch=$1 WHERE id=$2',[branch,pupil.id]);
        const result=await book(jar(pupil),{slug:form.slug});
        assert.equal(result.status,science.includes(branch)?200:403,branch);
        if(science.includes(branch))assert.equal((await result.json()).reserved,true);
      }
      assert.equal((await call(editPath,adminJar,{...form,target_branches:['oops']},'PUT')).status,400);
      const groups=[{class:'2eme',branches:['informatique']},{class:'3eme',branches:['sciences']}];
      const multi=await call(editPath,adminJar,{...form,target_groups:groups},'PUT');
      assert.equal(multi.status,200);
      assert.deepEqual((await multi.json()).campaign.target_groups,groups);
      assert.equal((await call(editPath,adminJar,{...form,target_groups:[groups[0],groups[0]]},'PUT')).status,400);
      assert.equal((await call(editPath,adminJar,form,'PUT')).status,409);
      for(const [year,branch,allowed] of [['2eme','informatique',true],['3eme','sciences',true],['2eme','sciences',false],['3eme','informatique',false],['bac','sciences',false]]){
        const pupil=await createUser('pair-'+year+branch+'@example.invalid','user',false);
        await db.query('UPDATE users SET class=$1,branch=$2 WHERE id=$3',[year,branch,pupil.id]);
        const discover=await (await call('/api/live/discover',jar(pupil))).json();
        assert.equal((Array.isArray(discover)?discover:discover.sessions).some(s=>s.id===liveId),allowed,year+branch);
        const result=await book(jar(pupil),{slug:form.slug});
        assert.equal(result.status,allowed?200:403,year+branch);
        if(allowed)assert.equal((await result.json()).session.id,liveId);
      }
      const guest=jar();
      const q=(await db.query(`INSERT INTO session_questions(text,type,options,correct_answer,free_session_id) VALUES('Combien ?','multiple_choice','["a","b"]','"a"',$1) RETURNING id`,[scientific.id])).rows[0].id;
      await call(startPath,guest,{slug:form.slug});
      await call(submitPath,guest,{slug:form.slug,answers:{[q]:'a'}});
      const signupPair={slug:form.slug,full_name:'Pair test',email:'new-pair@example.invalid',phone:'22113344',track:'3eme',branch:'sciences'};
      assert.equal((await call('/api/session/register',guest,{...signupPair,branch:'informatique'})).status,400);
      assert.equal((await call('/api/session/register',guest,signupPair)).status,202);
      assert.equal((await call('/api/session/guest/activate',guest,{slug:form.slug,password:'synthetic-test-pass'})).status,200);
      assert.deepEqual((await db.query('SELECT class,branch FROM users WHERE email=$1',[signupPair.email])).rows[0],{class:'3eme',branch:'sciences'});
      assert.equal((await call(editPath,adminJar,{...form,target_groups:null},'PUT')).status,200);
      for(const choices of [['mathematiques'],science,[]]){
        const changed=await call(editPath,adminJar,{...form,subject:'Mathématiques',target_branches:choices,is_active:false},'PUT');
        assert.equal(changed.status,200);
        const record=(await changed.json()).campaign;
        assert.equal(record.target_branch,choices.length===1?'mathematiques':null);
        assert.deepEqual(record.target_branches,choices.length===3?science:null);
      }
      // New visitor: normal Synta account, then one-click booking with the same identity.
      const visitorJar=jar();
      const signup=await call('/api/auth/register',visitorJar,{email:'simple-new@example.invalid',password:'simple-new-password',name:'Nouvelle élève',phone:'22445566',class:'bac',branch:'sciences'});
      assert.ok([200,201].includes(signup.status),await signup.clone().text());
      assert.ok(visitorJar.has('synta_access'),'sign-up signs the student in');
      const newUser=(await db.query("SELECT * FROM users WHERE email='simple-new@example.invalid'")).rows[0];
      const before=await status(visitorJar);assert.equal(before.eligible,true);assert.equal(before.reserved,false);assert.equal(before.session.id,session.id);
      const newBooking=await book(visitorJar);assert.equal(newBooking.status,200);const newResult=await newBooking.json();
      assert.equal(newResult.reserved,true);assert.equal(newResult.session.id,session.id);assert.match(newResult.session.calendar_link,/^\/app\/calendar\?session=/);
      assert.doesNotMatch(JSON.stringify(newResult),/zoom|PRIVATE-HOST/i);
      assert.equal((await db.query("SELECT count(*)::int n FROM users WHERE lower(email)='simple-new@example.invalid'")).rows[0].n,1,'no second identity');
      assert.equal((await db.query("SELECT count(*)::int n FROM session_registrations WHERE email='simple-new@example.invalid'")).rows[0].n,0,'no separate registration record');
      const afterUser=(await db.query('SELECT * FROM users WHERE id=$1',[newUser.id])).rows[0];
      assert.deepEqual({c:afterUser.class,b:afterUser.branch,s:afterUser.signup_source,bal:afterUser.balance},{c:newUser.class,b:newUser.branch,s:newUser.signup_source,bal:newUser.balance});
      assert.equal((await status(visitorJar)).reserved,true);
      assert.equal((await db.query('SELECT source FROM free_session_participants WHERE user_id=$1 AND free_session_id=$2',[newUser.id,c.id])).rows[0].source,'existing_student','no campaign link, no attribution');
      // Sign-up from the campaign link (« Réserver ma place gratuite » → /register?next=/session/<slug>?reserver=1):
      // the account records the campaign, so it counts as « Inscrits via séance gratuite » and its booking as a new sign-up.
      const linkJar=jar();
      const linkSignup=await call('/api/auth/register',linkJar,{email:'simple-link@example.invalid',password:'simple-link-password',name:'Élève du lien',phone:'22445577',class:'bac',branch:'sciences',next:'/session/'+c.slug+'?reserver=1'});
      assert.equal(linkSignup.status,201,await linkSignup.clone().text());
      const linkUser=(await db.query("SELECT id,signup_source,signup_free_session_id,class,branch,balance FROM users WHERE email='simple-link@example.invalid'")).rows[0];
      assert.deepEqual([linkUser.signup_source,linkUser.signup_free_session_id,linkUser.class,linkUser.branch],['free_session',c.id,'bac','sciences']);
      assert.equal((await book(linkJar)).status,200);
      assert.equal((await db.query('SELECT source FROM free_session_participants WHERE user_id=$1 AND free_session_id=$2',[linkUser.id,c.id])).rows[0].source,'new_signup');
      // Unknown, foreign or non-campaign return paths never attribute.
      for(const [index,next] of ['/session/does-not-exist','https://evil.example/session/'+c.slug,'//evil.example/session/'+c.slug,'/dashboard','/session',{slug:c.slug}].entries()){
        const email='simple-noattr-'+index+'@example.invalid';
        const res=await call('/api/auth/register',jar(),{email,password:'simple-noattr-password',name:'Élève',phone:'22445578',class:'bac',branch:'sciences',next});
        assert.equal(res.status,201,String(next));
        assert.equal((await db.query('SELECT signup_source FROM users WHERE email=$1',[email])).rows[0].signup_source,null,String(next));
      }
      // Google from the link: a new account is attributed; an existing account linked to Google is not relabelled.
      googlePayload={sub:'simple-google-new',email:'simple-google-new@gmail.com',email_verified:true,name:'Google élève'};
      assert.equal((await call('/api/auth/google',jar(),{credential:'mock-google-token',next:'/session/'+c.slug})).status,200);
      assert.deepEqual((await db.query("SELECT signup_source,signup_free_session_id FROM users WHERE email='simple-google-new@gmail.com'")).rows[0],{signup_source:'free_session',signup_free_session_id:c.id});
      const veteran=await createUser('simple-google-old@gmail.com');
      googlePayload={sub:'simple-google-old',email:veteran.email,email_verified:true,name:'Ancien élève'};
      assert.equal((await call('/api/auth/google',jar(),{credential:'mock-google-token',next:'/session/'+c.slug})).status,200);
      assert.deepEqual((await db.query('SELECT google_id,signup_source FROM users WHERE id=$1',[veteran.id])).rows[0],{google_id:'simple-google-old',signup_source:null});
      // Existing free student: duplicates and concurrency give one reservation.
      const free=await createUser('simple-free@example.invalid'),freeJar=jar(free);
      const results=await Promise.all([1,2,3].map(()=>book(freeJar)));
      assert.ok(results.every(res=>res.status===200));
      const flags=await Promise.all(results.map(res=>res.json()));assert.equal(flags.filter(item=>item.alreadyReserved===false).length,1);
      assert.equal((await db.query('SELECT count(*)::int n FROM free_session_reservations WHERE user_id=$1',[free.id])).rows[0].n,1);
      assert.equal((await db.query('SELECT count(*)::int n FROM free_session_participants WHERE user_id=$1 AND free_session_id=$2',[free.id,c.id])).rows[0].n,1);
      assert.equal((await db.query('SELECT attempt_id FROM free_session_reservations WHERE user_id=$1',[free.id])).rows[0].attempt_id,null,'no quiz attempt required');
      // Existing premium student: paid access, balance and enrollments are untouched.
      const premium=await createUser('simple-premium@example.invalid');
      const course=(await db.query("INSERT INTO courses(title) VALUES('Cours payant') RETURNING id")).rows[0].id;
      await db.query('INSERT INTO enrollments(user_id,course_id) VALUES($1,$2)',[premium.id,course]);
      const paidSession=(await db.query("INSERT INTO live_sessions(course_id,title,scheduled_at,duration_minutes,zoom_join_url,status) VALUES($1,'Live payant',now()+interval '4 minutes',60,'https://zoom.us/j/paid','scheduled') RETURNING id",[course])).rows[0].id;
      const premiumBefore=(await db.query('SELECT to_jsonb(u) row FROM users u WHERE id=$1',[premium.id])).rows;
      const enrollmentsBefore=(await db.query('SELECT to_jsonb(e) row FROM enrollments e WHERE user_id=$1',[premium.id])).rows;
      assert.equal((await book(jar(premium))).status,200);
      assert.deepEqual((await db.query('SELECT to_jsonb(u) row FROM users u WHERE id=$1',[premium.id])).rows,premiumBefore);
      assert.deepEqual((await db.query('SELECT to_jsonb(e) row FROM enrollments e WHERE user_id=$1',[premium.id])).rows,enrollmentsBefore);
      assert.equal((await call('/api/live/'+paidSession+'/join',jar(premium))).status,302,'paid session joining unchanged');
      await db.query('UPDATE users SET email_verified=false WHERE id=$1',[premium.id]);
      const unconfirmedJoin=await call('/api/live/'+paidSession+'/join',jar(premium));
      assert.equal(unconfirmedJoin.headers.get('location'),'/app/calendar?confirm-email='+paidSession,'even an enrolled student must confirm email for paid lives: never the Zoom link');
      assert.doesNotMatch(await unconfirmedJoin.text(),/zoom\.us/);
      await db.query('UPDATE users SET email_verified=true WHERE id=$1',[premium.id]);
      assert.equal((await call('/api/live/'+paidSession+'/join',freeJar)).status,404,'free booking never opens a paid session');
      // Audience: another class is refused and its class is never changed; incomplete profiles are asked to complete it.
      const other=await createUser('simple-3eme@example.invalid');await db.query("UPDATE users SET class='3eme',branch='informatique' WHERE id=$1",[other.id]);
      const refused=await book(jar(other));assert.equal(refused.status,403);assert.equal((await refused.json()).reason,'audience');
      assert.deepEqual((await db.query('SELECT class,branch FROM users WHERE id=$1',[other.id])).rows[0],{class:'3eme',branch:'informatique'});
      assert.equal((await db.query('SELECT count(*)::int n FROM free_session_reservations WHERE user_id=$1',[other.id])).rows[0].n,0);
      assert.equal((await status(jar(other))).reason,'audience');
      const incomplete=await createUser('simple-incomplete@example.invalid');await db.query('UPDATE users SET class=NULL WHERE id=$1',[incomplete.id]);
      const incompleteRes=await book(jar(incomplete));assert.equal(incompleteRes.status,409);assert.equal((await incompleteRes.json()).reason,'profile_incomplete');
      assert.equal((await book(adminJar)).status,403,'administrators do not book');
      assert.equal((await book(freeJar,{slug:'does-not-exist'})).status,404);
      // Dashboard/calendar: the booked student sees it as their own free session; an eligible one sees « Gratuite » to book.
      const upcoming=await(await call('/api/live/upcoming',freeJar)).json();
      const mine=upcoming.find(item=>item.id===session.id);assert.ok(mine,'booked session in upcoming list');assert.equal(mine.access,'free');
      assert.doesNotMatch(JSON.stringify(mine),/zoom\.us|PRIVATE-HOST/);
      const eligible=await createUser('simple-eligible@example.invalid');
      const discovered=await(await call('/api/live/discover',jar(eligible))).json();
      const offered=(Array.isArray(discovered)?discovered:discovered.sessions||[]).find(item=>item.id===session.id);
      assert.ok(offered,'eligible student discovers the free session');assert.equal(offered.reserve_slug,c.slug);assert.equal(offered.access,'free');
      const discoveredBooked=await(await call('/api/live/discover',freeJar)).json();
      assert.ok(!(Array.isArray(discoveredBooked)?discoveredBooked:discoveredBooked.sessions||[]).some(item=>item.id===session.id),'a booked session is not offered again');
      const otherDiscover=await(await call('/api/live/discover',jar(other))).json();
      assert.ok(!(Array.isArray(otherDiscover)?otherDiscover:otherDiscover.sessions||[]).some(item=>item.id===session.id),'other classes do not see it');
      // Join timing: closed before the 5-minute window, open inside it, unbooked students refused, closed after the end.
      assert.equal((await call('/api/live/'+session.id+'/join',freeJar)).status,403);
      await db.query("UPDATE live_sessions SET scheduled_at=now()+interval '4 minutes' WHERE id=$1",[session.id]);
      const visibility='/api/session/admin/campaigns/'+c.id+'/occurrences/'+session.id+'/visibility';
      const visibilitySnapshot=async()=> (await db.query(`SELECT l.scheduled_at,l.zoom_meeting_id,to_jsonb(r) AS reservation
        FROM live_sessions l JOIN free_session_reservations r ON r.live_session_id=l.id WHERE l.id=$1 ORDER BY r.user_id`,[session.id])).rows;
      const preserved=await visibilitySnapshot();
      assert.equal((await call(visibility,freeJar,{visible:false},'PUT')).status,403);
      assert.equal((await call(visibility,adminJar,{visible:'false'},'PUT')).status,400);
      assert.equal((await call(visibility.replace(c.id,randomUUID()),adminJar,{visible:false},'PUT')).status,404);
      assert.equal((await call(visibility,adminJar,{visible:false},'PUT')).status,200);
      assert.equal((await call('/api/live/'+session.id+'/join',freeJar)).status,404);
      assert.ok(!(await(await call('/api/live/upcoming',freeJar)).json()).some(item=>item.id===session.id));
      const pausedDiscover=await(await call('/api/live/discover',jar(eligible))).json();
      assert.ok(!(pausedDiscover.sessions||pausedDiscover).some(item=>item.id===session.id));
      assert.equal((await(await call('/api/session/campaign?slug='+c.slug)).json()).session,null);
      assert.equal((await(await book(jar(eligible))).json()).reserved,false);
      assert.equal((await call(visibility,adminJar,{visible:true},'PUT')).status,200);
      assert.deepEqual(await visibilitySnapshot(),preserved);
      assert.equal((await call('/api/live/'+session.id+'/join',freeJar)).status,302);
      assert.equal(newUser.email_verified,false);
      assert.equal((await call('/api/live/'+session.id+'/join',visitorJar)).status,302,'ordinary registration can join the reserved free live without email confirmation');
      for (const path of ['/api/purchase/offer','/api/purchase/offer-upgrade/confirm','/api/purchase/offer-installments/'+randomUUID()+'/pay']) {
        const denied=await call(path,visitorJar,{offerId:randomUUID()});
        assert.equal(denied.status,403);
        assert.equal((await denied.json()).code,'EMAIL_NOT_VERIFIED');
      }
      assert.equal((await call('/api/live/'+session.id+'/join',jar(eligible))).status,404,'no reservation, no join');
      assert.equal((await call('/api/live/'+session.id+'/join',jar(other))).status,404);
      await db.query("UPDATE live_sessions SET scheduled_at=now()-interval '61 minutes' WHERE id=$1",[session.id]);
      assert.equal((await call('/api/live/'+session.id+'/join',freeJar)).status,410);
      const nextStart=new Date(Date.now()+2*86400000).toISOString();
      await db.query('UPDATE live_sessions SET scheduled_at=$2 WHERE id=$1',[session.id,nextStart]);
      // Cancelled reservation is not silently revived.
      await db.query("UPDATE free_session_reservations SET status='cancelled',cancelled_at=now() WHERE user_id=$1",[premium.id]);
      assert.equal((await book(jar(premium))).status,409);
      simple={campaign:c,session,free,eligible,other};
    });

    await t.test('the date saved in the campaign form appears on the public page and can be booked',async()=>{
      const when=new Date(Date.now()+6*86400000).toISOString();
      const body={slug:'form-date',title:'Séance gratuite Algorithme',subject:'Algorithme',target_class:'2eme',target_branch:'informatique',scheduled_at:when,duration_minutes:90,is_active:true,is_default:false};
      const saved=await call('/api/session/admin/campaigns',adminJar,body);assert.equal(saved.status,201,await saved.clone().text());
      const {campaign:c,zoom:z}=await saved.json();assert.equal(z.status,'created');
      const meta=await(await call('/api/session/campaign?slug=form-date')).json();
      assert.equal(meta.session?.id,z.liveSessionId,'form date is published');assert.equal(meta.session.duration_minutes,90);
      const page=await(await call('/session/form-date')).text();assert.match(page,/90 min/);assert.doesNotMatch(page,/Bientôt annoncée/);
      const student=await createUser('form-date@example.invalid');await db.query("UPDATE users SET class='2eme',branch='informatique' WHERE id=$1",[student.id]);
      const booked=await(await call('/api/session/member/book',jar(student),{slug:'form-date'})).json();assert.equal(booked.reserved,true);assert.equal(booked.session.id,z.liveSessionId);
      assert.equal((await call('/api/live/session/'+z.liveSessionId,jar(student))).status,200);
      // An explicitly published different date is never replaced by a later form save.
      const other=await call('/api/session/admin/campaigns/'+c.id+'/occurrences',adminJar,{id:randomUUID(),startTime:new Date(Date.now()+9*86400000).toISOString(),duration:60});
      const otherId=(await other.json()).session.id;
      assert.equal((await call('/api/session/admin/campaigns/'+c.id+'/public-occurrence',adminJar,{occurrenceId:otherId},'PUT')).status,200);
      await call('/api/session/admin/campaigns/'+c.id,adminJar,{...body,title:'Renommée'},'PUT');
      assert.equal((await(await call('/api/session/campaign?slug=form-date')).json()).session.id,otherId);
    });

    if(process.env.TIMED_QA_CHROME)await t.test('seasonal dashboard: selector, dimensions, density and reduced motion',async()=>{
      const student=await createUser('winter@example.invalid');
      await db.query("UPDATE users SET class='2eme',branch='lettres' WHERE id=$1",[student.id]);
      await withTimedOfferBrowser(process.env.TIMED_QA_CHROME,origin,async({open,evaluate,until,command,errors,screenshot})=>{
        const dash=async (width,winter=false)=>{
          if(winter)await evaluate("localStorage.removeItem('synta:welcome-closed:"+student.id+"')");
          await open('/dashboard',token(student),width);
          await until(()=>evaluate("!document.querySelector('#events-list .loading-state')"),'dashboard sessions');
          if(winter){
            await until(()=>evaluate("!!document.querySelector('#welcome-sheet[open] .winter-sky')"),'winter welcome');
            assert.equal(await evaluate("document.querySelector('.welcome-sheet__body').scrollWidth<=document.querySelector('.welcome-sheet__body').clientWidth"),true);
            if(process.env.THEME_SHOTS){
              await evaluate("Promise.all(document.querySelector('#welcome-sheet').getAnimations({subtree:true}).filter(a=>a.effect.getTiming().iterations===1).map(a=>a.finished))");
              await screenshot(process.env.THEME_SHOTS+'-'+width+'-welcome.png');
            }
          }
          await evaluate("document.querySelector('#welcome-sheet[open] [data-welcome-close]')?.click()");
        };
        let previous='default';
        const choose=async theme=>{
          await open('/admin/pages/settings.html',token(admin),390);
          await until(()=>evaluate("!!document.querySelector('#themes input:checked')"),'saved setting');
          assert.equal(await evaluate("document.querySelector('#themes input:checked').value"),previous);
          await evaluate("document.querySelector('#themes input[value="+theme+"]').click();document.querySelector('#apply').click()");
          await until(()=>evaluate("document.querySelector('[role=status]').textContent==='Thème appliqué.'"),'theme saved');
          previous=theme;
          if(process.env.THEME_SHOTS && theme==='ramadan')await screenshot(process.env.THEME_SHOTS+'-admin.png');
        };
        const sizes=new Map();
        for(const theme of ['default','winter','ramadan']){
          if(theme!=='default')await choose(theme);
          const on=theme==='winter';
          for(const width of [360,390,430,768,1366,1920]){
            await dash(width,on);
            await until(()=>evaluate("document.querySelector('.greeting-cta') && document.querySelector('.greeting-illustration').naturalWidth>0 && document.fonts.status==='loaded'"),'hero loaded');
            assert.equal(await evaluate("document.querySelectorAll('#greeting-section .winter-sky').length"),Number(on));
            assert.equal(await evaluate("document.querySelector('meta[name=turbo-cache-control]').content"),'no-cache');
            assert.equal(await evaluate("document.querySelector('meta[name=turbo-visit-control]').content"),'reload');
            assert.equal(await evaluate("document.querySelectorAll('link[href*=dashboard-winter]').length"),Number(on));
            assert.equal(await evaluate("document.documentElement.scrollWidth<=innerWidth+1"),true);
            const size=await evaluate("JSON.stringify(['.greeting-card','.greeting-illustration'].map(s=>document.querySelector(s).getBoundingClientRect().toJSON()))");
            if(theme==='default')sizes.set(width,size);
            else {
              assert.equal(size,sizes.get(width));
              if(on)assert.equal(await evaluate("document.getAnimations().filter(a=>a.animationName==='synta-snow').length"),width<500?4:10);
              else assert.equal(await evaluate("document.getAnimations().filter(a=>a.animationName==='medina-sway').length"),width<500?2:3);
            }
            assert.equal(await evaluate("document.querySelectorAll('.medina').length"),Number(theme==='ramadan'));
            if(process.env.THEME_SHOTS)await screenshot(process.env.THEME_SHOTS+'-'+width+'-'+theme+'.png');
          }
          await command('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
          assert.equal(await evaluate("document.querySelector('#greeting-section').getAnimations({subtree:true}).filter(a=>/^(synta-snow|medina-)/.test(a.animationName)).length"),0);
          await command('Emulation.setEmulatedMedia',{features:[]});
          for(const width of [360,390,430,768,1366,1920]){
            await open('/app/courses',token(student),width);
            assert.equal(await evaluate("document.querySelectorAll('.courses-banner .winter-sky').length"),Number(on));
            assert.equal(await evaluate("document.documentElement.scrollWidth<=innerWidth+1"),true);
            assert.equal(await evaluate("(()=>{const input=document.querySelector('#search-courses');const r=input.getBoundingClientRect();return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===input})()"),true);
            if(process.env.THEME_SHOTS && on)await screenshot(process.env.THEME_SHOTS+'-'+width+'-catalog.png');
          }
        }
        await choose('default');
        await dash(390);
        assert.equal(await evaluate("document.querySelector('.winter-sky,.medina')===null"),true);
        assert.deepEqual(errors,[]);
      });
    });

    if(process.env.TIMED_QA_CHROME)await t.test('simple booking pages: visitor, one-click member, reserved, audience and calendar popup at mobile and desktop widths',async()=>{
      const {campaign:c,session,free,eligible,other}=simple;
      await withTimedOfferBrowser(process.env.TIMED_QA_CHROME,origin,async({open,evaluate,until,command,errors,screenshot})=>{
        const selector=JSON.stringify('[data-visibility="'+session.id+'"]');
        for(const width of [390,1440]){
          await open('/admin/pages/free-session.html',token(admin),width);
          await until(()=>evaluate("!!document.querySelector("+selector+")"),'individual free session switch');
          assert.equal(await evaluate("document.querySelector("+selector+").checked"),width===390);
          await evaluate("document.querySelector("+selector+").click()");
          await until(()=>evaluate("!document.querySelector("+selector+").disabled"),'visibility saved');
          assert.equal(await evaluate("document.querySelector("+selector+").checked"),width===1440);
        }
        for(const width of [320,375,390,430,768,1440]){
          await open('/session/'+c.slug,'',width);
          await until(()=>evaluate("document.querySelector('#booking-actions a.primary')!==null"),'visitor CTA');
          assert.equal(await evaluate("new URL(document.querySelector('#booking-actions a.primary').href).pathname+new URL(document.querySelector('#booking-actions a.primary').href).search"),'/register?next='+encodeURIComponent('/session/'+c.slug+'?reserver=1'));
          assert.equal(await evaluate("document.querySelector('#experience').hidden"),true,'no quiz for visitors');
          assert.match(await evaluate("document.querySelector('#campaign-target').textContent"),/Bac Sciences expérimentales/);
          assert.match(await evaluate("document.querySelector('#public-session-duration').textContent"),/60 min/);
          assert.equal(await evaluate('document.documentElement.scrollWidth>innerWidth+1'),false);
          assert.ok(await evaluate("[...document.querySelectorAll('#booking-actions .button')].every(b=>b.getBoundingClientRect().height>=44)"),'touch targets');
          if(process.env.FREE_QA_SCREENSHOTS)await screenshot(process.env.FREE_QA_SCREENSHOTS+'-simple-visitor-'+width+'.png');
        }
        // « Réserver ma place gratuite » opens a compact sign-up: name, e-mail, passwords and Continuer on one phone screen.
        for(const [width,height] of [[320,568],[360,640],[375,667],[390,844],[1440,900]]){
          await open('/session/'+c.slug,'',width);await until(()=>evaluate("document.querySelector('#booking-actions a.primary')!==null"),'CTA for register');
          await evaluate("document.querySelector('#booking-actions a.primary').click()");
          await until(()=>evaluate("location.pathname==='/register' && !!document.querySelector('#registerForm')"),'register page');
          if(width<500)await command('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true});
          assert.equal(await evaluate("document.body.classList.contains('auth-entry--booking')"),true);
          assert.match(await evaluate("document.querySelector('.booking-for').textContent"),/Révision Python/);
          assert.equal(await evaluate("document.querySelector('#registerForm').dataset.next"),'/session/'+c.slug+'?reserver=1');
          const fits=await evaluate("['fullName','email','password','confirmPassword','nextStep'].every(id=>{const r=document.getElementById(id).getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight;})");
          assert.equal(fits,true,'all account fields and Continuer visible without scrolling at '+width+'x'+height+': '+await evaluate("JSON.stringify(['fullName','nextStep'].map(id=>Math.round(document.getElementById(id).getBoundingClientRect().bottom)).concat(innerHeight))"));
          assert.equal(await evaluate('document.documentElement.scrollWidth>innerWidth+1'),false);
          if(process.env.FREE_QA_SCREENSHOTS)await screenshot(process.env.FREE_QA_SCREENSHOTS+'-register-'+width+'x'+height+'.png');
        }
        // Visitor follows « J’ai déjà un compte », logs in and lands on an automatic reservation.
        const loginUser=await createUser('simple-login@example.invalid');
        const bcrypt=(await import('bcrypt')).default;await db.query('UPDATE users SET password_hash=$2 WHERE id=$1',[loginUser.id,await bcrypt.hash('simple-login-password',4)]);
        await open('/session/'+c.slug,'',390);await until(()=>evaluate("document.querySelector('#booking-actions a.ghost')!==null"),'login link');
        await evaluate("document.querySelector('#booking-actions a.ghost').click()");
        await until(()=>evaluate("!!document.querySelector('#loginForm')"),'login page');
        await evaluate("document.querySelector('#email').value='simple-login@example.invalid';document.querySelector('#password').value='simple-login-password';document.querySelector('#loginForm').requestSubmit()");
        await until(()=>evaluate("location.pathname==='/dashboard' && !!document.querySelector('#event-modal[open]') && typeof dashboardBookingId!=='undefined' && dashboardBookingId==='"+session.id+"'"),'login returns and reserves');
        assert.equal(await evaluate('location.search'),'','reserve intent removed from the URL');
        assert.equal((await db.query('SELECT count(*)::int n FROM free_session_reservations WHERE user_id=$1 AND live_session_id=$2',[loginUser.id,session.id])).rows[0].n,1);
        // Eligible member: one click.
        for(const width of [390,1440]){
          await open('/session/'+c.slug,token(eligible),width);
          await until(()=>evaluate("document.querySelector('#booking-actions button.primary')?.textContent==='Réserver ma place gratuite' || document.querySelector('#booking').classList.contains('is-reserved')"),'member state');
          if(process.env.FREE_QA_SCREENSHOTS)await screenshot(process.env.FREE_QA_SCREENSHOTS+'-simple-member-'+width+'.png');
        }
        await evaluate("document.querySelector('#booking-actions button.primary').click()");
        await until(()=>evaluate("document.querySelector('#booking').classList.contains('is-reserved')"),'reserved state');
        assert.match(await evaluate("document.querySelector('#booking-actions').textContent"),/Voir dans mon calendrier/);
        if(process.env.FREE_QA_SCREENSHOTS)await screenshot(process.env.FREE_QA_SCREENSHOTS+'-simple-reserved-390.png');
        // Join opens on the page inside the 5-minute window.
        await db.query("UPDATE live_sessions SET scheduled_at=now()+interval '3 minutes' WHERE id=$1",[session.id]);
        await open('/session/'+c.slug,token(eligible),390);
        await until(()=>evaluate("[...document.querySelectorAll('#booking-actions a')].some(a=>a.textContent==='Rejoindre la séance' && a.getAttribute('href')==='/api/live/"+session.id+"/join')"),'join button');
        await db.query("UPDATE live_sessions SET scheduled_at=now()+interval '2 days' WHERE id=$1",[session.id]);
        // Another class: explained, nothing to click that books.
        await open('/session/'+c.slug,token(other),390);
        await until(()=>evaluate("document.querySelector('#booking-status').textContent.includes('autre classe')"),'audience message');
        assert.equal(await evaluate("document.querySelector('#booking-actions button')"),null);
        // Calendar popup: « Gratuite » card books in place without the session page.
        const calendarStudent=await createUser('simple-calendar@example.invalid');
        // Open the fixture's week even when today is Saturday or Sunday.
        await evaluate("sessionStorage.setItem('calendarDate',new Date(Date.now()+2*86400000).toISOString())");
        await open('/app/calendar',token(calendarStudent),390);
        await until(()=>evaluate("document.querySelector('.calendar-event.is-free-offer, .calendar-agenda-row.is-free-offer')!==null"),'free offer in calendar');
        assert.match(await evaluate("document.querySelector('.is-free-offer').textContent"),/Gratuite/);
        // Free popup = special event: hero + Bugi, title, « 100 % gratuite », date, j/h/min/s countdown, CTA on the first screen, « Plus tard ».
        // Real time from the database: the reminder refresh re-syncs an open popup whose date differs from /api/live/upcoming.
        const realStart=(await db.query('SELECT scheduled_at FROM live_sessions WHERE id=$1',[session.id])).rows[0].scheduled_at.toISOString();
        const bookable={id:session.id,title:c.title,scheduled_at:realStart,duration_minutes:60,status:'scheduled',access:'free',reserve_url:'/session/'+c.slug,reserve_slug:c.slug};
        const showPopup=event=>evaluate("window.closeModal?.();window.showEventDetails("+JSON.stringify(event)+",new Date())");
        const primary="[...document.querySelectorAll('#event-modal .modal-btn-primary')].find(b=>!b.hidden)";
        for(const [width,height] of [[320,568],[375,667],[390,844],[1440,900]]){
          await open('/app/calendar',token(calendarStudent),width);
          await command('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<500});
          await until(()=>evaluate("typeof window.showEventDetails==='function'"),'popup script');
          await showPopup(bookable);
          await until(()=>evaluate("document.querySelector('#event-modal.is-free-event[open]')!==null"),'free popup open');
          assert.deepEqual(JSON.parse(await evaluate("JSON.stringify(['.free-event-kicker','.free-event-welcome','#live-popup-title','.free-event-chip'].map(s=>document.querySelector('#event-modal '+s)?.textContent))")),['Événement spécial','Prêt à relever le défi ?',c.title,'100 % gratuite']);
          assert.equal(await evaluate("new URL(document.querySelector('#event-modal .free-event-bugi').src).pathname"),'/source/mini-bugi-dashboard.webp');
          await until(()=>evaluate("document.querySelector('#event-modal .free-event-bugi').naturalWidth>0"),'Bugi loaded');
          assert.match(await evaluate("document.querySelector('#event-modal .free-event-date').textContent"),/^[A-Z][a-zé]+ \d{1,2} [a-zéû]+ à \d{2}h\d{2}$/);
          assert.equal(await evaluate("[...document.querySelectorAll('#event-modal .countdown-label')].map(l=>l.textContent).join(',')"),'j,h,min,s');
          assert.match(await evaluate("document.querySelector('#event-modal .countdown-value').textContent"),/^0[12]$/);
          assert.equal(await evaluate("getComputedStyle(document.querySelector('#event-modal .countdown-unit')).flexDirection"),'row','value and unit on one line');
          assert.equal(await evaluate(primary+".textContent"),'Réserver ma place gratuite');
          assert.equal(await evaluate("[...document.querySelectorAll('#event-modal button')].some(b=>b.textContent.trim()==='Fermer')"),false,'no big Fermer');
          assert.equal(await evaluate("document.querySelector('#event-modal .free-event-later').textContent"),'Plus tard');
          // Measure final touch targets after the entrance scale animation.
          await until(()=>evaluate("!document.querySelector('#event-modal').getAnimations({subtree:true}).some(a=>a.playState==='running' && a.effect.getTiming().iterations!==Infinity)"),'popup settled');
          const fit=JSON.parse(await evaluate("JSON.stringify((()=>{const m=document.querySelector('#event-modal'),r=m.getBoundingClientRect(),cta=("+primary+").getBoundingClientRect();return{cta:cta.bottom<=Math.min(innerHeight,r.bottom)&&cta.top>=r.top,modalX:m.scrollWidth<=m.clientWidth,page:document.documentElement.scrollWidth<=innerWidth+1,inside:r.left>=0&&r.right<=innerWidth,targets:[...m.querySelectorAll('button:not([hidden]),a')].every(b=>b.getBoundingClientRect().height>=44),scroll:m.scrollTop}})())"));
          assert.deepEqual(fit,{cta:true,modalX:true,page:true,inside:true,targets:true,scroll:0},'popup fits at '+width+'x'+height+': '+await evaluate("JSON.stringify([...document.querySelectorAll('#event-modal button:not([hidden]),#event-modal a')].map(b=>b.className+'|'+b.textContent.trim().slice(0,20)+'|'+Math.round(b.getBoundingClientRect().height)))"));
          assert.equal(await evaluate("document.activeElement?.classList.contains('close')"),true,'focus starts on the close button');
          if(process.env.FREE_QA_SCREENSHOTS){await until(()=>evaluate("!document.querySelector('#event-modal').getAnimations({subtree:true}).some(a=>a.playState==='running')"),'popup settled'); await screenshot(process.env.FREE_QA_SCREENSHOTS+'-popup-'+width+'.png');}
        }
        // Premium popups keep the standard design.
        await showPopup({id:'locked-demo',title:'Séance Premium',scheduled_at:bookable.scheduled_at,duration_minutes:60,status:'scheduled',access:'locked',offers:[]});
        assert.equal(await evaluate("document.querySelector('#event-modal').classList.contains('is-free-event')"),false);
        assert.equal(await evaluate("[...document.querySelectorAll('#event-modal button')].some(b=>b.textContent.trim()==='Fermer') && !document.querySelector('#event-modal .free-event-hero')"),true);
        // « Plus tard » closes.
        await showPopup(bookable);await evaluate("document.querySelector('#event-modal .free-event-later').click()");
        assert.equal(await evaluate("document.querySelector('#event-modal').open"),false);
        await showPopup(bookable);
        await evaluate(primary+".click()");
        await until(()=>evaluate("document.querySelector('#event-modal .free-event-reserved')?.textContent==='Ta place est réservée !'"),'popup reserved');
        assert.equal(await evaluate(primary+".textContent"),'Voir mon calendrier');
        assert.equal((await db.query('SELECT count(*)::int n FROM free_session_reservations WHERE user_id=$1 AND live_session_id=$2',[calendarStudent.id,session.id])).rows[0].n,1);
        if(process.env.FREE_QA_SCREENSHOTS){await until(()=>evaluate("!document.querySelector('#event-modal').getAnimations({subtree:true}).some(a=>a.playState==='running')"),'popup settled'); await screenshot(process.env.FREE_QA_SCREENSHOTS+'-popup-reserved-1440.png');}
        // Booked, before the window: reserved + hint, no join button. Window open: « Rejoindre la séance ». Ended: existing ended badge.
        await open('/app/calendar',token(calendarStudent),390);await until(()=>evaluate("typeof window.showEventDetails==='function'"),'popup script');
        // Let the calendar finish syncing the original date before moving the session.
        await evaluate('window.syntaLiveReminders.upcoming().then(()=>true)');
        const booked={id:session.id,title:c.title,duration_minutes:60,status:'scheduled',access:'free',has_join_link:true};
        await showPopup({...booked,scheduled_at:bookable.scheduled_at,join_opens_at:new Date(Date.parse(bookable.scheduled_at)-300000).toISOString()});
        assert.deepEqual(JSON.parse(await evaluate("JSON.stringify([document.querySelector('#event-modal .free-event-reserved').hidden,document.querySelector('#join-btn').hidden,document.querySelector('#event-modal .free-event-hint').hidden])")),[false,true,false]);
        if(process.env.FREE_QA_SCREENSHOTS){await until(()=>evaluate("!document.querySelector('#event-modal').getAnimations({subtree:true}).some(a=>a.playState==='running')"),'popup settled'); await screenshot(process.env.FREE_QA_SCREENSHOTS+'-popup-booked-390.png');}
        const soon=(await db.query("UPDATE live_sessions SET scheduled_at=now()+interval '3 minutes' WHERE id=$1 RETURNING scheduled_at",[session.id])).rows[0].scheduled_at;
        // Sync the rescheduled session before opening the modal so stale data cannot replace its new time.
        await evaluate('window.syntaLiveReminders.refresh().then(()=>true)');
        await showPopup({...booked,scheduled_at:soon.toISOString(),join_opens_at:new Date(soon.getTime()-300000).toISOString()});
        assert.deepEqual(JSON.parse(await evaluate("JSON.stringify([document.querySelector('#join-btn').hidden,document.querySelector('#join-btn').disabled,document.querySelector('#join-btn').textContent,document.querySelector('#event-modal .free-event-hint').hidden])")),[false,false,'Rejoindre la séance',true]);
        if(process.env.FREE_QA_SCREENSHOTS){await until(()=>evaluate("!document.querySelector('#event-modal').getAnimations({subtree:true}).some(a=>a.playState==='running')"),'popup settled'); await screenshot(process.env.FREE_QA_SCREENSHOTS+'-popup-join-390.png');}
        await db.query("UPDATE live_sessions SET scheduled_at=$2 WHERE id=$1",[session.id,realStart]);
        await showPopup({...booked,id:'ended-demo',scheduled_at:new Date(Date.now()-7200000).toISOString(),ends_at:new Date(Date.now()-3600000).toISOString()});
        assert.match(await evaluate("document.querySelector('#event-modal .event-live-badge').textContent"),/Séance terminée/);
        assert.equal(await evaluate("document.querySelector('#join-btn').hidden && document.querySelector('#event-modal .free-event-reserved').hidden"),true);
        await evaluate("window.closeModal()");
        await open('/dashboard',token(free),390);
        await until(()=>evaluate("[...document.querySelectorAll('.up-badge--free')].some(b=>b.textContent.includes('réservée'))"),'dashboard reserved badge');
        // Dashboard event card: shown only for a relevant free session, built from the same data as « À venir ».
        const settle="!document.querySelector('#event-modal')?.getAnimations({subtree:true}).some(a=>a.playState==='running')";
        const dash=async(user,width,height)=>{
          await open('/dashboard',token(user),width);
          if(height)await command('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<500});
          await until(()=>evaluate("!document.querySelector('#events-list .loading-state')"),'dashboard sessions');
          await evaluate("document.querySelector('#welcome-sheet[open] [data-welcome-close]')?.click();if(document.querySelector('#event-modal')?.open)window.closeModal()");
        };
        const card="document.querySelector('#free-event-section')";
        const cardShot=async name=>{if(process.env.FREE_QA_SCREENSHOTS){await until(()=>evaluate(settle),'settled');await screenshot(process.env.FREE_QA_SCREENSHOTS+'-dash-'+name+'.png');}};
        const cardFits=async()=>JSON.parse(await evaluate("JSON.stringify((()=>{const c="+card+",r=c.getBoundingClientRect(),cta=c.querySelector('.free-event-cta').getBoundingClientRect(),g=document.querySelector('#greeting-section').getBoundingClientRect();return{below:r.top>=g.bottom&&r.top-g.bottom<40,page:document.documentElement.scrollWidth<=innerWidth+1,inside:cta.right<=r.right+0.5&&cta.left>=r.left,target:cta.height>=44,compact:r.height<=(innerWidth<560?250:130)}})())"));
        // No relevant session (a class with no free campaign): no card, no empty row, layout as before.
        const noEvent=await createUser('simple-dashboard-none@example.invalid');await db.query("UPDATE users SET class='2eme',branch='lettres' WHERE id=$1",[noEvent.id]);
        await dash(noEvent,390);
        assert.deepEqual(JSON.parse(await evaluate("JSON.stringify(["+card+".hidden,"+card+".childElementCount,document.querySelector('.dashboard-container').classList.contains('has-free-event'),getComputedStyle(document.querySelector('.dashboard-container')).gridTemplateAreas.includes('event')])")),[true,0,false,false]);
        await cardShot('none-390');
        const demoIds=[];
        await command('Network.setBlockedURLs',{urls:['*youtube-nocookie.com*']});
        for(let n=1;n<=3;n++){
          const entry={id:randomUUID(),title:'Révision gratuite '+n,startTime:'2025-10-0'+n+'T18:00:00+01:00',durationMinutes:60,
            replayUrl:'https://www.youtube.com/watch?v=abcdefghijk',freeReplayTargets:['2eme:lettres']};
          assert.equal((await call('/api/live/replays',adminJar,entry)).status,201);
          demoIds.push(entry.id);
        }
        await db.query("INSERT INTO learning_resources(live_session_id,title,file_name,object_key,content_type,file_size) VALUES($1,'Test','test.pdf','test.pdf','application/pdf',20)",[demoIds[2]]);
        for(const width of [360,390,1440]){
          await dash(noEvent,width);
          await until(()=>evaluate("document.querySelectorAll('.free-watch').length===2"),'free replays visible');
          assert.equal(await evaluate("document.querySelector('.free-watch strong').textContent"),'Révision gratuite 3');
          assert.equal(await evaluate("document.documentElement.scrollWidth<=innerWidth+1"),true);
          await evaluate("document.querySelector('#free-replays button').click()");
          assert.equal(await evaluate("document.querySelectorAll('.free-watch').length"),3);
          await evaluate("document.querySelector('.free-watch').click()");
          await until(()=>evaluate("!!document.querySelector('#free-viewer[open] iframe')"),'free replay player');
          assert.equal(await evaluate("document.querySelector('#free-viewer a').textContent.includes('test.pdf')"),true);
          await evaluate("document.querySelector('#free-viewer header button').click()");
        }
        assert.equal((await db.query("SELECT count(*)::int n FROM live_session_activity WHERE live_session_id=$1 AND user_id=$2 AND kind='replay'",[demoIds[2],noEvent.id])).rows[0].n,1);
        await dash(noEvent,390);
        await evaluate("location.assign('/replay/revision-gratuite-1')");
        await until(()=>evaluate("document.querySelector('#free-viewer[open] h2')?.textContent==='Révision gratuite 1'"),'short link opens older replay');
        await until(()=>evaluate("!!document.querySelector('#free-viewer .course-player-switch')"),'replay share control loaded');
        assert.equal(await evaluate("document.querySelector('#free-viewer .course-player-switch').textContent.trim()"),'Partager');
        // Session for another class: never shown to that student (a session of their own class may be).
        await dash(other,390);
        assert.equal(await evaluate("document.querySelector('#free-replays').hidden"),true);
        assert.equal(await evaluate(card+".hidden || "+card+".querySelector('.free-event-title').textContent!=="+JSON.stringify(c.title)),true);
        // Eligible free student: « Réserver ma place gratuite » at every width.
        const dashFree=await createUser('simple-dashboard-free@example.invalid');
        for(const [width,height] of [[320,568],[375,667],[390,844],[1440,900]]){
          await dash(dashFree,width,height);
          await until(()=>evaluate(card+".classList.contains('is-available')"),'available card at '+width);
          assert.equal(await evaluate(card+".querySelector('.free-event-kicker').textContent"),'Événement spécial · 100 % gratuit');
          assert.equal(await evaluate(card+".querySelector('.free-event-title').textContent"),c.title);
          assert.match(await evaluate(card+".querySelector('.free-event-when').textContent.trim()"),/^[A-Z][a-zé]+ \d{1,2} [a-zéû]+ à \d{2}h\d{2}$/);
          assert.equal(await evaluate(card+".querySelector('.free-event-cta').textContent"),'Réserver ma place gratuite');
          assert.deepEqual(await cardFits(),{below:true,page:true,inside:true,target:true,compact:true},'card layout at '+width);
          await cardShot('available-'+width);
        }
        // One click books through the shared booking path; card, « À venir » and the database agree.
        await evaluate(card+".querySelector('.free-event-cta').click()");
        await until(()=>evaluate(card+".classList.contains('is-reserved')"),'card reserved');
        assert.match(await evaluate(card+".querySelector('.free-event-status').textContent"),/Ta place est réservée !/);
        assert.equal(await evaluate("document.activeElement?.classList.contains('free-event-cta')"),true,'focus stays on the card');
        await until(()=>evaluate("[...document.querySelectorAll('.up-badge--free')].some(b=>b.textContent.includes('réservée'))"),'À venir updated');
        assert.equal((await db.query("SELECT count(*)::int n FROM free_session_reservations WHERE user_id=$1 AND live_session_id=$2 AND status<>'cancelled'",[dashFree.id,session.id])).rows[0].n,1);
        await cardShot('reserved-1440');
        // Reserved: « Voir les détails » opens the special free-session popup.
        await evaluate(card+".querySelector('.free-event-cta').click()");
        await until(()=>evaluate("document.querySelector('#event-modal.is-free-event[open] .free-event-reserved')!==null"),'free popup from card');
        await evaluate("window.closeModal()");
        await dash(dashFree,390);await until(()=>evaluate(card+".classList.contains('is-reserved')"),'reserved after reload');
        await cardShot('reserved-390');
        // Eligible premium student: same compact card, course continuation still in place.
        const dashPremium=await createUser('simple-dashboard-premium@example.invalid');
        const premiumCourse=(await db.query("INSERT INTO courses(title,is_published) VALUES('Cours Premium',true) RETURNING id")).rows[0].id;
        await db.query('INSERT INTO enrollments(user_id,course_id) VALUES($1,$2)',[dashPremium.id,premiumCourse]);
        await dash(dashPremium,1440,900);
        await until(()=>evaluate(card+".classList.contains('is-available')"),'premium card');
        assert.equal(await evaluate("!document.querySelector('#learn-section').hidden && document.querySelector('#greeting-section').nextElementSibling.id==='free-event-section'"),true);
        assert.deepEqual(await cardFits(),{below:true,page:true,inside:true,target:true,compact:true});
        await cardShot('premium-1440');
        // Joinable: « Rejoindre la séance » uses the authorized join route.
        await db.query("UPDATE live_sessions SET scheduled_at=now()+interval '3 minutes' WHERE id=$1",[session.id]);
        await dash(dashFree,390);
        await until(()=>evaluate(card+".classList.contains('is-joinable')"),'joinable card');
        assert.deepEqual(JSON.parse(await evaluate("JSON.stringify((a=>[a.tagName,a.textContent.trim(),a.getAttribute('href'),a.target])("+card+".querySelector('.free-event-cta')))")),['A','Rejoindre la séance','/api/live/'+session.id+'/join','_blank']);
        await cardShot('joinable-390');
        // Ended or cancelled: the card disappears.
        await db.query("UPDATE live_sessions SET scheduled_at=now()-interval '2 hours' WHERE id=$1",[session.id]);
        await dash(dashFree,390);
        assert.equal(await evaluate(card+".hidden && !document.querySelector('.dashboard-container').classList.contains('has-free-event')"),true,'ended session hides the card');
        await db.query("UPDATE live_sessions SET scheduled_at=$2,status='cancelled' WHERE id=$1",[session.id,realStart]);
        await dash(dashFree,390);
        assert.equal(await evaluate(card+".hidden"),true,'cancelled session hides the card');
        await dash(dashPremium,390);
        assert.equal(await evaluate(card+".hidden"),true,'cancelled session is not offered');
        await db.query("UPDATE live_sessions SET status='scheduled' WHERE id=$1",[session.id]);
        assert.deepEqual(errors,[]);
      });
    });

    await t.test('faculty registration, Google completion and mobile Licence search', async () => {
      const input = {email:'fac@example.invalid',password:'faculty-test-password',name:'Fac Test',phone:'22334455',
        class:'other',branch:'other',learnerType:'faculty',facultyProgram:'ig'};
      for (const change of [{facultyProgram:null},{facultyProgram:'unknown'},{class:'bac'},{learnerType:'school'}]) {
        assert.equal((await call('/api/auth/register',jar(),{...input,...change})).status,400);
      }
      await db.query("INSERT INTO faculty_programs(code,category,degree,active) VALUES('inactive','QA','QA',false)");
      assert.equal((await call('/api/auth/register',jar(),{...input,facultyProgram:'inactive'})).status,400);
      const result = await call('/api/auth/register',jar(),input);
      assert.ok(result.ok,await result.text());
      const read = async email => (await db.query('SELECT class,branch,faculty_program_code FROM users WHERE email=$1',[email])).rows[0];
      assert.deepEqual(await read(input.email),{class:'other',branch:'other',faculty_program_code:'ig'});
      const list = await (await call('/api/admin/students?searchTerm=fac@example.invalid',adminJar)).json();
      assert.match(list.data.find(row=>row.email===input.email).licence,/informatique de gestion/);
      const google = await createUser('fac-google@example.invalid');
      await db.query('UPDATE users SET class=NULL,branch=NULL,phone=NULL WHERE id=$1',[google.id]);
      const complete = facultyProgram => call('/api/auth/complete-profile',jar(google),{
        user_class:'other',user_branch:'other',phone:input.phone,learnerType:'faculty',facultyProgram});
      assert.equal((await complete('unknown')).status,400);
      assert.equal((await complete('emd')).status,200);
      assert.equal((await complete('ig')).status,400);
      assert.equal((await read('fac-google@example.invalid')).faculty_program_code,'emd');
      if(process.env.TIMED_QA_CHROME) await withTimedOfferBrowser(process.env.TIMED_QA_CHROME,origin,async({command,evaluate,until})=>{
        await command('Page.navigate',{url:origin+'/register'});
        await until(()=>evaluate("document.readyState==='complete' && !!document.querySelector('#facultyProgram')"),'faculty fields');
        await evaluate("fullName.value='QA Fac'; document.querySelector('#email').value='qa-fac@example.invalid'; password.value=confirmPassword.value='faculty-test-password'; nextStep.click(); document.querySelector('[value=faculty]').click()");
        await until(()=>evaluate("!document.querySelector('#facultyProgram').disabled && !profileStep.hidden"),'licence picker');
        await evaluate("facultySearch.value='marketing';facultySearch.dispatchEvent(new Event('input'));facultyProgram.value='emd';facultyProgram.dispatchEvent(new Event('change'))");
        assert.equal(await evaluate("facultyProgram.value"),'emd');
        for(const width of [360,390,1440]){
          await command('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width<500});
          if (width < 500) {
            await until(()=>evaluate("!!document.querySelector('#pf-choice')?.offsetWidth"), 'mobile licence picker');
            await evaluate("document.querySelector('#pf-choice').click()");
            assert.equal(await evaluate("document.querySelector('.pf-results').scrollWidth<=document.querySelector('.pf-results').clientWidth && facultySearch.offsetWidth===0"), true);
            await evaluate("(()=>{const q=document.querySelector('.pf-picker input'); q.value='gestion'; q.dispatchEvent(new Event('input')); document.querySelector('.pf-results button[value=sg]:not([hidden])').click()})()");
            assert.equal(await evaluate("facultyProgram.value"), 'sg');
            await evaluate("document.querySelector('#pf-choice').click();document.querySelector('.pf-results button[value=emd]').click()");
          } else await until(()=>evaluate('facultyProgram.offsetWidth>0'), 'desktop licence selector');
          assert.equal(await evaluate("document.documentElement.scrollWidth<=innerWidth && schoolFields.hidden && facultyProgram.value==='emd'"),true);
        }
        await evaluate("phone.value='22334455';registerSubmitBtn.click()");
        await until(async()=> (await read('qa-fac@example.invalid'))?.faculty_program_code==='emd','saved licence');
      });
    });
    await t.test('Faculté offers select exact programmes across discovery, editing and checkout', async () => {
      const fac = await createUser('faculty-offer@example.invalid');
      const excluded = await createUser('faculty-excluded@example.invalid');
      const second = await createUser('faculty-second@example.invalid');
      for (const [user,code] of [[fac,'ig'],[excluded,'sg'],[second,'sg-1']]) {
        await db.query("UPDATE users SET class='other',branch='other',faculty_program_code=$1 WHERE id=$2",[code,user.id]);
      }
      const path = '/api/admin/offers';
      const form = {title:'Faculté QA',fixed_price:45,is_active:true,audience:'faculty',target_classes:['faculty'],target_branches:['licence:ig','licence:sg-1']};
      for (const target_branches of [[],['licence:unknown'],['licence:inactive'],['informatique']]) {
        assert.equal((await call(path,adminJar,{...form,target_branches})).status,400);
      }
      const created = await call(path,adminJar,form);
      assert.ok(created.ok,await created.text());
      const {data} = await (await call(path,adminJar)).json();
      const {id,faculty_labels} = data.find(row=>row.title===form.title);
      assert.equal(faculty_labels.length,2);
      const course = (await db.query("INSERT INTO courses(title,is_published) VALUES('Cours faculté',true) RETURNING id")).rows[0].id;
      await db.query('INSERT INTO offer_courses(offer_id,course_id) VALUES($1,$2)',[id,course]);
      const visible = async user => (await (await call('/api/offers',jar(user))).json()).offers.some(o=>o.id===id);
      for (const user of [fac,second,excluded,existing,null]) {
        const expected = user===fac || user===second;
        assert.equal(await visible(user),expected);
        const courses = await (await call('/api/courses',jar(user))).json();
        assert.equal(courses.some(c=>c.id===course),expected);
      }
      assert.equal((await call('/api/purchase/offer',jar(excluded),{offerId:id})).status,404);
      if (process.env.TIMED_QA_CHROME) await withTimedOfferBrowser(process.env.TIMED_QA_CHROME,origin,async({open,evaluate,until})=>{
        for(const width of [360,390,1440]){
          await open('/admin/pages/offers.html',token(admin),width);
          await until(()=>evaluate("document.querySelector('#offersList').textContent.includes('Faculté QA')"),'faculty offer');
          await evaluate("editOffer('"+id+"')");
          assert.equal(await evaluate("selectedPrograms().length"),2);
          assert.equal(await evaluate("facultyList.scrollWidth<=facultyList.clientWidth+1 && facultyList.clientWidth>0"),true);
          await evaluate("facultySearch.value='marketing';filterPrograms()");
          assert.equal(await evaluate("selectedPrograms().length"),2);
          assert.equal(await evaluate("facultyList.querySelector('input[value=\"ig\"]').closest('label').hidden"),true);
          await evaluate("closeModal();openModal()");
          assert.equal(await evaluate("selectedPrograms().length"),0);
        }
      });
      const edited = await call(path,adminJar,{...form,id,target_branches:['licence:ig']});
      assert.ok(edited.ok,await edited.text());
      assert.equal(await visible(second),false);
      assert.equal(await visible(fac),true);
      const timed = (await db.query("INSERT INTO offers(title,fixed_price,access_mode,target_classes,target_branches) VALUES('Licence mensuelle',40,'monthly',ARRAY['faculty'],ARRAY['licence:ig']) RETURNING id")).rows[0].id;
      await db.query('INSERT INTO offer_courses(offer_id,course_id) VALUES($1,$2)',[timed,course]);
      const previous = process.env.TIMED_OFFER_SALES_ENABLED;
      process.env.TIMED_OFFER_SALES_ENABLED='true';
      try {
        const quote = user => call('/api/purchase/offer/quote',jar(user),{offerId:timed});
        assert.equal((await quote(excluded)).status,403);
        assert.equal((await quote(fac)).status,200);
        await (await import('../services/admin-planning.js')).adminPlanning(db,null);
      } finally {
        if(previous===undefined) delete process.env.TIMED_OFFER_SALES_ENABLED;
        else process.env.TIMED_OFFER_SALES_ENABLED=previous;
      }
      const bought = await call('/api/purchase/offer',jar(fac),{offerId:id});
      assert.ok(bought.ok,await bought.text());
    });
    await t.test('optional email confirmation retains unverified status, safe login and later verification without account takeover',async()=>{
      const response=await call('/api/session/admin/campaigns',adminJar,{slug:'deferred-email',title:'Séance découverte',subject:'Informatique',target_class:'3eme',target_branch:'informatique',scheduled_at:null,duration_minutes:90,is_active:true,is_default:false});
      assert.equal(response.status,201);const c=(await response.json()).campaign;
      const question=(await db.query(`INSERT INTO session_questions(text,type,options,correct_answer,free_session_id) VALUES('Combien ?','multiple_choice','["a","b"]','"a"',$1) RETURNING id`,[c.id])).rows[0].id;
      const occurrenceResponse=await call('/api/session/admin/campaigns/'+c.id+'/occurrences',adminJar,{id:randomUUID(),startTime:new Date(Date.now()+8*86400000).toISOString(),duration:90});assert.equal(occurrenceResponse.status,201);const occurrence=(await occurrenceResponse.json()).session;
      assert.equal((await call('/api/session/admin/campaigns/'+c.id+'/public-occurrence',adminJar,{occurrenceId:occurrence.id},'PUT')).status,200);
      const activation='/api/session/guest/activate',password='deferred-secure-password';
      assert.equal((await call(activation,jar(),{slug:c.slug,password,userId:admin.id,registrationId:randomUUID(),email_verified:true})).status,401);
      const visitor=jar();await call(startPath,visitor,{slug:c.slug});
      assert.equal((await call(activation,visitor,{slug:c.slug,password})).status,409,'unfinished quiz cannot skip verification');
      await call(submitPath,visitor,{slug:c.slug,answers:{[question]:'a'}});
      assert.equal((await call(activation,visitor,{slug:c.slug,password})).status,409,'unbound guest cannot activate an arbitrary registration');
      assert.equal((await call('/api/session/register',visitor,{slug:c.slug,full_name:'Deferred student',email:'deferred@example.invalid',phone:'22113344',track:'1ere',branch:'lettres'})).status,202);
      const results=await Promise.all([1,2].map(()=>call(activation,visitor,{slug:c.slug,password,userId:admin.id,role:'admin',email_verified:true})));
      assert.deepEqual(results.map(result=>result.status).sort(),[200,409]);
      const result=await results.find(res=>res.status===200).json();assert.equal(result.emailVerified,false);assert.equal(result.reserved,true);assert.equal(result.session.id,occurrence.id);
      const user=(await db.query("SELECT * FROM users WHERE email='deferred@example.invalid'")).rows[0];
      assert.equal(user.email_verified,false);assert.equal(user.role,'user');assert.equal(user.class,'3eme');assert.equal(user.branch,'informatique');assert.match(user.verification_token,/^[a-f0-9]{64}$/);
      assert.equal((await db.query('SELECT count(*)::int n FROM enrollments WHERE user_id=$1',[user.id])).rows[0].n,0);
      assert.equal((await call('/api/live/session/'+occurrence.id,visitor)).status,200);
      assert.equal((await call('/api/session/guest/claim',visitor,{slug:c.slug})).status,200,'deferred account retains its authenticated guest result');
      const loginJar=jar();assert.equal((await call('/api/auth/login',loginJar,{email:user.email,password})).status,200,'optional free account can reconnect');
      assert.equal((await call('/api/auth/login',jar(),{email:user.email,password:'wrong-password'})).status,401);
      const bcrypt=(await import('bcrypt')).default;
      const regular=await createUser('regular-unverified@example.invalid','user',false);await db.query('UPDATE users SET password_hash=$2 WHERE id=$1',[regular.id,await bcrypt.hash(password,4)]);
      const quizVisitor=jar();
      await call(startPath,quizVisitor,{slug:c.slug});
      await call(submitPath,quizVisitor,{slug:c.slug,answers:{[question]:'a'}});
      assert.equal((await call('/api/auth/login',quizVisitor,{email:regular.email,password})).status,200);
      const claimPath='/api/session/guest/claim';
      assert.equal((await call(claimPath,quizVisitor,{slug:c.slug})).status,403,'wrong class remains blocked');
      await db.query("UPDATE users SET class='3eme',branch='informatique' WHERE id=$1",[regular.id]);
      const claimed=await call(claimPath,quizVisitor,{slug:c.slug});
      assert.equal(claimed.status,200);
      assert.equal((await claimed.json()).session.id,occurrence.id);
      await db.query("UPDATE live_sessions SET scheduled_at=now()+interval '3 minutes' WHERE id=$1",[occurrence.id]);
      for (const cookies of [quizVisitor,visitor]) {
        const joined=await call('/api/live/'+occurrence.id+'/join',cookies);
        assert.equal(joined.status,302);
        assert.match(joined.headers.get('location'),/^https:/);
        assert.equal((await (await call('/api/auth/verification/status',cookies)).json()).emailVerified,false);
      }
      await db.query('UPDATE live_sessions SET scheduled_at=$1 WHERE id=$2',[occurrence.scheduled_at,occurrence.id]);
      assert.equal((await call('/api/auth/login',jar(),{email:regular.email,password})).status,200,'unconfirmed accounts sign in since 2026-12-06 (money actions and paid lives wait for confirmation)');
      googlePayload={sub:'deferred-unverified-google',email:user.email,email_verified:true,name:'Different identity'};
      assert.equal((await call('/api/auth/google',jar(),{credential:'mock-google-token'})).status,409,'Google cannot link an unverified local account');
      const strangerAttempt=jar();await call(startPath,strangerAttempt,{slug:c.slug});await call(submitPath,strangerAttempt,{slug:c.slug,answers:{[question]:'b'}});
      assert.equal((await call('/api/session/register',strangerAttempt,{slug:c.slug,full_name:'Impostor',email:user.email,phone:'22113345'})).status,202);
      assert.equal((await call(activation,strangerAttempt,{slug:c.slug,password:'attacker-password',registrationId:user.id})).status,409);
      assert.equal((await db.query('SELECT password_hash FROM users WHERE id=$1',[user.id])).rows[0].password_hash,user.password_hash);
      assert.equal((await call('/api/auth/verification/status')).status,401);
      assert.equal((await call('/api/auth/verification/reminder',jar(),{})).status,401);
      assert.equal((await(await call('/api/auth/verification/status',loginJar)).json()).emailVerified,false);
      const adminBefore=(await db.query('SELECT to_jsonb(u) row FROM users u WHERE id=$1',[admin.id])).rows;
      assert.equal((await call('/api/auth/verification/reminder',loginJar,{email:admin.email,userId:admin.id})).status,200);
      assert.equal(emails.at(-1).email,user.email);const laterToken=emails.at(-1).token;
      assert.deepEqual((await db.query('SELECT to_jsonb(u) row FROM users u WHERE id=$1',[admin.id])).rows,adminBefore);
      assert.equal((await db.query('SELECT email_verified FROM users WHERE id=$1',[user.id])).rows[0].email_verified,false,'sending a reminder is not verification');
      assert.equal((await call('/auth/verify-email?token='+laterToken)).status,200);
      assert.equal((await(await call('/api/auth/verification/status',loginJar)).json()).emailVerified,true);
      const verifiedUser=(await db.query('SELECT * FROM users WHERE id=$1',[user.id])).rows[0];assert.equal(verifiedUser.password_hash,user.password_hash);assert.equal(verifiedUser.balance,user.balance);assert.equal(verifiedUser.verification_token,null);
      if(process.env.TIMED_QA_CHROME)await withTimedOfferBrowser(process.env.TIMED_QA_CHROME,origin,async({open,evaluate,until,command,errors})=>{
        const earlier=jar();await call(startPath,earlier,{slug:c.slug});await call(submitPath,earlier,{slug:c.slug,answers:{[question]:'a'}});
        for(const [name,value]of earlier)if(name.startsWith('synta_free_'))await command('Network.setCookie',{name,value,url:origin,path:'/api/session',httpOnly:true});
        await open('/session/'+c.slug,'',390);await until(()=>evaluate("!document.querySelector('#result-panel').hidden"),'deferred result');
        await evaluate("document.querySelector('#save-result').click();document.querySelector('#full_name').value='Browser deferred';document.querySelector('#email').value='browser-deferred@example.invalid';document.querySelector('#phone').value='22113346'");
        assert.equal(await evaluate("document.querySelector('#skip-email-confirmation').hidden"),false,'skip is available without manually requesting an email');
        await evaluate("document.querySelector('#skip-email-confirmation').click()");await until(()=>evaluate("document.querySelector('#password-modal').open"),'direct skip creates pending registration');assert.match(await evaluate("document.querySelector('#password-verification-state').textContent"),/plus tard/);
        await evaluate("document.querySelector('#modal-password').value='browser-deferred-password';document.querySelector('#modal-password-confirm').value='browser-deferred-password';document.querySelector('#password-form').requestSubmit()");await until(()=>evaluate("!document.querySelector('#result-panel').hidden&&document.querySelector('#reservation-confirmation').textContent.includes('Ta place est réservée')"),'deferred account and reservation');
        assert.match(await evaluate("document.querySelector('#reservation-confirmation').textContent"),/confirmer ton e-mail plus tard/);
        assert.equal((await db.query("SELECT email_verified FROM users WHERE email='browser-deferred@example.invalid'")).rows[0].email_verified,false);
        await command('Page.navigate',{url:origin+'/app/profile'});await until(()=>evaluate("document.querySelector('#email-verification-reminder')?.hidden===false"),'optional profile verification');
        await evaluate("document.querySelector('#send-email-verification').click()");await until(()=>evaluate("document.querySelector('#email-verification-feedback').textContent.includes('confirmation')"),'later reminder sent');
        assert.equal(emails.at(-1).email,'browser-deferred@example.invalid');
        assert.deepEqual(errors,[]);
      });
    });
    assert.equal((await db.query('SELECT balance FROM users WHERE id=$1', [existing.id])).rows[0].balance, '300.00');
    assert.equal((await db.query('SELECT signup_source FROM users WHERE id=$1', [existing.id])).rows[0].signup_source, null);
  } finally {
    access.setFreeReservationAccess(false); access.setFreeSessionAccess(false);
    if (server) await new Promise(resolve => server.close(resolve));
    await routePool?.end(); await db?.end(); await maintenance.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`); await maintenance.end();
    for (const key of keys) { if (beforeEnv[key] === undefined) delete process.env[key]; else process.env[key] = beforeEnv[key]; }
  }
});
