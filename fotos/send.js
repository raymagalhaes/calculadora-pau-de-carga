import { fetchImage as getBlob } from './team-sync.js';
import { tagJPEG } from './metadata.js';
import { stamp } from './imaging.js';
import { packageReport, photoName } from './export.js';
import { numberOf } from './roteiro.js';
import { download } from './ui.js';

function element(tag, css, text = '') {
  const el = document.createElement(tag);
  el.className = css;
  el.textContent = text;
  return el;
}

function button(label, action, style = '') {
  const el = element('button', 'btn ' + style, label);
  el.type = 'button';
  el.onclick = action;
  return el;
}

function canShare(files) {
  try {
    return !!navigator.share && (!navigator.canShare || navigator.canShare({ files }));
  } catch {
    return false;
  }
}

// Sem presumir um limite fixo de arquivos do sistema ou do destinatário.
function groups(files, start = 1) {
  if (files.length === 1 || canShare(files)) return [{ files, start }];
  const middle = Math.ceil(files.length / 2);
  return groups(files.slice(0, middle), start).concat(groups(files.slice(middle), start + middle));
}

function size(files) {
  const mb = files.reduce((sum, f) => sum + f.size, 0) / 1_000_000;
  return mb < 0.1 ? '< 0,1 MB' : mb.toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' MB';
}

function ready(target, files, zip, notify) {
  const batches = groups(files);
  const instruction = 'No WhatsApp, toque em Anexar → Documento e escolha o ZIP baixado.';
  function show(index, message = '') {
    const batch = batches[index];
    const current = batch.files;
    const single = current.length === 1;
    const available = canShare(current);
    const status = element('p', 'muted', message || (available
      ? 'Escolha o WhatsApp e confirme o destinatário na tela de compartilhamento.'
      : zip ? instruction : 'Salve a foto e anexe no WhatsApp pela galeria.'));
    status.setAttribute('role', 'status');
    const actions = element('div', 'actions');
    target.replaceChildren();
    if (batches.length > 1) {
      const picker = element('select', 'btn');
      picker.setAttribute('aria-label', 'Selecionar lote de fotos');
      batches.forEach((b, i) => {
        const end = b.start + b.files.length - 1;
        const range = b.files.length > 1 ? 'Fotos ' + b.start + '–' + end : 'Foto ' + b.start;
        picker.add(new Option((b.done ? '✓ ' : '') + (i + 1) + '/' + batches.length +
          ' · ' + range + ' · ' + size(b.files), i));
      });
      picker.selectedIndex = index;
      picker.onchange = () => show(picker.selectedIndex);
      target.append(picker);
    } else {
      target.append(element('strong', '', (zip ? 'ZIP pronto' : numberOf(files.length)) + ' · ' + size(files)));
    }
    target.append(actions, status);

    function split() {
      const middle = Math.ceil(current.length / 2);
      batches.splice(index, 1, ...groups(current.slice(0, middle), batch.start),
        ...groups(current.slice(middle), batch.start + middle));
      show(index, 'Lote dividido. Selecione e compartilhe um lote por vez.');
    }

    // A chamada precisa de um novo toque depois do processamento assíncrono.
    async function share() {
      for (const el of target.querySelectorAll('button,select')) el.disabled = true;
      try {
        await navigator.share({ files: current });
        batch.done = true;
        const next = batches.findIndex(b => !b.done);
        const text = 'Confira o envio no WhatsApp.' + (next < 0 ? '' : ' Próximo lote selecionado.');
        show(next < 0 ? index : next, text);
      } catch (error) {
        if (error.name === 'AbortError') {
          show(index, 'Compartilhamento cancelado. Você pode tentar de novo.');
        } else {
          show(index, 'Não foi possível compartilhar. ' + (zip ? 'Baixe o ZIP. ' + instruction
            : single ? 'Baixe a foto e anexe no WhatsApp.' : 'Divida o lote e tente novamente.'));
        }
      }
    }
    if (available) {
      const label = zip ? 'Compartilhar ZIP' : batches.length > 1 ? 'Compartilhar lote' : 'Compartilhar fotos';
      actions.append(button(batch.done ? 'Compartilhar de novo' : label, share, 'green'));
    }
    if (single) {
      actions.append(button(zip ? 'Baixar ZIP' : 'Baixar foto', () => {
        download(current[0]);
        status.textContent = zip ? instruction : 'Escolha a foto baixada ao anexar no WhatsApp.';
        notify('Download solicitado.');
      }, available ? '' : 'primary'));
    } else {
      actions.append(button('Dividir lote', split));
    }
  }
  show(0);
}

export function sendPanel(container, site, photos, rows, notify) {
  container.replaceChildren();
  if (!photos.length) {
    const empty = element('div', 'panel stack');
    empty.append(element('h3', '', 'Nenhuma foto nesta obra'),
      element('p', 'muted', 'Adicione fotos pelo roteiro para preparar o envio.'));
    container.append(empty);
    return;
  }

  const cards = [true, false].map(zip => {
    const panel = element('div', 'panel stack');
    const line = element('div', 'actions');
    line.append(element('h3', '', zip ? 'Relatório completo' : 'Fotos com legenda'),
      element('span', 'tag', zip ? 'ZIP' : 'JPEG'));
    const text = zip
      ? numberOf(photos.length) + ' com metadados e legendas separadas em XMP e TXT. Extraia o ZIP e abra relatorio.html.'
      : 'Cópias com a legenda visível, prontas para a conversa. O app divide em lotes quando necessário.';
    const target = element('div', 'stack');
    const start = button(zip ? 'Preparar ZIP' : 'Preparar fotos', () => prepare(zip, target), zip ? 'primary' : '');
    panel.append(line, element('p', 'muted', text), target);
    target.append(start);
    container.append(panel);
    return { target, start };
  });

  container.append(element('p', 'muted',
    'As cópias incluem a localização quando disponível. Confira o destinatário antes de enviar.'));

  async function prepare(zip, target) {
    for (const card of cards) {
      card.start.disabled = true;
      card.target.replaceChildren(card.start);
    }
    let cancelled = false;
    const cancel = button('Cancelar', () => {
      cancelled = true;
      cancel.disabled = true;
      status.textContent = 'Cancelando…';
    });
    const status = element('p', 'muted', 'Preparando ' + numberOf(photos.length) + '…');
    status.setAttribute('role', 'status');
    const progress = element('progress', '');
    progress.style.cssText = 'width:100%;accent-color:#ed7024';
    progress.setAttribute('aria-label', 'Preparo do envio');
    target.replaceChildren(status, progress, cancel);
    function check() {
      if (cancelled || !progress.isConnected) throw new DOMException('Cancelado', 'AbortError');
    }
    function advance(done, total) {
      check();
      progress.max = total;
      progress.value = done;
      status.textContent = (zip ? 'Arquivos no ZIP' : 'Fotos legendadas') + ' · ' + done + ' de ' + total;
    }
    try {
      const files = [];
      if (zip) {
        files.push(await packageReport(site, photos, rows, getBlob, advance));
      } else {
        for (const { id, meta } of photos) {
          check();
          const original = await getBlob(id);
          const copy = await stamp(original, meta.caption);
          const image = await tagJPEG(copy, meta);
          files.push(new File([image], photoName(meta, id) + '.jpg', { type: 'image/jpeg' }));
          advance(files.length, photos.length);
        }
      }
      check();
      ready(target, files, zip, notify);
    } catch (error) {
      if (!progress.isConnected) return;
      const message = error.name === 'AbortError' ? 'Preparo cancelado.'
        : error.message || 'Falha ao preparar os arquivos. Tente novamente.';
      target.replaceChildren(cards.find(c => c.target === target).start, element('p', 'muted', message));
    } finally {
      for (const { start } of cards) start.disabled = false;
    }
  }
}
