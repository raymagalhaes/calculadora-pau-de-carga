// PDF local. Só uma foto é decodificada por vez. Os JPEGs comprimidos seguem
// como Blobs até o arquivo final, sem base64 ou carregamento de scripts externos.
import { pdfImage } from './imaging.js';
import { applyCaption, clean } from './roteiro.js';

const winAnsi = '€\0‚ƒ„…†‡ˆ‰Š‹Œ\0Ž\0\0‘’“”•–—˜™š›œ\0žŸ';
const number = n => String(Math.round(n*100)/100);
function literal(value) {
  let result='';
  for(const ch of value){
    const code=ch.codePointAt(0);
    if(code>=32&&code<127)result+=('()\\'.includes(ch)?'\\':'')+ch;
    else {
      const extra=winAnsi.indexOf(ch);
      const byte=code>=160&&code<=255?code:extra>=0?128+extra:63;
      result+='\\'+byte.toString(8).padStart(3,'0');
    }
  }
  return '('+result+')';
}

// O tamanho em bytes de cada objeto entra na tabela de referências do PDF.
function documentWriter(){
  const parts=[],offsets=[0];
  let length=0;
  const add=part=>{
    parts.push(part);
    length+=typeof part==='string'?part.length:part.size;
  };
  add('%PDF-1.4\n');
  add(new Blob([new Uint8Array([37,226,227,207,211,10])]));
  function object(id,body,stream){
    offsets[id]=length;
    add(id+' 0 obj\n'+body+'\n');
    if(stream!=null){
      add('stream\n');
      add(stream);
      add('\nendstream\n');
    }
    add('endobj\n');
  }
  function finish(name){
    const pos=length;
    add('xref\n0 '+offsets.length+'\n0000000000 65535 f \n');
    for(let i=1;i<offsets.length;i++)add(String(offsets[i]).padStart(10,'0')+' 00000 n \n');
    add('trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+pos+'\n%%EOF\n');
    return new File(parts,name,{type:'application/pdf'});
  }
  return {object,finish};
}

function linesOf(ctx,caption,width){
  const lines=[];
  let first=true;
  for(const raw of caption.normalize('NFC').split(/\r?\n/)){
    const text=raw.trim().replace(/\s+/g,' ');
    if(!text)continue;
    const size=first?17:13;
    ctx.font=(first?'bold ':'')+size+'px Arial, sans-serif';
    const fits=value=>ctx.measureText(value).width<=width*.955;
    const emit=value=>lines.push({value,size,bold:first});
    let line='';
    for(const word of text.split(' ')){
      const next=line?line+' '+word:word;
      if(fits(next)){line=next;continue}
      if(line)emit(line);
      line='';
      for(const letter of word){
        if(!fits(line+letter)){emit(line);line=''}
        line+=letter;
      }
    }
    if(line)emit(line);
    first=false;
  }
  return lines;
}

function layout(ctx,image,caption,index,count){
  const width=595, margin=21, box=width-2*margin;
  const scale=Math.min(box/image.width,1000/image.height);
  const w=image.width*scale, h=image.height*scale;
  const lines=linesOf(ctx,caption,box);
  const notes=lines.reduce((sum,line)=>sum+(line.bold?22:17),0);
  const height=Math.ceil(46+h+17+notes+20);
  const y=height-46-h;
  const ink='0.075 0.137 0.216', muted='0.238 0.314 0.396', orange='0.98 0.435 0.101';
  const commands=[];
  const text=(label,x,y,size,bold,color)=>commands.push(
    'BT /'+(bold?'B':'R')+' '+size+' Tf '+color+' rg '+number(x)+' '+number(y)+' Td '+literal(label)+' Tj ET');
  commands.push(orange+' rg '+margin+' '+(height-30)+' 5 15 re f');
  text('FOTOS CAW',margin+13,height-27,12,true,ink);
  text('RELATÓRIO FOTOGRÁFICO',margin+101,height-26,9,true,muted);
  const page='Foto '+(index+1)+' de '+count;
  ctx.font='bold 11px Arial, sans-serif';
  text(page,width-margin-ctx.measureText(page).width-2,height-27,11,true,ink);
  commands.push('q '+number(w)+' 0 0 '+number(h)+' '+number((width-w)/2)+' '+number(y)+' cm /Photo Do Q');
  let top=y-15;
  for(const line of lines){
    text(line.value,margin,top-line.size,line.size,line.bold,line.bold?ink:muted);
    top-=line.bold?22:17;
  }
  return {width,height,content:commands.join('\n')};
}

export async function photoPDF(site,photos,getBlob,onProgress=()=>{},check=()=>{}){
  if(!photos.length)throw new Error('Ainda não há fotos para o PDF.');
  const ctx=document.createElement('canvas').getContext('2d');
  if(!ctx)throw new Error('Sem memória para preparar o PDF. Tente de novo.');
  const {object,finish}=documentWriter();
  const pages=[];
  object(1,'<< /Type /Catalog /Pages 2 0 R /PageLayout /OneColumn >>');
  object(3,'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  object(4,'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const target=Math.min(900000,Math.floor(80000000/photos.length));
  for(const [i,photo] of photos.entries()){
    check();
    const meta=applyCaption({...photo.meta},site);
    let image;
    try{
      const original=await getBlob(photo.id);
      check();
      image=await pdfImage(original,target);
    }catch(error){
      if(error.name==='AbortError')throw error;
      throw new Error('Foto '+(i+1)+' de '+photos.length+' · '+error.message);
    }
    check();
    const {width,height,content}=layout(ctx,image,meta.caption,i,photos.length);
    const id=5+i*3;
    object(id,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+width+' '+height+'] '+
      '/Resources << /Font << /R 3 0 R /B 4 0 R >> /XObject << /Photo '+(id+1)+' 0 R >> >> '+
      '/Contents '+(id+2)+' 0 R >>');
    object(id+1,'<< /Type /XObject /Subtype /Image /Width '+image.width+' /Height '+image.height+
      ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+image.blob.size+' >>',image.blob);
    object(id+2,'<< /Length '+content.length+' >>',content);
    pages.push(id+' 0 R');
    onProgress(i+1,photos.length);
  }
  object(2,'<< /Type /Pages /Count '+pages.length+' /Kids ['+pages.join(' ')+'] >>');
  const short=clean(site.name).replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,60);
  return finish('Fotos_CAW_'+(short||'obra')+'.pdf');
}
