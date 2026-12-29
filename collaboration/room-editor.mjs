import { EditorState, Transaction } from '@codemirror/state';
import { EditorView, keymap, lineNumbers } from '@codemirror/view';
import { defaultKeymap, indentWithTab } from '@codemirror/commands';
import { python } from '@codemirror/lang-python';
import { HighlightStyle, bracketMatching, indentUnit, syntaxHighlighting } from '@codemirror/language';
import { tags } from '@lezer/highlight';
import { HocuspocusProvider } from '@hocuspocus/provider';
import { IndexeddbPersistence } from 'y-indexeddb';
import { yCollab, yUndoManagerKeymap } from 'y-codemirror.next';
import * as Y from 'yjs';
import { checkpointBytes } from './checkpoint.mjs';
import { createRoomRunner } from './room-runner.mjs';

const $ = id => document.getElementById(id);
const encode = new TextEncoder();
const prefix = '/api/practice-ensemble';
const draftKey = 'synta:code-pratique:draft:python';
const status = (text, state='idle') => {
  const badge = $('cp-ensemble-status');
  badge.textContent = text;
  badge.title = text; // compact mobile shows an icon; the text stays the accessible status
  badge.dataset.state = state;
};
function feedback(text='', error=false) {
  const node = $('cp-session-feedback');
  node.textContent = text;
  node.hidden = !text;
  node.dataset.error = String(error);
}
const dialog = $('cp-ensemble-dialog');
const body = $('cp-ensemble-dialog-body');
const team = $('cp-participants');
const roomList = $('cp-room-list');
let room;
let opening = false;

async function api(path, method = 'GET', data) {
  const response = await fetch(prefix + path, {
    method, headers: data === undefined ? undefined : {'Content-Type':'application/json'},
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  const value = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(value.error || 'Action indisponible.'), {status: response.status});
  return value;
}
const roomPath = () => '/rooms/' + room.id;
const getCode = () => room?.text.toString() ?? '';
const fail = error => feedback(error.message,true);
const btn = (label, run, className = '') => {
  const el = document.createElement('button');
  el.type = 'button';
  el.textContent = label;
  el.className = className;
  el.addEventListener('click', async () => {
    el.disabled = true;
    try { await run(); }
    catch (error) {
      fail(error);
      if (dialog.open) {
        const notice = document.createElement('p');
        notice.setAttribute('role','alert');
        notice.textContent = error.message;
        body.querySelector('[role=alert]')?.remove();
        body.prepend(notice);
      }
    } finally { el.disabled = false; }
  });
  return el;
};
function avatar(person) {
  return window.SyntaAvatar?.create(person.avatar, {size:'sm'}) ?? document.createTextNode('');
}
function showDialog(title, kind='default') {
  dialog.dataset.kind = kind;
  $('cp-dialog-icon').className = kind === 'create' ? 'fas fa-code' : kind === 'invite' ? 'fas fa-user-plus' : kind === 'sessions' ? 'fas fa-layer-group' : 'fas fa-folder-open';
  $('cp-ensemble-dialog-title').textContent = title;
  body.replaceChildren();
  // Always a real modal (top layer, centred by CSS, inert background). A dialog left open non-modally is reopened.
  if (dialog.open && !dialog.matches(':modal')) dialog.close();
  if (!dialog.open) {
    dialogReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (dialog.showModal) dialog.showModal(); else dialog.setAttribute('open','');
    document.documentElement.classList.add('cp-dialog-open');
  }
  queueMicrotask(()=>{ if (dialog.open) (body.querySelector('input,select,textarea,button') ?? $('cp-close-dialog')).focus({preventScroll:true}); });
}
let dialogReturnFocus = null;
function closeDialog() {
  if (dialog.close) dialog.close();
  else dialog.removeAttribute('open');
}
// Escape (native « cancel »), the close button and programmatic closes all restore the page state.
dialog.addEventListener('close',()=>{
  document.documentElement.classList.remove('cp-dialog-open');
  if (dialogReturnFocus?.isConnected) dialogReturnFocus.focus({preventScroll:true});
  dialogReturnFocus = null;
});
// A click on the backdrop closes the dialog (clicks inside it land on its children).
dialog.addEventListener('click',event=>{ if (event.target === dialog) closeDialog(); });
$('cp-close-dialog').onclick = closeDialog;
function searchLabel(profile) {
  if (!profile.presence?.approximate) return '';
  return profile.presence.state === 'recent' ? 'Activité récente (approximative)' : 'Actif dans les dernières 24 h (approximatif)';
}

const runner = createRoomRunner({
  runButton:$('run-btn'), stopButtons:[$('cp-stop-room-run'),$('cp-stop-console-run')],
  write:(text,error=false) => {
    const node = document.createElement('span');
    node.className = error ? 'console-error' : 'console-output';
    node.textContent = text;
    $('py-console').append(node);
    $('py-console').scrollTop = $('py-console').scrollHeight;
  },
  clear:() => $('py-console').replaceChildren(),
  variables:data => window.renderPyodideVariables?.(data),
});
window.practiceEnsemble = {
  getCode,
  replace(value) {
    if (room?.view && encode.encode(value).length <= 65536) {
      room.view.dispatch({changes:{from:0,to:room.view.state.doc.length,insert:value}});
    }
  },
  run() { if (room?.info && getCode().trim()) runner.run(room.runner, getCode()); window.showPythonResultOnMobile?.(); },
};
function selectTeam(show) {
  team.hidden = !show;
  $('py-visualizer').hidden = show;
  $('cp-team-tab').setAttribute('aria-selected',String(show));
  $('cp-vars-tab').setAttribute('aria-selected',String(!show));
}
$('cp-team-tab').onclick=()=>selectTeam(true);
$('cp-vars-tab').onclick=()=>selectTeam(false);
const mobileVars = document.querySelector('.mobile-workspace-tabs [data-pane=visualizer]');
mobileVars.insertAdjacentElement('afterend', btn('Équipe', () => {
  window.switchMobilePane('visualizer',mobileVars.nextElementSibling);
  selectTeam(true);
}, 'mobile-tab-btn'));
const mobileTeam = mobileVars.nextElementSibling;
const teamIcon = document.createElement('i');
teamIcon.className = 'fas fa-users';
teamIcon.setAttribute('aria-hidden','true');
mobileTeam.replaceChildren(teamIcon);
mobileTeam.setAttribute('aria-label','Équipe');
mobileTeam.setAttribute('title','Équipe');
mobileTeam.setAttribute('role','tab');
mobileTeam.setAttribute('aria-selected','false');
mobileTeam.dataset.pane='visualizer';
mobileVars.nextElementSibling.dataset.modes='python';
mobileVars.addEventListener('click',()=>selectTeam(false));
$('run-btn').disabled = true;
selectTeam(true);


let ownsSession = false;
let renderedTeam = '';

function makeRoster(info) {
  const roster = document.createElement('span');
  roster.className = 'cp-mini-roster';
  for (const member of info.members) {
    const face = document.createElement('span');
    face.title = member.name;
    face.append(avatar(member));
    roster.append(face);
  }
  const count = document.createElement('strong');
  count.textContent = info.count + '/' + info.capacity;
  count.setAttribute('aria-label', info.count+' participants sur '+info.capacity);
  roster.append(count);
  return roster;
}
function actionMenu(label, item) {
  const menu = document.createElement('details');
  menu.className = 'cp-action-menu cp-member-menu';
  const trigger = document.createElement('summary');
  trigger.setAttribute('aria-label',label);
  trigger.title = label;
  const icon = document.createElement('i');
  icon.className = 'fas fa-ellipsis-h';
  icon.setAttribute('aria-hidden','true');
  trigger.append(icon);
  const options = document.createElement('div');
  options.className = 'cp-menu-items';
  options.append(item);
  menu.append(trigger,options);
  return menu;
}
async function exitSession(action) {
  const current = room;
  if (!current) return;
  const close = action === 'close';
  const owner = current.info.self.owner;
  const warning = close ? 'Fermer la session pour toute l’équipe ?' :
    owner ? 'Quitter l’éditeur ? La session restera ouverte pour tes camarades.' : 'Quitter cette session ?';
  if (!confirm(warning)) return;
  if (close || !owner) await api('/rooms/'+current.id+'/'+action,'POST');
  if (room === current) leave(close || !owner);
  history.replaceState(null,'','/app/code-pratique?ensemble=1');
  status(close ? 'Session fermée' : 'Session quittée');
  await loadRooms();
}
function refreshTeam() {
  const info = room?.info;
  $('cp-create-session').hidden = ownsSession || Boolean(info);
  $('cp-invite-session').hidden = !info?.self.owner;
  $('cp-session-menu').hidden = !info;
  $('cp-ensemble').classList.toggle('cp-in-room', Boolean(info));
  $('cp-private-label').hidden = !info;
  const roster = $('cp-session-roster');
  roster.hidden = !info;
  $('cp-session-name').textContent = info ? roomList.selectedOptions[0]?.textContent || 'Session Ensemble' : 'Sessions privées';
  const active = new Set();
  if (room?.online && room.provider) {
    for (const state of room.provider.awareness.getStates().values()) if (state.user?.id) active.add(state.user.id);
  }
  const key = JSON.stringify([room?.id,info,[...active].sort()]);
  if (key === renderedTeam) return;
  renderedTeam = key;
  if (!info) {
    $('cp-session-menu').open = false;
    roster.replaceChildren();
    team.textContent = 'Ouvre une session pour retrouver ton équipe.';
    return;
  }
  roster.replaceChildren(makeRoster(info));
  const menuItems = $('cp-session-menu-items');
  menuItems.replaceChildren(
    btn('Changer de session…',()=>{$('cp-session-menu').open=false;sessionsDialog();},'cp-menu-mobile'),
    btn('Mes copies enregistrées',()=>{$('cp-session-menu').open=false;$('cp-open-copies').click();},'cp-menu-mobile'),
    btn('Enregistrer une copie personnelle',async()=>{
      if (!confirm('Créer une copie personnelle du code affiché ?')) return;
      await api(roomPath()+'/copies/'+crypto.randomUUID(),'PUT',{source:getCode()});
      $('cp-session-menu').open = false;
      feedback('Copie personnelle enregistrée.');
    }),
    btn('Quitter la session',()=>exitSession('leave'))
  );
  if (info.self.owner) menuItems.append(btn('Fermer la session',()=>exitSession('close'),'cp-danger'));
  const title = document.createElement('p');
  title.className = 'cp-team-capacity';
  title.textContent = info.count + ' / ' + info.capacity + ' participants';
  const list = document.createElement('ul');
  list.className = 'cp-team-list';
  for (const member of info.members) {
    const item = document.createElement('li');
    const description = document.createElement('span');
    description.className = 'cp-member-meta';
    const name = document.createElement('strong');
    name.textContent = member.name;
    const state = document.createElement('small');
    state.dataset.online = String(active.has(member.id));
    state.textContent = (member.owner ? 'Responsable · ' : '') + (active.has(member.id) ? 'Connecté' : 'Déconnecté');
    description.append(name,state);
    item.style.setProperty('--member-color',member.color);
    item.append(avatar(member),description);
    if (info.self.owner && !member.owner) item.append(actionMenu('Actions pour '+member.name,btn('Retirer de la session',async()=>{
      if (!confirm('Retirer ce camarade de la session ?')) return;
      await api(roomPath()+'/remove','POST',{studentId:member.id});
      await loadTeam(room);
    },'cp-danger')));
    list.append(item);
  }
  team.replaceChildren(title,list);
  if (info.self.owner && info.count < info.capacity) {
    team.append(btn('Inviter',inviteDialog,'cp-team-action'));
  }
}
$('cp-invite-session').onclick = ()=>void inviteDialog().catch(fail);
document.addEventListener('click',event=>{
  for (const menu of document.querySelectorAll('.cp-action-menu[open]')) {
    if (!menu.contains(event.target)) menu.open = false;
  }
});
document.addEventListener('keydown',event=>{
  if(event.key !== 'Escape') return;
  const menu = event.target.closest?.('.cp-action-menu[open]');
  if(menu){menu.open=false;menu.querySelector('summary').focus();}
});
async function loadTeam(current) {
  try {
    const info = await api('/rooms/'+current.id);
    if (room === current) {current.info = info; refreshTeam();}
  } catch (error) {
    if (room === current && [401,403,404].includes(error.status)) {
      leave(true);
      status('Accès retiré');
    }
  }
}
function leave(clear = false) {
  if (!room) return;
  const current = room;
  room = null;
  clearInterval(current.timer);
  current.view?.destroy();
  current.provider?.destroy();
  current.undo?.destroy();
  if (current.recovery) void (clear?current.recovery.clearData():current.recovery.destroy()).catch(()=>{});
  current.doc.destroy();
  runner.dispose();
  $('run-btn').disabled = true;
  $('cp-ensemble-recovery').hidden = false;
  roomList.value = '';
  refreshTeam();
}
const style = HighlightStyle.define([
  {tag:[tags.keyword,tags.standard(tags.name),tags.definition(tags.variableName)],color:'var(--cp-cyan)'},
  {tag:[tags.number,tags.string,tags.bool],color:'#ffba7a'},
  {tag:tags.comment,color:'var(--cp-muted)'},
  {tag:tags.operator,color:'var(--cp-text)'},
]);
function mark(current) {
  if (room !== current) return;
  if (!navigator.onLine) status('Hors connexion','offline');
  else if (!current.online) status(current.connectedOnce?'Reconnexion en cours…':'Connexion en cours…','loading');
  else if (current.persistence==='saved') status('Tout est enregistré','saved');
  else if (current.persistence==='unsaved') status('Modifications non enregistrées','unsaved');
  else status('Enregistrement en cours…','loading');
}
const updateConnectivity = ()=>{if(room) mark(room);};
addEventListener('offline',updateConnectivity);
addEventListener('online',updateConnectivity);
const hash = async doc => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',checkpointBytes(doc))),
  b=>b.toString(16).padStart(2,'0')).join('');
async function join(id) {
  if (!id || room?.id === id || opening) return;
  opening = true;
  try {
    const info = await api('/rooms/'+id);
    let first = await api('/rooms/'+id+'/credential','POST');
    const grant = first;
    leave();
    feedback();
    const doc = new Y.Doc();
    const current = {id,info,doc,text:doc.getText('python'),runner:grant.runner,online:false,persistence:'saving',version:0};
    room = current;
    if ($('cp-keep-recovery').checked) {
      current.recovery = new IndexeddbPersistence('synta:ensemble:'+info.self.id+':'+id,doc);
      await current.recovery.whenSynced;
      if (Y.encodeStateAsUpdate(doc).byteLength > 256*1024) {
        leave(true);
        throw new Error('Copie locale trop volumineuse.');
      }
    }
    const provider = new HocuspocusProvider({
      url:grant.url,name:grant.document,document:doc,
      token:async () => {
        if (first) { const grant = first; first=null; return grant.token; }
        try {return (await api('/rooms/'+id+'/credential','POST')).token;}
        catch(error) {
          if (room===current && [401,403,404].includes(error.status)) {
            queueMicrotask(()=>{ if(room===current){leave(true);status('Accès retiré');} });
          }
          return '';
        }
      },
      onAuthenticated(){if(current.authRetries)provider.startSync();current.online=true;current.connectedOnce=true;current.authRetries=0;mark(current);refreshTeam();},
      // The relay refuses a second seat for the same student while the previous socket of that student is still
      // being released (e.g. leave and rejoin in quick succession). Retry with a fresh credential, bounded.
      onAuthenticationFailed(){
        if (room!==current) return;
        current.authRetries=(current.authRetries||0)+1;
        if (current.authRetries>6) {status('Connexion refusée. Réessaie dans un instant.','offline');return;}
        setTimeout(()=>{ if(room===current && !current.online) void provider.sendToken(); },300*current.authRetries);
      },
      onClose(){current.online=false;if(current.persistence==='saved')current.persistence='saving';mark(current);refreshTeam();},
      onSynced({state}){if(state)provider.sendStateless('checkpoint');},
      async onStateless({payload}){
        if (room!==current || !current.online) return;
        if (payload==='unsaved') {current.persistence='unsaved';mark(current);return;}
        if (!/^saved:[a-f0-9]{64}$/.test(payload)) return;
        const version=current.version;
        const expected=await hash(doc);
        if(room===current && current.online && version===current.version && payload==='saved:'+expected) {current.persistence='saved';mark(current);}
      },
    });
    current.provider = provider;
    provider.setAwarenessField('user',{id:info.self.id,name:info.self.name,avatar:info.self.avatar,color:info.self.color,colorLight:info.self.color+'33'});
    provider.awareness.on('change',refreshTeam);
    current.undo = new Y.UndoManager(current.text);
    current.view = new EditorView({
      parent:$('cp-room-editor'),
      state:EditorState.create({doc:current.text.toString(),extensions:[
        lineNumbers(),EditorView.lineWrapping,python(),indentUnit.of('    '),bracketMatching(),syntaxHighlighting(style),
        keymap.of([{key:'Ctrl-Enter',run:()=>{window.runPython();return true;}},...yUndoManagerKeymap,indentWithTab,...defaultKeymap]),
        EditorState.changeFilter.of(change=>!change.docChanged || change.annotation(Transaction.remote) ||
          (encode.encode(change.newDoc.toString()).length<=65536 && Y.encodeStateAsUpdate(doc).byteLength<=240*1024)),
        yCollab(current.text,provider.awareness,{undoManager:current.undo}),
      ]}),
    });
    doc.on('update',()=>{current.version++;if(current.persistence==='saved')current.persistence='saving';mark(current);});
    current.timer=setInterval(()=>{
      if (current.online && current.persistence!=='saved')provider.sendStateless('checkpoint');
      void loadTeam(current);
    },3000);
    $('run-btn').disabled = false;
    $('cp-ensemble-recovery').hidden=true;
    if (![...roomList.options].some(option=>option.value===id))roomList.add(new Option('Salle actuelle',id));
    roomList.value=id;
    history.replaceState(null,'','/app/code-pratique?ensemble=1&room='+id);
    mark(current);
    refreshTeam();
  } catch(error) {
    if (room?.id===id && !room.view) leave();
    throw error;
  } finally {opening=false;}
}
// Session switcher used by the compact mobile toolbar (the desktop toolbar keeps the native selector).
function sessionsDialog() {
  showDialog('Changer de session','sessions');
  const options=[...roomList.options].filter(option=>option.value);
  if(!options.length){body.textContent='Aucune autre session ouverte.';return;}
  const list=document.createElement('div');
  list.className='cp-session-choices';
  for(const option of options){
    const choice=btn(option.textContent,async()=>{closeDialog();roomList.value=option.value;await join(option.value);},option.value===room?.id?'cp-current-choice':'');
    if(option.value===room?.id){choice.disabled=true;choice.setAttribute('aria-current','true');}
    list.append(choice);
  }
  body.append(list);
}
async function loadRooms() {
  const rooms = await api('/rooms');
  roomList.replaceChildren(new Option('Mes sessions',''),...rooms.map((record,index)=>new Option(
    (record.owner?'Ma session':'Session d’un camarade')+' · '+(index+1),record.id)));
  ownsSession = rooms.some(record=>record.owner);
  refreshTeam();
  if (room) roomList.value=room.id;
}
async function create(starter) {
  const {id}=await api('/rooms','POST',{starter});
  await loadRooms();
  await join(id);
}

$('cp-create-session').onclick = () => {
  showDialog('Créer une session','create');
  const description = document.createElement('p');
  description.className = 'cp-dialog-intro';
  description.textContent = 'Une session privée pour toi et jusqu’à trois camarades invités.';
  const field = document.createElement('fieldset');
  field.className = 'cp-starter-options';
  const legend = document.createElement('legend');
  legend.textContent = 'Programme de départ';
  field.append(legend);
  const choices = [
    ['blank','Nouveau programme','Commencer avec un éditeur vide.','fa-file'],
    ['draft','Mon programme actuel','Partager une copie de ton brouillon Solo.','fa-code'],
  ];
  for (const [value,title,detail,iconName] of choices) {
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = 'cp-starter';
    input.value = value;
    input.checked = value === 'blank';
    const icon = document.createElement('i');
    icon.className = 'fas '+iconName;
    icon.setAttribute('aria-hidden','true');
    const text = document.createElement('span');
    const heading = document.createElement('strong');
    heading.textContent = title;
    const hint = document.createElement('small');
    hint.textContent = detail;
    text.append(heading,hint);
    label.append(input,icon,text);
    field.append(label);
  }
  const actions = document.createElement('footer');
  actions.className = 'cp-dialog-actions';
  actions.append(btn('Annuler',closeDialog,'cp-action'),btn('Créer la session',async()=>{
    const share = field.querySelector('input:checked').value === 'draft';
    await create(share ? localStorage.getItem(draftKey) ?? '' : '');
    closeDialog();
  },'cp-action cp-action-primary'));
  body.append(description,field,actions);
};
roomList.onchange=()=>void join(roomList.value).catch(fail);

async function inviteDialog() {
  if (!room) return;
  const id=room.id;
  showDialog('Inviter des camarades','invite');
  const search=document.createElement('input');
  search.placeholder='Rechercher un camarade';
  search.setAttribute('aria-label','Rechercher un camarade');
  const results=document.createElement('div');
  const capacity=document.createElement('p');
  const roster = document.createElement('div');
  roster.className = 'cp-dialog-roster';
  roster.append(makeRoster(room.info));
  capacity.className = 'cp-capacity';
  roster.append(capacity);
  search.type = 'search';
  results.className = 'cp-invite-results';
  results.setAttribute('aria-live','polite');
  body.append(roster,search,results);
  let version=0;
  async function load(cursor) {
    const requested=++version;
    if (!cursor) results.textContent='Recherche des camarades…';
    try {
      const params=new URLSearchParams({q:search.value});
      if (cursor)params.set('cursor',cursor);
      const data=await api('/rooms/'+id+'/candidates?'+params);
      if (requested!==version || !dialog.open) return;
      if (!cursor)results.replaceChildren();
      else results.querySelector('[data-more]')?.remove();
      capacity.textContent=data.remaining === 1 ? '1 place libre' : data.remaining+' places libres';
      for (const candidate of data.items) {
        const row=document.createElement('div');
        const meta=document.createElement('span');
        const activity=document.createElement('small');
        activity.textContent=searchLabel(candidate);
        meta.className='cp-member-meta';
        meta.append(document.createTextNode(candidate.displayName),activity);
        row.className='cp-invite-row';
        const pending=candidate.pendingInvitation;
        const action=btn(pending?'Annuler l’invitation':'Inviter',async()=>{
          if(pending)await api('/invitations/'+pending+'/cancel','POST');
          else await api('/rooms/'+id+'/invitations','POST',{studentId:candidate.id});
          await load();
        });
        action.className = pending ? 'cp-action cp-action-secondary' : 'cp-action cp-action-primary';
        action.disabled=!pending && data.remaining===0;
        if (pending)activity.textContent='Invitation en attente'+(activity.textContent?' · '+activity.textContent:'');
        row.append(avatar(candidate),meta,action);
        results.append(row);
      }
      if(data.nextCursor){const more=btn('Voir plus',()=>load(data.nextCursor));more.dataset.more='';results.append(more);}
      if(!results.children.length)results.textContent='Aucun camarade éligible trouvé.';
    } catch(error){if(requested===version && dialog.open)results.replaceChildren(document.createTextNode(error.message+' '),btn('Réessayer',()=>load(cursor),'cp-action'));}
  }
  let debounce;
  search.oninput=()=>{clearTimeout(debounce);debounce=setTimeout(load,210);};
  await load();
}
$('cp-open-copies').onclick=async()=>{
  showDialog('Mes copies enregistrées','copies');
  try {
    const copies=await api('/copies');
    const intro=document.createElement('p');
    intro.className='cp-dialog-intro';
    intro.textContent=copies.length?'Copies personnelles enregistrées depuis tes sessions. Ouvrir une copie la place dans ton éditeur Solo.':'Aucune copie enregistrée. Dans une session, utilise ⋯ › Enregistrer une copie personnelle.';
    body.append(intro);
    for(const copy of copies)body.append(btn('Ouvrir la copie du '+new Date(copy.created_at).toLocaleString('fr'),async()=>{
      if(!confirm('Remplacer ton brouillon Solo par cette copie ?'))return;
      const {source}=await api('/copies/'+copy.id);
      localStorage.setItem(draftKey,source);
      location.assign('/app/code-pratique');
    }));
  }catch(error){body.textContent=error.message;}
};
const query=new URLSearchParams(location.search);
async function boot() {
  await loadRooms();
  refreshTeam();
  const invitation=query.get('invitation');
  if(invitation){
    const data=await api('/invitations/'+encodeURIComponent(invitation));
    const panel=$('cp-ensemble-invitation');
    panel.hidden=false;
    panel.append(avatar(data.owner),document.createTextNode(data.owner.displayName+' t’invite à programmer.'),
      btn('Accepter',async()=>{
        const result=await api('/invitations/'+data.id+'/accept','POST');
        panel.hidden=true;
        await loadRooms();
        await join(result.roomId);
      }),
      btn('Refuser',async()=>{
        await api('/invitations/'+data.id+'/decline','POST');
        panel.hidden=true;
        history.replaceState(null,'','/app/code-pratique?ensemble=1');
      }));
    status('Invitation reçue.');
  }else if(query.has('room'))await join(query.get('room'));
  else status(ownsSession?'Choisis une session':'Choisis ou crée une session');
}
void boot().catch(error=>{ status('Sessions indisponibles','unsaved'); fail(error); });
addEventListener('pagehide',()=>leave(),{once:true});
document.addEventListener('turbo:before-cache',()=>leave(),{once:true});
