import { $, icon } from './ui.js';
import { clean, esc, numberOf, percent } from './roteiro.js';

const refreshIcon='<svg aria-hidden="true" viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.5 10A8.6 8.6 0 0 0 5 7l-1.5 3M3.5 5v5h5M3.5 14A8.6 8.6 0 0 0 19 17l1.5-3M20.5 19v-5h-5"/></svg>';
const legacy=e=>e.kind==='local'||e.kind==='shared';
const scopes={team:'Pública',shared:'Por link',local:'Só neste aparelho',waiting:'Na fila de envio'};

function summary(entry){
  const {filled,total,count}=entry;
  if(!Number.isFinite(filled)||!Number.isFinite(total)||total<=0){
    return '<span class="dir-hint">'+(Number.isFinite(count)?numberOf(count):'Abrir para sincronizar')+'</span>';
  }
  const pct=percent(filled,total);
  return `<span class="dir-progress${filled===total?' dir-done':''}">
    <span class="spread"><span>${filled} de ${total} fotos previstas</span><b>${pct}%</b></span>
    <progress aria-label="Progresso do roteiro" max="${total}" value="${filled}"></progress>
  </span>`;
}

function rowContent(entry,opening){
  const {name,address,kind,template,hasMW,count,filled,pending}=entry;
  const waiting=kind==='waiting'||pending;
  const info=[template==='prime'?'CAW Prime':template==='classic'?'Lista original':''];
  if(hasMW===false)info.push('Sem MW');
  // Fotos extras ou fora do roteiro entram na contagem, mas não no percentual.
  if(Number.isFinite(count)&&Number.isFinite(filled)&&count!==filled)info.push(numberOf(count));
  const scope=scopes[kind]+(pending&&kind!=='waiting'?' · Envio pendente':'');
  const tone=opening?'opening':waiting?'waiting':legacy(entry)?'local':'shared';
  return `<span class="dir-info">
    <strong>${esc(name)}</strong>
    ${address?`<span class="dir-address">${esc(address)}</span>`:''}
    <span class="dir-meta"><b class="dir-${tone}">${opening?'Abrindo…':scope}</b>${info.filter(Boolean).map(label=>' · '+label).join('')}</span>
  </span>${summary(entry)}`;
}

export function setupDirectory({create,join,refresh,open}){
  $('directory').innerHTML=`
    <div class="dir-cover">
      <div><div class="overline">Lista pública</div><h1>Obras</h1></div>
      <button type="button" id="dirCreate" class="btn primary">${icon('plus')}Nova obra</button>
    </div>
    <p class="muted dir-access">Todos podem ver fotos, localização e progresso e adicionar imagens sem login.</p>
    <div class="dir-tools">
      <label class="search">${icon('search')}<input id="dirSearch" type="search" placeholder="Buscar obra" aria-label="Buscar obra ou endereço"></label>
      <button type="button" id="dirRefresh" class="btn" aria-label="Atualizar lista" title="Atualizar lista">${refreshIcon}</button>
      <span id="dirCount" role="status"></span>
    </div>
    <p id="dirNotice" class="notice" role="status" hidden></p>
    <div id="dirRows" class="dir-group" hidden></div>
    <div class="panel empty stack" id="dirEmpty" hidden>
      ${icon('folder')}
      <h2 id="dirEmptyTitle"></h2>
      <p class="muted" id="dirHelp"></p>
      <button type="button" class="btn" id="dirClear">Limpar busca</button>
    </div>
    <section id="dirLegacy" hidden>
      <h2>Fora da lista pública</h2>
      <div id="dirLegacyRows" class="dir-group"></div>
    </section>
    <button type="button" id="dirJoin">Entrar por link</button>
    <a id="dirUpdate" href="./atualizar.html?v=13">Fotos CAW v13 · Atualizar aplicativo</a>`;
  const search=$('dirSearch'), buttons=new Map();
  let state={entries:[],loading:true,opening:null};
  $('dirCreate').onclick=()=>create();
  $('dirJoin').onclick=()=>join();
  $('dirRefresh').onclick=()=>{if(!state.loading)refresh()};
  $('dirClear').onclick=()=>{search.value='';filter();search.focus()};
  search.oninput=filter;

  function filter(){
    const {entries,loading,error,offline}=state;
    const q=clean(search.value.trim());
    let found=0, old=0;
    for(const entry of entries){
      const match=!q||clean(entry.name+' '+(entry.address||'')).includes(q);
      buttons.get(entry.key).node.hidden=!match;
      if(match){found++;if(legacy(entry))old++}
    }
    const unavailable=!q&&!entries.length&&(loading||!!error||offline);
    const label=unavailable?(loading?'Buscando obras…':''):found+(found===1?' obra':' obras');
    if($('dirCount').textContent!==label)$('dirCount').textContent=label;
    $('dirRows').hidden=found===old;
    $('dirLegacy').hidden=!old;
    $('dirEmpty').hidden=found>0||unavailable;
    $('dirEmptyTitle').textContent=q?'Nenhuma obra encontrada':'Nenhuma obra cadastrada';
    $('dirHelp').textContent=q?'Tente outro nome, código ou endereço.':'Crie a primeira obra para iniciar o relatório fotográfico.';
    $('dirClear').hidden=!q;
  }

  // Mantém o mesmo botão por obra durante a sincronização e respeita a ordem da lista.
  function updateGroup(rows,entries,opening){
    let next=rows.firstElementChild;
    for(const entry of entries){
      const {key}=entry;
      if(!buttons.has(key)){
        const node=document.createElement('button');
        node.type='button';
        node.className='dir-entry';
        node.onclick=()=>{if(state.opening!==key)open(key)};
        buttons.set(key,{node});
      }
      const button=buttons.get(key), {node}=button;
      const html=rowContent(entry,opening===key);
      if(button.html!==html){node.innerHTML=html;button.html=html}
      node.setAttribute('aria-busy',String(opening===key));
      if(node!==next)rows.insertBefore(node,next);
      next=node.nextElementSibling;
    }
  }

  return function render({entries=[],loading=false,offline=false,error='',opening=null}){
    state={entries,loading,error,offline,opening};
    $('dirRefresh').setAttribute('aria-busy',String(loading));
    const offlineText=entries.length?'Sem conexão. Abra uma obra salva neste aparelho.':'Sem conexão. Conecte-se para buscar as obras públicas.';
    const message=offline?offlineText:error?.message||error||'';
    $('dirNotice').hidden=!message;
    if($('dirNotice').textContent!==message)$('dirNotice').textContent=message;

    const keys=new Set(entries.map(e=>e.key));
    for(const [key,{node}] of buttons){
      if(!keys.has(key)){node.remove();buttons.delete(key)}
    }
    const focused=document.activeElement;
    updateGroup($('dirRows'),entries.filter(e=>!legacy(e)),opening);
    updateGroup($('dirLegacyRows'),entries.filter(legacy),opening);
    filter();
    if(focused!==document.activeElement&&$('directory').contains(focused))focused.focus({preventScroll:true});
  };
}
