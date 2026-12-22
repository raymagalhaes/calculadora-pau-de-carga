import { capture } from './imaging.js';
import { readPhoto } from './import.js';
import { editImported } from './photo-editor.js';
import { putPhoto, editPhotoData } from './storage.js';
import { progress, caption } from './roteiro.js';

// Um endereço personalizado (inclusive vazio) vale só para esta imagem.
// Os demais acompanham as alterações no cadastro da obra.
export function applyCaption(meta, site){
  meta.site=meta.siteLabel??site.name;
  meta.address=meta.photoAddress??site.address??'';
  meta.addressSource=meta.photoAddress!=null?'manual':site.addressSource;
  meta.caption=caption(meta);
  return meta;
}

export async function importFile({file,site,photos,row,slot,note='',active}){
  const [image,exif]=await Promise.all([capture(file),readPhoto(file)]);
  if(!active())return null;
  const meta=applyCaption({
    ...exif,source:'gallery',item:row.id,slot,sector:row.sector,
    title:row.title,variant:row.slots[slot],note
  },site);
  let saved;
  await editImported({site,rows:progress(site,photos),photos,meta,blob:image.blob,
    onSave:async (edited,crop)=>{
      // Recortar diretamente do arquivo escolhido evita recomprimir o JPEG da prévia.
      const {thumb,blob}=crop?await capture(file,crop):image;
      if(!active())throw new Error('Abra a obra novamente para importar a imagem.');
      const photo={id:crypto.randomUUID(),siteId:site.id,slot:edited.slot,thumb,
        meta:applyCaption(edited,site),editKey:crypto.randomUUID()};
      await putPhoto(photo,blob);
      saved=photo;
    }
  });
  return saved;
}

export async function editFile({site,photos,photo,blob,active}){
  let saved;
  await editImported({site,rows:progress(site,photos),photos,meta:photo.meta,blob,existingId:photo.id,
    onSave:async edited=>{
      if(!active())throw new Error('Abra a foto novamente para editar os dados.');
      saved=await editPhotoData(site.id,photo.id,applyCaption(edited,site));
    }
  });
  return saved;
}
