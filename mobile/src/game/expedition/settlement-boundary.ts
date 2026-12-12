import { normalizeHub, type createExpeditionStore, type HubPosition } from './profile';

export type SettlementPlace='burrow'|'latchford'|'reedbank';
type Store=Pick<ReturnType<typeof createExpeditionStore>,'getSnapshot'|'flush'|'saveHubPosition'|'saveLatchfordPosition'|'saveReedbankPosition'>;

/** Freeze the surface before calling this boundary. A successful return means
 * the last exact pose and all preceding quest writes are durable. A missing
 * pose is only used when the viewport never completed mounting. */
export async function confirmSettlementExit(store:Store,place:SettlementPlace,position?:HubPosition):Promise<boolean>{
 const allowed=()=>{const s=store.getSnapshot(),p=s.profile;return s.ready&&!s.error&&!s.saving&&!p.checkpoint&&!p.riverJourney&&!p.world?.journey&&(p.world?.at??'burrow')===place;};
 const expected:HubPosition|undefined=position===undefined?undefined:[...position];
 if(expected&&(expected.length!==3||!expected.every(Number.isFinite)||
   (place==='burrow'&&!normalizeHub({position:expected}).position.every((n,i)=>n===expected[i]))))return false;
 await store.flush();
 if(!allowed())return false;
 if(!expected)return true;
 if(place==='burrow')await store.saveHubPosition(expected);
 else if(place==='latchford')await store.saveLatchfordPosition(expected);
 else await store.saveReedbankPosition(expected);
 await store.flush();
 if(!allowed())return false;
 const world=store.getSnapshot().profile.world;
 const stored=place==='burrow'?world?.hub?.position:world?.settlements?.[place]?.position;
 return Boolean(stored&&expected.length===3&&expected.every((n,i)=>Number.isFinite(n)&&n===stored[i]));
}
