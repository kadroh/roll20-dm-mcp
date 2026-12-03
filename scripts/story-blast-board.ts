import 'dotenv/config';
import {rtGet} from '../src/bridge/roll20-rt.js';
import {relayCommand} from '../src/bridge/roll20.js';
import {getActiveCampaign} from '../src/registry/campaigns.js';
import {loadActiveScene} from './active-scene.mjs';
import {readFileSync,existsSync} from 'node:fs';
let input='';for await(const chunk of process.stdin)input+=chunk;
try{
 const {entry,player,potion,cure,cureLevel=1,weaponBoard}=JSON.parse(input),hero=entry.fight.heroes.find((h:any)=>h.id===player);
 if(getActiveCampaign().roll20CampaignId!=='22248465')throw Error();
 const scene=loadActiveScene(),campaign:any=await rtGet('campaign');
 if(scene.publication.pageId!==entry.pageId||campaign.playerpageid!==entry.pageId)throw Error();
 const tokens:any=await rtGet('graphics/page/'+entry.pageId);
 const path='data/dm-poc/spell-fields.json',fields=existsSync(path)?JSON.parse(readFileSync(path,'utf8'))[hero.char]:null;

 const read=async(charId:string,names:string[])=>(await relayCommand<any>({action:'getSheetItem',charId,names,__forceMod:true})).values;
 if(potion){
   if(!fields?.potion){console.log(JSON.stringify({manual:true}));process.exit(0);}
   const values=await read(hero.char,[fields.potion]);
   console.log(JSON.stringify({potion:{charId:hero.char,field:fields.potion,before:values[fields.potion]}}));process.exit(0);
 }
 const positions:any={},saves:any={};
 for(const a of [...entry.fight.heroes,...entry.fight.enemies]){
  const t=tokens[a.token??scene.publication.stagedTokens[a.actor]];
  if(!t||t.layer!=='objects'||t.width!==70||t.height!==70)throw Error();
  const x=(t.left-35)/70,y=(t.top-35)/70;if(!Number.isInteger(x)||!Number.isInteger(y))throw Error();
  positions[a.id]={x,y};
 }
 if(cure){
   const slotField=fields?.[cureLevel===3?'slot':'slot'+cureLevel];
   if(!slotField||!fields.spellMod)throw Error('Missing healing spell slot or modifier fields');
   const values=await read(hero.char,[slotField,fields.spellMod]);
   console.log(JSON.stringify({rows:scene.map.rows,positions,spellMod:values[fields.spellMod],['slot'+cureLevel]:{charId:hero.char,field:slotField,before:values[slotField]}}));process.exit(0);
 }
 if(weaponBoard){console.log(JSON.stringify({rows:scene.map.rows,positions}));process.exit(0);}
 if(!fields?.slot||!fields.dc)throw Error('Missing caster fields');
 const stats=await read(hero.char,[fields.slot,fields.dc]);
 for(const a of [...entry.fight.heroes,...entry.fight.enemies]){
   saves[a.id]=a.char?(await read(a.char,['dexterity_save_bonus'])).dexterity_save_bonus:(a.dexSave??1);
 }
 console.log(JSON.stringify({rows:scene.map.rows,positions,saves,dc:stats[fields.dc],slot:{charId:hero.char,field:fields.slot,before:stats[fields.slot]}}));
}catch{console.log(JSON.stringify({error:'Fireball needs verified token positions, caster slot and save-DC field mappings. Check spell setup.'}));}
process.exit(0);
