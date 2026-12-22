// O mesmo pacote XMP vai no arquivo .xmp e dentro do JPEG, sem pintar a legenda.
const utf8 = new TextEncoder();
const pad = n => String(n).padStart(2, '0');
const ascii = s => utf8.encode(s + '\0');
const xml = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/\r/g, '&#13;').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '�');

function values(meta) {
  const minutes = Number.isInteger(meta.offsetMinutes) ? meta.offsetMinutes : 0;
  // Os valores digitados são anotações CAW, separadas das leituras EXIF.
  const manual = new Set(meta.source === 'gallery' ? meta.manualFields : []);
  const instant = manual.has('date') ? NaN : Date.parse(meta.capturedAt);
  const local = Number.isFinite(instant) ? new Date(instant + minutes * 60000).toISOString().slice(0, 23) : null;
  const offset = (minutes < 0 ? '-' : '+') + pad(Math.floor(Math.abs(minutes) / 60)) + ':' + pad(Math.abs(minutes) % 60);
  const { gps, heading } = meta;
  const pos = !manual.has('gps') && Number.isFinite(gps?.latitude) && Math.abs(gps.latitude) <= 90 &&
    Number.isFinite(gps.longitude) && Math.abs(gps.longitude) <= 180 ? gps : null;
  const bearing = !manual.has('heading') && Number.isFinite(heading?.degrees) && ['M', 'T'].includes(heading.reference)
    ? (Math.round(heading.degrees * 10000) % 3600000 + 3600000) % 3600000 : null;
  return { local, offset, pos, bearing };
}

function xmpCoord(n, ref) {
  const units = Math.round(Math.abs(n) * 60e8);
  return Math.floor(units / 60e8) + ',' + ((units % 60e8) / 1e8).toFixed(8) + ref;
}

export function sidecar(meta) {
  const { local, offset, pos, bearing } = values(meta);
  const fields = local ? { 'xmp:CreateDate': local + offset, 'exif:DateTimeOriginal': local + offset } : {};
  if (meta.address) fields['caw:address'] = xml(meta.address);
  if (meta.addressSource === 'photon') fields['dc:source'] = '© OpenStreetMap contributors · https://www.openstreetmap.org/copyright';
  if (pos) {
    fields['exif:GPSLatitude'] = xmpCoord(pos.latitude, pos.latitude < 0 ? 'S' : 'N');
    fields['exif:GPSLongitude'] = xmpCoord(pos.longitude, pos.longitude < 0 ? 'W' : 'E');
    if (Number.isFinite(pos.altitude)) {
      fields['exif:GPSAltitudeRef'] = pos.altitude < 0 ? 1 : 0;
      fields['exif:GPSAltitude'] = Math.round(Math.abs(pos.altitude) * 1000) + '/1000';
    }
    if (Number.isFinite(pos.accuracy) && pos.accuracy >= 0) {
      fields['exifEX:GPSHPositioningError'] = Math.round(pos.accuracy * 100) + '/100';
    }
    if (Number.isFinite(pos.timestamp)) fields['exif:GPSTimeStamp'] = new Date(pos.timestamp).toISOString();
  }
  if (bearing !== null) {
    fields['exif:GPSImgDirectionRef'] = meta.heading.reference;
    fields['exif:GPSImgDirection'] = bearing + '/10000';
  }
  return `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/"
    xmlns:exif="http://ns.adobe.com/exif/1.0/" xmlns:xmp="http://ns.adobe.com/xap/1.0/"
    xmlns:exifEX="http://cipa.jp/exif/1.0/" xmlns:caw="urn:caw:fotos:1.0/">
   <dc:description><rdf:Alt><rdf:li xml:lang="x-default">${xml(meta.caption)}</rdf:li></rdf:Alt></dc:description>
   ${Object.entries(fields).map(([key, value]) => `<${key}>${value}</${key}>`).join('\n   ')}
   <caw:metadata>${xml(JSON.stringify(meta))}</caw:metadata>
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`;
}

function words(...numbers) {
  const view = new DataView(new ArrayBuffer(4 * numbers.length));
  numbers.forEach((n, i) => view.setUint32(4 * i, n, true));
  return new Uint8Array(view.buffer);
}

function dms(n) {
  const units = Math.round(Math.abs(n) * 3600e6);
  return words(Math.floor(units / 3600e6), 1, Math.floor(units / 60e6) % 60, 1, units % 60e6, 1e6);
}

function utf16le(s) {
  const view = new DataView(new ArrayBuffer(2 * s.length));
  for (let i = 0; i < s.length; i++) view.setUint16(i * 2, s.charCodeAt(i), true);
  return new Uint8Array(view.buffer);
}

// TIFF little-endian. Cada entrada é [tag, tipo, bytes]. Os ponteiros são
// relativos ao início do TIFF. Valores de até 4 bytes ficam na própria entrada.
const BYTE = 1, ASCII = 2, LONG = 4, RATIONAL = 5, UNDEFINED = 7;
const dirSize = entries => 6 + entries.length * 12;

function tiff(dirs) {
  const tableEnd = 8 + dirs.reduce((sum, entries) => sum + dirSize(entries), 0);
  const padded = bytes => bytes.length + bytes.length % 2;
  const extra = dirs.flat().reduce((n, [, , bytes]) => n + (bytes.length > 4 ? padded(bytes) : 0), 0);
  const out = new Uint8Array(tableEnd + extra);
  const view = new DataView(out.buffer);
  out.set([0x49, 0x49, 42, 0, 8, 0, 0, 0]);
  let cursor = 8, data = tableEnd;
  for (const entries of dirs) {
    view.setUint16(cursor, entries.length, true);
    cursor += 2;
    for (const [tag, type, bytes] of entries) {
      view.setUint16(cursor, tag, true);
      view.setUint16(cursor + 2, type, true);
      const size = type === RATIONAL ? 8 : type === LONG ? 4 : 1;
      view.setUint32(cursor + 4, bytes.length / size, true);
      if (bytes.length <= 4) out.set(bytes, cursor + 8);
      else {
        view.setUint32(cursor + 8, data, true);
        out.set(bytes, data);
        data += padded(bytes);
      }
      cursor += 12;
    }
    cursor += 4; // Nenhum diretório encadeado ou miniatura.
  }
  return out;
}

function exif(meta) {
  const { local, offset, pos, bearing } = values(meta);
  const gps = [];
  if (pos || bearing !== null) gps.push([0, BYTE, [2, 3, 0, 0]]);
  if (pos) {
    gps.push([1, ASCII, ascii(pos.latitude < 0 ? 'S' : 'N')], [2, RATIONAL, dms(pos.latitude)],
      [3, ASCII, ascii(pos.longitude < 0 ? 'W' : 'E')], [4, RATIONAL, dms(pos.longitude)]);
    if (Number.isFinite(pos.altitude)) {
      gps.push([5, BYTE, [pos.altitude < 0 ? 1 : 0]],
        [6, RATIONAL, words(Math.round(Math.abs(pos.altitude) * 1000), 1000)]);
    }
    if (Number.isFinite(pos.timestamp)) {
      const utc = new Date(pos.timestamp);
      gps.push([7, RATIONAL, words(utc.getUTCHours(), 1, utc.getUTCMinutes(), 1,
        utc.getUTCSeconds() * 1000 + utc.getUTCMilliseconds(), 1000)],
        [29, ASCII, ascii(utc.toISOString().slice(0, 10).replaceAll('-', ':'))]);
    }
    gps.push([18, ASCII, ascii('WGS-84')]);
    if (Number.isFinite(pos.accuracy) && pos.accuracy >= 0) {
      gps.push([31, RATIONAL, words(Math.round(pos.accuracy * 100), 100)]);
    }
  }
  if (bearing !== null) {
    gps.push([16, ASCII, ascii(meta.heading.reference)], [17, RATIONAL, words(bearing, 10000)]);
  }
  gps.sort((a, b) => a[0] - b[0]);

  const date = local && ascii(local.slice(0, 19).replaceAll('-', ':').replace('T', ' '));
  const comment = new Uint8Array([...ascii('UNICODE'), ...utf16le('\uFEFF' + meta.caption)]);
  const details = [[0x9000, UNDEFINED, utf8.encode('0232')]];
  if (date) details.push(
    [0x9003, ASCII, date], [0x9004, ASCII, date],
    [0x9010, ASCII, ascii(offset)], [0x9011, ASCII, ascii(offset)], [0x9012, ASCII, ascii(offset)]
  );
  details.push([0x9286, UNDEFINED, comment]);
  if (date) details.push([0x9291, ASCII, ascii(local.slice(20))]);
  const detailsPtr = [0x8769, LONG], gpsPtr = [0x8825, LONG];
  const main = [detailsPtr];
  if (date) main.unshift([0x0132, ASCII, date]);
  if (gps.length) main.push(gpsPtr);
  main.push([0x9c9c, BYTE, utf16le(meta.caption + '\0')]); // XPComment
  const next = 8 + dirSize(main);
  detailsPtr.push(words(next));
  if (gps.length) gpsPtr.push(words(next + dirSize(details)));
  return tiff(gps.length ? [main, details, gps] : [main, details]);
}

function app1(prefix, data) {
  const size = 2 + prefix.length + data.length;
  if (size > 65535) throw new Error('Metadados muito longos. Reduza o texto da legenda.');
  return [new Uint8Array([0xff, 0xe1, size >> 8, size & 255]), prefix, data];
}

export async function tagJPEG(blob, meta) {
  // O canvas fornece JPEG novo. Preservar APP0/JFIF, se houver, e todo o fluxo de imagem.
  const head = new Uint8Array(await blob.slice(0, 6).arrayBuffer());
  if (head.length < 6 || head[0] !== 0xff || head[1] !== 0xd8 || head[2] !== 0xff) {
    throw new Error('A imagem da câmera não está em formato JPEG.');
  }
  const start = head[3] === 0xe0 ? 4 + head[4] * 256 + head[5] : 2;
  if (start >= blob.size) throw new Error('Imagem JPEG incompleta.');
  return new Blob([
    blob.slice(0, start),
    ...app1(ascii('Exif\0'), exif(meta)),
    ...app1(ascii('http://ns.adobe.com/xap/1.0/'), utf8.encode(sidecar(meta))),
    blob.slice(start),
  ], { type: 'image/jpeg' });
}
