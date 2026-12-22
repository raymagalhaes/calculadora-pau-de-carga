import { $, icon } from './ui.js';
import { numberOf } from './roteiro.js';

const teamIcon = '<svg viewBox="0 0 24 24" width="23" height="23" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2 20v-1a6 5 0 0 1 6-5h2a6 5 0 0 1 6 5v1M16 4.8a3.5 3.5 0 0 1 0 6.5M18 14.5c2.6.8 4 2.3 4 5.5"/></svg>';
const syncIcon = '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.5 10A8.6 8.6 0 0 0 5 7l-1.5 3M3.5 5v5h5M3.5 14A8.6 8.6 0 0 0 19 17l1.5-3M20.5 19v-5h-5"/></svg>';

let dialog, current, localAction;

function tell(text){
  $('teamFeedback').textContent=text;
}

function resetDialog(){
  $('teamJoinInput').value='';
  $('teamJoin').open=false;
  tell('');
}

export function closeTeam(){
  if(dialog?.open) dialog.close();
}

async function copyLink(){
  const link=current.state.link;
  if(!link)return;
  try{
    await navigator.clipboard.writeText(link);
    if(current.state.link===link)tell('Link copiado.');
  }catch{
    if(!dialog.open || current.state.link!==link)return;
    const input=$('teamLink');
    input.focus();
    input.select();
    input.setSelectionRange(0,link.length);
    tell('Toque e segure o link selecionado para copiar.');
  }
}

async function shareLink(){
  const link=current.state.link;
  if(!link)return;
  if(!navigator.share)return copyLink();
  try{
    await navigator.share({title:'Fotos CAW · '+current.site.name,url:link});
  }catch(error){
    if(error.name!=='AbortError' && current.state.link===link)await copyLink();
  }
}

function pendingButtons(){
  const busy=Boolean(localAction||current.state.busy);
  for(const id of ['teamJoinBtn','teamCreate','teamRefresh','teamSync'])$(id).disabled=busy;
}

async function act(action,value){
  if(localAction||current.state.busy)return;
  localAction=action;
  pendingButtons();
  tell('');
  try{
    if(action==='join')await current.actions.join(value);
    else await current.actions[action]();
  }catch{
    if(!current.state.error)tell('Não foi possível concluir. Verifique a conexão e tente de novo.');
  }finally{
    localAction=null;
    pendingButtons();
  }
}

function setup(){
  $('teamBar').innerHTML=`
    <button type="button" id="teamOpen" aria-label="Equipe" aria-describedby="teamSummary" aria-haspopup="dialog" aria-controls="teamDialog">
      <span class="teamGlyph">${teamIcon}</span>
      <span class="teamName" id="teamName">Equipe</span>
      <span id="teamSummary"></span>
    </button>
    <button type="button" class="btn" id="teamRefresh" aria-label="Sincronizar agora" title="Sincronizar agora">
      ${syncIcon}<span>Sincronizar</span>
    </button>`;
  dialog=document.createElement('dialog');
  dialog.id='teamDialog';
  dialog.setAttribute('aria-labelledby','teamTitle');
  dialog.innerHTML=`
    <div class="spread">
      <h2 id="teamTitle">${teamIcon} Equipe da obra</h2>
      <button type="button" class="round" id="teamClose" aria-label="Fechar equipe">${icon('close')}</button>
    </div>
    <div class="teamInfo">
      <strong id="teamSite"></strong>
      <span id="teamCount"></span>
    </div>
    <div class="teamStatus" role="status">
      <p id="teamMessage"></p>
      <p id="teamError"></p>
    </div>
    <div id="teamLocal" class="stack">
      <p class="teamWarning">Ao criar o link, você envia <strong>todas as fotos desta obra</strong> para a nuvem, incluindo endereço e coordenadas de GPS. As próximas fotos também serão sincronizadas.</p>
      <p>Qualquer pessoa com o link poderá ver as fotos, acompanhar o progresso e adicionar imagens sem login.</p>
      <button class="btn primary" type="button" id="teamCreate">${icon('share')} Criar link da obra</button>
    </div>
    <div id="teamCloud" class="stack">
      <label for="teamLink">Link da obra</label>
      <input id="teamLink" readonly spellcheck="false" autocomplete="off">
      <div class="teamButtons">
        <button class="btn primary" type="button" id="teamShare">${icon('share')} Compartilhar</button>
        <button class="btn" type="button" id="teamCopy">Copiar link</button>
      </div>
      <small id="teamAudience">Quem receber o link poderá ver as fotos, a localização e o progresso, além de adicionar fotos sem login.</small>
      <small id="teamRole"></small>
      <button class="btn" type="button" id="teamSync">${syncIcon} Sincronizar agora</button>
    </div>
    <p id="teamFeedback" role="status"></p>
    <details id="teamJoin">
      <summary>Entrar por link</summary>
      <form id="teamJoinForm" class="stack" autocomplete="off">
        <label for="teamJoinInput">Cole o link que a equipe enviou</label>
        <input id="teamJoinInput" type="text" required inputmode="url" placeholder="https://…" spellcheck="false" autocapitalize="off" autocomplete="off">
        <button class="btn primary" type="submit" id="teamJoinBtn">Entrar</button>
      </form>
    </details>`;
  document.body.append(dialog);
  $('teamOpen').onclick=()=>dialog.showModal();
  $('teamClose').onclick=closeTeam;
  dialog.onclose=resetDialog;
  $('teamCopy').onclick=copyLink;
  $('teamShare').onclick=shareLink;
  $('teamLink').onclick=event=>event.currentTarget.select();
  $('teamCreate').onclick=()=>act('create');
  $('teamRefresh').onclick=$('teamSync').onclick=()=>act('sync');
  $('teamJoinForm').onsubmit=event=>{
    event.preventDefault();
    const value=$('teamJoinInput').value.trim();
    if(!value)return tell('Cole o link da obra para entrar.');
    act('join',value);
  };
}

function setText(id,value){
  const node=$(id);
  if(node.textContent!==value)node.textContent=value;
}

export function renderTeam(site,photos,state,actions){
  if(!dialog)setup();
  if(site.id!==current?.site.id || site.team?.room!==current?.room)resetDialog();
  current={site,state,actions,room:site.team?.room};
  const shared=Boolean(site.team?.room);
  const pending=state.pending||0;
  const waiting=pending===1?'1 pendência':pending+' pendências';
  const time=state.lastSync?new Date(state.lastSync).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'}):'';
  const label=!navigator.onLine?'Sem conexão':state.error?'Verificar conexão':state.busy?'Sincronizando…':
    site.publishPending?'Publicação pendente':!shared?'Só neste aparelho':
    pending?waiting:time?'Atualizada às '+time:'Compartilhada';
  const tone=state.error?'error':state.busy?'busy':!shared?'local':pending?'waiting':'shared';
  $('teamBar').dataset.tone=tone;
  setText('teamName',site.team?.listed?'Obra pública':site.publishPending?'Na fila':'Equipe');
  setText('teamAudience',site.team?.listed?
    'Qualquer pessoa pode abrir esta obra na lista pública, ver fotos e localização e adicionar imagens.':
    'Quem receber o link poderá ver as fotos, a localização e o progresso, além de adicionar fotos sem login.');
  setText('teamSummary',label);
  $('teamSummary').title=state.error||state.message||label;
  setText('teamSite',site.name);
  setText('teamCount',numberOf(photos.length)+(shared&&pending?' · '+waiting:''));
  setText('teamMessage',state.message||(!state.error&&(!pending||state.busy)?label:''));
  setText('teamError',state.error||'');
  $('teamLocal').hidden=shared||site.publishPending;
  $('teamCloud').hidden=!shared;
  $('teamRefresh').hidden=!shared&&!site.publishPending;
  if($('teamLink').value!==(state.link||''))$('teamLink').value=state.link||'';
  $('teamShare').hidden=!navigator.share;
  $('teamShare').disabled=$('teamCopy').disabled=!shared||!state.link;
  $('teamCopy').classList.toggle('primary',!navigator.share);
  setText('teamRole',site.team?.admin?
    'Você criou a obra. Neste navegador, pode excluir fotos, editar a obra e corrigir dados de fotos importadas.':
    'Neste navegador, você pode corrigir as fotos que importar aqui. Só quem criou a obra pode excluir fotos e editar o cadastro.');
  pendingButtons();
}
