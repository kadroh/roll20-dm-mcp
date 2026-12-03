import {reconcileSpend} from './sheet-spend.mjs';
import 'dotenv/config';
import {rtGet,rtUpdate} from '../src/bridge/roll20-rt.js';
import {relayCommand} from '../src/bridge/roll20.js';
import {adjustSheetHp} from '../src/tools/pcHp.js';
import {getActiveCampaign} from '../src/registry/campaigns.js';
import {loadActiveScene} from './active-scene.mjs';
let input='';for await(const chunk of process.stdin)input+=chunk;
const {entry,before}=JSON.parse(input),f=entry.fight;
if(getActiveCampaign().roll20CampaignId!=='22248465')throw Error('Wrong campaign');
const scene=loadActiveScene(),c:any=await rtGet('campaign');
if(scene.publication.pageId!==entry.pageId||c.playerpageid!==entry.pageId)throw Error('Scene changed');
const tokens:any=await rtGet('graphics/page/'+entry.pageId);
const ids:any={enemy:scene.publication.stagedTokens[entry.target.actor]};
for(const foe of f.enemies??[f.enemy]){ids[foe.id]=scene.publication.stagedTokens[foe.actor??entry.target.actor];if(tokens[ids[foe.id]]?.layer!=='objects')throw Error('Missing opponent');}
for(const h of f.heroes){
 const t=tokens[h.token];if(t?.represents!==h.char||t.layer!=='objects')throw Error('Character token changed');
 ids[h.id]=h.token;
}
function order(state:any){return !state.order||state.phase==='done'?[]:state.order.slice(state.turn).concat(state.order.slice(0,state.turn)).map((id:string)=>({id:ids[id],pr:state.initiative[id],custom:'',_pageid:entry.pageId}));}
const actual=JSON.parse(c.turnorder||'[]'),old=order(before),next=order(f);
const same=(a:any,b:any)=>a.length===b.length&&a.every((v:any,i:number)=>v.id===b[i].id&&Number(v.pr)===Number(b[i].pr));
if(!same(actual,old)&&!same(actual,next))throw Error('Tracker changed externally');
for(const foe of [...f.heroes,...(f.enemies??[])]){
 const move=foe.move;
 if(!move||[...(before.enemies??[]),...before.heroes].find((e:any)=>e.id===foe.id)?.move?.key===move.key)continue;
 const tokenId=ids[foe.id], token=tokens[tokenId];
 const start=move.path[0],end=move.path.at(-1);
 const at=(t:any,p:any)=>t?.left===35+70*p.x&&t?.top===35+70*p.y;
 if(at(token,end))continue;
 if(!at(token,start))throw Error('Opponent moved externally');
 await relayCommand({action:'setTokenProps',tokenId,props:{left:35+70*end.x,top:35+70*end.y,lastmove:move.path.slice(0,-1).flatMap((p:any)=>[35+70*p.x,35+70*p.y]).join(',')},__forceMod:true});
 const updated:any=await rtGet('graphics/page/'+entry.pageId);
 if(!at(updated[tokenId],end))throw Error('Opponent movement did not verify');
}
for(const event of ['cast','potionSpend']){
 if(!f[event]||f[event].key===before[event]?.key)continue;
 const spend=f[event].spend;
 await reconcileSpend(spend,async()=> (await relayCommand<any>({action:'getSheetItem',charId:spend.charId,names:[spend.field],__forceMod:true})).values[spend.field],async(_i:any,value:number)=>relayCommand({action:'setSheetItem',charId:spend.charId,attributes:{[spend.field]:value},createAttr:false,__forceMod:true}));
}
for(const h of f.heroes){
 const prev=before.heroes.find((p:any)=>p.id===h.id);
 if((h.concentrationBreaks??0)>(prev.concentrationBreaks??0)){
   await relayCommand({action:'breakStoryConcentration',tokenId:h.token,pageId:entry.pageId,__forceMod:true});
 }
 if(prev.hp===h.hp)continue;
 const read=async()=>Number((await relayCommand<any>({action:'getSheetItem',charId:h.char,names:['hp_current'],__forceMod:true})).values.hp_current);
 const current=await read();if(current===h.hp)continue;if(current!==prev.hp)throw Error('Sheet HP changed');
 await adjustSheetHp({id:h.token,name:h.name,represents:h.char},'hp_current',{setHp:h.hp});
 if(await read()!==h.hp)throw Error('Sheet HP not verified');
}
if(!same(actual,next))await rtUpdate('campaign',{turnorder:JSON.stringify(next),initiativepage:next.length?entry.pageId:false});
const check:any=await rtGet('campaign');if(!same(JSON.parse(check.turnorder||'[]'),next))throw Error('Tracker did not verify');
console.log('verified');process.exit(0);
