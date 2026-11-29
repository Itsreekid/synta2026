export function createRoomRunner({runButton,stopButtons,write,clear,variables}) {
  let frame;
  let origin;
  let id=0;
  let deadline;
  let running=false;
  const input=document.getElementById('input-modal-overlay');
  const field=document.getElementById('input-modal-field');
  const accept=document.getElementById('input-modal-ok');
  const send=(type,data={})=>frame?.contentWindow?.postMessage({type,id,...data},origin);
  function finish() {
    running=false;
    clearTimeout(deadline);
    input.classList.remove('show');
    for(const button of stopButtons)button.hidden=true;
    runButton.disabled=false;
  }
  function stop() { if(running)send('stop'); }
  for(const button of stopButtons)button.addEventListener('click',stop);
  function submit() {
    if(!running || !input.classList.contains('show'))return;
    send('stdin',{text:field.value.slice(0,1024)});
    input.classList.remove('show');
    field.value='';
  }
  accept.addEventListener('click',submit);
  field.addEventListener('keydown',event=>{if(event.key==='Enter'&&input.classList.contains('show')){event.preventDefault();submit();}});
  addEventListener('message',({source,origin:sender,data})=>{
    if(source!==frame?.contentWindow || sender!==origin || data?.id!==id || !running)return;
    if(data.type==='output'&&typeof data.text==='string'&&data.text.length<=16384)write(data.text);
    if(data.type==='input'){
      field.value='';
      document.getElementById('input-modal-prompt').textContent='Entrez une valeur :';
      input.classList.add('show');
      field.focus();
    }
    if(data.type==='variables'&&Array.isArray(data.items)&&data.items.length<=40){
      variables(data.items.filter(v=>v&&['name','type','value'].every(k=>typeof v[k]==='string'&&v[k].length<=1024)));
    }
    if(data.type==='done'&&typeof data.message==='string'&&data.message.length<=2048){
      write('\n'+data.message,data.message==='Erreur Python.');
      finish();
    }
  });
  return {
    run(runner,code){
      if(running)return;
      if(!crossOriginIsolated){clear();write('Le moteur isolé est indisponible dans ce navigateur.',true);return;}
      origin=runner;
      id++;
      clear();
      variables([]);
      running=true;
      runButton.disabled=true;
      for(const button of stopButtons)button.hidden=false;
      deadline=setTimeout(()=>{
        frame?.remove();frame=null;
        write('Le moteur Python ne répond pas.',true);finish();
      },80000);
      if(frame)send('run',{code,structured:true});
      else{
        frame=document.createElement('iframe');
        frame.id='cp-ensemble-runner';
        frame.title='Moteur Python isolé';
        frame.allow='cross-origin-isolated '+origin;
        frame.onload=()=>{if(running)send('run',{code,structured:true});};
        frame.src=origin+'/';
        document.body.append(frame);
      }
    },
    dispose(){
      if(running)finish();
      frame?.remove();
      frame=null;
      clear();
      variables([]);
    }
  };
}
