import { caption, pad } from './roteiro.js';
import { icon } from './ui.js';

const zoneLabel = minutes => (minutes < 0 ? '-' : '+') + pad(Math.floor(Math.abs(minutes)/60)) + ':' + pad(Math.abs(minutes)%60);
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

function readDate(date,time,zone) {
  if(date.validity.badInput)invalid(date,'Confira a data.');
  if(time.validity.badInput)invalid(time,'Confira a hora.');
  if(!date.value&&!time.value)return {capturedAt:null,offsetMinutes:null,assumedOffset:false};
  if(!date.value||!date.validity.valid)invalid(date,'Informe a data da foto.');
  if(!time.value||!time.validity.valid)invalid(time,'Informe a hora da foto.');
  const offset=zone.value.trim().replace('−','-').match(/^([+-]?)(\d{1,2})(?::?(\d{2}))?$/);
  if(!offset||Number(offset[3]||0)>59)invalid(zone,'Use um fuso como -03:00 ou +01:00.');
  const minutes=(offset[1]==='-'?-1:1)*(Number(offset[2])*60+Number(offset[3]||0));
  if(Math.abs(minutes)>840)invalid(zone,'O fuso deve estar entre -14:00 e +14:00.');
  const ms=Date.parse(date.value+'T'+time.value+'Z')-minutes*60000;
  if(!Number.isFinite(ms))invalid(date,'Confira a data e a hora.');
  return {capturedAt:new Date(ms).toISOString(),offsetMinutes:minutes,assumedOffset:false};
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
export async function editImported({site,rows,meta,blob,existing=false,onSave}){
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
          </section>
          <section>
            <h3>Legenda da foto</h3>
            <p>As alterações valem só para esta imagem. A origem ficará marcada como importada.</p>
            <label>Nome da obra na legenda<input id="peSite" maxlength="72" required></label>
            <label>Endereço<textarea id="peAddress" rows="2" maxlength="260"></textarea></label>
            <label>Título<input id="peTitle" maxlength="200" required></label>
            <label>Detalhe da foto<input id="peVariant" maxlength="160"></label>
            <label>Observação<textarea id="peNote" rows="2" maxlength="160"></textarea></label>
          </section>
          <section>
            <h3>Data e hora</h3>
            <p>Confira os dados do arquivo. Deixe em branco o que não souber.</p>
            <div class="pe-pair pe-date">
              <label>Data<input id="peDate" type="date" min="1000-01-01" max="9999-12-31"></label>
              <label>Hora local<input id="peTime" type="time" step="1"></label>
            </div>
            <label>Fuso UTC<input id="peOffset" maxlength="6" placeholder="-03:00" spellcheck="false"></label>
          </section>
          <section>
            <h3>Localização e direção</h3>
            <p>Use coordenadas decimais. Para sul e oeste, use valores negativos.</p>
            <div class="pe-pair">
              ${numeric('Lat','Latitude',true)}
              ${numeric('Lon','Longitude',true)}
              ${numeric('Altitude','Altitude (m)',true)}
              ${numeric('Accuracy','Precisão (m)')}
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
  const instant=Date.parse(meta.capturedAt);
  const zone=meta.offsetMinutes??-new Date().getTimezoneOffset();
  const local=Number.isFinite(instant)?new Date(instant+zone*60000).toISOString():'';
  const initial={
    Site:meta.siteLabel??meta.site??site.name, Address:meta.photoAddress??meta.address??site.address??'',
    Note:meta.note||'', Date:local.slice(0,10), Time:local.slice(11,19), Offset:zoneLabel(zone),
    Lat:decimal(meta.gps?.latitude),Lon:decimal(meta.gps?.longitude),
    Altitude:decimal(meta.gps?.altitude),Accuracy:decimal(meta.gps?.accuracy),
    Heading:decimal(meta.heading?.degrees),Ref:meta.heading?.reference||'T'
  };
  for(const [key,value] of Object.entries(initial))get(key).value=value;
  const baseDate=[get('Date').value,get('Time').value,get('Offset').value];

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
    if(['Date','Time','Offset'].some((id,i)=>get(id).value!==baseDate[i])){
      const date=readDate(get('Date'),get('Time'),get('Offset'));
      if(date.capturedAt!==meta.capturedAt||date.offsetMinutes!==meta.offsetMinutes){
        Object.assign(record,date);
        fields.add('date');
      }
    }
    const latitude=readNumber(get('Lat'),'latitude',-90,90);
    const longitude=readNumber(get('Lon'),'longitude',-180,180);
    const altitude=readNumber(get('Altitude'),'altitude');
    const accuracy=readNumber(get('Accuracy'),'precisão',0);
    if(latitude!=null||longitude!=null||altitude!=null||accuracy!=null){
      if(latitude==null||longitude==null)invalid(get(latitude==null?'Lat':'Lon'),'Preencha latitude e longitude juntas.');
    }
    const point={latitude,longitude,altitude,accuracy};
    if(Object.entries(point).some(([key,v])=>(meta.gps?.[key]??null)!==v)){
      record.gps=latitude==null?null:{...point,timestamp:null};
      fields.add('gps');
    }
    const angle=readNumber(get('Heading'),'azimute',0,360);
    const degrees=angle==null?null:angle%360,reference=value('Ref');
    if(degrees!==(meta.heading?.degrees??null)||(degrees!=null&&reference!==meta.heading?.reference)){
      record.heading=degrees==null?null:{degrees,reference,source:'manual'};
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
    if(saving)return;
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
    if(dialog.contains(document.getElementById('toast')))document.body.append(document.getElementById('toast'));
    dialog.remove();
    URL.revokeObjectURL(url);
  }
}
