import { bearing, caption, dateLabel, localDay, pad } from './roteiro.js';
import { icon } from './ui.js';
import { readCompass } from './sensors.js';

const decimal = n => Number.isFinite(n) ? n.toLocaleString('pt-BR',{useGrouping:false,maximumSignificantDigits:17}) : '';
function invalid(field,message) {
  throw Object.assign(new Error(message), {field});
}

function readNumber(field,title,min,max) {
  const text=field.value.trim().replace('−','-').replace(',','.');
  if(!text)return null;
  const value=Number(text);
  if(!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(text)||!Number.isFinite(value))
    invalid(field,'Confira o valor de '+title+'.');
  if(min!=null&&max==null&&value<min)invalid(field,'Informe '+title+' maior ou igual a '+min+'.');
  if(max!=null&&(value<min||value>max))invalid(field,'Informe '+title+' entre '+min+' e '+max+'.');
  return value;
}

// Cada leitura pode vir de uma foto diferente. Prefira a captura da
// câmera mais recente da própria obra e só depois as imagens importadas.
export function photoReferences(photos,siteId,existingId){
  const available=photos.filter(p=>p.siteId===siteId && p.id!==existingId)
    .sort((a,b)=>Number(b.meta.source==='camera')-Number(a.meta.source==='camera')||
      (Date.parse(b.meta.capturedAt)||0)-(Date.parse(a.meta.capturedAt)||0)||a.id.localeCompare(b.id));
  return {
    gps:available.filter(({meta:{gps:g}})=>Number.isFinite(g?.latitude)&&Math.abs(g.latitude)<=90&&
      Number.isFinite(g.longitude)&&Math.abs(g.longitude)<=180),
    heading:available.filter(({meta:{heading:h}})=>Number.isFinite(h?.degrees)&&h.degrees>=0&&h.degrees<360&&
      ['M','T'].includes(h.reference))
  };
}

function referenceControl(name,title){
  return `<label class="pe-source" hidden>${title}
    <span><img alt="" hidden><select id="pe${name}From"></select></span>
  </label>`;
}

function setupCompass(dialog,get,preview){
  const button=get('Compass'),status=get('CompassStatus'),menu=get('HeadingFrom');
  const angle=get('Heading'),ref=get('Ref'),save=get('Save');
  const hint=status.textContent;
  const current=new Option();
  current.disabled=true;
  let pending;
  function markSource(measured){
    if(!current.parentElement)menu.add(current);
    current.text=measured?'Leitura do celular':'Ajuste manual';
    current.value=measured?'compass':'manual';
    menu.value=current.value;
    menu.previousElementSibling.hidden=true;
  }
  function finish(message){
    pending?.abort();
    pending=null;
    save.disabled=false;
    button.querySelector('span').textContent='Usar bússola agora';
    status.textContent=message;
  }
  button.onclick=async()=>{
    if(pending)return finish('Leitura cancelada. O azimute anterior foi mantido.');
    const request=new AbortController();
    pending=request;
    save.disabled=true;
    button.querySelector('span').textContent='Cancelar leitura';
    status.textContent='Lendo a direção da câmera traseira…';
    try{
      const heading=await readCompass(request.signal,()=>{
        status.textContent='Segure o celular em pé e aponte a câmera traseira para a frente.';
      });
      if(pending!==request||!dialog.open)return;
      angle.value=decimal(heading.degrees);
      ref.value=heading.reference;
      markSource(true);
      finish('Leitura aplicada · '+bearing(heading.degrees)+' (magnético)');
      preview();
    }catch(error){
      if(pending===request)finish(error.message);
    }
  };
  menu.addEventListener('change',()=>finish(hint));
  for(const field of [angle,ref])field.addEventListener('input',()=>{
    finish(hint);
    markSource(false);
  });
  const pause=()=>{if(document.hidden&&pending)finish('Leitura interrompida. Toque para medir de novo.')};
  document.addEventListener('visibilitychange',pause);
  return ()=>{
    document.removeEventListener('visibilitychange',pause);
    pending?.abort();
    pending=null;
  };
}

function numeric(id,label,signed=false){
  return `<div><label for="pe${id}">${label}</label><div class="pe-number">
    <input id="pe${id}" inputmode="decimal" maxlength="26" spellcheck="false">
    ${signed?`<button type="button" data-sign="${id}" aria-label="Inverter sinal de ${label}">±</button>`:''}
  </div></div>`;
}

// Cada margem é medida em milésimos da imagem original, sem acumular cortes.
function cropEditor(dialog,get,url) {
  const edges={Top:'Superior',Bottom:'Inferior',Left:'Esquerda',Right:'Direita'};
  const whole={Top:0,Bottom:0,Left:0,Right:0};
  const panel=document.createElement('dialog');
  panel.id='peCropDialog';
  panel.setAttribute('aria-labelledby','peCropTitle');
  panel.innerHTML=`
    <div class="spread">
      <button type="button" id="peCropCancel">Cancelar</button>
      <h2 id="peCropTitle">Recortar</h2>
      <button type="button" id="peCropApply" class="btn primary">Aplicar</button>
    </div>
    <div id="peCropArea">
      <div id="peCropSurface">
        <img alt="Foto inteira com a área selecionada para recorte" draggable="false">
        <div class="pe-mask"><div id="peCropFrame"></div></div>
        ${Object.entries(edges).map(([edge,label])=>`
          <div id="pe${edge}" class="pe-handle" role="slider" tabindex="0"
            aria-label="Margem ${label.toLowerCase()}" aria-valuemin="0"
            aria-orientation="${edge==='Top'||edge==='Bottom'?'vertical':'horizontal'}"></div>`).join('')}
      </div>
    </div>
    <div class="spread">
      <p>Arraste as alças para ajustar as bordas.</p>
      <button id="peCropReset" type="button">Restaurar</button>
    </div>`;
  dialog.append(panel);
  const image=panel.querySelector('img'),area=get('CropArea'),surface=get('CropSurface');
  const opposite={Top:'Bottom',Bottom:'Top',Left:'Right',Right:'Left'};
  let saved=whole,draft,result;
  const size=()=>{
    const scale=Math.min(area.clientWidth/image.naturalWidth,area.clientHeight/image.naturalHeight);
    surface.style.width=scale*image.naturalWidth+'px';
    surface.style.height=scale*image.naturalHeight+'px';
  };
  const observer=new ResizeObserver(size);
  const limit=edge=>950-draft[opposite[edge]];
  function redraw(){
    const {Top,Bottom,Left,Right}=draft;
    for(const edge of Object.keys(edges)){
      const handle=get(edge),pct=draft[edge]/10;
      get('CropFrame').style[edge.toLowerCase()]=pct+'%';
      handle.style.left=({Left,Right:1000-Right}[edge]??(1000+Left-Right)/2)/10+'%';
      handle.style.top=({Top,Bottom:1000-Bottom}[edge]??(1000+Top-Bottom)/2)/10+'%';
      handle.setAttribute('aria-valuenow',pct);
      handle.setAttribute('aria-valuetext',String(pct).replace('.',',')+'%');
      handle.setAttribute('aria-valuemax',limit(edge)/10);
    }
    get('CropReset').disabled=!(Top||Bottom||Left||Right);
  }
  for(const edge of Object.keys(edges)){
    const handle=get(edge),vertical=edge==='Top'||edge==='Bottom';
    const axis=vertical?'clientY':'clientX',dir=edge==='Bottom'||edge==='Right'?-1:1;
    function set(value){
      draft[edge]=Math.max(0,Math.min(limit(edge),Math.round(value)));
      redraw();
    }
    handle.onpointerdown=e=>{
      if(!e.isPrimary||e.button!==0)return;
      const from=e[axis],initial=draft[edge];
      const length=vertical?surface.clientHeight:surface.clientWidth;
      handle.setPointerCapture(e.pointerId);
      handle.onpointermove=move=>{
        if(move.pointerId===e.pointerId)set(initial+dir*(move[axis]-from)*1000/length);
      };
    };
    handle.onlostpointercapture=()=>{handle.onpointermove=null};
    handle.onkeydown=e=>{
      const step=(e.shiftKey?50:10)*dir;
      const next={ArrowDown:draft[edge]+step,ArrowRight:draft[edge]+step,
        ArrowUp:draft[edge]-step,ArrowLeft:draft[edge]-step,Home:0,End:limit(edge)}[e.key];
      if(typeof next==='number'){e.preventDefault();set(next)}
    };
  }
  get('Crop').disabled=true;
  image.onload=()=>{get('Crop').disabled=false};
  image.src=url;
  get('Crop').onclick=()=>{
    draft={...saved};
    panel.showModal();
    size();observer.observe(area);redraw();
  };
  panel.onclose=()=>observer.disconnect();
  get('CropCancel').onclick=()=>panel.close();
  get('CropReset').onclick=()=>{draft={...whole};redraw()};
  get('CropApply').onclick=()=>{
    saved=draft;
    const {Top,Bottom,Left,Right}=saved;
    const width=1000-Left-Right,height=1000-Top-Bottom;
    result=width===1000&&height===1000?undefined:
      {x:Left/1000,y:Top/1000,width:width/1000,height:height/1000};
    dialog.classList.toggle('pe-cropped',!!result);
    dialog.style.setProperty('--pe-ratio',image.naturalWidth*width/(image.naturalHeight*height));
    dialog.style.setProperty('--pe-width',100000/width+'%');
    dialog.style.setProperty('--pe-left',-100*Left/width+'%');
    dialog.style.setProperty('--pe-top',-100*Top/height+'%');
    get('CropLabel').textContent=result?'Ajustar corte':'Recortar';
    panel.close();
  };
  return ()=>result;
}

// As anotações pertencem à foto. A obra e os metadados do arquivo de origem permanecem intactos.
export async function editImported({site,rows,photos,meta,blob,existingId,onSave}){
  const existing=!!existingId;
  if(document.getElementById('photoEditor'))return false;
  const dialog=document.createElement('dialog');
  dialog.id='photoEditor';
  dialog.setAttribute('aria-labelledby','peHeadingText');
  const saveLabel=existing?'Salvar alterações':'Salvar foto';
  dialog.innerHTML=`
    <form id="peForm" autocomplete="off" novalidate>
      <div class="pe-top spread">
        <h2 id="peHeadingText">${existing?'Editar dados da foto':'Importar foto'}</h2>
        <button id="peCancel" type="button" class="round" aria-label="Cancelar edição" autofocus>${icon('close')}</button>
      </div>
      <div class="pe-body">
        <aside class="pe-preview">
          <div class="pe-picture">
            <button type="button" id="peZoom" aria-label="Ampliar imagem">
              <span class="pe-window"><img id="peImage" alt="Imagem do arquivo"></span>
              <span class="pe-tool">${icon('search')} Ampliar</span>
            </button>
            ${existing?'':`<button type="button" class="pe-tool" id="peCrop">
              <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
                <path d="M6 2v16h16M2 6h16v16"/>
              </svg>
              <span id="peCropLabel">Recortar</span>
            </button>`}
          </div>
          <details id="peDetails">
            <summary>Prévia da legenda</summary>
            <p id="peCaption"></p>
          </details>
        </aside>
        <fieldset id="peFields">
          <section>
            <h3>Roteiro da obra</h3>
            <label>Item<select id="peItem"></select></label>
            <label>Posição da foto<select id="peSlot"></select></label>
            <label>Nome da obra neste registro<input id="peSite" maxlength="72" required></label>
            <label>Título<input id="peTitle" maxlength="200" required></label>
            <label>Detalhe da foto<input id="peVariant" maxlength="160"></label>
          </section>
          <section>
            <h3>Legenda da foto</h3>
            <p>As alterações valem só para esta imagem. A galeria indica a origem da foto.</p>
            <label>Endereço<textarea id="peAddress" rows="2" maxlength="260"></textarea></label>
            <label>Observação<textarea id="peNote" rows="2" maxlength="160"></textarea></label>
            <label>Data da foto<input id="peDate" type="date" min="1000-01-01" max="9999-12-31"></label>
          </section>
          <section>
            <h3>GPS</h3>
            ${referenceControl('Gps','Copiar GPS de')}
            <p>Confira os valores e ajuste se precisar. Para sul e oeste, use valores negativos.</p>
            <div class="pe-pair">
              ${numeric('Lat','Latitude',true)}
              ${numeric('Lon','Longitude',true)}
              ${numeric('Altitude','Altitude (m)',true)}
              ${numeric('Accuracy','Precisão (m)')}
            </div>
          </section>
          <section>
            <h3>Bússola</h3>
            ${referenceControl('Heading','Copiar bússola de')}
            <button id="peCompass" class="btn" type="button" aria-describedby="peCompassStatus">${icon('compass')}<span>Usar bússola agora</span></button>
            <p id="peCompassStatus" role="status">Aponte a câmera traseira na direção da foto e toque para medir.</p>
            <div class="pe-pair">
              ${numeric('Heading','Azimute (°)')}
              <label>Referência<select id="peRef"><option value="T">Verdadeiro</option><option value="M">Magnético</option></select></label>
            </div>
          </section>
        </fieldset>
      </div>
      <div class="pe-actions">
        <p id="peError" role="alert"></p>
        <div class="spread">
          <button type="button" id="pePreview" class="btn">${icon('caption')} Legenda</button>
          <button type="submit" id="peSave" class="btn primary">${saveLabel}</button>
        </div>
      </div>
    </form>
    <dialog id="peEnlarged" aria-label="Imagem ampliada">
      <div class="spread">
        <button type="button" class="round" id="peSmaller" aria-label="Reduzir">−</button>
        <span id="peScale"></span>
        <button type="button" class="round" id="peLarger" aria-label="Ampliar">+</button>
        <button type="button" id="peBack" class="btn">Voltar</button>
      </div>
      <div id="peCanvas"><div class="pe-window"><img alt="Imagem importada em tamanho ampliado"></div></div>
    </dialog>`;
  const get=id=>dialog.querySelector('#pe'+id);
  const item=get('Item'),slot=get('Slot'),form=get('Form'),error=get('Error');
  const row=()=>rows.find(r=>r.id===Number(item.value));
  for(const r of rows)item.add(new Option(pad(r.id)+' · '+r.title,String(r.id)));
  if(rows.some(r=>r.id===meta.item))item.value=String(meta.item);
  function positions(initial=false){
    const r=row();
    slot.replaceChildren(...r.slots.map((label,i)=>new Option(
      (r.counts[i]?'✓ ':'')+(label||'Foto do item'),String(i))));
    slot.value=String(initial&&r.slots[meta.slot]!=null?meta.slot:Math.max(0,r.next));
    get('Title').value=initial?(meta.title??r.title):r.title;
    get('Variant').value=initial?(meta.variant??r.slots[slot.value]):r.slots[slot.value];
  }
  positions(true);
  const initial={
    Site:meta.siteLabel??meta.site??site.name, Address:meta.photoAddress??meta.address??site.address??'',
    Note:meta.note||'', Date:localDay(meta)
  };
  for(const [key,value] of Object.entries(initial))get(key).value=value;
  const refs=photoReferences(photos,site.id,existingId);
  function setupReference(name,list,fill){
    const menu=get(name+'From'),thumb=menu.previousElementSibling;
    const options=new Map(list.map(p=>[p.id,p]));
    if(list.length){
      menu.closest('label').hidden=false;
      menu.add(new Option(existing?'Dados salvos nesta foto':'Dados do arquivo original',''));
      for(const photo of list){
        const m=photo.meta;
        const detail=name==='Gps'?m.gps.latitude.toFixed(5)+', '+m.gps.longitude.toFixed(5):bearing(m.heading.degrees);
        const title=pad(m.item)+'.'+pad(photo.slot+1)+' · '+m.title+(m.variant?' · '+m.variant:'');
        menu.add(new Option(title+' · '+dateLabel(m)+' · '+detail,photo.id));
      }
      if(!existing)menu.value=list[0].id;
    }
    function copy(){
      const photo=options.get(menu.value);
      thumb.hidden=!photo?.thumb;
      if(photo?.thumb)thumb.src=photo.thumb;
      else thumb.removeAttribute('src');
      fill(photo?.meta??meta);
    }
    copy();
    menu.onchange=()=>{copy();preview()};
    return menu;
  }
  const gpsFrom=setupReference('Gps',refs.gps,({gps})=>{
    get('Lat').value=decimal(gps?.latitude);
    get('Lon').value=decimal(gps?.longitude);
    get('Altitude').value=decimal(gps?.altitude);
    get('Accuracy').value=decimal(gps?.accuracy);
  });
  const headingFrom=setupReference('Heading',refs.heading,({heading})=>{
    get('Heading').value=decimal(heading?.degrees);
    get('Ref').value=heading?.reference||'T';
  });
  const stopCompass=setupCompass(dialog,get,preview);

  function collect(){
    const r=row();
    const value=id=>get(id).value.trim();
    const name=value('Site'),address=value('Address'),title=value('Title');
    if(!name)invalid(get('Site'),'Informe o nome da obra.');
    if(!title)invalid(get('Title'),'Informe o título da foto.');
    const fields=new Set(meta.manualFields||[]);
    const record={...meta,source:'gallery',item:r.id,slot:Number(slot.value),sector:r.sector,
      site:name,siteLabel:name!==site.name?name:undefined,
      address,photoAddress:address!==(site.address||'')?address:undefined,
      addressSource:address!==(site.address||'')?'manual':site.addressSource,
      title,variant:value('Variant'),note:value('Note')};
    for(const key of ['site','address','item','slot','title','variant','note']){
      if(record[key]!== (meta[key]??''))fields.add(key);
    }
    const date=get('Date');
    if(!date.validity.valid)invalid(date,'Confira a data da foto.');
    if(date.value!==initial.Date){
      // A API armazena instantes. Uma data digitada é uma anotação de
      // calendário em UTC e não gera hora de captura nos campos EXIF.
      record.capturedAt=date.value?date.value+'T00:00:00.000Z':null;
      record.offsetMinutes=date.value?0:null;
      record.assumedOffset=false;
      fields.add('date');
    }
    const latitude=readNumber(get('Lat'),'latitude',-90,90);
    const longitude=readNumber(get('Lon'),'longitude',-180,180);
    const altitude=readNumber(get('Altitude'),'altitude');
    const accuracy=readNumber(get('Accuracy'),'precisão',0);
    if(latitude!=null||longitude!=null||altitude!=null||accuracy!=null){
      if(latitude==null||longitude==null)invalid(get(latitude==null?'Lat':'Lon'),'Preencha latitude e longitude juntas.');
    }
    const point={latitude,longitude,altitude,accuracy};
    if(gpsFrom.value||Object.entries(point).some(([key,v])=>(meta.gps?.[key]??null)!==v)){
      record.gps=latitude==null?null:{...point,timestamp:null};
      fields.add('gps');
    }
    const angle=readNumber(get('Heading'),'azimute',0,360);
    const degrees=angle==null?null:angle%360,reference=value('Ref');
    if(headingFrom.value||degrees!==(meta.heading?.degrees??null)||(degrees!=null&&reference!==meta.heading?.reference)){
      const source=headingFrom.value==='compass'?'compass':'manual';
      record.heading=degrees==null?null:{degrees,reference,source};
      fields.add('heading');
    }
    record.manualFields=[...fields];
    record.caption=caption(record);
    return record;
  }

  function preview(){
    error.textContent='';
    form.querySelector('[aria-invalid]')?.removeAttribute('aria-invalid');
    try{get('Caption').textContent=collect().caption}
    catch(e){get('Caption').textContent=e.message}
  }
  item.onchange=()=>{positions();preview()};
  slot.onchange=()=>{get('Variant').value=row().slots[slot.value];preview()};
  for(const button of form.querySelectorAll('[data-sign]')){
    button.onclick=()=>{
      const field=get(button.dataset.sign);
      const current=field.value.trim().replace('−','-');
      field.value=current.startsWith('-')?current.slice(1):'-'+current.replace(/^\+/,'');
      field.focus();preview();
    };
  }
  form.oninput=preview;
  get('Details').open=window.matchMedia('(min-width: 760px)').matches;
  get('Preview').onclick=()=>{
    get('Details').open=true;
    get('Details').scrollIntoView({block:'start'});
  };
  const url=URL.createObjectURL(blob);
  get('Image').src=dialog.querySelector('#peCanvas img').src=url;
  const getCrop=existing?null:cropEditor(dialog,get,url);
  const zoom=get('Enlarged');
  let factor;
  function resize(next){
    factor=next;
    get('Canvas').firstElementChild.style.width=factor+'%';
    get('Scale').textContent=factor+'%';
    get('Smaller').disabled=factor<=100;
    get('Larger').disabled=factor>=400;
  }
  get('Zoom').onclick=()=>{resize(100);zoom.showModal();get('Canvas').scrollTo(0,0)};
  get('Smaller').onclick=()=>resize(factor-50);
  get('Larger').onclick=()=>resize(factor+50);
  get('Back').onclick=()=>zoom.close();

  let saving=false, saved=false;
  dialog.oncancel=e=>{if(saving)e.preventDefault()};
  get('Cancel').onclick=()=>{if(!saving)dialog.close()};
  function busy(value){
    saving=value;
    for(const id of ['Save','Cancel','Fields','Zoom','Preview'])get(id).disabled=value;
    if(getCrop)get('Crop').disabled=value;
    get('Save').textContent=value?'Salvando…':saveLabel;
  }
  form.onsubmit=async event=>{
    event.preventDefault();
    if(saving||get('Save').disabled)return;
    error.textContent='';
    try{
      const data=collect();
      busy(true);
      await onSave(data,getCrop?.());
      saved=true;
      dialog.close();
    }catch(e){
      busy(false);
      error.textContent=e.name==='QuotaExceededError'?'Sem espaço. Libere espaço e tente salvar de novo.':e.message||'Não foi possível salvar a foto. Tente novamente.';
      if(e.field){
        e.field.setAttribute('aria-invalid','true');
        e.field.focus();
        e.field.scrollIntoView({block:'center'});
      }
    }
  };
  preview();
  document.body.append(dialog);
  try{
    dialog.showModal();
    return await new Promise(resolve=>dialog.onclose=()=>resolve(saved));
  }finally{
    stopCompass();
    if(dialog.contains(document.getElementById('toast')))document.body.append(document.getElementById('toast'));
    dialog.remove();
    URL.revokeObjectURL(url);
  }
}
