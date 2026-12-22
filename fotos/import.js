// A galeria fornece leituras do arquivo original, nunca dos sensores atuais.
const empty = () => ({ gps: null, heading: null, capturedAt: null, offsetMinutes: null, assumedOffset: false });

function validUTC(year, month, day, h, m, s, ms) {
  if (year < 1000 || h > 23 || m > 59 || s > 59) return null;
  const value = Date.UTC(year, month - 1, day, h, m, s, ms);
  const date = new Date(value);
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
    ? value : null;
}

function captureTime(details) {
  // DateTime (IFD0) pode ser a última edição da imagem. Só vale DateTimeOriginal.
  const match = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(details(0x9003));
  if (!match) return null;
  const [year, month, day, h, m, s] = match.slice(1).map(Number);
  const fraction = details(0x9291);
  const ms = /^\d+$/.test(fraction) ? Number(fraction.slice(0, 3).padEnd(3, '0')) : 0;
  const time = validUTC(year, month, day, h, m, s, ms);
  if (time === null) return null;
  const zone = details(0x9011);
  let offsetMinutes;
  if (zone) {
    const parts = /^([+-])(\d{2}):(\d{2})$/.exec(zone);
    if (!parts || Number(parts[3]) > 59) return null;
    offsetMinutes = (parts[1] === '-' ? -1 : 1) * (Number(parts[2]) * 60 + Number(parts[3]));
    if (Math.abs(offsetMinutes) > 14 * 60) return null;
  } else {
    const local = new Date(year, month - 1, day, h, m, s, ms);
    offsetMinutes = -local.getTimezoneOffset();
    if (time - offsetMinutes * 60000 !== local.getTime()) return null;
  }
  return { capturedAt: new Date(time - offsetMinutes * 60000).toISOString(), offsetMinutes, assumedOffset: !zone };
}

function gpsTime(gps) {
  const date = /^(\d{4}):(\d{2}):(\d{2})$/.exec(gps(29));
  const parts = gps(7);
  if (!date || !Array.isArray(parts)) return null;
  const [h, m, s] = parts;
  if (!Number.isInteger(h) || !Number.isInteger(m) || s >= 60) return null;
  return validUTC(...date.slice(1).map(Number), h, m, Math.floor(s), Math.floor(s % 1 * 1000 + 1e-6));
}

function coordinate(parts, ref, positive, negative, max) {
  if (!Array.isArray(parts) || (ref !== positive && ref !== negative)) return null;
  const [d, m, s] = parts;
  const value = d + m / 60 + s / 3600;
  return m < 60 && s < 60 && value <= max ? (ref === positive ? value : -value) : null;
}

// O DataView termina no fim do segmento APP1. Nenhum ponteiro TIFF pode
// endereçar o resto do JPEG. Só lemos os tipos e tamanhos usados pelos campos.
function parse(view) {
  const order = view.getUint16(0);
  const le = order === 0x4949;
  const short = p => view.getUint16(p, le), long = p => view.getUint32(p, le);
  if ((!le && order !== 0x4d4d) || short(2) !== 42) return empty();

  function directory(start) {
    const entries = new Map();
    if (Number.isInteger(start) && start >= 8 && start + 2 <= view.byteLength) {
      const end = start + 2 + 12 * short(start);
      if (end <= view.byteLength) {
        for (let p = start + 2; p < end; p += 12) entries.set(short(p), p);
      }
    }
    return tag => {
      const p = entries.get(tag);
      if (p === undefined) return null;
      const type = short(p + 2), count = long(p + 4);
      if (type === 1 && tag !== 5) return null;
      if (type === 4 && tag !== 0x8769 && tag !== 0x8825) return null;
      if (type === 5 && ![2, 4, 6, 7, 17, 31].includes(tag)) return null;
      if (type === 2 && ![1, 3, 16, 29, 0x9003, 0x9291, 0x9011].includes(tag)) return null;
      if (type === 4 && count === 1) return long(p + 8);
      if (type === 1 && count === 1) return view.getUint8(p + 8);
      if (type === 2 && count > 0 && count <= 64) {
        const at = count <= 4 ? p + 8 : long(p + 8);
        if (at + count > view.byteLength) return null;
        const bytes = new Uint8Array(view.buffer, view.byteOffset + at, count);
        return String.fromCharCode(...bytes).split('\0')[0].trim();
      }
      if (type !== 5 || (count !== 1 && count !== 3)) return null;
      const at = long(p + 8);
      if (at < 8 || at + count * 8 > view.byteLength) return null;
      const values = [];
      for (let i = at; i < at + count * 8; i += 8) {
        const divisor = long(i + 4);
        if (!divisor) return null;
        values.push(long(i) / divisor);
      }
      return count === 1 ? values[0] : values;
    };
  }

  const root = directory(long(4));
  const details = directory(root(0x8769)), geo = directory(root(0x8825));
  const result = { ...empty(), ...captureTime(details) };
  const latitude = coordinate(geo(2), geo(1), 'N', 'S', 90);
  const longitude = coordinate(geo(4), geo(3), 'E', 'W', 180);
  if (latitude !== null && longitude !== null) {
    const ref = geo(5), height = geo(6), error = geo(31);
    const altitude = [0, 1].includes(ref) && Number.isFinite(height) ? height * (ref ? -1 : 1) : null;
    const accuracy = Number.isFinite(error) ? error : null;
    result.gps = { latitude, longitude, altitude, accuracy, timestamp: gpsTime(geo) };
  }
  const reference = geo(16), degrees = geo(17);
  if (['T', 'M'].includes(reference) && Number.isFinite(degrees) && degrees <= 360) {
    result.heading = { degrees: degrees % 360, reference, source: 'EXIF' };
  }
  return result;
}

export async function readPhoto(file) {
  try {
    // Limite fixo de leitura, inclusive para arquivos inválidos ou muito grandes.
    const bytes = new Uint8Array(await file.slice(0, 2 * 1024 * 1024).arrayBuffer());
    if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return empty();
    let p = 2;
    while (p + 4 <= bytes.length && bytes[p] === 0xff) {
      while (bytes[p] === 0xff) p++;
      const marker = bytes[p++];
      if (marker === 0xda || marker === 0xd9) break;
      const length = bytes[p] * 256 + bytes[p + 1];
      if (length < 2 || p + length > bytes.length) break;
      if (marker === 0xe1 && length >= 16 &&
          String.fromCharCode(...bytes.subarray(p + 2, p + 8)) === 'Exif\0\0') {
        return parse(new DataView(bytes.buffer, p + 8, length - 8));
      }
      p += length;
    }
  } catch { /* Sem EXIF legível. */ }
  return empty();
}
