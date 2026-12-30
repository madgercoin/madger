import type {CaravanRecord} from './caravan-profile.mjs';
import type {ExpeditionProfile,StoreSnapshot} from './profile';
export type CaravanTransactions={
 reserve:(runId:string,seed:number)=>Promise<boolean>;
 advance:(expected:CaravanRecord,next:CaravanRecord)=>Promise<'committed'|'retry'|'conflict'>;
 finish:(runId:string)=>Promise<boolean>;
 recover:(expectedSnapshot:StoreSnapshot)=>Promise<boolean>;
 dispose:()=>void;
};
export function createCaravanTransactions(getSnapshot:()=>StoreSnapshot,persistProfile:(expected:ExpeditionProfile,next:ExpeditionProfile)=>Promise<boolean>):CaravanTransactions;
