import {it,expect} from 'vitest';
import {configureDefense,applyPacket} from '../scripts/combat-defenses.mjs';
it('resists before consuming temporary HP and rounds down',()=>{
 const target={hp:10};configureDefense(target,'fire','resistant');configureDefense(target,'temp-hp','3');
 expect(applyPacket(target,9,'fire')).toEqual({before:10,after:9,damage:4,absorbed:3});
});
it('keeps unrelated types distinct and supports immunity and vulnerability',()=>{
 const target={hp:20};configureDefense(target,'fire','immune');configureDefense(target,'cold','vulnerable');
 expect(applyPacket(target,5,'fire').damage).toBe(0);expect(applyPacket(target,5,'cold').damage).toBe(10);expect(applyPacket(target,1,'acid').after).toBe(9);
});
