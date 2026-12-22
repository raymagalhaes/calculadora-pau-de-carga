import { tagJPEG, sidecar } from './metadata.js';
import { makeZip } from './zip.js';
import { clean, esc, numberOf } from './roteiro.js';

const number = n => String(n).padStart(3, '0');
const slug = (value, limit) => clean(String(value || '')).replace(/[^a-z0-9]+/g, '-')
  .slice(0, limit).replace(/^-|-$/g, '');

// O identificador distingue até duas capturas do mesmo ponto no mesmo segundo.
export function photoName(meta, id) {
  const date = String(meta.capturedAt || '').replace(/\D/g, '').slice(0, 17);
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
    const slots = row.slots.map((_, i) => {
      const label = slotLabel(row, i);
      if (!row.skipped && !row.counts[i]) {
        pending.push({ item: row.id, title: row.title, slot: i, label });
      }
      return { label, count: row.counts[i] };
    });
    const status = row.skipped ? 'Não se aplica' : row.done ? 'Concluído' : 'Pendente';
    return { item: row.id, title: row.title, status, slots };
  });

  const order = new Map(rows.map((row, i) => [row.id, i]));
  const ordered = [...photos].sort((a, b) =>
    (order.get(a.meta.item) ?? Infinity) - (order.get(b.meta.item) ?? Infinity) ||
    a.slot - b.slot || (a.meta.capturedAt || '').localeCompare(b.meta.capturedAt || ''));
  const files = ordered.map(({ id, slot, meta }) => {
    const base = 'fotos/' + photoName(meta, id);
    return { id, slot, meta, jpg: base + '.jpg', xmp: base + '.xmp', txt: base + '.txt' };
  });
  return {
    generatedAt: new Date().toISOString(),
    site: { id: site.id, name: site.name, template: site.template },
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
nav{display:flex;flex-wrap:wrap;align-items:center;gap:10px 20px;margin-top:20px}
a{color:inherit;text-underline-offset:3px}
nav a,nav span{background:#23465b;padding:7px 13px;border-radius:8px;font-weight:600}
input{accent-color:#087965;width:19px;height:19px;vertical-align:middle;margin:22px 7px 22px 0}
label{cursor:pointer;font-weight:600}
main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,380px),1fr));gap:18px}
figure{background:#fff;border:1px solid #dbe3e6;border-radius:14px;overflow:hidden;min-width:0;
  display:flex;flex-direction:column;break-inside:avoid}
h2{font-size:17px;line-height:1.3}
figure h2{display:flex;align-items:baseline;gap:10px;padding:15px 16px}
strong{letter-spacing:.04em;font:600 14px monospace;color:#087965}
figure p{padding:0 16px 12px;color:#546570;font-size:14px}
.media{display:grid;isolation:isolate;flex:1;background:#172d39}
.media>*{grid-area:1 / 1;min-width:0}
img{display:block;width:100%;height:100%;max-height:75vh;object-fit:contain;align-self:center}
.caption{align-self:end;z-index:1;color:white;background:#071b29cc;padding:13px 16px;
  font:500 14px/1.45 system-ui,sans-serif;white-space:pre-wrap;font-variant-numeric:tabular-nums}
#sub:not(:checked)~main .caption{display:none}
figcaption{padding:12px 16px;color:#21635c;display:flex;gap:15px;font-size:14px;font-weight:600}
section{margin-top:24px;border-top:2px solid #c6d1d7;padding-top:18px}
section h2{margin-bottom:12px;break-after:avoid}
section p{break-inside:avoid;padding:7px 0;border-bottom:1px solid #dde5e9}
section strong{margin-right:10px}
footer{margin-top:24px;color:#506578;font-size:13px}
@page{size:A4;margin:12mm}
@media print{
  body,header,header b,header p,.media,.caption,figure,figure p,footer,strong{background:white;color:black}
  body,header{padding:0;font-size:10pt}
  header{margin:0 0 5mm}
  h1{font-size:18pt}
  h2,figure h2{font-size:11pt;padding:0 0 2mm}
  nav,input,label,figcaption,footer{display:none}
  main,.media,figure{display:block}
  figure{border-radius:0;padding:3mm;margin-bottom:4mm;overflow:visible}
  figure p{padding:0 0 2mm;font-size:10pt}
  img{width:auto;height:auto;max-width:100%;max-height:96mm;margin:auto}
  .caption{font-size:9pt;padding:2mm 0 0}
}`;

function photoCard({ meta, jpg, xmp, txt }, i, total) {
  const title = esc(meta.title);
  const variant = meta.variant ? ' · ' + esc(meta.variant) : '';
  return `<figure>
    <h2><strong>${esc(number(meta.item))}</strong> ${title}</h2>
    <p>Registro ${i + 1} de ${total}${variant}</p>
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
  <p>Gerado em ${esc(time)} · ${numberOf(photos.length)} · Itens concluídos ${complete}/${items.length - skipped.length}</p>
  <nav>${pending.length ? `<a href="#pendentes">${pending.length} ${pending.length === 1 ? 'pendência' : 'pendências'}</a>` : '<span>Sem pendências</span>'}
    ${skipped.length ? `<a href="#dispensados">Não se aplica (${skipped.length})</a>` : ''}</nav>
</header>
<input type="checkbox" id="sub" checked><label for="sub">Mostrar legendas</label>
<main>${photos.map((photo, i) => photoCard(photo, i, photos.length)).join('\n')}</main>
${list('pendentes', 'Fotos pendentes', pending)}
${list('dispensados', 'Não se aplica a esta obra', skipped)}
<footer>Extraia todo o ZIP e mantenha a pasta de fotos junto deste relatório. <a href="relatorio.json" download>Baixar dados em JSON</a></footer>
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
