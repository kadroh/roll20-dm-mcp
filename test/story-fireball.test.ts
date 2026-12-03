import {it,expect} from 'vitest';
import {storyTurn} from '../scripts/story-turns.mjs';
import {reconcileSpend} from '../scripts/sheet-spend.mjs';
it('previews friendly fire, excludes a walled target and persists one cast across restart',async()=>{
 const f:any={heroes:[{id:'p',name:'Caster',hp:40},{id:'a',name:'Ally',hp:40}],enemies:['b','c','d','e'].map(id=>({id,name:id,hp:40,defenses:id==='d'?{fire:'resistant'}:{}})),phase:'attack',turn:0,order:['p','a','b','c','d','e'],seen:[]};
 const board={rows:['........','......#.','........'],positions:{p:{x:0,y:1},a:{x:3,y:0},b:{x:3,y:1},c:{x:4,y:1},d:{x:5,y:1},e:{x:7,y:1}},saves:{p:0,a:20,b:0,c:0,d:0,e:0},dc:15,slot:{before:2,field:'remaining',charId:'caster'}};
 const send=(state,key,content)=>storyTurn(state,key,{type:'general',playerid:'p',content},()=>4,board);
 expect(send(f,'aim','fireball 3 1')).toContain('Ally (party)');
 expect(f.preview.targets).toEqual(['a','b','c','d','p']);expect(f.cast).toBeUndefined();
 send(f,'cast','cast fireball');expect(f.cast.damage).toBe(32);expect(f.heroes[1].hp).toBe(24);expect(f.enemies.map(e=>e.hp)).toEqual([8,8,24,40]);
 const restarted=JSON.parse(JSON.stringify(f));expect(send(restarted,'cast','cast fireball')).toBeUndefined();
 let quantity=2,writes=0;for(let i=0;i<2;i++)await reconcileSpend(restarted.cast.spend,async()=>quantity,async(_,n)=>{quantity=n;writes++;});
 expect(quantity).toBe(1);expect(writes).toBe(1);
});

it.each(['release','pass','change'])('spends the last slot at Ready and handles %s at the trigger',mode=>{
 let f:any={heroes:[{id:'p',name:'Caster',hp:40}],enemies:[{id:'e',name:'Enemy',hp:45,speed:0}],phase:'attack',turn:0,order:['p','e'],seen:[]};
 const board={rows:['............'],positions:{p:{x:0,y:0},e:{x:6,y:0}},saves:{p:0,e:0},dc:15,slot:{before:1,field:'slots',charId:'p'}};
 const send=(key,content)=>storyTurn(f,key,{type:'general',playerid:'p',content},()=>4,board);
 send('aim','fireball 6 0');send('hold','hold fireball');
 expect(f.cast.spend.after).toBe(0);expect(f.enemies[0].hp).toBe(45);
 board.slot.before=0;f=JSON.parse(JSON.stringify(f));
 expect(send('end','end turn')).toContain('release fireball');
 if(mode==='change'){
   board.positions.p.x=3;
   expect(send('preview','release fireball')).toContain('Caster');
   expect(f.enemies[0].hp).toBe(45);
 }
 send('respond',mode==='pass'?'pass':'release fireball');
 expect(f.enemies[0].hp).toBe(mode==='pass'?45:13);
 expect(f.cast.key).toBe('hold');expect(f.heroes[0].heldFireball).toBeUndefined();
 expect(f.reaction).toBeUndefined();
});

it.each(['release','pass'])('holds an empty area until the enemy enters: %s',choice=>{
 const f:any={heroes:[{id:'p',name:'Mage',hp:40}],enemies:[{id:'e',name:'Scout',hp:30,speed:30}],phase:'attack',turn:0,order:['p','e'],seen:[]};
 const board={rows:['...............'],positions:{p:{x:0,y:0},e:{x:14,y:0}},saves:{p:0,e:0},dc:15,slot:{before:1,field:'slots',charId:'p'}};
 const send=(key,content)=>storyTurn(f,key,{type:'general',playerid:'p',content},()=>4,board);
 expect(send('aim','fireball 7 0')).toContain('empty');
 send('hold','hold fireball on entry');
 expect(send('end','end turn')).toContain('enters the blast area');
 expect(board.positions.e.x).toBe(11);
 if(choice==='release'){
   expect(send('preview','release fireball')).toContain('Scout');
   expect(f.enemies[0].hp).toBe(30);
   send('confirm','release fireball');
   expect(f.enemies[0].hp).toBe(0);
   expect(board.positions.e.x).toBe(11);
 }else{
   send('pass','pass');
   expect(board.positions.e.x).toBeLessThan(11);
 }
 expect(f.cast.key).toBe('hold');
});

it.each(['release fireball','pass'])('holds until the named ally starts and lets only the caster respond: %s',choice=>{
 let f:any={heroes:[{id:'p',name:'Mage',hp:40},{id:'k',name:'Kekha',hp:40}],enemies:[{id:'e',name:'Guard',hp:45}],phase:'attack',turn:0,order:['p','k','e'],seen:[]};
 const board={rows:['............'],positions:{p:{x:0,y:0},k:{x:1,y:0},e:{x:8,y:0}},saves:{p:0,k:0,e:0},dc:15,slot:{before:1,field:'slots',charId:'p'}};
 const send=(key,content,playerid='p')=>storyTurn(f,key,{type:'general',playerid,content},()=>4,board);
 send('aim','fireball 8 0');
 expect(send('wrong','hold fireball on Nobody')).toContain('Kekha');expect(f.cast).toBeUndefined();
 send('hold','hold fireball on Kekha');board.slot.before=0;
 expect(send('end','end turn')).toContain('Kekha starts their turn');
 f=JSON.parse(JSON.stringify(f));
 send('early','release fireball','k');expect(f.enemies[0].hp).toBe(45);
 send('resolve',choice);
 expect(f.enemies[0].hp).toBe(choice==='pass'?45:13);
 expect(f.cast.key).toBe('hold');expect(f.cast.spend.after).toBe(0);
 expect(f.order[f.turn]).toBe('k');expect(f.actionSpent).toBeFalsy();
});

it.each(['hold','cast','range'])('handles level-one Cure Wounds: %s',mode=>{
 const ally={id:'a',name:'Ally',hp:0,hpMax:20,failures:2};
 const f:any={heroes:[{id:'p',name:'Caster',hp:20},ally],enemies:[{id:'e',hp:30}],phase:'attack',turn:0,order:['p','a','e'],seen:[]};
 const board={rows:['......'],positions:{p:{x:0,y:0},a:{x:mode==='range'?3:1,y:0},e:{x:5,y:0}},slot1:{charId:'caster',field:'level1',before:1},spellMod:3};
 const send=(key,content)=>storyTurn(f,key,{type:'general',playerid:'p',content},()=>4,board);
 send('spell',mode==='hold'?'hold cure wounds Ally when needed':'cast cure wounds Ally');
 if(mode==='range'){expect(f.cast).toBeUndefined();expect(ally.hp).toBe(0);return;}
 if(mode==='hold'){
   expect(ally.hp).toBe(0);send('end','end turn');send('trigger','trigger ready');send('release','release cure wounds');
   expect(f.heroes[0].concentration).toBeUndefined();
 }
 expect(f.cast.key).toBe('spell');expect(f.cast.spend.after).toBe(0);expect(ally.hp).toBe(11);expect(ally.failures).toBe(0);
});

it.each(['hold','cast','empty','invalid'])('handles upcast Cure Wounds: %s',mode=>{
 const ally={id:'a',name:'Ally',hp:0,hpMax:100,failures:2};
 const f:any={heroes:[{id:'p',name:'Caster',hp:20},ally],enemies:[{id:'e',hp:30}],phase:'attack',turn:0,order:['p','a','e'],seen:[]};
 const board={rows:['......'],positions:{p:{x:0,y:0},a:{x:1,y:0},e:{x:5,y:0}},slot1:{charId:'caster',field:'level1',before:1},slot4:{charId:'caster',field:'level4',before:mode==='empty'?0:1},spellMod:3};
 const send=(key,content)=>storyTurn(f,key,{type:'general',playerid:'p',content},()=>4,board);
 send('spell',mode==='hold'?'hold cure wounds level 4 Ally when needed':mode==='invalid'?'cast cure wounds level 10 Ally':'cast cure wounds level 4 Ally');
 if(mode==='empty'||mode==='invalid'){expect(f.cast).toBeUndefined();expect(f.actionSpent).toBeFalsy();return;}
 if(mode==='hold'){send('end','end turn');send('trigger','trigger ready');send('release','release cure wounds');}
 expect(ally.hp).toBe(35);expect(f.cast.spend.field).toBe('level4');expect(f.cast.key).toBe('spell');
});
