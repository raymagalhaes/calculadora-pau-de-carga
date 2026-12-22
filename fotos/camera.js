import { $, notify, fail } from './ui.js';
import { progress, bearing, caption, pad } from './roteiro.js';
import { startSensors } from './sensors.js';
import { capture } from './imaging.js';
import { readPhoto } from './import.js';
import { putPhoto } from './storage.js';

export function openCamera(site, photos, itemId, onChange) {
  const dialog = $('camera'), video = dialog.querySelector('video');
  if (dialog.open) return;
  const events = new AbortController();
  const on = (target, event, fn) => target.addEventListener(event, fn, {signal:events.signal});
  const click = (id, fn) => on($(id), 'click', fn);
  let rows = progress(site, photos), row = rows.find(r => r.id === itemId) || rows[0];
  let slot = Math.max(0, row.next), stream, review, preview, busy = false, front = false;
  let sensors = {gps:null, heading:null}, stopSensors;
  let message = 'Abrindo câmera…';
  const stop = media => media?.getTracks().forEach(track => track.stop());
  const active = () => dialog.open && !events.signal.aborted;

  function releasePreview() {
    if (preview) URL.revokeObjectURL(preview);
    preview = review = null;
    $('review').removeAttribute('src');
    $('note').value = '';
  }

  function close() {
    events.abort();
    clearInterval(clock);
    stopSensors?.();
    stop(stream);
    video.srcObject = null;
    releasePreview();
    if (dialog.open) dialog.close();
  }

  function liveData() {
    const date = new Date();
    return {
      capturedAt:date.toISOString(), offsetMinutes:-date.getTimezoneOffset(),
      gps:sensors.gps, heading:front ? null : sensors.heading, source:'camera'
    };
  }

  function metadata() {
    const meta = {
      ...(review?.data || liveData()), item:row.id, slot, title:row.title, sector:row.sector,
      site:site.name, address:site.address||'', addressSource:site.addressSource,
      variant:row.slots[slot], note:$('note').value.trim()
    };
    meta.caption = caption(meta);
    return meta;
  }

  function readings() {
    const meta = metadata();
    const {gps, heading} = meta;
    const imported = meta.source === 'gallery';
    const az = heading ? bearing(heading.degrees) :
      imported || front ? 'Sem azimute' : sensors.headingStatus;
    const location = gps ? (gps.accuracy == null ? 'GPS' : 'GPS ±' + Math.ceil(gps.accuracy) + ' m') :
      imported ? 'Sem GPS' : sensors.gpsStatus;
    $('metrics').textContent = [az, row.target != null ? 'Alvo ' + row.target + '°' : '', location].filter(Boolean).join(' · ');
    $('sub').textContent = meta.caption;
  }

  function controls() {
    const ready = video.readyState >= 2 && video.videoWidth && stream?.active && !message;
    $('shoot').disabled = busy || !ready;
    for (const id of ['slot','advance','import','note','again','save','more','exit']) $(id).disabled = busy;
    $('live').hidden = video.hidden = !!review;
    $('confirm').hidden = $('review').hidden = !review;
    const status = busy ? (review ? 'Salvando…' : 'Preparando foto…') : review ? '' : message;
    $('camMsg').textContent = status;
    $('camMsg').hidden = !status;
    readings();
  }

  function select(item, index) {
    row = item;
    slot = index;
    $('counter').textContent = 'Item ' + pad(row.id) + (row.sector ? ' · RF · Setor ' + row.sector : '');
    $('subject').textContent = row.title;
    $('slot').replaceChildren(...row.slots.map((name, i) =>
      new Option((row.counts[i] ? '✓ ' : '') + (name || 'Foto do item'), String(i))));
    $('slot').value = String(slot);
    controls();
  }

  function advance(saved) {
    rows = progress(site, photos);
    const i = rows.findIndex(r => r.id === row.id);
    const current = rows[i];
    if (saved && !current.done) {
      const next = current.counts.indexOf(0, slot + 1);
      select(current, next < 0 ? current.next : next);
      return;
    }
    const next = [...rows.slice(i + 1), ...rows.slice(0, i)].find(r => !r.done && !r.skipped);
    if (next) select(next, next.next);
    else if (saved) {
      close();
      notify('Foto salva. Roteiro concluído!');
    } else if (!current.done) select(current, current.next);
    else notify('Roteiro concluído.');
  }

  async function prepare(file) {
    if (busy || review) return;
    busy = true;
    const data = file ? readPhoto(file) : liveData();
    controls();
    try {
      const image = await capture(file || video);
      const details = file ? {...await data, source:'gallery'} : data;
      if (!active()) return;
      preview = URL.createObjectURL(image.blob);
      $('review').src = preview;
      review = {...image, data:details};
    } catch (error) {
      if (active()) fail(error);
    } finally {
      busy = false;
      if (active()) controls();
    }
  }

  async function save(more) {
    if (busy || !review) return;
    busy = true;
    controls();
    try {
      const photo = {id:crypto.randomUUID(), siteId:site.id, slot, thumb:review.thumb, meta:metadata()};
      await putPhoto(photo, review.blob);
      photos.push(photo);
      releasePreview();
      onChange();
      if (more) advance(true);
      else {
        close();
        notify('Foto salva.');
      }
    } catch (error) {
      fail(error);
    } finally {
      busy = false;
      if (active()) controls();
    }
  }

  async function startVideo() {
    try {
      const media = await navigator.mediaDevices.getUserMedia({audio:false,video:{
        facingMode:{ideal:'environment'}, width:{ideal:4032}, height:{ideal:3024}, aspectRatio:{ideal:4/3}
      }});
      if (!active()) return stop(media);
      stream = media;
      const track = stream.getVideoTracks()[0];
      front = track.getSettings?.().facingMode === 'user';
      on(track, 'ended', () => {
        message = 'Câmera interrompida. Reabra a câmera ou use Importar.';
        controls();
      });
      video.srcObject = stream;
      await video.play();
      if (active() && stream.active) {
        message = '';
        controls();
      }
    } catch (error) {
      if (!active()) return;
      stop(stream);
      message = error.name === 'NotAllowedError' ?
        'Câmera bloqueada. Autorize o acesso ou use Importar.' : 'Câmera indisponível. Use Importar para escolher uma foto.';
      controls();
    }
  }

  $('note').value = $('file').value = '';
  $('sub').hidden = false;
  $('overlay').setAttribute('aria-pressed', 'true');
  select(row, slot);
  dialog.showModal();
  const clock = setInterval(() => { if (!review) readings(); }, 1000);
  on(dialog, 'cancel', event => { event.preventDefault(); if (!busy) close(); });
  on(dialog, 'close', close);
  on(window, 'pagehide', close);
  on(video, 'canplay', controls);
  on($('slot'), 'change', () => { slot = Number($('slot').value); readings(); });
  on($('note'), 'input', readings);
  click('overlay', () => {
    $('sub').hidden = !$('sub').hidden;
    $('overlay').setAttribute('aria-pressed', String(!$('sub').hidden));
  });
  click('exit', close);
  click('advance', () => advance(false));
  click('shoot', () => prepare());
  click('import', () => $('file').click());
  on($('file'), 'change', () => {
    const file = $('file').files[0];
    $('file').value = '';
    if (file) prepare(file);
  });
  click('again', () => { releasePreview(); controls(); });
  click('save', () => save(false));
  click('more', () => save(true));
  stopSensors = startSensors(value => {
    sensors = value;
    if (!review) readings();
  });
  startVideo();
}
