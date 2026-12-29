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
