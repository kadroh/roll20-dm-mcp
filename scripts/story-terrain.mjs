import {terrain} from './map-builder.mjs';
export function stepCost(rows,p){
  return terrain[rows[p.y]?.[p.x]]?.movementCost??5;
}

// Cover tiles protect a target when they lie between the attack origin and target.
export function coverBonus(board,from,to){
  if(!board?.rows||!from||!to)return 0;
  const dx=to.x-from.x,dy=to.y-from.y,n=Math.max(Math.abs(dx),Math.abs(dy));
  let bonus=0;
  for(let i=1;i<n;i++){
    const x=Math.round(from.x+dx*i/n),y=Math.round(from.y+dy*i/n);
    bonus=Math.max(bonus,terrain[board.rows[y]?.[x]]?.cover??0);
  }
  return bonus;
}
export function attackAC(board,attacker,target){
  return target.ac+Math.max(target.coverBonus??0,coverBonus(board,board?.positions?.[attacker.id],board?.positions?.[target.id]));
}
