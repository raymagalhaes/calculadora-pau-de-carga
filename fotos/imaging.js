// Limite de memória por foto. O canvas novo também elimina metadados antigos.
function draw(source, width, height, maxSide = 8192) {
  const ratio = Math.min(1, Math.sqrt(16_000_000 / (width * height)), maxSide / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(width * ratio));
  canvas.height = Math.max(1, Math.floor(height * ratio));
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('Sem memória para preparar a foto. Tente uma imagem menor.');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return ctx;
}

async function frame(source) {
  if (source instanceof HTMLVideoElement) {
    if (source.readyState < 2 || !source.videoWidth || !source.videoHeight) {
      throw new Error('Aguarde a imagem da câmera e tente novamente.');
    }
    // Copia o quadro no instante do toque, antes da primeira operação assíncrona.
    return draw(source, source.videoWidth, source.videoHeight);
  }
  const photo = new Image();
  const url = URL.createObjectURL(source);
  try {
    photo.src = url;
    // A decodificação nativa já aplica a orientação EXIF da galeria.
    await photo.decode();
    return draw(photo, photo.naturalWidth, photo.naturalHeight);
  } catch {
    throw new Error('Não foi possível abrir a foto. Tente um JPEG ou PNG menor.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function jpeg(canvas) {
  try {
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.94));
    if (!blob || !blob.size) throw new Error('Falha ao gerar o JPEG. Tente uma imagem menor.');
    return blob;
  } finally {
    canvas.width = canvas.height = 0;
  }
}

export async function capture(source) {
  const { canvas } = await frame(source);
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
  const margin = Math.min(width, height) * 0.018;
  const paragraphs = caption.trim().split(/\r?\n/).filter(Boolean);
  // Mantenha a legenda legível na tela do celular em ambas as orientações.
  // Só reduza a fonte se as linhas cobrirem mais de 45% da altura da imagem.
  let size = Math.min(width / 23, height / 22);
  let rows, pad, lineHeight, boxWidth, boxHeight;
  for (;;) {
    pad = size * 0.55;
    lineHeight = size * 1.24;
    const maxWidth = width - 2 * (margin + pad);
    rows = [];
    boxWidth = 0;
    paragraphs.forEach((text, i) => {
      ctx.font = (i ? '500 ' : '700 ') + size + 'px system-ui, Arial, sans-serif';
      for (const line of wrap(ctx, text, maxWidth)) {
        rows.push({ line, font: ctx.font });
        boxWidth = Math.max(boxWidth, ctx.measureText(line).width);
      }
    });
    boxHeight = rows.length * lineHeight + 2 * pad;
    if (boxHeight <= height * 0.45 || size <= 1) break;
    size *= Math.min(0.97, Math.sqrt(height * 0.45 / boxHeight));
  }
  const top = height - margin - boxHeight;
  ctx.fillStyle = 'rgba(6, 15, 26, 0.88)';
  ctx.fillRect(margin, top, boxWidth + 2 * pad, boxHeight);
  ctx.fillStyle = '#ff8129';
  ctx.fillRect(margin, top, size * 0.18, boxHeight);
  ctx.fillStyle = '#fff';
  ctx.textBaseline = 'middle';
  rows.forEach(({ line, font }, i) => {
    ctx.font = font;
    ctx.fillText(line, margin + pad, top + pad + (i + 0.5) * lineHeight);
  });
  return jpeg(ctx.canvas);
}
