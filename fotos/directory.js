import { fail } from './ui.js';
import { progress } from './roteiro.js';
import { listPhotos, listSites } from './storage.js';
import { joinTeam, publicDirectory, teamLink } from './team-sync.js';
import { setupDirectory } from './directory-ui.js';

function summary(site,shots,count){
  const rows=progress(site,shots);
  const filled=rows.reduce((n,r)=>n+r.filled,0);
  const total=rows.reduce((n,r)=>n+(r.skipped?0:r.slots.length),0);
  return {filled,total,count};
}

function publicEntry({room,site,positions,count}){
  const shots=positions.map(n=>({meta:{item:Math.floor(n/100)},slot:n%100}));
  return {...site,...summary(site,shots,count),key:room,kind:'team'};
}

export function directory({create,join,choose}){
  let visible=false, generation=0, selection=0, loading=false, retry=false;
  let error='', opening=null, onlineEntries=[], localEntries=[], known=new Map();
  const render=setupDirectory({create,join,refresh,open});

  function draw(){
    if(!visible)return;
    const entries=new Map(navigator.onLine?onlineEntries.map(e=>[e.key,e]):[]);
    for(const entry of localEntries){
      if(!entries.has(entry.key)||entry.pending)entries.set(entry.key,entry);
    }
    render({entries:[...entries.values()],loading,opening,error,offline:!navigator.onLine});
  }

  async function open(key){
    if(!visible||opening===key)return;
    const attempt=++selection;
    opening=key;
    const turn=generation;
    draw();
    try{
      const local=known.get(key);
      const next=local||await joinTeam(teamLink({team:{room:key}}));
      if(visible&&turn===generation&&attempt===selection)await choose(next);
    }catch(e){if(visible&&turn===generation&&attempt===selection)fail(e)}
    finally{if(turn===generation&&attempt===selection){opening=null;draw()}}
  }

  async function readLocal(turn){
    const sites=await listSites();
    const map=new Map(), entries=[];
    for(const site of sites){
      if(turn!==generation)return;
      const key=site.team?.room||site.id;
      const photos=await listPhotos(site.id);
      // A versão anterior criava uma obra vazia ao abrir o aplicativo.
      if(!site.team&&!site.publishPending&&site.name==='Minha obra'&&!site.address&&
         !photos.length&&site.template==='prime'&&site.hasMW&&!site.skipped.length)continue;
      const pending=!!(site.publishPending||site.team&&(site.team.dirty||
        site.team.removed?.length||Object.keys(site.team.edits||{}).length||photos.some(p=>!p.remote)));
      const kind=site.publishPending?'waiting':site.team?.listed?'team':site.team?'shared':'local';
      entries.push({...site,...summary(site,photos,photos.length),key,kind,pending});
      map.set(key,site);
    }
    if(turn!==generation)return;
    localEntries=entries;
    known=map;
    draw();
  }

  async function refresh(local=false){
    if(!visible)return;
    if(loading&&navigator.onLine){retry=true;return}
    if(!navigator.onLine){generation++;opening=null;retry=false}
    const turn=generation;
    loading=true;
    error='';
    draw();
    const saved=local?readLocal(turn).catch(fail):null;
    try{
      if(navigator.onLine){
        const entries=await publicDirectory();
        if(turn===generation)onlineEntries=entries.map(publicEntry);
      }
    }catch{
      if(turn===generation)error='Não foi possível atualizar a lista. Confira a conexão e toque em atualizar.';
    }finally{
      await saved;
      if(turn===generation){
        loading=false;
        draw();
        if(retry){retry=false;refresh(true)}
      }
    }
  }
  return {
    show(){
      generation++;
      visible=true;
      loading=retry=false;
      opening=null;
      refresh(true);
    },
    hide(){
      visible=false;
      generation++;
    },
    refresh
  };
}
