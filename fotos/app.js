import { $,icon,notify,fail,download } from './ui.js';
import { percent,progress,groups,clean,pad,esc,originLabel,numberOf,orderedPhotos } from './roteiro.js';
import { applyCaption,importFile,editFile } from './file-photo.js';
import { listSites, putSite, listPhotos, openWorkPhotos, deletePhoto, deleteSite, queueDelete, queuePublication } from './storage.js';
import { createTeam, joinTeam, refreshTeam, teamLink, fetchImage } from './team-sync.js';
import { directory } from './directory.js';
import { renderTeam, closeTeam } from './team-ui.js';
import { openCamera } from './camera.js';
import { sendPanel } from './send.js';
import { tagJPEG } from './metadata.js';
import { photoName } from './export.js';
import { stamp } from './imaging.js';
import { lookupAddress,normalizeAddress } from './address.js';

const pages = [['checklist','Roteiro','list'],['gallery','Fotos','image'],['send','Enviar','share']];
const models = {prime:'CAW Prime',classic:'Lista original'};
const modelLabel = s=>models[s.template]+' · '+progress(s,[]).length+' itens';
const home=directory({create:()=>editSite(null),join:joinDialog,choose});
let navigation=0;
const sheet = $('sheet');
let sites=[], site, photos=[], rows=[], page='checklist', stage=0, preview;
const newSite = (name,template='prime')=>({id:crypto.randomUUID(),publishPending:true,name,address:'',template,hasMW:true,skipped:[]});
const pending = row=>!row.done && !row.skipped;
const guest = s=>!!s?.team&&!s.team.admin;
const syncStates=new Map();
function stateFor(id){
  if(!syncStates.has(id))syncStates.set(id,{});
  return syncStates.get(id);
}
function drawTeam(){
  if(!site)return;
  $('publish').hidden=!!(guest(site)||site.team?.listed||site.publishPending);
  $('publish').disabled=!!stateFor(site.id).busy;
  const pending=site.team?photos.filter(p=>!p.remote).length+
    Number(!!site.team.dirty)+(site.team.removed?.length||0)+Object.keys(site.team.edits||{}).length:0;
  renderTeam(site,photos,{...stateFor(site.id),pending,link:teamLink(site)},{
    create:()=>connect(),join:link=>connect(link),sync:()=>synchronize(site)
  });
}
async function connect(link){
  const original=site, state=original&&stateFor(original.id);
  const turn=++navigation;
  if(state){
    state.busy=true;
    state.error='';
    state.message=link?'Abrindo a obra…':'Criando o link…';
    drawTeam();
  }
  try{
    const connected=link?await joinTeam(link):await createTeam(original);
    if(turn!==navigation)return;
    sites=await listSites();
    if(turn!==navigation)return;
    if(link){
      closeTeam();
      if(sheet.open)sheet.close();
      await choose(connected);
    }else if(site?.id===original.id){
      site=connected;
      render();
      synchronize(connected,true);
    }
  }catch(e){
    if(state)state.error=e.message;
    if(turn===navigation&&!$('teamDialog')?.open)fail(e);
  }finally{
    if(state){
      state.busy=false;
      state.message='';
      if(state.repeat){state.repeat=false;synchronize(site?.id===original.id?site:original)}
      drawTeam();
    }
  }
}
function joinDialog(){
  modal('Entrar por link','<form id="enterLink" class="stack"><label>Link da obra<input id="invite" type="url" required placeholder="https://…" autocomplete="off"></label><button class="btn primary">Abrir obra</button></form>');
  $('enterLink').onsubmit=async event=>{
    event.preventDefault();
    const button=event.submitter;
    button.disabled=true;
    await connect($('invite').value.trim());
    button.disabled=false;
  };
}
$('publish').onclick=async()=>{
  const original=site;
  if(!original||guest(original)||!confirm('Incluir “'+original.name+'” na lista pública? Qualquer pessoa poderá ver todas as fotos, o endereço, o GPS e o progresso e adicionar fotos sem convite.'))return;
  try{
    const updated=await queuePublication(original.id);
    if(site?.id===updated.id){site=updated;render()}
    synchronize(updated,true);
  }catch(e){fail(e)}
};
async function reconcile(id){
  const latest=await listSites();
  sites=latest;
  const next=sites.find(s=>s.id===id);
  if(!next||site?.id!==id||!next.team)return;
  if(JSON.stringify(next.team)===JSON.stringify(site.team))return;
  // Preserve a seleção durante a captura e o preparo de arquivos.
  if($('camera').open||$('options')?.querySelector('progress'))return;
  const list=await listPhotos(id);
  if(site?.id!==id||$('camera').open||$('options')?.querySelector('progress'))return;
  site=next;
  photos=list;
  syncCaptions();
  if(stage&&!groups(site).some(([key])=>key===stage))stage=0;
  render(true);
}
async function synchronize(current,again=false){
  if(!current?.team&&!current?.publishPending)return;
  const id=current.id, state=stateFor(id);
  if(state.busy){if(again)state.repeat=true;return}
  state.busy=true;
  state.error='';
  state.message='Atualizando a obra…';
  if(site?.id===id)drawTeam();
  try{
    const result=await refreshTeam(id,message=>{
      state.message=message;
      if(site?.id===id)drawTeam();
    });
    state.lastSync=Date.now();
    if(!site&&(result.changed||current.publishPending))home.refresh(true);
  }catch(e){state.error=e.message}
  finally{
    try{await reconcile(id)}catch(e){state.error=e.message}
    state.busy=false;
    state.message='';
    if(site?.id===id)drawTeam();
    if(state.repeat){state.repeat=false;synchronize(current)}
  }
}
function needsSync(s){
  const t=s.team;
  return s.publishPending||t&&(t.dirty||t.removed?.length||Object.keys(t.edits||{}).length||!t.uploads||t.uploads.length);
}
async function resumeSync(){
  if(document.hidden)return;
  if(!site)home.refresh(true);
  else drawTeam();
  if(!navigator.onLine)return;
  sites=await listSites();
  for(const s of sites){
    if(s.id===site?.id||needsSync(s))synchronize(s);
  }
}
async function invitation(){
  if(!location.hash.startsWith('#obra=')||$('camera').open)return;
  const link=location.href;
  history.replaceState(history.state,'',location.pathname+location.search);
  await connect(link);
}
function hiddenNotice(){
  const hidden=photos.length-rows.reduce((n,r)=>n+r.shots.length,0);
  return hidden?'<p class="notice">'+numberOf(hidden)+(page==='send'?
    ' de MW fora do roteiro. O PDF pode incluir essas fotos.':
    ' de MW fora do relatório. Marque “Torre com MW” no roteiro para incluir de novo.')+'</p>':'';
}
const shot = p=>'<button class="thumb" data-view="'+p.id+'" aria-label="Abrir '+esc(p.meta.title)+'"><img loading="lazy" src="'+p.thumb+'" alt=""></button>';
const findRow = id=>rows.find(r=>r.id===id);
document.querySelectorAll('[data-icon]').forEach(el=>el.outerHTML=icon(el.dataset.icon));
function reset(){
  stage=0;
  $('query').value=$('status').value='';
}
function go(next){
  page=next;
  render();
  window.scrollTo(0,0);
}
function showDirectory(){
  navigation++;
  if(sheet.open)sheet.close();
  closeTeam();
  site=null;
  photos=[];
  rows=[];
  document.body.classList.add('directory-open');
  $('directory').hidden=false;
  for(const id of ['hero','tabs','sites','teamBar','publish','addressBar','checklist','gallery','send','foot'])$(id).hidden=true;
  for(const id of ['gallery','rows','send'])$(id).replaceChildren();
  home.show();
  window.scrollTo(0,0);
}
async function choose(next,record=true){
  const turn=++navigation;
  const latest=(await listSites()).find(s=>s.id===next.id);
  if(!latest)throw new Error('Obra indisponível. Atualize a lista.');
  const list=await openWorkPhotos(latest.id);
  if(turn!==navigation)return;
  home.hide();
  document.body.classList.remove('directory-open');
  $('directory').hidden=true;
  for(const id of ['hero','tabs','sites','teamBar','foot'])$(id).hidden=false;
  photos=list;
  site=latest;
  if(record&&history.state?.cawSite!==site.id){
    const method=history.state?.cawSite?'replaceState':'pushState';
    history[method]({cawSite:site.id},'',location.pathname+location.search);
  }
  syncCaptions();
  reset();
  go('checklist');
  synchronize(site,true);
}
function syncCaptions(){
  for(const p of photos)applyCaption(p.meta,site);
}
async function fileAction(action,params){
  if(!site||$('photoEditor')||$('camera').open)return;
  const original=site, turn=navigation;
  const active=()=>turn===navigation&&site?.id===original.id&&!$('camera').open&&!sheet.open;
  try{
    const saved=await action({site:original,photos,active,...params});
    if(!saved)return;
    const list=await listPhotos(original.id);
    if(site?.id===original.id){
      photos=list;
      syncCaptions();
      render();
      notify(action===editFile?'Dados da foto atualizados.':'Foto importada.');
    }
    synchronize(original,true);
  }catch(e){fail(e)}
}
$('chooseImage').onchange=event=>{
  const file=event.target.files[0];
  event.target.value='';
  if(!site||!file)return;
  const row=rows.find(r=>(!stage||stage===r.stage)&&pending(r))||rows.find(pending)||rows[0];
  fileAction(importFile,{file,row,slot:Math.max(0,row.next)});
};
function cameraAddressChanged(updated){
  sites=sites.map(s=>s.id===updated.id?updated:s);
  synchronize(updated,true);
  if(site?.id!==updated.id)return;
  site.address=updated.address;
  site.addressSource=updated.addressSource;
  site.team=updated.team;
  syncCaptions();
  render();
}
function render(fromSync=false){
  if(!site)return;
  rows=progress(site,photos);
  drawTeam();
  for(const [id] of pages) $(id).hidden=id!==page;
  $('tabs').innerHTML=pages.map(([id,label,img])=>'<button data-page="'+id+'" aria-current="'+(id===page?'page':'false')+'">'+icon(img)+label+'</button>').join('');
  const total=rows.reduce((n,r)=>n+(r.skipped?0:r.slots.length),0);
  const filled=rows.reduce((n,r)=>n+r.filled,0);
  const pct=percent(filled,total);
  const next=rows.find(r=>(!stage||stage===r.stage)&&pending(r))||rows.find(pending);
  $('hero').innerHTML='<div class="heroInfo"><div class="overline">Relatório de torre</div><h1><button id="edit" title="Editar obra"><span>'+esc(site.name)+'</span>'+icon('edit')+'</button></h1>'+
    '<div class="progressLabel"><span><b>'+filled+'</b> de '+total+' fotos previstas</span><b>'+pct+'%</b></div><progress value="'+filled+'" max="'+total+'"></progress></div>'+
    (page==='send'?'':'<div class="photoActions">'+
      (page==='checklist'?'<button class="btn primary" id="resume">'+(next?icon('camera')+(photos.length?'Continuar':'Fotografar'):icon('share')+'Enviar fotos')+'</button>':'')+
      '<button class="btn" id="pickFile">'+icon('folder')+'Escolher arquivo</button></div>');
  if($('pickFile'))$('pickFile').onclick=()=>$('chooseImage').click();
  $('edit').onclick=()=>editSite(site);
  $('edit').disabled=guest(site);
  if(guest(site)){
    $('edit').title='Obra compartilhada';
    $('edit').querySelector('svg').remove();
  }
  $('addressBar').hidden=false;
  $('addressBar').disabled=guest(site);
  $('addressBar').title=guest(site)?'Endereço da obra':'Editar endereço da obra';
  $('addressBar').textContent=site.address||(guest(site)?'Endereço não informado':'Sem endereço · Definir agora ou buscar pelo GPS na câmera');
  $('addressBar').onclick=()=>editSite(site);
  if($('resume')) $('resume').onclick=()=>next?shoot(next.id):go('send');
  if(page==='checklist') renderList();
  else if(page==='gallery') renderPhotos();
  else{
    // Mantenha o PDF pronto disponível se chegar outra foto da equipe.
    const prepared=fromSync&&$('preparedPDF');
    $('send').innerHTML='<h2>Enviar pelo WhatsApp</h2>'+hiddenNotice()+'<section id="options"></section>';
    const all=site.hasMW===false?orderedPhotos(progress({...site,hasMW:true},photos)):orderedPhotos(rows);
    sendPanel($('options'),site,orderedPhotos(rows),rows,notify,all,prepared);
  }
  if(page!=='send') $('send').replaceChildren();
  $('foot').textContent=site.publishPending?'Publicação pendente. Mantenha o app aberto com internet para enviar a obra e as fotos.':
    site.team?.listed?'Obra pública. Qualquer pessoa pode ver as fotos e a localização e adicionar imagens.':
    site.team?'Obra compartilhada. Mantenha o app aberto e conectado até concluir os envios.':'Fotos salvas só neste navegador. Exporte uma cópia antes de limpar os dados do site.';
}
function renderList(){
  const sections=[[0,'Todas as etapas'],...groups(site)];
  $('mw').checked=site.hasMW!==false;
  $('mw').disabled=guest(site);
  $('itemCount').textContent=modelLabel(site);
  $('stage').innerHTML=sections.map(([id,title])=>'<option value="'+id+'">'+title+'</option>').join('');
  $('stage').value=stage;
  $('stages').innerHTML='<h3>Etapas</h3>'+sections.map(([id,title])=>{
    const part=rows.filter(r=>!id||r.stage===id);
    return '<button data-stage="'+id+'" class="'+(id===stage?'selected':'')+'">'+title+'<small>'+part.filter(r=>!pending(r)).length+'/'+part.length+'</small></button>';
  }).join('');
  const q=clean($('query').value.trim()), status=$('status').value;
  const filtered=rows.filter(r=>(!stage||r.stage===stage)&&(!status||pending(r)===(status==='open'))&&
    clean(pad(r.id)+' '+r.title+' '+r.detail+(r.sector?' RF Setor '+r.sector:'')).includes(q));
  $('rows').innerHTML=sections.slice(1).map(([id,title])=>{
    const part=filtered.filter(r=>r.stage===id);
    if(!part.length)return '';
    const sectorRows=rows.filter(r=>r.stage===id&&r.sector);
    const stats=sectorRows.length?'<span>'+sectorRows.reduce((n,r)=>n+r.filled,0)+'/'+sectorRows.reduce((n,r)=>n+r.slots.length,0)+' fotos</span>':'';
    return '<section class="group"><h2>'+title+stats+'</h2><div class="rows">'+part.map(r=>
      '<article class="row '+(r.skipped?'skipped':'')+'"><div class="entry">'+
       '<button data-shoot="'+r.id+'" class="subject"><span class="num '+(r.done?'done':'')+'">'+(r.done?icon('check'):pad(r.id))+'</span>'+
       '<span>'+esc(r.title)+(r.detail?'<small>'+esc(r.detail)+'</small>':'')+'</span></button>'+
       '<span class="count '+(r.done?'complete':'')+'">'+(r.skipped?'N/A':r.filled+'/'+r.slots.length)+'</span>'+
       '<button class="camBtn" data-shoot="'+r.id+'" aria-label="Fotografar '+esc(r.title)+'">'+icon('camera')+'</button></div>'+
       (r.shots.length?'<div class="thumbs">'+r.shots.map(shot).join('')+'</div>':'')+
       (!guest(site)&&r.optional&&!r.shots.length?'<button class="skip" data-skip="'+r.id+'">'+(r.skipped?'Incluir no relatório':'Não se aplica ao projeto')+'</button>':'')+
      '</article>').join('')+'</div></section>';
  }).join('')||'<div class="panel stack empty">Nenhum item com esses filtros.<button class="btn" id="clear">Limpar filtros</button></div>';
  if($('clear'))$('clear').onclick=()=>{reset();render()};
}
function renderPhotos(){
  const visible=orderedPhotos(rows);
  $('gallery').innerHTML='<div class="spread"><h2>Fotos da obra</h2><span class="tag">'+numberOf(visible.length)+'</span></div>'+hiddenNotice()+
    (visible.length?rows.filter(r=>r.shots.length).map((r,i,all)=>
      (r.sector&&r.sector!==all[i-1]?.sector?'<h2 class="sector">RF · Setor '+r.sector+'</h2>':'')+
      (!r.sector&&all[i-1]?.sector?'<h2 class="sector">Demais fotos</h2>':'')+
      '<section class="group"><h3>'+pad(r.id)+' · '+esc(r.title)+'</h3>'+
      '<div class="tiles">'+[...r.shots].sort((a,b)=>a.slot-b.slot).map(p=>'<div>'+shot(p)+'<small>'+esc(p.meta.variant||'Foto')+'</small>'+
        (originLabel(p.meta)?'<small>'+originLabel(p.meta)+'</small>':'')+'</div>').join('')+
      '<button class="add" aria-label="Adicionar foto" data-shoot="'+r.id+'">'+icon('plus')+'</button></div></section>').join(''):
      '<div class="panel empty stack">As fotos que você salvar vão aparecer aqui.<button class="btn primary" data-page="checklist">Abrir roteiro</button></div>');
}
function modal(title,body){
  if ($('toast').parentElement===sheet) document.body.append($('toast'));
  sheet.innerHTML='<div class="spread"><h2>'+esc(title)+'</h2><button class="round" id="dismiss" aria-label="Fechar">'+icon('close')+'</button></div>'+body;
  $('dismiss').onclick=()=>sheet.close();
  if(!sheet.open)sheet.showModal();
}
sheet.onclose=()=>{
  if(sheet.open)return;
  if(preview)URL.revokeObjectURL(preview);
  preview=null;
  if ($('toast').parentElement===sheet) document.body.append($('toast'));
  sheet.replaceChildren();
};
function editSite(current,thenShoot){
  if(guest(current))return;
  const locked=current&&(photos.length>0||current.team||current.publishPending);
  modal(current?'Dados da obra':'Nova obra','<form id="form" class="stack"><label>Nome ou código da obra<input id="name" maxlength="72" required placeholder="Digite o nome da obra" value="'+esc(current?.name==='Minha obra'?'':current?.name||'')+'"></label>'+
    '<div class="addressField"><label for="address">Endereço completo da obra</label>'+
    '<textarea id="address" rows="3" maxlength="260" placeholder="Rua ou estrada, número, complemento, bairro, cidade/UF e CEP">'+esc(current?.address||'')+'</textarea>'+
    '<button type="button" class="btn" id="locate">Buscar pelo GPS</button>'+
    '<small id="addressStatus" role="status"></small>'+
    '<small>Se o campo estiver vazio, a câmera busca o endereço ao receber o GPS. A busca envia as coordenadas ao Photon. Dados © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>.</small>'+
    (locked?'<small>O endereço também vale para fotos já salvas, exceto as que têm endereço personalizado.</small>':'')+'</div>'+
    '<label>Roteiro<select id="model" '+(locked?'disabled':'')+'>'+Object.entries(models).map(([v,title])=>'<option value="'+v+'">'+title+'</option>').join('')+'</select></label>'+
    '<label class="toggle"><input id="hasMW" type="checkbox" '+(current?.hasMW===false?'':'checked')+'> Torre com MW</label>'+
    '<strong id="modelTotal" aria-live="polite"></strong>'+
    '<p class="muted">'+(locked?'Desmarcar MW retira essas fotos do envio e mantém os arquivos no aparelho.':'O CAW Prime organiza o RF por setor. A lista original segue os 55 itens escritos.')+'</p>'+
    (!current?'<p class="notice">Esta obra será pública. Qualquer pessoa poderá ver as fotos, o endereço, o GPS e o progresso e adicionar fotos sem login.</p>':'')+
    '<button class="btn primary">'+(!current?'Criar obra pública':thenShoot?'Salvar e fotografar':'Salvar obra')+'</button>'+
    (current&&!current.team&&!current.publishPending?'<button type="button" class="danger" id="removeSite">Excluir esta obra</button>':'')+'</form>');
  $('model').value=current?.template||'prime';
  const address=$('address'), locate=$('locate'), status=$('addressStatus');
  let controller=new AbortController();
  sheet.addEventListener('close',()=>controller.abort(),{once:true});
  let source=current?.addressSource;
  address.oninput=()=>{
    if(!normalizeAddress(address.value))source=undefined;
  };
  locate.onclick=async()=>{
    locate.disabled=true;
    const before=address.value;
    status.textContent='Buscando o endereço da posição atual…';
    try{
      const result=await lookupAddress(controller.signal);
      if(!locate.isConnected||controller.signal.aborted)return;
      if(address.value!==before){
        status.textContent='Mantive o endereço que você está digitando.';
        return;
      }
      if(normalizeAddress(before)&&normalizeAddress(before)!==result.address&&
         !confirm('Substituir o endereço atual por “'+result.address+'”?')){
        status.textContent='O endereço anterior foi mantido.';
        return;
      }
      address.value=result.address;
      source='photon';
      status.textContent='GPS ±'+Math.ceil(result.accuracy)+' m. Confira e complete o endereço antes de salvar.';
    }catch(e){
      if(!controller.signal.aborted)status.textContent=e.message+' Você pode digitar o endereço.';
    }finally{locate.disabled=false}
  };
  const updateTotal=()=>{
    const list=progress({template:$('model').value,hasMW:$('hasMW').checked,skipped:current?.skipped||[]},[]);
    $('modelTotal').textContent=list.length+' itens · '+numberOf(list.reduce((sum,r)=>sum+(r.skipped?0:r.slots.length),0))+' previstas';
  };
  $('model').onchange=$('hasMW').onchange=updateTotal;
  updateTotal();
  if($('removeSite'))$('removeSite').onclick=async()=>{
    if(!confirm('Excluir a obra '+current.name+' e todas as '+numberOf(photos.length)+' deste aparelho? Não será possível recuperar.'))return;
    try{
      await deleteSite(current.id);
      sites=await listSites();
      sheet.close();
      returnToList();
    }catch(e){fail(e)}
  };
  $('form').onsubmit=async event=>{
    event.preventDefault();
    const name=$('name').value.trim();
    if(!name)return notify('Informe o nome ou código da obra.');
    const next=current?{...current,name,template:$('model').value}:newSite(name,$('model').value);
    next.hasMW=$('hasMW').checked;
    next.address=normalizeAddress(address.value);
    next.addressSource=next.address?source||'manual':undefined;
    controller.abort();
    if(current?.template!==next.template)next.skipped=[];
    event.submitter?.setAttribute('disabled','');
    try{
      const saved=await putSite(next);
      sites=await listSites();
      await choose(saved);
      sheet.close();
      if(thenShoot){
        if(current?.template===next.template&&!findRow(thenShoot))notify('A foto de MW ficou fora do roteiro desta obra.');
        else shoot(current?.template===next.template?thenShoot:1,true);
      }
    }catch(e){controller=new AbortController();fail(e);event.submitter?.removeAttribute('disabled')}
  };
}
function shoot(id,bypass=false){
  if(!bypass&&!site.team&&!site.publishPending&&site.name==='Minha obra'&&!photos.length)return editSite(site,id);
  openCamera(site,photos,id,()=>{render();synchronize(site,true)},cameraAddressChanged);
}
async function view(p){
  if(!p)return;
  const blob=await fetchImage(p.id);
  if(site?.id!==p.siteId||!photos.some(v=>v.id===p.id)||sheet.open||$('camera').open)return;
  applyCaption(p.meta,site);
  preview=URL.createObjectURL(blob);
  const canEdit=p.meta.source==='gallery'&&(!guest(site)||p.editKey);
  modal('Foto '+pad(p.meta.item)+' · '+(p.meta.variant||'Detalhes'),'<div class="stack"><div class="viewer"><img src="'+preview+'" alt="Foto da obra"><div class="caption">'+esc(p.meta.caption)+'</div></div>'+
    (canEdit?'<button class="btn" id="editPhoto">'+icon('edit')+'Editar informações</button>':'')+
    '<label class="toggle"><input id="showSub" type="checkbox" checked> Mostrar legenda na cópia</label><div class="actions"><button id="get" class="btn">Baixar JPG</button><button id="sharePhoto" class="btn primary">'+icon('share')+'Compartilhar</button></div>'+
    '<button id="remove" class="danger">Excluir foto</button></div>');
  if(canEdit)$('editPhoto').onclick=()=>{
    sheet.close();
    fileAction(editFile,{photo:p,blob});
  };
  const update=async()=>{
    const visible=$('showSub').checked;
    const button=$('sharePhoto'), get=$('get');
    document.querySelector('.viewer .caption').hidden=!visible;
    button.disabled=get.disabled=true;
    try{
      const jpg=await tagJPEG(visible?await stamp(blob,p.meta.caption):blob,p.meta);
      const file=new File([jpg],photoName(p.meta,p.id)+'.jpg',{type:'image/jpeg'});
      if(!button.isConnected||!$('showSub')||visible!==$('showSub').checked)return;
      get.onclick=()=>download(file);
      button.hidden=!navigator.canShare?.({files:[file]});
      button.onclick=()=>navigator.share({files:[file]}).catch(e=>{if(e.name!=='AbortError')notify('Baixe o JPG e anexe ao WhatsApp.')});
      get.disabled=button.disabled=false;
    }catch(e){fail(e)}
  };
  $('showSub').onchange=update;
  $('remove').hidden=guest(site);
  $('remove').onclick=async()=>{
    if(guest(site)||!confirm(site.team?'Excluir esta foto para toda a equipe?':'Excluir esta foto do aparelho?'))return;
    try{
      if(site.team)site=await queueDelete(site.id,p.id);
      else await deletePhoto(p.id);
      photos=photos.filter(x=>x.id!==p.id);
      sheet.close();render();
      synchronize(site,true);
    }catch(e){fail(e)}
  };
  update();
}
$('query').oninput=$('status').onchange=renderList;
$('stage').onchange=()=>{stage=Number($('stage').value);render()};
$('mw').onchange=async event=>{
  const input=event.currentTarget;
  const next={...site,hasMW:input.checked};
  input.disabled=true;
  try{
    Object.assign(next,await putSite(next));
    sites=sites.map(s=>s.id===next.id?next:s);
    if(site?.id!==next.id)return;
    site=next;
    if(stage&&!groups(site).some(([id])=>id===stage))stage=0;
    render();
    synchronize(site,true);
    if(!site.hasMW&&hiddenNotice())notify('Fotos de MW fora do roteiro. Você ainda pode incluí-las no PDF.');
  }catch(e){input.checked=site?.hasMW!==false;fail(e)}
  finally{input.disabled=guest(site)}
};
function returnToList(){
  if(history.state?.cawSite)history.back();
  else showDirectory();
}
$('sites').onclick=returnToList;
document.addEventListener('click',async event=>{
  const b=event.target.closest('button');
  if(!b||!site)return;
  const d=b.dataset;
  try{
    if(d.page&&d.page!==page)go(d.page);
    if(d.shoot)shoot(+d.shoot);
    if(d.stage){
      stage=+d.stage;
      render();
      window.scrollTo(0,0);
    }
    if(d.skip){
      const r=findRow(+d.skip);
      const next={...site,skipped:r.skipped?site.skipped.filter(x=>x!==r.id):[...site.skipped,r.id]};
      Object.assign(next,await putSite(next));
      sites=await listSites();
      if(site?.id!==next.id)return;
      site=next;render();
      synchronize(site,true);
    }
    if(d.view)await view(photos.find(x=>x.id===d.view));
  }catch(e){fail(e)}
});
async function init(){
  sites=await listSites();
  history.replaceState(null,'',location.href);
  showDirectory();
  window.addEventListener('hashchange',invitation);
  window.addEventListener('popstate',async event=>{
    $('photoEditor')?.close();
    if(location.hash.startsWith('#obra='))return;
    if($('camera').open)$('exit').click();
    try{
      const id=event.state?.cawSite;
      const saved=id&&(await listSites()).find(s=>s.id===id);
      if(saved)await choose(saved,false);
      else showDirectory();
    }catch(e){showDirectory();fail(e)}
  });
  $('camera').addEventListener('close',()=>{
    if($('camera').open)return;
    if(location.hash.startsWith('#obra='))invitation();
    else if(site)reconcile(site.id).catch(fail);
  });
  const resume=()=>resumeSync().catch(fail);
  for(const event of ['online','offline'])window.addEventListener(event,resume);
  document.addEventListener('visibilitychange',resume);
  setInterval(()=>{
    if(!document.hidden&&navigator.onLine&&site)synchronize(site);
  },4000);
  setInterval(()=>{
    if(document.hidden||!navigator.onLine)return;
    if(!site)home.refresh();
    for(const s of sites)if(s.id!==site?.id&&needsSync(s))synchronize(s);
  },15000);
  await invitation();
  for(const s of sites)if(s.id!==site?.id&&needsSync(s))synchronize(s);
}
init().catch(e=>{$('foot').textContent='Falha ao abrir os dados. Use o Chrome fora da navegação anônima e atualize a página. '+e.message});
if('serviceWorker' in navigator){
  // Não interrompa fotos, edições ou envios em andamento ao trocar de versão.
  const service=navigator.serviceWorker;
  if(service.controller)service.addEventListener('controllerchange',()=>{
    const link=$('dirUpdate');
    link.classList.add('ready');
    link.textContent='Atualização pronta · Reabrir Fotos CAW';
    link.href='./';
    $('directory').prepend(link);
  });
  service.register('./sw.js',{updateViaCache:'none'}).then(reg=>{
    let lastCheck=Date.now();
    document.addEventListener('visibilitychange',()=>{
      if(document.hidden||!navigator.onLine||Date.now()-lastCheck<300000)return;
      lastCheck=Date.now();
      reg.update().catch(()=>{});
    });
  }).catch(()=>notify('Sem cache offline. Mantenha a página aberta.'));
}

