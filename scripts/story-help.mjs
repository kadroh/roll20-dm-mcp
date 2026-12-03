export function helpingActors(f,attacker,target){
  return f.heroes.filter(h=>h.id!==attacker.id && h.helpTarget===target.id);
}
export function helpHint(f,attacker,target){
  return helpingActors(f,attacker,target).length?' Help grants advantage on this attack unless disadvantage cancels it.':'';
}
