import { $,icon,notify,fail,download } from './ui.js';
import { progress,groups,clean,pad,esc,caption,numberOf,orderedPhotos } from './roteiro.js';
import { listSites, putSite, listPhotos, deletePhoto, deleteSite, queueDelete } from './storage.js';
import { createTeam, joinTeam, refreshTeam, teamLink, fetchImage } from './team-sync.js';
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
const key = 'fotos-caw:'+new URL('.',import.meta.url).pathname;
const sheet = $('sheet');
let sites=[], site, photos=[], rows=[], page='checklist', stage=0, preview;
const newSite = (name='Minha obra',template='prime')=>({id:crypto.randomUUID(),name,address:'',template,hasMW:true,skipped:[]});
const pending = row=>!row.done && !row.skipped;
const guest = s=>!!s?.team&&!s.team.admin;
const syncStates=new Map();
function stateFor(id){
  if(!syncStates.has(id))syncStates.set(id,{});
  return syncStates.get(id);
}
function drawTeam(){
  if(!site)return;
  const pending=site.team?photos.filter(p=>!p.remote).length+
    Number(!!site.team.dirty)+(site.team.removed?.length||0):0;
  renderTeam(site,photos,{...stateFor(site.id),pending,link:teamLink(site)},{
    create:()=>connect(),join:link=>connect(link),sync:()=>synchronize(site)
  });
}
async function connect(link){
  const original=site, state=stateFor(original.id);
  state.busy=true;
  state.error='';
  state.message=link?'Abrindo a obra…':'Criando o link…';
  drawTeam();
  let connected;
  try{
    connected=link?await joinTeam(link):await createTeam(original);
    sites=await listSites();
    if(link){
      closeTeam();
      if(sheet.open)sheet.close();
      await choose(connected,false);
      notify('Obra compartilhada · '+connected.name);
    }else if(site.id===original.id){
      site=connected;
      render();
    }
    if(link&&location.hash.startsWith('#obra='))history.replaceState(null,'',location.pathname+location.search);
  }catch(e){
    state.error=e.message;
    if(!$('teamDialog').open)fail(e);
  }finally{
    state.busy=false;
    state.message='';
    drawTeam();
  }
  if(connected)synchronize(connected);
}
async function reconcile(id){
  const latest=await listSites();
  sites=latest;
  const next=sites.find(s=>s.id===id);
  if(!next||site.id!==id||!next.team)return;
  if(JSON.stringify(next.team)===JSON.stringify(site.team))return;
  // A captura e a preparação do ZIP continuam com a seleção original.
  if($('camera').open||$('options')?.querySelector('progress'))return;
  const list=await listPhotos(id);
  if(site.id!==id||$('camera').open||$('options')?.querySelector('progress'))return;
  site=next;
  photos=list;
  syncCaptions();
  if(stage&&!groups(site).some(([key])=>key===stage))stage=0;
  render();
}
async function synchronize(current,again=false){
  if(!current?.team)return;
  const id=current.id, state=stateFor(id);
  if(state.busy){if(again)state.repeat=true;return}
  state.busy=true;
  state.error='';
  state.message='Atualizando a obra…';
  if(site.id===id)drawTeam();
  try{
    await refreshTeam(id,message=>{
      state.message=message;
      if(site.id===id)drawTeam();
    });
    state.lastSync=Date.now();
  }catch(e){state.error=e.message}
  finally{
    try{await reconcile(id)}catch(e){state.error=e.message}
    state.busy=false;
    state.message='';
    if(site.id===id)drawTeam();
    if(state.repeat){state.repeat=false;synchronize(current)}
  }
}
function resumeSync(){
  if(document.hidden||!site)return;
  for(const s of sites)if(s.team)synchronize(s);
}
async function invitation(){
  if(!location.hash.startsWith('#obra=')||$('camera').open)return;
  await connect(location.href);
}
function hiddenNotice(){
  const hidden=photos.length-rows.reduce((n,r)=>n+r.shots.length,0);
  return hidden?'<p class="notice">'+numberOf(hidden)+' de MW fora do relatório. Marque “Torre com MW” no roteiro para incluir de novo.</p>':'';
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
async function choose(next,update=true){
  const list=await listPhotos(next.id);
  photos=list;
  site=next;
  syncCaptions();
  try{localStorage.setItem(key,site.id)}catch{}
  reset();
  go('checklist');
  if(update)synchronize(site,true);
}
function syncCaptions(){
  for(const p of photos){
    p.meta.site=site.name;
    p.meta.address=site.address||'';
    p.meta.addressSource=site.addressSource;
    p.meta.caption=caption(p.meta);
  }
}
function cameraAddressChanged(updated){
  sites=sites.map(s=>s.id===updated.id?updated:s);
  synchronize(updated,true);
  if(site.id!==updated.id)return;
  site.address=updated.address;
  site.addressSource=updated.addressSource;
  site.team=updated.team;
  syncCaptions();
  render();
}
function render(){
  rows=progress(site,photos);
  drawTeam();
  for(const [id] of pages) $(id).hidden=id!==page;
  $('tabs').innerHTML=pages.map(([id,label,img])=>'<button data-page="'+id+'" aria-current="'+(id===page?'page':'false')+'">'+icon(img)+label+'</button>').join('');
  const total=rows.reduce((n,r)=>n+(r.skipped?0:r.slots.length),0);
  const filled=rows.reduce((n,r)=>n+r.filled,0);
  const pct=filled===total?100:Math.floor(filled*100/total);
  const next=rows.find(r=>(!stage||stage===r.stage)&&pending(r))||rows.find(pending);
  $('hero').innerHTML='<div class="heroInfo"><div class="overline">Relatório de torre</div><h1><button id="edit" title="Editar obra"><span>'+esc(site.name)+'</span>'+icon('edit')+'</button></h1>'+
    '<div class="progressLabel"><span><b>'+filled+'</b> de '+total+' fotos previstas</span><b>'+pct+'%</b></div><progress value="'+filled+'" max="'+total+'"></progress></div>'+
    (page==='checklist'?'<button class="btn primary" id="resume">'+(next?icon('camera')+(photos.length?'Continuar':'Fotografar'):icon('share')+'Enviar fotos')+'</button>':'');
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
    $('send').innerHTML='<h2>Enviar pelo WhatsApp</h2>'+hiddenNotice()+'<section id="options"></section>';
    sendPanel($('options'),site,orderedPhotos(rows),rows,notify);
  }
  if(page!=='send') $('send').replaceChildren();
  $('foot').textContent=site.team?'Obra compartilhada. Mantenha o app aberto e conectado até concluir os envios.':'Fotos salvas só neste navegador. Exporte uma cópia antes de limpar os dados do site.';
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
      '<div class="tiles">'+[...r.shots].sort((a,b)=>a.slot-b.slot).map(p=>'<div>'+shot(p)+'<small>'+esc(p.meta.variant||'Foto')+'</small></div>').join('')+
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
  if(preview)URL.revokeObjectURL(preview);
  preview=null;
  if ($('toast').parentElement===sheet) document.body.append($('toast'));
  sheet.replaceChildren();
};
function siteList(){
  modal('Obras neste aparelho','<div class="stack">'+sites.map(s=>'<button class="btn site" data-site="'+s.id+'"><span>'+esc(s.name)+(s.address?'<small>'+esc(s.address)+'</small>':'')+'<small>'+modelLabel(s)+(s.hasMW===false?' · Sem MW':'')+(s.team?' · Equipe':'')+'</small></span>'+icon(site.id===s.id?'check':'next')+'</button>').join('')+
    '<button class="btn primary" id="new">'+icon('plus')+'Nova obra</button><button class="btn" id="rename">Editar obra atual</button></div>');
  $('new').onclick=()=>editSite(null);
  $('rename').hidden=guest(site);
  $('rename').onclick=()=>editSite(site);
}
function editSite(current,thenShoot){
  if(guest(current))return;
  const locked=current&&(photos.length>0||current.team);
  modal(current?'Dados da obra':'Nova obra','<form id="form" class="stack"><label>Nome ou código da obra<input id="name" maxlength="72" required placeholder="Digite o nome da obra" value="'+esc(current?.name==='Minha obra'?'':current?.name||'')+'"></label>'+
    '<div class="addressField"><label for="address">Endereço completo da obra</label>'+
    '<textarea id="address" rows="3" maxlength="260" placeholder="Rua ou estrada, número, complemento, bairro, cidade/UF e CEP">'+esc(current?.address||'')+'</textarea>'+
    '<button type="button" class="btn" id="locate">Buscar pelo GPS</button>'+
    '<small id="addressStatus" role="status"></small>'+
    '<small>Se o campo estiver vazio, a câmera busca o endereço ao receber o GPS. A busca envia as coordenadas ao Photon. Dados © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>.</small>'+
    (locked?'<small>Ao salvar, o endereço vale também para as fotos já tiradas nesta obra.</small>':'')+'</div>'+
    '<label>Roteiro<select id="model" '+(locked?'disabled':'')+'>'+Object.entries(models).map(([v,title])=>'<option value="'+v+'">'+title+'</option>').join('')+'</select></label>'+
    '<label class="toggle"><input id="hasMW" type="checkbox" '+(current?.hasMW===false?'':'checked')+'> Torre com MW</label>'+
    '<strong id="modelTotal" aria-live="polite"></strong>'+
    '<p class="muted">'+(locked?'Desmarcar MW retira essas fotos do envio e mantém os arquivos no aparelho.':'O CAW Prime organiza o RF por setor. A lista original segue os 55 itens escritos.')+'</p>'+
    '<button class="btn primary">'+(thenShoot?'Salvar e fotografar':'Salvar obra')+'</button>'+
    (current&&!current.team&&sites.length>1?'<button type="button" class="danger" id="removeSite">Excluir esta obra</button>':'')+'</form>');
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
      await choose(sites[0]);
      sheet.close();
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
  if(!bypass&&!site.team&&site.name==='Minha obra'&&!photos.length)return editSite(site,id);
  openCamera(site,photos,id,()=>{render();synchronize(site,true)},cameraAddressChanged);
}
async function view(p){
  if(!p)return;
  const blob=await fetchImage(p.id);
  if(site.id!==p.siteId||!photos.some(v=>v.id===p.id)||sheet.open||$('camera').open)return;
  preview=URL.createObjectURL(blob);
  modal('Foto '+pad(p.meta.item)+' · '+(p.meta.variant||'Detalhes'),'<div class="stack"><div class="viewer"><img src="'+preview+'" alt="Foto da obra"><div class="caption">'+esc(p.meta.caption)+'</div></div>'+
    '<label class="toggle"><input id="showSub" type="checkbox" checked> Mostrar legenda na cópia</label><div class="actions"><button id="get" class="btn">Baixar JPG</button><button id="sharePhoto" class="btn primary">'+icon('share')+'Compartilhar</button></div>'+
    '<button id="remove" class="danger">Excluir foto</button></div>');
  const update=async()=>{
    const visible=$('showSub').checked;
    const button=$('sharePhoto'), get=$('get');
    document.querySelector('.viewer .caption').hidden=!visible;
    button.disabled=get.disabled=true;
    try{
      const jpg=await tagJPEG(visible?await stamp(blob,p.meta.caption):blob,p.meta);
      const file=new File([jpg],photoName(p.meta,p.id)+'.jpg',{type:'image/jpeg'});
      if(!$('showSub')||visible!==$('showSub').checked)return;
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
    if(site.id!==next.id)return;
    site=next;
    if(stage&&!groups(site).some(([id])=>id===stage))stage=0;
    render();
    synchronize(site,true);
    if(!site.hasMW&&hiddenNotice())notify('Fotos de MW mantidas no aparelho e retiradas do envio.');
  }catch(e){input.checked=site.hasMW!==false;fail(e)}
  finally{input.disabled=guest(site)}
};
$('sites').onclick=()=>{if(site)siteList()};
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
      site=next;render();
      synchronize(site,true);
    }
    if(d.site){await choose(sites.find(x=>x.id===d.site));sheet.close()}
    if(d.view)await view(photos.find(x=>x.id===d.view));
  }catch(e){fail(e)}
});
async function init(){
  sites=await listSites();
  if(!sites.length){const first=newSite();await putSite(first);sites=[first]}
  let last;
  try{last=localStorage.getItem(key)}catch{}
  await choose(sites.find(s=>s.id===last)||sites[0],false);
  window.addEventListener('hashchange',invitation);
  $('camera').addEventListener('close',()=>{
    if(location.hash.startsWith('#obra='))invitation();
    else if(site.team)reconcile(site.id).catch(fail);
  });
  await invitation();
  window.addEventListener('online',resumeSync);
  document.addEventListener('visibilitychange',resumeSync);
  setInterval(()=>{if(!document.hidden&&site.team)synchronize(site)},15000);
  resumeSync();
}
init().catch(e=>{$('foot').textContent='Falha ao abrir os dados. Use o Chrome fora da navegação anônima e atualize a página. '+e.message});
if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>notify('Sem cache offline. Mantenha a página aberta.'));

