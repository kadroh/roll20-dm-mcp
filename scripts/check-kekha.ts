import 'dotenv/config';
import {rtGet} from '../src/bridge/roll20-rt.js';
import {relayCommand} from '../src/bridge/roll20.js';
const chars:any=await rtGet('characters');
const campaign:any=await rtGet('campaign');
const tokens:any=await rtGet('graphics/page/'+campaign.playerpageid);
console.log(JSON.stringify({playerpageid:campaign.playerpageid,playerspecificpages:campaign.playerspecificpages}));
const pages:any=await rtGet('pages');
const page=pages[campaign.playerpageid];
console.log(JSON.stringify({page:Object.fromEntries(Object.entries(page||{}).filter(([k])=>/light|fog|daylight|name/.test(k)))}));
for(const [id,t] of Object.entries(tokens) as any)if(t.represents)console.log(JSON.stringify({token:id,settings:Object.fromEntries(Object.entries(t).filter(([k])=>/vision|light|controlledby|represents|name|layer/.test(k)))}));
for(const [id,c] of Object.entries(chars) as any){
 if(/kekha|test hero/i.test(c.name||'')){
 console.log(JSON.stringify({id,name:c.name,controlledby:c.controlledby,tokens:Object.entries(tokens).filter(([,t]:any)=>t.represents===id).map(([tid,t]:any)=>({id:tid,name:t.name,layer:t.layer,left:t.left,top:t.top}))}));
 if(/kekha/i.test(c.name))console.log(JSON.stringify(await relayCommand({action:'getSheetItem',charId:id,names:['hp_current','hp_max','ac','initiative_bonus','strength_mod','pb'],__forceMod:true})));
 }
}
process.exit(0);
