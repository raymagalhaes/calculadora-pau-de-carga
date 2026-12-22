import { $,icon,notify,fail,download } from './ui.js';
import { progress,groups,clean,pad,esc,caption,numberOf } from './roteiro.js';
import { listSites, putSite, listPhotos, getBlob, deletePhoto, deleteSite } from './storage.js';
import { openCamera } from './camera.js';
import { sendPanel } from './send.js';
import { tagJPEG } from './metadata.js';
import { photoName } from './export.js';
import { stamp } from './imaging.js';

const pages = [['checklist','Roteiro','list'],['gallery','Fotos','image'],['send','Enviar','share']];
const models = {prime:'CAW Prime · 87 itens',classic:'Lista original · 55 itens'};
const key = 'fotos-caw:'+new URL('.',import.meta.url).pathname;
const sheet = $('sheet');
let sites=[], site, photos=[], rows=[], page='checklist', stage=0, preview;
const newSite = (name='Minha obra',template='prime')=>({id:crypto.randomUUID(),name,template,skipped:[]});
const pending = row=>!row.done && !row.skipped;
const ordered = ()=>[...photos].sort((a,b)=>a.meta.item-b.meta.item || a.slot-b.slot ||
    (a.meta.capturedAt||'').localeCompare(b.meta.capturedAt||''));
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
async function choose(next){
  const list=await listPhotos(next.id);
  photos=list;
  site=next;
  for(const p of photos){
    p.meta.site=site.name;
    p.meta.caption=caption(p.meta);
  }
  try{localStorage.setItem(key,site.id)}catch{}
  reset();
  go('checklist');
}
function render(){
  rows=progress(site,photos);
  for(const [id] of pages) $(id).hidden=id!==page;
  $('tabs').innerHTML=pages.map(([id,label,img])=>'<button data-page="'+id+'" aria-current="'+(id===page?'page':'false')+'">'+icon(img)+label+'</button>').join('');
  const total=rows.reduce((n,r)=>n+(r.skipped?0:r.slots.length),0);
  const filled=rows.reduce((n,r)=>n+r.filled,0);
  const pct=filled===total?100:Math.floor(filled*100/total);
  const next=rows.find(pending);
  $('hero').innerHTML='<div class="heroInfo"><div class="overline">Relatório de torre</div><h1><button id="edit" title="Editar obra"><span>'+esc(site.name)+'</span>'+icon('edit')+'</button></h1>'+
    '<div class="progressLabel"><span><b>'+filled+'</b> de '+total+' fotos previstas</span><b>'+pct+'%</b></div><progress value="'+filled+'" max="'+total+'"></progress></div>'+
    (page==='checklist'?'<button class="btn primary" id="resume">'+(next?icon('camera')+(photos.length?'Continuar':'Fotografar'):icon('share')+'Enviar fotos')+'</button>':'');
  $('edit').onclick=()=>editSite(site);
  if($('resume')) $('resume').onclick=()=>next?shoot(next.id):go('send');
  if(page==='checklist') renderList();
  else if(page==='gallery') renderPhotos();
  else{
    $('send').innerHTML='<h2>Enviar pelo WhatsApp</h2><section id="options"></section>';
    sendPanel($('options'),site,ordered(),rows,notify);
  }
  if(page!=='send') $('send').replaceChildren();
  $('foot').textContent='Fotos salvas só neste navegador. Exporte uma cópia antes de limpar os dados do site.';
}
function renderList(){
  const sections=[[0,'Todas as etapas'],...groups(site)];
  $('stage').innerHTML=sections.map(([id,title])=>'<option value="'+id+'">'+title+'</option>').join('');
  $('stage').value=stage;
  $('stages').innerHTML='<h3>Etapas</h3>'+sections.map(([id,title])=>{
    const part=rows.filter(r=>!id||r.stage===id);
    return '<button data-stage="'+id+'" class="'+(id===stage?'selected':'')+'">'+title+'<small>'+part.filter(r=>!pending(r)).length+'/'+part.length+'</small></button>';
  }).join('')+'<div class="hint">'+models[site.template]+'</div>';
  const q=clean($('query').value.trim()), status=$('status').value;
  const filtered=rows.filter(r=>(!stage||r.stage===stage)&&(!status||pending(r)===(status==='open'))&&
    clean(pad(r.id)+' '+r.title+' '+r.detail).includes(q));
  $('rows').innerHTML=sections.slice(1).map(([id,title])=>{
    const part=filtered.filter(r=>r.stage===id);
    if(!part.length)return '';
    return '<section class="group"><h2>'+title+'</h2><div class="rows">'+part.map(r=>
      '<article class="row '+(r.skipped?'skipped':'')+'"><div class="entry">'+
       '<button data-shoot="'+r.id+'" class="subject"><span class="num '+(r.done?'done':'')+'">'+(r.done?icon('check'):pad(r.id))+'</span>'+
       '<span>'+esc(r.title)+(r.detail?'<small>'+esc(r.detail)+'</small>':'')+'</span></button>'+
       '<span class="count '+(r.done?'complete':'')+'">'+(r.skipped?'N/A':r.filled+'/'+r.slots.length)+'</span>'+
       '<button class="camBtn" data-shoot="'+r.id+'" aria-label="Fotografar '+esc(r.title)+'">'+icon('camera')+'</button></div>'+
       (r.shots.length?'<div class="thumbs">'+r.shots.map(shot).join('')+'</div>':'')+
       (r.optional&&!r.shots.length?'<button class="skip" data-skip="'+r.id+'">'+(r.skipped?'Incluir no relatório':'Não se aplica ao projeto')+'</button>':'')+
      '</article>').join('')+'</div></section>';
  }).join('')||'<div class="panel stack empty">Nenhum item com esses filtros.<button class="btn" id="clear">Limpar filtros</button></div>';
  if($('clear'))$('clear').onclick=()=>{reset();renderList()};
}
function renderPhotos(){
  $('gallery').innerHTML='<div class="spread"><h2>Fotos da obra</h2><span class="tag">'+numberOf(photos.length)+'</span></div>'+
    (photos.length?rows.filter(r=>r.shots.length).map(r=>'<section class="group"><h3>'+pad(r.id)+' · '+esc(r.title)+'</h3>'+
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
  modal('Obras neste aparelho','<div class="stack">'+sites.map(s=>'<button class="btn site" data-site="'+s.id+'"><span>'+esc(s.name)+'<small>'+models[s.template]+'</small></span>'+icon(site.id===s.id?'check':'next')+'</button>').join('')+
    '<button class="btn primary" id="new">'+icon('plus')+'Nova obra</button><button class="btn" id="rename">Editar obra atual</button></div>');
  $('new').onclick=()=>editSite(null);
  $('rename').onclick=()=>editSite(site);
}
function editSite(current,thenShoot){
  const locked=current&&photos.length>0;
  modal(current?'Dados da obra':'Nova obra','<form id="form" class="stack"><label>Nome ou código da obra<input id="name" maxlength="72" required placeholder="Digite o nome da obra" value="'+esc(current?.name==='Minha obra'?'':current?.name||'')+'"></label>'+
    '<label>Roteiro<select id="model" '+(locked?'disabled':'')+'>'+Object.entries(models).map(([v,title])=>'<option value="'+v+'">'+title+'</option>').join('')+'</select></label>'+
    '<p class="muted">'+(locked?'Crie uma nova obra para usar o outro roteiro.':'O modelo CAW Prime segue a gravação do app. A lista original segue os 55 itens escritos.')+'</p>'+
    '<button class="btn primary">'+(thenShoot?'Salvar e fotografar':'Salvar obra')+'</button>'+
    (current&&sites.length>1?'<button type="button" class="danger" id="removeSite">Excluir esta obra</button>':'')+'</form>');
  $('model').value=current?.template||'prime';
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
    if(current?.template!==next.template)next.skipped=[];
    event.submitter?.setAttribute('disabled','');
    try{
      await putSite(next);
      sites=await listSites();
      await choose(next);
      sheet.close();
      if(thenShoot)shoot(current?.template===next.template?thenShoot:1,true);
    }catch(e){fail(e);event.submitter?.removeAttribute('disabled')}
  };
}
function shoot(id,bypass=false){
  if(!bypass&&site.name==='Minha obra'&&!photos.length)return editSite(site,id);
  openCamera(site,photos,id,render);
}
async function view(p){
  const blob=await getBlob(p.id);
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
  $('remove').onclick=async()=>{
    if(!confirm('Excluir esta foto do aparelho?'))return;
    try{
      await deletePhoto(p.id);
      photos=photos.filter(x=>x.id!==p.id);
      sheet.close();render();
    }catch(e){fail(e)}
  };
  update();
}
$('query').oninput=$('status').onchange=renderList;
$('stage').onchange=()=>{stage=Number($('stage').value);renderList()};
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
      renderList();
      window.scrollTo(0,0);
    }
    if(d.skip){
      const r=findRow(+d.skip);
      const next={...site,skipped:r.skipped?site.skipped.filter(x=>x!==r.id):[...site.skipped,r.id]};
      await putSite(next);
      sites=await listSites();
      site=next;render();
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
  await choose(sites.find(s=>s.id===last)||sites[0]);
}
init().catch(e=>{$('foot').textContent='Falha ao abrir os dados. Use o Chrome fora da navegação anônima e atualize a página. '+e.message});
if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>notify('Sem cache offline. Mantenha a página aberta.'));

