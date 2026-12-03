import {it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {startStoryFight,storyTurn} from '../scripts/story-turns.mjs';
import {applyCondition} from '../scripts/condition-state.mjs';
it('collects initiative once, resolves a sheet attack after restart and ends combat',()=>{
 const attack=JSON.parse(readFileSync('test/fixtures/greataxe-attack.json','utf8'));
 const damage=JSON.parse(readFileSync('test/fixtures/greataxe-damage.json','utf8'));
 const entry:any={target:{name:'Guard'}},p={playerId:attack.playerid,characterName:'Hero',characterId:attack.characterId,combatStats:{hp:15,ac:14,init:1}};
 startStoryFight(entry,[p],()=>1);
 const roll={type:'rollresult',playerid:p.playerId,content:JSON.stringify({total:14,rolls:[{type:'R',sides:20,results:[{v:13}]},{type:'M',expr:'+1'}]})};
 expect(storyTurn(entry.fight,'i',roll)).toContain('attack Guard');
 const f=JSON.parse(JSON.stringify(entry.fight));expect(storyTurn(f,'i',roll)).toBeUndefined();
 expect(storyTurn(f,'a',attack)).toContain('Damage');expect(storyTurn(f,'d',damage)).toContain('defeated');
 expect(f.phase).toBe('done');
});

it('runs two enemy turns, a death save, and a healing turn across a restart',()=>{
 const entry:any={target:{name:'Guard',actor:'guard'}};
 const players=['Ash','River'].map((name,i)=>({playerId:name,characterName:name,combatStats:{hp:i?14:2,hpMax:15,init:0,ac:10}}));
 startStoryFight(entry,players,()=>18,[{side:'enemy',actor:'scout',name:'Scout'}]);
 const roll=(id,d)=>({playerid:id,type:'rollresult',content:JSON.stringify({total:d,rolls:[{type:'R',sides:20,results:[{v:d}]}]})});
 let f=entry.fight;
 storyTurn(f,'a',roll('Ash',12));storyTurn(f,'b',roll('River',10),s=>s===20?14:2,{rows:['....','....'],positions:{Ash:{x:0,y:0},River:{x:2,y:1},enemy:{x:1,y:0},'enemy-1':{x:2,y:0}}});
 expect(f.heroes.map(h=>h.hp)).toEqual([0,11]);
 storyTurn(f,'c',roll('Ash',1));expect(f.heroes[0].failures).toBe(2);
 f=JSON.parse(JSON.stringify(f));
 storyTurn(f,'target',{type:'general',content:'target 2',playerid:'River'});
 expect(f.targetId).toBe('enemy-1');
 storyTurn(f,'heal',{type:'general',content:'heal Ash',playerid:'River'},()=>1,{potion:{charId:'River',field:'potion',before:1}});
 expect(f.heroes[0]).toMatchObject({hp:4,failures:0,stable:false});expect(f.heroes[1].potionUsed).toBe(true);
 expect(storyTurn(f,'heal',{type:'general',content:'heal Ash',playerid:'River'})).toBeUndefined();
});

it('keeps control after damage, preserves allowances on restart and refreshes them next turn',()=>{
 const attack=JSON.parse(readFileSync('test/fixtures/greataxe-attack.json','utf8'));
 const damage=JSON.parse(readFileSync('test/fixtures/greataxe-damage.json','utf8'));
 const hero={id:attack.playerid,char:attack.characterId,name:'Hero',hp:15,ac:18};
 let fight:any={phase:'attack',heroes:[hero],enemies:[{id:'enemy',name:'Guard',hp:100,ac:5}],order:[hero.id,'enemy'],turn:0,seen:[]};
 const chat=(content:string)=>({playerid:hero.id,type:'general',content});
 storyTurn(fight,'attack',attack);
 storyTurn(fight,'damage',damage);
 fight=JSON.parse(JSON.stringify(fight));
 expect(fight).toMatchObject({turn:0,phase:'attack',actionSpent:true});
 const hp=fight.enemies[0].hp;
 storyTurn(fight,'extra',attack);
 expect(fight.enemies[0].hp).toBe(hp);
 storyTurn(fight,'bonus',chat('bonus used'));
 expect(storyTurn(fight,'again',chat('bonus used'))).toContain('already spent');
 storyTurn(fight,'end',chat('end turn'),()=>1);
 expect(fight.turn).toBe(0);
 expect(fight.actionSpent).toBeUndefined();
 expect(fight.bonusSpent).toBeUndefined();
});

it('applies typed sheet damage through resistance and temporary HP once',()=>{
 const damage=JSON.parse(readFileSync('test/fixtures/greataxe-damage.json','utf8'));
 const hero={id:damage.playerid,char:damage.characterId,name:'Kekha',hp:15};
 const enemy={id:'enemy',name:'Guard',hp:12,tempHp:3,defenses:{slashing:'resistant'}};
 const fight:any={heroes:[hero],enemies:[enemy],phase:'damage',order:[hero.id,'enemy'],turn:0,seen:[],row:damage.action.args[0]};
 expect(storyTurn(fight,'damage',damage)).toContain('Temporary HP absorbed 3');
 expect(enemy).toMatchObject({hp:8,tempHp:0});
 expect(storyTurn(fight,'damage',damage)).toBeUndefined();
});

it('ticks timed conditions at turn boundaries and resolves a repeat save once',()=>{
 const first:any={id:'first',name:'First',hp:10},second:any={id:'second',name:'Second',hp:10};
 const enemy:any={id:'enemy',name:'Guard',hp:10};
 const f:any={heroes:[first,second],enemies:[enemy],phase:'attack',order:['first','second','enemy'],turn:0,seen:[]};
 applyCondition(first,{name:'frightened',source:'Fear aura',durationTurns:1,expiresAt:'end',key:'fear'});
 applyCondition(second,{name:'restrained',source:'Web',durationTurns:3,repeatSave:{ability:'strength',dc:12,modifier:2,timing:'start'},key:'web'});
 const message=storyTurn(f,'end-first',{type:'general',playerid:'first',content:'end turn'},()=>10);
 expect(message).toContain('no longer frightened');expect(message).toContain('succeeds on the strength save');
 expect(f.turn).toBe(1);expect(first.conditions).toHaveLength(0);expect(second.conditions).toHaveLength(0);
});
