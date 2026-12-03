import 'dotenv/config';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {relayCommand} from '../src/bridge/roll20.js';
import {rtGet,rtUpdate,rtFindTokenPage} from '../src/bridge/roll20-rt.js';
import {getActiveCampaign} from '../src/registry/campaigns.js';
const folder='data/map-publications/adventure-drowsy-lantern';
const path=folder+'/activation.json';
const timer=setTimeout(()=>{console.error('Activation timed out; inspect the activation record before retrying.');process.exit(1);},90000);
try {
 if(getActiveCampaign().roll20CampaignId!=='22248465') throw new Error('Wrong campaign');
 const pub=JSON.parse(readFileSync(folder+'/publication.json','utf8'));
 if(!pub.verified||pub.pending) throw new Error('Publication not verified');
 if(existsSync(path)) throw new Error('Activation record exists; inspect before retrying');
 const oldCampaign=await rtGet<any>('campaign');
 const originalId='-P7Br_fAuAxxLz8Dh4dK';
 const originalPage=await rtFindTokenPage(originalId);
 const original=await rtGet<any>(`graphics/page/${originalPage}/${originalId}`);
 if(original?.represents!=='-P7BorS4KSdCoCtRiTse'||!original.imgsrc) throw new Error('Original hero does not match');
 const journal:any={pageId:pub.pageId,previousPlayerPage:oldCampaign.playerpageid,pending:'scene token setup'};
 const save=()=>writeFileSync(path,JSON.stringify(journal,null,2));save();
 const names:any={'test-hero':'Test Hero',marta:'Marta Fenwick','hooded-woman':'Hooded Woman',farmer:'Old Farmer',dog:'Dog'};
 for(const [key,id] of Object.entries(pub.stagedTokens)) {
   const props:any={layer:'objects',name:names[key],showname:true,showplayers_name:true,showplayers_bar1:false};
   if(key==='test-hero') Object.assign(props,{imgsrc:original.imgsrc,represents:original.represents,has_bright_light_vision:true,has_night_vision:false,night_vision_distance:0,emits_bright_light:false,emits_low_light:false});
   else Object.assign(props,{tint_color:key==='hooded-woman'?'#574a70':key==='dog'?'#b18a5c':'#528d80',has_bright_light_vision:false,has_night_vision:false,emits_bright_light:false,emits_low_light:false});
   await relayCommand({action:'setTokenProps',tokenId:id,props,__forceMod:true});
 }
 journal.pending='hearth light creation';save();
 const light=await relayCommand<any>({action:'createGraphic',pageId:pub.pageId,imgsrc:pub.markerUrl,layer:'walls',name:'Hearth and lantern glow',left:315,top:315,width:1,height:1});
 journal.lightId=light.id;journal.pending='hearth light configuration';save();
 await relayCommand({action:'setTokenProps',tokenId:light.id,props:{emits_bright_light:true,bright_light_distance:60,emits_low_light:true,low_light_distance:20,has_bright_light_vision:false},__forceMod:true});
 const hero=await relayCommand<any>({action:'getTokenSetup',tokenId:pub.stagedTokens['test-hero']});
 if(hero.pageId!==pub.pageId||hero.represents!==original.represents||!hero.vision.has_bright_light_vision) throw new Error('Hero setup did not verify');
 const tokens=await relayCommand<any[]>({action:'getPaths',pageId:pub.pageId,layer:'objects',includeGraphics:true});
 if(!Object.values(pub.stagedTokens).every(id=>tokens.some(t=>t.id===id))) throw new Error('Scene tokens did not verify');
 journal.pending='player page switch';save();
 await rtUpdate('campaign',{playerpageid:pub.pageId});
 const actual=await rtGet<any>('campaign');
 if(actual.playerpageid!==pub.pageId) throw new Error('Page switch did not verify');
 journal.pending=null;journal.verified=true;save();
 console.log(JSON.stringify({pageId:pub.pageId,scene:'Drowsy Lantern',playerPageSwitched:true,sceneTokens:tokens.length,heroLinked:true,playerViewNeedsVisualCheck:true}));
}catch{console.error('Scene activation stopped. Inspect the activation record; no automatic retry.');process.exitCode=1;}
finally{clearTimeout(timer);}
process.exit(process.exitCode??0);
