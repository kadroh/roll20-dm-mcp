import {expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {storyTurn} from '../scripts/story-turns.mjs';
it('spends a swing on a miss, changes targets after restart, and blocks a third attack',()=>{
 const fixture=(kind:string)=>JSON.parse(readFileSync('test/fixtures/greataxe-'+kind+'.json','utf8'));
 const attack=fixture('attack'),damage=fixture('damage');
 const h={id:attack.playerid,name:'Kekha',char:attack.characterId,hp:15,attacksPerAction:2};
 let f:any={heroes:[h],enemies:[{id:'g',name:'Guard',hp:20,ac:30},{id:'s',name:'Scout',hp:20,ac:10}],phase:'attack',turn:0,order:[h.id,'g','s'],seen:[]};
 const action=(key,card)=>storyTurn(f,key,card);
 const chat=content=>({playerid:h.id,type:'general',content});
 expect(action('1',attack)).toContain('Miss.');
 f=JSON.parse(JSON.stringify(f));
 action('2',chat('disengage'));expect(f.disengaged).toBeUndefined();
 action('3',chat('target 2'));expect(f.targetId).toBe('s');
 expect(action('4',attack)).toContain('Damage');
 action('5',damage);expect(f.enemies[1].hp).toBe(5);
 expect(f.attacksLeft).toBe(0);
 expect(action('6',attack)).toContain('action is spent');
});
