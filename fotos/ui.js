const icons={
  compass:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM16.5 7.5l-3 6-6 3 3-6z',
  list:'M9 6h12M9 12h12M9 18h12M3 5l1.5 1.5L7 4M3 11l1.5 1.5L7 10M3 18h2',
  camera:'M8 6l2-3h4l2 3h4a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z M16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
  image:'M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2ZM3 17l5-5 4 4 4-6 5 5M10 8a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0',
  folder:'M2 18V6q0-2 2-2h6l2 3h8q2 0 2 2v9q0 2-2 2H4q-2 0-2-2ZM2 10h20',
  share:'M9 11l7-4M9 13l7 4M9 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0M21 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0M21 19a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6',
  edit:'M14 5l5 5M4 16L17 3q1-1 2 0l2 2q1 1 0 2L8 20l-5 1z',
  next:'M5 12h14m-6-6 6 6-6 6',
  close:'M5 5l14 14M19 5 5 19',
  caption:'M4 4h16q2 0 2 2v12q0 2-2 2H4q-2 0-2-2V6q0-2 2-2M6 12h3m4 0h5M6 16h12',
  check:'M4 12l5 5L20 6',
  plus:'M12 5v14M5 12h14'
};
export const icon = name => '<svg aria-hidden="true" viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="'+icons[name]+'"/></svg>';
export const $ = id=>document.getElementById(id);
let timer;
export function notify(message){
  const box=document.querySelector('dialog[open]')||document.body;
  const toast=$('toast');
  if(toast.parentNode!==box) box.append(toast);
  toast.textContent=message;
  toast.hidden=false;
  clearTimeout(timer);
  timer=setTimeout(()=>toast.hidden=true,4800);
}
export function fail(error){
  notify(error.name==='QuotaExceededError'?'Sem espaço no aparelho. Libere espaço antes de salvar a foto.':error.message||'Não foi possível concluir.');
}
export function download(file){
  const a=document.createElement('a');
  a.href=URL.createObjectURL(file);
  a.download=file.name;
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),60000);
}
