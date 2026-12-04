import {it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {storyTurn} from '../scripts/story-turns.mjs';
function setup(){
 const fixture=k=>JSON.parse(readFileSync('test/fixtures/greataxe-'+k+'.json','utf8'));
 const a=fixture('attack'),d=fixture('damage'),id=a.playerid;
 a.content=a.content.replaceAll('Cleave','Nick').replaceAll('Greataxe','Dagger');d.content=d.content.replaceAll('Greataxe','Dagger');
 const f:any={order:[id,'e'],turn:0,phase:'attack',seen:[],heroes:[{id,char:a.characterId,name:'Hero',hp:20,ac:14}],enemies:[{id:'e',name:'Guard',hp:60,ac:12,constitutionSave:2,speed:30,defenses:{}}]};
 const b={rows:['................'],positions:{[id]:{x:0,y:0},e:{x:1,y:0}}};
 a.content=a.content.replace('Properties: Heavy, Two-Handed','Properties: Finesse, Light');
 const send=(k,m)=>storyTurn(f,k,typeof m==='string'?{playerid:id,type:'general',content:m}:m,()=>1,b);



 return {a,d,f,b,send};
}

it.each(['offhand pair','offhand pair style','nick pair style'])('resolves a confirmed pair using %s',mode=>{
 const {a,d,f,send}=setup();
 send('first',a);send('damage',d);
 const firstDamage=60-f.enemies[0].hp;
 send('mode',mode);send('extra',a);send('extraDamage',d);
 expect(60-firstDamage-f.enemies[0].hp).toBe(firstDamage-(mode.includes('style')?0:3));
 expect(Boolean(f.bonusSpent)).toBe(mode.startsWith('offhand'));
 expect(f.attacksLeft).toBe(0);
 send('retry','nick');expect(f.phase).toBe('attack');
});
it('keeps a spent bonus action unavailable and a cancelled choice free',()=>{
 const {a,d,f,send}=setup();
 send('attack',a);send('damage',d);send('choose','offhand pair');send('cancel','cancel offhand');
 expect(f.bonusSpent).toBeUndefined();send('spent','bonus used');expect(send('retry','offhand')).toContain('already spent');
});
it.each(['attack','pass'])('pauses at the readied trigger and resumes after %s',choice=>{
 const {a,d,f,send}=setup();
 send('ready','ready attack');expect(f.actionSpent).toBe(true);
 expect(send('end','end turn')).toContain('starts its turn');
 expect(f.reaction.readied).toBe(true);
 if(choice==='pass'){send('pass','pass');expect(f.enemies[0].hp).toBe(60);}
 else{send('attack',a);expect(f.reaction.row).toBeTruthy();send('damage',d);expect(f.enemies[0].hp).toBeLessThan(60);}
 expect(f.reaction).toBeUndefined();expect(f.turn).toBe(0);
});

it.each(['move w w','pass'])('resolves a readied route: %s',command=>{
 const {f,b,send}=setup();
 const hero=f.heroes[0],enemy=f.enemies[0];
 b.positions[hero.id].x=4;b.positions.e.x=5;
 hero.speed=10;
 send('ready','ready move');send('end','end turn');
 expect(send('blocked','move e')).toContain('blocked');
 expect(send('long','move w w w')).toContain('speed');
 expect(hero.reactionSpent).toBeUndefined();
 const result=send('resolve',command);
 expect(f.reaction).toBeUndefined();
 expect(b.positions[hero.id].x).toBe(command==='pass'?4:2);
 if(command!=='pass'){
   expect(result).toContain('opportunity attack');
   expect(hero.move.path).toHaveLength(3);
   expect(enemy.reactionSpent).toBe(true);
 }
});

it.each(['pass','attack'])('interrupts on entry into melee range: %s',choice=>{
 const {a,d,f,b,send}=setup();
 b.positions.e.x=4;
 send('ready','ready attack on approach');
 expect(send('end','end turn')).toContain('comes within 5 feet');
 expect(b.positions.e.x).toBe(1);
 expect(f.reaction.approach).toBe(true);
 if(choice==='pass')send('pass','pass');
 else{send('swing',a);send('damage',d);}
 expect(f.turn).toBe(0);
 expect(f.reaction).toBeUndefined();
 expect(f.enemies[0].hp<60).toBe(choice==='attack');
});
it('does not trigger approach for a foe already adjacent',()=>{
 const {f,send}=setup();
 send('ready','ready attack on approach');send('end','end turn');
 expect(f.reaction).toBeUndefined();expect(f.turn).toBe(0);
});

it.each(['move w','pass'])('interrupts the named ally once and preserves their action: %s',choice=>{
 const {f,b,send}=setup();
 const hero=f.heroes[0];
 f.heroes.push({id:'ally',name:'Test Hero Two',hp:20,ac:14});
 f.order.splice(1,0,'ally');
 b.positions[hero.id].x=4;b.positions.e.x=9;
 b.positions.ally={x:7,y:0};
 send('bad','ready move on missing');
 expect(f.actionSpent).toBeFalsy();
 send('choose','ready move on test hero two');
 expect(send('end','end turn')).toContain('Test Hero Two');
 const ally=(key,content)=>storyTurn(f,key,{playerid:'ally',type:'general',content},()=>1,b);
 ally('early','pass');
 expect(f.reaction.hero).toBe(hero.id);
 send('respond',choice);
 expect(f.reaction).toBeUndefined();expect(f.order[f.turn]).toBe('ally');
 expect(b.positions[hero.id].x).toBe(choice==='pass'?4:3);
 expect(Boolean(hero.reactionSpent)).toBe(choice!=='pass');
 ally('act','dodge');expect(f.heroes[1].dodging).toBe(true);
});

it.each(['hit','pass','unavailable'])('keeps the ally trigger distinct from the readied enemy: %s',mode=>{
 const {f,b,send,a,d}=setup();
 f.heroes.push({id:'ally',name:'Kekha',hp:20,ac:14});
 f.order.splice(1,0,'ally');
 f.enemies.push({id:'other',name:'Other',hp:60,ac:12});
 b.positions.ally={x:3,y:0};b.positions.other={x:2,y:0};
 send('choose','ready attack on Kekha');
 f.targetId='other';
 if(mode==='unavailable')f.enemies[0].hp=0;
 const prompt=send('end','end turn');
 if(mode!=='unavailable'){
   expect(prompt).toContain('Kekha');expect(prompt).toContain('Guard');
   if(mode==='hit'){send('hit',a);send('damage',d);}
   else send('skip','pass');
 }
 expect(f.enemies[0].hp).toBe(mode==='hit'?45:mode==='pass'?60:0);
 expect(f.enemies[1].hp).toBe(60);expect(f.heroes[1].hp).toBe(20);
 expect(f.reaction).toBeUndefined();expect(f.order[f.turn]).toBe('ally');
 expect(f.actionSpent).toBeFalsy();
});

it.each(['move','attack','expire'])('handles a declared Ready event: %s',mode=>{
 const {f,b,send,a,d}=setup();
 f.heroes.push({id:'k',name:'Kekha',hp:20,ac:14});f.order.splice(1,0,'k');
 b.positions.ally={x:4,y:0};b.positions[f.heroes[0].id].x=2;
 const ally=(key,content)=>storyTurn(f,key,{playerid:'k',type:'general',content},()=>1,b);
 send('declare','ready '+(mode==='attack'?'attack':'move')+' when Kekha opens the door');
 send('end','end turn');
 expect(f.heroes[0].readyCondition).toBe('Kekha opens the door');
 ally('wrong','trigger ready');expect(f.reaction).toBeUndefined();
 if(mode==='expire'){
   ally('end-ally','end turn');expect(f.heroes[0].readyCondition).toBeUndefined();return;
 }
 expect(send('yes','trigger ready')).toContain('trigger confirmed');
 if(mode==='move')send('step','move e');
 else{send('swing',a);send('damage',d);}
 expect(f.reaction).toBeUndefined();expect(f.heroes[0].reactionSpent).toBe(true);
 expect(f.order[f.turn]).toBe('k');expect(f.actionSpent).toBeFalsy();
 expect(f.enemies[0].hp).toBe(mode==='attack'?45:60);
});
