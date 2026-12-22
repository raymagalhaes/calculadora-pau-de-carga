// Limite de memória por foto. O canvas novo também elimina metadados antigos.
function draw(source, width, height, maxSide = 8192, crop) {
  let x=0, y=0;
  if(crop){
    x=Math.round(crop.x*width);
    y=Math.round(crop.y*height);
    width=Math.max(1,Math.round((crop.x+crop.width)*width)-x);
    height=Math.max(1,Math.round((crop.y+crop.height)*height)-y);
  }
  const ratio = Math.min(1, Math.sqrt(16_000_000 / (width * height)), maxSide / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(width * ratio));
  canvas.height = Math.max(1, Math.floor(height * ratio));
  try {
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Sem memória para preparar a foto. Tente uma imagem menor.');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, x, y, width, height, 0, 0, canvas.width, canvas.height);
    return ctx;
  } catch (error) {
    canvas.width = canvas.height = 0;
    throw error;
  }
}

async function withPhoto(source, render) {
  const photo = new Image();
  const url = URL.createObjectURL(source);
  try {
    photo.src = url;
    // A decodificação nativa já aplica a orientação EXIF da galeria.
    await photo.decode();
    return await render(photo);
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function frame(source,crop) {
  if (source instanceof HTMLVideoElement) {
    if (source.readyState < 2 || !source.videoWidth || !source.videoHeight) {
      throw new Error('Aguarde a imagem da câmera e tente novamente.');
    }
    // Copia o quadro no instante do toque, antes da primeira operação assíncrona.
    return draw(source, source.videoWidth, source.videoHeight);
  }
  try {
    return await withPhoto(source, photo => draw(photo, photo.naturalWidth, photo.naturalHeight, 8192, crop));
  } catch {
    throw new Error('Não foi possível abrir a foto. Tente um JPEG ou PNG menor.');
  }
}

async function jpeg(canvas, quality = 0.94) {
  try {
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (!blob || !blob.size) throw new Error('Falha ao gerar o JPEG. Tente uma imagem menor.');
    return blob;
  } finally {
    canvas.width = canvas.height = 0;
  }
}

// O PDF desenha a legenda separadamente. Cada tentativa usa a mesma imagem
// decodificada, sem acumular perdas de JPEG nem copiar metadados do arquivo.
export async function pdfImage(blob, targetBytes) {
  const limit = Number.isFinite(targetBytes) && targetBytes > 0 ? targetBytes : Infinity;
  return withPhoto(blob, async photo => {
    const w = photo.naturalWidth, h = photo.naturalHeight;
    let side = Math.min(1800, Math.max(w, h));
    const minimum = Math.min(side, 960);
    let best;
    for (const quality of [0.84, 0.76, 0.66, 0.56]) {
      const { canvas } = draw(photo, w, h, side);
      const { width, height } = canvas;
      const encoded = await jpeg(canvas, quality);
      if (!best || encoded.size < best.blob.size) best = { blob: encoded, width, height };
      if (encoded.size <= limit) break;
      // Estime o lado pelo excesso de área, com folga para a redução de
      // qualidade. Abaixo de 960 px, priorize a leitura de detalhes da obra.
      const scale = Math.min(1, 1.1 * Math.sqrt(limit / encoded.size));
      side = Math.max(minimum, Math.floor(side * scale));
    }
    return best;
  });
}

export async function capture(source,crop) {
  const { canvas } = await frame(source,crop);
  const small = draw(canvas, canvas.width, canvas.height, 192);
  const thumb = small.canvas.toDataURL('image/jpeg', 0.8);
  return { blob: await jpeg(canvas), thumb };
}

function wrap(ctx, text, maxWidth) {
  const lines = [];
  let line = '';
  for (const token of text.match(/\s*\S+/gu) || []) {
    if (line && ctx.measureText(line + token).width > maxWidth) {
      lines.push(line);
      line = '';
    }
    const word = line ? token : token.trimStart();
    if (ctx.measureText(word).width <= maxWidth) {
      line += word;
      continue;
    }
    // Identificadores longos sem espaços também devem aparecer por inteiro.
    for (const char of word) {
      if (line && ctx.measureText(line + char).width > maxWidth) {
        lines.push(line);
        line = '';
      }
      line += char;
    }
  }
  if (line) lines.push(line);
  return lines;
}

// Apenas para a cópia de compartilhamento. O arquivo de trabalho continua limpo.
export async function stamp(blob, caption) {
  const ctx = await frame(blob);
  const { width, height } = ctx.canvas;
  const margin = Math.min(width, height) * 0.025;
  const paragraphs = caption.trim().split(/\r?\n/).filter(Boolean);
  // Mantenha a legenda legível na tela do celular em ambas as orientações.
  // Só reduza a fonte se as linhas cobrirem mais de 45% da altura da imagem.
  let size = Math.min(width / 23, height / 22);
  let rows, inset, lineHeight, textHeight;
  for (;;) {
    // Deixe folga para o contorno, inclusive nas bordas da última linha.
    inset = margin + size * 0.16;
    lineHeight = size * 1.28;
    const maxWidth = width - 2 * inset;
    rows = [];
    paragraphs.forEach((text, i) => {
      ctx.font = (i ? '600 ' : '700 ') + size + 'px system-ui, Arial, "Liberation Sans", sans-serif';
      for (const line of wrap(ctx, text, maxWidth)) {
        rows.push({ line, font: ctx.font });
      }
    });
    textHeight = rows.length * lineHeight;
    if (textHeight <= height * 0.45 || size <= 1) break;
    size *= Math.min(0.97, Math.sqrt(height * 0.45 / textHeight));
  }
  const top = height - inset - textHeight;
  ctx.lineJoin = 'round';
  ctx.lineWidth = size * 0.14;
  ctx.strokeStyle = '#000';
  ctx.fillStyle = '#fff';
  ctx.textBaseline = 'middle';
  rows.forEach(({ line, font }, i) => {
    ctx.font = font;
    const y = top + (i + 0.5) * lineHeight;
    ctx.strokeText(line, inset, y);
    ctx.fillText(line, inset, y);
  });
  return jpeg(ctx.canvas);
}
