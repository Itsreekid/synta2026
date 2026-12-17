/* Campaign discovery UI. Scores, ownership and reservations are always server-authoritative. */
document.addEventListener('DOMContentLoaded',()=>{
    const config=window.__SESSION__;
    if(!config)return;
    const $=id=>document.getElementById(id),slug=config.slug,path='/session/'+slug;
    const panels=['start-panel','identity-panel','quiz-panel','result-panel'];
    let meta,mode='guest',attempt,questions=[],answers={
    }
    ,orders={
    }
    ,index=0,busy=false,verified=false,deferredEmail=false,deferredRegistrationReady=false;
    const classNames={
        '1ere':'1ère année','2eme':'2ème année','3eme':'3ème année',bac:'Baccalauréat',other:'Autre'
    }
    ;
    const date=value=>new Intl.DateTimeFormat('fr-FR',{
        dateStyle:'full',timeStyle:'short',timeZone:'Africa/Tunis'
    }
    ).format(new Date(value));
    const notice=(id,text)=>{
        const node=$(id);
        node.textContent=text||'';
        node.hidden=!text;
    }
    ;
    const show=id=>{
        document.querySelector('.campaign-shell').classList.toggle('is-playing',id!=='start-panel');
        panels.forEach(name=>$(name).hidden=name!==id);
        $('experience').scrollIntoView({
            block:'nearest',behavior:'smooth'
        }
        );
    }
    ;
    async function request(url,body){
        const response=await fetch('/api/session'+url,{
            credentials:'include',cache:'no-store',...(body&&{
                method:'POST',headers:{
                    'Content-Type':'application/json'
                }
                ,body:JSON.stringify(body)
            }
            )
        }
        );
        const data=await response.json().catch(()=>null);
        if(!response.ok)throw Object.assign(new Error(data?.error||'Le serveur est momentanément indisponible. Réessaie.'),{
            status:response.status,data
        }
        );
        return data;
    }
    function key(){
        return 'synta-free-draft:'+(meta?.campaign?.id||slug)+':'+(attempt?.id||'verified');
    }
    function store(){
        try{
            sessionStorage.setItem(key(),JSON.stringify({
                answers,index,orders,savedAt:Date.now()
            }
            ));
        }
        catch{
        }
    }
    function restore(){
        try{
            // Campaign UUID survives renames. Recover older slug-keyed drafts only
            // for this exact server-issued attempt, never another campaign's quiz.
            const oldKey=attempt?.id?Object.keys(sessionStorage).find(name=>name.startsWith('synta-free-draft:')&&name.endsWith(':'+attempt.id)):null;
            const data=JSON.parse(sessionStorage.getItem(key())||(oldKey&&sessionStorage.getItem(oldKey))||(!attempt?.id&&sessionStorage.getItem('synta-free-draft:'+slug+':verified'))||'null');
            if(data&&Date.now()-data.savedAt<48*3600000){
                const ids=new Set(questions.map(q=>q.id));
                answers=Object.fromEntries(Object.entries(data.answers||{
                }
                ).filter(([id])=>ids.has(id)));
                orders=data.orders||{
                }
                ;
                index=Math.min(Math.max(Number(data.index)||0,0),Math.max(0,questions.length-1));
            }
        }
        catch{
        }
    }
    function currentOccurrence(){
        return meta?.session?.id||null;
    }
    function sessionSummary(session){
        return session?session.title+' · '+date(session.scheduled_at)+' · '+session.duration_minutes+' min':'La prochaine séance sera annoncée bientôt.';
    }
    function prepareIdentity(){
        if(config.member)return;
        show('identity-panel');
        $('skip-email-confirmation').hidden=!meta.funnel||verified||!attempt?.submitted;
        $('identity-title').textContent=meta.session?'Dernière étape : réserve ta place gratuite !':'Dernière étape : enregistre ton résultat';
        $('identity-description').textContent=meta.session?'Ton défi est terminé. Crée ton compte pour enregistrer ton résultat et rejoindre ta séance gratuite.':'Ton défi est terminé. Crée ton compte pour garder ton résultat. La prochaine séance sera annoncée bientôt.';
        const groups=meta.campaign.target_groups;
        const c=groups ? {title:meta.campaign.title} : meta.campaign;
        if(groups){
            const year=$('profile-class'), branch=$('profile-branch');
            for(const option of year.options) option.disabled=option.hidden=!!option.value&&!groups.some(g=>g.class===option.value);
            year.onchange=()=>{
                const group=groups.find(g=>g.class===year.value);
                branch.disabled=!group;
                for(const option of branch.options) option.disabled=option.hidden=!!(option.value && group?.branches.length && !group.branches.includes(option.value));
                if(!group || branch.selectedOptions[0]?.disabled) branch.value='';
                if(group?.branches.length===1) branch.value=group.branches[0];
            };
            year.onchange();
        }
        const fixed=[];
        for(const [id,value]of [['profile-class',c.target_class],['profile-branch',c.target_branch]]){
            if(value){
                $(id).value=value;
                $(id).disabled=true;
                $(id).closest('label').hidden=true;
                fixed.push($(id).selectedOptions[0].textContent);
            }
        }
        $('campaign-profile-info').textContent='Parcours de la séance : '+fixed.join(' · ');
        $('campaign-profile-info').hidden=!fixed.length;
        if(c.target_branches?.length){
            [...$('profile-branch').options].forEach(option=>{option.hidden=Boolean(option.value&&!c.target_branches.includes(option.value));option.disabled=option.hidden;});
        }
        $('identity-summary').textContent=(attempt?.submitted?attempt.score+' / '+attempt.total+' · '+$('success-tier-name').textContent+' — ':'')+c.title+' · '+(meta.session?date(meta.session.scheduled_at):'La prochaine séance sera annoncée bientôt.');
        $('full_name').focus();
    }
    function present(result){
        attempt=mode==='guest'?{
            ...attempt,...result
        }
        :attempt;
        show('result-panel');
        const total=Number(result.total||result.quiz_total)||0,score=Number(result.score)||0;
        const level=result.level||(result.tier==='elite'?'advanced':result.tier==='challenger'?'intermediate':'beginner');
        const levels={
            beginner:['Débutant','Tu as posé les premières bases. Chaque exercice compte.','Commence par les notions essentielles et essaie les leçons en aperçu gratuit.'],intermediate:['Intermédiaire','Tu as déjà des acquis sur lesquels construire.','Consolide les notions moins familières avec des exemples et des exercices.'],advanced:['Avancé','De bons repères sur ce défi. Continue à approfondir.','Mets tes acquis en pratique et prépare tes questions pour la séance.']
        }
        ;
        const info=levels[level]||levels.beginner;
        $('success-tier-name').textContent=info[0];
        $('success-score').textContent=score+' / '+total;
        $('result-percent').textContent=total?(result.percentage??Math.round(score*1000/total)/10)+' %':'';
        $('result-message').textContent=info[1];
        $('result-recommendation').textContent=info[2];
        $('result-session-summary').textContent=sessionSummary(meta.session);
        $('save-result').textContent=config.member?'Enregistrer et réserver ma séance gratuite':verified?'Créer mon compte et réserver':'Enregistrer mon résultat et réserver ma séance gratuite';
        if(!meta.session)$('save-result').textContent=verified?'Créer mon compte':'Enregistrer mon résultat';
        $('save-result').hidden=config.preview;
        $('retry-challenge').hidden=verified;
        notice('reservation-confirmation','');
    }
    async function start(restart=false){
        if(busy)return;
        busy=true;
        $('challenge-start').disabled=true;
        notice('experience-error','');
        try{
            if(config.preview)throw new Error('Utilise un compte étudiant pour participer.');
            if(meta.funnel){
                mode='guest';
                const data=await request('/guest/start',{
                    slug,restart
                }
                );
                attempt=data.attempt;
                questions=data.questions;
                if(attempt.submitted){
                    present(attempt);
                    if(config.member)await confirmMemberReservation();
                    return;
                }
            }
            else if(config.member){
                mode='member';
                questions=(await request('/questions?slug='+encodeURIComponent(slug))).questions;
            }
            else if(verified){
                mode='verified';
                questions=(await request('/questions?slug='+encodeURIComponent(slug))).questions;
            }
            else{
                throw new Error('Le défi invité sera disponible prochainement.');
                return;
            }
            if(!questions.length)throw new Error('Le défi est en préparation. Reviens bientôt.');
            answers={
            }
            ;
            orders={
            }
            ;
            index=0;
            restore();
            show('quiz-panel');
            render();
        }
        catch(error){
            notice('experience-error',error.message);
        }
        finally{
            busy=false;
            $('challenge-start').disabled=false;
        }
    }
    function answered(q){
        return answers[q.id]!==undefined&&(!Array.isArray(answers[q.id])||answers[q.id].length===q.options?.length);
    }
    function render(){
        const q=questions[index],mount=$('question-container');
        mount.replaceChildren();
        notice('quiz-error','');
        $('quiz-progress-text').textContent='Question '+(index+1)+' sur '+questions.length;
        const percentage=index/questions.length*100;
        $('quiz-progress-bar').style.width=percentage+'%';
        document.querySelector('.progress-track').setAttribute('aria-valuenow',String(Math.round(percentage)));
        const title=document.createElement('h2');
        title.className='question-text';
        title.dir='auto';
        title.textContent=q.text;
        mount.append(title);
        if(!Array.isArray(q.options)||!q.options.length){
            notice('quiz-error','Cette question est en préparation. Contacte Synta Academy.');
            return;
        }
        const options=q.options.map(value=>({
            id:typeof value==='object'&&value!==null?value.id:value,label:typeof value==='object'&&value!==null?value.label:value
        }
        ));
        if(q.type==='drag_drop'){
            const hint=document.createElement('p');
            hint.className='hint';
            hint.textContent='Place les éléments dans le bon ordre. Glisse-les ou utilise les flèches Monter et Descendre.';
            mount.append(hint);
            if(!orders[q.id])orders[q.id]=options.map(o=>o.id).sort(()=>Math.random()-.5);
            if(Array.isArray(answers[q.id]))orders[q.id]=answers[q.id].slice();
            const list=document.createElement('ol');
            list.className='order-list';
            let dragging=null;
            const move=(from,to)=>{
                const values=orders[q.id];
                if(to<0||to>=values.length)return;
                values.splice(to,0,...values.splice(from,1));
                answers[q.id]=values.slice();
                store();
                render();
                const rows=$('question-container').querySelectorAll('.order-row');
                rows[to]?.querySelector('button')?.focus();
            }
            ;
            orders[q.id].forEach((id,i)=>{
                const row=document.createElement('li');
                row.className='order-row';
                row.draggable=true;
                const text=document.createElement('span');
                text.dir='auto';
                text.textContent=(i+1)+'. '+(options.find(o=>o.id===id)?.label||id);
                row.append(text);
                for(const [delta,symbol,label]of [[-1,'↑','Monter'],[1,'↓','Descendre']]){
                    const button=document.createElement('button');
                    button.type='button';
                    button.textContent=symbol;
                    button.setAttribute('aria-label',label+' l’élément '+(i+1));
                    button.disabled=i+delta<0||i+delta>=options.length;
                    button.onclick=()=>move(i,i+delta);
                    button.onkeydown=event=>{
                        if(['ArrowUp','ArrowDown'].includes(event.key)){
                            event.preventDefault();
                            move(i,i+(event.key==='ArrowUp'?-1:1));
                        }
                    }
                    ;
                    row.append(button);
                }
                row.ondragstart=event=>{
                    dragging=i;
                    event.dataTransfer.setData('text/plain',String(i));
                }
                ;
                row.ondragover=event=>event.preventDefault();
                row.ondrop=event=>{
                    event.preventDefault();
                    if(dragging!==null)move(dragging,i);
                }
                ;
                list.append(row);
            }
            );
            mount.append(list);
            const confirm=document.createElement('button');
            confirm.className='button secondary';
            confirm.type='button';
            confirm.textContent='Valider cet ordre';
            confirm.onclick=()=>{
                answers[q.id]=orders[q.id].slice();
                store();
                navigation();
            }
            ;
            mount.append(confirm);
        }
        else{
            options.forEach(option=>{
                const label=document.createElement('label');
                label.className='option-card';
                const input=document.createElement('input');
                input.type='radio';
                input.name='answer';
                input.checked=answers[q.id]===option.id;
                input.onchange=()=>{
                    answers[q.id]=option.id;
                    store();
                    navigation();
                }
                ;
                const text=document.createElement('span');
                text.dir='auto';
                text.textContent=option.label;
                label.append(input,text);
                mount.append(label);
            }
            );
        }
        navigation();
        mount.focus({
            preventScroll:true
        }
        );
        store();
    }
    function navigation(){
        const last=index===questions.length-1;
        $('btn-prev').hidden=index===0;
        $('btn-next').hidden=last;
        $('btn-submit').hidden=!last;
        $('btn-next').disabled=!answered(questions[index]);
        $('btn-submit').disabled=!questions.every(answered);
    }
    $('btn-prev').onclick=()=>{
        if(index>0){
            index--;
            render();
        }
    }
    ;
    $('btn-next').onclick=()=>{
        if(index<questions.length-1){
            index++;
            render();
        }
    }
    ;
    $('btn-submit').onclick=async()=>{
        if(busy)return;
        busy=true;
        $('btn-submit').disabled=true;
        notice('quiz-error','');
        try{
            let data;
            if(mode==='guest'){
                data=await request('/guest/submit',{
                    slug,answers
                }
                );
                present(data.attempt);
                if(config.member)await confirmMemberReservation();
            }
            else{
                data=await request(mode==='member'?'/member/submit':'/submit',{
                    slug,answers,track:$('profile-class').value,branch:$('profile-branch').value
                }
                );
                present(data.participant||data);
            }
            try{
                sessionStorage.removeItem(key());
            }
            catch{
            }
        }
        catch(error){
            if(error.status===409&&error.data?.participant)present(error.data.participant);
            else notice('quiz-error',error.message);
        }
        finally{
            busy=false;
            $('btn-submit').disabled=false;
        }
    }
    ;
    $('challenge-start').onclick=()=>start();
    $('retry-challenge').onclick=()=>{
        try{
            sessionStorage.removeItem(key());
        }
        catch{
        }
        start(true);
    }
    ;
    $('save-result').onclick=async()=>{
        if(verified){
            deferredEmail=false;
            $('password-verification-state').textContent='E-mail confirmé';
            $('password-modal').showModal();
            return;
        }
        if(!config.member){
            prepareIdentity();
            return;
        }
        return confirmMemberReservation();
    };
    async function confirmMemberReservation(){
        busy=true;
        $('save-result').disabled=true;
        try{
            let data;
            if(meta.funnel)data=await request(attempt?.fromAccount?'/member/reserve':'/guest/claim',{
                slug,occurrenceId:currentOccurrence()
            }
            );
            else data={
                reserved:false
            }
            ;
            notice('reservation-confirmation',data.reserved?'Ta séance est réservée : '+date(data.session.scheduled_at)+'. Retrouve-la dans ton calendrier.':data.message||'Ton résultat est enregistré. La prochaine date sera annoncée dans ton espace.');
            $('member-session-link').hidden=false;
            $('confirmed-calendar').hidden=!data.reserved;
            if(data.reserved){
                $('result-session-summary').textContent=sessionSummary(data.session);
                $('reservation-confirmation').textContent='Ta place est réservée ! 🎉 '+data.session.title+' · '+date(data.session.scheduled_at);
                $('public-session-note').textContent='Ta place est réservée pour cette séance.';
            }
            $('save-result').hidden=true;
            await loadBooking();
        }
        catch(error){
            notice('experience-error','Ton résultat s’affiche ci-dessus mais n’a pas été enregistré : '+error.message);
        }
        finally{
            busy=false;
            $('save-result').disabled=false;
        }
    }
    $('identity-form').onsubmit=async event=>{
        event.preventDefault();
        if(verified){
            mode='verified';
            questions=(await request('/questions?slug='+encodeURIComponent(slug))).questions;
            show('quiz-panel');
            render();
            return;
        }
        if(!attempt?.submitted){notice('identity-error','Termine le défi avant de créer ton compte.');return;}
        const button=$('identity-submit');
        if(button.disabled)return;
        button.disabled=true;
        deferredRegistrationReady=false;
        notice('identity-error','');
        $('identity-notice').hidden=true;
        $('skip-email-confirmation').hidden=true;
        try{
            await request('/register',{
                slug,full_name:$('full_name').value.trim(),email:$('email').value.trim(),phone:$('phone').value.trim(),track:$('profile-class').value,branch:$('profile-branch').value,occurrenceId:currentOccurrence()
            }
            );
            notice('identity-notice-message','Si cette adresse peut être utilisée, un lien de confirmation vient d’être envoyé. Ton résultat reste enregistré. Tu as déjà un compte ? Connecte-toi avec cette adresse.');
            $('identity-notice').hidden=false;
            $('identity-notice').focus({preventScroll:true});
            $('identity-notice').scrollIntoView({block:'nearest',behavior:'smooth'});
            $('skip-email-confirmation').hidden=!meta.funnel;
            deferredRegistrationReady=true;
        }
        catch(error){
            notice('identity-error',error.message);
        }
        finally{
            button.disabled=false;
        }
    }
    ;
    $('close-password').onclick=()=>$('password-modal').close();
    $('identity-form').addEventListener('input',()=>{deferredRegistrationReady=false;});
    $('skip-email-confirmation').onclick=async()=>{
        if(!$('identity-form').reportValidity())return;
        if(!deferredRegistrationReady){
            await $('identity-form').onsubmit({preventDefault(){}});
            if(!deferredRegistrationReady)return;
        }
        deferredEmail=true;
        $('password-verification-state').textContent='E-mail à confirmer plus tard';
        notice('modal-error','');
        $('password-modal').showModal();
    };
    $('password-form').onsubmit=async event=>{
        event.preventDefault();
        const button=$('btn-confirm-password');
        if(button.disabled)return;
        if($('modal-password').value!==$('modal-password-confirm').value){
            notice('modal-error','Les deux mots de passe doivent être identiques.');
            return;
        }
        button.disabled=true;
        try{
            const saved=await request(deferredEmail?'/guest/activate':'/set-password',{password:$('modal-password').value,...(deferredEmail?{slug}:{})});
            $('password-modal').close();
            show('result-panel');
            notice('reservation-confirmation',saved.reserved?'Ta place est réservée ! 🎉 '+saved.session.title+' · '+date(saved.session.scheduled_at):'Ton compte et ton résultat sont enregistrés. La prochaine séance sera annoncée bientôt.');
            $('save-result').hidden=true;$('member-session-link').hidden=false;
            $('confirmed-calendar').hidden=!saved.reserved;
            if(saved.reserved)$('result-session-summary').textContent=sessionSummary(saved.session);
            if(saved.emailVerified===false)$('reservation-confirmation').textContent+=' Tu pourras confirmer ton e-mail plus tard depuis ton profil.';
            setTimeout(()=>window.location.assign('/dashboard'),6000);
        }
        catch(error){
            notice('modal-error',error.message);
        }
        finally{
            button.disabled=false;
        }
    }
    ;
    // ---- Simple reservation (2026-12-08): the account books directly; the quiz is optional. ----
    const reserveAsked=new URLSearchParams(location.search).get('reserver')==='1';
    let booking=null,bookingTimer=null,autoBooked=false;
    const shortDate=value=>{const text=new Intl.DateTimeFormat('fr-FR',{weekday:'long',day:'numeric',month:'long',hour:'2-digit',minute:'2-digit',timeZone:'Africa/Tunis'}).format(new Date(value));return text.charAt(0).toUpperCase()+text.slice(1);};
    function action(label,href,kind){const a=document.createElement('a');a.className='button '+kind;a.href=href;a.textContent=label;return a;}
    function bookingView(status,actions=[],hint=''){
        $('booking-status').textContent=status;
        $('booking-actions').replaceChildren(...actions);
        $('public-session-note').textContent=hint;
        $('booking').classList.toggle('is-reserved',Boolean(booking?.reserved));
    }
    function showSession(session){
        if(!session){
            $('upcoming-date').textContent='Bientôt annoncée';
            $('public-session-duration').textContent='—';
            return;
        }
        $('upcoming-date').textContent=shortDate(session.scheduled_at);
        $('public-session-duration').textContent=session.duration_minutes+' min';
    }
    function renderBooking(){
        clearTimeout(bookingTimer);
        notice('booking-error','');
        if(config.preview){bookingView('Aperçu administrateur : les comptes administrateurs ne réservent pas de place.');return;}
        if(!config.member){
            if(meta.session){
                const next='?next='+encodeURIComponent(path+'?reserver=1');
                bookingView('Les places se réservent avec ton compte Synta Academy.',[
                    action('Réserver ma place gratuite','/register'+next,'primary'),
                    action('J’ai déjà un compte','/login'+next,'ghost')
                ],'Inscription gratuite, sans paiement. Ta place apparaît ensuite dans ton calendrier.');
            }else bookingView('La date sera annoncée ici très bientôt.',[action('Créer mon compte gratuit','/register?next='+encodeURIComponent(path),'ghost')]);
            return;
        }
        if(!booking)return;
        const session=booking.session;
        showSession(session);
        if(booking.reserved&&session){
            // Return from registration, login or profile completion, including an existing reservation.
            if(reserveAsked && session.id){
                location.replace('/dashboard?reservedSession='+encodeURIComponent(session.id));
                return;
            }
            const start=Date.parse(session.scheduled_at),end=start+Number(session.duration_minutes||60)*60000,now=Date.now();
            const calendar=action('Voir dans mon calendrier',session.calendar_link||'/app/calendar','ghost');
            if(now>=end){
                bookingView('Cette séance est terminée.',[calendar,action('Aller à mon espace','/dashboard','ghost')]);
            }else if(now>=start-5*60000){
                bookingTimer=setTimeout(renderBooking,end-now+100);
                bookingView('Ta séance est ouverte. Rejoins le live maintenant.',[action('Rejoindre la séance','/api/live/'+encodeURIComponent(session.id)+'/join','primary'),calendar]);
            }else{
                bookingView('Ta place est réservée.',[calendar,action('Aller à mon espace','/dashboard','ghost')],'Le bouton Rejoindre s’ouvre ici et dans ton calendrier 5 minutes avant le début.');
                if(now<start-5*60000)bookingTimer=setTimeout(renderBooking,Math.min(start-5*60000-now+500,2147483647));
            }
            return;
        }
        if(!booking.eligible){
            if(booking.reason==='profile_incomplete')bookingView('Complète ta classe et ta section pour réserver ta place.',[action('Compléter mon profil','/auth/complete-profile?next='+encodeURIComponent(path+'?reserver=1'),'primary')]);
            else if(booking.reason==='audience')bookingView('Cette séance gratuite est prévue pour une autre classe ou section. Ta classe n’est pas modifiée.',[action('Voir mes séances','/app/calendar','ghost')],'Les séances prévues pour ta classe apparaissent dans ton calendrier.');
            else bookingView(booking.message||'Cette séance est réservée aux comptes étudiants.');
            return;
        }
        if(!session){bookingView('La date sera annoncée ici très bientôt.',[action('Aller à mon espace','/dashboard','ghost')]);return;}
        const reserve=document.createElement('button');reserve.type='button';reserve.className='button primary';reserve.textContent='Réserver ma place gratuite';
        reserve.onclick=()=>book(reserve);
        bookingView('Une place t’attend. Réserve-la en un clic avec ton compte.',[reserve],'Aucun formulaire ni paiement.');
        if(reserveAsked&&!autoBooked){autoBooked=true;history.replaceState(null,'',path);book(reserve);}
    }
    async function loadBooking(){
        if(!config.member)return renderBooking();
        try{booking=await request('/member/booking?slug='+encodeURIComponent(slug));}
        catch(error){
            const retry=document.createElement('button');
            retry.type='button';
            retry.className='button primary';
            retry.textContent='Réessayer';
            retry.onclick=()=>{retry.disabled=true;void loadBooking();};
            $('booking-actions').replaceChildren(retry);
            notice('booking-error',error.message);
            return;
        }
        renderBooking();
    }
    async function book(button){
        if(button.disabled)return;
        button.disabled=true;button.textContent='Réservation…';
        notice('booking-error','');
        try{
            const data=await request('/member/book',{slug});
            if(!data.reserved){booking={...booking,session:null};renderBooking();return;}
            booking={...booking,reserved:true,session:data.session};
            renderBooking();
            $('booking-status').textContent=data.alreadyReserved?'Ta place était déjà réservée.':'C’est confirmé : ta place est réservée.';
            $('booking').focus?.({preventScroll:true});
        }catch(error){
            if(error.data?.reason){await loadBooking();}
            notice('booking-error',error.message);
            button.disabled=false;button.textContent='Réserver ma place gratuite';
        }
    }
    async function boot(){
        try{
            meta=await request('/campaign?slug='+encodeURIComponent(slug));
            $('challenge-count').textContent=meta.count?meta.count+' questions,':'';
            $('challenge-duration').textContent=meta.count?'environ '+meta.minutes+' minutes.':'';
            $('challenge-start').disabled=config.preview||meta.count===0;
            $('guest-note').textContent='';
            // The optional diagnostic is offered to signed-in students only; visitors book with a normal account.
            $('experience').hidden=!(config.member&&meta.funnel&&meta.count>0);
            showSession(meta.session);
            await loadBooking();
            const params=new URLSearchParams(location.hash.slice(1)),proof=params.get('placement');
            if(proof)history.replaceState(null,'',location.pathname+location.search);
            if(proof||(!config.member&&meta.hasPlacement)){
                try{
                    const data=await request(proof?'/verify':'/status',proof?{
                        token:proof
                    }
                    :null);
                    if(data.registration.slug&&data.registration.slug!==slug){
                        location.replace('/session/'+encodeURIComponent(data.registration.slug));
                        return;
                    }
                    verified=true;
                    mode='verified';
                    $('experience').hidden=false; // e-mail link from an earlier registration: finish it here
                    if(data.registration.completed){
                        present({
                            ...data.registration,total:data.registration.quiz_total
                        }
                        );
                    }
                    else{
                        prepareIdentity();
                        for(const id of ['full_name','email','phone']){
                            $(id).required=false;
                            $(id).closest('label').hidden=true;
                        }
                        $('identity-submit').textContent='Commencer le défi';
                    }
                    return;
                }
                catch(error){
                    if(proof)throw error;
                    if(![401,404].includes(error.status))throw error;
                }
            }
            if(!meta.funnel&&config.member){
                const data=await request('/member/status?slug='+encodeURIComponent(slug));
                if(data.participant)present(data.participant);
            }
            if(meta.funnel){
                try{
                    // The API sees the HttpOnly cookie at /api/session; page
                    // requests cannot, because its narrow path is intentional.
                    if(!meta.hasGuestAttempt)throw Object.assign(new Error('Aucune tentative à reprendre.'),{status:401});
                    const data=await request('/guest/status?slug='+encodeURIComponent(slug));
                    attempt=data.attempt;
                    questions=data.questions;
                    $('experience').hidden=false; // an earlier diagnostic attempt on this device
                    if(attempt.submitted){
                        present(attempt);
                        if(config.member){
                            await $('save-result').onclick();
                        }
                    }
                    else{
                        restore();
                        if(Object.keys(answers).length){
                            show('quiz-panel');
                            render();
                        }
                    }
                }
                catch(error){
                    if(error.status!==401)throw error;
                }
            }
        }
        catch(error){
            notice('booking-error',error.message);
        }
    }
    window.addEventListener('hashchange',()=>{
        if(new URLSearchParams(location.hash.slice(1)).has('placement'))void boot();
    });
    boot();
}
);
