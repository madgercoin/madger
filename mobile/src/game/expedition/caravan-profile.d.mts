/** Serialized, versioned caravan data; no independent storage key. */
export type CaravanCheckpoint={revision:1;routeId:'WAY-08';from:'millmere';to:'ossara';seed:number;actions:string[]};
export type CaravanRecord={runId:string;checkpoint:CaravanCheckpoint};
export type CaravanEnvelope={version:1;originDay:number;record:CaravanRecord};
/** The caller has already normalized the non-caravan profile fields. */
export function restoreCaravanFields<T extends {version:1;caravanJourney?:CaravanEnvelope;caravanReceipt?:CaravanEnvelope}>(raw:unknown,normalized:T):T;
