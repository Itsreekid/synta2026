import {createSessionManagerFixture} from './fixtures/session-manager-fixture.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { withTimedOfferBrowser } from './timed-offer-browser.js';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';

test('recording presentation formats real metadata, unknown totals and safe markup',async()=>{
    const context={window:{},location:{href:'https://example.invalid/admin/'}};
    vm.runInNewContext(await readFile(new URL('../public/admin/js/recording-ui.js',import.meta.url),'utf8'),context);
    const ui=context.window.RecordingUI;
    assert.equal(ui.duration(3661),'01:01:01');assert.equal(ui.duration(null),'Durée non renseignée');
    assert.equal(ui.size(1024**3),'1 Go');assert.equal(ui.size(null),'Taille non renseignée');
    assert.match(ui.date('2026-10-01T23:30:00Z','Africa/Tunis'),/2 octobre/);
    const html=ui.segment({id:'synthetic',status:'importing',file_size:100,bytes_transferred:25,recording_start:'2026-01-01T18:00:00Z',last_error:'<img src=x>',preview_url:'javascript:alert(1)'},0);
    assert.match(html,/<progress[^>]*value="25"/);assert.ok(!html.includes('<img'));assert.ok(!html.includes('href="javascript:'));
    const unknown=ui.segment({id:'unknown',status:'importing',file_size:null,bytes_transferred:null},1);
    assert.match(unknown,/<progress/);assert.doesNotMatch(unknown,/<progress[^>]*value=/);
    assert.match(ui.summary([{durationSeconds:30,size:100},{durationSeconds:null,size:null}]),/connues/);
});

test('published replay archive groups original and shared links by course and month', {
    skip:!process.env.TIMED_QA_CHROME, timeout:60000,
},async()=>{
    const info = { id:randomUUID(), title:'Info Progress', audience_type:'academic', audiences:[{ class:'2eme', branch:'informatique' }] };
    const sciences = { id:randomUUID(), title:'Info Progress', audience_type:'academic', audiences:[{ class:'2eme', branch:'sciences' }] };
    const third = { id:randomUUID(), title:'A — Algorithmique', audience_type:'academic', audiences:[{class:'3eme',branch:'informatique'}] };
    const bac = { id:randomUUID(), title:'A — Bac', audience_type:'academic', audiences:[{class:'bac',branch:'sciences'}] };
    const formation = { id:randomUUID(), title:'A — Formation', audience_type:'general' };
    const fixture = await createSessionManagerFixture({ extraCourses:[formation, bac, third, info, sciences] });
    Object.assign(fixture.sessions[1], { course_id:info.id, title:'Révision Tableaux', replay_share_course_ids:[sciences.id, sciences.id] });
    Object.assign(fixture.sessions[2], { course_id:sciences.id, title:'Matrices', scheduled_at:'2025-12-01T18:00:00Z', replay_url:'live-replays/matrices.mp4' });
    for (const course of [formation, bac, third]) {
        fixture.sessions.push({ ...fixture.sessions[2], id:randomUUID(), course_id:course.id, title:course.title });
    }
    try {
        await withTimedOfferBrowser(process.env.TIMED_QA_CHROME, 'http://127.0.0.1:'+fixture.server.address().port, async ({open,evaluate,until,errors})=>{
            for (const width of [390,1440]) {
                await open('/admin/pages/sessions.html', 'synthetic-admin', width);
                await until(()=>evaluate("document.querySelector('#replay-course-filter').textContent.includes('2ème Sciences')"), 'course labels loaded');
                assert.equal(await evaluate("document.querySelectorAll('[data-replay-course]').length"), 5);
                assert.deepEqual(JSON.parse(await evaluate("JSON.stringify([...document.querySelectorAll('.replay-level h2')].map(h=>h.textContent))")), ['2ème','3ème','Bac','Autres formations']);
                assert.equal(await evaluate("document.querySelectorAll('.replay-level-links a').length"), 4);
                assert.ok(await evaluate(`(()=>{
                    const list=document.getElementById('sessions-list').getBoundingClientRect();
                    const filters=document.getElementById('replay-filters').getBoundingClientRect();
                    return list.width>0 && list.left>=0 && list.right<=innerWidth+1 &&
                        Math.abs(list.width-filters.width)<=1 && document.documentElement.scrollWidth<=innerWidth+1;
                })()`),'full-width archive aligns with filters without horizontal scrolling');
                assert.equal(await evaluate(`document.querySelectorAll('[data-replay-id="${fixture.singleId}"]').length`), 2);
                assert.match(await evaluate("document.querySelector('#sessions-list').textContent"), /2ème Info.*2ème Sciences/s);
                assert.equal(await evaluate("document.querySelectorAll('[data-replay-month]').length"), 6);
                assert.equal(await evaluate("document.querySelectorAll('[data-replay-month]:not([open])').length"), 1);
                await evaluate(`document.getElementById('replay-course-filter').value='${sciences.id}';document.getElementById('replay-course-filter').dispatchEvent(new Event('change'))`);
                assert.equal(await evaluate("document.querySelectorAll('[data-replay-course]').length"), 1);
                await evaluate("document.getElementById('replay-search').value='revision tableaux';document.getElementById('replay-search').dispatchEvent(new Event('input'))");
                assert.equal(await evaluate("document.querySelectorAll('[data-replay-id]').length"), 1);
                assert.equal(await evaluate("document.documentElement.scrollWidth <= window.innerWidth"), true);
                await evaluate("document.querySelector('[data-replay-id] button').click()");
                await until(()=>evaluate("document.querySelector('.session-manager').open"), 'replay manager');
                assert.match(await evaluate("document.querySelector('.session-manager h2').textContent"), /Révision Tableaux/);
                await evaluate("document.querySelector('.session-manager').close();document.querySelector('[data-session-view=review]').click()");
                assert.equal(await evaluate("document.getElementById('replay-filters').getClientRects().length"), 0);
                assert.match(await evaluate("document.querySelector('#sessions-list').textContent"), /Séance sans replay/);
            }
            assert.deepEqual(errors, []);
        });
    } finally {
        await new Promise(resolve=>fixture.server.close(resolve));
    }
});

test('occurrence cards, segment summaries and compact trash work at phone and desktop widths',{
    skip:!process.env.TIMED_QA_CHROME,timeout:60000,
},async()=>{
    const fixture=await createSessionManagerFixture();fixture.setDiscoveryMode('choices');
    try{
        await withTimedOfferBrowser(process.env.TIMED_QA_CHROME,'http://127.0.0.1:'+fixture.server.address().port,async({open,evaluate,until,errors,screenshot})=>{
            for(const width of [360,390,1440]){
                await open('/admin/pages/sessions.html','synthetic-admin',width);await until(()=>evaluate('allSessions.length===3 && allCourses.length===1'),'sessions');
                await evaluate(`openSessionManager('${fixture.emptyId}')`);await until(()=>evaluate("!document.querySelector('[data-refresh]').disabled"),'manager ready');
                const before=fixture.calls.filter(call=>call.path==='/live/admin/recordings/discover').length;
                await evaluate("document.querySelector('[data-recover]').click()");await until(()=>evaluate("document.querySelectorAll('.zoom-occurrence-choice').length===2"),'occurrence cards');
                assert.equal(fixture.calls.filter(call=>call.path==='/live/admin/recordings/discover').length,before+1,'listing cards must not fetch each occurrence');
                assert.match(await evaluate("document.querySelector('.zoom-occurrence-choice').innerText"),/Révision Python/);
                assert.equal(await evaluate("document.querySelector('.zoom-occurrence-choices').innerText.includes('new-uuid-technical')"),false);
                assert.equal(await evaluate("document.querySelector('[data-recovery] select')===null"),true);
                assert.ok(await evaluate("document.querySelector('[data-recovery]').getBoundingClientRect().width>=document.querySelector('#manager-replays').getBoundingClientRect().width-1"),'discovery uses available desktop width');
                if(process.env.SESSION_MANAGER_SCREENSHOTS)await screenshot(process.env.SESSION_MANAGER_SCREENSHOTS+'-choices-'+width+'.png');
                await evaluate("document.querySelector('.zoom-occurrence-choice').click()");await until(()=>evaluate("document.querySelectorAll('[data-results] .zoom-segment').length===2"),'segments');
                assert.match(await evaluate("document.querySelector('[data-results]').innerText"),/Partie 1.*00:05:00.*Partie 2.*01:00:00/s);
                assert.match(await evaluate("document.querySelector('[data-results] .zoom-summary').textContent"),/01:05:00/);
                assert.equal(await evaluate("document.querySelector('[data-results] h4 img')===null"),true);
                assert.equal(await evaluate("document.querySelector('[data-import-selection]').disabled"),true);
                await evaluate("document.querySelectorAll('.discovery-pick').forEach(input=>input.click())");
                assert.equal(await evaluate("document.querySelector('[data-import-selection]').textContent"),'Importer (2)');
                assert.ok(await evaluate("document.querySelector('.session-manager-body').scrollWidth<=document.querySelector('.session-manager-body').clientWidth+1"));
                assert.equal(await evaluate("document.querySelector('[data-trash]').open"),false);
                assert.ok(await evaluate("document.querySelector('[data-trash] summary').getBoundingClientRect().width<document.querySelector('.session-manager-body').clientWidth"));
                if(process.env.SESSION_MANAGER_SCREENSHOTS)await screenshot(process.env.SESSION_MANAGER_SCREENSHOTS+'-discovery-'+width+'.png');
                await evaluate(`openSessionManager('${fixture.multiId}')`);await until(()=>evaluate("!document.querySelector('[data-refresh]').disabled"),'local records');
                assert.equal(await evaluate("document.querySelector('.zoom-progress progress').value"),25);
                assert.match(await evaluate("document.querySelector('.zoom-progress').textContent"),/25 %/);
            }
            assert.deepEqual(errors,[]);
        });
    }finally{await new Promise(resolve=>fixture.server.close(resolve));}
});

test('cancelling an upcoming session asks first and can tell the students',{skip:!process.env.TIMED_QA_CHROME,timeout:60000},async()=>{
    const fixture=await createSessionManagerFixture();
    fixture.sessions[0].scheduled_at=new Date(Date.now()+3*86400000).toISOString();fixture.sessions[0].title='Révision <b>Python</b>';
    try{
        await withTimedOfferBrowser(process.env.TIMED_QA_CHROME,'http://127.0.0.1:'+fixture.server.address().port,async({open,evaluate,until,errors,screenshot})=>{
            const cancels=()=>fixture.calls.filter(call=>call.method==='DELETE');
            const trash=`document.querySelector('#card-${fixture.emptyId} [data-delete-session]').click()`;
            for(const width of [1440,360]){
                await open('/admin/pages/sessions.html','synthetic-admin',width);await until(()=>evaluate('allSessions.length===3'),'sessions');
                await evaluate(trash);await until(()=>evaluate("document.querySelector('.session-cancel')?.open===true"),'cancel window');
                assert.equal(await evaluate("document.querySelector('.session-cancel [name=notify]').checked"),true);
                assert.equal(await evaluate("document.querySelectorAll('.session-cancel strong b').length"),0);
                assert.deepEqual(await evaluate("[...document.querySelectorAll('.session-cancel button,.session-cancel-check')].filter(e=>e.getBoundingClientRect().height<43.9).map(e=>e.textContent)"),[]);
                assert.ok(await evaluate("document.querySelector('.session-cancel').scrollWidth<=document.querySelector('.session-cancel').clientWidth+1"));
                if(process.env.SESSION_MANAGER_SCREENSHOTS)await screenshot(process.env.SESSION_MANAGER_SCREENSHOTS+'-cancel-'+width+'.png');
                await evaluate("document.querySelector('.session-cancel [name=notify]').click()");
                assert.equal(await evaluate("document.querySelector('.session-cancel [data-note]').getClientRects().length"),0,'no message when nobody is told');
                await evaluate("document.querySelector('.session-cancel [value=keep]').click()");await until(()=>evaluate("!document.querySelector('.session-cancel')"),'window closed');
                assert.equal(cancels().length,0,'keeping the session changes nothing');
            }
            fixture.sessions[0].status='scheduled';await open('/admin/pages/sessions.html','synthetic-admin',360);await until(()=>evaluate('allSessions.length===3'),'sessions again');
            await evaluate(`openSessionManager('${fixture.emptyId}')`);await until(()=>evaluate("!document.querySelector('[data-refresh]').disabled&&Boolean(document.querySelector('[data-reschedule]'))"),'postpone button');
            await evaluate("document.querySelector('[data-tab=details]').click();document.querySelector('[data-reschedule]').click()");
            assert.match(await evaluate("document.getElementById('manager-details').textContent"),/une notification et un e-mail avec la nouvelle date/);
            await evaluate("document.querySelector('#manager-details form').requestSubmit()");
            await until(()=>evaluate("document.querySelector('.session-manager-notice').textContent.includes('Séance reportée')"),'postponed');
            assert.match(await evaluate("document.querySelector('.session-manager-notice').textContent"),/3 étudiant\(s\) notifié\(s\) sur la plateforme, 2 par e-mail\. 1 e-mail\(s\) non envoyé\(s\)\./);
            await evaluate("document.querySelector('[data-close]').click()");
            await evaluate(trash);await until(()=>evaluate("Boolean(document.querySelector('.session-cancel'))"),'reopened');
            await evaluate("document.querySelector('.session-cancel textarea').value='On se retrouve lundi.';document.querySelector('[data-confirm-cancel]').click()");
            await until(()=>evaluate(`!document.getElementById('card-${fixture.emptyId}')`),'row removed');
            assert.deepEqual(cancels().map(call=>call.body),[{notify:true,note:'On se retrouve lundi.'}]);
            assert.match(await evaluate('document.body.textContent'),/Séance annulée\. 3 élèves prévenus sur la plateforme, 2 par e-mail\./);
            assert.deepEqual(errors,[]);
        });
    }finally{await new Promise(resolve=>fixture.server.close(resolve));}
});

test('session reminder shows recipients and the e-mail before sending',{skip:!process.env.TIMED_QA_CHROME,timeout:60000},async()=>{
    const fixture=await createSessionManagerFixture();
    fixture.sessions[0].scheduled_at=new Date(Date.now()+3*86400000).toISOString();fixture.sessions[0].title='Révision Python : les fonctions';
    try{
        await withTimedOfferBrowser(process.env.TIMED_QA_CHROME,'http://127.0.0.1:'+fixture.server.address().port,async({open,evaluate,until,errors,screenshot})=>{
            const sends=()=>fixture.calls.filter(call=>call.method==='POST'&&call.path.endsWith('/reminder'));
            for(const width of [360,1440]){
                const before=sends().length;
                await open('/admin/pages/sessions.html','synthetic-admin',width);await until(()=>evaluate('allSessions.length===3'),'sessions');
                await evaluate(`openSessionManager('${fixture.singleId}')`);await until(()=>evaluate("!document.querySelector('[data-refresh]').disabled"),'past session');
                assert.equal(await evaluate("document.querySelector('[data-remind]').getClientRects().length"),0,'hidden once the session is over');
                await evaluate("document.querySelector('[data-close]').click()");
                assert.equal(await evaluate("document.querySelectorAll('[data-remind-session]').length"),1,'only on the row of the session that is not over');
                assert.ok(await evaluate("document.documentElement.scrollWidth<=innerWidth+1"));
                if(process.env.SESSION_MANAGER_SCREENSHOTS)await screenshot(process.env.SESSION_MANAGER_SCREENSHOTS+'-row-'+width+'.png');
                await evaluate(`document.querySelector('#card-${fixture.emptyId} [data-remind-session]').click()`);await until(()=>evaluate("Boolean(document.querySelector('[data-send-reminder]'))"),'reminder ready');
                assert.match(await evaluate("document.querySelector('.session-reminder').textContent"),/2 élèves recevront cet e-mail\. 1 élève sans e-mail confirmé/);
                assert.equal(await evaluate("document.querySelectorAll('.session-reminder li b').length"),0);
                assert.deepEqual(await evaluate("[...document.querySelectorAll('.session-reminder button,[data-remind]')].filter(button=>button.getBoundingClientRect().height<43.9).map(button=>button.textContent+' '+button.getBoundingClientRect().height)"),[]);
                await evaluate("document.querySelector('.session-reminder textarea').value='Apportez l’exercice 3.'");
                if(process.env.SESSION_MANAGER_SCREENSHOTS)await screenshot(process.env.SESSION_MANAGER_SCREENSHOTS+'-reminder-'+width+'.png');
                await evaluate("document.querySelector('.session-reminder [data-preview]').open=true");
                await until(()=>evaluate("(()=>{const d=document.querySelector('.session-reminder iframe').contentDocument;return d.images.length===2&&[...d.images].every(i=>i.naturalWidth>0)})()"),'e-mail images');
                assert.ok(await evaluate("document.querySelector('.session-manager-body').scrollWidth<=document.querySelector('.session-manager-body').clientWidth+1"));
                assert.equal(sends().length,before,'opening it sends nothing');
                await evaluate("document.querySelector('[data-send-reminder]').click()");
                await until(()=>evaluate("document.querySelector('.session-manager-notice').textContent==='Rappel envoyé à 2 élèves.'"),'sent');
                assert.equal(sends().length,before+1);assert.equal(sends().at(-1).body.note,'Apportez l’exercice 3.');
            }
            assert.deepEqual(errors,[]);
        });
    }finally{await new Promise(resolve=>fixture.server.close(resolve));}
});

test('Zoom cleanup lists files first, then moves only the confirmed ones',{skip:!process.env.TIMED_QA_CHROME,timeout:60000},async()=>{
    const fixture=await createSessionManagerFixture();
    try{
        await withTimedOfferBrowser(process.env.TIMED_QA_CHROME,'http://127.0.0.1:'+fixture.server.address().port,async({open,evaluate,until,errors,screenshot})=>{
            const runs=()=>fixture.calls.filter(call=>call.path==='/live/admin/recordings/zoom-cleanup');
            const show=async(width,id)=>{await open('/admin/pages/sessions.html','synthetic-admin',width);await until(()=>evaluate('allSessions.length===3'),'sessions');
                await evaluate(`openSessionManager('${id}')`);await until(()=>evaluate("!document.querySelector('[data-refresh]').disabled"),'manager ready');};
            for(const width of [360,1440]){
                const before=runs().length;
                await show(width,fixture.emptyId);assert.equal(await evaluate("Boolean(document.querySelector('[data-clean-zoom]'))"),false,'only for a published Zoom replay');
                await show(width,fixture.singleId);
                await evaluate("document.querySelector('[data-clean-zoom]').click()");await until(()=>evaluate("Boolean(document.querySelector('[data-confirm-cleanup]'))"),'list shown');
                assert.equal(await evaluate("document.querySelectorAll('[data-move] li').length+'/'+document.querySelectorAll('[data-keep] li').length"),'4/1');
                assert.match(await evaluate("document.querySelector('[data-keep]').textContent"),/Pas de copie vérifiée sur Synta/);
                assert.equal(runs().length,before,'the list moves nothing');
                assert.ok(await evaluate("document.querySelector('.session-manager-body').scrollWidth<=document.querySelector('.session-manager-body').clientWidth+1"));
                assert.ok(await evaluate("document.querySelector('[data-confirm-cleanup]').getBoundingClientRect().height>=44"));
                await evaluate("document.querySelector('[data-zoom-cleanup]').scrollIntoView({block:'center'})");
                if(process.env.SESSION_MANAGER_SCREENSHOTS)await screenshot(process.env.SESSION_MANAGER_SCREENSHOTS+'-cleanup-'+width+'.png');
                await evaluate("document.querySelector('[data-confirm-cleanup]').click()");
                await until(()=>evaluate("document.querySelector('.session-manager-notice').textContent.includes('4 fichiers dans la corbeille Zoom')"),'result shown');
                assert.deepEqual(runs().at(-1).body.fileIds,['video','gallery','audio','chat']);
            }
            fixture.setCleanupEnabled(false);const before=runs().length;
            await evaluate("document.querySelector('[data-clean-zoom]').click()");await until(()=>evaluate("document.querySelector('[data-zoom-cleanup]')?.textContent.includes('désactivé')"),'disabled explained');
            assert.equal(await evaluate("Boolean(document.querySelector('[data-confirm-cleanup]'))"),false);assert.equal(runs().length,before);
            assert.deepEqual(errors,[]);
        });
    }finally{await new Promise(resolve=>fixture.server.close(resolve));}
});

test('« Nettoyer Zoom » on the page checks every published Zoom replay and explains a missing permission',{skip:!process.env.TIMED_QA_CHROME,timeout:60000},async()=>{
    const fixture=await createSessionManagerFixture();
    Object.assign(fixture.sessions[2],{replay_url:'live-replays/multi.mp4',replay_source:'zoom'});
    try{
        await withTimedOfferBrowser(process.env.TIMED_QA_CHROME,'http://127.0.0.1:'+fixture.server.address().port,async({open,evaluate,until,errors,screenshot})=>{
            const runs=()=>fixture.calls.filter(call=>call.path==='/live/admin/recordings/zoom-cleanup');
            const shot=async name=>{if(process.env.SESSION_MANAGER_SCREENSHOTS)await screenshot(process.env.SESSION_MANAGER_SCREENSHOTS+'-clean-all-'+name+'.png');};
            const start=async()=>{await evaluate("document.querySelector('[data-clean-all-zoom]').click()");await until(()=>evaluate("Boolean(document.querySelector('.zoom-clean-all [data-done]'))"),'scan finished');};
            for(const width of [360,1440]){
                fixture.setCleanupPermitted(true);fixture.setCleanupProblem(null);
                await open('/admin/pages/sessions.html','synthetic-admin',width);await until(()=>evaluate('allSessions.length===3'),'sessions');
                assert.equal(await evaluate("document.querySelector('[data-clean-all-zoom]').nextElementSibling.textContent.trim()"),'Nouvelle Séance','just left of the add button');
                assert.ok(await evaluate("document.documentElement.scrollWidth<=innerWidth+1"));await shot('page-'+width);
                const before=runs().length;await start();
                assert.equal(await evaluate("document.querySelectorAll('.zoom-clean-list>li').length"),2,'only published Zoom replays');
                assert.equal(await evaluate("document.querySelectorAll('.zoom-clean-list strong b').length"),0);assert.equal(runs().length,before,'the check moves nothing');
                assert.equal(await evaluate("document.querySelector('[data-clean-all-confirm]').textContent"),'Mettre 8 fichiers dans la corbeille Zoom');
                assert.ok(await evaluate("document.querySelector('.zoom-clean-all').scrollWidth<=document.querySelector('.zoom-clean-all').clientWidth+1"));
                assert.deepEqual(await evaluate("[...document.querySelectorAll('.zoom-clean-all button')].filter(b=>b.getBoundingClientRect().height<43.9).map(b=>b.textContent)"),[]);
                await shot(String(width));
                await evaluate("document.querySelectorAll('.zoom-clean-list input')[1].click()");
                assert.equal(await evaluate("document.querySelector('[data-clean-all-confirm]').textContent"),'Mettre 4 fichiers dans la corbeille Zoom');
                await evaluate("document.querySelector('[data-clean-all-confirm]').click()");
                await until(()=>evaluate("document.querySelector('.zoom-clean-all [role=status]').textContent.includes('4 fichiers dans la corbeille Zoom')"),'cleaned');
                assert.equal(runs().length,before+1);assert.deepEqual(runs().at(-1).body.fileIds,['video','gallery','audio','chat'],'the unsaved video stays');
                await evaluate("document.querySelector('.zoom-clean-all [data-close-clean]').click()");await until(()=>evaluate("!document.querySelector('.zoom-clean-all')"),'closed');
                fixture.setCleanupPermitted(false);await start();
                assert.match(await evaluate("document.querySelector('.zoom-clean-all').textContent"),/cloud_recording:delete:recording_file:admin/);
                assert.equal(await evaluate("Boolean(document.querySelector('[data-clean-all-confirm]'))"),false);await shot('permission-'+width);
                // Permission unknown before, refused by Zoom at the first file: stop there.
                fixture.setCleanupPermitted(null);fixture.setCleanupProblem({reason:'permissions',code:4711});const refused=runs().length;
                await evaluate("document.querySelector('[data-rescan]').click()");await until(()=>evaluate("Boolean(document.querySelector('[data-clean-all-confirm]'))"),'checked again');
                await evaluate("document.querySelector('[data-clean-all-confirm]').click()");await until(()=>evaluate("Boolean(document.querySelector('.zoom-permission'))"),'explained');
                assert.equal(runs().length,refused+1,'one refusal is enough');
            }
            assert.deepEqual(errors,[]);
        });
    }finally{await new Promise(resolve=>fixture.server.close(resolve));}
});

test('recording recovery and accurate feature errors at mobile and desktop widths',{
    skip:!process.env.TIMED_QA_CHROME,timeout:60000,
},async()=>{
    const fixture=await createSessionManagerFixture();
    fixture.recordings.push({...fixture.recordings[1],id:'other-occurrence-file',zoom_meeting_uuid:'a-different-occurrence'});
    const trashed={...fixture.recordings[1],id:'trashed-file',delete_requested_at:new Date().toISOString()};fixture.recordings.push(trashed);
    try{
        await withTimedOfferBrowser(process.env.TIMED_QA_CHROME,'http://127.0.0.1:'+fixture.server.address().port,async({open,evaluate,until,errors})=>{
            for(const width of [360,390,1440]){
                trashed.delete_requested_at=new Date().toISOString();
                await open('/admin/pages/sessions.html','synthetic-admin',width);
                await until(()=>evaluate('allSessions.length===3'),'loaded');
                await evaluate(`openSessionManager('${fixture.emptyId}')`);
                await until(()=>evaluate("Boolean(document.querySelector('[data-recover]')) && !document.querySelector('[data-refresh]').disabled"),'recovery ready');
                await evaluate("document.querySelector('[data-recover]').click()");
                await until(()=>evaluate("Boolean(document.querySelector('[data-results] input'))"),'historical metadata');
                assert.ok(await evaluate("document.querySelector('.session-manager').getBoundingClientRect().right<=innerWidth"));
                assert.ok(await evaluate("document.querySelector('.session-manager-body').scrollWidth<=document.querySelector('.session-manager-body').clientWidth+1"),'recovery panel must not scroll horizontally');
                await evaluate("document.querySelector('[data-results] input').click();document.querySelector('[data-recovery] .btn-primary').click()");
                await until(()=>evaluate("document.querySelector('[data-recovery] [role=status]').textContent.includes('ajouté')"),'import selected');
                await evaluate(`openSessionManager('${fixture.multiId}')`);
                await until(()=>evaluate("!document.querySelector('[data-refresh]').disabled"),'segments refreshed');
                await evaluate("(()=>{const checks=[...document.querySelectorAll('.recording-pick')];checks[0].checked=true;checks[0].dispatchEvent(new Event('change'));const other=checks.find(input=>input.value==='other-occurrence-file');other.checked=true;other.dispatchEvent(new Event('change'));})()");
                assert.equal(await evaluate("document.querySelectorAll('.recording-pick:checked').length"),1,'UI prevents mixed-occurrence selection');
                await evaluate("document.querySelector('[data-trash] summary').click()");
                await until(()=>evaluate("Boolean(document.querySelector('[data-trash-list] button'))"),'trash loaded');
                await evaluate("document.querySelector('[data-trash-list] button').click()");
                await until(()=>evaluate("document.querySelector('.session-manager-notice').textContent.includes('restauré')"),'trash restored');
                const searches=fixture.calls.filter(call=>call.path==='/live/admin/recordings/discover').length;
                await evaluate("document.querySelector('[data-refresh]').click()");
                await until(()=>evaluate("!document.querySelector('[data-refresh]').disabled"),'local refresh');
                assert.equal(fixture.calls.filter(call=>call.path==='/live/admin/recordings/discover').length,searches,'Actualiser never calls Zoom discovery');
                fixture.setFeaturesFailure(true);
                await open('/admin/pages/sessions.html','synthetic-admin',width);
                await until(()=>evaluate('allSessions.length===3'),'loaded with failed features');
                await evaluate(`openSessionManager('${fixture.emptyId}')`);
                await until(()=>evaluate("document.getElementById('manager-replays').textContent.includes('erreur API ou réseau')"),'accurate network error');
                assert.equal(await evaluate("document.getElementById('manager-replays').textContent.includes('Migration')"),false);
                fixture.setFeaturesFailure(false);fixture.setImportStatus('disabled');
                await open('/admin/pages/sessions.html','synthetic-admin',width);
                await until(()=>evaluate('allSessions.length===3'),'disabled loaded');
                await evaluate(`openSessionManager('${fixture.emptyId}')`);
                await until(()=>evaluate("document.getElementById('manager-replays').textContent.includes('désactivés')"),'disabled imports message');
                assert.equal(await evaluate("Boolean(document.querySelector('[data-recover]'))"),false);
                fixture.setImportStatus('ready');
            }
            assert.equal(fixture.calls.filter(call=>call.path==='/live/admin/recordings/recover').length,3);
            // The deliberately failed readiness fetch is an expected network error.
            assert.deepEqual(errors.filter(error=>!String(error).includes('503')&&!String(error).includes('Failed to load resource')),[]);
        });
    }finally{await new Promise(resolve=>fixture.server.close(resolve));}
});

test('free replay picker combines exact sections and omits paid courses',{skip:!process.env.TIMED_QA_CHROME},async()=>{
    const fixture=await createSessionManagerFixture({freeReplays:true});
    Object.assign(fixture.sessions[1],{status:'completed',free_replay_version:'version-1'});
    try {
        await withTimedOfferBrowser(process.env.TIMED_QA_CHROME,'http://127.0.0.1:'+fixture.server.address().port,async({open,evaluate,until})=>{
            for(const width of [360,390,1440]){
                await open('/admin/pages/sessions.html','synthetic-admin',width);
                await until(()=>evaluate("allCourses.length===1 && liveFeatures.recordings"),'admin loaded');
                await evaluate("openHistoricalReplay()");
                await evaluate(`(()=>{
                    const field=id=>document.getElementById('history-'+id);
                    field('kind').value='free';field('kind').onchange();
                    field('title').value='Démo';field('date').value='2025-01-10T18:00';
                    field('link').value='https://youtu.be/abcdefghijk';
                    document.querySelector('[value="2eme:informatique"]').click();
                    document.querySelector('[value="3eme:sciences"]').click();
                    document.querySelector('.free-replay-picker button').click();
                    document.querySelector('.historical-replay form').requestSubmit();
                })()`);
                await until(()=>evaluate("!document.querySelector('.historical-replay').open"),'free replay saved');
                const body=fixture.calls.filter(c=>c.path==='/live/replays').at(-1).body;
                assert.deepEqual(body.freeReplayTargets,['2eme:informatique','3eme:sciences','bac:mathematiques','bac:sciences','bac:technique']);
                assert.ok(!body.courseIds&&!body.courseId);
                await evaluate(`openSessionManager('${fixture.singleId}')`);
                await until(()=>evaluate("!document.querySelector('[data-refresh]').disabled && !!document.querySelector('#manager-replays .free-replay-picker')"),'share existing replay');
                await evaluate(`(()=>{
                    const block=document.querySelector('#manager-replays .free-replay-picker').closest('details');
                    block.open=true;
                    block.querySelector('[value="2eme:informatique"]').click();
                    block.querySelector('.btn-primary').click();
                })()`);
                await until(()=>evaluate("document.querySelector('.session-manager-notice').textContent.includes('gratuit')"),'sharing confirmed');
                assert.equal(fixture.calls.filter(c=>c.path==='/live/replays').length,[360,390,1440].indexOf(width)+1,'sharing does not create another session');
                assert.equal(fixture.calls.filter(c=>c.path.endsWith('/free-replay')).at(-1).body.version,'version-1');
            }
        });
    }finally{await new Promise(resolve=>fixture.server.close(resolve));}
});

test('session management dialog uses existing replay and resource actions on desktop and phones', {
    skip: !process.env.TIMED_QA_CHROME, timeout: 60000,
}, async () => {
    const fixture=await createSessionManagerFixture();
    const {server,calls,multiId,emptyId,singleId}=fixture;
    try {
        await withTimedOfferBrowser(process.env.TIMED_QA_CHROME,'http://127.0.0.1:'+server.address().port,async({open,evaluate,until,errors,screenshot,pressKey})=>{
            for(const width of [1440,360,390]) {
                await open('/admin/pages/sessions.html','synthetic-admin',width);
                await until(()=>evaluate('allSessions.length===3 && allCourses.length===1'),'sessions loaded');
                assert.equal(await evaluate("document.querySelectorAll('.session-card .recording-pick').length"),0);
                await evaluate("document.querySelector('[data-session-view=review]').click()");
                assert.equal(await evaluate("document.querySelectorAll('.session-card [data-delete-session]').length"),2);
                assert.equal(await evaluate("document.querySelector('[data-manage-session]').textContent.trim()"),'');
                assert.equal(await evaluate("document.querySelector('.session-card .btn-host').getAttribute('aria-label')"),'Lancer (Hôte)');
                await evaluate(`document.querySelector('#card-${emptyId} [data-manage-session]').click()`);
                await until(()=>evaluate("document.querySelector('.session-manager-notice').textContent===''") ,'manager loaded');
                assert.match(await evaluate("document.getElementById('manager-replays').textContent"),/Aucun replay publié/);
                assert.equal(await evaluate("document.querySelector('.session-manager').getBoundingClientRect().right<=innerWidth"),true);
                assert.equal(await evaluate("document.querySelector('.session-manager').getBoundingClientRect().height<=innerHeight"),true);
                await evaluate("document.querySelector('[data-tab=details]').click()");
                assert.match(await evaluate("document.getElementById('manager-details').textContent"),/Python.*Zoom Meeting ID/s);
                assert.ok(await evaluate("document.querySelector('#manager-details a').getAttribute('href').endsWith('/host')"));
                await evaluate("document.querySelector('.session-manager-close').focus()");
                await pressKey('Escape',27);
                await until(()=>evaluate("!document.querySelector('.session-manager').open"),'Escape closes dialog');
                await until(()=>evaluate("document.activeElement.hasAttribute('data-manage-session')"),'focus returns to session card');
                await evaluate(`openSessionManager('${singleId}')`);
                await until(()=>evaluate("document.querySelector('.session-manager-notice').textContent===''") ,'single import loaded');
                assert.match(await evaluate("document.getElementById('manager-replays').textContent"),/Zoom → R2.*Partie 1/s);
                assert.match(await evaluate("document.getElementById('manager-replays').textContent"),/00:30:00/);
                if(process.env.SESSION_MANAGER_SCREENSHOTS) await screenshot(process.env.SESSION_MANAGER_SCREENSHOTS+'-'+width+'.png');
                await evaluate("document.querySelector('.session-manager').close()");
            }
            await evaluate(`openSessionManager('${multiId}')`);
            await until(()=>evaluate("document.querySelector('[data-refresh]').disabled===false"),'multi session loaded');
            await until(()=>evaluate("document.querySelectorAll('#manager-replays .recording-pick').length===2"),'review segments');
            assert.equal(await evaluate("document.querySelectorAll('#manager-replays .recording-pick:checked').length+'|'+document.querySelector('[data-publish]').textContent"),'1|Publier la sélection (1)','the longest part is ticked in advance');
            if(process.env.SESSION_MANAGER_SCREENSHOTS){await evaluate("document.querySelector('[data-publish]').scrollIntoView({block:'end'})");await screenshot(process.env.SESSION_MANAGER_SCREENSHOTS+'-ready.png');}
            await evaluate("document.querySelector('#manager-replays .recording-pick:checked').click();refreshSessionManager()");
            assert.equal(await evaluate("document.querySelectorAll('#manager-replays .recording-pick:checked').length"),0,'a choice made by hand survives a redraw');
            assert.equal(await evaluate("document.querySelector('#session-manager-title b')===null"),true);
            assert.match(await evaluate("document.getElementById('manager-replays').textContent"),/Prêt à publier.*Échec.*En attente.*Importation/s);
            await evaluate("document.querySelector('#manager-replays input[type=search]').value='Échec';document.querySelector('#manager-replays input[type=search]').dispatchEvent(new Event('input'))");
            assert.equal(await evaluate("document.querySelectorAll('#manager-replays [data-search-row]:not([hidden])').length"),1);
            await evaluate("document.querySelector('#manager-replays input[type=search]').value='';document.querySelector('#manager-replays input[type=search]').dispatchEvent(new Event('input'));document.querySelectorAll('#manager-replays .recording-pick').forEach(input=>input.checked=true);document.querySelector('[data-publish]').click()");
            await until(()=>evaluate("document.querySelectorAll('#manager-replays [data-state=published]').length===2"),'published selection');
            assert.equal(calls.filter(call=>call.path==='/live/admin/recordings/publish').at(-1).body.importIds.length,2);
            await evaluate("document.querySelectorAll('#manager-replays .recording-pick').forEach(input=>input.checked=true);window.confirm=()=>false;document.querySelector('[data-publish]').click()");
            assert.equal(calls.filter(call=>call.path==='/live/admin/recordings/publish').length,1,'replacement cancelled');
            await evaluate("window.confirm=()=>true;[...document.querySelectorAll('#manager-replays button')].find(button=>button.textContent==='Réessayer').click()");
            await until(()=>evaluate("!document.querySelector('#manager-replays [data-state=failed]')"),'retry import');
            await evaluate("document.querySelector('[data-tab=resources]').click()");
            assert.match(await evaluate("document.getElementById('manager-resources').textContent"),/Ajouter des fichiers \(1\)/);
            assert.equal(await evaluate("document.querySelector('#manager-resources strong b')===null"),true);
            await evaluate("document.querySelector('#manager-resources [data-remove]').click()");
            await until(()=>evaluate("document.getElementById('manager-resources').textContent.includes('Ajouter des fichiers (0)')"),'resource removed');
            // Browser File APIs exercise the existing upload handlers without an OS file chooser.
            await evaluate(`(() => { const original=HTMLInputElement.prototype.click;HTMLInputElement.prototype.click=function(){if(this.type!=='file')return original.call(this);const dt=new DataTransfer();dt.items.add(new File(['synthetic'],this.accept.includes('video/')?'replay.mp4':'exercice.py',{type:this.accept.includes('video/')?'video/mp4':'text/plain'}));this.files=dt.files;this.dispatchEvent(new Event('change'));};})()`);
            await evaluate("document.querySelector('#manager-resources [data-add]').click()");
            await until(()=>evaluate("document.getElementById('manager-resources').textContent.includes('Ajouter des fichiers (1)')"),'resource upload');
            await evaluate("document.querySelector('[data-tab=replays]').click();document.querySelector('[data-upload]').click()");
            await until(()=>evaluate("document.getElementById('manager-replays').textContent.includes('Vidéo téléversée')"),'manual MP4 upload');
            assert.ok(calls.some(call=>call.path===`/live/${multiId}/replay-upload-url` && call.body.contentType==='video/mp4'));
            await evaluate("document.querySelector('[data-external]').click();document.getElementById('session-replay-link').value='https://drive.google.com/file/d/synthetic/view';document.querySelector('[data-link-form]').requestSubmit()");
            await until(()=>evaluate("document.getElementById('manager-replays').textContent.includes('Replay publié · Lien externe')"),'external replay saved');
            assert.ok(calls.some(call=>call.path===`/live/${multiId}/replay` && call.body.replayUrl?.includes('drive.google.com')));
            if(process.env.SESSION_MANAGER_SCREENSHOTS) await screenshot(process.env.SESSION_MANAGER_SCREENSHOTS+'-390.png');
            fixture.setRecordingsFailure(true);
            await evaluate("document.querySelector('[data-refresh]').click()");
            await until(()=>evaluate("document.querySelector('.session-manager-notice').textContent.includes('Impossible')"),'recording load error');
            fixture.setRecordingsFailure(false);
            await evaluate("document.querySelector('[data-refresh]').click()");
            await until(()=>evaluate("document.querySelector('.session-manager-notice').textContent===''") ,'recordings recovered');
            await evaluate("document.querySelector('.session-manager').close()");
            await evaluate("window.confirm=message=>{window.lastConfirmation=message;return true;}");
            await evaluate(`document.querySelector('#card-${emptyId} [data-delete-session]').click()`);
            await until(()=>evaluate(`!document.getElementById('card-${emptyId}')`),'completed session removed without opening manager');
            assert.ok(calls.some(call=>call.path===`/live/${emptyId}` && call.method==='DELETE'));
            assert.match(await evaluate('window.lastConfirmation'),/replay.*Drive et R2/s);
            for(const width of [1440,360,390]) {
                // Exercise both historical source modes using the actual admin form.
                await open('/admin/pages/sessions.html','synthetic-admin',width);
                await until(()=>evaluate('allCourses.length===1'),'historical courses loaded');
                await evaluate('openHistoricalReplay()');
                const replayLink=width===360?'https://drive.google.com/file/d/old/view':'https://www.youtube.com/live/abcdefghijk?si=test';
                await evaluate(`document.getElementById('history-title').value='Ancienne séance';document.getElementById('history-date').value='2025-10-12T20:00';document.getElementById('history-course').selectedIndex=1;document.getElementById('history-link').value='${replayLink}';document.querySelector('.historical-replay form').requestSubmit()`);
                await until(()=>evaluate("!document.querySelector('.historical-replay').open"),'historical external replay saved');
                const entry=calls.filter(call=>call.path==='/live/replays').at(-1);
                assert.equal(entry.body.replayUrl,replayLink);
                assert.equal(entry.body.startTime,'2025-10-12T20:00:00+01:00');
                await evaluate(`openSessionManager('${entry.body.id}')`);
                await until(()=>evaluate("document.querySelector('[data-refresh]').disabled===false"),'historical manager loaded');
                await evaluate("document.querySelector('[data-tab=details]').click();document.querySelector('[data-edit-details]').click();document.getElementById('session-edit-title').value='Titre corrigé';document.getElementById('session-edit-date').value='2025-10-11T19:30';document.getElementById('session-edit-description').value='<b>Texte seulement</b>';document.querySelector('.session-details-form').requestSubmit()");
                await until(()=>evaluate("document.querySelector('#session-manager-title').textContent==='Titre corrigé'"),'metadata saved');
                assert.equal(await evaluate("document.querySelector('#manager-details b')"),null);
                assert.match(await evaluate("document.querySelector('#manager-details').textContent"),/19:30/);
                await evaluate("document.querySelector('.session-manager').close()");
                await evaluate('openHistoricalReplay()');
                assert.equal(await evaluate("document.querySelector('.historical-replay').getBoundingClientRect().right<=innerWidth"),true);
                await until(()=>evaluate("getComputedStyle(document.querySelector('.historical-replay')).opacity==='1'"),'historical dialog animation complete');
                assert.equal(await evaluate("document.querySelector('.historical-replay [type=submit]').getBoundingClientRect().bottom<=innerHeight"),true);
                if(process.env.HISTORICAL_REPLAY_SCREENSHOTS)await screenshot(process.env.HISTORICAL_REPLAY_SCREENSHOTS+'-'+width+'.png');
                await evaluate("(()=>{document.getElementById('history-title').value='Ancienne vidéo';document.getElementById('history-date').value='2025-10-13T20:00';document.getElementById('history-course').selectedIndex=1;document.getElementById('history-source').value='upload';document.getElementById('history-source').dispatchEvent(new Event('change'));const dt=new DataTransfer();dt.items.add(new File(['synthetic'],'old.mp4',{type:'video/mp4'}));document.getElementById('history-video').files=dt.files;const files=new DataTransfer();files.items.add(new File(['print(1)'],'old.py'));document.getElementById('history-files').files=files.files;document.querySelector('.historical-replay form').requestSubmit();})()");
                await until(()=>evaluate("!document.querySelector('.historical-replay').open"),'historical upload and resource saved');
                assert.ok(calls.some(call=>call.path==='/admin/resources' && call.body.fileName==='old.py'));
            }
            assert.deepEqual(errors,[]);
        });
    } finally {await new Promise(resolve=>server.close(resolve));}
});

 test('finished imported Zoom replay exposes and saves metadata editor on mobile and desktop',{skip:!process.env.TIMED_QA_CHROME,timeout:60000},async()=>{
 const fixture=await createSessionManagerFixture();
 try{await withTimedOfferBrowser(process.env.TIMED_QA_CHROME,'http://127.0.0.1:'+fixture.server.address().port,async({open,evaluate,until,errors})=>{
 for(const width of [360,390,1440]){
 const multi=width===390;fixture.setMultiAudience(multi);
 // Match the real API: OR sessions have complete relationship arrays and NULL primary fields.
 Object.assign(fixture.sessions[1],{access_policy:multi?'any_selected':'legacy',
   course_ids:[fixture.sessions[0].course_id],offer_ids:[fixture.sessions[0].offer_id],
   course_id:multi?null:fixture.sessions[0].course_id,offer_id:multi?null:fixture.sessions[0].offer_id});
 await open('/admin/pages/sessions.html','synthetic-admin',width);await until(()=>evaluate('allSessions.length===3'),'sessions');
 await evaluate(`openSessionManager('${fixture.singleId}')`);await until(()=>evaluate("!document.querySelector('[data-refresh]').disabled"),'ready');
 await evaluate("document.querySelector('[data-tab=details]').click()");
 await until(()=>evaluate("Boolean(document.querySelector('[data-edit-details]')) && !document.querySelector('[data-edit-details]').disabled"),'details controls ready');
 await evaluate("document.querySelector('[data-edit-details]').click()");
 assert.ok(await evaluate("document.querySelector('#session-edit-title')!==null"),JSON.stringify({width,errors,html:await evaluate("document.querySelector('#manager-details').innerHTML")}));
 if(width===390)assert.ok(await evaluate("document.querySelector('#session-edit-courses input[type=checkbox]')!==null"));
 await evaluate("document.querySelector('#session-edit-title').value='Titre replay corrigé';document.querySelector('.session-details-form').requestSubmit()");
 await until(()=>evaluate("document.querySelector('#manager-details').textContent.includes('Titre replay corrigé') && !document.querySelector('.session-details-form') && !document.querySelector('[data-refresh]').disabled && !document.querySelector('[data-edit-details]').disabled"),'saved');
 assert.equal(fixture.sessions[1].zoom_meeting_id,'synthetic-meeting');assert.equal(fixture.sessions[1].replay_url,'live-replays/single.mp4');
 assert.ok(await evaluate("document.querySelector('.session-manager').getBoundingClientRect().right<=innerWidth"));
 }assert.deepEqual(errors,[]);
 });}finally{await new Promise(resolve=>fixture.server.close(resolve));}
 });

test('multi-course picker stays bounded with 100 courses: list and selected chips scroll inside, search filters, actions stay close',{skip:!process.env.TIMED_QA_CHROME,timeout:90000},async()=>{
  const classes=['1ere','2eme','3eme','bac'],branches=['informatique','sciences','mathematiques','technique','economie','lettres'];
  const extra=Array.from({length:99},(_,i)=>({id:randomUUID(),title:i%3?`Algorithmique ${i}`:`Formation ${i}`,audience_type:i%3?'academic':'general',
    audiences:i%3?[{class:classes[i%4],branch:branches[i%6]}]:[],offers_ids:[]}));
  const fixture=await createSessionManagerFixture({extraCourses:extra});
  try{await withTimedOfferBrowser(process.env.TIMED_QA_CHROME,'http://127.0.0.1:'+fixture.server.address().port,async({open,evaluate,until,errors})=>{
    fixture.setMultiAudience(true);
    for(const width of [390,1440]){
      Object.assign(fixture.sessions[1],{access_policy:'legacy',status:'completed',offer_id:null,offer_ids:[],course_ids:[],granted_student_ids:[],audience_student_ids:null});
      await open('/admin/pages/sessions.html','synthetic-admin',width);await until(()=>evaluate('allSessions.length===3'),'sessions');
      await evaluate(`openSessionManager('${fixture.singleId}')`);await until(()=>evaluate("!document.querySelector('[data-refresh]').disabled"),'ready');
      await evaluate("document.querySelector('[data-tab=details]').click()");
      await until(()=>evaluate("Boolean(document.querySelector('[data-edit-details]')) && !document.querySelector('[data-edit-details]').disabled"),'details');
      await evaluate("document.querySelector('[data-edit-details]').click()");
      // Select all 100 (each tick re-renders the list).
      await evaluate("(()=>{for(;;){const c=[...document.querySelectorAll('#session-edit-courses input[type=checkbox]')].find(c=>!c.checked);if(!c)break;c.click();}})()");
      const m=JSON.parse(await evaluate(`JSON.stringify((()=>{const root=document.getElementById('session-edit-courses');const [,,chips,list]=root.children;
        const body=document.querySelector('.session-manager-body'),save=document.querySelector('.session-details-form [type=submit]');
        return {chips:chips.children.length,chipsH:chips.getBoundingClientRect().height,chipsScroll:chips.scrollHeight>chips.clientHeight,listH:list.getBoundingClientRect().height,listScroll:list.scrollHeight>list.clientHeight,
          dialogFits:document.querySelector('.session-manager').getBoundingClientRect().bottom<=innerHeight,
          saveOffset:save.getBoundingClientRect().bottom-body.getBoundingClientRect().top+body.scrollTop};})())`));
      assert.equal(m.chips,100);
      assert.ok(m.chipsH<=125&&m.chipsScroll&&m.listH<=200&&m.listScroll&&m.dialogFits,JSON.stringify({width,...m}));
      assert.ok(m.saveOffset<1100,`save stays within one short scroll of the form: ${JSON.stringify({width,...m})}`);
      await evaluate("document.querySelector('.session-manager-body').scrollTop=1e6");
      assert.ok(await evaluate("(()=>{const r=document.querySelector('.session-details-form [type=submit]').getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight})()"),'save reachable');
      const search=await evaluate("(()=>{const s=document.getElementById('session-edit-courses-search');s.value='3ème';s.dispatchEvent(new Event('input'));const rows=[...document.querySelectorAll('#session-edit-courses label:has(input)')];return rows.length>0&&rows.length<100&&rows.every(r=>r.textContent.includes('3ème'))})()");
      assert.equal(search,true,'search filters the list');
      await evaluate("document.querySelector('.session-manager').close()");
    }
    assert.deepEqual(errors,[]);
  });}finally{await new Promise(resolve=>fixture.server.close(resolve));}
});

test('legacy replay open to its course: shared with more courses through the multi-course picker; restricted keeps one course',{skip:!process.env.TIMED_QA_CHROME,timeout:60000},async()=>{
  const info3={id:randomUUID(),title:'Algorithmique',audience_type:'academic',audiences:[{class:'3eme',branch:'informatique'}],offers_ids:[]};
  const sci3={id:randomUUID(),title:'Algorithmique',audience_type:'academic',audiences:[{class:'3eme',branch:'sciences'}],offers_ids:[]};
  const fixture=await createSessionManagerFixture({extraCourses:[info3,sci3]});
  try{await withTimedOfferBrowser(process.env.TIMED_QA_CHROME,'http://127.0.0.1:'+fixture.server.address().port,async({open,evaluate,until,errors,screenshot})=>{
    fixture.setMultiAudience(true);
    const original=fixture.sessions[0].course_id;
    for(const width of [390,1440]){
      // Eligible: finished legacy replay with no offer, chosen students or invitations.
      Object.assign(fixture.sessions[1],{access_policy:'legacy',status:'completed',course_id:original,course_ids:[],offer_id:null,offer_ids:[],granted_student_ids:[],audience_student_ids:null});
      // Restricted: same finished replay, but tied to an offer.
      Object.assign(fixture.sessions[2],{access_policy:'legacy',status:'completed',course_ids:[],offer_ids:[]});
      await open('/admin/pages/sessions.html','synthetic-admin',width);await until(()=>evaluate('allSessions.length===3'),'sessions');
      const openEditor=async id=>{
        await evaluate(`openSessionManager('${id}')`);await until(()=>evaluate("!document.querySelector('[data-refresh]').disabled"),'ready');
        await evaluate("document.querySelector('[data-tab=details]').click()");
        await until(()=>evaluate("Boolean(document.querySelector('[data-edit-details]')) && !document.querySelector('[data-edit-details]').disabled"),'details ready');
        await evaluate("document.querySelector('[data-edit-details]').click()");
      };
      await openEditor(fixture.singleId);
      const picker=JSON.parse(await evaluate(`JSON.stringify({
        select:!!document.querySelector('#session-edit-course'),
        rows:[...document.querySelectorAll('#session-edit-courses label:has(input[type=checkbox])')].map(r=>({text:r.textContent.replace(/[\\u2066-\\u2069]/g,'').trim(),checked:r.querySelector('input').checked,tall:r.getBoundingClientRect().height>=44})),
        note:document.querySelector('.session-edit-note').textContent,
        inside:document.querySelector('.session-manager').getBoundingClientRect().right<=innerWidth})`));
      assert.equal(picker.select,false,'no single « Cours associé » dropdown');
      assert.deepEqual(picker.rows.filter(r=>r.checked).map(r=>r.text),['Python — aucune offre'],'original course selected');
      for(const label of ['Algorithmique — 3ème Info · aucune offre','Algorithmique — 3ème Sciences · aucune offre'])assert.ok(picker.rows.some(r=>r.text===label),label);
      assert.ok(picker.rows.every(r=>r.tall)&&picker.inside,JSON.stringify(picker));
      assert.match(picker.note,/partagés avec tous les cours sélectionnés, sans copie de fichier/);
      await evaluate(`[...document.querySelectorAll('#session-edit-courses label')].find(r=>r.textContent.includes('3ème Sciences')).querySelector('input').click()`);
      if(process.env.REPLAY_SHARING_SCREENSHOTS)await screenshot(process.env.REPLAY_SHARING_SCREENSHOTS+'replay-sharing_'+width+'.png');
      await evaluate("document.querySelector('.session-details-form').requestSubmit()");
      await until(()=>evaluate("!document.querySelector('.session-details-form')"),'saved');
      const patch=fixture.calls.filter(c=>c.method==='PATCH'&&c.path===`/live/${fixture.singleId}/details`).at(-1);
      assert.deepEqual(patch.body.courseIds,[original,sci3.id],'original kept, one course added');
      assert.equal(patch.body.courseId,undefined);
      await evaluate("document.querySelector('.session-manager').close()");
      // Restricted recording: one course only (moving it), with labels and the reason it cannot be shared.
      await openEditor(fixture.multiId);
      const single=JSON.parse(await evaluate(`JSON.stringify({picker:!!document.querySelector('#session-edit-courses'),options:[...document.querySelectorAll('#session-edit-course option')].map(o=>o.textContent.replace(/[\\u2066-\\u2069]/g,'')),note:document.querySelector('.session-edit-note').textContent})`));
      assert.equal(single.picker,false);
      assert.ok(single.options.includes('Algorithmique — 3ème Info · aucune offre'),JSON.stringify(single.options));
      assert.match(single.note,/ne peut pas être partagé/);
      await evaluate("document.querySelector('.session-manager').close()");
    }
    assert.deepEqual(errors,[]);
  });}finally{await new Promise(resolve=>fixture.server.close(resolve));}
});
