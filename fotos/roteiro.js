import {primeItems,primeStages} from './prime.js';
function activeItems(site) {
  const list=site.template==='prime' ? primeItems : items;
  return site.hasMW===false ? list.filter(item=>!item.mw) : list;
}

export function groups(site) {
  const list=site.template==='prime' ? primeStages : stages;
  const visible=new Set(activeItems(site).map(item=>item.stage));
  return list.filter(([id])=>visible.has(id));
}
export const pad = n => String(n).padStart(2, '0');
export const numberOf = n => n + (n === 1 ? ' foto' : ' fotos');
export const esc = s => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
export const clean = text => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const legs = ['Montante 01', 'Montante 02', 'Montante 03'];
const faces = ['Face 01', 'Face 02', 'Face 03'];
const levels = ['Nível 01', 'Nível 02', 'Topo'];
const supports = ['Detalhe da fixação', 'Vista geral'];
const checks = ['Azimute', 'Nível', 'Dimensões'];
const optional = [30, 31, 32, 42];
export const stages = [
  [1, 'Identificação e base', 'tag'],
  [4, 'Sistema trava-quedas', 'shield'],
  [8, 'Esteiramento e escada', 'ladder'],
  [17, 'Estrutura vertical', 'tower'],
  [30, 'Plataformas', 'layers'],
  [33, 'Balizamento e SPDA', 'lamp'],
  [36, 'Visadas', 'compass'],
  [42, 'Suportes de antena', 'radio'],
  [49, 'Altura e vistas finais', 'scan']
];

const rows = [
  ['Placa de identificação'],
  ['Vista da base (fundação)', legs],
  ['Vista da base (fixações)', legs],
  ['Sistema trava-quedas', ['Fixação inferior']],
  ['Sistema trava-quedas', ['Cabo tensionado']],
  ['Sistema trava-quedas', ['Espaçadores']],
  ['Sistema trava-quedas', ['Fixação superior']],
  ['Base do esteiramento vertical'],
  ['Aterramento do esteiramento vertical'],
  ['Vista geral do esteiramento vertical'],
  ['Base da escada de acesso à EV'],
  ['Aterramento da escada de acesso à EV'],
  ['Escada de acesso à EV', ['Vista de baixo para cima']],
  ['Vista geral da escada de acesso à EV'],
  ['Vista do topo da escada de acesso à EV'],
  ['Fixações da escada de acesso à EV'],
  ['Vista geral da EV a cerca de 100 m', faces],
  ['Verticalidade da EV de baixo para cima', legs],
  ['Talas de emenda / flange · Trecho inicial', legs],
  ['Talas de emenda / flange · Trecho intermediário', legs],
  ['Talas de emenda / flange · Trecho do topo', legs],
  ['Peças gerais', ['Trecho inicial']],
  ['Peças gerais', ['Trecho intermediário']],
  ['Peças gerais', ['Trecho do topo']],
  ['Verificação do aperto dos parafusos', ['Trecho inicial']],
  ['Fixações da EV', ['Trecho intermediário']],
  ['Verificação do aperto dos parafusos', ['Trecho intermediário']],
  ['Fixações da EV', ['Trecho do topo']],
  ['Verificação do aperto dos parafusos', ['Trecho do topo']],
  ['Plataformas', ['Vista inferior']],
  ['Plataformas', ['Vista superior']],
  ['Fixações das plataformas'],
  ['Balizamento noturno · Sinalizadores', levels],
  ['Balizamento noturno · Teste de funcionamento', levels],
  ['SPDA', ['Mastro', 'Fixações']],
  ...[0, 60, 120, 180, 240, 300].map(n => ['Visada de ' + n + '°', [''], n]),
  ['Anel dos suportes das antenas'],
  ['Suporte de antena MW', supports],
  ['Aferição do suporte MW · Detalhe', checks],
  ['Suporte de antena RF', supports],
  ['Aferição do suporte RF · Detalhe', checks],
  ['Suporte pegada', supports],
  ['Altura dos suportes de antena', ['Medida do solo até o suporte']],
  ['Verificação da altura da torre', ['Medida do solo até o topo da estrutura']],
  ['Planta do site', ['Foto do topo mostrando todos os lados do site']],
  ['Vista geral da estrutura', ['Estrutura por completo']],
  ['Placa TGB'],
  ['Escada de baixo para cima'],
  ['Alinhamento dos montantes'],
  ['FCI']
];
export const items = rows.map(([title, slots = [''], target = null], index) => {
  const id = index + 1;
  const stage = stages.filter(([start]) => start <= id).pop()[0];
  const detail = slots === legs ? 'Montantes 01, 02 e 03' : slots === faces ? 'Todas as faces' :
    slots === levels ? 'Níveis 01, 02 e topo' : slots.join(' · ');
  return { id, stage, title, detail, slots, target, mw: id===43 || id===44, optional: optional.includes(id) };
});

export function percent(filled,total){
  if(!total||filled===total)return '100';
  const value=filled*100/total;
  return value>0&&value<1?value.toFixed(1).replace('.',','):String(Math.floor(value));
}

export function progress(site, photos) {
  return activeItems(site).map(item => {
    const shots = photos.filter(p => p.meta.item === item.id);
    const counts = item.slots.map((_, i) => shots.filter(p => p.slot === i).length);
    const next = counts.indexOf(0);
    const skipped = item.optional && site.skipped.includes(item.id) && !shots.length;
    return { ...item, counts, next, shots, skipped, done: next < 0, filled: counts.filter(Boolean).length };
  });
}

// A galeria e os envios seguem a ordem da câmera.
export function orderedPhotos(rows) {
  return rows.flatMap(row=>[...row.shots].sort((a,b)=>a.slot-b.slot ||
    (a.meta.capturedAt||'').localeCompare(b.meta.capturedAt||'')));
}

export function bearing(degrees) {
  const cardinal = ['N', 'NE', 'L', 'SE', 'S', 'SO', 'O', 'NO'][Math.round(degrees / 45) % 8];
  return Number((Math.round(degrees * 10) % 3600 / 10).toFixed(1)) + '° ' + cardinal;
}
export function localDay(meta) {
  if (!meta.capturedAt) return '';
  const date = new Date(Date.parse(meta.capturedAt) + (meta.offsetMinutes ?? 0) * 60000);
  return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : '';
}
export function dateLabel(meta) {
  return localDay(meta).split('-').reverse().join('/') || 'Data da captura indisponível';
}
export function originLabel(meta) {
  if (meta.source !== 'gallery') return '';
  return meta.manualFields?.length ? 'Importada · dados editados' : 'Importada';
}
export function caption(meta) {
  const {gps, heading} = meta;
  const text = [
    meta.site + ' · ' + pad(meta.item) + '. ' + meta.title + (meta.variant ? ' · ' + meta.variant : ''),
    meta.address,
    meta.note,
    dateLabel(meta),
    gps ? 'Lat ' + gps.latitude.toFixed(6) + '°   Long ' + gps.longitude.toFixed(6) + '°' : 'GPS indisponível',
    gps && [gps.altitude != null ? 'Altitude ' + gps.altitude.toFixed(1) + ' m' : '',
      gps.accuracy != null ? 'Precisão ±' + gps.accuracy.toFixed(1) + ' m' : ''].filter(Boolean).join('   '),
    heading ? 'Azimute ' + bearing(heading.degrees) + (heading.reference === 'M' ? ' (magnético)' : ' (verdadeiro)') :
      'Azimute indisponível'
  ];
  return text.filter(Boolean).join('\n');
}

// Um endereço personalizado (inclusive vazio) vale só para esta imagem.
// Os demais acompanham as alterações no cadastro da obra.
export function applyCaption(meta, site){
  meta.site=meta.siteLabel??site.name;
  meta.address=meta.photoAddress??site.address??'';
  meta.addressSource=meta.photoAddress!=null?'manual':site.addressSource;
  meta.caption=caption(meta);
  return meta;
}
