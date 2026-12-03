export const hostile = enemy => enemy.hp > 0 && !enemy.surrendered;

export function offerText(f) {
  const offer=f.parley;
  const waiting=f.heroes.filter(h=>h.hp>0&&!offer.ready.includes(h.id)).map(h=>h.name);
  return offer.kind+' vote. '+waiting.join(', ')+': type accept or decline.';
}

export function beginParley(f,kind,target){
  f.parley={kind,target:target?.id,ready:[]};
  return offerText(f);
}

export function vote(f,hero,command){
  if(!hero.hp || !/^(accept|decline)$/i.test(command))return {text:offerText(f)};
  const offer=f.parley;
  if(command.toLowerCase()==='decline'){
    delete f.parley;
    return {text:'Proposal declined. Combat continues.'};
  }
  if(!offer.ready.includes(hero.id))offer.ready.push(hero.id);
  if(f.heroes.some(h=>h.hp>0&&!offer.ready.includes(h.id)))return {text:offerText(f)};
  delete f.parley;
  if(offer.kind==='Party retreat'){
    f.retreated=true;
    return {text:'The party withdraws from the encounter.'};
  }
  const enemy=f.enemies.find(e=>e.id===offer.target);
  enemy.surrendered=true;
  const active=f.order[f.turn];
  f.order=f.order.filter(id=>id!==enemy.id);
  f.turn=f.order.indexOf(active);
  return {text:enemy.name+' surrenders and remains on the map.'};
}
