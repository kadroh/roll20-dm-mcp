import {expect,it} from 'vitest';
import {publicScene} from '../scripts/dm-scene.mjs';
import {startStoryFight} from '../scripts/story-turns.mjs';
import {enemyDamage} from '../scripts/opponent-profiles.mjs';

it('carries two pilot profiles from published spawns into one fight',()=>{
 const spawns=['guard','archer'].map((opponentProfile,i)=>({id:'e'+i,side:'enemy',opponentProfile}));
 const tokens=Object.fromEntries(spawns.map((s,i)=>[s.id,{left:35+70*i,top:35,layer:'objects',name:s.id}]));
 const scene=publicScene({name:'Mill',spawns,rows:['..'],landmarks:[]},{verified:true,pageId:'p',stagedTokens:{e0:'e0',e1:'e1'}},{playerpageid:'p'},tokens);
 const entry:any={target:scene.actors[0]};
 startStoryFight(entry,[{combatStats:{hp:20,init:0,ac:10}}],()=>10,scene.actors);
 const [guard,archer]=entry.fight.enemies;
 expect([guard.hp,guard.ac,archer.hp,archer.ac]).toEqual([16,15,10,13]);
 expect(entry.fight.initiative).toEqual({enemy:10,'enemy-1':13});
 expect(enemyDamage(guard.attack,true,sides=>sides)).toBe(18);
 expect(enemyDamage(archer.attack,false,sides=>sides)).toBe(9);
 expect(enemyDamage(archer.meleeAttack,false,sides=>sides)).toBe(6);
});
