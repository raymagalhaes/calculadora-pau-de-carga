// Roteiro e quantidades do relatório de torre exibido no CAW Prime.
export const primeStages = [];
export const primeItems = [];
const group = (name) => primeStages.push([primeItems.length + 1, name]);
function row(title, count = 2, target = null) {
  const slots = Array.from({length:count}, (_,i) => 'Foto ' + (i+1) + ' de ' + count);
  primeItems.push({ id:primeItems.length+1, stage:primeStages.at(-1)[0], title, slots, detail:'', target, optional:false });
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
group('Antenas e suportes MW');
row('Anel dos suportes das antenas',4);
row('Suporte de antena MW · Detalhe da fixação e pegada superior / inferior',6);
row('Suporte de antena MW · Vista geral mostrando todo o elemento');
row('Medição do azimute MW conforme projeto · Mostrar o tubo e o horizonte');
row('Medição com nível de bolha da MW (tubo)');
row('Comprimento do tubo e diâmetro do suporte MW com trena',4);
row('Placas FCI instaladas no suporte MW');
group('Suportes RF e RRU');
for(const n of sectors){
  row('Suporte de antena RF · Detalhe das fixações e pegada · Setor '+n,4);
  row('Suporte de antena RF · Vista geral de todos os elementos · Setor '+n);
}
for(const name of ['Azimute do suporte RF','Nível de bolha do tubo RF','FCI no suporte RF']) for(const n of sectors)row(name+' · Setor '+n);
row('Comprimento e diâmetro do tubo do suporte RF com trena',4);
row('Cota do tubo RF abaixo do anel');
for(const n of sectors)row('Distância entre tubos RF (suporte duplo 1 m) · Setor '+n);
row('Suporte RRU · Vista geral e fixações por setor',4);
group('Alturas e vistas gerais');
row('TGB instaladas ao longo da escada',4);
for(const t of ['RF','MW'])row('Altura do suporte '+t+' · Da base até o eixo do suporte');
row('Altura total da torre · Do solo até o topo');
for(const n of sectors)row('Contravisadas dos suportes · Setor '+n);
row('Planta do site · Fotos do topo para baixo mostrando todos os lados do site',8);
row('Vista geral da estrutura completa a partir do chão (todos os lados)',6);
group('Esteira horizontal e iluminação');
row('Vistas gerais da esteira horizontal de todos os lados',8);
row('Aterramentos e jumpers instalados na esteira horizontal',6);
row('FCI / TGB na esteira horizontal',4);
row('Iluminação do site · Refletor solar ligado');
row('Iluminação do site · Refletor solar desligado');
