import { createRecordingDiscovery } from '../services/recording-discovery.js';
import * as recordingJobs from '../services/recording-jobs.js';
import * as recordingHelpers from '../services/zoom-recordings.js';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { once } from 'node:events';
import vm from 'node:vm';
import test from 'node:test';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import ejs from 'ejs';
import pg from 'pg';
import * as access from '../utils/offerAccess.js';
import * as features from '../services/live-features.js';
import * as learnerProfile from '../utils/learnerProfile.js';
import * as courseImages from '../utils/courseImages.js';
import * as onboarding from '../services/learner-onboarding.js';
import * as depositRequests from '../services/deposit-requests.js';
import * as notify from '../services/notify.js';
import * as courseCatalog from '../services/course-catalog.js';
import * as liveDiscovery from '../services/live-discovery.js';
import { loginUrlFor } from '../utils/returnPath.js';
import { withTimedOfferBrowser } from './timed-offer-browser.js';

test('OR session migration, API access and admin browser on disposable PostgreSQL', {
  skip: !process.env.BUGI_QA_POSTGRES_PORT, timeout: 120000,
}, async t => {
  const connection = { host:'127.0.0.1',port:Number(process.env.BUGI_QA_POSTGRES_PORT),user:'bugi_qa',
    password:'bugi-synthetic-local-only',ssl:false };
  const name = 'live_multi_' + randomUUID().replaceAll('-','');
  const maintenance = new pg.Pool({...connection,database:'postgres'});
  let db, server;
  const originalSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'synthetic-live-multi-secret';
  try {
    await maintenance.query(`CREATE DATABASE "${name}"`);
    db = new pg.Pool({...connection,database:name});
    await db.query(await readFile(new URL('../../database/schema_postgres.sql',import.meta.url),'utf8'));
    await promisify(execFile)(process.execPath,[fileURLToPath(new URL('../scripts/migrate.js',import.meta.url))], {
      env:{...process.env,DATABASE_URL:`postgresql://bugi_qa:bugi-synthetic-local-only@127.0.0.1:${connection.port}/${name}`,DB_SSL:'false'},timeout:30000,
    });
    await Promise.all([1,2].map(()=>promisify(execFile)(process.execPath,[fileURLToPath(new URL('../scripts/migrate.js',import.meta.url))],{env:{...process.env,DATABASE_URL:`postgresql://bugi_qa:bugi-synthetic-local-only@127.0.0.1:${connection.port}/${name}`,DB_SSL:'false'},timeout:30000})));
    assert.equal((await db.query("SELECT COUNT(*)::int n FROM schema_migrations WHERE filename='202611250001_notification_popup_acknowledgment.sql'")).rows[0].n,1);
    await t.test('migration failures roll back and destructive SQL is blocked before execution',async()=>{
      let sequence=0;
      for(const sql of ['CREATE TABLE popup_rollback_probe(id INT); SELECT 1/0;','DROP TABLE users;']){
        const filename='29990101000'+(++sequence)+'_failure_probe.sql';let done;const finished=new Promise(resolve=>done=resolve);const logs=[];
        const context=vm.createContext({console:{log(){},error:(...args)=>logs.push(args)},process:{}});
        const file=new URL('../scripts/migrate.js',import.meta.url);
        const source=new vm.SourceTextModule(await readFile(file,'utf8'),{context,initializeImportMeta:meta=>meta.url=file.href});
        await source.link(async spec=>{
          const values=spec==='../config/db.js'?{default:{connect:()=>db.connect(),end:async()=>done()}}:spec==='../loadEnv.js'?{}:spec==='node:fs/promises'?{access:async()=>{},readdir:async()=>[filename],readFile:async()=>sql}:await import(spec);
          return new vm.SyntheticModule(Object.keys(values),function(){for(const[k,v]of Object.entries(values))this.setExport(k,v);},{context});
        });
        await source.evaluate();await finished;await new Promise(resolve=>setTimeout(resolve,0));
        assert.equal(context.process.exitCode,1);assert.equal(logs.length,1);
        assert.equal((await db.query('SELECT count(*)::int n FROM schema_migrations WHERE filename=$1',[filename])).rows[0].n,0);
      }
      assert.equal((await db.query("SELECT to_regclass('popup_rollback_probe') AS probe,to_regclass('users') AS users")).rows[0].probe,null);
      assert.ok((await db.query("SELECT to_regclass('users') AS users")).rows[0].users);
    });
    const makeUser = async (label,role='user') => (await db.query("INSERT INTO users(email,password_hash,name,role,email_verified) VALUES($1,'synthetic',$2,$3,true) RETURNING id",[label+'@example.invalid',label,role])).rows[0].id;
    const course = async label => (await db.query('INSERT INTO courses(title,is_published) VALUES($1,true) RETURNING id',[label])).rows[0].id;
    const admin=await makeUser('Admin','admin'), buyer=await makeUser('Buyer'), enrolled=await makeUser('Enrolled');
    const guest=await makeUser('Guest'), stranger=await makeUser('Stranger'), expired=await makeUser('Expired');
    const c1=await course('Python'), c2=await course('Cours indépendant');
    const o1=(await db.query("INSERT INTO offers(title,fixed_price) VALUES('Mensuel',60) RETURNING id")).rows[0].id;
    const o2=(await db.query("INSERT INTO offers(title,fixed_price) VALUES('Révision',180) RETURNING id")).rows[0].id;
    await db.query('INSERT INTO offer_courses(offer_id,course_id) VALUES($1,$2)',[o1,c1]);
    await db.query("INSERT INTO enrollments(user_id,course_id,offer_id) VALUES($1,$2,$3)",[buyer,c1,o1]);
    await db.query("INSERT INTO payments(user_id,offer_id,amount,status) VALUES($1,$2,60,'wallet_completed')",[buyer,o1]);
    await db.query('INSERT INTO enrollments(user_id,course_id) VALUES($1,$2)',[enrolled,c2]);
    await db.query("INSERT INTO enrollments(user_id,course_id,expires_at) VALUES($1,$2,NOW()-interval '1 day')",[expired,c2]);
    const legacy=(await db.query("INSERT INTO live_sessions(course_id,offer_id,title,scheduled_at) VALUES($1,$2,'Legacy',NOW()) RETURNING id",[c1,o1])).rows[0].id;
    // Promoted 2026-11-30 (owner approval): the deployment runner applies 002 then 004 itself.
    await t.test('runner applied the promoted access migrations once, in order',async()=>{
      const rows=(await db.query("SELECT filename FROM schema_migrations WHERE filename IN ('202611200002_extend_live_session_access.sql','202611200004_live_session_multi_audience.sql') ORDER BY applied_at,filename")).rows;
      assert.deepEqual(rows.map(row=>row.filename),['202611200002_extend_live_session_access.sql','202611200004_live_session_multi_audience.sql']);
      assert.equal((await db.query("SELECT access_policy FROM live_sessions WHERE id=$1",[legacy])).rows[0].access_policy,'legacy');
    });
    await features.detectLiveFeatures(db);
    const allowed=async(id,user)=>(await db.query(`SELECT ${access.liveSessionAccess('$2')} AS allowed FROM live_sessions ls WHERE id=$1`,[id,user])).rows[0].allowed;
    await t.test('legacy data and permissions survive all pending migrations',async()=>{
      assert.equal((await db.query('SELECT access_policy,course_id FROM live_sessions WHERE id=$1',[legacy])).rows[0].course_id,c1);
      assert.equal(await allowed(legacy,buyer),true);
      assert.equal(await allowed(legacy,guest),false);
      assert.equal(features.liveFeatures.multiAudience,true);
    });
    const {accountAllowed,currentAccount,authApiMiddleware,isAccessPayload,verifyToken}=await import('../middleware/requireAuth.js');
    const {requireAdmin}=await import('../middleware/requireAdmin.js');
    const {isLessonId,lessonThumbnailKey,LESSON_THUMBNAIL_TYPE,LESSON_THUMBNAIL_MAX_BYTES,lessonVideoReadUrl}=await import('../services/lesson-thumbnails.js');
    const lessonThumbnails={isLessonId,lessonThumbnailKey,LESSON_THUMBNAIL_TYPE,LESSON_THUMBNAIL_MAX_BYTES,lessonVideoReadUrl};
    let zoomCalls=0, zoomDeletes=0,failReschedule=false;const zoomChanges=[];
    const storageDeletes=[];
    let failStorageDelete=false;
    const previousImportFlag=process.env.ZOOM_RECORDING_IMPORT_ENABLED;process.env.ZOOM_RECORDING_IMPORT_ENABLED='true';t.after(()=>{if(previousImportFlag===undefined)delete process.env.ZOOM_RECORDING_IMPORT_ENABLED;else process.env.ZOOM_RECORDING_IMPORT_ENABLED=previousImportFlag;});
    const env={LIVE_MULTI_AUDIENCE_ENABLED:'true'};
    let routeNow=null;
    class RouteDate extends Date { static now(){return routeNow??Date.now();} }
    let historicalMetadata=null;
    const dependencies={
      '../services/recording-discovery.js':{createRecordingDiscovery},'../services/recording-jobs.js':recordingJobs,'../services/zoom-recordings.js':recordingHelpers,
      express:{default:express}, jsonwebtoken:{default:jwt}, '../config/db.js':{default:db}, '../utils/offerAccess.js':access,
      '../middleware/requireAuth.js':{accountAllowed,currentAccount,authApiMiddleware,isAccessPayload,verifyToken}, '../middleware/requireAdmin.js':{requireAdmin},
      '../utils/returnPath.js':{loginUrlFor},
      './requireAuth.js':{accountAllowed,isAccessPayload},
      '../services/live-features.js':features, '../services/activity.js':{touchStudentActivity:()=>{}}, '../services/recording-worker.js':{recordingStorage:{
        delete:async key=>{if(failStorageDelete)throw new Error('Synthetic storage outage');storageDeletes.push(key);},
        abortMultipart:async()=>{},head:async()=>({ContentLength:100}),
      },recordingWorker:{kick(){}}},
      '../utils/zoomClient.js':{getZoomPastInstances:async()=>historicalMetadata?[{uuid:historicalMetadata.uuid,start_time:historicalMetadata.start_time}]:[],getZoomOccurrenceRecordings:async uuid=>{if(historicalMetadata?.uuid!==uuid)throw new Error('synthetic-unavailable');return structuredClone(historicalMetadata);},rescheduleZoomMeeting:async(...args)=>{if(failReschedule)throw new Error("synthetic Zoom failure");zoomChanges.push(JSON.parse(JSON.stringify(args)));},createZoomMeeting:async()=>{zoomCalls++;return {zoom_meeting_id:'synthetic-'+zoomCalls,zoom_join_url:'https://zoom.us/j/synthetic',zoom_start_url:'private-host',zoom_password:'synthetic'};},deleteZoomMeeting:async()=>{zoomDeletes++;}},
      '../utils/r2Utils.js':{createR2UploadUrl:async()=>'',generateSignedUrl:async key=>'https://storage.example.invalid/'+key},
      '@aws-sdk/client-s3':{GetObjectCommand:class{}},
      '../config/r2.js':{r2Client:{send:async()=>({Body:{transformToString:async()=> 'print(42)'}})},R2_BUCKET:'synthetic'},
      '../utils/learnerProfile.js':learnerProfile,'../utils/courseImages.js':courseImages,
      '../services/learner-onboarding.js':onboarding,
      '../services/timed-offers.js':{createOfferQuote:async()=>{}},
      // Added with the deposit/deactivation batch (user-api.js); not exercised by this suite.
      'node:crypto':{randomUUID},
      '../services/deposit-requests.js':depositRequests,
      '../services/notify.js':notify,
      '../services/account-status.js':{requireActiveAccount:()=>(req,res,next)=>next(),requireVerifiedEmail:()=>(req,res,next)=>next()},
      '../middleware/authRateLimit.js':{authRateLimit:()=>(req,res,next)=>next()},
      // Added with lesson thumbnails (content.js, 2026-11-27); thumbnails are not exercised by this suite.
      // Pure helpers are the real ones; the storage probe reports "no thumbnail" instead of calling R2.
      '../services/lesson-thumbnails.js':{...lessonThumbnails,lessonThumbnailExists:async()=>false},
      // Personalized catalogue (courses.js, 2026-12-03): real module; this database has no catalogue tables, so
      // courses keep the pre-migration visibility rule.
      '../services/course-catalog.js':courseCatalog,
      '../services/audit-log.js':await import('../services/audit-log.js'),
      // Live attendance log is not exercised here; premium discovery is the real module (same offerAccess instance).
      '../services/live-attendance.js':{recordLiveActivity:()=>{}},
      '../services/live-discovery.js':liveDiscovery,
      '../services/session-changes.js':await import('../services/session-changes.js'),
      // Learning XP (content.js, 2026-12-07): flags off, legacy lesson payload; covered by learning-xp.test.js.
      '../services/learning/flags.js':{learningFeatureFor:()=>false,xpReadySafe:async()=>false},
      '../services/learning/lesson-quiz.js':{publicQuizContent:content=>content},
    };
    dependencies['../utils/r2Utils.js'].deleteFromR2=async()=>{};
    const load=async (file,directory='routes')=>{
      const context=vm.createContext({process:{env},console,Buffer,URL,Date:RouteDate,setTimeout,clearTimeout});
      const source=new vm.SourceTextModule(await readFile(new URL('../'+directory+'/'+file+'.js',import.meta.url),'utf8'),{context});
      await source.link(specifier=>{const exports=dependencies[specifier];assert.ok(exports,specifier);return new vm.SyntheticModule(Object.keys(exports),function(){for(const [k,v] of Object.entries(exports))this.setExport(k,v);},{context});});
      await source.evaluate();return directory==='middleware'?source.namespace:source.namespace.default;
    };
    dependencies['../middleware/auth.js']=await load('auth','middleware');
    const app=express();app.use(express.json(),cookieParser());
    app.use('/api/live',await load('live'));app.use(await load('user-api'));
    app.use('/api/content',await load('content'));
    app.use('/api/courses',await load('courses'));
    app.use(express.static(fileURLToPath(new URL('../public',import.meta.url))));
    app.get('/api/admin/offers',requireAdmin,async(req,res)=>res.json({data:(await db.query('SELECT * FROM offers')).rows}));
    app.get('/api/admin/courses',requireAdmin,async(req,res)=>res.json({data:(await db.query('SELECT * FROM courses')).rows}));
    app.get('/app/calendar',authApiMiddleware,async(req,res)=>{
      let html=await ejs.renderFile(fileURLToPath(new URL('../views/pages/calendar/index.ejs',import.meta.url)),{
        user:req.user,profile:{full_name:'Synthetic student',balance:'0.00'},
      });
      // Exercise the real calendar and media scripts without unrelated CDN/auth bootstrapping.
      html=html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,script=>
        /src="\/js\/(calendar|replay-player|live-session-popup)\.js/.test(script)?script:'');
      res.send(html.replace('<body>','<body><style>#global-hydration-overlay{display:none!important}</style>'));
    });
    server=app.listen(0,'127.0.0.1');await once(server,'listening');
    const origin='http://127.0.0.1:'+server.address().port;
    const token=user=>jwt.sign({id:user,role:user===admin?'admin':'user'},process.env.JWT_SECRET,{expiresIn:'1h'});
    const request=(path,user=admin,body,method=body?'POST':'GET')=>fetch(origin+path,{method,redirect:'manual',headers:{...(user?{cookie:'synta_access='+token(user)}:{}),'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
    const schedule=async(fields)=>{
      const response=await request('/api/live/schedule',admin,{title:'Séance partagée',startTime:new Date(Date.now()+60000).toISOString(),courseIds:[],offerIds:[],...fields});
      const result=await response.json();assert.equal(response.status,201,JSON.stringify(result));return result.sessions[0].id;
    };
    await db.query(await readFile(new URL('../../database/migrations/202611050001_create_notifications.sql',import.meta.url),'utf8'));
    await t.test('cancelling a session tells the right students once, and only when the admin asks', async () => {
      const {setSessionEmailSender}=await import('../services/session-changes.js');
      const mails=[],deletesBefore=zoomDeletes;let broken=false;
      setSessionEmailSender(async messages=>{if(broken)throw new Error('synthetic outage');mails.push(...messages);return {refused:0};});
      const unconfirmed=await makeUser('Cancel unconfirmed');await db.query('UPDATE users SET email_verified=false WHERE id=$1',[unconfirmed]);
      const quiet=await course('Cours annulation');
      const make=async(days,title='Révision <b>Python</b>')=>{const id=await schedule({title,startTime:new Date(Date.now()+days*86400000).toISOString(),courseIds:[quiet],grantedStudentIds:[guest]});await db.query('UPDATE live_sessions SET granted_student_ids=$2,zoom_meeting_id=$3 WHERE id=$1',[id,[guest,unconfirmed],'cancel-'+id]);return id;};
      const cancel=async(id,body,user=admin,query='')=>{const response=await request('/api/live/'+id+query,user,body,'DELETE');return {status:response.status,...await response.json()};};
      const notices=async()=>(await db.query("SELECT user_id,title,message FROM notifications WHERE title LIKE 'Séance%annulée%' ORDER BY user_id")).rows;
      try{
        const silent=await make(2);assert.equal((await cancel(silent,{notify:false})).status,200);
        assert.equal(mails.length,0);assert.equal((await notices()).length,0,'unticked: nobody is told');

        const id=await make(3);
        assert.equal((await cancel(id,{notify:true},guest)).status,403);
        assert.equal((await cancel(id,{notify:true,note:'x'.repeat(501)})).status,400);
        const done=await cancel(id,{notify:true,note:'On se retrouve <i>lundi</i>.'});
        assert.deepEqual([done.status,done.notified,done.emailed,done.emailFailed],[200,2,1,0]);
        assert.equal(mails.length,1);assert.equal(mails[0].to,'Guest@example.invalid');
        assert.match(mails[0].subject,/^Séance annulée : Révision <b>Python<\/b>, /);
        assert.match(mails[0].html,/Révision &lt;b&gt;Python/);assert.match(mails[0].html,/On se retrouve &lt;i&gt;lundi/);
        assert.doesNotMatch(mails[0].html+mails[0].text,/zoom/i);
        const told=await notices();assert.deepEqual(told.map(row=>row.user_id).sort(),[guest,unconfirmed].sort());assert.match(told[0].message,/est annulée\. On se retrouve/);
        assert.equal((await cancel(id,{notify:true})).status,200);assert.equal(mails.length,1,'cancelling twice writes once');

        const old=await make(4);await db.query("UPDATE live_sessions SET scheduled_at=NOW()-interval '2 days' WHERE id=$1",[old]);
        assert.equal((await cancel(old,{notify:true})).notified,0,'a finished session writes to nobody');assert.equal(mails.length,1);

        const first=await make(5,'Série A'),second=await make(6,'Série A');await db.query("UPDATE live_sessions SET zoom_meeting_id='cancel-series' WHERE id=ANY($1)",[[first,second]]);
        const series=await cancel(first,{notify:true},admin,'?series=true');
        assert.equal(series.cancelledIds.length,2);assert.equal(mails.length,2,'one e-mail for the whole series');assert.equal(mails[1].text.match(/Annulée : Série A/g).length,2);

        broken=true;const outage=await cancel(await make(7),{notify:true});
        assert.deepEqual([outage.status,outage.notified,outage.emailed,outage.emailFailed],[200,2,0,1],'a mail outage does not block the cancellation');
      }finally{
        setSessionEmailSender(null);zoomDeletes=deletesBefore;
        await db.query("DELETE FROM notifications WHERE title LIKE 'Séance%annulée%'");
        await db.query('DELETE FROM live_sessions WHERE id IN (SELECT session_id FROM live_session_courses WHERE course_id=$1)',[quiet]);
        await db.query('DELETE FROM courses WHERE id=$1',[quiet]);await db.query('DELETE FROM users WHERE id=$1',[unconfirmed]);
      }
    });
    await t.test('session reminder e-mail: admin only, right students, no Zoom link, no accidental double sending', async () => {
      process.env.DATABASE_URL ||= 'postgres://synthetic@127.0.0.1:1/unused'; // default pool never used: db is injected
      const { createAdminSessionReminderRouter } = await import('../routes/admin-session-reminder.js');
      const batches=[];let fail=null;
      const mailApp=express();mailApp.use(express.json(),cookieParser());
      mailApp.use(createAdminSessionReminderRouter({db,sendBatch:async(messages,key)=>{if(fail&&batches.length>=fail.after)throw Object.assign(new Error('x'),{status:fail.status});batches.push({messages,key});return {refused:0};}}));
      const mailServer=mailApp.listen(0,'127.0.0.1');await once(mailServer,'listening');
      try{
        const call=async(id,user=admin,body)=>{const response=await fetch('http://127.0.0.1:'+mailServer.address().port+'/api/admin/sessions/'+id+'/reminder',{method:body?'POST':'GET',headers:{...(user?{cookie:'synta_access='+token(user)}:{}),'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});return {status:response.status,...await response.json()};};
        const unconfirmed=await makeUser('Unconfirmed');await db.query('UPDATE users SET email_verified=false WHERE id=$1',[unconfirmed]);
        const at=new Date(Date.now()+86400000);
        const quiet=await course('Cours du rappel');
        const id=await schedule({title:'Révision <b>Python</b>',startTime:at.toISOString(),courseIds:[quiet],grantedStudentIds:[guest]});
        await db.query("UPDATE live_sessions SET granted_student_ids=$2,zoom_join_url='https://zoom.us/j/secret-join',zoom_start_url='https://zoom.us/s/secret-host' WHERE id=$1",[id,[guest,unconfirmed]]);
        assert.equal((await call(id,guest)).status,403);assert.equal((await call(id,guest,{scheduledAt:at})).status,403);
        assert.equal((await call('nope')).status,400);assert.equal((await call(randomUUID())).status,404);
        const preview=await call(id);
        assert.deepEqual(preview.recipients,['Guest']);assert.equal(preview.unconfirmed,1);assert.equal(preview.last,null);assert.equal(batches.length,0,'the preview sends nothing');
        assert.equal((await call(id,admin,{scheduledAt:new Date(0),lastId:null})).status,409);
        assert.equal((await call(id,admin,{scheduledAt:at,note:'x'.repeat(501)})).status,400);assert.equal(batches.length,0);
        const sent=await call(id,admin,{scheduledAt:preview.scheduledAt,lastId:null,note:'Apportez <i>le livre</i>\nMerci'});
        assert.deepEqual([sent.status,sent.sent,sent.remaining],[200,1,0]);
        const [mail]=batches[0].messages;
        assert.equal(mail.to,'Guest@example.invalid');
        for(const part of [mail.html,mail.text])assert.doesNotMatch(part,/zoom\.us|secret/);
        assert.match(mail.html,/Révision &lt;b&gt;Python&lt;\/b&gt;/);assert.match(mail.html,/&lt;i&gt;le livre&lt;\/i&gt;<br>Merci/);assert.match(mail.html,/\/app\/calendar/);assert.match(mail.text,/Cours : Cours du rappel/);
        assert.equal((await call(id,admin,{scheduledAt:at,lastId:null})).status,409,'an old window cannot send twice');assert.equal(batches.length,1);
        const again=await call(id);assert.equal(again.last.sent,1);
        assert.equal((await call(id,admin,{scheduledAt:at,lastId:again.last.id})).status,200);assert.notEqual(batches[1].key,batches[0].key);
        // 101 students: the second group fails, then the next sending reaches only the remaining student.
        const many=(await db.query("INSERT INTO users(email,password_hash,name,role,email_verified) SELECT 'bulk'||n||'@example.invalid','synthetic','Bulk '||n,'user',true FROM generate_series(1,101) n RETURNING id")).rows.map(row=>row.id);
        await db.query('UPDATE live_sessions SET granted_student_ids=$2 WHERE id=$1',[id,many]);
        let last=(await call(id)).last.id;fail={after:0,status:429};
        assert.equal((await call(id,admin,{scheduledAt:at,lastId:last})).status,429);assert.equal((await call(id)).last.id,last,'nothing recorded when nothing was sent');
        batches.length=0;fail={after:1,status:429};
        const partial=await call(id,admin,{scheduledAt:at,lastId:last});assert.deepEqual([partial.sent,partial.remaining],[100,1]);
        fail=null;const rest=await call(id);assert.equal(rest.resuming,true);assert.equal(rest.recipients.length,1);
        assert.equal((await call(id,admin,{scheduledAt:at,lastId:rest.last.id})).sent,1);
        assert.equal(new Set(batches.flatMap(batch=>batch.messages.map(message=>message.to))).size,101);assert.deepEqual(batches.map(batch=>batch.messages.length),[100,1]);
        await db.query("UPDATE live_sessions SET status='completed' WHERE id=$1",[id]);assert.equal((await call(id)).status,409);
        await db.query('DELETE FROM live_sessions WHERE id=$1',[id]);await db.query('DELETE FROM courses WHERE id=$1',[quiet]);await db.query('DELETE FROM users WHERE id=ANY($1)',[[...many,unconfirmed]]);
      }finally{await new Promise(resolve=>mailServer.close(resolve));}
    });
    await t.test('finished private replay sharing allows playback only, and revocation removes it', async () => {
      const id = randomUUID();
      const key = 'live-replays/' + id + '/approved.mp4';
      await db.query(
        `INSERT INTO live_sessions (id, course_id, offer_id, title, description, scheduled_at, status,
          replay_url, zoom_meeting_id, zoom_join_url, zoom_start_url, audience_student_ids)
         VALUES ($1,$2,$3,'Restricted Zoom replay','PRIVATE SOURCE NOTES',NOW()-INTERVAL '2 days','completed',
                 $4,'share-fixture','https://zoom.us/j/private-fixture','private-host',ARRAY[$5::uuid])`,
        [id, c1, o1, key, buyer]);
      async function addPart(label, key, time) {
        await db.query(
          `INSERT INTO zoom_recording_imports (zoom_meeting_id, zoom_file_id, live_session_id, status, object_key, recording_start, zoom_meeting_uuid, download_url)
           VALUES ('share-fixture',$1,$2,'published',$3,NOW()+$4::int*INTERVAL '1 second','share-occurrence','https://zoom.us/rec/synthetic')`, [label, id, key, time]);
      }
      const secondKey = 'live-replays/' + id + '/approved-second.mp4';
      await addPart('share-original', key, -3);
      await addPart('share-second', secondKey, -2);
      const resource = (await db.query(
        `INSERT INTO learning_resources(live_session_id,title,file_name,object_key,content_type,file_size)
         VALUES ($1,'Private handout','private.py','synthetic/private.py','text/plain',9) RETURNING id`, [id])).rows[0].id;
      const path = '/api/live/' + id;
      const coursePath = '/api/live/course/' + c2;
      const adminSession = (await (await request('/api/live/admin/sessions')).json()).find(row => row.id === id);
      assert.equal(adminSession.can_share_replay, true);
      const body = { courseIds: [c2], expectedCourseIds: [], replayVersion: adminSession.replay_share_version };
      const targetReplays = async user => (await (await request(coursePath, user)).json()).filter(row => row.id === id);
      assert.equal((await targetReplays(enrolled)).length, 0);
      assert.equal((await request(path+'/replay-shares', enrolled, body, 'PUT')).status, 403);
      assert.equal((await request(path+'/replay-shares', admin, { ...body, courseIds:[randomUUID()] }, 'PUT')).status, 409);
      assert.equal((await request(path+'/replay-shares', admin, body, 'PUT')).status, 200);
      assert.equal((await request(path+'/replay-shares', admin, body, 'PUT')).status, 409);
      const sharedResponse = await request(coursePath, enrolled);
      assert.equal(sharedResponse.headers.get('cache-control'), 'private, no-store');
      const [shared] = (await sharedResponse.json()).filter(row => row.id === id);
      assert.equal(shared.title, 'Restricted Zoom replay');
      assert.equal(shared.replay_url, 'https://storage.example.invalid/'+key);
      assert.equal(shared.replay_only, true);
      assert.deepEqual(shared.replay_parts.map(part => part.url),
        ['https://storage.example.invalid/'+key, 'https://storage.example.invalid/'+secondKey]);
      await addPart('share-unreviewed', 'live-replays/'+id+'/unapproved.mp4', -1);
      assert.equal((await targetReplays(enrolled))[0].replay_parts.length, 2);
      assert.equal(shared.join_url, null);
      assert.deepEqual(shared.resources, []);
      assert.equal(shared.description, undefined);
      assert.equal(await allowed(id, enrolled), false);
      assert.equal((await request('/api/live/session/'+id, enrolled)).status, 404);
      assert.equal((await request(path+'/join', enrolled)).status, 404);
      assert.equal((await request('/api/live/resources/'+resource+'/code', enrolled)).status, 404);
      assert.equal((await request(path+'/replay-view', enrolled, {}, 'POST')).status, 204);
      assert.equal((await targetReplays(expired)).length, 0);
      assert.equal((await targetReplays(stranger)).length, 0);
      assert.equal((await request(coursePath, null)).status, 401);
      const original = await (await request('/api/live/session/'+id, buyer)).json();
      assert.equal(original.resources[0].id, resource);
      await db.query("UPDATE live_sessions SET replay_url=$1 WHERE id=$2", ['live-replays/'+id+'/replacement.mp4', id]);
      assert.equal((await targetReplays(enrolled)).length, 0);
      await db.query("UPDATE live_sessions SET replay_url=$1 WHERE id=$2", [key, id]);
      await db.query("UPDATE courses SET is_published=false WHERE id=$1", [c2]);
      assert.equal((await targetReplays(enrolled)).length, 0);
      await db.query("UPDATE courses SET is_published=true WHERE id=$1", [c2]);
      assert.equal((await targetReplays(enrolled)).length, 1);
      assert.equal((await request(path+'/replay-shares', admin, { courseIds:[], expectedCourseIds:[c2] }, 'PUT')).status, 200);
      assert.equal((await targetReplays(enrolled)).length, 0);
      assert.equal((await request(path+'/replay-view', enrolled, {}, 'POST')).status, 404);
      assert.equal((await db.query("SELECT count(*)::int n FROM admin_audit_log WHERE subject_id=$1 AND action='replay.course_shares.update'", [id])).rows[0].n, 2);
      assert.deepEqual(storageDeletes, []);
      assert.equal((await db.query("SELECT replay_url FROM live_sessions WHERE id=$1", [id])).rows[0].replay_url, key);
      if (process.env.TIMED_QA_CHROME) await withTimedOfferBrowser(process.env.TIMED_QA_CHROME, origin, async ({ open, evaluate, until, errors }) => {
        for (const width of [390, 1440]) {
          await open('/admin/pages/sessions.html', token(admin), width);
          await until(() => evaluate(`allSessions.some(item => item.id === '${id}')`), 'replay loaded');
          await evaluate(`openSessionManager('${id}')`);
          await until(() => evaluate("!document.querySelector('[data-refresh]').disabled"), 'manager ready');
          await evaluate("document.querySelector('[data-tab=details]').click()");
          await evaluate("document.querySelector('[data-share-replay]').click()");
          await evaluate("Array.from(document.querySelectorAll('#replay-share-courses label')).find(label => label.textContent.includes('Cours indépendant')).querySelector('input').click()");
          await evaluate("document.querySelector('[data-replay-share-form]').requestSubmit()");
          await until(() => evaluate("!document.querySelector('[data-replay-share-form]')"), 'share saved');
          assert.equal((await targetReplays(enrolled)).length, 1);
          await evaluate("document.querySelector('[data-share-replay]').click()");
          await evaluate("document.querySelector('#replay-share-courses input[type=checkbox]:checked').click()");
          await evaluate("document.querySelector('[data-replay-share-form]').requestSubmit()");
          await until(() => evaluate("!document.querySelector('[data-replay-share-form]')"), 'share removed');
          assert.equal((await targetReplays(enrolled)).length, 0);
        }
        assert.deepEqual(errors, []);
      });
    });
    await t.test('reschedule authorizes, rejects stale changes and atomically notifies eligible students once',async()=>{
      const {setSessionEmailSender}=await import('../services/session-changes.js');
      const mails=[];let broken=false;setSessionEmailSender(async messages=>{if(broken)throw new Error('synthetic outage');mails.push(...messages);return {refused:0};});
      const id=await schedule({courseIds:[c1,c2],offerIds:[o1],grantedStudentIds:[guest]});
      const old=(await db.query('SELECT scheduled_at FROM live_sessions WHERE id=$1',[id])).rows[0].scheduled_at.toISOString();
      const body={expectedStartTime:old,startTime:new Date(Date.now()+86400000).toISOString()};
      assert.equal((await request('/api/live/'+id+'/reschedule',guest,body,'PATCH')).status,403);
      assert.equal((await request('/api/live/'+id+'/reschedule',admin,{...body,startTime:'bad'},'PATCH')).status,400);
      failReschedule=true;
      assert.equal((await request('/api/live/'+id+'/reschedule',admin,body,'PATCH')).status,502);
      assert.equal((await db.query('SELECT scheduled_at FROM live_sessions WHERE id=$1',[id])).rows[0].scheduled_at.toISOString(),old);
      assert.equal((await db.query('SELECT count(*)::int n FROM notifications')).rows[0].n,0);
      assert.equal(mails.length,0,'nothing is e-mailed when Zoom refuses');
      failReschedule=false;
      const moved=await(await request('/api/live/'+id+'/reschedule',admin,body,'PATCH')).json();
      assert.deepEqual([moved.notified,moved.emailed,moved.emailFailed],[3,3,0]);
      assert.equal((await request('/api/live/'+id+'/reschedule',admin,body,'PATCH')).status,200);
      assert.equal(mails.length,3,'the same change is e-mailed once');assert.equal(new Set(mails.map(mail=>mail.to)).size,3);
      const day=value=>new Date(value).toLocaleDateString('fr-FR',{timeZone:'Africa/Tunis',day:'numeric',month:'long'});
      assert.match(mails[0].subject,/^Séance reportée : /);
      assert.ok(mails[0].text.split('Nouvelle date : ')[1].split('\n')[0].includes(day(body.startTime)));
      assert.ok(mails[0].text.split('Ancienne date : ')[1].split('\n')[0].includes(day(old)));
      assert.doesNotMatch(mails[0].html+mails[0].text,/zoom/i);
      const notices=(await db.query('SELECT user_id,message FROM notifications')).rows;
      assert.deepEqual(notices.map(r=>r.user_id).sort(),[buyer,enrolled,guest].sort());
      assert.ok(notices.every(r=>r.message.includes('est reportée au')&&!r.message.includes('heure de Tunis')));
      const pending=await(await request('/api/user/notifications/important',guest)).json();
      assert.equal(pending.notifications.length,1);assert.match(pending.notifications[0].message,/est reportée au/);
      const notice=pending.notifications[0];
      assert.equal((await request('/api/user/notifications/'+notice.id+'/acknowledge',stranger,{})).status,404);
      assert.equal((await request('/api/user/notifications/'+notice.id+'/acknowledge',guest,{})).status,200);
      assert.equal((await request('/api/user/notifications/'+notice.id+'/acknowledge',guest,{})).status,200);
      assert.equal((await(await request('/api/user/notifications/important',guest)).json()).notifications.length,0);
      const bell=(await db.query('SELECT is_read,popup_acknowledged_at FROM notifications WHERE id=$1',[notice.id])).rows[0];
      assert.equal(bell.is_read,false);assert.ok(bell.popup_acknowledged_at);
      assert.equal((await(await request('/api/user/notifications/important',enrolled)).json()).notifications.length,1);
      assert.equal((await(await request('/api/user/notifications/important',stranger)).json()).notifications.length,0);

      assert.equal((await request('/api/live/'+id+'/reschedule',admin,{...body,startTime:new Date(Date.now()+172800000).toISOString()},'PATCH')).status,409);
      const nextTime=new Date(Date.now()+259200000).toISOString();
      broken=true;
      const outage=await request('/api/live/'+id+'/reschedule',admin,{expectedStartTime:body.startTime,startTime:nextTime},'PATCH');
      assert.equal(outage.status,200,'a mail outage does not block the change');assert.equal((await outage.json()).emailFailed,3);
      setSessionEmailSender(null);
      const renewed=(await(await request('/api/user/notifications/important',guest)).json()).notifications;
      assert.equal(renewed.length,1);assert.notEqual(renewed[0].id,notice.id);
      assert.equal((await(await request('/api/user/notifications/important',enrolled)).json()).notifications.length,1,'superseded popup suppressed');
      await db.query("UPDATE live_sessions SET status='cancelled' WHERE id=$1",[id]);
      assert.equal((await(await request('/api/user/notifications/important',guest)).json()).notifications.length,0,'cancelled popup suppressed');

    });
    await t.test('a new title or date is sent to Zoom, and refused changes stay unsaved',async()=>{
      const row=async id=>(await db.query('SELECT * FROM live_sessions WHERE id=$1',[id])).rows[0];
      const rename=async(id,title)=>{const s=await row(id);const response=await request('/api/live/'+id+'/details',admin,{title,courseIds:[c1],startTime:s.scheduled_at.toISOString(),durationMinutes:s.duration_minutes,description:''},'PATCH');return {status:response.status,...await response.json()};};
      const single=await schedule({courseIds:[c1]});const before=await row(single);
      zoomChanges.length=0;failReschedule=true;
      assert.equal((await rename(single,'Refusé')).status,502);assert.equal((await row(single)).title,before.title);
      failReschedule=false;
      assert.equal((await rename(single,'Matrices')).zoom,'updated');
      assert.deepEqual(zoomChanges,[[before.zoom_meeting_id,before.scheduled_at.toISOString(),before.duration_minutes,{sharedMeeting:false,topic:'Matrices'}]]);
      assert.equal((await rename(single,'Matrices')).zoom,'unchanged');assert.equal(zoomChanges.length,1,'same title: no Zoom call');
      const next=new Date(Date.now()+5*86400000).toISOString();
      const moved=await(await request('/api/live/'+single+'/reschedule',admin,{expectedStartTime:before.scheduled_at.toISOString(),startTime:next},'PATCH')).json();
      assert.equal(moved.zoom,'updated');assert.deepEqual(zoomChanges[1],[before.zoom_meeting_id,next,before.duration_minutes,{sharedMeeting:false,topic:'Matrices'}]);
      // A series shares one Zoom meeting: its topic follows the next session only.
      const later=await schedule({courseIds:[c1]});
      await db.query("UPDATE live_sessions SET zoom_meeting_id=$2,scheduled_at=NOW()+interval '9 days' WHERE id=$1",[later,before.zoom_meeting_id]);
      zoomChanges.length=0;
      assert.equal((await rename(later,'Récursivité')).zoom,'series_later');assert.equal(zoomChanges.length,0);assert.equal((await row(later)).title,'Récursivité');
      assert.equal((await rename(single,'Tableaux')).zoom,'series_updated');assert.deepEqual(zoomChanges[0][3],{sharedMeeting:true,topic:'Tableaux'});
      const shared=await(await request('/api/live/'+later+'/reschedule',admin,{expectedStartTime:(await row(later)).scheduled_at.toISOString(),startTime:new Date(Date.now()+10*86400000).toISOString()},'PATCH')).json();
      assert.equal(shared.zoom,'shared');
      await db.query("UPDATE live_sessions SET status='cancelled' WHERE id=ANY($1::uuid[])",[[single,later]]);
      await db.query('DELETE FROM notifications');
    });
    let mixed,offerOnly,courseOnly,resource;
    await t.test('offer-only, course-only, invitations, duplicate selections and API guards',async()=>{
      const meetingsBefore=zoomCalls;
      offerOnly=await schedule({offerIds:[o1]});courseOnly=await schedule({courseIds:[c2]});
      mixed=await schedule({courseIds:[c1,c2,c2],offerIds:[o1,o2,o1],grantedStudentIds:[guest,guest]});
      for(const [id,expected] of [[offerOnly,[buyer]],[courseOnly,[enrolled]],[mixed,[buyer,enrolled,guest]]]) {
        for(const user of [buyer,enrolled,guest,stranger,expired]) assert.equal(await allowed(id,user),expected.includes(user));
      }
      assert.equal((await db.query('SELECT COUNT(*)::int n FROM live_session_courses WHERE session_id=$1',[mixed])).rows[0].n,2);
      assert.equal((await request('/api/live/schedule',admin,{title:'Bad',courseIds:[],offerIds:[],grantedStudentIds:[guest],startTime:new Date().toISOString()})).status,400);
      assert.equal((await request('/api/live/schedule',guest,{})).status,403);
      assert.equal((await request('/api/live/upcoming',null)).status,401);
      assert.equal((await request('/api/live/schedule',admin,{title:'Bad',courseIds:[randomUUID()],offerIds:[],startTime:new Date().toISOString()})).status,400);
      assert.equal(zoomCalls,meetingsBefore+3);
      const links=(await db.query('SELECT COUNT(*)::int n FROM enrollments WHERE user_id=$1',[guest])).rows[0].n;
      assert.equal(links,0,'invitation cannot grant paid course enrollment');
      const module=(await db.query("INSERT INTO modules(course_id,title) VALUES($1,'Paid chapter') RETURNING id",[c1])).rows[0].id;
      await db.query('INSERT INTO course_modules(course_id,module_id) VALUES($1,$2)',[c1,module]);
      const lesson=(await db.query("INSERT INTO lessons(module_id,title,type,is_preview) VALUES($1,'Paid video','video',false) RETURNING id",[module])).rows[0].id;
      assert.equal((await request('/api/content/lesson/'+lesson,guest)).status,403,'session invitation must not unlock paid lessons');
    });
    // Premium lives visible but locked (owner request 2026-12-06): real SQL, real access rule, real route.
    await t.test('discovery shows locked premium sessions with buyable offers, never access or meeting data',async()=>{
      assert.equal((await request('/api/live/discover',null)).status,401);
      const privateId=(await db.query("INSERT INTO live_sessions(course_id,offer_id,title,scheduled_at,audience_student_ids) VALUES($1,$2,'Privée',NOW()+interval '1 day',ARRAY[$3]::uuid[]) RETURNING id",[c1,o1,buyer])).rows[0].id;
      const discover=async user=>{const response=await request('/api/live/discover',user);assert.equal(response.status,200);
        assert.match(response.headers.get('cache-control')||'',/no-store/);return (await response.json()).sessions;};
      for(const user of [stranger,expired]) {
        const sessions=await discover(user);const byId=new Map(sessions.map(s=>[s.id,s]));
        assert.ok(byId.has(offerOnly),'offer-only session visible to a non-buyer');
        assert.deepEqual(byId.get(mixed).offers.map(o=>o.id).sort(),[o1,o2].sort(),'every offer that opens a multi-offer session is listed');
        assert.ok(sessions.every(s=>s.access==='locked'||s.access==='free'));
        assert.ok(!byId.has(courseOnly),'no offer sells course c2: nothing to buy, so hidden');
        assert.ok(!byId.has(privateId),'per-student private sessions stay hidden');
        const text=JSON.stringify(sessions);
        for(const leak of ['zoom','join','private-host','replay','resources','password']) assert.ok(!text.toLowerCase().includes(leak),leak);
        // Visibility never grants access.
        for(const id of [offerOnly,mixed]) {
          assert.equal((await request('/api/live/session/'+id,user)).status,404);
          assert.equal((await request('/api/live/'+id+'/join',user)).status,404);
        }
        assert.ok(!(await(await request('/api/live/upcoming',user)).json()).some(s=>s.id===offerOnly||s.id===mixed),'the reminder feed stays access-only');
      }
      // Paid / invited students: included sessions are never offered for sale.
      const bought=new Set((await discover(buyer)).map(s=>s.id));
      const included=await (await request('/api/live/upcoming',buyer)).json();
      for(const id of [offerOnly,mixed,legacy]) assert.equal(included.find(s=>s.id===id).course.id,c1);
      for(const id of [offerOnly,mixed,legacy,privateId]) assert.ok(!bought.has(id),'buyer already has access');
      const invited=new Set((await discover(guest)).map(s=>s.id));
      assert.ok(!invited.has(mixed),'an invited student is not sold a session they can join');assert.ok(invited.has(offerOnly));
      assert.deepEqual(await discover(admin),[],'admins have no discovery feed');
      // Expired offers are never suggested; a session left with no buyable offer disappears.
      await db.query("UPDATE offers SET valid_until=NOW()-interval '1 minute' WHERE id=$1",[o2]);
      assert.deepEqual((await discover(stranger)).find(s=>s.id===mixed).offers.map(o=>o.id),[o1]);
      await db.query("UPDATE offers SET is_active=false WHERE id=$1",[o1]);
      assert.ok(!(await discover(stranger)).some(s=>s.id===offerOnly||s.id===mixed));
      await db.query("UPDATE offers SET is_active=true,valid_until=NULL WHERE id IN ($1,$2)",[o1,o2]);
      await db.query('DELETE FROM live_sessions WHERE id=$1',[privateId]);
    });
    await t.test('Dashboard, Calendar, join, course replay lists and resources use the same OR authorization',async()=>{
      await db.query("UPDATE live_sessions SET replay_url='live-replays/synthetic.mp4' WHERE id=$1",[mixed]);
      resource=(await db.query("INSERT INTO learning_resources(live_session_id,title,file_name,object_key,content_type,file_size) VALUES($1,'Exercice','test.py','synthetic/test.py','text/plain',9) RETURNING id",[mixed])).rows[0].id;
      for(const user of [buyer,enrolled,guest]) {
        const upcoming=await(await request('/api/live/upcoming',user)).json();assert.equal(upcoming.filter(s=>s.id===mixed).length,1);
        const events=await(await request('/api/events',user)).json();assert.equal(events.events.filter(s=>s.id===mixed).length,1);
        const details=await(await request('/api/live/session/'+mixed,user)).json();
        assert.equal(details.resources.length,1);assert.ok(details.resources[0].url.startsWith('https://storage.example.invalid/'));
        assert.ok(!JSON.stringify(details).includes('private-host'));
        assert.equal((await request('/api/live/'+mixed+'/join',user)).status,302);
        assert.equal(await(await request('/api/live/resources/'+resource+'/code',user)).text(),'print(42)');
      }
      for(const user of [stranger,expired]) {
        assert.equal((await request('/api/live/session/'+mixed,user)).status,404);
        assert.equal((await request('/api/live/'+mixed+'/join',user)).status,404);
        assert.equal((await request('/api/live/resources/'+resource+'/code',user)).status,404);
        const upcoming=await(await request('/api/live/upcoming',user)).json();assert.ok(!upcoming.some(s=>s.id===mixed));
      }
      for(const courseId of [c1,c2]) {
        const sessions=await(await request('/api/live/course/'+courseId,enrolled)).json();assert.equal(sessions.filter(s=>s.id===mixed).length,1);
      }
      await db.query("UPDATE live_sessions SET scheduled_at=NOW()-interval '2 hours' WHERE id=$1",[mixed]);
      assert.equal((await(await request('/api/live/replays',guest)).json()).filter(s=>s.id===mixed).length,1);
      assert.equal((await request('/api/live/'+mixed+'/join',guest)).status,410);
      env.LIVE_MULTI_AUDIENCE_ENABLED='false';
      assert.equal((await request('/api/live/session/'+mixed,guest)).status,200,'disabling creation preserves existing access');
      assert.equal((await request('/api/live/schedule',admin,{courseIds:[c2]})).status,409);
      env.LIVE_MULTI_AUDIENCE_ENABLED='true';
    });
    await t.test('database rejects missing audiences, duplicate links and concurrent final-audience deletion',async()=>{
      await assert.rejects(db.query("INSERT INTO live_sessions(title,scheduled_at,access_policy) VALUES('Invalid',NOW(),'any_selected')"));
      await assert.rejects(db.query('INSERT INTO live_session_offers VALUES($1,$2)',[mixed,o1]),{code:'23505'});
      const concurrent=await schedule({courseIds:[c1,c2]});
      const clients=await Promise.all([db.connect(),db.connect()]);
      try {
        await clients[0].query('BEGIN');await clients[1].query('BEGIN');
        await clients[0].query('DELETE FROM live_session_courses WHERE session_id=$1 AND course_id=$2',[concurrent,c1]);
        const blocked=clients[1].query('DELETE FROM live_session_courses WHERE session_id=$1 AND course_id=$2',[concurrent,c2]);
        await clients[0].query('COMMIT');await blocked;
        await assert.rejects(clients[1].query('COMMIT'));
        assert.equal((await db.query('SELECT COUNT(*)::int n FROM live_session_courses WHERE session_id=$1',[concurrent])).rows[0].n,1);
        await assert.rejects(db.query('DELETE FROM live_session_offers WHERE session_id=$1',[offerOnly]));
      } finally {for(const client of clients){await client.query('ROLLBACK');client.release();}}
      await db.query("UPDATE payments SET status='refunded' WHERE user_id=$1",[buyer]);
      assert.equal(await allowed(offerOnly,buyer),false,'refunded offer access is rejected');
      await db.query("UPDATE live_sessions SET status='cancelled' WHERE id=$1",[mixed]);
      assert.equal(await allowed(mixed,guest),false);
    });
    await t.test('timed offer access expires and revokes without losing independent invitations',async()=>{
      const timed=await makeUser('Timed');
      const payment=(await db.query("INSERT INTO payments(user_id,offer_id,amount,status) VALUES($1,$2,60,'timed_wallet_completed') RETURNING id",[timed,o1])).rows[0].id;
      const grant=(await db.query("INSERT INTO offer_access_grants(user_id,offer_id,payment_id,request_id,request_fingerprint,access_mode,monthly_anchor_day,starts_at,expires_at) VALUES($1,$2,$3,$4,repeat('a',64),'monthly',20,NOW()-interval '1 day',NOW()+interval '1 day') RETURNING id",[timed,o1,payment,randomUUID()])).rows[0].id;
      assert.equal(await allowed(offerOnly,timed),true);
      await db.query("UPDATE offer_access_grants SET starts_at=NOW()-interval '40 days',expires_at=NOW()-interval '1 hour' WHERE id=$1",[grant]);
      assert.equal(await allowed(offerOnly,timed),true,'5 extra days to renew a monthly offer');
      await db.query("UPDATE offer_access_grants SET expires_at=NOW()-interval '6 days' WHERE id=$1",[grant]);
      assert.equal(await allowed(offerOnly,timed),false);
      await db.query("UPDATE offer_access_grants SET expires_at=NOW()+interval '1 day',revoked_at=NOW() WHERE id=$1",[grant]);
      assert.equal(await allowed(offerOnly,timed),false);
      await db.query('UPDATE live_sessions SET granted_student_ids=$2 WHERE id=$1',[offerOnly,[timed]]);
      assert.equal(await allowed(offerOnly,timed),true);
      assert.equal((await db.query('SELECT COUNT(*)::int n FROM enrollments WHERE user_id=$1',[timed])).rows[0].n,0);
    });
    await t.test('Zoom cleanup after database failure rolls back the entire session',async()=>{
      await db.query("CREATE FUNCTION reject_test_session() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.title='Force rollback' THEN RAISE EXCEPTION 'synthetic failure'; END IF; RETURN NEW; END $$; CREATE TRIGGER reject_test_session BEFORE INSERT ON live_sessions FOR EACH ROW EXECUTE FUNCTION reject_test_session()");
      const response=await request('/api/live/schedule',admin,{title:'Force rollback',courseIds:[c2],offerIds:[],startTime:new Date().toISOString()});
      assert.equal(response.status,500);assert.equal(zoomDeletes,1);
      assert.equal((await db.query("SELECT COUNT(*)::int n FROM live_sessions WHERE title='Force rollback'")).rows[0].n,0);
    });
    await t.test('recurring dates reuse one meeting and deduplicate repeated dates',async()=>{
      const before=zoomCalls;
      const response=await request('/api/live/schedule',admin,{title:'Recurring synthetic',courseIds:[c2],offerIds:[o1],
        startTimes:['2030-01-01T18:00:00Z','2030-01-08T18:00:00Z','2030-01-01T18:00:00Z']});
      const result=await response.json();assert.equal(response.status,201,JSON.stringify(result));
      assert.equal(result.sessions.length,2);assert.equal(zoomCalls,before+1);
      assert.equal(new Set(result.sessions.map(session=>session.zoom_meeting_id)).size,1);
      for(const session of result.sessions) assert.equal(await allowed(session.id,enrolled),true);
    });
    await t.test('admin replay management signs private previews, publishes in order and preserves manual replacements',async()=>{
      const review=await schedule({courseIds:[c2],grantedStudentIds:[guest]});
      const meeting=(await db.query('SELECT zoom_meeting_id FROM live_sessions WHERE id=$1',[review])).rows[0].zoom_meeting_id;
      const segments=[];
      for(let index=0;index<3;index++) {
        const row=(await db.query(`INSERT INTO zoom_recording_imports
          (live_session_id,zoom_meeting_id,zoom_meeting_uuid,zoom_file_id,recording_start,recording_end,status,download_url,object_key)
          VALUES($1,$2,'synthetic-uuid',$3,NOW()+($4::int*interval '1 hour'),NOW()+($4::int*interval '1 hour')+interval '30 minutes',$5,'https://zoom.us/rec/synthetic',$6) RETURNING id`,
          [review,meeting,randomUUID(),index,index===2?'failed':'needs_review',index===2?null:`live-replays/${review}/${index}.mp4`])).rows[0];
        segments.push(row.id);
      }
      assert.equal((await request('/api/live/admin/recordings',guest)).status,403);
      assert.equal((await request('/api/live/admin/sessions',guest)).status,403);
      const imports=await(await request('/api/live/admin/recordings')).json();
      assert.equal(imports.filter(row=>row.live_session_id===review).length,3);
      assert.ok(imports.find(row=>row.id===segments[0]).preview_url.startsWith('https://storage.example.invalid/'));
      assert.ok(!('object_key' in imports[0]));
      await db.query(`INSERT INTO zoom_recording_occurrences(occurrence_uuid,meeting_id,live_session_id,resolution) SELECT zoom_meeting_uuid,MIN(zoom_meeting_id),MIN(live_session_id::text)::uuid,'matched' FROM zoom_recording_imports GROUP BY zoom_meeting_uuid ON CONFLICT DO NOTHING`);
      const published=await request('/api/live/admin/recordings/publish',admin,{sessionId:review,importIds:[segments[1],segments[0]]});
      assert.equal(published.status,200);
      assert.equal((await request('/api/live/admin/recordings/'+segments[0],admin,undefined,'DELETE')).status,409);
      assert.deepEqual((await published.json()).published,[segments[0],segments[1]]);
      assert.equal((await(await request('/api/live/session/'+review,guest)).json()).replay_parts.length,2);
      const upload=await request('/api/live/'+review+'/replay-upload-url',admin,{fileName:'replay.mp4',contentType:'video/mp4',size:50});
      assert.equal(upload.status,200);const signed=await upload.json();
      assert.ok(signed.key.startsWith('live-replays/'+review+'/'));
      assert.equal((await request('/api/live/'+review+'/replay',guest,{replayKey:signed.key},'PATCH')).status,403);
      assert.equal((await request('/api/live/'+review+'/replay',admin,{replayKey:signed.key},'PATCH')).status,200);
      const manual=await(await request('/api/live/session/'+review,guest)).json();
      assert.equal(manual.replay_parts,undefined,'old Zoom segments must not replace a manually published replay');
      let adminSession=(await(await request('/api/live/admin/sessions')).json()).find(row=>row.id===review);
      assert.equal(adminSession.replay_source,'upload');
      assert.ok(adminSession.replay_preview_url.startsWith('https://storage.example.invalid/'));
      assert.ok(!JSON.stringify(adminSession).includes('private-host'));
      assert.equal((await request('/api/live/'+review+'/replay',admin,{replayUrl:'https://drive.google.com/file/d/synthetic/view'},'PATCH')).status,200);
      adminSession=(await(await request('/api/live/admin/sessions')).json()).find(row=>row.id===review);
      assert.equal(adminSession.replay_source,'external');
      assert.equal((await db.query('SELECT COUNT(*)::int n FROM zoom_recording_imports WHERE live_session_id=$1',[review])).rows[0].n,3);
      await db.query(`INSERT INTO zoom_recording_occurrences(occurrence_uuid,meeting_id,live_session_id,resolution) SELECT zoom_meeting_uuid,MIN(zoom_meeting_id),MIN(live_session_id::text)::uuid,'matched' FROM zoom_recording_imports GROUP BY zoom_meeting_uuid ON CONFLICT DO NOTHING`);
      assert.equal((await request('/api/live/admin/recordings/publish',admin,{sessionId:review,importIds:segments.slice(0,2)})).status,200);
      assert.equal((await(await request('/api/live/session/'+review,guest)).json()).replay_parts.length,2,'automatic parts can be republished after manual sources');
      assert.equal((await request('/api/live/admin/recordings/'+segments[2]+'/retry',admin,{})).status,200);
      assert.equal((await db.query('SELECT status FROM zoom_recording_imports WHERE id=$1',[segments[2]])).rows[0].status,'pending');
      assert.deepEqual(storageDeletes,[],'publication, replacements and retry must not delete objects');
    });
    await t.test('exact UUID historical recovery, duplicate selection, review and occurrence isolation',async()=>{
      const sid=await schedule({courseIds:[c2]});
      const meeting=(await db.query('SELECT zoom_meeting_id FROM live_sessions WHERE id=$1',[sid])).rows[0].zoom_meeting_id;
      historicalMetadata={id:meeting,uuid:'/historical//exact==',start_time:'2020-10-01T18:00:00Z',recording_files:[0,1].map(i=>({
        id:'historical-'+sid+'-'+i,file_type:'MP4',status:'completed',recording_type:'speaker_view',recording_start:'2020-10-01T18:'+i+'0:00Z',file_size:100,download_url:'https://zoom.us/private-token-must-not-be-returned'}))};
      const body={sessionId:sid,occurrenceUuid:historicalMetadata.uuid};
      const automatic=await request('/api/live/admin/recordings/discover',admin,{sessionId:sid});
      assert.equal(automatic.status,200);assert.equal((await automatic.json()).occurrenceUuid,historicalMetadata.uuid);
      assert.equal((await request('/api/live/admin/recordings/discover',guest,body)).status,403);
      assert.equal((await request('/api/live/admin/recordings/discover',admin,{...body,occurrenceUuid:meeting})).status,502);
      const discovered=await request('/api/live/admin/recordings/discover',admin,body);assert.equal(discovered.status,200);
      const metadata=await discovered.json();assert.equal(metadata.files.length,2);assert.ok(!JSON.stringify(metadata).includes('private-token'));
      const recovery={...body,fileIds:metadata.files.map(file=>file.id)};
      assert.equal((await request('/api/live/admin/recordings/recover',guest,recovery)).status,403);
      assert.equal((await request('/api/live/admin/recordings/recover',admin,{...recovery,fileIds:['made-up']})).status,409);
      const first=await request('/api/live/admin/recordings/recover',admin,recovery);assert.equal(first.status,200);assert.equal((await first.json()).queued,2);
      assert.equal((await(await request('/api/live/admin/recordings/recover',admin,recovery)).json()).queued,0);
      const ids=(await db.query('SELECT id FROM zoom_recording_imports WHERE live_session_id=$1 ORDER BY recording_start',[sid])).rows.map(row=>row.id);
      const worker=dependencies['../services/recording-worker.js'].recordingWorker;
      const publishedChecks=[];
      worker.afterPublication=async(client,sessionId,uuid,chosen)=>{
        const committed=await db.query("SELECT id FROM zoom_recording_imports WHERE live_session_id=$1 AND status='published' ORDER BY recording_start",[sessionId]);
        publishedChecks.push([chosen.map(part=>part.id),committed.rows.map(part=>part.id)]);
        throw new Error('Synthetic Zoom failure');
      };
      assert.equal((await request('/api/live/admin/recordings/publish',admin,{sessionId:sid,importIds:ids})).status,400,'pending uploads cannot publish');
      assert.equal(publishedChecks.length,0);
      await db.query("UPDATE zoom_recording_imports SET status='needs_review',object_key='live-replays/historical/'||id||'.mp4' WHERE live_session_id=$1",[sid]);
      const publishedResponse=await request('/api/live/admin/recordings/publish',admin,{sessionId:sid,importIds:ids});
      delete worker.afterPublication;
      assert.equal(publishedResponse.status,200);
      assert.deepEqual((await publishedResponse.json()).zoomTrash,{moved:0,selected:2});
      assert.deepEqual(publishedChecks,[[ids,ids]]);
      const cleanupRuns=[];let cleanupOn=false;
      worker.zoomCleanup={enabled:()=>cleanupOn,permitted:async()=>false,preview:async()=>({files:[{id:'zoom-1',type:'M4A',start:null,size:5,saved:false,move:true,reason:null,copyId:'internal'}]}),
        run:async(client,sessionId,uuid,fileIds)=>{cleanupRuns.push([sessionId,[...fileIds]]);return cleanupRuns.length>1?{moved:0,selected:1,kept:0,problem:{reason:'permissions',code:4711}}:{moved:1,selected:1,kept:0};}};
      const cleanup=(body,user=admin,path='')=>request('/api/live/admin/recordings/zoom-cleanup'+path,user,body);
      assert.equal((await cleanup({sessionId:sid},guest,'/preview')).status,403);assert.equal((await cleanup({sessionId:sid,fileIds:['zoom-1']},guest)).status,403);
      assert.equal((await cleanup({sessionId:randomUUID()},admin,'/preview')).status,409,'no published Zoom replay');
      assert.deepEqual(await(await cleanup({sessionId:sid},admin,'/preview')).json(),{enabled:false,permitted:false,files:[{id:'zoom-1',type:'M4A',start:null,size:5,saved:false,move:true,reason:null}]});
      assert.equal((await cleanup({sessionId:sid,fileIds:['zoom-1']})).status,409,'refused while switched off');assert.equal(cleanupRuns.length,0);
      cleanupOn=true;
      assert.equal((await cleanup({sessionId:sid,fileIds:[]})).status,400);
      assert.deepEqual(await(await cleanup({sessionId:sid,fileIds:['zoom-1']})).json(),{success:true,moved:1,requested:1});assert.deepEqual(cleanupRuns,[[sid,['zoom-1']]]);
      assert.deepEqual(await(await cleanup({sessionId:sid,fileIds:['zoom-1']})).json(),{success:true,moved:0,requested:1,problem:{reason:'permissions',code:4711}},'the admin learns why');
      delete worker.zoomCleanup;
      assert.equal((await request('/api/live/admin/recordings/trash?sessionId='+sid,guest)).status,403);
      assert.equal((await request('/api/live/admin/recordings/'+ids[0]+'/restore',guest,{})).status,403);
      assert.equal((await request('/api/live/admin/recordings/publish',admin,{sessionId:sid,importIds:[ids[0]]})).status,200);
      assert.equal((await request('/api/live/admin/recordings/'+ids[1],admin,undefined,'DELETE')).status,202);
      const trash=await(await request('/api/live/admin/recordings/trash?sessionId='+sid)).json();
      assert.ok(trash.find(row=>row.id===ids[1]).restorable);
      assert.equal((await request('/api/live/admin/recordings/recover',admin,{...recovery,fileIds:[metadata.files[1].id]})).status,409,'discovery cannot restore a deleted segment');
      assert.equal((await request('/api/live/admin/recordings/'+ids[1]+'/restore',admin,{})).status,200);
      assert.equal((await db.query('SELECT status,delete_requested_at FROM zoom_recording_imports WHERE id=$1',[ids[1]])).rows[0].delete_requested_at,null);
      const other=(await db.query("INSERT INTO zoom_recording_imports(zoom_meeting_id,zoom_meeting_uuid,zoom_file_id,recording_start,download_url,live_session_id,status,object_key) VALUES($1,'other-occurrence',$2,NOW(),'https://zoom.us/file',$3,'needs_review','live-replays/other.mp4') RETURNING id",[meeting,randomUUID(),sid])).rows[0].id;
      assert.equal((await request('/api/live/admin/recordings/publish',admin,{sessionId:sid,importIds:[ids[0],other]})).status,409);
      process.env.ZOOM_RECORDING_IMPORT_ENABLED='false';
      try{
        assert.equal((await request('/api/live/admin/recordings/recover',admin,recovery)).status,409);
        await db.query("UPDATE zoom_recording_imports SET status='failed' WHERE id=$1",[other]);
        assert.equal((await request('/api/live/admin/recordings/'+other+'/retry',admin,{})).status,409);
        assert.equal((await db.query('SELECT status FROM zoom_recording_imports WHERE id=$1',[other])).rows[0].status,'failed');
      }finally{process.env.ZOOM_RECORDING_IMPORT_ENABLED='true';}
    });
    await t.test('recording deletion protects referenced files and rolls back storage failures',async()=>{
      const session=await schedule({courseIds:[c2]});
      const add=async suffix=>{
        const key=`live-replays/${session}/${suffix}.mp4`;
        const row=(await db.query(`INSERT INTO zoom_recording_imports
          (zoom_meeting_id,zoom_meeting_uuid,zoom_file_id,recording_start,download_url,live_session_id,status,object_key)
          VALUES('synthetic-delete','synthetic-delete',$1,NOW(),'https://zoom.us/rec/synthetic',$2,'needs_review',$3) RETURNING id`,[randomUUID(),session,key])).rows[0];
        return {...row,key};
      };
      const used=await add('used');
      await db.query('UPDATE live_sessions SET replay_url=$1 WHERE id=$2',[used.key,session]);
      assert.equal((await request('/api/live/admin/recordings/'+used.id,admin,undefined,'DELETE')).status,409);
      assert.deepEqual(storageDeletes,[]);
      await db.query('UPDATE live_sessions SET replay_url=NULL WHERE id=$1',[session]);
      const shared=await add('shared');
      await db.query('UPDATE zoom_recording_imports SET object_key=$1 WHERE id=$2',[used.key,shared.id]);
      assert.equal((await request('/api/live/admin/recordings/'+used.id,admin,undefined,'DELETE')).status,409,'another import still owns the file');
      await db.query('UPDATE zoom_recording_imports SET object_key=$1 WHERE id=$2',[shared.key,shared.id]);
      failStorageDelete=true;
      assert.equal((await request('/api/live/admin/recordings/'+used.id,admin,undefined,'DELETE')).status,202);
      await db.query("UPDATE zoom_recording_deletions SET requested_at=NOW()-INTERVAL '49 hours',purge_after=NOW()-INTERVAL '1 hour' WHERE import_id=$1",[used.id]);
      await assert.rejects(recordingJobs.processNextDeletion(db,dependencies['../services/recording-worker.js'].recordingStorage));
      assert.equal((await db.query('SELECT status FROM zoom_recording_imports WHERE id=$1',[used.id])).rows[0].status,'needs_review');
      failStorageDelete=false;
      await db.query('UPDATE zoom_recording_deletions SET requested_at=NOW()-make_interval(hours=>49),purge_after=NOW()-make_interval(hours=>1),next_attempt_at=NOW() WHERE import_id=$1',[used.id]);
      assert.equal((await request('/api/live/admin/recordings/'+used.id,admin,undefined,'DELETE')).status,202);
      await recordingJobs.processNextDeletion(db,dependencies['../services/recording-worker.js'].recordingStorage);
      assert.deepEqual(storageDeletes,[used.key]);
      assert.equal((await request('/api/live/'+session+'/replay',admin,{replayKey:used.key},'PATCH')).status,409);
      const raced=await add('raced');
      const results=await Promise.all([
        request('/api/live/'+session+'/replay',admin,{replayKey:raced.key},'PATCH'),
        request('/api/live/admin/recordings/'+raced.id,admin,undefined,'DELETE'),
      ]);
      assert.ok([[200,409],[202,409]].some(pair=>JSON.stringify(pair)===JSON.stringify(results.map(result=>result.status).sort())));
      const state=(await db.query('SELECT replay_url FROM live_sessions WHERE id=$1',[session])).rows[0];
      assert.ok(!state.replay_url || !storageDeletes.includes(state.replay_url));
    });
    await t.test('free replays match exact classes without enrollment, booking, email verification or Zoom',async()=>{
      const student=await makeUser('FreeReplay'),other=await makeUser('OtherReplay');
      await db.query("UPDATE users SET class='2eme',branch=CASE WHEN id=$1 THEN 'informatique' ELSE 'sciences' END,phone='22123456',email_verified=false WHERE id IN ($1,$2)",[student,other]);
      const id=randomUUID(),before=zoomCalls;
      const body={id,title:'Gratuit',startTime:'2025-10-16T20:00:00+01:00',durationMinutes:60,replayUrl:'https://youtu.be/abcdefghijk',freeReplayTargets:['2eme:informatique','3eme:sciences']};
      for(const targets of [[],['bac:*'],['bad']])assert.equal((await request('/api/live/replays',admin,{...body,freeReplayTargets:targets})).status,400);
      assert.equal((await request('/api/live/replays',admin,body)).status,201);
      assert.equal((await request('/api/live/replays',admin,body)).status,200);
      assert.equal(zoomCalls,before);
      assert.equal(await allowed(id,student),false);
      await db.query("INSERT INTO learning_resources(live_session_id,title,file_name,object_key,content_type,file_size) VALUES($1,'Test','test.pdf','test.pdf','application/pdf',20)",[id]);
      const detail=await (await request('/api/live/session/'+id,student)).json();
      assert.equal(detail.resources.length,1);
      assert.equal(detail.join_url,null);
      assert.equal((await request('/api/live/session/'+id,other)).status,404);
      const list=async user=>(await (await request('/api/live/replays',user)).json()).filter(r=>r.id===id);
      assert.equal((await list(student))[0].free_replay,true);
      const slug=(await list(student))[0].replay_slug;
      assert.equal(slug,'gratuit');
      const rename=(user,previous,slug)=>request('/api/live/'+id+'/replay-link',user,{slug,previous},'PUT');
      assert.equal((await rename(student,slug,'abc')).status,403);
      assert.equal((await rename(admin,slug,'../admin')).status,400);
      assert.equal((await rename(admin,slug,'revision-bac')).status,200);
      assert.equal((await rename(admin,slug,'stale')).status,409);
      for(const link of [slug,'revision-bac']){
        const resolve=async user=>(await (await request('/api/live/replays?watch='+link,user)).json()).filter(item=>item.requested_replay);
        assert.deepEqual((await resolve(student)).map(item=>item.id),[id]);
        assert.equal((await resolve(other)).length,0);
      }
      assert.equal((await list(other)).length,0);
      const share='/api/live/'+id+'/free-replay';
      const version=(await db.query('SELECT md5(replay_url) v FROM live_sessions WHERE id=$1',[id])).rows[0].v;
      assert.equal((await request(share,student,{targets:[],version},'PUT')).status,403);
      assert.equal((await request(share,admin,{targets:[],version},'PUT')).status,200);
      assert.equal((await list(student)).length,0);
      const original=randomUUID();
      const existing={...body,id:original,freeReplayTargets:undefined,courseIds:[c2]};
      assert.equal((await request('/api/live/replays',admin,existing)).status,201);
      assert.equal((await request('/api/live/'+original+'/free-replay',admin,{targets:body.freeReplayTargets,version},'PUT')).status,200);
      assert.equal((await request('/api/live/session/'+original,student)).status,200);
      assert.equal(await allowed(original,student),false);
      const courseReplays=async user=>(await (await request('/api/live/course/'+c2,user)).json()).filter(r=>r.id===original);
      assert.equal((await courseReplays(student))[0].free_replay,true);
      assert.equal((await courseReplays(other)).length,0);
      const dashboard=await (await request('/api/live/replays',student)).json();
      assert.equal(dashboard.find(r=>r.id===original).free_course_id,c2);
      const duplicate=dashboard.find(r=>r.id===original).replay_slug;
      assert.match(duplicate,/^gratuit-[a-f0-9]{8}$/);
      assert.equal((await request('/api/live/'+original+'/replay-link',admin,{slug,previous:duplicate},'PUT')).status,409);
      assert.equal((await request('/api/live/'+original+'/replay',admin,{replayUrl:'https://youtu.be/12345678901'},'PATCH')).status,200);
      assert.equal((await courseReplays(student)).length,0);
      assert.equal((await request('/api/live/session/'+original,student)).status,404);
      assert.equal((await request('/api/live/session/'+original,enrolled)).status,200);
    });
    await t.test('historical replay can be linked to several courses with OR access and retry identity',async()=>{
      const id=randomUUID();
      const body={id,courseIds:[c1,c2],title:'Replay partagé',startTime:'2025-10-16T20:00:00+01:00',durationMinutes:60,replayUrl:'https://drive.google.com/file/d/shared/view'};
      assert.equal((await request('/api/live/replays',guest,body)).status,403);
      for(const invalid of [{...body,courseIds:[]},{...body,courseIds:'x'},{...body,courseId:c1},{...body,id:randomUUID(),courseIds:[c1,randomUUID()]}])
        assert.equal((await request('/api/live/replays',admin,invalid)).status,400);
      assert.equal((await db.query('SELECT count(*)::int n FROM live_sessions WHERE title=$1',[body.title])).rows[0].n,0,'rejected requests leave nothing behind');
      assert.equal((await request('/api/live/replays',admin,body)).status,201);
      assert.equal((await request('/api/live/replays',admin,{...body,courseIds:[c2,c1]})).status,200,'same course set retries idempotently');
      assert.equal((await request('/api/live/replays',admin,{...body,courseIds:[c2]})).status,409);
      const saved=(await db.query('SELECT access_policy,course_id,status,zoom_meeting_id FROM live_sessions WHERE id=$1',[id])).rows[0];
      assert.deepEqual(saved,{access_policy:'any_selected',course_id:null,status:'completed',zoom_meeting_id:null});
      assert.equal((await db.query('SELECT count(*)::int n FROM live_session_courses WHERE session_id=$1',[id])).rows[0].n,2);
      for(const user of [buyer,enrolled])assert.equal((await request('/api/live/session/'+id,user)).status,200);
      assert.equal((await request('/api/live/session/'+id,stranger)).status,404);
      for(const [courseId,user] of [[c1,buyer],[c2,enrolled]])assert.ok((await(await request('/api/live/course/'+courseId,user)).json()).some(row=>row.id===id));
    });
    await t.test('historical replay preserves October date, course permissions and retry identity without Zoom',async()=>{
      const before=zoomCalls,id=randomUUID();
      const body={id,courseId:c2,title:'Ancienne séance octobre',startTime:'2025-10-15T20:00:00+01:00',durationMinutes:90,replayUrl:'https://drive.google.com/file/d/synthetic/view'};
      assert.equal((await request('/api/live/replays',guest,body)).status,403);
      for(const invalid of [{...body,startTime:'bad'},{...body,startTime:'2099-01-01T00:00:00Z'},{...body,replayUrl:'javascript:alert(1)'}])assert.equal((await request('/api/live/replays',admin,invalid)).status,400);
      assert.equal((await request('/api/live/replays',admin,body)).status,201);
      assert.equal((await request('/api/live/replays',admin,body)).status,200);
      assert.equal((await request('/api/live/replays',admin,{...body,title:'Conflicting retry'})).status,409);
      const saved=(await db.query('SELECT * FROM live_sessions WHERE id=$1',[id])).rows[0];
      assert.equal(saved.scheduled_at.toISOString(),'2025-10-15T19:00:00.000Z');assert.equal(saved.status,'completed');assert.equal(saved.zoom_meeting_id,null);assert.equal(zoomCalls,before);
      assert.equal((await request('/api/live/session/'+id,enrolled)).status,200);
      assert.equal((await request('/api/live/session/'+id,stranger)).status,404);
      assert.ok((await(await request('/api/live/replays',enrolled)).json()).some(row=>row.id===id));
      assert.ok((await(await request('/api/live/course/'+c2,enrolled)).json()).some(row=>row.id===id));
      const catalogue=await(await request('/api/courses/'+c2,stranger)).json();
      const preview=catalogue.replay_previews.find(row=>row.id===id);
      assert.deepEqual(Object.keys(preview).sort(),['duration_minutes','id','scheduled_at','title']);
      assert.equal(preview.title,body.title);
      const restricted=randomUUID();
      await db.query(`INSERT INTO live_sessions(id,course_id,title,scheduled_at,status,replay_url,audience_student_ids)
        VALUES($1,$2,'Private replay',NOW()-interval '1 day','completed','https://drive.google.com/private',$3)`,[restricted,c2,[enrolled]]);
      const filtered=await(await request('/api/courses/'+c2,stranger)).json();
      assert.ok(!filtered.replay_previews.some(row=>row.id===restricted));
      assert.equal((await request('/api/live/session/'+restricted,stranger)).status,404);
      const draft=randomUUID();assert.equal((await request('/api/live/replays',admin,{...body,id:draft,replayUrl:null})).status,201);
      assert.equal((await request('/api/live/'+draft+'/replay',admin,{replayKey:`live-replays/${draft}/manual.mp4`},'PATCH')).status,200);
      const edit={title:'Titre corrigé',courseId:c1,startTime:'2025-10-01T18:30:00+01:00',durationMinutes:75,description:'<b>Description texte</b>'};
      assert.equal((await request('/api/live/'+id+'/details',guest,edit,'PATCH')).status,403);
      assert.equal((await request('/api/live/'+id+'/details',admin,{...edit,startTime:'2099-01-01T00:00:00Z'},'PATCH')).status,409);
      assert.equal((await request('/api/live/'+id+'/details',admin,edit,'PATCH')).status,200);
      const updated=(await db.query('SELECT * FROM live_sessions WHERE id=$1',[id])).rows[0];
      assert.equal(updated.title,edit.title);assert.equal(updated.scheduled_at.toISOString(),'2025-10-01T17:30:00.000Z');assert.equal(updated.course_id,c1);assert.equal(updated.replay_url,body.replayUrl);assert.equal(updated.description,edit.description);
      assert.ok(!(await(await request('/api/live/course/'+c2,enrolled)).json()).some(row=>row.id===id));
      assert.equal((await request('/api/live/'+mixed+'/details',admin,edit,'PATCH')).status,409,'Zoom metadata cannot be silently desynchronized');
    });
    await t.test('legacy replay shared with more courses: one recording, original access unchanged, restricted replays refused',async()=>{
      const c3=await course('Algorithmique 3ème'),third=await makeUser('Third');
      await db.query('INSERT INTO enrollments(user_id,course_id) VALUES($1,$2)',[third,c3]);
      const legacyReplay=async(fields={})=>{
        const id=randomUUID(),f={course:c2,when:"NOW()-interval '3 days'",status:'completed',offer:null,audience:null,granted:null,...fields};
        await db.query(`INSERT INTO live_sessions(id,course_id,offer_id,audience_student_ids,granted_student_ids,title,scheduled_at,duration_minutes,status,replay_url)
          VALUES($1,$2,$3,$4,$5,'Les boucles',${f.when},60,$7,$6)`,[id,f.course,f.offer,f.audience,f.granted,f.status==='completed'?`live-replays/${id}.mp4`:null,f.status]);
        return id;
      };
      const edit=courseIds=>({title:'Les boucles',startTime:'2025-11-03T19:00:00+01:00',durationMinutes:60,description:'',courseIds});
      const shared=await legacyReplay();
      await db.query("INSERT INTO live_session_activity(user_id,live_session_id,kind) VALUES($1,$2,'replay')",[enrolled,shared]);
      const before=(await db.query('SELECT replay_url FROM live_sessions WHERE id=$1',[shared])).rows[0].replay_url;
      const sessionsBefore=(await db.query('SELECT count(*)::int n FROM live_sessions')).rows[0].n,storageBefore=storageDeletes.length;
      assert.equal((await request('/api/live/'+shared+'/details',guest,edit([c2,c3]),'PATCH')).status,403);
      const missing=await request('/api/live/'+shared+'/details',admin,edit([c1,c3]),'PATCH');
      assert.equal(missing.status,400,'the original course stays selected');
      assert.match((await missing.json()).error,/cours d’origine/);
      assert.equal((await request('/api/live/'+shared+'/details',admin,edit([c2,c3]),'PATCH')).status,200);
      const saved=(await db.query('SELECT access_policy,course_id,replay_url FROM live_sessions WHERE id=$1',[shared])).rows[0];
      assert.deepEqual(saved,{access_policy:'any_selected',course_id:null,replay_url:before},'same row and recording, no copy');
      assert.equal((await db.query('SELECT count(*)::int n FROM live_sessions')).rows[0].n,sessionsBefore,'no duplicate session');
      assert.deepEqual((await db.query('SELECT course_id FROM live_session_courses WHERE session_id=$1 ORDER BY course_id',[shared])).rows.map(r=>r.course_id),[c2,c3].sort());
      // Original course: same students as before (active enrollment); the new course's students are added; nobody else.
      for(const [user,status] of [[enrolled,200],[third,200],[expired,404],[stranger,404],[buyer,404]])
        assert.equal((await request('/api/live/session/'+shared,user)).status,status,'access for '+user);
      for(const [courseId,user] of [[c2,enrolled],[c3,third]])assert.ok((await(await request('/api/live/course/'+courseId,user)).json()).some(r=>r.id===shared));
      for(const courseId of [c2,c3])assert.ok((await(await request('/api/courses/'+courseId,stranger)).json()).replay_previews.some(r=>r.id===shared),'published replay counted for each course');
      // Removing a course removes only its link: recording, file and viewing history stay.
      assert.equal((await request('/api/live/'+shared+'/details',admin,edit([c2]),'PATCH')).status,200);
      assert.equal((await request('/api/live/session/'+shared,third)).status,404);
      assert.equal((await request('/api/live/session/'+shared,enrolled)).status,200);
      assert.equal((await db.query('SELECT replay_url FROM live_sessions WHERE id=$1',[shared])).rows[0].replay_url,before);
      assert.equal((await db.query('SELECT count(*)::int n FROM live_session_activity WHERE live_session_id=$1',[shared])).rows[0].n,1);
      assert.equal(storageDeletes.length,storageBefore,'no storage deletion');
      // Restricted or unfinished recordings are never widened; nothing changes for them.
      const refused=[
        [await legacyReplay({audience:[enrolled]}),409],[await legacyReplay({course:c1,offer:o1}),409],
        [await legacyReplay({granted:[guest]}),409],[await legacyReplay({when:"NOW()+interval '2 days'",status:'scheduled'}),409],
      ];
      for(const [id,status] of refused){
        const response=await request('/api/live/'+id+'/details',admin,{...edit([c1,c2,c3])},'PATCH');
        assert.equal(response.status,status,id);
        assert.deepEqual((await db.query('SELECT access_policy FROM live_sessions WHERE id=$1',[id])).rows[0].access_policy,'legacy');
        assert.equal((await db.query('SELECT count(*)::int n FROM live_session_courses WHERE session_id=$1',[id])).rows[0].n,0);
      }
      env.LIVE_MULTI_AUDIENCE_ENABLED='false';
      try{
        const off=await legacyReplay();
        assert.equal((await request('/api/live/'+off+'/details',admin,edit([c2,c3]),'PATCH')).status,400,'feature off: no sharing');
        assert.equal((await db.query('SELECT access_policy FROM live_sessions WHERE id=$1',[off])).rows[0].access_policy,'legacy');
      }finally{env.LIVE_MULTI_AUDIENCE_ENABLED='true';}
    });
    await t.test('finished Zoom replay metadata and local removal preserve recording identity',async()=>{
      const id=await schedule({courseIds:[c1,c2],offerIds:[o1],grantedStudentIds:[guest]});
      await db.query("UPDATE live_sessions SET scheduled_at=NOW()-interval '2 days',status='completed',replay_url='live-replays/preserved.mp4' WHERE id=$1",[id]);
      const original=(await db.query('SELECT * FROM live_sessions WHERE id=$1',[id])).rows[0];
      const edit={title:'Replay corrigé',courseIds:[c2],startTime:'2025-10-01T18:30:00+01:00',durationMinutes:75,description:'Description corrigée'};
      assert.equal((await request('/api/live/'+id+'/details',guest,edit,'PATCH')).status,403);
      assert.equal((await request('/api/live/'+id+'/details',admin,{...edit,zoom_meeting_id:'changed'},'PATCH')).status,400);
      assert.equal((await request('/api/live/'+id+'/details',admin,{...edit,courseIds:[randomUUID()]},'PATCH')).status,400);
      assert.equal((await request('/api/live/'+id+'/details',admin,edit,'PATCH')).status,200);
      const saved=(await db.query('SELECT * FROM live_sessions WHERE id=$1',[id])).rows[0];
      assert.equal(saved.title,edit.title);assert.equal(saved.course_id,null);assert.equal(saved.zoom_meeting_id,original.zoom_meeting_id);assert.equal(saved.replay_url,original.replay_url);
      assert.deepEqual((await db.query('SELECT course_id FROM live_session_courses WHERE session_id=$1',[id])).rows.map(r=>r.course_id),[c2]);
      assert.equal((await request('/api/live/session/'+id,guest)).status,200);
      assert.ok((await(await request('/api/live/course/'+c2,enrolled)).json()).some(r=>r.id===id));
      const beforeDeletes=zoomDeletes,beforeStorage=storageDeletes.length;
      assert.equal((await request('/api/live/'+id,admin,undefined,'DELETE')).status,200);
      assert.equal(zoomDeletes,beforeDeletes);assert.equal(storageDeletes.length,beforeStorage);
      assert.equal((await request('/api/live/session/'+id,guest)).status,404);
      assert.ok(!(await(await request('/api/live/course/'+c2,enrolled)).json()).some(r=>r.id===id));
      assert.ok(!(await(await request('/api/live/replays',enrolled)).json()).some(r=>r.id===id));
      assert.equal((await db.query('SELECT replay_url FROM live_sessions WHERE id=$1',[id])).rows[0].replay_url,original.replay_url);
      assert.equal((await request('/api/live/'+id,admin,undefined,'DELETE')).status,200);
    });
    await t.test('one five-minute timing rule gates metadata and joining, including manual completion',async boundary=>{
      boundary.after(()=>{routeNow=null;});
      const id=await schedule({courseIds:[c2]});
      // Define exact boundaries on the same clock used by the route, rather than
      // assuming independent PostgreSQL and Node wall clocks agree to a millisecond.
      const start=Date.now()+20*60*1000;routeNow=start-20*60*1000;
      await db.query('UPDATE live_sessions SET scheduled_at=$2 WHERE id=$1',[id,new Date(start)]);
      let detail=await(await request('/api/live/session/'+id,enrolled)).json();
      assert.equal(detail.join_url,null);assert.equal(Date.parse(detail.scheduled_at)-Date.parse(detail.join_opens_at),300000);
      assert.equal((await request('/api/live/'+id+'/join',enrolled)).status,403);
      routeNow=start-300000-1;
      detail=await(await request('/api/live/session/'+id,enrolled)).json();
      assert.equal(Date.parse(detail.server_now),routeNow);assert.equal(detail.join_url,null);
      assert.equal((await request('/api/live/'+id+'/join',enrolled)).status,403);
      routeNow=start-300000;
      detail=await(await request('/api/live/session/'+id,enrolled)).json();assert.equal(detail.join_url,'/api/live/'+id+'/join');
      assert.equal(Date.parse(detail.server_now),Date.parse(detail.join_opens_at));
      assert.equal((await request('/api/live/'+id+'/join',enrolled)).status,302);
      routeNow=null;
      await db.query("UPDATE live_sessions SET scheduled_at=NOW()-interval '1 minute' WHERE id=$1",[id]);
      assert.equal((await request('/api/live/'+id+'/finish',admin,{},'PATCH')).status,200);
      assert.equal((await request('/api/live/'+id+'/join',enrolled)).status,410);
      assert.equal((await(await request('/api/live/session/'+id,enrolled)).json()).join_url,null);
      assert.ok(!(await(await request('/api/live/upcoming',enrolled)).json()).some(row=>row.id===id));
    });
    if(process.env.TIMED_QA_CHROME) await t.test('desktop and mobile searchable selectors create one session',async()=>{
      await db.query("UPDATE live_sessions SET status='completed' WHERE id=$1",[mixed]);
      // Every course in this database (earlier subtests may add some) must be loaded in the selectors.
      const courseCount=(await db.query('SELECT count(*)::int n FROM courses')).rows[0].n;
      await withTimedOfferBrowser(process.env.TIMED_QA_CHROME,origin,async({open,evaluate,until,errors,screenshot})=>{
        for(const width of [1440,390]) {
          await open('/admin/pages/sessions.html',token(admin),width);
          await until(()=>evaluate(`document.querySelector('#multi-offers-search') && allCourses.length===${courseCount}`),'multi selectors');
          await evaluate(`openSessionManager('${mixed}')`);
          await until(()=>evaluate("document.querySelector('[data-refresh]').disabled===false"),'multi audience manager loaded');
          await evaluate("document.querySelector('[data-tab=details]').click()");
          const details=await evaluate("document.getElementById('manager-details').textContent");
          for(const label of ['Python','Cours indépendant','Mensuel','Révision','Guest'])assert.ok(details.includes(label),label);
          await evaluate("document.querySelector('.session-manager').close()");
          await evaluate("openCreateModal(); document.getElementById('multi-courses-search').value='indépendant';document.getElementById('multi-courses-search').dispatchEvent(new Event('input')); document.querySelector('#multi-courses input[type=checkbox]').click();");
          assert.equal(await evaluate('selectedSessionCourses.size'),1);
          assert.equal(await evaluate("document.querySelector('#f-course').closest('.form-group').hidden"),true);
          await evaluate("document.getElementById('granted-search').value='Guest';searchGrantedStudents();");
          await until(()=>evaluate("document.querySelector('#granted-options input')"),'student search');
          await evaluate("document.querySelector('#granted-options input').click(); document.getElementById('f-title').value='Browser synthetic';document.getElementById('f-datetime').value='2030-06-01T18:00';");
          if(process.env.LIVE_QA_SCREENSHOTS) {
            await until(()=>evaluate("getComputedStyle(document.querySelector('#createModal .modal')).opacity==='1'"),'modal animation');
            await screenshot(process.env.LIVE_QA_SCREENSHOTS+'-admin-'+width+'.png');
          }
          await evaluate('createSession()');
          await until(()=>evaluate("!document.getElementById('createBtn').disabled"),'single schedule response');
          assert.ok(!await evaluate("document.getElementById('toast').textContent.includes('❌')"));
          assert.equal(await evaluate('document.documentElement.scrollWidth>innerWidth'),false);
          await evaluate("openCreateModal();document.getElementById('multi-courses-search').value='indépendant';document.getElementById('multi-courses-search').dispatchEvent(new Event('input'));document.querySelector('#multi-courses input[type=checkbox]').click();document.getElementById('granted-search').value='Guest';searchGrantedStudents()");
          await until(()=>evaluate("document.querySelector('#granted-options input')"),'recurring guest');
          await evaluate("document.querySelector('#granted-options input').click()");
          const title='Recurring '+width;
          await evaluate(`
            document.getElementById('f-title').value='${title}';
            document.getElementById('f-datetime').value='2030-06-03T20:30';
            document.getElementById('f-is-recurring').click();
            document.getElementById('f-weeks').value='1';
            document.querySelector('#f-days input[value="0"]').click();
          `);
          const dates=['2030-06-03T19:30:00.000Z','2030-06-09T19:30:00.000Z'];
          assert.deepEqual(await evaluate('scheduleDates()'),dates);
          assert.match(await evaluate("document.getElementById('schedule-preview').textContent"),/2 séances prévues.*dim/);
          await evaluate(`document.querySelector('#f-days input[value="1"]').click()`);
          assert.deepEqual(await evaluate('scheduleDates()'),dates);
          assert.deepEqual(await evaluate("document.getElementById('f-weeks').value='2';scheduleDates()"),
            [...dates,'2030-06-10T19:30:00.000Z','2030-06-16T19:30:00.000Z']);
          await evaluate("document.getElementById('f-weeks').value='1'");
          await evaluate('createSession()');
          await until(()=>evaluate("document.getElementById('createBtn').disabled===false"),'schedule response');
          assert.ok(!await evaluate("document.getElementById('toast').textContent.includes('❌')"));
          const rows=(await db.query("SELECT id,scheduled_at,zoom_meeting_id FROM live_sessions WHERE title=$1 ORDER BY scheduled_at",[title])).rows;
          assert.deepEqual(rows.map(row=>row.scheduled_at.toISOString()),dates);
          assert.equal(rows[0].zoom_meeting_id,rows[1].zoom_meeting_id);
          const upcoming=await (await request('/api/live/upcoming',guest)).json();
          assert.deepEqual(upcoming.filter(row=>row.title===title).map(row=>row.id),rows.map(row=>row.id));
          await open('/app/calendar',token(guest),width);
          await evaluate("location.href='/app/calendar?date=2030-06-03'");
          await until(()=>evaluate(`[0,6].every(day=>document.querySelector('[data-day-index="'+day+'"] .day-events')?.textContent.includes('${title}'))`),'Monday and Sunday on student calendar');
          assert.equal(await evaluate('document.documentElement.scrollWidth>innerWidth'),false);
        }
        await db.query("UPDATE live_sessions SET status='completed' WHERE id=$1",[mixed]);
        for(const width of [1440,390]) {
          await open('/app/calendar',token(guest),width);
          await evaluate(`location.href='/app/calendar?replay=${mixed}'`);
          try {
            await until(()=>evaluate("document.querySelector('#event-modal.is-open .modal-actions button')?.textContent==='Regarder le replay'"),'invited replay');
          } catch(error) {
            throw new Error(error.message+' '+JSON.stringify(await evaluate("({url:location.href,text:document.body.textContent.slice(-1800),scripts:[...document.scripts].map(s=>s.src)})"))+' '+errors.join(' | '));
          }
          assert.ok(await evaluate("document.querySelector('#event-modal a[href^=\"https://storage.example.invalid/\"]')!==null"));
          await evaluate("document.querySelector('#event-modal .modal-actions button').click()");
          assert.equal(await evaluate("document.querySelectorAll('.calendar-replay-frame video').length"),1);
          assert.equal(await evaluate("document.querySelector('.calendar-replay-frame').scrollWidth > document.querySelector('.calendar-replay-frame').clientWidth"),false);
          await evaluate('closeModal()');
          assert.equal(await evaluate("document.querySelectorAll('.calendar-replay-frame').length"),0);
        }
        await db.query('UPDATE live_sessions SET replay_url=NULL WHERE id=$1',[mixed]);
        await open('/app/calendar',token(guest),390);
        await evaluate(`location.href='/app/calendar?replay=${mixed}'`);
        await until(()=>evaluate("document.querySelector('#event-modal.is-open a[href^=\"https://storage.example.invalid/\"]')!==null"),'resources before replay publication');
        assert.ok(!await evaluate("[...document.querySelectorAll('#event-modal button')].some(button=>button.textContent==='Regarder le replay')"));
        assert.deepEqual(errors,[]);
      });
      assert.equal((await db.query("SELECT COUNT(*)::int n FROM live_sessions WHERE title='Browser synthetic'")).rows[0].n,2);
    });
    await t.test('Bac Sciences sees all public revision dates alongside included sessions', async()=>{
      const student=await makeUser('Sciences');
      await db.query("UPDATE users SET class='bac',branch='sciences' WHERE id=$1",[student]);
      const own=await course('Sciences normal'), revision=await course('Sciences révision'), other=await course('Info uniquement');
      for(const id of [own,revision,other]){
        await db.query("UPDATE courses SET audience_type='academic' WHERE id=$1",[id]);
        await db.query("INSERT INTO course_audiences(course_id,class,branch) VALUES($1,'bac',$2)",[id,id===other?'informatique':'sciences']);
      }
      await db.query('INSERT INTO enrollments(user_id,course_id) VALUES($1,$2)',[student,own]);
      const dates=Array.from({length:24},(_,i)=>new Date(Date.now()+(i*3+1)*86400000).toISOString());
      const included=await schedule({courseIds:[own],startTimes:[dates[0]]});
      const locked=await schedule({courseIds:[revision],startTimes:dates});
      const unrelated=await schedule({courseIds:[other],startTimes:[dates[1]]});
      const feed=await (await request('/api/live/discover',student)).json();
      assert.equal(feed.sessions.filter(s=>s.course.id===revision).length,24);
      assert.ok(feed.sessions.every(s=>s.id!==included&&s.id!==unrelated));
      assert.equal(feed.sessions.find(s=>s.id===locked).access,'locked');
      assert.equal((await request('/api/live/'+locked+'/join',student)).status,404);
      const upcoming=await (await request('/api/live/upcoming',student)).json();
      assert.equal(upcoming.find(s=>s.id===included).course.id,own);
      assert.ok(!upcoming.some(s=>s.id===locked));
    });
  } finally {
    access.setMultiLiveAccess(false);access.setExtendedLiveAccess(false);
    features.liveFeatures.multiAudience=false;
    if(originalSecret===undefined)delete process.env.JWT_SECRET;else process.env.JWT_SECRET=originalSecret;
    if(server)await new Promise(resolve=>server.close(resolve));
    await db?.end();await maintenance.query(`DROP DATABASE IF EXISTS "${name}" WITH(FORCE)`).catch(()=>{});await maintenance.end();
  }
});
