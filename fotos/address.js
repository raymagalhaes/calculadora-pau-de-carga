// Endereço da obra. A posição e o azimute de cada disparo permanecem independentes.
const states = {
  'Acre':'AC','Alagoas':'AL','Amapá':'AP','Amazonas':'AM','Bahia':'BA','Ceará':'CE',
  'Distrito Federal':'DF','Espírito Santo':'ES','Goiás':'GO','Maranhão':'MA',
  'Mato Grosso':'MT','Mato Grosso do Sul':'MS','Minas Gerais':'MG','Pará':'PA',
  'Paraíba':'PB','Paraná':'PR','Pernambuco':'PE','Piauí':'PI','Rio de Janeiro':'RJ',
  'Rio Grande do Norte':'RN','Rio Grande do Sul':'RS','Rondônia':'RO','Roraima':'RR',
  'Santa Catarina':'SC','São Paulo':'SP','Sergipe':'SE','Tocantins':'TO'
};
export const normalizeAddress = value => (value || '').trim().replace(/\s+/g,' ');
const join=(parts,divider)=>[...new Set(parts.filter(Boolean))].join(divider);
export function formatAddress(feature){
  const p=feature?.properties;
  if(!p)return '';
  const text=key=>typeof p[key]==='string'?normalizeAddress(p[key]):'';
  const brazil=text('countrycode').toUpperCase()==='BR';
  const street=text('street') || (p.type==='street'||p.osm_key==='highway'?text('name'):'');
  const area=text('district')||text('locality')||text('suburb')||text('neighbourhood');
  const city=text('city')||text('town')||text('village')||text('county');
  const state=text('state');
  const uf=brazil&&Object.hasOwn(states,state)?states[state]:state;
  const zip=text('postcode');
  if(!street&&!area&&!city&&!zip)return '';
  const postal=brazil&&/^\d{5}-?\d{3}$/.test(zip)?'CEP '+zip.replace(/^(\d{5})-?(\d{3})$/,'$1-$2'):zip;
  return join([join([street,street&&text('housenumber')],', '),area!==city&&area,
    join([city,uf],'/'),postal,brazil?'Brasil':text('country')],' - ');
}

function locate(){
  return new Promise((resolve,reject)=>{
    if(!navigator.geolocation)return reject(new Error('Este navegador não oferece localização.'));
    navigator.geolocation.getCurrentPosition(({coords})=>resolve(coords),err=>
      reject(new Error(err.code===1?'Localização bloqueada.':'GPS indisponível no momento.')),
      {enableHighAccuracy:true,maximumAge:15000,timeout:12000});
  });
}

// Aproveita o GPS da câmera sem solicitar uma segunda posição.
export async function lookupAddress(signal,position){
  if(navigator.onLine===false)throw new Error('Sem conexão.');
  const {latitude,longitude,accuracy}=position||await locate();
  if(signal.aborted)throw new DOMException('Cancelado','AbortError');
  const params=new URLSearchParams({lat:latitude.toFixed(5),lon:longitude.toFixed(5),limit:'4',radius:'0.2'});
  const request=new AbortController();
  const abort=()=>request.abort();
  const timer=setTimeout(abort,10000);
  signal.addEventListener('abort',abort,{once:true});
  try{
    const response=await fetch('https://photon.komoot.io/reverse?'+params,{
      credentials:'omit',referrerPolicy:'no-referrer',signal:request.signal
    });
    if(!response.ok)throw new Error();
    const {features=[]}=await response.json();
    const address=features.map(formatAddress).find(Boolean);
    if(!address||address.length>260)throw new Error();
    return {address,accuracy};
  } catch {
    throw new Error('Não foi possível localizar o endereço no mapa.');
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort',abort);
  }
}
