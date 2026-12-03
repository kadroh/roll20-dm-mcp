import 'dotenv/config';
import {writeFileSync} from 'node:fs';
import {rtGet} from '../src/bridge/roll20-rt.js';
const chat:any=await rtGet('chat');
for(const [id,m] of Object.entries(chat).sort(([a],[b])=>a.localeCompare(b)).slice(-100) as any){
 if(m.type==='advancedroll'&&m.action?.action==='repeating_attack'){const safe={playerid:m.playerid,characterId:m.characterId,rolledByCharacterId:m.rolledByCharacterId,type:m.type,action:m.action,content:m.content.replace(/<img[^>]*>/g,''),rolls:Object.fromEntries(Object.entries(m.rolls).map(([k,v]:any)=>[k,{expression:v.expression,results:v.results}]))};writeFileSync('test/fixtures/greataxe-'+(m.action.args.includes('dmg')?'damage':'attack')+'.json',JSON.stringify(safe,null,2));console.log(JSON.stringify({id,action:m.action,title:m.content.match(/class="header__title[^"]*"[^>]*>([^<]+)/)?.[1],rolls:safe.rolls,total:[...m.content.matchAll(/data-result="([^"]+)/g)].map((r:any)=>r[1])}));}
}
process.exit(0);
