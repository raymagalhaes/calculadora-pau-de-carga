import { tagJPEG, sidecar } from './metadata.js';
import { makeZip } from './zip.js';
import { applyCaption, clean, esc, localDay, numberOf, originLabel } from './roteiro.js';

const number = n => String(n).padStart(3, '0');
const slug = (value, limit) => clean(String(value || '')).replace(/[^a-z0-9]+/g, '-')
  .slice(0, limit).replace(/^-|-$/g, '');

// O identificador distingue fotos da mesma posição feitas no mesmo dia.
export function photoName(meta, id) {
  const date = localDay(meta).replaceAll('-', '');
  const position = Number.isInteger(meta.slot) ? number(meta.slot + 1) : '';
  const key = String(id).replace(/[^a-z0-9-]/gu, c => '_' + c.codePointAt(0).toString(16) + '_');
  return [number(meta.item), position, slug(meta.title, 32), slug(meta.variant, 24), date, key]
    .filter(Boolean).join('_');
}

function slotLabel(row, index) {
  const name = row.slots[index] || 'Foto';
  if (row.slots.indexOf(row.slots[index]) === row.slots.lastIndexOf(row.slots[index])) return name;
  const occurrence = row.slots.slice(0, index + 1).filter(s => s === row.slots[index]).length;
  return name + ' · ' + occurrence;
}

function reportData(site, photos, rows) {
  const pending = [];
  const items = rows.map(row => {
    const info = { item: row.id, title: row.title, sector: row.sector };
    const slots = row.slots.map((_, i) => {
      const label = slotLabel(row, i);
      if (!row.skipped && !row.counts[i]) {
        pending.push({ ...info, slot: i, label });
      }
      return { label, count: row.counts[i] };
    });
    const status = row.skipped ? 'Não se aplica' : row.done ? 'Concluído' : 'Pendente';
    return { ...info, status, slots };
  });

  // O roteiro ativo define a ordem e quais imagens pertencem a esta exportação.
  // Fotos de uma etapa desativada permanecem no aparelho, fora do pacote.
  const order = new Map(rows.map((row, i) => [row.id, i]));
  const ordered = photos.filter(p => order.has(p.meta.item)).sort((a, b) =>
    order.get(a.meta.item) - order.get(b.meta.item) ||
    a.slot - b.slot || (a.meta.capturedAt || '').localeCompare(b.meta.capturedAt || ''));
  const files = ordered.map(({ id, slot, meta }) => {
    meta = applyCaption({...meta}, site);
    const { sector } = rows[order.get(meta.item)];
    const folder = sector ? 'fotos/RF/Setor-' + sector + '/' : 'fotos/';
    const base = folder + photoName(meta, id);
    return { id, slot, sector, meta, jpg: base + '.jpg', xmp: base + '.xmp', txt: base + '.txt' };
  });
  return {
    generatedAt: new Date().toISOString(),
    site: {
      id: site.id, name: site.name, address: site.address || '',
      addressSource: site.addressSource === 'photon' ? 'photon' : undefined,
      template: site.template, hasMW: site.hasMW !== false
    },
    items, pending, photos: files
  };
}

// O HTML extraído abre offline. Mostrar ou ocultar a legenda depende apenas de CSS.
const styles = `
*{box-sizing:border-box}
body{margin:auto;max-width:1150px;padding:clamp(14px,4vw,44px);background:#f1f4f6;color:#142b3d;
  font:15px/1.5 system-ui,sans-serif;overflow-wrap:anywhere}
header{background:#102f44;color:white;border-radius:18px;padding:clamp(19px,4vw,38px)}
header b{letter-spacing:.12em;font-size:12px;color:#8ee5d1;text-transform:uppercase}
h1,h2,p,figure{margin:0}
h1{font-size:clamp(24px,5vw,41px);line-height:1.15;margin:.4em 0}
header p{font-size:14px;color:#e2eff3}
header .address{color:inherit;font-weight:600;font-size:16px;overflow-wrap:anywhere;margin-bottom:10px}
nav{display:flex;flex-wrap:wrap;align-items:center;gap:10px 20px;margin-top:20px}
a{color:inherit;text-underline-offset:3px}
nav a,nav span{background:#23465b;padding:7px 13px;border-radius:8px;font-weight:600}
input{accent-color:#087965;width:19px;height:19px;vertical-align:middle;margin:22px 7px 22px 0}
label{cursor:pointer;font-weight:600}
main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,395px),1fr));gap:20px}
.group{grid-column:1/-1;display:flex;align-items:center;justify-content:space-between;gap:12px;
  border-left:5px solid #ff842e;background:#142337;color:white;padding:15px 18px;border-radius:8px;
  font-size:20px;break-after:avoid;scroll-margin-top:14px}
.group small{font-size:14px;color:#e2eff3;font-weight:500}
figure{background:#fff;border:1px solid #dbe3e6;border-radius:14px;overflow:hidden;min-width:0;
  display:flex;flex-direction:column;break-inside:avoid}
h2{font-size:18px;line-height:1.35}
figure h2{display:flex;align-items:baseline;gap:10px;padding:15px 16px}
strong{letter-spacing:.04em;font:600 14px monospace;color:#087965}
figure p{padding:0 16px 12px;color:#546570;font-size:14px}
.media{display:grid;isolation:isolate;background:transparent}
.media>*{grid-area:1 / 1;min-width:0}
img{display:block;width:100%;height:auto;align-self:end}
.caption{align-self:end;z-index:1;color:white;padding:12px;
  font:650 16px/1.35 system-ui,sans-serif;white-space:pre-wrap;font-variant-numeric:tabular-nums;
  text-shadow:-1px -1px 0 #000,1px -1px 0 #000,-1px 1px 0 #000,1px 1px 0 #000,0 1px 3px #000}
@supports (paint-order:stroke fill) and (-webkit-text-stroke:1px #000){
  .caption{-webkit-text-stroke:.16em #090b0e;paint-order:stroke fill;text-shadow:0 1px 2px #0009}
}
.caption::first-line{font-weight:700}
#sub:not(:checked)~main .caption{display:none}
figcaption{padding:12px 16px;color:#21635c;display:flex;gap:15px;font-size:14px;font-weight:600}
section{margin-top:24px;border-top:2px solid #c6d1d7;padding-top:18px}
section h2{margin-bottom:12px;break-after:avoid}
section p{break-inside:avoid;padding:9px;border-bottom:1px solid #dde5e9}
section p:nth-of-type(odd){background:#fff}
section strong{margin-right:10px}
footer{margin-top:24px;color:#506578;font-size:13px}
@page{size:A4;margin:12mm}
@media print{
  body,header,header b,header p,.media,.caption,figure,figure p,footer,strong{background:white;color:black}
  body,header{padding:0;font-size:10pt}
  header{margin:0 0 5mm}
  h1{font-size:18pt}
  h2,figure h2{font-size:11pt;padding:0 0 2mm}
  .group,.group small{background:white;color:black}
  .group{font-size:14pt;padding:2mm 3mm;border-radius:0;margin:4mm 0 2mm;border-color:#142337}
  nav,input,label,figcaption,footer span{display:none}
  footer{margin-top:0}
  footer>a{display:block;margin-top:4mm}
  main,.media,figure{display:block}
  figure{border-radius:0;padding:3mm;margin-bottom:4mm;overflow:visible}
  figure p{padding:0 0 2mm;font-size:10pt}
  img{width:auto;height:auto;max-width:100%;max-height:96mm;margin:auto}
  .caption{font-size:10pt;padding:2mm 0 0;text-shadow:none;-webkit-text-stroke:0}
}`;

function photoCard({ meta, jpg, xmp, txt }, i, total) {
  const title = esc(meta.title);
  const variant = meta.variant ? ' · ' + esc(meta.variant) : '';
  return `<figure>
    <h2><strong>${esc(number(meta.item))}</strong> ${title}</h2>
    <p>Registro ${i + 1} de ${total}${variant}${originLabel(meta) ? ' · '+originLabel(meta) : ''}</p>
    <div class="media">
      <img src="${esc(jpg)}" decoding="async" alt="${title}${variant}">
      <div class="caption">${esc(meta.caption)}</div>
    </div>
    <figcaption><a href="${esc(jpg)}">Abrir foto</a><a href="${esc(txt)}">Legenda</a><a href="${esc(xmp)}" download>XMP</a></figcaption>
  </figure>`;
}

function list(id, title, entries) {
  if (!entries.length) return '';
  return `<section id="${id}"><h2>${title}</h2>${entries.map(entry =>
    `<p><strong>${esc(number(entry.item))}</strong>${esc(entry.title)}${entry.label && entry.label !== 'Foto' ? ' · ' + esc(entry.label) : ''}</p>`
  ).join('')}</section>`;
}

function htmlReport({ generatedAt, site, photos, items, pending }) {
  const skipped = items.filter(item => item.status === 'Não se aplica');
  const complete = items.filter(item => item.status === 'Concluído').length;
  const time = new Date(generatedAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
  const sectors = [...new Set(photos.map(p => p.sector).filter(Boolean))];
  const links = sectors.map(n => `<a href="#rf-${esc(n)}">RF · Setor ${esc(n)}</a>`).join('');
  const gallery = photos.map((photo, i) => {
    const { sector } = photo;
    let heading = '';
    if (sector !== photos[i - 1]?.sector) {
      if (sector) {
        const count = photos.filter(p => p.sector === sector).length;
        heading = `<h2 class="group" id="rf-${esc(sector)}">RF · Setor ${esc(sector)}<small>${numberOf(count)}</small></h2>`;
      } else {
        heading = '<h2 class="group">Demais registros</h2>';
      }
    }
    return heading + photoCard(photo, i, photos.length);
  }).join('\n');
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src 'self' file:; base-uri 'none'; form-action 'none'">
<title>Relatório de fotos · ${esc(site.name)}</title>
<style>${styles}</style>
</head>
<body>
<header>
  <b>CAW${site.template === 'prime' ? ' Prime' : ''} · Relatório de fotos da torre</b>
  <h1>${esc(site.name)}</h1>
  ${site.address.trim() ? `<p class="address">${esc(site.address)}</p>` : ''}
  <p>Gerado em ${esc(time)} · ${numberOf(photos.length)} · Itens concluídos ${complete}/${items.length - skipped.length}</p>
  <nav>${pending.length ? `<a href="#pendentes">${pending.length} ${pending.length === 1 ? 'pendência' : 'pendências'}</a>` : '<span>Sem pendências</span>'}
    ${skipped.length ? `<a href="#dispensados">Não se aplica (${skipped.length})</a>` : ''}${links}</nav>
</header>
<input type="checkbox" id="sub" checked><label for="sub">Mostrar legendas</label>
<main>${gallery}</main>
${list('pendentes', 'Fotos pendentes', pending)}
${list('dispensados', 'Não se aplica a esta obra', skipped)}
<footer><span>Extraia todo o ZIP e mantenha a pasta de fotos junto deste relatório. <a href="relatorio.json" download>Baixar dados em JSON</a></span>
${site.addressSource === 'photon' ? '<a href="https://www.openstreetmap.org/copyright" rel="noreferrer">© OpenStreetMap contributors</a>' : ''}</footer>
</body></html>`;
}

export async function packageReport(site, photos, rows, getBlob, onProgress) {
  const report = reportData(site, photos, rows);
  const entries = [
    { name: 'relatorio.html', data: htmlReport(report) },
    { name: 'relatorio.json', data: JSON.stringify(report, null, 2) }
  ];
  for (const { id, meta, jpg, txt, xmp } of report.photos) {
    entries.push(
      { name: jpg, data: async () => {
        const blob = await getBlob(id);
        if (!blob) throw new Error('Não foi possível ler a foto do item ' + meta.item + '.');
        return tagJPEG(blob, meta);
      } },
      { name: xmp, data: () => sidecar(meta) },
      { name: txt, data: meta.caption }
    );
  }
  const zip = await makeZip(entries, onProgress);
  const filename = 'CAW_' + (slug(site.name, 58) || 'obra') + '_' + report.generatedAt.slice(0, 10) + '.zip';
  return new File([zip], filename, { type: 'application/zip' });
}
