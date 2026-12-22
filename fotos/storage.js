import { applyCaption } from './roteiro.js';

// Isola esta instalação das demais aplicações publicadas no mesmo domínio.
const name = 'caw:fotos:' + new URL('.', import.meta.url).pathname;
let connection;

function open() {
  if (connection) return connection;
  connection = new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) throw new Error('Armazenamento local indisponível neste navegador.');
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore('sites', { keyPath: 'id' });
      const photos = db.createObjectStore('photos', { keyPath: 'id' });
      photos.createIndex('bySite', 'siteId');
      db.createObjectStore('images');
    };
    let blocked = false;
    request.onerror = () => reject(request.error);
    request.onblocked = () => {
      blocked = true;
      reject(new Error('Feche as outras abas do Fotos CAW e tente novamente.'));
    };
    request.onsuccess = () => {
      const db = request.result;
      if (blocked) return db.close();
      const disconnect = () => { connection = null; db.close(); };
      db.onversionchange = disconnect;
      db.onclose = disconnect;
      resolve(db);
    };
  }).catch(error => {
    connection = null;
    throw error;
  });
  return connection;
}

// Uma solicitação pode ter sucesso e a transação ainda falhar por falta de espaço.
// Só informar sucesso à interface depois da confirmação de todas as gravações.
async function run(stores, mode, work) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, mode);
    let request, failure;
    const abort = error => { failure = error; tx.abort(); };
    tx.onabort = () => reject(failure || tx.error || new Error('Não foi possível concluir a operação local.'));
    tx.oncomplete = () => resolve(request?.result);
    try {
      request = work(key => tx.objectStore(key), abort);
    } catch (error) {
      abort(error);
    }
  });
}

function id(value) {
  if (typeof value !== 'string' || !value) throw new Error('Identificador inválido.');
  return value;
}

function checkImage(blob) {
  if (!(blob instanceof Blob) || !blob.size || blob.type !== 'image/jpeg') throw new Error('Foto JPEG inválida.');
}

// Dentro de uma transação, encadear as leituras sem aguardar operações externas.
// Qualquer falha, inclusive nas etapas seguintes, desfaz a transação inteira.
function read(request, abort, then) {
  request.onsuccess = () => {
    try { then(request.result); } catch (error) { abort(error); }
  };
}

function updateSite(siteId, change, withImages=false) {
  id(siteId);
  const names = withImages ? ['sites', 'photos', 'images'] : ['sites'];
  return run(names, 'readwrite', (store, abort) => {
    const output = {};
    const sites = store('sites');
    read(sites.get(siteId), abort, current => {
      output.result = change(current, store, abort);
      if (output.result) sites.put(output.result);
    });
    return output;
  });
}

function settings(site) {
  return {
    name: site.name, template: site.template,
    address: site.address || '',
    addressSource: site.address ? (site.addressSource || 'manual') : undefined,
    hasMW: site.hasMW !== false, skipped: site.skipped || []
  };
}

function sameSettings(a, b) {
  return JSON.stringify(settings(a)) === JSON.stringify(settings(b));
}

function checkAdmin(site) {
  if (!site?.team?.admin) throw new Error('Somente o responsável pode alterar a obra compartilhada.');
}

function initialTeam(team) {
  const room = id(team.room);
  return { room, ...(team.admin ? { admin: id(team.admin) } : {}), rev: 0, cursor: 0 };
}

function photoData(photo, siteId) {
  // A autorização de uma obra nunca faz parte das fotos nem dos metadados.
  const { team, admin, room, editor, editKey, ...meta } = photo.meta;
  return { id: photo.id, slot: photo.slot, thumb: photo.thumb, meta, siteId };
}

export async function listSites() {
  return run(['sites'], 'readonly', store => store('sites').getAll());
}

export async function putSite(site) {
  return updateSite(site.id, current => {
    const { team, ...fields } = site;
    if (!current) return team ? { ...fields, team: initialTeam(team) } : fields;
    delete fields.publishPending;
    if (current.team) {
      checkAdmin(current);
      if (fields.template !== current.template) throw new Error('O roteiro de uma obra compartilhada é fixo.');
      if (!sameSettings(current, fields)) current.team.dirty = true;
    }
    // Uma tela aberta antes da última sincronização pode ter um cursor antigo.
    return { ...current, ...fields };
  });
}

export async function queuePublication(siteId) {
  return updateSite(siteId, site => {
    if (!site) throw new Error('Obra não encontrada neste aparelho.');
    if (site.team) checkAdmin(site);
    if (!site.team?.listed) site.publishPending = true;
    return site;
  });
}

export async function attachTeam(siteId, team, sent) {
  const next = initialTeam(team);
  return updateSite(siteId, site => {
    if (!site) throw new Error('Obra não encontrada neste aparelho.');
    if (site.team && site.team.room !== next.room) throw new Error('A obra já pertence a outra equipe.');
    site.team ??= next;
    if (sent && !sameSettings(site, sent)) site.team.dirty = true;
    return site;
  });
}

// Uma consulta iniciada na câmera pode terminar após uma correção ou troca de obra.
export async function setSiteAddress(siteId, address, addressSource, onlyIfEmpty=false) {
  return updateSite(siteId, site => {
    if (!site || (onlyIfEmpty && site.address)) return site;
    if (site.team) {
      checkAdmin(site);
      if (site.address !== address || site.addressSource !== addressSource) site.team.dirty = true;
    }
    return { ...site, address, addressSource };
  });
}

export async function listPhotos(siteId) {
  id(siteId);
  return run(['photos'], 'readonly', store => store('photos').index('bySite').getAll(siteId));
}

// Refaça o texto de versões antigas ao abrir a obra, sem tocar no JPEG,
// nas leituras gravadas, nas permissões ou na fila de sincronização.
export async function openWorkPhotos(siteId) {
  return run(['sites','photos'], 'readwrite', (store, abort) => {
    const output = {};
    read(store('sites').get(id(siteId)), abort, site => {
      if (!site) throw new Error('Obra indisponível.');
      const photos = store('photos');
      read(photos.index('bySite').getAll(siteId), abort, list => {
        for (const photo of list) {
          const previous = photo.meta.caption;
          const current = applyCaption({...photo.meta}, site).caption;
          if (previous != null && previous !== current) {
            photo.meta.caption = current;
            photos.put(photo);
          }
        }
        output.result = list;
      });
    });
    return output;
  }).catch(() => listPhotos(siteId));
}

export async function getPhoto(photoId) {
  return run(['photos'], 'readonly', store => store('photos').get(id(photoId)));
}

export async function getBlob(photoId) {
  id(photoId);
  const blob = await run(['images'], 'readonly', store => store('images').get(photoId));
  if (!(blob instanceof Blob) || !blob.size) throw new Error('Foto não encontrada neste aparelho.');
  return blob;
}

export async function putPhoto(photo, blob) {
  const key = id(photo.id), site = id(photo.siteId);
  checkImage(blob);
  await run(['sites', 'photos', 'images'], 'readwrite', (store, abort) => {
    // Bloquear gravações órfãs caso outra aba tenha excluído a obra.
    read(store('sites').get(site), abort, current => {
      if (!current) throw new Error('A obra foi excluída. Selecione outra obra.');
      if (current.team?.uploads) {
        current.team.uploads.push(key);
        store('sites').put(current);
      }
    });
    const entry = photoData(photo, site);
    if (photo.editKey && entry.meta.source === 'gallery') entry.editKey = photo.editKey;
    store('photos').add(entry);
    store('images').add(blob, key);
  });
}

export async function editPhotoData(siteId, photoId, meta) {
  return run(['sites', 'photos'], 'readwrite', (store, abort) => {
    const output = {};
    read(store('sites').get(siteId), abort, site => {
      read(store('photos').get(photoId), abort, photo => {
        if (!site || photo?.siteId !== siteId) throw new Error('Foto indisponível nesta obra.');
        if (photo.meta.source !== 'gallery' || (site.team && !site.team.admin && !photo.editKey))
          throw new Error('Somente quem importou a foto ou criou a obra pode editar os dados.');
        if (photo.meta.editId !== meta.editId)
          throw new Error('Outra pessoa editou esta foto. Feche e abra a foto para conferir os dados novos.');
        const editId = crypto.randomUUID();
        photo.meta = {...meta, source:'gallery', editId};
        photo.slot = meta.slot;
        store('photos').put(photo);
        if (site.team) {
          (site.team.edits ??= {})[photoId] = editId;
          store('sites').put(site);
        }
        output.result = photo;
      });
    });
    return output;
  });
}

// Monta a fila uma única vez para obras antigas. As consultas seguintes não
// precisam carregar todas as miniaturas para descobrir se há algo a enviar.
export async function uploadsFor(siteId) {
  return run(['sites','photos'], 'readwrite', (store, abort) => {
    const result = {result:[]};
    read(store('sites').get(siteId), abort, site => {
      if (!site?.team) return;
      if (site.team.uploads) {
        result.result = site.team.uploads;
        return;
      }
      read(store('photos').index('bySite').getAll(siteId), abort, list => {
        site.team.uploads = list.filter(p => !p.remote).map(p => p.id);
        store('sites').put(site);
        result.result = site.team.uploads;
      });
    });
    return result;
  });
}

export async function deletePhoto(photoId) {
  id(photoId);
  await run(['sites', 'photos', 'images'], 'readwrite', (store, abort) => {
    read(store('photos').get(photoId), abort, photo => {
      if (!photo) return;
      read(store('sites').get(photo.siteId), abort, site => {
        if (site?.team) throw new Error('Use a exclusão da equipe para remover esta foto.');
        store('photos').delete(photoId);
        store('images').delete(photoId);
      });
    });
  });
}

// Uma miniatura pode ser excluída enquanto o JPEG está sendo baixado.
export async function cacheImage(photoId, blob) {
  id(photoId);
  checkImage(blob);
  return run(['photos', 'images'], 'readwrite', (store, abort) => {
    const result = { result: false };
    read(store('photos').getKey(photoId), abort, found => {
      if (found === undefined) return;
      const images = store('images');
      read(images.getKey(photoId), abort, existing => {
        if (existing === undefined) images.add(blob, photoId);
        result.result = true;
      });
    });
    return result;
  });
}

export async function queueDelete(siteId, photoId) {
  id(photoId);
  return updateSite(siteId, (site, store, abort) => {
    checkAdmin(site);
    const removed = site.team.removed ??= [];
    if (removed.includes(photoId)) return site;
    removed.push(photoId);
    delete site.team.edits?.[photoId];
    if (site.team.uploads) site.team.uploads = site.team.uploads.filter(key => key !== photoId);
    read(store('photos').get(photoId), abort, photo => {
      if (photo?.siteId !== siteId) throw new Error('Foto não encontrada nesta obra.');
      store('photos').delete(photoId);
      store('images').delete(photoId);
    });
    return site;
  }, true);
}

export async function ackDelete(siteId, photoId) {
  id(photoId);
  return updateSite(siteId, site => {
    checkAdmin(site);
    site.team.removed = (site.team.removed || []).filter(key => key !== photoId);
    return site;
  });
}

export async function ackSettings(siteId, sent, rev) {
  return updateSite(siteId, site => {
    checkAdmin(site);
    if (rev >= site.team.rev) {
      site.team.rev = rev;
      if (sameSettings(site, sent)) delete site.team.dirty;
    }
    return site;
  });
}

// A posição na fila da equipe só avança se fotos, exclusões e cadastro forem
// confirmados juntos. Uma página duplicada pode ser aplicada após reconectar.
export async function applyRemote(siteId, room, changes) {
  id(room);
  return updateSite(siteId, (site, store, abort) => {
    const team = site?.team;
    if (team?.room !== room) throw new Error('A equipe não corresponde à obra local.');
    if (changes.listed) {
      team.listed = true;
      delete site.publishPending;
    }
    if (changes.rev >= team.rev) {
      if (!team.dirty) Object.assign(site, settings(changes.site));
      team.rev = changes.rev;
    }
    const removed = new Set(team.removed);
    const photos = store('photos');
    const last = new Map();
    for (const event of changes.events) {
      if (event.seq <= team.cursor) continue;
      last.set(id(event.id), event);
      team.cursor = event.seq;
    }
    team.cursor = Math.max(team.cursor, changes.cursor);
    if (team.uploads) team.uploads = team.uploads.filter(key => !last.has(key));
    for (const [key, event] of last) {
      if (event.deleted) removed.delete(key);
      else if (removed.has(key)) continue;
      const pending = team.edits?.[key];
      if (pending && (event.deleted || pending === event.photo?.meta?.editId || event.photo?.applied?.includes(pending)))
        delete team.edits[key];
      read(photos.get(key), abort, local => {
        if (local && local.siteId !== siteId) throw new Error('Identificador de foto já usado por outra obra.');
        if (event.deleted) {
          photos.delete(key);
          store('images').delete(key);
        } else {
          if (event.photo?.id !== key) throw new Error('Foto da equipe com identificador inválido.');
          // A resposta de um envio anterior pode chegar após outra correção local.
          if (local && team.edits?.[key]) {
            photos.put({...local, remote:true});
            return;
          }
          const next = photoData(event.photo, siteId);
          if (local?.editKey && next.meta.source === 'gallery') next.editKey = local.editKey;
          if (local?.thumb) next.thumb = local.thumb;
          next.remote = true;
          photos.put(next);
        }
      });
    }
    if (team.removed) team.removed = [...removed];
    return site;
  }, true);
}

export async function deleteSite(siteId) {
  id(siteId);
  await run(['sites', 'photos', 'images'], 'readwrite', store => {
    const photos = store('photos'), images = store('images');
    const keys = photos.index('bySite').getAllKeys(siteId);
    keys.onsuccess = () => {
      for (const key of keys.result) {
        photos.delete(key);
        images.delete(key);
      }
    };
    store('sites').delete(siteId);
  });
}
