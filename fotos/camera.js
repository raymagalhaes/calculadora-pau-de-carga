import { $, notify, fail } from './ui.js';
import { progress, bearing, caption, pad } from './roteiro.js';
import { startSensors } from './sensors.js';
import { capture } from './imaging.js';
import { importFile } from './file-photo.js';
import { putPhoto, setSiteAddress } from './storage.js';
import { lookupAddress, normalizeAddress } from './address.js';

export function openCamera(site, photos, itemId, onChange, onAddress=()=>{}) {
  const dialog = $('camera'), video = dialog.querySelector('video');
  if (dialog.open) return;
  const events = new AbortController();
  const on = (target, event, fn) => target.addEventListener(event, fn, {signal:events.signal});
  const click = (id, fn) => on($(id), 'click', fn);
  let rows = progress(site, photos), row = rows.find(r => r.id === itemId) || rows[0];
  let slot = Math.max(0, row.next), stream, review, preview, busy = false, front = false;
  let sensors = {gps:null, heading:null}, stopSensors;
  let message = 'Abrindo câmera…';
  const editor=$('addressEdit'), field=$('addressInput'), hint=$('addressHint');
  const guest=Boolean(site.team && !site.team.admin);
  const addressButton=$('cameraAddress');
  let savedTimer, noteOpen=false;
  function clearFeedback(){
    clearTimeout(savedTimer);
    $('savedShot').textContent='';
  }
  addressButton.className=guest?'readOnly':'';
  addressButton.title=guest?'Endereço da obra':'Editar endereço da obra';
  let suggestion='', attempted=false, searching=false, addressError='', manual=false;
  let savedLive=false, draftSource, lookup, writing=false;
  const stop = media => media?.getTracks().forEach(track => track.stop());
  const active = () => dialog.open && !events.signal.aborted;

  // Siga a foto sem recortá-la, mesmo se sua proporção diferir da tela.
  function placeLegend(){
    const frame=$('frame'), still=$('review');
    const width=review?still.naturalWidth:video.videoWidth;
    const height=review?still.naturalHeight:video.videoHeight;
    const w=frame.clientWidth, h=frame.clientHeight;
    if(!w||!h)return;
    const scale=width&&height?Math.min(w/width,h/height):0;
    const x=scale?Math.max(0,(w-Math.max(256,width*scale))/2):0;
    const y=scale?Math.max(0,(h-Math.max(210,height*scale))/2):0;
    frame.style.padding=Math.round(y)+'px '+Math.round(x)+'px';
  }

  function address(){
    return site.address || (review?.data.source==='gallery'?'':suggestion);
  }

  function showAddress(){
    const imported=review?.data.source==='gallery';
    const label=address() || (guest ? 'Endereço da obra não informado' :
      imported ? 'Informar endereço da obra' :
      searching ? 'Buscando endereço…' : addressError ||
      (sensors.gpsStatus==='Buscando GPS…' ? 'Aguardando GPS para o endereço…' : 'Definir endereço da obra'));
    if($('addressText').textContent!==label)$('addressText').textContent=label;
  }

  async function persistAddress(value,source,automatic){
    const updated=await setSiteAddress(site.id,value,source,automatic);
    if(!updated)return;
    site.address=updated.address;
    site.addressSource=updated.addressSource;
    onAddress(updated);
    if(active())readings();
  }

  // Não atrasar o disparo ou o salvamento se o mapa demorar. A sugestão só
  // pertence à obra depois de salvar uma foto da câmera ou confirmar a edição.
  async function useSuggestion(){
    if(!savedLive||!suggestion||manual||site.address||writing)return;
    writing=true;
    try{await persistAddress(suggestion,'photon',true)}
    catch {notify('Endereço não salvo. Confirme o endereço nos dados da obra.')}
    finally{writing=false}
  }

  function autoLocate(){
    if(guest||!active()||attempted||site.address||manual||message||review?.data.source==='gallery')return;
    const gps=review?.data.gps||sensors.gps;
    if(!gps)return;
    attempted=searching=true;
    lookup=new AbortController();
    const signal=lookup.signal;
    showAddress();
    lookupAddress(signal,gps).then(result=>{
      if(signal.aborted||manual)return;
      suggestion=result.address;
      if(active()&&editor.open&&!field.value&&!fieldTouched&&review?.data.source!=='gallery'){
        field.value=suggestion;
        draftSource='photon';
        hint.textContent='Confira e complete o endereço.';
      }
      useSuggestion();
    }).catch(()=>{
      if(!signal.aborted)addressError='Endereço não encontrado · Toque para editar';
    }).finally(()=>{
      searching=false;
      if(active())readings();
    });
  }

  let fieldTouched=false;
  click('cameraAddress',()=>{
    if(guest)return;
    field.value=address();
    fieldTouched=false;
    draftSource=site.addressSource||(field.value?'photon':'manual');
    const imported=review?.data.source==='gallery';
    $('retryAddress').hidden=imported&&!review.data.gps;
    $('retryAddress').textContent=imported?'Buscar pelo GPS da foto':'Buscar pelo GPS';
    hint.textContent=imported&&!review.data.gps?'Foto sem GPS. Digite o endereço da obra.':'';
    editor.showModal();
  });
  on(field,'input',()=>{fieldTouched=true;draftSource='manual'});
  click('cancelAddress',()=>editor.close());
  click('retryAddress',async()=>{
    if(guest)return;
    const retry=$('retryAddress');
    retry.disabled=true;
    const before=field.value;
    hint.textContent='Buscando endereço…';
    fieldTouched=true;
    try{
      const result=await lookupAddress(events.signal,review?.data.gps||sensors.gps);
      if(!active()||!editor.open)return;
      if(before!==field.value){
        hint.textContent='Mantive sua edição.';
        return;
      }
      if(before&&before!==result.address&&!confirm('Substituir por “'+result.address+'”?')){
        hint.textContent='Endereço anterior mantido.';
        return;
      }
      field.value=result.address;
      draftSource='photon';
      hint.textContent='Confira e complete o endereço antes de salvar.';
    }catch(e){
      if(active())hint.textContent=e.message+' Digite o endereço manualmente.';
    }finally{retry.disabled=false}
  });
  on($('addressForm'),'submit',async event=>{
    event.preventDefault();
    if(guest)return;
    const value=normalizeAddress(field.value);
    if(!value){hint.textContent='Digite o endereço da obra.';return}
    const button=$('confirmAddress');
    button.disabled=true;
    manual=true;
    lookup?.abort();
    try{
      await persistAddress(value,draftSource,false);
      editor.close();
    }catch(e){hint.textContent='Não foi possível salvar. '+e.message}
    finally{button.disabled=false}
  });

  function releasePreview() {
    if (preview) URL.revokeObjectURL(preview);
    preview = review = null;
    $('review').removeAttribute('src');
    $('note').value = '';
    noteOpen=false;
    placeLegend();
  }

  function close() {
    clearFeedback();
    events.abort();
    if(busy==='import')$('photoEditor')?.close();
    if(!savedLive)lookup?.abort();
    if(editor.open)editor.close();
    clearInterval(clock);
    stopSensors?.();
    stop(stream);
    video.srcObject = null;
    releasePreview();
    if (dialog.open) dialog.close();
  }

  function liveData() {
    const date = new Date();
    return {
      capturedAt:date.toISOString(), offsetMinutes:-date.getTimezoneOffset(),
      gps:sensors.gps, heading:front ? null : sensors.heading, source:'camera'
    };
  }

  function metadata(data=review?.data || liveData()) {
    const meta = {
      ...data, item:row.id, slot, title:row.title, sector:row.sector,
      site:site.name, address:address(), addressSource:site.addressSource||(address()?'photon':undefined),
      variant:row.slots[slot], note:$('note').value.trim()
    };
    meta.caption = caption(meta);
    return meta;
  }

  function readings() {
    const meta = metadata();
    const {gps, heading} = meta;
    const imported = meta.source === 'gallery';
    const az = heading ? bearing(heading.degrees) :
      imported || front ? 'Sem azimute' : sensors.headingStatus;
    const location = gps ? (gps.accuracy == null ? 'GPS' : 'GPS ±' + Math.ceil(gps.accuracy) + ' m') :
      imported ? 'Sem GPS' : sensors.gpsStatus;
    $('metrics').textContent = [az, row.target != null ? 'Alvo ' + row.target + '°' : '', location].filter(Boolean).join(' · ');
    autoLocate();
    showAddress();
    // O endereço tem uma linha própria acima das demais leituras.
    const details=meta.address?caption({...meta,address:''}):meta.caption;
    if($('sub').textContent!==details)$('sub').textContent=details;
  }

  function controls() {
    const ready = video.readyState >= 2 && video.videoWidth && stream?.active && !message;
    $('shoot').disabled = busy || !ready;
    for (const id of ['slot','advance','import','addNote','note','again','save','more','exit']) $(id).disabled = busy;
    $('addNote').hidden=!!review;
    $('addNote').setAttribute('aria-expanded',String(noteOpen));
    $('note').hidden=!review&&!noteOpen;
    addressButton.disabled=guest||busy;
    $('live').hidden = video.hidden = !!review;
    $('confirm').hidden = $('review').hidden = !review;
    const status = busy ? (busy==='import' ? 'Preparando foto…' : 'Salvando…') : review ? '' : message;
    $('camMsg').textContent = status;
    $('camMsg').hidden = !status;
    readings();
  }

  function select(item, index) {
    row = item;
    slot = index;
    $('counter').textContent = 'Item ' + pad(row.id) + (row.sector ? ' · RF · Setor ' + row.sector : '');
    $('subject').textContent = row.title;
    $('slot').replaceChildren(...row.slots.map((name, i) =>
      new Option((row.counts[i] ? '✓ ' : '') + (name || 'Foto do item'), String(i))));
    $('slot').value = String(slot);
    controls();
  }

  function advance(saved) {
    rows = progress(site, photos);
    const i = rows.findIndex(r => r.id === row.id);
    const current = rows[i];
    if (saved && !current.done) {
      const next = current.counts.indexOf(0, slot + 1);
      select(current, next < 0 ? current.next : next);
      return;
    }
    const next = [...rows.slice(i + 1), ...rows.slice(0, i)].find(r => !r.done && !r.skipped);
    if (next) select(next, next.next);
    else if (saved) {
      close();
      notify('Foto salva. Roteiro concluído!');
    } else if (!current.done) select(current, current.next);
    else notify('Roteiro concluído.');
  }

  function showReview(image,data){
    preview = URL.createObjectURL(image.blob);
    $('review').src = preview;
    review = {...image, data};
    $('cameraLegend').hidden=$('sub').hidden=false;
    $('overlay').setAttribute('aria-pressed','true');
  }

  async function prepare(file) {
    if (busy || review) return;
    busy = 'import';
    clearFeedback();
    controls();
    try {
      const photo=await importFile({file,site,photos,row,slot,note:$('note').value.trim(),active});
      if(!photo)return;
      photos.push(photo);
      if(active()){
        onChange();
        close();
        notify('Foto importada.');
      }
    } catch (error) {
      if (active()) fail(error);
    } finally {
      busy = false;
      if (active()) controls();
    }
  }

  async function save({more=false,fromCamera=false}={}) {
    if (busy || (fromCamera ? !!review : !review)) return;
    busy = 'save';
    clearFeedback();
    const data = fromCamera ? liveData() : review.data;
    controls();
    try {
      const image = fromCamera ? await capture(video) : review;
      const photo = {id:crypto.randomUUID(), siteId:site.id, slot, thumb:image.thumb, meta:metadata(data)};
      try {
        await putPhoto(photo, image.blob);
      } catch (error) {
        // Preserve o disparo para tentar novamente se o armazenamento falhar.
        if(fromCamera&&active())showReview(image,data);
        throw error;
      }
      photos.push(photo);
      if(photo.meta.source==='camera'){
        savedLive=true;
        await useSuggestion();
      }
      if(active())releasePreview();
      onChange();
      if(!active())return;
      if (more) {
        advance(true);
        if(active()){
          $('savedShot').textContent='✓ Foto salva';
          savedTimer=setTimeout(clearFeedback,850);
        }
      }
      else {
        close();
        notify(guest||photo.meta.address||site.address?'Foto salva.':searching&&savedLive?
          'Foto salva. Buscando o endereço da obra…':'Foto salva sem endereço. Toque em “Definir agora” para completar.');
      }
    } catch (error) {
      fail(error);
    } finally {
      busy = false;
      if (active()) controls();
    }
  }

  async function startVideo() {
    try {
      const media = await navigator.mediaDevices.getUserMedia({audio:false,video:{
        facingMode:{ideal:'environment'}, width:{ideal:4032}, height:{ideal:3024}, aspectRatio:{ideal:4/3}
      }});
      if (!active()) return stop(media);
      stream = media;
      const track = stream.getVideoTracks()[0];
      front = track.getSettings?.().facingMode === 'user';
      on(track, 'ended', () => {
        message = 'Câmera interrompida. Reabra a câmera ou use Arquivo.';
        controls();
      });
      video.srcObject = stream;
      await video.play();
      if (active() && stream.active) {
        message = '';
        controls();
      }
    } catch (error) {
      if (!active()) return;
      stop(stream);
      message = error.name === 'NotAllowedError' ?
        'Câmera bloqueada. Autorize o acesso ou use Arquivo.' : 'Câmera indisponível. Use Arquivo para escolher uma foto.';
      controls();
    }
  }

  $('note').value = $('file').value = '';
  $('cameraLegend').hidden = $('sub').hidden = false;
  $('overlay').setAttribute('aria-pressed', 'true');
  select(row, slot);
  dialog.showModal();
  const clock = setInterval(() => { if (!review) readings(); }, 1000);
  on(dialog, 'cancel', event => { event.preventDefault(); if (!busy) close(); });
  // O navegador pode entregar o evento anterior depois que a câmera reabriu.
  on(dialog, 'close', () => { if (!dialog.open) close(); });
  on(window, 'pagehide', close);
  on(video, 'canplay', controls);
  on(video, 'resize', placeLegend);
  on($('review'), 'load', placeLegend);
  on(window, 'resize', placeLegend);
  if(typeof ResizeObserver!=='undefined'){
    const observer=new ResizeObserver(placeLegend);
    observer.observe($('frame'),{box:'border-box'});
    events.signal.addEventListener('abort',()=>observer.disconnect(),{once:true});
  }
  on($('slot'), 'change', () => { slot = Number($('slot').value); readings(); });
  click('addNote',()=>{
    noteOpen=!noteOpen;
    controls();
    if(noteOpen)$('note').focus();
  });
  on($('note'), 'input', readings);
  click('overlay', () => {
    $('cameraLegend').hidden = $('sub').hidden = !$('sub').hidden;
    $('overlay').setAttribute('aria-pressed', String(!$('sub').hidden));
  });
  click('exit', close);
  click('advance', () => advance(false));
  click('shoot', () => save({fromCamera:true,more:true}));
  click('import', () => $('file').click());
  on($('file'), 'change', () => {
    const file = $('file').files[0];
    $('file').value = '';
    if (file) prepare(file);
  });
  click('again', () => { releasePreview(); controls(); });
  click('save', () => save());
  click('more', () => save({more:true}));
  stopSensors = startSensors(value => {
    sensors = value;
    if (!review || !review.data.gps) readings();
  });
  startVideo();
}
