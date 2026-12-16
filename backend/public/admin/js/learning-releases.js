window.initLearningReleases = function ({ api, meta, selected, levelText, el, load }) {
  const $ = id => document.getElementById(id);
  const modal = $('releases'), form = $('release-form'), controls = form.elements;
  const message = $('release-message'), submit = $('release-submit'), preview = $('release-preview');
  const targets = meta.programmes.filter(p => p.kind === 'academic' && p.status === 'published')
    .flatMap(p => p.audiences.map(a => ({ programmeId:p.id, class:a.class, branch:a.branch || '', title:p.title })));
  const format = new Intl.DateTimeFormat('fr-FR', { timeZone:'Africa/Tunis', dateStyle:'medium', timeStyle:'short' });
  const date = value => format.format(new Date(value));
  let fingerprint = null, chapters = [], chosen = [];
  const button = (text, click) => {
    const node = el('button', { type:'button', className:'btn btn-light' }, text);
    node.onclick = click;
    return node;
  };
  function reset() {
    fingerprint = null;
    submit.textContent = 'Voir l’aperçu';
    preview.replaceChildren();
    message.textContent = '';
  }
  function sync() {
    reset();
    const progressive = controls.mode.value === 'progressive';
    for (const name of ['start','quantity','order']) {
      const hidden = name === 'start' ? controls.mode.value === 'immediate' : !progressive;
      controls[name].disabled = controls[name].parentElement.hidden = hidden;
    }
    $('release-days').hidden = !progressive;
  }
  function fillChapters() {
    const target = targets[controls.target.value];
    const list = controls.chapter;
    list.replaceChildren(new Option('Choisir un chapitre', ''));
    if (chosen.length) list.add(new Option('Ma sélection (' + chosen.length + ')', 'selected'));
    const ids = new Set(chapters.filter(r => r.programme_id === target?.programmeId).map(r => r.competency_id));
    meta.competencies.filter(c => ids.has(c.id)).forEach(c => list.add(new Option(c.label,c.id)));
    if (chosen.length) list.value = 'selected';
    else if (!ids.size) list.options[0].textContent = 'Sélectionne des exercices dans la banque';
    sync();
  }
  function showCalendar(data) {
    chapters = data.chapters;
    const box = $('release-calendar');
    box.replaceChildren();
    if (!data.batches.length) box.textContent = 'Aucune publication à venir.';
    for (const batch of data.batches) {
      const paused = batch.state === 'paused';
      const row = el('section', {className:'release-batch'});
      const detail = el('details');
      detail.append(el('summary', {}, batch.count + ' exercice(s) · ' + date(batch.first) + (batch.first === batch.last ? '' : ' → ' + date(batch.last))));
      batch.titles.forEach(title=>detail.append(el('p',{},title)));
      const actions = el('div',{className:'toolbar'});
      async function change(action) {
        const body = { action };
        if (action === 'cancel' && !confirm('Annuler les publications restantes ? Les exercices déjà accessibles restent disponibles.')) return;
        if (action === 'shift') {
          const value = prompt('Nombre de jours à ajouter ou à retirer (ex. 7 ou -2)', '7');
          if (!value) return;
          body.days = Number(value);
        }
        reset();
        actions.querySelectorAll('button').forEach(b=>b.disabled=true);
        try {
          await api('PATCH','/releases/'+batch.batch_id,body);
          await refresh();
          message.textContent = 'Calendrier mis à jour.';
        } catch (e) { message.textContent = e.message; }
        finally { actions.querySelectorAll('button').forEach(b=>b.disabled=false); }
      }
      actions.append(button(paused?'Reprendre':'Pause',()=>change(paused?'resume':'pause')),
        button('Décaler',()=>change('shift')),button('Annuler',()=>change('cancel')));
      row.append(el('strong',{},batch.title+' · '+levelText(batch)), el('p',{},(paused?'En pause · ':'')+(batch.label || 'Sélection manuelle')),detail,actions);
      box.append(row);
    }
  }
  async function refresh() {
    const data = await api('GET','/releases');
    if (!data.enabled) return;
    $('open-releases').hidden = $('bulk-plan').hidden = false;
    showCalendar(data);
  }
  targets.forEach((t,i)=>controls.target.add(new Option(t.title+' · '+levelText(t),String(i))));
  ['Lun','Mar','Mer','Jeu','Ven','Sam','Dim'].forEach((day,i)=>{
    const label = el('label');
    label.append(el('input',{type:'checkbox',name:'day',checked:true,value:String((i+1)%7)}),day);
    $('release-days').append(label);
  });
  async function open() {
    chosen = Array.from(selected);
    const filters = new FormData($('filters'));
    const i = targets.findIndex(t => (!filters.get('programmeId') || t.programmeId === filters.get('programmeId'))
      && (!filters.get('class') || t.class === filters.get('class')));
    if (i>=0) controls.target.value=String(i);
    reset();
    submit.disabled = true;
    modal.showModal();
    try {
      await refresh();
      fillChapters();
      if (!targets.length) message.textContent='Publie d’abord un programme scolaire avec sa classe.';
      submit.disabled = !targets.length;
    } catch (e) { message.textContent=e.message; }
  }
  $('open-releases').onclick = $('bulk-plan').onclick = open;
  $('close-releases').onclick = ()=>modal.close();
  form.oninput = sync;
  controls.target.onchange = fillChapters;
  form.onsubmit = async event => {
    event.preventDefault();
    const data = new FormData(form);
    const target = targets[data.get('target')];
    const manual = data.get('chapter')==='selected';
    const body = { programmeId:target.programmeId, class:target.class, branch:target.branch,
      mode:data.get('mode'), start:data.get('start'), order:data.get('order'), days:data.getAll('day').map(Number),
      quantity:Number(data.get('quantity')), ids:manual?chosen:[], competencyId:manual?null:data.get('chapter'), confirm:fingerprint };
    submit.disabled=true;
    message.textContent='Vérification…';
    const fields = Array.from(form.querySelectorAll('input:not(:disabled),select:not(:disabled)'));
    fields.forEach(node=>node.disabled=true);
    try {
      const result = await api('POST','/releases',body);
      if (result.batch) {
        reset();
        chosen=[];
        try {
          await Promise.all([refresh(),load(false)]);
          fillChapters();
          message.textContent=result.count+' exercice(s) enregistré(s) pour '+levelText(target)+'.';
        } catch {
          message.textContent='Planification enregistrée. Recharge la page pour actualiser le calendrier.';
        }
        return;
      }
      fingerprint=result.fingerprint;
      preview.replaceChildren(el('strong',{},levelText(target)+' · '+result.preview.length+' exercice(s)'));
      const list=el('ol');
      result.preview.forEach(item=>list.append(el('li',{},date(item.at)+' — '+item.title)));
      preview.append(list);
      message.textContent=result.skipped ? result.skipped+' exercice(s) déjà publiés ou planifiés ignorés.' : '';
      submit.textContent=body.mode==='immediate'?'Confirmer la publication':'Confirmer le calendrier';
    } catch (error) { reset(); message.textContent=error.message; }
    finally { fields.forEach(node=>node.disabled=false); submit.disabled=false; }
  };
  refresh().catch(e=>{ $('open-releases').hidden=false; $('open-releases').title=e.message; });
};
