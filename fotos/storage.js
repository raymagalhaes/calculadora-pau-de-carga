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

export async function listSites() {
  return run(['sites'], 'readonly', store => store('sites').getAll());
}

export async function putSite(site) {
  id(site.id);
  await run(['sites'], 'readwrite', store => store('sites').put(site));
}

// Uma consulta iniciada na câmera pode terminar após uma correção ou troca de obra.
export async function setSiteAddress(siteId, address, addressSource, onlyIfEmpty=false) {
  id(siteId);
  return run(['sites'], 'readwrite', store => {
    const sites=store('sites');
    const read=sites.get(siteId);
    read.onsuccess=()=>{
      const site=read.result;
      if (!site || (onlyIfEmpty && site.address)) return;
      site.address=address;
      site.addressSource=addressSource;
      sites.put(site);
    };
    return read;
  });
}

export async function listPhotos(siteId) {
  id(siteId);
  return run(['photos'], 'readonly', store => store('photos').index('bySite').getAll(siteId));
}

export async function getBlob(photoId) {
  id(photoId);
  const blob = await run(['images'], 'readonly', store => store('images').get(photoId));
  if (!(blob instanceof Blob) || !blob.size) throw new Error('Foto não encontrada neste aparelho.');
  return blob;
}

export async function putPhoto(photo, blob) {
  const key = id(photo.id), site = id(photo.siteId);
  if (!(blob instanceof Blob) || !blob.size || blob.type !== 'image/jpeg') throw new Error('Foto JPEG inválida.');
  await run(['sites', 'photos', 'images'], 'readwrite', (store, abort) => {
    // Bloquear gravações órfãs caso outra aba tenha excluído a obra.
    const found = store('sites').getKey(site);
    found.onsuccess = () => {
      if (found.result === undefined) abort(new Error('A obra foi excluída. Selecione outra obra.'));
    };
    store('photos').add(photo);
    store('images').add(blob, key);
  });
}

export async function deletePhoto(photoId) {
  id(photoId);
  await run(['photos', 'images'], 'readwrite', store => {
    store('photos').delete(photoId);
    store('images').delete(photoId);
  });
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
