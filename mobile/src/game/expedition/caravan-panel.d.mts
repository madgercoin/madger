import type {CaravanPanelController,CaravanPanelSnapshot} from './caravan-board-view';
import type {createExpeditionStore,StoreSnapshot} from './profile';
type SessionSnapshot=Pick<CaravanPanelSnapshot,'phase'|'runId'|'board'>;
type Session={
 getSnapshot:()=>SessionSnapshot;
 choose:(token:SessionSnapshot,action:string)=>Promise<boolean>;
 retry:(token:SessionSnapshot)=>Promise<boolean>;
 close:()=>void;
};
export type OwnedCaravanPanel=CaravanPanelController&{dispose:()=>void};
export function createCaravanPanel(session:Session,settle:(runId:string)=>Promise<boolean>):OwnedCaravanPanel|null;
export function openOwnedCaravanPanel(store:Pick<ReturnType<typeof createExpeditionStore>,'getSnapshot'|'caravan'>):OwnedCaravanPanel|null;

export function recoverOwnedCaravanPanel(store:Pick<ReturnType<typeof createExpeditionStore>,'getSnapshot'|'caravan'>,expected:StoreSnapshot):Promise<boolean>;

export type CaravanHostStatus={kind:'blocked'|'saving'|'recover'|'journal'|'settled';runId:string|null};
export function caravanSurfaceRequired(s:StoreSnapshot):boolean;
export function caravanHostStatus(s:StoreSnapshot):CaravanHostStatus;
export function caravanExitDisposition(s:StoreSnapshot,runId:string):'checkpoint'|'terminal'|null;

export function exitOwnedCaravanPanel(store:Pick<ReturnType<typeof createExpeditionStore>,'getSnapshot'|'caravan'>,panel:OwnedCaravanPanel,token:CaravanPanelSnapshot,onExit:(saved:StoreSnapshot,runId:string)=>boolean):boolean;

export type CaravanEncounterLease={readonly runId:string;readonly seed:number;readonly stage:number;readonly supplies:{readonly water:readonly number[];readonly feed:number;readonly cargo:number;readonly load:number;readonly capacity:number};readonly localAction:Readonly<{prop:'harness'|'well'|'shelter'|'ledger';id:string;label:string}>|null;isCurrent:()=>boolean;chooseLocalAction:(propId:string,actionId:string)=>Promise<boolean>};
export function caravanEncounterLease(store:Pick<ReturnType<typeof createExpeditionStore>,'getSnapshot'|'caravan'>,panel:OwnedCaravanPanel,token:CaravanPanelSnapshot):CaravanEncounterLease|null;
