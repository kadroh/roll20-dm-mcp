import {execFile} from 'node:child_process';
import {fileURLToPath} from 'node:url';
let pending=Promise.resolve();
export function checkPlayerReadiness(input){
 const next=pending.then(()=>runCheck(input));pending=next.catch(()=>{});return next;
}
function runCheck(input){
 return new Promise((resolve,reject)=>{
  const child=execFile(process.execPath,['--import','tsx',fileURLToPath(new URL('./check-player-readiness.ts',import.meta.url)),'--stdin'],{cwd:fileURLToPath(new URL('../',import.meta.url)),windowsHide:true,timeout:45000,maxBuffer:64000},(error,stdout)=>{
   try{const report=JSON.parse(stdout.trim().split('\n').at(-1));if(error||!report.ok)throw Error(report.summary);resolve(report);}catch{reject(Error('Player setup check could not complete; play remains paused.'));}
  });child.stdin.on('error',()=>reject(Error('Player setup check input closed')));child.stdin.end(JSON.stringify(input));
 });
}
