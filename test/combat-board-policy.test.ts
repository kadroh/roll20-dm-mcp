import {it,expect} from 'vitest';
import {meleePositionIssue,resumeIssue} from '../scripts/combat-board-policy.mjs';
const base={rows:['.....','.....','.....'],start:{x:0,y:0},position:{x:1,y:1},target:{x:2,y:2},occupied:[{x:2,y:2}]};
it('allows diagonal melee on open ground',()=>expect(meleePositionIssue(base)).toBeNull());
it('blocks diagonal melee through corners',()=>expect(meleePositionIssue({...base,rows:['.....','..#..','.....']})).toMatch(/corner/));
it('rejects overlap, blocked space and uncentered tokens',()=>{
 expect(meleePositionIssue({...base,occupied:[base.position]})).toMatch(/occupied/);
 expect(meleePositionIssue({...base,position:{x:1.5,y:1}})).toMatch(/centered/);
});
it('checks movement budget separately from reach',()=>{
 expect(meleePositionIssue({...base,budget:1})).toMatch(/movement/);
 expect(meleePositionIssue({...base,position:{x:0,y:0}})).toMatch(/beside/);
});
const j={pageId:'p',combat:{status:'active',roster:[{id:'a',hp:10},{id:'b',hp:5}],order:['a','b'],turn:0,initiatives:{a:15,b:10}}};
const board={pageId:'p',hpById:{a:10,b:5},tracker:[{id:'a',pr:15},{id:'b',pr:10}]};
it('permits a verified restart and blocks changed map, HP, tracker or uncertain write',()=>{
 expect(resumeIssue(j,board)).toBeNull();
 expect(resumeIssue(j,{...board,pageId:'other'})).toMatch(/map/);
 expect(resumeIssue(j,{...board,hpById:{a:9,b:5}})).toMatch(/HP/);
 expect(resumeIssue(j,{...board,tracker:board.tracker.slice().reverse()})).toMatch(/tracker/);
 expect(resumeIssue({...j,pending:'HP'},board)).toMatch(/unresolved/);
});

it('checks melee reach, ranged distance bands and intervening terrain',()=>{
 const shot={rows:['........'],start:{x:0,y:0},position:{x:0,y:0},target:{x:4,y:0},occupied:[]};
 expect(meleePositionIssue({...shot,target:{x:2,y:0},reach:10})).toBeNull();
 expect(meleePositionIssue({...shot,reach:10})).toMatch(/outside/);
 expect(meleePositionIssue({...shot,reach:20,longRange:40})).toBeNull();
 expect(meleePositionIssue({...shot,reach:10,longRange:40})).toMatch(/disadvantage/);
 expect(meleePositionIssue({...shot,reach:10,longRange:40,mode:'disadvantage'})).toBeNull();
 expect(meleePositionIssue({...shot,rows:['..#.....'],reach:20,longRange:40})).toMatch(/blocks/);
});
