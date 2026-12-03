import {clearShot} from './enemy-turn.mjs';

export function hasDodge(actor){
  return Boolean(actor.dodging && actor.hp>0 && !actor.incapacitated && actor.speed!==0);
}
export function dodgesAttacker(actor, attacker, board){
  if(!hasDodge(actor)||actor.blinded||attacker.invisible)return false;
  const from=board?.positions?.[actor.id], to=board?.positions?.[attacker.id];
  return Boolean(from && to && clearShot(board.rows,from,to));
}
export function remainingMovement(f,hero){
  return Math.max(0,(hero.speed??30)*(f.dashed?2:1)-(f.walked??0));
}
