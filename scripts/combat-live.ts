import {weaponDistance} from './weapon-distance.mjs';
import {configureDefense,damageTypes} from './combat-defenses.mjs';
import 'dotenv/config';
import {checkPlayerReadiness} from './player-readiness-client.mjs';
import {meleePositionIssue,resumeIssue} from './combat-board-policy.mjs';
import {acceptRollReceipt,rollTimingIssue} from './combat-event-policy.mjs';
import {parseSheetWeaponRoll,inspectSheetWeaponRoll} from './combat-sheet-rolls.mjs';
import { readFileSync,writeFileSync,existsSync,mkdirSync,renameSync,openSync,closeSync,unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { rtGet,rtUpdate } from '../src/bridge/roll20-rt.js';
import { relayCommand } from '../src/bridge/roll20.js';
import { adjustSheetHp } from '../src/tools/pcHp.js';
import { getActiveCampaign } from '../src/registry/campaigns.js';
import { loadActiveScene } from './active-scene.mjs';
import { wallsFor,verifyWalls } from './map-visibility.mjs';
import { terrain } from './map-builder.mjs';
import { safeNarration } from './dm-loop-policy.mjs';
import { newCombat,addInitiative,currentActor,resolveAttack,resolveDamage,resolveSheetDamage,passTurn,pathToAdjacent,parseCombatRoll,journaledStep } from './combat-controller.mjs';

const dir='data/dm-poc', file=join(dir,'combat-rehearsal.json');
const gm='-P7BfUEOhb6KM11ddWpE';
let journal:any=existsSync(file)?JSON.parse(readFileSync(file,'utf8')):{};
const save=async()=>{writeFileSync(file+'.tmp',JSON.stringify(journal,null,2));renameSync(file+'.tmp',file);};
const step=(label:string,action:()=>Promise<any>)=>journaledStep(journal,save,label,action);
const relay=(action:string,args:any={})=>relayCommand<any>({action,...args,__forceMod:true});
const say=(text:string)=>step('chat announcement',()=>relay('sendNarration',{text:safeNarration(text),speakAs:'Combat Rehearsal',style:'combat'}));
const readStats=async(charId:string)=>(await relay('getSheetItem',{charId,names:['hp_current','hp_max','ac','initiative_bonus','strength_mod','pb']})).values;
const cell=(t:any)=>({x:(t.left-35)/70,y:(t.top-35)/70});
const state=()=>journal.combat;
const tokenMap=()=>rtGet<any>(`graphics/page/${journal.pageId}`);
let lock:number|undefined,terminal:any,stopping=false;

async function ensureBoard() {
 const c=await rtGet<any>('campaign');
 if(c.playerpageid!==journal.pageId)throw Error('Player page changed during combat');
 const tokens=await tokenMap();
 for(const a of state().roster){const t=tokens[a.id];if(!t||t.layer!=='objects'||t.width!==70||t.height!==70||!Number.isInteger(cell(t).x)||!Number.isInteger(cell(t).y))throw Error('Combat token changed or is not centered in a grid cell');if(a.side==='player'&&t.represents!==a.characterId)throw Error('Character link changed');}
 return {campaign:c,tokens};
}
async function hp(actor:any){return actor.side==='player'?(await readStats(actor.characterId)).hp_current:Number((await tokenMap())[actor.id].bar1_value);}
async function setHp(actor:any,before:number,after:number){
 if(await hp(actor)!==before)throw Error('Live HP changed outside rehearsal; inspect before applying damage');
 if(before===after)return;
 await step('HP '+actor.name,async()=>{
   if(actor.side==='player')await adjustSheetHp({id:actor.id,name:actor.name,represents:actor.characterId},'hp_current',{setHp:after});
   else await relay('setTokenProps',{tokenId:actor.id,props:{bar1_value:after}});
   if(await hp(actor)!==after)throw Error('HP write did not verify');
 });
}
function desiredOrder(s:any){return s.order.slice(s.turn).concat(s.order.slice(0,s.turn)).map((id:string)=>({id,pr:s.initiatives[id],custom:'',_pageid:journal.pageId}));}
async function setTracker(s:any){
 const campaign=await rtGet<any>('campaign');const current=JSON.parse(campaign.turnorder||'[]');
 if(current.some((e:any)=>!s.roster.some((a:any)=>a.id===e.id)))throw Error('Unrelated tracker entries appeared; rehearsal will not overwrite them');
 await step('initiative tracker',async()=>{
   const order=desiredOrder(s);
   // Explicitly owned rehearsal with an initially empty tracker. These are actual supplied
   // player roll totals; no player initiative is rolled or inferred here.
   await rtUpdate('campaign',{turnorder:JSON.stringify(order),initiativepage:journal.pageId});
   const read=await rtGet<any>('campaign');if(JSON.stringify(JSON.parse(read.turnorder||'[]'))!==JSON.stringify(order))throw Error('Tracker update uncertain');
 });
}
async function roll(label:string,formula:string,sides:number,count:number,bonus:number){
 return step('Roll20 dice '+label,async()=>{
   const results=await relay('rollFormulas',{items:[{label,formula}],speakAs:'Practice Bandit',silent:false});
   const r=results[0];if(!r||r.dice.length!==count||r.dice.some((d:number)=>!Number.isInteger(d)||d<1||d>sides)||r.total!==r.dice.reduce((a:number,b:number)=>a+b,0)+bonus)throw Error('Unexpected dice result');
   journal.lastRoll={label,...r};await save();return r;
 });
}
async function prepare(){
 if(existsSync(file))throw Error('Rehearsal setup already exists; use --run or inspect it');
 if(existsSync(join(dir,'running.lock')))throw Error('Stop the narrative DM before preparing combat');
 const memory=JSON.parse(readFileSync(join(dir,'memory.json'),'utf8'));
 if(memory.session.inFlight||memory.session.inbox.length||memory.session.group.pending||Object.keys(memory.checks.pending).length)throw Error('Finish pending story work before rehearsal');
 const setup=await checkPlayerReadiness({group:memory.session.group,repairMissingVision:true});if(!setup.ready)throw Error(setup.summary);
 const scene=loadActiveScene();const campaign=await rtGet<any>('campaign');
 if(campaign.initiativepage||(campaign.turnorder&&campaign.turnorder!=='[]')||campaign.playerpageid!==scene.publication.pageId)throw Error('Existing combat or changed scene');
 const tokens=await rtGet<any>(`graphics/page/${campaign.playerpageid}`),chars=await rtGet<any>('characters');
 const members=memory.session.group.members;if(members.length!==2||!memory.session.group.confirmed)throw Error('Confirm the two-player roster first');
 journal={pageId:campaign.playerpageid,bundleId:scene.bundleId,setup:'preparing',pending:null,oldTracker:campaign.turnorder||'[]',oldInitiative:campaign.initiativepage||false,originals:[],abilities:[],since:Object.keys(await rtGet<any>('chat')||{}).sort().at(-1)||''};await save();
 const roster:any[]=[];
 for(const member of members){
  const found=Object.entries(tokens).filter(([,t]:any)=>t.layer==='objects'&&t.represents&&chars[t.represents]?.controlledby===member.id);
  if(found.length!==1)throw Error('Each player needs one exclusively controlled token');
  const [id,t]:any=found[0];let values=await readStats(t.represents);
  const a={id,characterId:t.represents,playerId:member.id,name:t.name,side:'player',hp:values.hp_current,hpMax:values.hp_max,ac:values.ac,initBonus:values.initiative_bonus,bonus:values.strength_mod+values.pb,damageBonus:Math.max(0,values.strength_mod)};
  if(![a.hp,a.hpMax,a.ac,a.initBonus,a.bonus,a.damageBonus].every(Number.isSafeInteger)||a.hp<=0)throw Error('Character combat stats incomplete');
  journal.originals.push({id,characterId:a.characterId,hp:a.hp,left:t.left,top:t.top,layer:t.layer});await save();roster.push(a);
  const abilities=[['Practice Initiative',`/roll 1d20+${a.initBonus} [Practice Initiative]`],['Practice Attack',`/roll 1d20+${a.bonus} [Practice Attack]`],['Practice Damage',`/roll 1d6+${a.damageBonus} [Practice Damage]`],['Practice Critical',`/roll 2d6+${a.damageBonus} [Practice Critical]`],['Practice End Turn','end turn']];
  for(const [name,abilityAction] of abilities)await step('practice button '+a.name+' '+name,async()=>{
    const ability=await relay('setAbility',{charId:a.characterId,name,abilityAction,istokenaction:true,description:'Combat rehearsal only. Practice Sword: one melee attack, five-foot reach. Use only when prompted.'});journal.abilities.push({characterId:a.characterId,...ability});await save();
  });
 }
 const existing=Object.values(tokens).some((t:any)=>t.name==='Practice Bandit');if(existing)throw Error('Practice Bandit already present; inspect before creating');
 const source=tokens[roster[0].id], origin=cell(source);
 const occupied=Object.values(tokens).filter((t:any)=>t.layer==='objects').map(cell);
 let spawn:any=null;
 for(let distance=1;distance<=5&&!spawn;distance++)for(let y=0;y<scene.map.rows.length&&!spawn;y++)for(let x=0;x<scene.map.rows[y].length&&!spawn;x++){
  if(!terrain[scene.map.rows[y][x]]?.walkable||occupied.some(p=>p.x===x&&p.y===y)||Math.abs(x-origin.x)+Math.abs(y-origin.y)!==distance)continue;
  if(pathToAdjacent(scene.map.rows,{x,y},origin,occupied,6)!==null)spawn={x,y};
 }
 if(!spawn)throw Error('No safe bandit placement');
 await step('create Practice Bandit',async()=>{const made=await relay('createGraphic',{pageId:journal.pageId,layer:'gmlayer',name:'Practice Bandit',imgsrc:scene.publication.markerUrl,left:spawn.x*70+35,top:spawn.y*70+35,width:70,height:70});journal.banditId=made.id;await save();});
 await step('configure Practice Bandit',()=>relay('setTokenProps',{tokenId:journal.banditId,props:{name:'Practice Bandit',bar1_value:11,bar1_max:11,showname:true,showplayers_name:true,tint_color:'#c65d44',controlledby:'',represents:''}}));
 roster.push({id:journal.banditId,name:'Practice Bandit',side:'enemy',hp:11,hpMax:11,ac:12,initBonus:1,bonus:3,damageBonus:1});
 journal.combat=newCombat(roster);journal.setup='ready';await save();
 console.log(JSON.stringify({ready:true,heroes:roster.filter(a=>a.side==='player').map(({name,hp,ac,initBonus,bonus,damageBonus})=>({name,hp,ac,initBonus,bonus,damageBonus})),pageId:journal.pageId}));
}
async function begin(){
 const group=JSON.parse(readFileSync(join(dir,'memory.json'),'utf8')).session.group;
 const setup=await checkPlayerReadiness({group,repairMissingVision:true});if(!setup.ready)throw Error(setup.summary);
 if(journal.setup!=='ready'||journal.pending)throw Error('Setup not ready');
 await step('reveal Practice Bandit',()=>relay('setTokenProps',{tokenId:journal.banditId,props:{layer:'objects'}}));
 journal.setup='running';await save();
 const enemy=state().roster.find((a:any)=>a.side==='enemy');
 const r=await roll('Bandit initiative','1d20+1',20,1,1);addInitiative(state(),enemy.id,r.total,'enemy-initiative');await save();
 await say('Practice combat begins. This does not advance the adventure. Each player: select your hero and click Practice Initiative (or your sheetâ€™s normal initiative button). Then wait for your named turn. Use Practice Attack, followed by Practice Damage only when a hit is confirmed; Practice Critical is for a natural 20. Type end turn to pass before attacking. The rehearsal stops at any knockout and restores starting HP. GM: type combat stop to end early.');
}
async function prompt(){
 if(state().status==='initiative')return;
 if(state().status==='complete'){await finish('Rehearsal finished.');return;}
 const a=currentActor(state());
 const stamp=`${state().round}:${a.id}`;
 if(journal.turnStamp!==stamp){journal.turnStamp=stamp;journal.turnOpenedAt=Date.now();journal.turnStarts=Object.fromEntries(Object.entries(await tokenMap()).map(([id,t])=>[id,cell(t)]));await save();}
 if(a.side==='enemy'){await enemyTurn();return;}
 if(state().phase==='damage'&&a.pendingWeaponRow){await say(`${a.name}: ${state().critical?'critical hit':'hit'} confirmed with ${a.weaponName}. ${state().critical?'Click critical damage on that weapon’s attack card.':'Click Damage on that weapon’s attack card in chat.'} Do not add your bonus again.`);return;}
 await say(state().phase==='damage'?`${a.name}: hit confirmed. Type /roll ${state().critical?2:1}d6+${a.damageBonus} in chat for practice damage.`:`Round ${state().round}: ${a.name}'s turn. Move within your weapon’s range of Practice Bandit (up to six orthogonal squares). Click your weapon on your character sheet, or type /roll 1d20+${a.practiceBonus??a.bonus} for the practice attack. Wait for hit confirmation before damage. Type end turn to pass. Everyone else waits.`);
}
async function commitAttack(actor:any,target:any,die:number,total:number,key:string){
 const next=structuredClone(state());const result=resolveAttack(next,{actorId:actor.id,targetId:target.id,die,total,key});
 if(result.duplicate)return;
 journal.combat=next;await save();
 await say(`${actor.name} attacks ${target.name}: ${total} against AC ${target.ac+(target.coverBonus??0)} â€” ${result.hit?(result.critical?'critical hit':'hit'):'miss'}.`);
 if(!result.hit)await setTracker(state());
}
async function commitDamage(actor:any,dice:number[],total:number,key:string,sheetRoll?:any){
 const next=structuredClone(state());const result=sheetRoll?resolveSheetDamage(next,{actorId:actor.id,roll:sheetRoll,key}):resolveDamage(next,{actorId:actor.id,dice,total,key});if(result.duplicate)return;
 const target=state().roster.find((a:any)=>a.id===result.targetId);
 // Keep the outcome on disk before a live write so an interrupted HP write can be inspected.
 journal.proposedCombat=next;await save();await setHp(target,result.before,result.after);
 journal.combat=next;delete journal.proposedCombat;await save();
 await say(`${target.name} takes ${result.damage} damage (${result.absorbed} absorbed by temporary HP): ${result.before} â†’ ${result.after} HP.`);
 if(state().status==='active')await setTracker(state());
}
async function enemyTurn(){
 const a=currentActor(state());if(a.side!=='enemy'||state().phase!=='attack')throw Error('Unexpected enemy phase');
 const scene=loadActiveScene();if(scene.publication.pageId!==journal.pageId)throw Error('Scene changed');
 verifyWalls(await relay('getWalls',{pageId:journal.pageId,includePoints:true}),scene.publication.wallIds,wallsFor(scene.map,scene.publication));
 const {tokens}=await ensureBoard();const origin=cell(tokens[a.id]);
 const occupied=Object.entries(tokens).filter(([id,t]:any)=>id!==a.id&&t.layer==='objects').map(([,t])=>cell(t));
 const candidates=state().roster.filter((p:any)=>p.side==='player'&&p.hp>0).map((p:any)=>({p,path:pathToAdjacent(scene.map.rows,origin,cell(tokens[p.id]),occupied,80)})).filter((p:any)=>p.path!==null).sort((a:any,b:any)=>a.path.length-b.path.length||a.p.id.localeCompare(b.p.id));
 if(!candidates.length){passTurn(state(),a.id,`enemy-pass-${state().round}`);await save();await setTracker(state());await say('Practice Bandit cannot reach a hero safely and holds position.');return prompt();}
 const {p:target,path:fullPath}=candidates[0];const path=fullPath.slice(0,6);
 if(path.length)await step('bandit movement',async()=>{
  const to=path.at(-1);await relay('setTokenProps',{tokenId:a.id,props:{left:to.x*70+35,top:to.y*70+35,lastmove:[origin,...path.slice(0,-1)].flatMap((p:any)=>[p.x*70+35,p.y*70+35]).join(',')}});
  const t=(await tokenMap())[a.id];if(t.left!==to.x*70+35||t.top!==to.y*70+35)throw Error('Bandit movement did not verify');
 });
 if(fullPath.length>6){passTurn(state(),a.id,`enemy-move-${state().round}`);await save();await setTracker(state());await say('Practice Bandit moves toward the heroes but remains out of reach.');return prompt();}
 const round=state().round;const hit=await roll('Bandit attack','1d20+3',20,1,3);
 await commitAttack(a,target,hit.dice[0],hit.total,`enemy-attack-${round}`);
 if(state().phase==='damage'&&currentActor(state()).id===a.id){const count=state().critical?2:1;const damage=await roll('Bandit damage',`${count}d6+1`,6,count,1);await commitDamage(a,damage.dice,damage.total,`enemy-damage-${round}`);}
 return prompt();
}
async function finish(reason:string){
 if(journal.setup==='restored')return;
 const {campaign}=await ensureBoard();
 if(JSON.parse(campaign.turnorder||'[]').some((e:any)=>!state().roster.some((a:any)=>a.id===e.id)))throw Error('Other initiative entries appeared; refusing to clear tracker');
 journal.setup='restoring';await save();
 for(const original of journal.originals){const actor=state().roster.find((a:any)=>a.id===original.id);await setHp(actor,actor.hp,original.hp);actor.hp=original.hp;await save();await step('restore hero position '+actor.name,()=>relay('setTokenProps',{tokenId:actor.id,props:{left:original.left,top:original.top}}));}
 await step('hide practice bandit',()=>relay('setTokenProps',{tokenId:journal.banditId,props:{layer:'gmlayer',bar1_value:11}}));
 await step('restore initiative tracker',async()=>{await rtUpdate('campaign',{turnorder:journal.oldTracker,initiativepage:journal.oldInitiative});const c=await rtGet<any>('campaign');if(c.turnorder!==journal.oldTracker||c.initiativepage!==journal.oldInitiative)throw Error('Tracker restoration did not verify');});
 const restored=await tokenMap();for(const o of journal.originals){if(restored[o.id]?.left!==o.left||restored[o.id]?.top!==o.top)throw Error('Hero position restoration did not verify');}if(restored[journal.banditId]?.layer!=='gmlayer')throw Error('Bandit hide did not verify');
 journal.setup='restored';state().status='complete';await save();
 await say(reason+' Starting hero HP and positions restored; practice bandit hidden. The story is unchanged. The narrative DM can now be resumed.');stopping=true;
}
async function handle(key:string,m:any){
 if(m.secret||m.secrecy==='private'||m.playerid==='API'||m.whisper||m.whisperto||m.target||m.target_name)return;
 const content=String(m.content||'').trim();
 if(m.type==='general'&&/^party status[.!]?$/i.test(content)){
  const s=state(),a=currentActor(s);
  if(journal.requestedSave){const req=journal.requestedSave;await say('Waiting for '+s.roster.find((r:any)=>r.id===req.id).name+' to roll a '+req.ability+' save.');return;}
  await say(s.status==='initiative'?'Waiting for initiative from '+s.roster.filter((r:any)=>s.initiatives[r.id]===undefined).map((r:any)=>r.name).join(', '):a.name+ (s.phase==='damage'?' hit. Roll damage for '+(a.weaponName||'the practice attack')+'.':' has the turn. Roll an attack or type end turn.'));
  return;
 }
 // GM supplies reach or normal/long range from the sheet for this encounter.
 const saveRequest=content.match(/^request save (.+?) = (str|dex|con|int|wis|cha) (\d{1,2}) ([+-]?\d{1,2})$/i);
 if(m.playerid===gm&&saveRequest&&m.type==='general'){
  const target=state().roster.find((a:any)=>a.side==='player'&&a.name.toLowerCase()===saveRequest[1].toLowerCase());
  if(!target||journal.requestedSave||state().status!=='active'){await say('A save needs an active encounter, a named player character and no other pending save.');return;}
  const bonus=Number(saveRequest[4]);journal.requestedSave={id:target.id,ability:saveRequest[2].toUpperCase(),dc:Number(saveRequest[3]),bonus};
  await save();await say(target.name+' must make a '+journal.requestedSave.ability+' save. Type /roll 1d20'+(bonus>=0?'+':'')+bonus);return;
 }
 if(journal.requestedSave&&content.toLowerCase()!=='combat stop'){
  const req=journal.requestedSave,target=state().roster.find((a:any)=>a.id===req.id);
  if(m.playerid===gm&&content.toLowerCase()==='cancel save'){delete journal.requestedSave;await save();await prompt();return;}
  if(m.playerid!==target.playerId||m.type!=='rollresult')return;
  const roll=parseCombatRoll(m,{kind:'save',name:target.name,sides:20,count:1,bonus:req.bonus});
  if(!roll)return;
  if(!acceptRollReceipt(journal,key,m))return;
  delete journal.requestedSave;await save();await say(target.name+' rolled '+roll.total+' against DC '+req.dc+' and '+(roll.total>=req.dc?'succeeded.':'failed.'));await prompt();return;
 }
 const defense=content.match(/^defense (.+?) = ([a-z-]+) ([a-z0-9-]+)$/i);
 const packetType=content.match(/^damage type (.+?) = ([a-z]+)$/i);
 if(m.playerid===gm&&m.type==='general'&&(defense||packetType)){
  const command=(defense||packetType)!;
  const actor=state().roster.find((a:any)=>a.name.toLowerCase()===command[1].toLowerCase());
  if(!actor){await say('Unknown combatant. Use the token name.');return;}
  if(defense){
   if(!configureDefense(actor,command[2].toLowerCase(),command[3].toLowerCase())){await say('Unknown defense setting.');return;}
  }else{
   const type=command[2].toLowerCase();
   if(!damageTypes.has(type)){await say('Unknown damage type.');return;}
   actor.damageType=type;
  }
  await save();await say('Rehearsal setting recorded for '+actor.name+'.');return;
 }
 const rangeCommand=content.match(/^weapon range (.+?) = (.+?) (\d+)(?:\/(\d+))?$/i);
 if(m.type==='general'&&m.playerid===gm&&rangeCommand){
  const owner=state().roster.find((a:any)=>a.side==='player'&&a.name.toLowerCase()===rangeCommand[1].toLowerCase());
  const reach=Number(rangeCommand[3]),longRange=Number(rangeCommand[4]||0);
  if(!owner||reach<5||reach>1000||(longRange&&(longRange<reach||longRange>1000))){await say('Check the character name and distances in feet.');return;}
  owner.weaponRanges??={};owner.weaponRanges[rangeCommand[2].toLowerCase()]={reach,longRange};await save();await say('Weapon range saved for '+owner.name+'.');return;
 }
 if(m.playerid===gm&&m.type==='general'&&/^combat stop[.!]?$/i.test(content)){await finish('Rehearsal stopped by GM.');return;}
 const actor=state().roster.find((a:any)=>a.playerId===m.playerid);if(!actor)return;
 const isRoll=['rollresult','advancedroll'].includes(m.type);
 if(isRoll){if(!acceptRollReceipt(journal,key,m))return;await save();}
 if(state().status==='initiative'){
   const parsed=parseCombatRoll(m,{kind:'initiative',name:actor.name,sides:20,count:1,bonus:actor.initBonus});if(!parsed)return;
   if(addInitiative(state(),actor.id,parsed.total,key)){await save();await say(`${actor.name}: initiative ${parsed.total}.`);if(state().status==='active'){journal.turnStarts=Object.fromEntries(Object.entries(await tokenMap()).map(([id,t])=>[id,cell(t)]));await save();await setTracker(state());await prompt();}}
   return;
 }
 if(state().status!=='active')return;
 if(currentActor(state()).id!==actor.id){if(['rollresult','advancedroll'].includes(m.type)||/^end turn$/i.test(content))await say(`${actor.name}, wait for your turn. This roll was not applied.`);return;}
 if(/^end turn[.!]?$/i.test(content)&&m.type==='general'){if(state().phase!=='attack'){await say('Resolve the requested damage before ending the turn.');return;}passTurn(state(),actor.id,key);await save();await setTracker(state());await prompt();return;}
 if(isRoll){const issue=rollTimingIssue(m,journal.turnOpenedAt);if(issue){await say(actor.name+': '+issue);return;}}
 const damage=state().phase==='damage';
 const inspected=(!damage||actor.pendingWeaponRow)?inspectSheetWeaponRoll(m,{characterId:actor.characterId,kind:damage?'damage':'attack',rowId:damage?actor.pendingWeaponRow:undefined,critical:damage&&state().critical}):{roll:null,reason:'Use the practice damage command for this practice attack'};
 const sheet=inspected.roll;
 const parsed=sheet||parseCombatRoll(m,{kind:damage?'damage':'attack',name:actor.name,sides:damage?(actor.damageSides??6):20,count:damage?(actor.damageCount??1)*(state().critical?2:1):1,bonus:damage?(actor.practiceDamageBonus??actor.damageBonus):(actor.practiceBonus??actor.bonus)});
 if(!parsed){if(isRoll)await say(`${actor.name}: ${m.type==='advancedroll'?inspected.reason:'that roll does not match the requested dice and bonus'}. No HP or turn change was applied. Target: Practice Bandit.`);return;}
 if(damage&&actor.pendingWeaponRow&&!sheet){await say(`${actor.name}: click damage on the same weapon attack card that hit Practice Bandit. No HP was changed.`);return;}
 if(damage){await commitDamage(actor,parsed.dice,parsed.total,key,sheet);await prompt();return;}
 const {tokens}=await ensureBoard();const target=state().roster.find((a:any)=>a.side==='enemy');const p=cell(tokens[actor.id]),e=cell(tokens[target.id]);
 const scene=loadActiveScene();const start=journal.turnStarts?.[actor.id]||p;
 // Conservative orthogonal movement/range for this rehearsal. No diagonal corner cutting.
 verifyWalls(await relay('getWalls',{pageId:journal.pageId,includePoints:true}),scene.publication.wallIds,wallsFor(scene.map,scene.publication));
 const occupied=Object.entries(tokens).filter(([id,t]:any)=>id!==actor.id&&t.layer==='objects').map(([,t])=>cell(t));
 const profile=sheet?(weaponDistance(sheet.name,m.content,p,e)??actor.weaponRanges?.[sheet.name.toLowerCase()]):{};
 if(!profile){await say("GM review needed for this weapon range. The action is still available.");return;}
 const positionIssue=meleePositionIssue({rows:scene.map.rows,start,position:p,target:e,occupied,...profile,mode:sheet?.mode});
 if(positionIssue){await say(`${actor.name}: ${positionIssue}. This roll was not applied. Move your own character token, then attack from its sheet.`);return;}
 actor.practiceBonus??=actor.bonus;actor.practiceDamageBonus??=actor.damageBonus;
 if(sheet){actor.bonus=sheet.bonus;actor.pendingWeaponRow=sheet.rowId;actor.weaponName=sheet.name;}else{delete actor.pendingWeaponRow;delete actor.weaponName;actor.bonus=actor.practiceBonus;actor.damageBonus=actor.practiceDamageBonus;actor.damageSides=6;actor.damageCount=1;}
 delete actor.damageType;
 await commitAttack(actor,target,parsed.dice[0],parsed.total,key);await prompt();
}

try {
 mkdirSync(dir,{recursive:true});if(getActiveCampaign().roll20CampaignId!=='22248465')throw Error('Wrong campaign');
 if(process.argv.includes('--prepare'))await prepare();
 else {
  lock=openSync(join(dir,'running.lock'),'wx');
  if(journal.pending||journal.proposedCombat)throw Error('An operation is uncertain; inspect the journal before restarting');
  if(process.argv.includes('--restore'))await finish('Rehearsal restored by operator.');
  else if(process.argv.includes('--run')||process.argv.includes('--resume-initiative')||process.argv.includes('--resume-player')){
   const playerResume=process.argv.includes('--resume-player');
   const resume=process.argv.includes('--resume-initiative')||playerResume;
   if(resume&&(journal.setup!=='running'||(playerResume?(state().status!=='active'||currentActor(state()).side!=='player'):state().status!=='initiative')))throw Error('Only waiting initiative can resume');
   if(!resume){
   if(journal.setup!=='ready')throw Error('Only a newly prepared rehearsal can auto-start; inspect interrupted runs');
   journal.since=Object.keys(await rtGet<any>('chat')||{}).sort().at(-1)||journal.since;await save();await begin();}
   if(playerResume){const board=await ensureBoard();const hpById=Object.fromEntries(await Promise.all(state().roster.map(async(a:any)=>[a.id,await hp(a)])));const issue=resumeIssue(journal,{pageId:board.campaign.playerpageid,hpById,tracker:JSON.parse(board.campaign.turnorder||'[]')});if(issue)throw Error(issue);await prompt();}
   console.log('Combat listening. Type stop here, or combat stop as GM in chat, to restore and finish.');
   let stopRequested=false,pauseRequested=false;process.on('SIGINT',()=>{pauseRequested=true;});terminal=createInterface({input:process.stdin,output:process.stdout});terminal.on('line',(line:string)=>{if(line.trim()==='stop')stopRequested=true;if(line.trim()==='pause')pauseRequested=true;});
   while(!stopping){
    if(pauseRequested){journal.pausedAt=Date.now();await save();console.log('Combat paused at a verified checkpoint.');break;}
    if(stopRequested){await finish('Rehearsal stopped by operator.');break;}
    const chat=await rtGet<any>('chat');
    for(const [key,m] of Object.entries(chat||{}).sort(([a],[b])=>a.localeCompare(b))){if(key<=journal.since)continue;journal.since=key;await save();await handle(key,m);if(stopping)break;}
    if(!stopping)await new Promise(resolve=>setTimeout(resolve,1000));
   }
  }else throw Error('Use --prepare, --run or --restore');
 }
}catch(error:any){journal.error=String(error.message).slice(0,200);if(journal.pageId)await save();console.log('Combat stopped safely: '+journal.error);process.exitCode=1;}
finally{terminal?.close();if(lock!==undefined){closeSync(lock);unlinkSync(join(dir,'running.lock'));}}
process.exit(process.exitCode??0);
