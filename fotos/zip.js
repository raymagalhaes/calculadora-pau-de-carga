// ZIP sem compressão. JPEGs já são comprimidos e podem ser reutilizados como Blobs.
const table = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = (n >>> 1) ^ (n & 1 ? 0xedb88320 : 0)
  return n
})

async function crc32(blob) {
  let crc = 0xffffffff
  const chunk = 1024 * 1024
  for (let start = 0; start < blob.size; start += chunk) {
    const bytes = new Uint8Array(await blob.slice(start, start + chunk).arrayBuffer())
    for (let i = 0; i < bytes.length; i++) {
      crc = table[(crc ^ bytes[i]) & 255] ^ (crc >>> 8)
    }
  }
  return (crc ^ 0xffffffff) >>> 0
}

export async function makeZip(entries, onProgress = () => {}) {
  const tooLarge = 'Este relatório excede os limites do ZIP. Exporte em partes menores.'
  if (entries.length >= 0xffff) throw new RangeError(tooLarge)

  const encoder = new TextEncoder()
  const names = new Set()
  const files = []
  const directory = []
  const now = new Date()
  const time = now.getHours() << 11 | now.getMinutes() << 5 | now.getSeconds() >> 1
  const year = Math.max(1980, Math.min(2107, now.getFullYear()))
  const date = (year - 1980) << 9 | (now.getMonth() + 1) << 5 | now.getDate()
  let offset = 0
  let directorySize = 0

  for (const { name, data } of entries) {
    if (!name || /[\\\0]|^[a-z]:/i.test(name) ||
        name.split('/').some(part => !part || part === '.' || part === '..')) {
      throw new Error('Caminho inválido no ZIP: ' + name)
    }
    if (names.has(name)) throw new Error('Nome repetido no ZIP: ' + name)
    names.add(name)
    const path = encoder.encode(name)
    if (path.length > 0xffff) throw new RangeError('Nome de arquivo longo demais para o ZIP.')

    const value = typeof data === 'function' ? await data() : data
    const blob = typeof value === 'string' ? new Blob([value]) : value
    if (!(blob instanceof Blob)) throw new TypeError('Arquivo inválido: ' + name)
    const size = 30 + path.length + blob.size
    directorySize += 46 + path.length
    // O formato ZIP clássico usa offsets de 32 bits.
    if (offset + size + directorySize + 22 >= 0xffffffff) throw new RangeError(tooLarge)

    const local = new DataView(new ArrayBuffer(30))
    local.setUint32(0, 0x04034b50, true)
    local.setUint16(4, 20, true)
    local.setUint16(6, 0x0800, true) // Nome em UTF-8
    local.setUint16(10, time, true)
    local.setUint16(12, date, true)
    local.setUint32(14, await crc32(blob), true)
    local.setUint32(18, blob.size, true)
    local.setUint32(22, blob.size, true)
    local.setUint16(26, path.length, true)
    files.push(local, path, blob)

    const central = new DataView(new ArrayBuffer(46))
    central.setUint32(0, 0x02014b50, true)
    central.setUint16(4, 20, true)
    new Uint8Array(central.buffer, 6, 26).set(new Uint8Array(local.buffer, 4))
    central.setUint32(42, offset, true)
    directory.push(central, path)
    offset += size
    onProgress(names.size, entries.length)
  }

  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true)
  end.setUint16(8, entries.length, true)
  end.setUint16(10, entries.length, true)
  end.setUint32(12, directorySize, true)
  end.setUint32(16, offset, true)
  return new Blob([...files, ...directory, end], { type: 'application/zip' })
}
