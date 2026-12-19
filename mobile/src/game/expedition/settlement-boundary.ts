import { millmereEligible, millmerePositionAllowed, normalizeHub, type createExpeditionStore, type HubPosition } from './profile';

export type SettlementPlace='burrow'|'latchford'|'reedbank'|'millmere';
type Store=Pick<ReturnType<typeof createExpeditionStore>,'getSnapshot'|'flush'|'saveHubPosition'|'saveLatchfordPosition'|'saveReedbankPosition'|'saveMillmerePosition'>;

/** Freeze the surface before calling this boundary. A successful return means
 * the last exact pose and all preceding quest writes are durable. A missing
 * pose is only used when the viewport never completed mounting. */
export async function confirmSettlementExit(store:Store,place:SettlementPlace,position?:HubPosition,isCurrent:()=>boolean=()=>true):Promise<boolean>{
 // A retired viewport may drain a submitted write, but must never start
 // another pose write after waiting for the preceding queue.
 const allowed=()=>{if(!isCurrent())return false;const s=store.getSnapshot(),p=s.profile;return s.ready&&!s.error&&!s.saving&&!p.checkpoint&&!p.riverJourney&&!p.world?.journey&&(p.world?.at??'burrow')===place&&(place!=='millmere'||millmereEligible(p));};
 const expected:HubPosition|undefined=position===undefined?undefined:[...position];
 if(expected&&(expected.length!==3||!expected.every(Number.isFinite)||
   (place==='burrow'&&!normalizeHub({position:expected}).position.every((n,i)=>n===expected[i]))||
   (place==='millmere'&&!millmerePositionAllowed(expected))))return false;
 await store.flush();
 if(!allowed())return false;
 if(!expected)return true;
 const written=await (place==='burrow'?store.saveHubPosition(expected):
  place==='latchford'?store.saveLatchfordPosition(expected):
  place==='reedbank'?store.saveReedbankPosition(expected):store.saveMillmerePosition(expected));
 await store.flush();
 if(!written||!allowed())return false;
 const world=store.getSnapshot().profile.world;
 const stored=place==='burrow'?world?.hub?.position:world?.settlements?.[place]?.position;
 return Boolean(stored&&expected.length===3&&expected.every((n,i)=>Number.isFinite(n)&&n===stored[i]));
}
