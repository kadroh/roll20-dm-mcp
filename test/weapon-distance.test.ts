import {it,expect} from 'vitest';
import {weaponDistance} from '../scripts/weapon-distance.mjs';
it('uses sheet distances and resolves standard, enhanced and thrown weapons automatically',()=>{
 const distance=(name:string,x:number,card='')=>weaponDistance(name,card,{x:0,y:0},{x,y:0});
 expect(distance('Longbow +1',12)).toEqual({reach:150,longRange:600});
 expect(distance('Glaive',2).reach).toBe(10);
 expect(distance('Javelin',1)).toEqual({reach:5});
 expect(distance('Javelin',6).longRange).toBe(120);
 expect(distance('Custom',2,'<b>Reach</b> 15 ft')).toEqual({reach:15});
 expect(distance('Custom',2)).toBeNull();
});
