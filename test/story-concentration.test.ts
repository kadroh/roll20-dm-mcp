import {it,expect} from 'vitest';
import {storyTurn} from '../scripts/story-turns.mjs';
it.each([[12,20,true],[8,20,false],[8,3,false]])('resolves save %i at starting HP %i', (roll,hp,passed)=>{
 let f:any={heroes:[{id:'h',char:'sheet',name:'Test Hero',hp,ac:10}],enemies:[{id:'e',hp:11,name:'Archer',attack:{range:80,longRange:320}}],phase:'attack',order:['h','e'],turn:0,seen:[]};
 const b={rows:['....'],positions:{e:{x:3,y:0},h:{x:0,y:0}}};
 const send=(k,m)=>storyTurn(f,k,{playerid:'h',...m},s=>s===20?14:3,b);
 send('start',{type:'general',content:'concentrate on Bless'});
 expect(f.heroes[0].concentration).toBe('Bless');
 const result=send('end',{type:'general',content:'end turn'});
 if(hp===3){expect(result).toContain('loses concentration');expect(f.heroes[0].concentration).toBeUndefined();return;}
 expect(result).toContain('DC 10');expect(f.heroes[0].hp).toBe(16);
 f=JSON.parse(JSON.stringify(f));
 const card={type:'advancedroll',characterId:'sheet',content:'Constitution Saving Throw '+roll+' Details Total '+roll};
 send('wrong',{...card,characterId:'other'});expect(f.heroes[0].concentrationDCs).toEqual([10]);
 send('save',card);expect(Boolean(f.heroes[0].concentration)).toBe(passed);
 expect(send('save',card)).toBeUndefined();expect(f.heroes[0].hp).toBe(16);
});
import {concentrationPrompt,resolveConcentration} from '../scripts/story-concentration.mjs';
it('accepts only a labeled normal roll matching the sheet bonus and leaves later saves pending',()=>{
 const hero={name:'Ash',concentration:'Bless',constitutionSave:-1,concentrationDCs:[10,12]};
 const roll=(label,total)=>({playerid:'ash',type:'rollresult',origRoll:label,content:JSON.stringify({total,rolls:[{type:'R',sides:20,results:[{v:13}]},{type:'M',expr:'-1'}]})});
 expect(concentrationPrompt(hero)).toContain('/roll 1d20-1 [Concentration]');
 expect(resolveConcentration(hero,roll('1d20-1',12))).toBeNull();
 expect(resolveConcentration(hero,roll('1d20+1 [Concentration]',14))).toBeNull();
 expect(resolveConcentration(hero,roll('1d20-1 [Concentration]',12))).toContain('maintains');
 expect(hero.concentrationDCs).toEqual([12]);
});
it('offers an explicit way to end concentration without a readable modifier',()=>{
 const hero={name:'Ash',concentration:'Bless',concentrationDCs:[10]};
 expect(concentrationPrompt(hero)).not.toContain('/roll');
 expect(resolveConcentration(hero,{type:'general',content:'drop concentration'})).toContain('loses concentration');
 expect(hero.concentrationDCs).toBeUndefined();
});
