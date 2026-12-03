import 'dotenv/config';
import {readFileSync,writeFileSync,renameSync,existsSync} from 'node:fs';
import {rtGet} from '../src/bridge/roll20-rt.js';
import {relayCommand} from '../src/bridge/roll20.js';
import {getActiveCampaign} from '../src/registry/campaigns.js';
import {assessPlayerReadiness,readinessSummary} from './player-readiness.mjs';
const path='data/dm-poc/player-readiness.json';
try{
 if(getActiveCampaign().roll20CampaignId!=='22248465')throw Error('Wrong campaign');
 const input=process.argv.includes('--stdin')?JSON.parse(await new Promise<string>(resolve=>{let s='';process.stdin.on('data',c=>s+=c);process.stdin.on('end',()=>resolve(s));})):{};
 const group=input.group??JSON.parse(readFileSync('data/dm-poc/memory.json','utf8')).session.group;
 const campaign:any=await rtGet('campaign');
 const [page,tokens,characters]:any[]=await Promise.all([rtGet('pages/'+campaign.playerpageid),rtGet('graphics/page/'+campaign.playerpageid),rtGet('characters')]);
 const receipts=existsSync(path)?JSON.parse(readFileSync(path,'utf8')):{};
 const sheets:any={};
 for(const t of Object.values(tokens) as any[]){if(t.represents&&group.members.some((m:any)=>String(characters[t.represents]?.controlledby??'').split(',').includes(m.id))&&!sheets[t.represents])sheets[t.represents]=await relayCommand({action:'getSheetItem',charId:t.represents,names:['hp_current','hp_max','ac','initiative_bonus','attacks_per_action','constitution_save_bonus','strength_mod','pb'],__forceMod:true});}
 const snapshot={group,campaign,page,tokens,characters,sheets,receipts};
 let report=assessPlayerReadiness(snapshot);
 const repairs=[];
 if(input.repairMissingVision||process.argv.includes('--repair-missing-vision')){
  for(const p of report.players){
   if(!p.missingDefaultVision||p.problems.some((s:string)=>s!=='token Vision is not enabled'))continue;
   // Re-read ownership and token identity immediately before the narrowly scoped change.
   const current:any=await rtGet('graphics/page/'+campaign.playerpageid),chars:any=await rtGet('characters');
   if(current[p.tokenId]?.represents!==p.characterId||current[p.tokenId].has_bright_light_vision!==undefined||chars[p.characterId]?.controlledby!==p.playerId)continue;
   await relayCommand({action:'setTokenProps',tokenId:p.tokenId,props:{has_bright_light_vision:true},__forceMod:true});
   const after:any=await rtGet('graphics/page/'+campaign.playerpageid);
   if(after[p.tokenId]?.has_bright_light_vision!==true)throw Error('Vision repair did not verify');
   tokens[p.tokenId]=after[p.tokenId];repairs.push(p.characterName);
  }
  report=assessPlayerReadiness(snapshot);
 }
 if(input.ackPlayer){
  const p=report.players.find((p:any)=>p.playerId===input.ackPlayer);
  if(!p?.structuralReady)throw Error('Player setup still has unresolved problems; confirmation was not recorded');
  receipts[p.playerId]={fingerprint:p.fingerprint,confirmedAt:new Date().toISOString()};
  writeFileSync(path+'.tmp',JSON.stringify(receipts,null,2));renameSync(path+'.tmp',path);
  report=assessPlayerReadiness(snapshot);
 }
 if(process.argv.includes('--human'))console.log(readinessSummary(report));
 else console.log(JSON.stringify({ok:true,...report,repairs,summary:readinessSummary(report)}));
}catch{console.log(JSON.stringify({ok:false,ready:false,summary:'Player setup check failed. Check connection, GM mode and character setup; play remains paused.'}));process.exitCode=1;}
process.exit(process.exitCode??0);
