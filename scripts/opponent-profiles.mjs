/** Homebrew opponents for the pilot encounter. Each ranged profile has a melee fallback. */
export const opponentProfiles = {
  guard: {hp:16,ac:15,init:0,speed:30,dexSave:0,attack:{reach:5,bonus:4,count:1,sides:8,modifier:2,damageType:'slashing'}},
  archer: {hp:10,ac:13,init:3,speed:30,dexSave:3,attack:{range:80,longRange:320,bonus:5,count:1,sides:6,modifier:3,damageType:'piercing'},
    meleeAttack:{reach:5,bonus:4,count:1,sides:4,modifier:2,damageType:'piercing'}},
};

export function enemyDamage(attack,critical,die){
  const count=(attack?.count??1)*(critical?2:1);
  let damage=attack?.modifier??1;
  for(let i=0;i<count;i++)damage+=die(attack?.sides??6);
  return Math.max(0,damage);
}
