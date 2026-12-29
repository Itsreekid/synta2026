import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

const database=new URL(process.env.DATABASE_URL);
assert.equal(database.hostname,'127.0.0.1');
assert.match(database.pathname,/^\/ensemble_qa_phase4c_[a-z0-9_]+$/);
const origin='http://127.0.0.1:4530';
Object.assign(process.env,{
 NODE_ENV:'development',PRACTICE_ENSEMBLE_ENABLED:'true',SOCIAL_ENABLED:'true',
 PRACTICE_APP_ORIGIN:origin,PRACTICE_RELAY_ORIGIN:'ws://127.0.0.1:4531',PRACTICE_RUNNER_ORIGIN:'http://localhost:4532',
 PRACTICE_RELAY_KEY:'synthetic-phase4c-only-with-enough-key-bytes',JWT_SECRET:'synthetic-synta-test-secret-phase4c',
 CLOUDFLARE_ACCOUNT_ID:'00000000000000000000000000000000',R2_BUCKET:'synthetic-unused',R2_ACCESS_KEY:'synthetic',R2_SECRET_KEY:'synthetic',
});
const require=createRequire(new URL('../backend/package.json',import.meta.url));
const express=require('express');
const jwt=require('jsonwebtoken');
const db=(await import('../backend/config/db.js')).default;
const {configureAccountChecks}=await import('../backend/middleware/requireAuth.js');
const {createPracticeEnsembleRouter}=await import('../backend/routes/practice-ensemble-api.js');
const {listUserNotifications}=await import('../backend/services/notify.js');
const pages=(await import('../backend/routes/pages.js')).default;
const ids=Array.from({length:5},(_,n)=>'eeeeeeee-eeee-4eee-8eee-00000000000'+(n+1));
const token=n=>jwt.sign({id:ids[n-1],role:'user'},process.env.JWT_SECRET,{expiresIn:'12m'});
const prefix='/api/practice-ensemble';
const chrome=process.env.TIMED_QA_CHROME;

test('local room lifecycle, final-seat race, flags, eligibility, copies and existing Code Pratique UI', {timeout:150000},async()=>{
  let server;
  let relay;
  try{
    await db.query(await readFile(new URL('./seed.sql',import.meta.url),'utf8'));
    await db.query(`INSERT INTO student_connections(user_low,user_high,requester_id,status,responded_at)
      VALUES ($1,$2,$1,'accepted',now()) ON CONFLICT DO NOTHING`,[ids[0],ids[4]]);
    configureAccountChecks(db);
    const app=express();
    app.use(require('cookie-parser')(),express.json());
    app.set('view engine','ejs');
    app.set('views',fileURLToPath(new URL('../backend/views',import.meta.url)));
    app.use(express.static(fileURLToPath(new URL('../backend/public',import.meta.url))));
    app.get('/api/live/upcoming',(req,res)=>res.json({sessions:[]}));
    app.use((req,res,next)=>{
      if (req.path==='/api/practice-ensemble/rooms' && req.method==='GET' && req.headers.referer?.includes('visualLoading=1')) {
        setTimeout(next,3000);
      } else next();
    });
    app.use(createPracticeEnsembleRouter(db),pages);
    server=app.listen(4530,'127.0.0.1');
    await once(server,'listening');
    relay=spawn(process.execPath,['rooms.mjs'],{stdio:['ignore','ignore','inherit'],windowsHide:true});
    const http=async(n,path,method='GET',data)=>{
      const res=await fetch(origin+prefix+path,{method,headers:{
        origin,cookie:n?'synta_access='+token(n):'',...(data===undefined?{}:{'content-type':'application/json'})},
        body:data===undefined?undefined:JSON.stringify(data)});
      return {status:res.status,body:await res.json().catch(()=>null)};
    };
    const create=async(n,starter='')=>{
      const response=await http(n,'/rooms','POST',{starter});
      assert.equal(response.status,201,JSON.stringify(response));
      return response.body.id;
    };
    const invite=async(room,n)=>{
      const response=await http(1,'/rooms/'+room+'/invitations','POST',{studentId:ids[n-1]});
      assert.equal(response.status,201,JSON.stringify(response));
      return response.body.id;
    };
    const action=(n,id,verb)=>http(n,'/invitations/'+id+'/'+verb,'POST');
    assert.equal((await http(0,'/rooms')).status,401);
    const room=await create(1,'print("Phase 4C")');
    assert.equal((await http(1,'/rooms','POST',{starter:''})).status,409);
    assert.equal((await http(4,'/rooms/'+room)).status,404);
    const decline=await invite(room,2);
    assert.equal((await action(3,decline,'accept')).status,404);
    assert.equal((await action(2,decline,'decline')).status,200);
    assert.equal((await action(2,decline,'accept')).status,404);
    const cancel=await invite(room,2);
    assert.equal((await action(1,cancel,'cancel')).status,200);
    assert.equal((await action(2,cancel,'accept')).status,404);
    const expired=await invite(room,2);
    await db.query("UPDATE practice_room_invitations SET created_at=now()-interval '25 hours', expires_at=now()-interval '1 minute' WHERE id=$1",[expired]);
    assert.equal((await action(2,expired,'accept')).status,404);
    const sent=await Promise.all([2,3,4,5].map(n=>invite(room,n)));
    assert.ok((await listUserNotifications(db,ids[1])).some(row=>row.link?.endsWith(sent[0])));
    assert.equal((await action(2,sent[0],'accept')).status,200);
    assert.equal((await action(3,sent[1],'accept')).status,200);
    const race=await Promise.all([action(4,sent[2],'accept'),action(5,sent[3],'accept')]);
    assert.deepEqual(race.map(result=>result.status).sort(),[200,409]);
    assert.equal((await http(1,'/rooms/'+room)).body.count,4);
    await action(1,sent[race[0].status===409 ? 2 : 3],'cancel');
    await db.query('INSERT INTO student_blocks(blocker_id,blocked_id) VALUES($1,$2)',[ids[0],ids[1]]);
    assert.equal((await http(2,'/rooms/'+room+'/credential','POST')).status,403);
    await db.query('DELETE FROM student_blocks WHERE blocker_id=$1 AND blocked_id=$2',[ids[0],ids[1]]);
    await db.query("UPDATE student_profiles SET social_status='restricted' WHERE user_id=$1",[ids[1]]);
    assert.equal((await http(2,'/rooms/'+room)).status,404);
    await db.query("UPDATE student_profiles SET social_status='active' WHERE user_id=$1",[ids[1]]);
    await db.query("DELETE FROM enrollments WHERE user_id=$1",[ids[1]]);
    assert.equal((await http(2,'/rooms/'+room)).status,404);
    await db.query(`INSERT INTO enrollments(user_id,course_id) SELECT $1,id FROM courses WHERE title='Code Pratique QA'`,[ids[1]]);
    const copyId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    assert.equal((await http(2,'/rooms/'+room+'/copies/'+copyId,'PUT',{source:'x=9'})).status,200);
    assert.equal((await http(3,'/copies/'+copyId)).status,404);
    assert.equal((await http(2,'/copies/'+copyId)).body.source,'x=9');
    assert.equal((await http(1,'/rooms/'+room+'/remove','POST',{studentId:ids[2]})).status,200);
    assert.equal((await http(3,'/rooms/'+room)).status,404);
    const screened=await http(1,'/rooms/'+room+'/candidates?q=qa.student.c');
    assert.equal(screened.status,200);
    assert.deepEqual(screened.body.items.map(profile=>profile.id),[ids[2]]);
    const screenshotInvite=await invite(room,3);
    await browserChecks(room,screenshotInvite,token,origin);
    assert.equal((await http(2,'/rooms/'+room+'/leave','POST')).status,200);
    assert.equal((await http(1,'/rooms/'+room+'/close','POST')).status,200);
    assert.equal((await http(1,'/rooms/'+room+'/credential','POST')).status,403);
    process.env.PRACTICE_ENSEMBLE_ENABLED='false';
    assert.equal((await http(1,'/rooms')).status,404);
    const page=await fetch(origin+'/app/code-pratique?ensemble=1',{headers:{cookie:'synta_access='+token(1)}});
    assert.ok(!(await page.text()).includes('/api/practice-ensemble/editor-v2.js'));
  }finally{
    relay?.kill();
    if(server)await new Promise(resolve=>server.close(resolve));
    await db.end();
  }
});

async function browserChecks(room,invitation,token,origin) {
  assert.ok(chrome,'TIMED_QA_CHROME is required');
  const source=await readFile(new URL('../backend/tests/timed-offer-browser.js',import.meta.url),'utf8');
  const helper=source.replace(/^\s*"--host-resolver-rules=.*\r?\n/m,'');
  const {withTimedOfferBrowser}=await import('data:text/javascript;base64,'+Buffer.from(helper).toString('base64'));
  await withTimedOfferBrowser(chrome,origin,async b=>{
    const go=async (query,n,width)=>{
      await b.command('Network.setCookie',{name:'synta_access',value:token(n),url:origin,httpOnly:true});
      await b.command('Emulation.setDeviceMetricsOverride',{width,height:width<500?800:900,deviceScaleFactor:1,mobile:width<500});
      await b.command('Page.navigate',{url:origin+'/app/code-pratique'+query});
      await b.until(()=>b.evaluate("document.readyState==='complete' && !!document.getElementById('py-editor-body')"),'existing Code Pratique shell');
    };
    const shot=name=>b.screenshot(fileURLToPath(new URL('./dist/4c-polish-'+name+'.png',import.meta.url)));
    // Desktop dialogs must be real modals centred in the viewport (top layer, backdrop, no top-left placement).
    const centred=async label=>{
      const r=await b.evaluate("(()=>{const d=document.getElementById('cp-ensemble-dialog');const r=d.getBoundingClientRect();return {modal:d.matches(':modal'),dx:Math.abs(r.left-(innerWidth-r.right)),dy:Math.abs(r.top-(innerHeight-r.bottom)),w:r.width,h:r.height,top:r.top,left:r.left};})()");
      assert.ok(r.modal && r.dx<=2 && r.dy<=2 && r.w>200 && r.h>100,label+' '+JSON.stringify(r));
    };
    if (!await b.evaluate("location.origin === 'null' ? null : localStorage.getItem('synta:code-pratique:draft:python')")) {
      process.env.PRACTICE_ENSEMBLE_ENABLED='false';
      await go('',1,1280);
      await b.until(()=>b.evaluate("!!document.querySelector('.CodeMirror')"),'original Solo');
      await b.evaluate("pyEditor.setValue('private_solo_draft = 1')");
      await shot('before-solo');
      process.env.PRACTICE_ENSEMBLE_ENABLED='true';
    }
    await go('',1,1280);
    await b.until(()=>b.evaluate("!!document.querySelector('.CodeMirror')"),'CM5 Solo');
    assert.equal(await b.evaluate("!!document.querySelector('#cp-room-editor')"),false);
    await b.evaluate("pyEditor.setValue('print(12345)'); document.getElementById('run-btn').click()");
    await b.until(()=>b.evaluate("document.getElementById('py-console').textContent.includes('12345')"),'Solo Python execution');
    await b.evaluate("pyEditor.setValue('private_solo_draft = 1')");
    await shot('solo-desktop');
    await go('?ensemble=1&room='+room,1,1280);
    await b.until(()=>b.evaluate("document.getElementById('cp-ensemble-status').dataset.state === 'saved'"),'hydrated room and durable starter');
    assert.equal(await b.evaluate('practiceEnsemble.getCode()'),'print("Phase 4C")');
    await shot('ensemble-participants');
    await b.evaluate("document.getElementById('cp-invite-session').click()");
    await b.until(()=>b.evaluate("document.querySelector('#cp-ensemble-dialog input') && !document.querySelector('#cp-ensemble-dialog').textContent.includes('Chargement')"),'invitation search');
    await shot('invitation-search');
    await centred('invitation dialog centred at 1280');
    await b.command('Emulation.setDeviceMetricsOverride',{width:1920,height:1080,deviceScaleFactor:1,mobile:false});
    await centred('invitation dialog centred at 1920');
    await shot('invitation-desktop-1920');
    await b.command('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
    await b.evaluate("document.getElementById('cp-close-dialog').click(); practiceEnsemble.replace('variable_test = 42'); document.getElementById('run-btn').click()");
    const until=Date.now()+35000;
    let vars='';
    while(Date.now()<until){
      vars=await b.evaluate("document.getElementById('py-visualizer').textContent");
      if(vars.includes('variable_test') && vars.includes('42'))break;
      await delay(200);
    }
    assert.match(vars,/variable_test/);
    await b.evaluate("document.getElementById('cp-vars-tab').click()");
    await delay(350);
    await shot('ensemble-variables');
    await withTimedOfferBrowser(chrome,origin,async guest=>{
      await guest.command('Network.setCookie',{name:'synta_access',value:token(2),url:origin,httpOnly:true});
      await guest.command('Page.navigate',{url:origin+'/app/code-pratique?ensemble=1&room='+room});
      await guest.until(()=>guest.evaluate("window.practiceEnsemble?.getCode() === 'variable_test = 42'"),'second student sees persisted shared code');
      assert.doesNotMatch(await guest.evaluate("document.getElementById('py-visualizer').textContent"),/variable_test/);
      assert.doesNotMatch(await guest.evaluate("document.getElementById('py-console').textContent"),/Terminé/);
      await b.until(()=>b.evaluate("Array.from(document.querySelectorAll('#cp-participants li')).filter(el=>el.textContent.includes('Connecté')).length >= 2"),'actual second socket presence');
      await guest.evaluate("practiceEnsemble.replace('collaboration_guest = 29')");
      await b.until(()=>b.evaluate("practiceEnsemble.getCode() === 'collaboration_guest = 29'"),'guest edit arrives live');
      assert.match(await b.evaluate("document.getElementById('py-visualizer').textContent"),/variable_test/);
    });
    if (!await b.evaluate("location.origin === 'null' ? null : localStorage.getItem('synta:code-pratique:draft:python')")) {
      process.env.PRACTICE_ENSEMBLE_ENABLED='false';
      await go('',1,1280);
      await b.until(()=>b.evaluate("!!document.querySelector('.CodeMirror')"),'original Solo');
      await b.evaluate("pyEditor.setValue('private_solo_draft = 1')");
      await shot('before-solo');
      process.env.PRACTICE_ENSEMBLE_ENABLED='true';
    }
    await go('',1,1280);
    await b.until(()=>b.evaluate("!!document.querySelector('.CodeMirror')"),'Solo restored');
    assert.equal(await b.evaluate('pyEditor.getValue()'),'private_solo_draft = 1');
    await go('?embed=1&ensemble=1',1,800);
    assert.equal(await b.evaluate("!!document.querySelector('.cp-ensemble-modes')"),false);
    await go('?ensemble=1&invitation='+invitation,3,320);
    await b.until(()=>b.evaluate("document.getElementById('cp-ensemble-invitation').textContent.includes('Accepter')"),'mobile invitation');
    await shot('invitation-mobile');
    await b.evaluate("document.getElementById('cp-create-session').click()");
    await b.until(()=>b.evaluate("document.querySelector('#cp-ensemble-dialog[open] input[name=cp-starter]:checked')?.value === 'blank'"),'private session starter picker');
    await shot('creation-mobile');
    await b.command('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
    await b.command('Emulation.setDeviceMetricsOverride',{width:320,height:800,deviceScaleFactor:1,mobile:true});
    await b.evaluate("document.getElementById('cp-close-dialog').click()");
    await b.evaluate("document.querySelector('#cp-ensemble-invitation button').click()");
    await b.until(()=>b.evaluate("!!document.querySelector('.cm-editor')"),'320px collaborative editor');
    await b.until(()=>b.evaluate("practiceEnsemble.getCode() === 'collaboration_guest = 29'"),'mobile document synchronized');
    assert.equal(await b.evaluate("document.documentElement.scrollWidth <= innerWidth+1"),true);
    // Compact mobile Ensemble: one-row header and session bar, editor keeps most of the height, Bugi off the controls.
    const compact=async width=>{
      await b.command('Emulation.setDeviceMetricsOverride',{width,height:width<500?800:1024,deviceScaleFactor:1,mobile:width<500});
      await delay(150);
      const m=await b.evaluate(`(()=>{const r=s=>document.querySelector(s)?.getBoundingClientRect();
        const ribbon=r('.ide-ribbon'),bar=r('#cp-ensemble .cp-session-bar'),editor=r('#cp-room-editor'),run=r('#run-btn'),fab=r('#ai-launcher'),invite=r('#cp-invite-session');
        const hit=(a,b)=>a&&b&&a.left<b.right&&b.left<a.right&&a.top<b.bottom&&b.top<a.bottom;
        return {ribbon:ribbon.height,bar:bar.height,editor:editor.height,vh:innerHeight,tabs:document.querySelectorAll('.mobile-workspace-tabs .mobile-tab-btn').length,
          runVisible:run.width>0&&run.bottom<=innerHeight,fabOnRun:hit(fab,run),fabOnBar:hit(fab,bar),inviteVisible:!!invite&&invite.width>0,
          overflow:document.documentElement.scrollWidth>innerWidth+1,statusLabel:document.getElementById('cp-ensemble-status').title,
          parts:['.header-top','.ide-ribbon','#cp-ensemble','.mobile-workspace-tabs','.cp-code-window .cp-panel-header','.cp-editor-footer','.cp-page'].map(s=>s+':'+Math.round(r(s)?.height||0)+'@'+Math.round(r(s)?.top||0))};})()`);
      await shot('compact-'+width);
      assert.ok(m.ribbon<=60 && m.bar<=56 && m.tabs===4 && m.runVisible && !m.fabOnRun && !m.fabOnBar && !m.overflow && m.statusLabel,'compact mobile at '+width+' '+JSON.stringify(m));
      assert.equal(await b.evaluate("getComputedStyle(document.getElementById('cp-session-name')).clip"),'rect(0px, 0px, 0px, 0px)','session name not repeated in a room');
      if (width<500) assert.ok(m.editor>=m.vh*0.55,'editor keeps most of the screen at '+width+' '+JSON.stringify(m));
    };
    for (const width of [320,390]) await compact(width);
    // Short screens (soft keyboard open, landscape): the editor and Run stay usable without horizontal overflow.
    for (const [width,height] of [[390,420],[667,375],[844,390]]) {
      await b.command('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true});
      await delay(150);
      const s=await b.evaluate(`(()=>{const e=document.getElementById('cp-room-editor').getBoundingClientRect(),run=document.getElementById('run-btn').getBoundingClientRect();
        return {editor:Math.round(e.height),runWidth:run.width,overflow:document.documentElement.scrollWidth>innerWidth+1};})()`);
      assert.ok(s.editor>=90 && s.runWidth>0 && !s.overflow,'short screen '+width+'x'+height+' '+JSON.stringify(s));
      if (width===844) await shot('landscape-844x390');
    }
    await b.command('Emulation.setDeviceMetricsOverride',{width:320,height:800,deviceScaleFactor:1,mobile:true});
    await shot('ensemble-mobile-320');
    await b.evaluate("document.querySelector('#cp-session-menu summary').click()");
    await shot('room-menu-mobile');
    await b.evaluate("document.querySelector('#cp-session-menu summary').click()");
    await b.command('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
    await shot('ensemble-mobile-390');
    await b.command('Emulation.setDeviceMetricsOverride',{width:667,height:375,deviceScaleFactor:1,mobile:true});
    assert.equal(await b.evaluate("document.documentElement.scrollWidth <= innerWidth+1"),true);
    await shot('ensemble-mobile-landscape');
    for (const width of [320,360,390,768,1024,1280,1440,1920]) {
      await b.command('Emulation.setDeviceMetricsOverride',{width,height:width<500?800:900,deviceScaleFactor:1,mobile:width<500});
      assert.ok(await b.evaluate("document.documentElement.scrollWidth <= innerWidth+1"), 'no horizontal overflow at '+width);
    }
    await db.query('ALTER TABLE ensemble_room_updates RENAME TO ensemble_room_updates_unavailable');
    try {
      await b.evaluate("practiceEnsemble.replace('verification_unsaved = 7')");
      await b.until(()=>b.evaluate("document.getElementById('cp-ensemble-status').dataset.state === 'unsaved'"),'relay rejected durable checkpoint');
      await shot('unsaved');
    } finally {
      await db.query('ALTER TABLE ensemble_room_updates_unavailable RENAME TO ensemble_room_updates');
    }
    await b.until(()=>b.evaluate("document.getElementById('cp-ensemble-status').dataset.state === 'saved'"),'durable save recovered');
    try {
      await b.command('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
      await b.until(()=>b.evaluate("document.getElementById('cp-ensemble-status').dataset.state === 'offline'"),'browser offline');
      await shot('offline');
    } finally {
      await b.command('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});
    }
    await go('?ensemble=1&visualLoading=1',3,1280);
    assert.equal(await b.evaluate("document.getElementById('cp-ensemble-status').dataset.state"),'loading');
    await shot('loading');
    await b.until(()=>b.evaluate("document.getElementById('cp-ensemble-status').dataset.state === 'idle'"),'sessions loaded');
    await b.evaluate("document.getElementById('cp-create-session').click()");
    await b.until(()=>b.evaluate("!!document.querySelector('#cp-ensemble-dialog[open] input[name=cp-starter]')"),'desktop creation dialog');
    await centred('creation dialog centred at 1280');
    await shot('creation-desktop');
    await b.command('Emulation.setDeviceMetricsOverride',{width:1920,height:1080,deviceScaleFactor:1,mobile:false});
    await centred('creation dialog centred at 1920');
    await shot('creation-desktop-1920');
    await b.command('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
    await b.evaluate("document.getElementById('cp-close-dialog').click()");
    await b.evaluate("localStorage.setItem('synta:code-pratique:draft:python','creation_draft = 81'); document.getElementById('cp-create-session').click()");
    await b.evaluate("document.querySelector('#cp-ensemble-dialog input[value=draft]').click(); document.querySelector('.cp-dialog-actions .cp-action-primary').click()");
    await b.until(()=>b.evaluate("practiceEnsemble.getCode() === 'creation_draft = 81' && document.getElementById('cp-ensemble-status').dataset.state === 'saved'"),'draft explicitly imported and saved');
    assert.equal(await b.evaluate("localStorage.getItem('synta:code-pratique:draft:python')"),'creation_draft = 81');
    // « Synta Studio » has no sidebar: CodeMirror 6 follows the window; code, save state and the socket are untouched.
    {
      const look=()=>b.evaluate("({w:document.querySelector('#cp-room-editor .cm-editor').getBoundingClientRect().width,code:practiceEnsemble.getCode(),state:document.getElementById('cp-ensemble-status').dataset.state})");
      const before=await look();
      await b.command('Emulation.setDeviceMetricsOverride',{width:1600,height:900,deviceScaleFactor:1,mobile:false});
      await delay(400);
      const after=await look();
      assert.ok(after.w>before.w+150 && after.code===before.code && after.state==='saved','collaborative editor resized in place '+JSON.stringify({before,after}));
      await b.command('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
      // Enter after « : » goes four spaces in, as in Solo.
      await b.evaluate("practiceEnsemble.replace('')");
      await b.evaluate("document.querySelector('#cp-room-editor .cm-content').focus()");
      await b.command('Input.insertText',{text:'for i in range(3):'});
      await b.command('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,text:'\r'});
      await b.command('Input.insertText',{text:'print(i)'});
      await delay(150);
      assert.equal(await b.evaluate("practiceEnsemble.getCode()"),'for i in range(3):\n    print(i)');
      await b.evaluate("practiceEnsemble.replace('creation_draft = 81')");
      await b.until(()=>b.evaluate("document.getElementById('cp-ensemble-status').dataset.state === 'saved'"),'saved after typing');
    }
    await shot('owner-desktop-1280');
    await compact(390);
    assert.equal(await b.evaluate("(()=>{const r=document.getElementById('cp-invite-session').getBoundingClientRect();return r.width>0&&r.right<=innerWidth;})()"),true,'owner keeps Invite on the compact mobile bar');
    await shot('owner-mobile-390');
    await b.command('Emulation.setDeviceMetricsOverride',{width:1920,height:1080,deviceScaleFactor:1,mobile:false});
    assert.equal(await b.evaluate("document.documentElement.scrollWidth <= innerWidth+1"),true);
    await shot('owner-desktop-1920');
    await b.command('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
    // Python input() in Ensemble uses the existing input modal and stays private to this browser.
    await b.evaluate("document.getElementById('py-console').replaceChildren(); practiceEnsemble.replace(\"nom = input('Nom ? ')\\nprint('Bonjour', nom)\"); document.getElementById('run-btn').click()");
    await b.until(()=>b.evaluate("document.getElementById('input-modal-overlay').classList.contains('show')"),'input() prompt shown');
    await b.evaluate("document.getElementById('input-modal-field').value='Ada'; document.getElementById('input-modal-ok').click()");
    {
      const deadline=Date.now()+35000; let out='';
      while(Date.now()<deadline){ out=await b.evaluate("document.getElementById('py-console').textContent"); if(out.includes('Bonjour Ada'))break; await delay(200); }
      assert.match(out,/Bonjour Ada/,'input() value reaches the program');
    }
    await b.evaluate("practiceEnsemble.replace('creation_draft = 81')");
    await b.until(()=>b.evaluate("document.getElementById('cp-ensemble-status').dataset.state === 'saved'"),'restored and saved');
    await b.evaluate("document.querySelector('#cp-session-menu summary').click(); [...document.querySelectorAll('#cp-session-menu-items button')].find(b=>b.textContent==='Quitter la session').click()");
    await b.until(()=>b.evaluate("document.getElementById('cp-ensemble-status').textContent === 'Session quittée' && document.querySelectorAll('#cp-room-list option').length === 3"),'owner leaves without closing');
    await b.evaluate("const picker=document.getElementById('cp-room-list');picker.selectedIndex=1;picker.dispatchEvent(new Event('change'))");
    await b.until(()=>b.evaluate("practiceEnsemble.getCode() === 'creation_draft = 81'"),'owner can rejoin an open session').catch(async error=>{throw new Error(error.message+' · '+await b.evaluate("JSON.stringify({status:document.getElementById('cp-ensemble-status').textContent,feedback:document.getElementById('cp-ensemble-feedback')?.textContent,code:practiceEnsemble.getCode(),value:document.getElementById('cp-room-list').value,options:[...document.getElementById('cp-room-list').options].map(o=>o.text)})"));});
    await b.evaluate("document.querySelector('#cp-session-menu summary').click(); document.querySelector('#cp-session-menu-items .cp-danger').click()");
    await b.until(()=>b.evaluate("document.getElementById('cp-ensemble-status').textContent === 'Session fermée'"),'owner explicitly closes session');
  });
}
