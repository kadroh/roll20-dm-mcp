import {expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {combatEntry,declaredTarget,entryStatus} from '../scripts/story-combat-entry.mjs';
import {startStoryFight,storyTurn} from '../scripts/story-turns.mjs';

it('plays a two-player encounter from a spoken declaration through a saved hit to the victory handoff',()=>{
 const fixture=(kind:string)=>JSON.parse(readFileSync('test/fixtures/greataxe-'+kind+'.json','utf8'));
 const attack=fixture('attack'),damage=fixture('damage');
 const players=[{playerId:'scout',characterId:'char-1',characterName:'Test Hero'},
   {playerId:attack.playerid,characterId:attack.characterId,characterName:'Kekha'}]
   .map(p=>({...p,combatStats:{hp:15,hpMax:15,ac:14,init:0}}));
 const session:any={},scene={available:true,pageId:'mill',actors:[{actor:'guard',side:'enemy',name:'Guard'}]};
 const phrase='I want to attack the guard with my Greataxe.';
 expect(declaredTarget(phrase)).toBe('guard');
 combatEntry(session,{key:'open',playerid:attack.playerid,content:phrase},scene,players);
 startStoryFight(session.combatEntry,players,()=>1,scene.actors);
 let f=session.combatEntry.fight;
 const board={rows:['....','....'],positions:{enemy:{x:1,y:0},scout:{x:3,y:0},[attack.playerid]:{x:0,y:0}}};
 const roll=(id:string,d:number)=>({playerid:id,type:'rollresult',content:JSON.stringify({total:d,rolls:[{type:'R',sides:20,results:[{v:d}]}]})});
 storyTurn(f,'init1',roll('scout',18),()=>1,board);
 storyTurn(f,'init2',roll(attack.playerid,15),()=>1,board);
 expect(f.order[f.turn]).toBe('scout');
 expect(storyTurn(f,'early',attack,()=>1,board)).toBeUndefined();
 storyTurn(f,'yield',{playerid:'scout',type:'general',content:'end turn'},()=>1,board);
 storyTurn(f,'hit',attack,()=>1,board);
 f=JSON.parse(JSON.stringify(f));
 expect(entryStatus({fight:f})).toContain('Damage');
 storyTurn(f,'damage',damage,()=>1,board);
 expect(f.phase).toBe('done');expect(f.outcome).toContain('Guard defeated');
 expect(storyTurn(f,'damage',damage,()=>1,board)).toBeUndefined();
});
