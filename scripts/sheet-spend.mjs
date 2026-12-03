export async function reconcileSpend(intent,read,write){
 const {before,after}=intent;
 if(!Number.isSafeInteger(before)||before<1||after!==before-1)throw Error('Invalid resource spend');
 const current=await read(intent);
 if(current===after)return;
 if(current!==before)throw Error('Sheet resource changed. Inspect the pending spend.');
 await write(intent,after);
 if(await read(intent)!==after)throw Error('Sheet spend did not verify.');
}
