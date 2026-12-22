// Roteiro e quantidades do relatório de torre exibido no CAW Prime.
export const primeStages = [];
export const primeItems = [];
const group = (name) => primeStages.push([primeItems.length + 1, name]);
function row(title, count = 2, target = null, options = {}) {
  const slots = Array.from({length:count}, (_,i) => 'Foto ' + (i+1) + ' de ' + count);
  primeItems.push({ id:primeItems.length+1, stage:primeStages.at(-1)[0], title, slots, detail:'', target, optional:false, ...options });
}
const sectors = [1,2,3];
group('Identificação e montantes');
row('Placa de identificação');
for (const n of sectors) {
  row('Vista da base (fundação e fixações) · Montante 0'+n);
  row('Verticalidade da EV de baixo para cima · Montante 0'+n);
}
row('Talas de emenda / flange · Trechos inicial, intermediário e topo',10);
group('Sistema trava-quedas');
for(const part of ['Fixação inferior (2 vistas)','Cabo tensionado','Espaçadores','Fixação superior (2 vistas)']) row('Sistema trava-quedas · '+part);
group('Esteiramento e escada');
row('Base da escada / esteira vertical');
row('Vista geral do esteiramento vertical de baixo para cima');
row('Aterramento da escada de acesso à EV');
row('Vista geral da escada de acesso à EV a 5 m');
row('Escada de acesso à EV de baixo para cima');
row('Vista do topo da escada de acesso à EV');
row('Fixações da escada de acesso à EV (travamentos)');
group('Estrutura e plataformas');
for(const face of 'ABC') row('Vista geral da EV a cerca de 100 m · Face '+face);
row('Peças gerais · Trecho inicial (interno)',4);
row('Peças gerais · Trechos intermediários (interno)',10);
row('Fixações das plataformas',4);
group('Balizamento e SPDA');
for(const n of sectors){
  row('Balizamento noturno · Sinalizadores nível 0'+n);
  row('Balizamento noturno · Teste de funcionamento nível 0'+n);
}
row('SPDA · Mastro',4);
row('SPDA · Fixações',4);
group('Visadas');
for(let n=0;n<360;n+=30)row('Visada de '+n+'°',2,n);
group('Anel de antenas');
row('Anel dos suportes das antenas',4);
group('Antenas e suportes MW');
const mw = (title, count=2, id=primeItems.length+1) => row(title,count,null,{id,mw:true});
mw('Suporte de antena MW · Detalhe da fixação e pegada superior / inferior',6);
mw('Suporte de antena MW · Vista geral mostrando todo o elemento');
mw('Medição do azimute MW conforme projeto · Mostrar o tubo e o horizonte');
mw('Medição com nível de bolha da MW (tubo)');
mw('Comprimento do tubo e diâmetro do suporte MW com trena',4);
mw('Placas FCI instaladas no suporte MW');
mw('Altura do suporte MW · Da base até o eixo do suporte',2,76);

// O número de cada item identifica as fotos já gravadas e independe da ordem de visita.
for(const sector of sectors){
  group('RF · Setor '+sector);
  const rf=(id,title,count=2)=>row(title+' · Setor '+sector,count,null,{id,sector});
  rf(51+sector*2,'Suporte de antena RF · Detalhe das fixações e pegada',4);
  rf(52+sector*2,'Suporte de antena RF · Vista geral de todos os elementos');
  rf(58+sector,'Azimute do suporte RF');
  rf(61+sector,'Nível de bolha do tubo RF');
  rf(64+sector,'FCI no suporte RF');
  rf(69+sector,'Distância entre tubos RF (suporte duplo 1 m)');
  rf(77+sector,'Contravisadas dos suportes');
}
group('RF e RRU · Geral');
row('Comprimento e diâmetro do tubo do suporte RF com trena',4,null,{id:68});
row('Cota do tubo RF abaixo do anel',2,null,{id:69});
row('Altura do suporte RF · Da base até o eixo do suporte',2,null,{id:75});
row('Suporte RRU · Vista geral e fixações por setor',4,null,{id:73});
group('Alturas e vistas gerais');
row('TGB instaladas ao longo da escada',4,null,{id:74});
row('Altura total da torre · Do solo até o topo',2,null,{id:77});
row('Planta do site · Fotos do topo para baixo mostrando todos os lados do site',8);
row('Vista geral da estrutura completa a partir do chão (todos os lados)',6);
group('Esteira horizontal e iluminação');
row('Vistas gerais da esteira horizontal de todos os lados',8);
row('Aterramentos e jumpers instalados na esteira horizontal',6);
row('FCI / TGB na esteira horizontal',4);
row('Iluminação do site · Refletor solar ligado');
row('Iluminação do site · Refletor solar desligado');
