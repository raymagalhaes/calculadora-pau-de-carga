import { fetchImage as getBlob } from './team-sync.js';
import { tagJPEG } from './metadata.js';
import { stamp } from './imaging.js';
import { packageReport, photoName } from './export.js';
import { photoPDF } from './photo-pdf.js';
import { applyCaption, numberOf } from './roteiro.js';
import { download } from './ui.js';

function element(tag, css, text = '') {
  const el = document.createElement(tag);
  el.className = css;
  el.textContent = text;
  return el;
}

function button(label, action, style = '') {
  const el = element('button', 'btn ' + style, label);
  el.type = 'button';
  el.onclick = action;
  return el;
}

function canShare(files) {
  try {
    return !!navigator.share && (!navigator.canShare || navigator.canShare({ files }));
  } catch {
    return false;
  }
}

// Preencha cada lote até o limite aceito pelo aparelho, mantendo a ordem.
export function shareGroups(files, accepts = canShare, start = 1) {
  const result = [];
  for (let i = 0; i < files.length;) {
    let low = 1, high = files.length - i;
    if (accepts(files.slice(i))) low = high;
    while (low < high) {
      const count = Math.ceil((low + high) / 2);
      if (accepts(files.slice(i, i + count))) low = count;
      else high = count - 1;
    }
    result.push({ files:files.slice(i, i + low), start:start + i });
    i += low;
  }
  return result;
}

function size(files) {
  const mb = files.reduce((sum, f) => sum + f.size, 0) / 1_000_000;
  return mb < 0.1 ? '< 0,1 MB' : mb.toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' MB';
}

function ready(target, files, zip, notify) {
  const batches = shareGroups(files);
  const instruction = 'No WhatsApp, toque em Anexar → Documento e escolha o ZIP baixado.';
  function show(index, message = '') {
    const batch = batches[index];
    const current = batch.files;
    const single = current.length === 1;
    const available = canShare(current);
    const status = element('p', 'muted', message || (available
      ? 'Escolha o WhatsApp e confirme o destinatário na tela de compartilhamento.'
      : zip ? instruction : 'Salve a foto e anexe no WhatsApp pela galeria.'));
    status.setAttribute('role', 'status');
    const actions = element('div', 'actions');
    target.replaceChildren();
    if (batches.length > 1) {
      const picker = element('select', 'btn');
      picker.setAttribute('aria-label', 'Selecionar lote de fotos');
      batches.forEach((b, i) => {
        const end = b.start + b.files.length - 1;
        const range = b.files.length > 1 ? 'Fotos ' + b.start + '–' + end : 'Foto ' + b.start;
        picker.add(new Option((b.done ? '✓ ' : '') + (i + 1) + '/' + batches.length +
          ' · ' + range + ' · ' + size(b.files), i));
      });
      picker.selectedIndex = index;
      picker.onchange = () => show(picker.selectedIndex);
      target.append(picker);
    } else {
      target.append(element('strong', '', (zip ? 'ZIP pronto' : numberOf(files.length)) + ' · ' + size(files)));
    }
    target.append(actions, status);

    function split() {
      const middle = Math.ceil(current.length / 2);
      batches.splice(index, 1, ...shareGroups(current.slice(0, middle), canShare, batch.start),
        ...shareGroups(current.slice(middle), canShare, batch.start + middle));
      show(index, 'Lote dividido. Selecione e compartilhe um lote por vez.');
    }

    // A chamada precisa de um novo toque depois do processamento assíncrono.
    async function share() {
      for (const el of target.querySelectorAll('button,select')) el.disabled = true;
      try {
        await navigator.share({ files: current });
        batch.done = true;
        const next = batches.findIndex(b => !b.done);
        const text = 'Confira o envio no WhatsApp.' + (next < 0 ? '' : ' Próximo lote selecionado.');
        show(next < 0 ? index : next, text);
      } catch (error) {
        if (error.name === 'AbortError') {
          show(index, 'Compartilhamento cancelado. Você pode tentar de novo.');
        } else {
          show(index, 'Não foi possível compartilhar. ' + (zip ? 'Baixe o ZIP. ' + instruction
            : single ? 'Baixe a foto e anexe no WhatsApp.' : 'Divida o lote e tente novamente.'));
        }
      }
    }
    if (available) {
      const label = zip ? 'Compartilhar ZIP' : batches.length > 1 ? 'Compartilhar lote' : 'Compartilhar fotos';
      actions.append(button(batch.done ? 'Compartilhar de novo' : label, share, 'green'));
    }
    if (single) {
      actions.append(button(zip ? 'Baixar ZIP' : 'Baixar foto', () => {
        download(current[0]);
        status.textContent = zip ? instruction : 'Escolha a foto baixada ao anexar no WhatsApp.';
        notify('Download solicitado.');
      }, available ? '' : 'primary'));
    } else {
      actions.append(button('Dividir lote', split));
    }
  }
  show(0);
}

function readyPDF(target,file,count) {
  const instruction='Baixe o PDF e, no WhatsApp, escolha Anexar → Documento.';
  const status=element('p','muted');
  status.setAttribute('role','status');
  const actions=element('div','actions pdfActions');
  const share=button('Compartilhar PDF',async()=>{
    share.disabled=true;
    try{
      await navigator.share({files:[file]});
      status.textContent='Confira o envio na conversa do WhatsApp.';
    }catch(error){
      status.textContent=error.name==='AbortError'?'Envio cancelado. Seu PDF continua pronto.':instruction;
    }finally{share.disabled=false}
  },'green');
  share.id='sharePDF';
  const open=button('Abrir PDF',()=>{
    const a=document.createElement('a');
    a.href=URL.createObjectURL(file);
    a.target='_blank';
    a.rel='noopener';
    a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),60000);
  });
  open.id='openPDF';
  const save=button('Baixar PDF',()=>download(file));
  save.id='downloadPDF';
  if(canShare([file])){
    actions.append(share);
    status.textContent='Escolha o WhatsApp e confirme o destinatário.';
  }else{
    status.textContent=instruction;
    save.classList.add('primary');
  }
  const details=(count===1?'1 página':count+' páginas')+' · '+size([file]);
  actions.append(open,save);
  const ready=element('div','stack');
  ready.id='preparedPDF';
  ready.append(element('strong','pdfInfo','PDF pronto · '+details),actions,status);
  target.replaceChildren(ready);
}

export function sendPanel(container,site,photos,rows,notify,allPhotos=photos,prepared=null){
  container.replaceChildren();
  if(!allPhotos.length){
    const empty=element('div','panel stack');
    empty.append(element('h3','','Nenhuma foto nesta obra'),
      element('p','muted','Adicione fotos pelo roteiro para preparar o envio.'));
    container.append(empty);
    return;
  }

  const cards=[];
  const extra=allPhotos.length-photos.length;
  const include=element('input','');
  include.type='checkbox';
  include.checked=true;
  const pdfSelection=()=>include.checked?allPhotos:photos;
  function addCard(kind,title,tag,text,label){
    const panel=element('div','panel stack');
    const line=element('div','actions');
    line.append(element('h3','',title),element('span','tag',tag));
    const target=element('div','stack');
    const start=button(label,()=>prepare(kind,target),kind==='pdf'?'primary':'');
    panel.append(line,element('p','muted',text));
    if(kind==='pdf'){
      start.id='preparePDF';
      panel.classList.add('pdfCard');
      if(prepared){
        const message=element('p','muted','A obra mudou. Prepare outro PDF para incluir as atualizações.');
        message.setAttribute('role','status');
        target.append(prepared,message);
      }
      if(extra>0&&photos.length){
        const toggle=element('label','toggle');
        toggle.append(include,'Incluir '+numberOf(extra)+' de MW fora do roteiro');
        panel.append(toggle);
        include.onchange=()=>{
          target.replaceChildren(start);
          start.textContent='Preparar PDF · '+numberOf(pdfSelection().length);
        };
      }
    }
    target.append(start);
    panel.append(target);
    container.append(panel);
    cards.push({target,start});
  }
  addCard('pdf','Todas as fotos','PDF','Um único documento, com uma foto por página e a legenda atualizada abaixo da imagem.',
    'Preparar PDF · '+numberOf(allPhotos.length));
  if(photos.length){
    addCard('images','Fotos com legenda','JPEG','Imagens avulsas na ordem do roteiro. O app agrupa o máximo que o aparelho aceita por envio.','Preparar fotos');
    addCard('zip','Relatório completo','ZIP',numberOf(photos.length)+' com metadados e legendas em XMP e TXT. Extraia o ZIP e abra relatorio.html.','Preparar ZIP');
  }
  container.append(element('p','muted','As cópias incluem a localização quando disponível. Confira o destinatário antes de enviar.'));

  async function prepare(kind,target){
    for(const card of cards){
      card.start.disabled=true;
      card.target.replaceChildren(card.start);
    }
    include.disabled=true;
    const list=kind==='pdf'?pdfSelection():photos;
    let cancelled=false;
    const cancel=button('Cancelar',()=>{
      cancelled=true;
      cancel.disabled=true;
      status.textContent='Cancelando…';
    });
    const status=element('p','muted','Preparando '+numberOf(list.length)+'…');
    status.setAttribute('role','status');
    const progress=element('progress','');
    progress.style.cssText='width:100%;accent-color:#ed7024';
    progress.setAttribute('aria-label','Preparo do envio');
    target.replaceChildren(status,progress,cancel);
    function check(){
      if(cancelled||!progress.isConnected)throw new DOMException('Cancelado','AbortError');
    }
    function advance(done,total){
      check();
      progress.max=total;
      progress.value=done;
      const label={pdf:'Páginas do PDF',zip:'Arquivos no ZIP',images:'Fotos legendadas'}[kind];
      status.textContent=label+' · '+done+' de '+total;
    }
    try{
      if(kind==='pdf'){
        const file=await photoPDF(site,list,getBlob,advance,check);
        check();
        readyPDF(target,file,list.length);
        return;
      }
      const files=[];
      if(kind==='zip'){
        files.push(await packageReport(site,list,rows,getBlob,advance));
      }else{
        for(const photo of list){
          check();
          const meta=applyCaption({...photo.meta},site);
          const original=await getBlob(photo.id);
          const copy=await stamp(original,meta.caption);
          const image=await tagJPEG(copy,meta);
          files.push(new File([image],photoName(meta,photo.id)+'.jpg',{type:'image/jpeg'}));
          advance(files.length,list.length);
        }
      }
      check();
      ready(target,files,kind==='zip',notify);
    }catch(error){
      if(!progress.isConnected)return;
      const message=cancelled||error.name==='AbortError'?'Preparo cancelado.':error.message||'Falha ao preparar os arquivos. Tente novamente.';
      target.replaceChildren(cards.find(c=>c.target===target).start,element('p','muted',message));
    }finally{
      include.disabled=false;
      for(const {start} of cards)start.disabled=false;
    }
  }
}
