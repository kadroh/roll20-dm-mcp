export function rollIdentities(key,message){
 return [...new Set([`chat:${key}`,message.messageId&&`message:${message.messageId}`,
 ...Object.values(message.rolls||{}).map(r=>r.rollId&&`roll:${r.rollId}`)].filter(Boolean))];
}
export function acceptRollReceipt(journal,key,message){
 const ids=rollIdentities(key,message);
 journal.rollReceipts??=[];
 if(ids.some(id=>journal.rollReceipts.includes(id)))return false;
 journal.rollReceipts.push(...ids);
 return true;
}
export function rollTimingIssue(message,turnOpenedAt){
 if(!Number.isFinite(message.timestamp))return 'The roll has no verifiable time; please roll again when prompted.';
 if(turnOpenedAt&&message.timestamp<turnOpenedAt)return 'That roll was sent before this turn began. Please roll after your turn prompt.';
 return null;
}
