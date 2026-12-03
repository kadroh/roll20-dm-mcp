import {expect,it} from 'vitest';
import {resolveHeroInjury} from '../scripts/hero-injury.mjs';
import {applyPacket} from '../scripts/combat-defenses.mjs';
it('distinguishes being dropped from massive damage at the exact threshold',()=>{
 for(const [amount,dead] of [[21,false],[22,true]] as const){
  const hero={hp:5,hpMax:15,tempHp:2,name:'Ash',dead:false};
  resolveHeroInjury(hero,applyPacket(hero,amount,'fire'));
  expect(hero.dead).toBe(dead);
  expect(hero).not.toHaveProperty('failures');
 }
});
it('breaks stability on damage and counts critical hits at zero twice',()=>{
 const hero={hp:0,hpMax:15,tempHp:5,name:'Ash',stable:true,successes:3,failures:0,dead:false};
 resolveHeroInjury(hero,applyPacket(hero,1,'fire'));
 expect(hero).toMatchObject({stable:false,successes:0,failures:1});
 resolveHeroInjury(hero,applyPacket(hero,3,'fire'),true);
 expect(hero).toMatchObject({failures:3,dead:true});
});
