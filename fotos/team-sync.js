import {
  listSites, putSite, attachTeam, uploadsFor, getPhoto, getBlob, cacheImage,
  applyRemote, ackSettings, ackDelete
} from './storage.js';

const service='https://fotos-caw-equipe.giddycourt128.chatgpt.site/api/';
const app='https://raymagalhaes.github.io/calculadora-pau-de-carga/fotos/';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const offline='Sem conexão com a equipe. As fotos salvas neste aparelho serão enviadas quando o app estiver online.';
const lookup=async id=>(await listSites()).find(s=>s.id===id);
const byRoom=async room=>(await listSites()).find(s=>s.team?.room===room);
const exclusive=(key,work)=>navigator.locks?navigator.locks.request('fotos-caw:'+key,work):work();

function settings({name,template,address,addressSource,hasMW,skipped}){
  return {name,template,address,addressSource,hasMW,skipped};
}

async function request(action, data, image){
  if(navigator.onLine===false)throw new Error(offline);
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),image||action==='image'?120000:25000);
  try{
    let body=JSON.stringify(data);
    if(image){
      const form=new FormData();
      form.append('data',body);
      form.append('image',image,'foto.jpg');
      body=form;
    }
    const response=await fetch(service+action,{method:'POST',body,credentials:'omit',
      referrerPolicy:'no-referrer',cache:'no-store',signal:controller.signal});
    if(!response.ok){
      const err=await response.json().catch(()=>null);
      throw new Error(err?.error||'Não foi possível sincronizar a obra. Tente novamente.');
    }
    if(action==='image'){
      const blob=await response.blob();
      if(!blob.size||blob.type!=='image/jpeg')throw new Error('Não foi possível baixar a foto da equipe.');
      return blob;
    }
    return await response.json();
  }catch(e){
    if(e.name==='TypeError'||e.name==='AbortError'||e.name==='SyntaxError')throw new Error(offline);
    throw e;
  }finally{clearTimeout(timer)}
}

export function teamLink(site){
  return site.team?.room?app+'#obra='+site.team.room:'';
}

export async function publicDirectory(){
  const all=[];
  let before;
  do{
    const page=await request('directory',{before});
    all.push(...page.entries);
    before=page.before;
  }while(before);
  return all;
}

export async function createTeam(site){
  const local=await lookup(site.id);
  if(!local)throw new Error('Obra não encontrada neste aparelho.');
  if(local.team)return local;
  const team=await request('create',{site:settings(local)});
  if(!uuid.test(team.room)||!uuid.test(team.admin))throw new Error('O serviço não retornou um convite válido.');
  return attachTeam(site.id,team,local);
}

export async function joinTeam(text){
  const link=String(text).trim(), start=app+'#obra=';
  const room=link.slice(start.length);
  if(!link.startsWith(start)||!uuid.test(room))throw new Error('Confira o link completo da obra.');
  return exclusive('join:'+room,async()=>{
    const known=await byRoom(room);
    if(known)return known;
    const first=await request('sync',{room,cursor:0});
    // O identificador local aparece no relatório exportado e independe do convite.
    const site=await byRoom(room)||await putSite({...first.site,id:crypto.randomUUID(),team:{room}});
    return applyRemote(site.id,room,first);
  });
}

export async function refreshTeam(siteId,progress=()=>{}){
  return exclusive(siteId,()=>exchange(siteId,progress));
}
async function exchange(siteId,progress){
  let site=await lookup(siteId);
  if(site?.publishPending&&!site.team)site=await createTeam(site);
  if(!site?.team)return {site,changed:false};
  const {room,admin}=site.team;
  let changed=false;
  if(site.team.dirty){
    const sent=settings(site);
    const {rev}=await request('settings',{room,admin,site:sent});
    site=await ackSettings(siteId,sent,rev);
    changed=true;
  }
  for(const id of site.team.removed||[]){
    await request('remove',{room,admin,id});
    site=await ackDelete(siteId,id);
    changed=true;
  }
  if(site.publishPending){
    progress('Publicando a obra…');
    await request('publish',{room,admin});
  }
  // Primeiro buscar exclusões e envios já confirmados pelo servidor. Assim,
  // repetir uma transferência interrompida não duplica fotos nem as restaura.
  async function pull(){
    let more;
    do{
      const {cursor,rev}=site.team;
      const page=await request('sync',{room,cursor});
      if(page.rev!==rev||page.cursor!==cursor||page.listed&&!site.team.listed){
        site=await applyRemote(siteId,room,page);
        changed=true;
      }
      more=page.more;
    }while(more);
  }
  await pull();
  const waiting=site.team.uploads??await uploadsFor(siteId);
  for(const [i,id] of waiting.entries()){
    const photo=await getPhoto(id);
    if(!photo||photo.remote||photo.siteId!==siteId)continue;
    const {slot,thumb,meta}=photo;
    progress('Enviando foto '+(i+1)+' de '+waiting.length+'…');
    const blob=await getBlob(id);
    await request('upload',{room,editor:photo.editKey,photo:{id,slot,thumb,meta}},blob);
    if((i+1)%5===0||i===waiting.length-1)await pull();
  }
  for(const id of Object.keys(site.team.edits||{})){
    const photo=await getPhoto(id);
    if(!photo?.remote||photo.siteId!==siteId||photo.meta.source!=='gallery')continue;
    progress('Atualizando dados da foto…');
    await request('edit',{room,admin,editor:photo.editKey,id,slot:photo.slot,meta:photo.meta});
    await pull();
  }
  return {site,changed};
}

export async function fetchImage(id){
  try{return await getBlob(id)}
  catch(e){
    const photo=await getPhoto(id);
    if(!photo?.remote)throw e;
    const site=await lookup(photo.siteId);
    if(!site?.team)throw e;
    const image=await request('image',{room:site.team.room,id});
    // Ainda é possível visualizar e exportar se o aparelho estiver cheio.
    await cacheImage(id,image).catch(()=>{});
    return image;
  }
}
