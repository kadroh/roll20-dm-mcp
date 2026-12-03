import {expect,it} from 'vitest';
import {planEnemyTurn} from '../scripts/enemy-turn.mjs';
it('selects the reachable hero behind an open lane and spends a dash without attacking',()=>{
 const board={rows:['.#..........','.#..........'],positions:{bandit:{x:5,y:0},Kekha:{x:0,y:0},Hero:{x:9,y:0}}};
 const heroes=[{id:'Kekha',hp:15},{id:'Hero',hp:15}];
 expect(planEnemyTurn({id:'bandit',speed:30},heroes,board)?.target?.id).toBe('Hero');
 const dash=planEnemyTurn({id:'bandit',speed:5},heroes,board);
 expect(dash).toMatchObject({target:null,dash:true});
 expect(dash?.path).toHaveLength(3);
 expect(planEnemyTurn({id:'bandit'},heroes.slice(0,1),board)).toBeNull();
});

it('shoots across water and checks long range, nearby hostiles and solid walls',()=>{
 const foe={id:'bow',speed:0,attack:{range:10,longRange:30}};
 const heroes=[{id:'hero',hp:10}];
 const plan=(row:string,x:number,others:any[]=[])=>planEnemyTurn(foe,[...heroes,...others],{rows:[row],positions:{bow:{x:0,y:0},hero:{x,y:0},near:{x:1,y:0}}});
 expect(plan('.~.',2)).toMatchObject({target:{id:'hero'},disadvantage:false});
 expect(plan('.~~~.',4)).toMatchObject({target:{id:'hero'},disadvantage:true});
 expect(plan('...',2,[{id:'near',hp:5}])).toMatchObject({disadvantage:true});
 expect(plan('.#.',2)).toBeNull();
 expect(plan('.~~~~~~.',7)).toBeNull();
});
