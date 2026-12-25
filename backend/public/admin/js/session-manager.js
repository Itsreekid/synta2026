(() => {
    let sessionId;
    let selectedTab = 'replays';
    let opener;
    const dialog = document.createElement('dialog');
    dialog.className = 'session-manager';
    dialog.setAttribute('aria-labelledby', 'session-manager-title');
    dialog.innerHTML = `<header class="session-manager-header"><div><p>Gérer la séance</p><h2 id="session-manager-title" dir="auto"></h2></div><button type="button" class="session-manager-close" aria-label="Fermer la gestion de la séance">×</button></header>
        <nav class="session-manager-tabs" role="tablist" aria-label="Gestion de la séance">
            <button id="manager-tab-replays" type="button" role="tab" data-tab="replays" aria-controls="manager-replays">Replays</button>
            <button id="manager-tab-resources" type="button" role="tab" data-tab="resources" aria-controls="manager-resources">Ressources</button>
            <button id="manager-tab-details" type="button" role="tab" data-tab="details" aria-controls="manager-details">Détails</button>
        </nav>
        <p class="session-manager-notice" role="status" aria-live="polite"></p>
        <div class="session-manager-body">
            <section id="manager-replays" class="session-manager-panel" role="tabpanel" aria-labelledby="manager-tab-replays"></section>
            <section id="manager-resources" class="session-manager-panel" role="tabpanel" aria-labelledby="manager-tab-resources"></section>
            <section id="manager-details" class="session-manager-panel" role="tabpanel" aria-labelledby="manager-tab-details"></section>
        </div>
        <footer class="session-manager-footer"><button type="button" class="btn-secondary" data-refresh>Actualiser</button><button type="button" class="btn-primary" data-remind hidden>Envoyer un rappel</button><button type="button" class="btn-secondary" data-close>Fermer</button></footer>`;
    document.body.append(dialog);
    const notice = dialog.querySelector('[role=status]');
    const tabs = [...dialog.querySelectorAll('[role=tab]')];
    function selectTab(name) {
        selectedTab = name;
        for (const tab of tabs) {
            const selected = tab.dataset.tab === name;
            tab.setAttribute('aria-selected', String(selected));
            tab.tabIndex = selected ? 0 : -1;
            document.getElementById('manager-' + tab.dataset.tab).hidden = !selected;
        }
    }
    for (const tab of tabs) tab.onclick = () => selectTab(tab.dataset.tab);
    dialog.querySelector('[role=tablist]').onkeydown = event => {
        const index = tabs.indexOf(document.activeElement);
        const next = { ArrowRight:(index+1)%tabs.length, ArrowLeft:(index+tabs.length-1)%tabs.length, Home:0, End:tabs.length-1 }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        selectTab(tabs[next].dataset.tab);
        tabs[next].focus();
    };
    dialog.querySelector('.session-manager-close').onclick = () => dialog.close();
    dialog.querySelector('[data-close]').onclick = () => dialog.close();
    dialog.addEventListener('click', event => {
        if (event.target !== dialog) return;
        const rect = dialog.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
    });
    dialog.addEventListener('close', () => {
        document.documentElement.classList.remove('session-manager-open');
        if (opener?.isConnected) opener.focus();
        else (document.querySelector(`#card-${sessionId} [data-manage-session], details[open] > details[open] [data-replay-id="${sessionId}"] [data-manage-session]`)
            || document.querySelector('[data-session-view][aria-pressed="true"]'))?.focus();
    });
    window.sessionManagerNotice = (message, type) => {
        if (!dialog.open) return;
        notice.textContent = message;
        notice.dataset.type = type;
    };
    const safeLink = value => {
        try { const url = new URL(value, location.href); return ['http:','https:'].includes(url.protocol) ? escT(url.href) : ''; }
        catch { return ''; }
    };
    const states = { pending:'En attente', importing:'Import en cours', published:'Publié', needs_review:'À vérifier', failed:'Échec' };
    function searchList(panel) {
        const input = panel.querySelector('input[type=search]');
        if (!input) return;
        input.oninput = () => {
            const query = input.value.trim().toLocaleLowerCase('fr');
            let found = 0;
            for (const row of panel.querySelectorAll('[data-search-row]')) {
                row.hidden = !row.textContent.toLocaleLowerCase('fr').includes(query);
                if (!row.hidden) found++;
            }
            panel.querySelector('[data-no-results]').hidden = found > 0;
        };
    }
    function recordingGroups(session,segments){
        const groups=new Map();for(const segment of segments){const key=segment.zoom_meeting_uuid||'unknown';if(!groups.has(key))groups.set(key,[]);groups.get(key).push(segment);}
        return [...groups.entries()].sort((a,b)=>new Date(b[1][0].recording_start)-new Date(a[1][0].recording_start)).map(([uuid,files])=>
            '<section class="zoom-occurrence-group"><header class="zoom-group-heading"><small>Enregistrement Zoom</small><h4>'+RecordingUI.esc(session.title)+'</h4><p>'+RecordingUI.date(files[0].recording_start)+' · '+RecordingUI.clock(files[0].recording_start)+'</p>'+RecordingUI.summary(files)+'<details class="zoom-advanced"><summary>Détails techniques</summary><code>'+RecordingUI.esc(uuid)+'</code></details></header>'+files.map((file,index)=>segmentLine(file,{selectable:true,index})).join('')+'</section>').join('');
    }
    function renderReplays(session) {
        const panel = document.getElementById('manager-replays');
        const source = { zoom:'Zoom → R2', external:'Lien externe', upload:'Vidéo téléversée' }[session.replay_source] || 'Replay associé';
        const preview = session.replay_preview_url && safeLink(session.replay_preview_url);
        const segments = allRecordings.filter(recording => recording.live_session_id === session.id)
            .sort((a,b) => new Date(a.recording_start)-new Date(b.recording_start) || a.id.localeCompare(b.id));
        const trashOpen=panel.querySelector('[data-trash]')?.open;
        panel.innerHTML = `<div class="session-manager-source"><strong>${session.replay_url ? 'Replay publié · ' + source : 'Aucun replay publié'}</strong>
            ${preview ? `<a class="btn-secondary" href="${preview}" target="_blank" rel="noopener noreferrer">Voir le replay publié</a>` : '<p>Ajoutez un enregistrement ou un lien pour cette séance.</p>'}</div>
            <div class="session-manager-actions"><button type="button" class="btn-secondary" data-upload>Téléverser le replay</button><button type="button" class="btn-secondary" data-external>Lien externe</button></div>
            <div class="zoom-section-heading"><div><h3>Enregistrements Zoom</h3><p>Choisir un enregistrement, puis ses parties à importer ou publier.</p></div>
            ${session.zoom_meeting_id && liveFeatures.recordingDiagnostics?.status === 'ready' ? '<button type="button" class="btn-secondary" data-recover><i class="fas fa-search" aria-hidden="true"></i> Rechercher sur Zoom</button>' : ''}
            ${session.replay_source==='zoom' && liveFeatures.recordingDiagnostics?.status === 'ready' ? '<button type="button" class="btn-secondary" data-clean-zoom><i class="fas fa-broom" aria-hidden="true"></i> Nettoyer Zoom</button>' : ''}</div>
            ${featuresLoadError ? '<p class="session-manager-empty">'+RecordingUI.esc(featuresLoadError)+'</p>' : '<p class="zoom-readiness">'+RecordingUI.esc(RECORDING_DIAGNOSTICS[liveFeatures.recordingDiagnostics?.status] || (liveFeatures.recordings ? 'Enregistrements disponibles pour révision.' : RECORDING_DIAGNOSTICS.missing_migration))+'</p>'}
            ${!liveFeatures.recordings || featuresLoadError ? '' : recordingsLoadError ? '<p class="session-manager-empty">Impossible de charger les segments. Utilisez Actualiser pour réessayer.</p>' : !segments.length ? '<p class="session-manager-empty">Aucun segment importé pour cette séance.</p>' : '<input class="session-manager-search" type="search" aria-label="Rechercher un segment" placeholder="Rechercher un segment…"><div class="zoom-recording-list session-manager-list" id="recordings-'+session.id+'">'+recordingGroups(session,segments)+'</div><p data-no-results hidden>Aucun segment correspondant.</p>'+ (segments.some(recording=>['needs_review','published'].includes(recording.status))?'<div class="zoom-publish-actions"><button type="button" class="btn-primary" data-publish>Publier la sélection</button><small>Visible aux étudiants uniquement après publication.</small></div>':'')}
            ${liveFeatures.recordingDiagnostics?.schema === 'ready' || ['ready','disabled'].includes(liveFeatures.recordingDiagnostics?.status) ? '<details class="zoom-trash" data-trash><summary><i class="fas fa-trash" aria-hidden="true"></i> Corbeille <span data-trash-count>…</span></summary><div data-trash-list class="zoom-trash-list"></div></details>' : ''}`;
        panel.querySelector('[data-upload]').onclick = () => uploadReplay(session.id);
        if (liveFeatures.freeReplays && session.replay_url && session.status==='completed') {
            const share=document.createElement('details');
            share.innerHTML='<summary class="btn-secondary"></summary><p>Les classes choisies auront accès à la vidéo et à toutes les ressources de cette séance, sans offre ni réservation. Le cours reste privé. Remplacer la vidéo retire le partage gratuit.</p><div class="free-replay-picker"></div><button type="button" class="btn-primary">Enregistrer le partage</button><p role="status"></p>';
            share.querySelector('summary').textContent=session.free_replay_targets?.length
                ? 'Accès gratuit · Modifier ou retirer' : 'Partager gratuitement';
            panel.querySelector('.session-manager-actions').after(share);
            if(session.free_replay_targets?.length && session.replay_slug){
                const box=document.createElement('div');
                box.className='session-manager-source';
                box.innerHTML=`<strong>Lien de partage</strong>
                    <div class="session-manager-actions"><label style="flex:1;min-width:0;overflow-wrap:anywhere"><span></span>
                    <input class="session-manager-search" aria-label="Adresse du replay" maxlength="60" autocomplete="off"></label>
                    <button type="button" class="btn-secondary" data-copy><i class="fas fa-copy"></i> Copier</button>
                    <button type="button" class="btn-primary" data-save>Enregistrer</button></div>
                    <small role="status">Les anciens liens restent valides. Accès réservé aux classes sélectionnées.</small>`;
                share.after(box);
                const prefix=location.origin+'/replay/';
                box.querySelector('span').textContent=prefix;
                const field=box.querySelector('input'),status=box.querySelector('small');
                const copy=box.querySelector('[data-copy]'),update=box.querySelector('[data-save]');
                field.value=session.replay_slug;
                const sync=()=>{update.disabled=field.value===session.replay_slug;copy.disabled=!update.disabled;};
                field.oninput=sync;
                sync();
                copy.onclick=async()=>{
                    const url=prefix+session.replay_slug;
                    try{await navigator.clipboard.writeText(url);status.textContent='Lien copié !';}
                    catch{window.prompt('Copie ce lien :',url);}
                };
                update.onclick=async()=>{
                    field.disabled=update.disabled=true;
                    try{
                        const response=await fetch(API+'/api/live/'+session.id+'/replay-link',{
                            method:'PUT',credentials:'include',headers:{'Content-Type':'application/json'},
                            body:JSON.stringify({slug:field.value.trim(),previous:session.replay_slug})
                        });
                        const data=await response.json();
                        if(!response.ok)throw new Error(data.error);
                        field.value=session.replay_slug=data.slug;
                        status.textContent='Lien enregistré. Les anciens liens restent valides.';
                    }catch(error){status.textContent=error.message||'Modification impossible.';}
                    finally{field.disabled=false;sync();}
                };
            }
            const read=window.freeReplayPicker(share.querySelector('.free-replay-picker'),session.free_replay_targets||[]);
            const save=share.querySelector('.btn-primary');
            save.onclick=async()=>{
                const targets=read();
                if(!confirm(targets.length?'Partager cette vidéo et ses ressources avec les sections sélectionnées ?':'Retirer l’accès gratuit à ce replay ?'))return;
                save.disabled=true;
                try{
                    const response=await fetch(API+'/api/live/'+session.id+'/free-replay',{method:'PUT',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({targets,version:session.free_replay_version})});
                    const data=await response.json();
                    if(!response.ok)throw new Error(data.error);
                    await loadSessions();
                    window.sessionManagerNotice(targets.length?'Partage gratuit enregistré.':'Accès gratuit retiré.','success');
                }catch(error){share.querySelector('[role=status]').textContent=error.message||'Veuillez réessayer.';}
                finally{save.disabled=false;}
            };
        }
        panel.querySelector('[data-external]').onclick = () => {
            if (panel.querySelector('[data-link-form]')) return;
            const form = document.createElement('form');
            form.dataset.linkForm = '';
            form.innerHTML = '<label for="session-replay-link">Lien externe du replay</label><input id="session-replay-link" class="session-manager-search" type="url" placeholder="https://youtu.be/… ou https://drive.google.com/…"><p>YouTube : vidéo publique ou non répertoriée avec intégration autorisée. Sur Drive, donnez accès à vos élèves. Laissez vide pour retirer le replay.</p><div class="session-manager-actions"><button type="submit" class="btn-primary">Enregistrer le lien</button><button type="button" class="btn-secondary">Annuler</button></div>';
            const input = form.querySelector('input');
            input.value = session.replay_source === 'external' ? session.replay_url : '';
            form.querySelector('[type=button]').onclick = () => form.remove();
            form.onsubmit = async event => {
                event.preventDefault();
                const submit = form.querySelector('[type=submit]');
                submit.disabled = true;
                try { await updateReplay(session.id,input.value.trim()); }
                finally { submit.disabled = false; }
            };
            panel.querySelector('.session-manager-actions').after(form);
            input.focus();
        };
        const recover = panel.querySelector('[data-recover]');
        if(recover) recover.onclick=()=>openRecovery(panel,session);
        const clean=panel.querySelector('[data-clean-zoom]');
        if(clean)clean.onclick=()=>openZoomCleanup(panel,session);
        const trash=panel.querySelector('[data-trash]');if(trash){trash.open=Boolean(trashOpen);void openTrash(panel,session);}
        const publish = panel.querySelector('[data-publish]');
        if (publish) publish.onclick = () => publishRecordings(session.id);
        const updatePublish=()=>{if(publish)publish.textContent='Publier la sélection ('+panel.querySelectorAll('.recording-pick:checked').length+')';};
        panel.querySelectorAll('.recording-pick').forEach((checkbox,index) => {
            checkbox.setAttribute('aria-label', 'Sélectionner le segment ' + (index+1));
            checkbox.onchange=()=>{
                if(!checkbox.checked){updatePublish();return;}
                const occurrence=allRecordings.find(recording=>recording.id===checkbox.value)?.zoom_meeting_uuid;
                for(const other of panel.querySelectorAll('.recording-pick')){
                    if(allRecordings.find(recording=>recording.id===other.value)?.zoom_meeting_uuid!==occurrence)other.checked=false;
                }
            };
        });
        searchList(panel);
    }
    async function recordingRequest(path,body,method='POST') {
        const response=await fetch(API+'/api/live/admin/recordings/'+path,{method,credentials:'include',...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
        const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.error||'Impossible de contacter Zoom. Veuillez réessayer.');return data;
    }
    function openRecovery(panel,session) {
        const existing=panel.querySelector('[data-recovery]');
        if(existing){existing.requestSubmit();return;}
        const form=document.createElement('form');form.dataset.recovery='';
        form.innerHTML='<details><summary>UUID exact (facultatif)</summary><label>Occurrence Zoom<input class="session-manager-search" maxlength="512" aria-label="UUID exact de l’occurrence Zoom"></label><button class="btn-secondary" type="submit">Rechercher cet UUID</button></details><p role="status" aria-live="polite"></p><div data-results class="session-manager-list"></div>';
        const input=form.querySelector('input'),results=form.querySelector('[data-results]'),status=form.querySelector('[role=status]');let busy=false;
        const search=async uuid=>{
            if(busy)return;busy=true;form.querySelectorAll('button').forEach(button=>button.disabled=true);
            panel.querySelector('[data-recover]').disabled=true;results.replaceChildren();form.querySelectorAll('[data-import-selection]').forEach(button=>button.remove());status.textContent='Recherche des enregistrements…';
            try{
                const data=await recordingRequest('discover',{sessionId:session.id,...(uuid?{occurrenceUuid:uuid}:{})});
                status.textContent=data.message||'Aucun enregistrement disponible sur Zoom.';
                if(data.state==='choose_occurrence'){
                    const heading=document.createElement('p');heading.className='zoom-choice-help';heading.textContent='Chaque carte correspond à une séance Zoom distincte. Ses vidéos apparaîtront après sélection.';results.append(heading);
                    const choices=document.createElement('div');choices.className='zoom-occurrence-choices';
                    for(const item of [...data.occurrences].sort((a,b)=>(Date.parse(b.start)||0)-(Date.parse(a.start)||0))){
                        const card=document.createElement('article');card.className='zoom-occurrence-card';
                        const name=item.topic||item.sessionName||session.title;
                        const button=document.createElement('button');button.type='button';button.className='zoom-occurrence-choice';
                        button.innerHTML='<span class="zoom-eyebrow">Enregistrement Zoom</span><strong dir="auto">'+RecordingUI.esc(name)+'</strong><span>'+RecordingUI.date(item.start,item.timezone)+' · '+RecordingUI.clock(item.start,item.timezone)+'</span>';
                        const facts=[];if(RecordingUI.number(item.durationSeconds)!==null)facts.push(RecordingUI.duration(item.durationSeconds));
                        if(RecordingUI.number(item.segmentCount)!==null)facts.push(item.segmentCount+' segment(s)');
                        if(RecordingUI.number(item.totalSize)!==null)facts.push(RecordingUI.size(item.totalSize));
                        const known=allRecordings.filter(record=>record.zoom_meeting_uuid===item.uuid);
                        if(item.segmentCount==null && known.length)facts.push(known.length+' segment(s) local(aux)');
                        if(facts.length){const info=document.createElement('span');info.className='zoom-occurrence-facts';info.textContent=facts.join(' · ');button.append(info);}
                        const action=document.createElement('span');action.className='zoom-choice-action';action.textContent='Voir les segments →';button.append(action);
                        button.onclick=()=>{void search(item.uuid);};
                        const technical=document.createElement('details');technical.className='zoom-advanced';technical.innerHTML='<summary>Détails techniques</summary><code>'+RecordingUI.esc(item.uuid)+'</code>';
                        card.append(button,technical);choices.append(card);
                    }
                    results.append(choices);return;
                }
                const files=(data.files||[]).map(file=>{
                    const local=allRecordings.find(record=>record.id===file.importId);
                    return {...file,timezone:data.timezone||'Africa/Tunis',preview_url:local?.preview_url,bytes_transferred:local?.bytes_transferred};
                }).sort((a,b)=>Date.parse(a.start)-Date.parse(b.start)||a.id.localeCompare(b.id));
                if(files.length){
                    const heading=document.createElement('div');heading.className='zoom-selected-occurrence';
                    heading.innerHTML='<small>Segments de cet enregistrement</small><h4 dir="auto">'+RecordingUI.esc(data.topic||data.sessionName||session.title)+'</h4><p>'+RecordingUI.date(files[0].start,data.timezone)+' · '+RecordingUI.clock(files[0].start,data.timezone)+'</p>'+RecordingUI.summary(files,{discovery:true})+'<details class="zoom-advanced"><summary>Détails techniques</summary><code>'+RecordingUI.esc(data.occurrenceUuid)+'</code></details>';
                    results.append(heading);
                }
                files.forEach((file,index)=>results.insertAdjacentHTML('beforeend',RecordingUI.segment(file,index,{selectable:true,discovery:true})));
                if((data.files||[]).some(file=>file.status==='available')){
                    const submit=document.createElement('button');submit.type='button';submit.dataset.importSelection='';submit.className='btn-primary';submit.textContent='Importer (0)';submit.disabled=true;results.after(submit);
                    const updateSelected=()=>{const count=results.querySelectorAll('.discovery-pick:checked').length;submit.textContent='Importer ('+count+')';submit.disabled=busy||count===0;};
                    results.querySelectorAll('.discovery-pick').forEach(input=>input.onchange=updateSelected);
                    submit.onclick=async()=>{
                        if(busy)return;const fileIds=Array.from(results.querySelectorAll('input:checked'),item=>item.value);
                        if(!fileIds.length){status.textContent='Choisissez au moins un segment.';return;}
                        busy=true;form.querySelectorAll('button').forEach(button=>button.disabled=true);status.textContent='Import en cours…';
                        try{const result=await recordingRequest('recover',{sessionId:session.id,occurrenceUuid:data.occurrenceUuid,fileIds});status.textContent=result.queued+' segment(s) ajouté(s). Actualisez les statuts locaux. Publication manuelle requise.';submit.remove();}
                        catch(error){status.textContent=error.message;}finally{busy=false;form.querySelectorAll('button').forEach(button=>button.disabled=false);}
                    };
                }
            }catch(error){status.textContent=error.message;}finally{busy=false;form.querySelectorAll('button').forEach(button=>button.disabled=false);const submit=form.querySelector('[data-import-selection]');if(submit)submit.disabled=!results.querySelector('.discovery-pick:checked');const button=panel.querySelector('[data-recover]');if(button)button.disabled=false;}
        };
        form.onsubmit=event=>{event.preventDefault();void search(input.value.trim());};
        panel.querySelector('.zoom-section-heading').after(form);void search('');
    }
    const zoomFileNames={M4A:'Audio',CHAT:'Discussion',TRANSCRIPT:'Transcription',CC:'Sous-titres',TIMELINE:'Repères',SUMMARY:'Résumé',CSV:'Sondages'};
    const zoomKeepReasons={not_saved:'Pas de copie vérifiée sur Synta',processing:'Zoom prépare encore ce fichier',no_id:'Zoom ne permet pas de le supprimer séparément'};
    // Shows what would leave Zoom before anything moves.
    async function openZoomCleanup(panel,session){
        panel.querySelector('[data-zoom-cleanup]')?.remove();
        const button=panel.querySelector('[data-clean-zoom]'),box=document.createElement('section');
        box.className='zoom-cleanup';box.dataset.zoomCleanup='';box.innerHTML='<p role="status" aria-live="polite">Lecture des fichiers sur Zoom…</p>';
        panel.querySelector('.zoom-section-heading').after(box);button.disabled=true;
        const status=box.querySelector('[role=status]');
        try{
            const data=await recordingRequest('zoom-cleanup/preview',{sessionId:session.id});
            const move=data.files.filter(file=>file.move),keep=data.files.filter(file=>!file.move);
            const count=n=>n+' fichier'+(n>1?'s':'');
            const line=file=>'<li><strong>'+RecordingUI.esc(file.type==='MP4'?(file.saved||file.reason?'Vidéo':'Autre vue de la vidéo'):zoomFileNames[file.type]||file.type||'Fichier')+'</strong><span>'
                +(file.start?RecordingUI.clock(file.start):'')+(file.size?' ('+RecordingUI.esc(RecordingUI.size(file.size))+')':'')+'</span>'+(file.reason?'<small>'+zoomKeepReasons[file.reason]+'</small>':'')+'</li>';
            const total=move.reduce((sum,file)=>sum+(file.size||0),0);
            status.textContent=!data.files.length?'Zoom n’a plus aucun fichier pour cette séance.':!move.length?'Rien à nettoyer pour le moment.':'Le replay reste sur Synta. Ces fichiers iront dans la corbeille Zoom, où vous pourrez les récupérer pendant un temps limité.';
            if(move.length)box.insertAdjacentHTML('beforeend','<h4>À nettoyer : '+count(move.length)+(total?', '+RecordingUI.esc(RecordingUI.size(total)):'')+'</h4><ul data-move>'+move.map(line).join('')+'</ul>');
            if(keep.length)box.insertAdjacentHTML('beforeend','<h4>Restent sur Zoom : '+count(keep.length)+'</h4><ul data-keep>'+keep.map(line).join('')+'</ul>');
            const actions=document.createElement('div');actions.className='session-manager-actions';
            const close=document.createElement('button');close.type='button';close.className='btn-secondary';close.textContent=move.length&&data.enabled?'Annuler':'Fermer';close.onclick=()=>box.remove();
            if(move.length&&data.enabled){
                const confirmButton=document.createElement('button');confirmButton.type='button';confirmButton.className='btn-primary';confirmButton.dataset.confirmCleanup='';confirmButton.textContent='Mettre '+count(move.length)+' dans la corbeille Zoom';
                confirmButton.onclick=async()=>{
                    confirmButton.disabled=close.disabled=true;status.textContent='Nettoyage en cours…';
                    try{
                        const result=await recordingRequest('zoom-cleanup',{sessionId:session.id,fileIds:move.map(file=>file.id)});
                        const done=result.moved===result.requested;
                        window.sessionManagerNotice(done?count(result.moved)+' dans la corbeille Zoom.':result.moved+' sur '+count(result.requested)+' dans la corbeille Zoom. Réessayez pour les autres, ou vérifiez la permission de suppression de l’application Zoom.',done?'success':'error');
                        box.remove();
                    }catch(error){status.textContent=error.message;confirmButton.disabled=close.disabled=false;}
                };
                actions.append(confirmButton);
            }else if(move.length){
                box.insertAdjacentHTML('beforeend','<p>Le nettoyage est désactivé. Pour l’activer : corbeille Zoom active, permission de suppression ajoutée à l’application Zoom, puis ZOOM_TRASH_AFTER_PUBLISH_ENABLED=true dans Coolify.</p>');
            }
            actions.append(close);box.append(actions);
        }catch(error){status.textContent=error.message;}
        finally{button.disabled=false;}
    }
    const trashRequests=new Map();
    async function openTrash(panel,session){
        const details=panel.querySelector('[data-trash]'),root=details.querySelector('[data-trash-list]'),count=details.querySelector('[data-trash-count]');
        root.textContent='Chargement de la Corbeille…';
        try{
            if(!trashRequests.has(session.id))trashRequests.set(session.id,recordingRequest('trash?sessionId='+encodeURIComponent(session.id),null,'GET').finally(()=>trashRequests.delete(session.id)));
            const rows=await trashRequests.get(session.id);if(!details.isConnected)return;count.textContent=rows.length;root.replaceChildren();
            const note=document.createElement('p');note.textContent=rows.length?'Récupérable pendant au moins 48 heures. Restaurer ne publie pas le replay.':'La Corbeille est vide.';root.append(note);
            for(const row of rows){
                const item=document.createElement('article');item.className='zoom-trash-item';
                const text=document.createElement('div');text.innerHTML='<strong>'+RecordingUI.date(row.recording_start)+'</strong><p>'+RecordingUI.clock(row.recording_start)+' · '+RecordingUI.esc(RecordingUI.size(row.file_size))+'</p><small>'+RecordingUI.esc(row.restorable?'Conservé au moins jusqu’au '+new Date(row.purge_after).toLocaleString('fr-FR',{timeZone:'Africa/Tunis'}):'Fichier supprimé définitivement')+'</small>';item.append(text);
                if(row.restorable){const restore=document.createElement('button');restore.type='button';restore.className='btn-secondary';restore.textContent='Restaurer';restore.onclick=async()=>{restore.disabled=true;try{await recordingRequest(row.id+'/restore',{});await loadSessions();window.sessionManagerNotice('Segment restauré. Vérifiez puis publiez manuellement.','success');}catch(error){note.textContent=error.message;restore.disabled=false;}};item.append(restore);}
                root.append(item);
            }
        }catch(error){if(details.isConnected){count.textContent='?';root.textContent=error.message;}}
    }
    function renderResources(session) {
        const panel = document.getElementById('manager-resources');
        const resources = session.resources || [];
        panel.innerHTML = `<div class="session-manager-actions"><button type="button" class="btn-secondary" data-add>Ajouter des fichiers (${resources.length})</button></div>
            ${resources.length ? `<input class="session-manager-search" type="search" aria-label="Rechercher un fichier" placeholder="Rechercher un fichier…"><div class="session-manager-list">${resources.map(resource=>`<article class="session-manager-item" data-search-row><strong dir="auto">${escT(resource.title || resource.file_name)}</strong><p>${escT(resource.file_name)} · ${formatSize(resource.file_size)}</p><div class="session-manager-actions">
            ${resource.url && safeLink(resource.url) ? `<a class="btn-secondary" href="${safeLink(resource.url)}" target="_blank" rel="noopener noreferrer">Télécharger</a>` : ''}
            ${resource.preview_url && safeLink(resource.preview_url) ? `<a class="btn-secondary" href="${safeLink(resource.preview_url)}" target="_blank" rel="noopener noreferrer">Ouvrir</a>` : ''}
            <button type="button" class="btn-danger" data-remove="${escT(resource.id)}" aria-label="Supprimer ${escT(resource.file_name)}">Supprimer</button></div></article>`).join('')}</div><p data-no-results hidden>Aucun fichier correspondant.</p>` : '<p class="session-manager-empty">Aucun fichier ajouté à cette séance.</p>'}`;
        panel.querySelector('[data-add]').onclick = () => uploadSessionFiles(session.id);
        panel.querySelectorAll('[data-remove]').forEach(button => button.onclick = async () => {
            try { await deleteSessionResource(button.dataset.remove); }
            catch { window.sessionManagerNotice('Impossible de supprimer ce fichier. Réessayez.', 'error'); }
        });
        searchList(panel);
    }
    function renderDetails(session) {
        const names = (ids, items) => (ids || []).map(id=>items.find(item=>item.id===id)?.title || id).join(', ') || 'Aucun';
        const date = new Date(session.scheduled_at);
        const end = date.getTime() + session.duration_minutes*60000;
        const status = session.status==='completed'||Date.now()>end ? 'Terminée' : Date.now()>=date ? 'En direct' : 'Planifiée';
        const rows = [
            ['Titre',session.title],['Date et heure',date.toLocaleString('fr-FR',{timeZone:'Africa/Tunis',dateStyle:'full',timeStyle:'short'})+''],
            ['Durée',session.duration_minutes+' min'],['Statut',status],
            ['Offres',names(session.offer_ids?.length ? session.offer_ids : [session.offer_id,...(session.additional_offer_ids || [])].filter(Boolean),allOffers)],
            ['Cours',names(session.course_ids?.length ? session.course_ids : [session.course_id].filter(Boolean),allCourses)],
            ['Étudiants invités',(session.invited_students || []).map(student=>student.name || student.email).join(', ') || (session.granted_student_ids || []).join(', ') || 'Aucun'],
            ['Participants restreints',session.audience_student_ids?.length ? session.audience_student_ids.join(', ') : 'Tous les étudiants admissibles'],
            ['Zoom Meeting ID',session.zoom_meeting_id || 'Non associé'],['Description',session.description || 'Aucune description'],
        ];
        const replayShareIds = session.replay_share_course_ids || [];
        if (liveFeatures.replayCourseSharing && (session.can_share_replay || replayShareIds.length)) {
            rows.push(['Partage du replay', names(replayShareIds, allCourses)]);
        }
        document.getElementById('manager-details').innerHTML = `<dl>${rows.map(([label,value])=>`<dt>${escT(label)}</dt><dd dir="auto">${escT(value)}</dd>`).join('')}</dl>
            ${liveFeatures.replayCourseSharing && (session.can_share_replay || replayShareIds.length) ?
                '<div class="session-manager-actions"><button type="button" class="btn-secondary" data-share-replay>Partager le replay</button></div>' : ''}
            ${session.status!=='cancelled' && (session.status==='completed'||Date.now()>=end||Date.now()<date.getTime()) ? '<div class="session-manager-actions"><button type="button" class="btn-primary" data-edit-details>Modifier</button></div>' : ''}
            ${['scheduled','live'].includes(session.status)&&Date.now()>=date.getTime()?'<div class="session-manager-actions"><button type="button" class="btn-primary" data-finish>Terminer la séance</button></div>':''}
            ${session.status==='scheduled' && Date.now()<date.getTime()?'<div class="session-manager-actions"><button type="button" class="btn-primary" data-reschedule>Reporter la séance</button></div>':''}
            ${session.replay_url ? '<div class="session-manager-actions"><button type="button" class="btn-danger" data-remove-replay-session>Supprimer la séance</button></div>' : ''}
            ${session.has_host_link ? `<div class="session-manager-actions"><a class="btn-host" href="/admin/sessions/${encodeURIComponent(session.id)}/host" target="_blank" rel="noopener noreferrer">Lancer (Hôte)</a></div>` : ''}`;
        document.querySelector('#manager-details [data-remove-replay-session]')?.addEventListener('click', async event => {
            const button = event.currentTarget;
            button.disabled = true;
            if (await deleteSession(session.id)) dialog.close();
            else button.disabled = false;
        });
        document.querySelector('#manager-details [data-share-replay]')?.addEventListener('click', () => editReplaySharing(session));
        document.querySelector('#manager-details [data-finish]')?.addEventListener('click',async event=>{
            if(!confirm('Marquer cette séance terminée sur Synta ? Terminez aussi la réunion pour tous dans Zoom. Les enregistrements arriveront après leur traitement par Zoom.'))return;
            event.currentTarget.disabled=true;
            try{const response=await fetch(API+'/api/live/'+encodeURIComponent(session.id)+'/finish',{method:'PATCH',credentials:'include'});const data=await response.json();if(!response.ok)throw new Error(data.error||'Action impossible.');await loadSessions();window.sessionManagerNotice('Séance terminée. En attente des enregistrements Zoom ; publication manuelle.','success');}
            catch(error){window.sessionManagerNotice(error.message,'error');document.querySelector('[data-finish]')?.removeAttribute('disabled');}
        });
        document.querySelector('#manager-details [data-reschedule]')?.addEventListener('click',()=>reschedule(session));
        document.querySelector('#manager-details [data-edit-details]')?.addEventListener('click',()=>editDetails(session));
    }
    function editReplaySharing(session) {
        const panel = document.getElementById('manager-details');
        const original = session.replay_share_course_ids || [];
        const published = allCourses.filter(course => course.is_published !== false);
        const selected = new Set(original.filter(id => session.can_share_replay && published.some(course => course.id === id)));
        panel.innerHTML = `<form class="session-details-form" data-replay-share-form>
            <h3>Partager le replay</h3>
            <p>Les élèves ayant accès aux cours choisis pourront regarder la vidéo. Le partage ne donne accès ni à Zoom ni aux fichiers de la séance.</p>
            <div id="replay-share-courses"></div>
            ${session.replay_shares_need_review ? '<p>La vidéo a changé. Pour autoriser la nouvelle vidéo dans un cours déjà sélectionné, retirez ce cours et enregistrez, puis ajoutez-le à nouveau.</p>' : ''}
            <p>Retirer un cours arrête les nouveaux liens de lecture. Un lien déjà délivré peut rester valable une heure.</p>
            <div class="session-manager-actions"><button type="submit" class="btn-primary">Enregistrer le partage</button>
            <button type="button" class="btn-secondary" data-cancel-share>Annuler</button></div>
            <p role="alert" data-share-error></p></form>`;
        if (session.can_share_replay) {
            renderAudiencePicker('replay-share-courses', 'Cours autorisés à regarder le replay', published, selected);
        } else {
            panel.querySelector('#replay-share-courses').textContent =
                'Ce replay ne peut plus être partagé. Vous pouvez retirer les partages existants.';
        }
        panel.querySelector('[data-cancel-share]').onclick = () => renderDetails(session);
        panel.querySelector('form').onsubmit = async event => {
            event.preventDefault();
            const submit = event.currentTarget.querySelector('[type="submit"]');
            submit.disabled = true;
            try {
                const response = await fetch(API + '/api/live/' + encodeURIComponent(session.id) + '/replay-shares', {
                    method: 'PUT', credentials: 'include', headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ courseIds: [...selected], expectedCourseIds: original,
                        replayVersion: session.replay_share_version })
                });
                const result = await response.json();
                if (!response.ok) throw new Error(result.error || 'Partage impossible.');
                await loadSessions();
                window.sessionManagerNotice('Partage du replay enregistré.', 'success');
            } catch (error) {
                panel.querySelector('[data-share-error]')?.replaceChildren(error.message);
            } finally {
                submit.disabled = false;
            }
        };
    }

    function reschedule(session){
        const panel=document.getElementById('manager-details');
        panel.innerHTML='<form class="session-details-form"><h3>Reporter la séance</h3><p data-old-date></p><div class="form-group"><label for="session-new-date">Nouvelle date et heure</label><input type="datetime-local" id="session-new-date" required></div><p>Les étudiants ayant accès à cette séance recevront une notification et un e-mail avec la nouvelle date. Les autres séances restent inchangées.</p><div class="session-manager-actions"><button type="submit" class="btn-primary">Confirmer le report et notifier</button><button type="button" class="btn-secondary" data-cancel>Annuler</button></div><p role="alert" data-error></p></form>';
        panel.querySelector('[data-old-date]').textContent='Actuellement : '+new Date(session.scheduled_at).toLocaleString('fr-FR',{timeZone:'Africa/Tunis',dateStyle:'full',timeStyle:'short'});
        const input=panel.querySelector('input');input.value=new Date(new Date(session.scheduled_at).getTime()+3600000).toISOString().slice(0,16);
        panel.querySelector('[data-cancel]').onclick=()=>renderDetails(session);
        panel.querySelector('form').onsubmit=async event=>{
            event.preventDefault();const controls=[...panel.querySelectorAll('button,input')];controls.forEach(c=>c.disabled=true);
            try{
                const response=await fetch(API+'/api/live/'+encodeURIComponent(session.id)+'/reschedule',{method:'PATCH',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({startTime:input.value+':00+01:00',expectedStartTime:session.scheduled_at})});
                const data=await response.json();if(!response.ok)throw new Error(data.error||'Report impossible.');
                await loadSessions();window.sessionManagerNotice('Séance reportée. '+data.notified+' étudiant(s) notifié(s) sur la plateforme, '+(data.emailed||0)+' par e-mail.'+(data.emailFailed?' '+data.emailFailed+' e-mail(s) non envoyé(s).':'')+({updated:' La date est aussi changée sur Zoom.',shared:' Cette série utilise une seule réunion Zoom sans date fixe : il n’y a pas de date à changer sur Zoom et le lien reste le même.'}[data.zoom]||''),'success');
            }catch(error){panel.querySelector('[data-error]').textContent=error.message;controls.forEach(c=>c.disabled=false);}
        };
        input.focus();
    }
    function editDetails(session){
        const panel=document.getElementById('manager-details');
        const multi=session.access_policy==='any_selected';
        // A finished legacy replay open to its course's students (no offer, chosen students, invitations or extra offers)
        // can be shared with more courses through the same picker; the server applies the same rules.
        const finished=session.status==='completed'||new Date(session.scheduled_at).getTime()+Number(session.duration_minutes||0)*60000<=Date.now();
        const restricted=Boolean(session.offer_id||session.audience_student_ids||session.granted_student_ids?.length||session.additional_offer_ids?.length);
        const shareable=!multi&&liveFeatures.multiAudience&&finished&&!restricted;
        const picker=multi||shareable;
        const note=picker?'Le replay et ses ressources sont partagés avec tous les cours sélectionnés, sans copie de fichier : retirer un cours ne supprime ni l’enregistrement ni ses ressources. Les fichiers et identifiants Zoom restent inchangés ; les offres et invitations sont conservées.'
            :'Le titre, la date et la description sont affichés sur la plateforme. Les fichiers et identifiants Zoom restent inchangés. Changer le cours déplace le replay et ses ressources.'+(liveFeatures.multiAudience&&finished&&restricted?' Ce replay est réservé à une offre, à des étudiants choisis ou à des invités'+
                (liveFeatures.replayCourseSharing&&session.can_share_replay?' : utilisez « Partager le replay » pour partager uniquement la vidéo.':' : il ne peut pas être partagé avec d’autres cours.'):'');
        const selectedCourses=new Set(session.course_ids?.length?session.course_ids:session.course_id?[session.course_id]:[]);
        panel.innerHTML=`<form class="session-details-form"><div class="form-group"><label for="session-edit-title">Titre *</label><input id="session-edit-title" required maxlength="500"></div>
            <div class="form-row"><div class="form-group"><label for="session-edit-date">Date et heure *</label><input id="session-edit-date" type="datetime-local" required></div><div class="form-group"><label for="session-edit-duration">Durée (minutes) *</label><input id="session-edit-duration" type="number" min="1" max="1440" required></div></div>
            ${picker?'<div class="form-group" id="session-edit-courses"></div>':'<div class="form-group"><label for="session-edit-course">Cours associé *</label><select id="session-edit-course" required></select></div>'}<p class="session-edit-note"></p>
            <div class="form-group"><label for="session-edit-description">Description</label><textarea id="session-edit-description" rows="4" maxlength="10000"></textarea></div>
            <div class="session-manager-actions"><button class="btn-primary" type="submit">Enregistrer les modifications</button><button class="btn-secondary" type="button" data-cancel-edit>Annuler</button></div><p data-edit-error role="alert"></p></form>`;
        const input=name=>panel.querySelector('#session-edit-'+name);
        input('title').value=session.title||'';
        input('date').value=new Date(new Date(session.scheduled_at).getTime()+3600000).toISOString().slice(0,16);
        input('duration').value=session.duration_minutes;input('description').value=session.description||'';
        if(new Date(session.scheduled_at).getTime()>Date.now()){input('date').disabled=true;input('duration').disabled=true;}

        panel.querySelector('.session-edit-note').textContent=note;
        if (!session.free_replay_only) {
            const direct = multi ? session.offer_ids || [] :
                [session.offer_id, ...(session.additional_offer_ids || [])].filter(Boolean);
            const block = document.createElement('div');
            block.className = 'form-group';
            const label = document.createElement('strong');
            label.textContent = 'Offres liées directement à la séance';
            const list = document.createElement('ul');
            for (const id of direct) {
                const row = document.createElement('li');
                row.textContent = allOffers.find(item => item.id === id)?.label || id;
                list.append(row);
            }
            const hint = document.createElement('p');
            hint.className = 'session-edit-note';
            hint.textContent = (direct.length ? '' : 'Aucune offre directe. ') +
                'Les offres des cours sont gérées séparément. Modifier les cours ici ne change pas les offres de la séance.';
            block.append(label, list, hint);
            panel.querySelector('.form-row').after(block);
        }
        if(session.free_replay_only){
            input('courses').hidden=true;
            panel.querySelector('.session-edit-note').textContent='Modifiez les classes et les sections dans l’onglet Replays.';
        }else if(picker)renderAudiencePicker('session-edit-courses','Cours associés',allCourses,selectedCourses);
        else {
            input('course').replaceChildren(...allCourses.map(course=>new Option(course.label||course.title,course.id)));
            input('course').value=session.course_id;
        }
        panel.querySelector('[data-cancel-edit]').onclick=()=>renderDetails(session);
        panel.querySelector('form').onsubmit=async event=>{
            event.preventDefault();const controls=[...panel.querySelectorAll('input,select,textarea,button')];
            if(shareable&&!selectedCourses.size){panel.querySelector('[data-edit-error]').textContent='Choisissez au moins un cours.';return;}
            const body={title:input('title').value.trim(),startTime:input('date').disabled?session.scheduled_at:input('date').value+':00+01:00',durationMinutes:Number(input('duration').value),...(session.free_replay_only?{}:picker?{courseIds:[...selectedCourses]}:{courseId:input('course').value}),description:input('description').value};
            controls.forEach(control=>control.disabled=true);
            try{
                const response=await fetch(`${API}/api/live/${encodeURIComponent(session.id)}/details`,{method:'PATCH',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
                const data=await response.json();if(!response.ok)throw new Error(data.error||'Enregistrement impossible.');
                await loadSessions();window.sessionManagerNotice('Modifications enregistrées.'+({updated:' Le titre est aussi changé sur Zoom.',series_updated:' Le titre est aussi changé sur Zoom, pour la réunion partagée par toute la série.',series_later:' Zoom garde le titre de la prochaine séance, car toute la série partage une seule réunion.'}[data.zoom]||''),'success');
            }catch(error){panel.querySelector('[data-edit-error]').textContent=error.message;controls.forEach(control=>control.disabled=false);}
        };
        input('title').focus();
    }
    // « Envoyer un rappel »: shows who gets the e-mail and what it looks like; sends only after confirmation.
    const remindButton = dialog.querySelector('[data-remind]');
    async function openReminder() {
        const id = sessionId, url = API + '/api/admin/sessions/' + encodeURIComponent(id) + '/reminder';
        const box = document.createElement('section');
        box.className = 'session-reminder';
        box.innerHTML = '<h3>Envoyer un rappel</h3><p role="status" aria-live="polite">Préparation du rappel…</p>';
        dialog.querySelector('.session-reminder')?.remove();
        dialog.querySelector('.session-manager-body').prepend(box);
        box.scrollIntoView({ block:'nearest' });
        const status = box.querySelector('[role=status]');
        const students = n => n + ' élève' + (n > 1 ? 's' : '');
        const call = async options => {
            const response = await fetch(url, { credentials:'include', ...options });
            const data = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(data.error || 'Action impossible. Réessayez.');
            return data;
        };
        const actions = document.createElement('div');
        actions.className = 'session-manager-actions';
        const close = document.createElement('button');
        close.type = 'button'; close.className = 'btn-secondary'; close.textContent = 'Annuler';
        close.onclick = () => { box.remove(); remindButton.focus(); };
        actions.append(close);
        try {
            const data = await call();
            const count = data.recipients.length;
            status.textContent = (count ? students(count) + (data.resuming ? ' n’ont pas encore reçu ce rappel.' : ' recevront cet e-mail.') : 'Aucun élève à prévenir pour cette séance.')
                + (data.unconfirmed ? ' ' + students(data.unconfirmed) + ' sans e-mail confirmé : pas de rappel.' : '');
            if (data.last) {
                const last = document.createElement('p');
                last.textContent = 'Dernier rappel : ' + new Date(data.last.at).toLocaleString('fr-FR', { timeZone:'Africa/Tunis', dateStyle:'long', timeStyle:'short' }) + ', ' + students(data.last.sent) + '.';
                status.after(last);
            }
            if (count) {
                box.insertAdjacentHTML('beforeend', '<details><summary>Voir les élèves</summary><ul></ul></details><div><label for="session-reminder-note">Message pour les élèves (facultatif)</label><textarea id="session-reminder-note" maxlength="500" dir="auto" placeholder="Exemple : apportez l’exercice 3."></textarea></div><details data-preview><summary>Voir l’e-mail</summary><p></p><iframe title="Aperçu de l’e-mail" sandbox="allow-same-origin"></iframe></details>');
                box.querySelector('ul').append(...data.recipients.map(name => Object.assign(document.createElement('li'), { textContent:name || 'Sans nom' })));
                box.querySelector('[data-preview] p').textContent = 'Objet : ' + data.subject;
                box.querySelector('iframe').srcdoc = data.html;
                const send = document.createElement('button');
                send.type = 'button'; send.className = 'btn-primary'; send.dataset.sendReminder = '';
                send.textContent = (data.last && !data.resuming ? 'Renvoyer à ' : 'Envoyer à ') + students(count);
                send.onclick = async () => {
                    send.disabled = close.disabled = true;
                    status.textContent = 'Envoi en cours…';
                    try {
                        const result = await call({ method:'POST', headers:{ 'Content-Type':'application/json' },
                            body:JSON.stringify({ scheduledAt:data.scheduledAt, lastId:data.last?.id ?? null, note:box.querySelector('textarea').value }) });
                        if (sessionId === id) window.sessionManagerNotice('Rappel envoyé à ' + students(result.sent) + '.'
                            + (result.refused ? ' ' + students(result.refused) + ' : adresse refusée.' : '')
                            + (result.remaining ? ' Il reste ' + students(result.remaining) + ' : rouvrez le rappel plus tard pour continuer.' : ''), result.remaining || result.refused ? 'error' : 'success');
                        box.remove();
                    } catch (error) {
                        status.textContent = error.message;
                        send.disabled = close.disabled = false;
                    }
                };
                actions.prepend(send);
            }
        } catch (error) {
            status.textContent = error.message;
        }
        box.append(actions);
    }
    remindButton.onclick = openReminder;
    window.refreshSessionManager = () => {
        if (!dialog.open) return;
        const session = allSessions.find(item=>item.id===sessionId);
        if (!session) { notice.textContent='Cette séance est indisponible. Fermez puis actualisez la liste.';return; }
        dialog.querySelector('h2').textContent = session.title;
        remindButton.hidden = ['cancelled','completed'].includes(session.status)
            || Date.now() >= new Date(session.scheduled_at).getTime() + Number(session.duration_minutes || 60)*60000;
        renderReplays(session);
        renderResources(session);
        renderDetails(session);
        selectTab(selectedTab);
    };
    async function refresh() {
        const button = dialog.querySelector('[data-refresh]');
        button.disabled = true;
        // Initial refresh replaces panel contents. Prevent actions against stale DOM/data.
        dialog.querySelectorAll('.session-manager-panel button').forEach(control => { control.disabled=true; });
        notice.textContent = 'Chargement de la séance…';
        await loadSessions();
        if (dialog.open) {
            notice.textContent = sessionsLoadError || recordingsLoadError || '';
            notice.dataset.type = notice.textContent ? 'error' : '';
        }
        button.disabled = false;
    }
    dialog.querySelector('[data-refresh]').onclick = refresh;
    window.openSessionManager = (id, trigger, remind = false) => {
        sessionId=id;opener=trigger;selectedTab='replays';notice.textContent='';
        remindButton.hidden=true;dialog.querySelector('.session-reminder')?.remove();
        dialog.showModal();
        document.documentElement.classList.add('session-manager-open');
        window.refreshSessionManager();
        dialog.querySelector('.session-manager-close').focus();
        void refresh().then(() => { if (remind && dialog.open && sessionId === id && !remindButton.hidden) openReminder(); });
    };
})();
