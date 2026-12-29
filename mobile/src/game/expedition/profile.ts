import { TRACK_LENGTH, bonusDeckAt, BONUS_LEDGE_HEIGHT, overgrownPathWidth, clamp, freshExpedition, freshOvergrownExpedition, OVERGROWN_ROUTES, MAJOR_FORKS, SUB_FORKS, CHAMBERS, HERO_SHARD_TARGET, LEGACY_HERO_SHARD_TARGET, type Expedition, type Mode, type Upgrade } from './core';
import { sanitizeCompanions, type CompanionId } from './companions';
import { buildExpeditionCourse, parseTransitBoard, sameTransitBoard, transitBoardForJourney, transitBoardMatchesJourney, type TransitBoard } from './transit-boards';
import {restoreCaravanFields, type CaravanEnvelope} from './caravan-profile.mjs';
import {createCaravanTransactions} from './caravan-transactions.mjs';
import { beginRiverJourney, restoreRiverJourney, checkpointRiverJourney, settleRiverJourney, normalizeRiverArrival, riverWorldEligible, type RiverJourney, type RiverArrival } from './river-journey';
export const EXPEDITION_KEY = 'madger-expedition-3d-v1';
export type ExpeditionResult = {id:string; score:number; coins:number; gems:number; secrets:string[]; distance:number; won:boolean; hits:number; date:string};
export type MetaUpgrade='armor'|'magnet'|'fortune';
export type ExpeditionProfile = {version:1; best:number; runs:number; gems:number; coins:number; heroShards:Record<CompanionId,number>; heroUnlocks:Record<CompanionId,boolean>; upgrades:Record<MetaUpgrade,number>; discoveries:string[]; history:ExpeditionResult[]; completedIds:string[]; checkpoint:Expedition|null; settings:{sound:boolean;calm:boolean;music:boolean};world?:WorldProgress;riverJourney?:RiverJourney;riverArrival?:RiverArrival;caravanJourney?:CaravanEnvelope;caravanReceipt?:CaravanEnvelope;};
export type StorageAdapter = {getItem:(key:string)=>Promise<string|null>;setItem:(key:string,value:string)=>Promise<void>};
const int=(value:unknown,max=100000000)=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0?Math.min(value,max):0;
const finite=(value:unknown,lo:number,hi:number,fallback=0)=>typeof value==='number'&&Number.isFinite(value)?clamp(value,lo,hi):fallback;
const discoveries=(value:unknown)=>[...new Set((Array.isArray(value)?value:[]).filter((s):s is string=>['hollow','grotto','workshop','sealed-vault','finish-vault',...OVERGROWN_ROUTES,...CHAMBERS.map(c=>c.id)].includes(s)))];
export const emptyExpeditionProfile=():ExpeditionProfile=>({version:1,best:0,runs:0,gems:0,coins:0,heroShards:{snow:0,gorilla:0,bot:0},heroUnlocks:{snow:false,gorilla:false,bot:false},upgrades:{armor:0,magnet:0,fortune:0},discoveries:[],history:[],completedIds:[],checkpoint:null,settings:{sound:true,calm:false,music:true}});
export const upgradeCost=(id:MetaUpgrade,level:number)=>({armor:18,magnet:22,fortune:28}[id])*(level+1);
function supportedTransitState(p:Partial<Expedition>){
  // WAY04's versioned layout accepts only its original uint32 seed. Reject
  // corrupt large seeds before freshOvergrownExpedition can truncate them.
  // Historical untagged and WAY02 seed handling stays unchanged.
  if(p.transitBoard?.id==='way04-canal-service-road'&&(!Number.isSafeInteger(p.seed)||Number(p.seed)<0||Number(p.seed)>0xffffffff))return false;
  return p.transitBoard===undefined||Boolean(parseTransitBoard(p.transitBoard)&&p.board==='overgrown'&&p.courseRevision===2&&p.route==='main'&&p.forkStage===0&&p.routeStart===0&&p.routeEnd===0&&p.routeSide===0&&p.majorPath===undefined&&p.subPath===undefined&&p.chamber===undefined&&p.mode!=='fork'&&p.mode!=='chamber');
}
// Share the cheap mandatory restore checks with live writes. A successful
// receipt must not acknowledge a sample that the cold loader immediately drops.
// Keep course reconstruction and historical normalization in the loader.
function roadSampleCanRecover(p:Partial<Expedition>){
  const overgrown=p.board==='overgrown';
  return Number.isFinite(p.distance)&&Number(p.distance)>=0&&Number(p.distance)<1080&&!p.finished&&
    ['countdown','running','paused','upgrade',...(overgrown?['fork','chamber']:[])].includes(p.mode??'')&&
    typeof p.lane==='number'&&[-1,0,1].includes(p.lane)&&
    (overgrown?['main',...OVERGROWN_ROUTES]:['main','hollow','grotto']).includes(p.route??'')&&
    typeof p.hp==='number'&&Number.isSafeInteger(p.hp)&&p.hp>=1&&p.hp<=3;
}
// Use the same normalized topology for cold recovery and live receipts.
function recoverableRoadTopology(p:Partial<Expedition>){
  const overgrown=p.board==='overgrown',transit=p.transitBoard!==undefined;
  const s={route:p.route,distance:finite(p.distance,0,1079.99),
    routeStart:finite(p.routeStart,0,1080),routeEnd:finite(p.routeEnd,0,1080),
    routeSide:p.routeSide===-1?-1:p.routeSide===1?1:0};
  if(!overgrown&&s.route!=='main') {
    const gate=s.route==='hollow'?180:780;
    if(s.routeStart!==gate||s.routeEnd!==gate+90||s.distance<gate-1||s.distance>=gate+90||s.routeSide===0)return null;
  }
  if(!overgrown)return {stage:0,major:undefined,sub:undefined};
  const stage=int(p.forkStage,2);
  if(!transit&&stage===0&&s.distance>=141)return null;
  if(stage===1&&s.distance<139)return null;
  if(stage===2&&s.distance<454)return null;
  const major=MAJOR_FORKS.find(o=>o.id===p.majorPath);
  const subs=major?SUB_FORKS[major.id as 'rootway'|'ridge'|'deep']:[];
  const sub=subs.find(o=>o.id===p.subPath);
  if(stage>=1 && p.mode!=='fork' && !major)return null;
  if(stage===2 && p.mode!=='fork' && !sub)return null;
  if(stage===0&&s.route!=='main')return null;
  if(stage===1&&s.route!=='main'&&(!major||s.route!==major.id||s.routeStart!==140||s.routeEnd!==450||s.routeSide!==major.side))return null;
  if(stage===2&&s.route!=='main'&&(!sub||s.route!==sub.id||s.routeStart!==455||s.routeEnd!==900||s.routeSide!==sub.side))return null;
  return {stage,major,sub};
}
// Live reward samples must not poison the stored wallet, results, or secrets.
// The historical loader may normalize older records; new receipts should never
// acknowledge malformed rewards that would be changed or lost on cold load.
function roadRewardsCanRecover(p:Partial<Expedition>){
  const count=(value:unknown,max:number)=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0&&value<=max;
  if(!count(p.score,100000000)||!count(p.coins,5000)||!count(p.gems,1000)||!count(p.hits,1000)||
    !Array.isArray(p.secrets)||discoveries(p.secrets).length!==new Set(p.secrets).size)return false;
  if(p.heroShards!==undefined&&(!p.heroShards||typeof p.heroShards!=='object'||
    !(['snow','gorilla','bot'] as const).every(id=>count(p.heroShards?.[id],100))))return false;
  if(p.heroUnlocked!==undefined&&(!p.heroUnlocked||typeof p.heroUnlocked!=='object'||
    !(['snow','gorilla','bot'] as const).every(id=>typeof p.heroUnlocked?.[id]==='boolean')))return false;
  return true;
}
function liveRoadSampleCanRecover(p:Partial<Expedition>){
  return roadSampleCanRecover(p)&&roadRewardsCanRecover(p)&&recoverableRoadTopology(p)!==null&&
    // Chamber decisions are rare, and depend on the actual seeded door and
    // collected IDs. Reuse the complete loader only for this boundary.
    (p.mode!=='chamber'||sanitizeExpedition(p)!==null);
}
export function sanitizeExpedition(input:unknown):Expedition|null {
  if(!input||typeof input!=='object')return null;
  const p=input as Partial<Expedition>;
  if(p.version!==1||typeof p.id!=='string'||!p.id||p.id.length>100||!Number.isSafeInteger(p.seed)||Number(p.seed)<0||!roadSampleCanRecover(p))return null;
  const overgrown=p.board==='overgrown';
  const transit=p.transitBoard===undefined?undefined:parseTransitBoard(p.transitBoard);
  if(!supportedTransitState(p))return null;
  const topology=recoverableRoadTopology(p);if(!topology)return null;
  const s=overgrown?freshOvergrownExpedition(Number(p.seed),p.id):freshExpedition(Number(p.seed),p.id);
  const revision=p.courseRevision===2?2:1;
  if(transit)s.transitBoard=transit;
  const course=buildExpeditionCourse({...s,courseRevision:revision}),ids=new Set(course.map(i=>i.id));
  Object.assign(s,{
    tick:int(p.tick,200000),time:finite(p.time,0,2000),distance:finite(p.distance,0,1079.99),
    countdown:finite(p.countdown,0,2.4),lane:p.lane,x:finite(p.x,
      -(2.19+(overgrown?Math.max(0,overgrownPathWidth(p.route!,Number(p.distance))-1)*4.3:0)),
      2.19+(overgrown?Math.max(0,overgrownPathWidth(p.route!,Number(p.distance))-1)*4.3:0)),vx:finite(p.vx,-20,20),
    y:finite(p.y,0,4),vy:finite(p.vy,-30,10),slide:finite(p.slide,0,1.10),slideAge:finite(p.slideAge,0,3),slideCooldown:finite(p.slideCooldown,0,1.2),jumpBuffer:0,
    speed:finite(p.speed,5,overgrown&&revision===2?17:16,9.8),hp:int(p.hp,3),lives:int(p.lives,2),shields:int(p.shields,2),shieldTime:finite(p.shieldTime,0,overgrown?90:22),
    magnet:finite(p.magnet,0,18),burst:finite(p.burst,0,3.6),energy:finite(p.energy,0,100),immune:finite(p.immune,0,3),mud:finite(p.mud,0,2.5),
    score:int(p.score),coins:int(p.coins,5000),gems:int(p.gems,1000),combo:int(p.combo,5000),bestCombo:int(p.bestCombo,5000),hits:int(p.hits,1000),nearMisses:int(p.nearMisses,1000),keys:int(p.keys,2),
    route:p.route,routeStart:finite(p.routeStart,0,1080),routeEnd:finite(p.routeEnd,0,1080),routeSide:p.routeSide===-1?-1:p.routeSide===1?1:0,
    secrets:discoveries(p.secrets),upgrade:['magnet','armor','fortune'].includes(p.upgrade??'')?p.upgrade as Upgrade:null,
    used:[...new Set((Array.isArray(p.used)?p.used:[]).filter(id=>ids.has(id)))],eventId:int(p.eventId,1000000),
    lastHurt:finite(p.lastHurt,-10,2000,-10),lastGood:finite(p.lastGood,-10,2000,-10),lastFoot:int(p.lastFoot,1000),zone:int(p.zone,2),
    companions:sanitizeCompanions(p.companions,ids,finite(p.time,0,2000)),
    resumeMode:p.mode==='countdown'||p.resumeMode==='countdown'?'countdown':'running',mode:p.mode==='upgrade'?'upgrade':p.mode==='fork'?'fork':'paused',
  });
  // Keep deliberate jump attribution on legacy roads too. Old records with
  // no timestamp retain their shape and cannot earn a jump from height alone.
  if(overgrown||p.lastJumpAt!==undefined)s.lastJumpAt=typeof p.lastJumpAt==='number'&&Number.isFinite(p.lastJumpAt)&&p.lastJumpAt>=0&&p.lastJumpAt<=s.time?p.lastJumpAt:-100;
  if(overgrown){
    const {stage,major,sub}=topology;
    s.board='overgrown';s.courseRevision=revision;s.forkStage=stage;s.majorPath=major?.id;s.subPath=sub?.id;
    s.heroShards={snow:int(p.heroShards?.snow,100),gorilla:int(p.heroShards?.gorilla,100),bot:int(p.heroShards?.bot,100)};
    s.baseShards={snow:int(p.baseShards?.snow,10000),gorilla:int(p.baseShards?.gorilla,10000),bot:int(p.baseShards?.bot,10000)};
    s.heroUnlocked={snow:false,gorilla:false,bot:false};
    for(const id of ['snow','gorilla','bot'] as const){
      const count=s.heroShards[id]+s.baseShards[id];
      s.heroUnlocked[id]=count>=(revision===1?LEGACY_HERO_SHARD_TARGET:HERO_SHARD_TARGET)||
        (p.heroUnlocked?.[id]===true&&s.baseShards[id]>=LEGACY_HERO_SHARD_TARGET);
    }
    s.heroCharge=finite(p.heroCharge,0,100);s.metaFortune=int(p.metaFortune,3);
    s.metaArmor=int(p.metaArmor,3);s.metaMagnet=int(p.metaMagnet,3);
    if(p.mode==='fork')s.mode='fork';
    if(p.mode==='chamber'){
      const chamber=CHAMBERS.find(c=>c.id===p.chamber&&c.route===s.route);
      const door=course.find(i=>i.kind==='chamber-door'&&i.route===s.route&&i.d===chamber?.d);
      if(!chamber||!door||Math.abs(s.distance-chamber.d)>1.5||!s.used.includes(door.id)||s.secrets.includes(chamber.id)||stage!==2)return null;
      s.chamber=chamber.id;s.mode='chamber';
    }
  }
  s.groundHeight=bonusDeckAt(s,course)&&Math.abs(s.y-BONUS_LEDGE_HEIGHT)<.01&&s.vy<=0?BONUS_LEDGE_HEIGHT:0;
  // Older grounded checkpoints may still carry the preceding jump's time.
  if(s.lastJumpAt!==undefined&&s.vy===0&&s.y<=s.groundHeight)s.lastJumpAt=-100;
  return s;
}
export function normalizeProfile(input:unknown):ExpeditionProfile {
  const d=emptyExpeditionProfile();if(!input||typeof input!=='object')return d;
  const p=input as Partial<ExpeditionProfile>;if(p.version!==1)return d;
  const history=(Array.isArray(p.history)?p.history:[]).flatMap((v:unknown)=>{
    if(!v||typeof v!=='object')return [];
    const r=v as Partial<ExpeditionResult>;
    if(typeof r.id!=='string'||!r.id||r.id.length>100||typeof r.date!=='string'||!Number.isFinite(Date.parse(r.date)))return [];
    return [{id:r.id,score:int(r.score),coins:int(r.coins,5000),gems:int(r.gems,1000),secrets:discoveries(r.secrets),distance:finite(r.distance,0,1080),won:r.won===true,hits:int(r.hits,1000),date:r.date}];
  }).slice(0,40);
  const seen=new Set<string>();
  d.history=history.filter(r=>!seen.has(r.id)&&!!seen.add(r.id));
  d.best=Math.max(int(p.best),...d.history.map(r=>r.score),0);d.runs=int(p.runs);d.gems=int(p.gems);d.coins=int(p.coins,1000000);
  for(const id of ['snow','gorilla','bot'] as const){
    d.heroShards[id]=int(p.heroShards?.[id],10000);
    d.heroUnlocks[id]=d.heroShards[id]>=HERO_SHARD_TARGET||
      (d.heroShards[id]>=LEGACY_HERO_SHARD_TARGET&&(p.heroUnlocks===undefined||p.heroUnlocks?.[id]===true));
  }
  for(const id of ['armor','magnet','fortune'] as const)d.upgrades[id]=int(p.upgrades?.[id],3);
  d.discoveries=discoveries(p.discoveries);
  d.completedIds=[...new Set([...(Array.isArray(p.completedIds)?p.completedIds:[]).filter((v):v is string=>typeof v==='string'&&v.length>0&&v.length<=100),...seen])].slice(-512);
  d.checkpoint=sanitizeExpedition(p.checkpoint);if(d.checkpoint&&d.completedIds.includes(d.checkpoint.id))d.checkpoint=null;
  if(p.world!==undefined)d.world=normalizeWorld(p.world,d.checkpoint?.id,d.checkpoint?.transitBoard);
  // A tagged transit checkpoint cannot become an unbound free expedition if
  // its paired journey is absent, damaged, or describes another board.
  if(d.checkpoint?.transitBoard&&(!d.world?.journey||!sameTransitBoard(d.checkpoint.transitBoard,d.world.journey.transitBoard)))d.checkpoint=null;
  // Historical untagged road journeys must also restore as an atomic pair.
  // An invalid recorded intent cannot silently turn its checkpoint into a free run.
  if(p.world?.journey!=null&&d.checkpoint&&(!d.world?.journey||!sameTransitBoard(d.checkpoint.transitBoard,d.world.journey.transitBoard)))d.checkpoint=null;
  // A malformed competing road record must not become a river departure.
  if(!p.checkpoint&&!p.world?.journey){const river=restoreRiverJourney(d,p.riverJourney);if(river)d.riverJourney=river;}
  const arrival=normalizeRiverArrival(d,p.riverArrival);if(arrival)d.riverArrival=arrival;
  d.settings={sound:p.settings?.sound!==false,calm:p.settings?.calm===true,music:p.settings?.music!==false};
  return restoreCaravanFields(input,d);
}
// An active checkpoint owns the run, deterministic course and timeline.
// Equal ticks remain valid for pause, resume and other actions between steps.
// Road physics never moves backwards, even across modal and lifecycle boundaries.
// Older overgrown saves without a revision use the established revision 1.
function roadTickIsCurrent(run:Expedition,checkpoint:Expedition|null){
  // Live samples must retain the exact identity produced by freshExpedition.
  // Keep historical restore normalization; do not write a seed that would be
  // truncated or an identity that would disappear on cold recovery.
  return run.version===1&&typeof run.id==='string'&&run.id.length>0&&run.id.length<=100&&
    Number.isSafeInteger(run.seed)&&run.seed>=0&&run.seed<=0xffffffff&&
    Number.isSafeInteger(run.tick)&&run.tick>=0&&
    (!checkpoint||(checkpoint.id===run.id&&checkpoint.seed===run.seed&&
      checkpoint.board===run.board&&(checkpoint.courseRevision??1)===(run.courseRevision??1)&&
      run.tick>=checkpoint.tick&&run.distance>=checkpoint.distance));
}
export function bankExpedition(profile:ExpeditionProfile,run:Expedition,date=new Date().toISOString()):ExpeditionProfile {
  if(profile.caravanJourney||profile.riverJourney||!run.finished||!['won','lost'].includes(run.mode)||profile.completedIds.includes(run.id)||!supportedTransitState(run))return profile;
  if(!roadTickIsCurrent(run,profile.checkpoint)||!roadRewardsCanRecover(run)||
    !Number.isFinite(run.distance)||run.distance<0||run.distance>1080||typeof date!=='string'||!Number.isFinite(Date.parse(date)))return profile;
  const journey=profile.world?.journey;
  // The road simulation clamps a successful finish to TRACK_LENGTH. A
  // terminal callback before that endpoint must not bank an arrival or days.
  if(journey&&run.mode==='won'&&run.distance!==TRACK_LENGTH)return profile;
  // Legacy untagged journeys still own their run and deterministic seed.
  if(journey&&(journey.runId!==run.id||(profile.checkpoint&&profile.checkpoint.seed!==run.seed)))return profile;
  if((run.transitBoard!==undefined||journey?.transitBoard!==undefined)&&(!journey||journey.runId!==run.id||!transitBoardMatchesJourney(run.transitBoard,journey)||!sameTransitBoard(journey.transitBoard,run.transitBoard)))return profile;
  const result:ExpeditionResult={id:run.id,score:run.score,coins:run.coins,gems:run.gems,secrets:[...run.secrets],distance:run.distance,won:run.mode==='won',hits:run.hits,date};
  const world=profile.world?finishJourney(profile.world,run.id,run.mode==='won',run.transitBoard):undefined;
  return {...profile,...(world?{world}:{}),best:Math.max(profile.best,run.score),runs:profile.runs+1,gems:profile.gems+run.gems,
    coins:profile.coins+(run.board==='overgrown'?run.coins:0),
    heroShards:{snow:profile.heroShards.snow+(run.heroShards?.snow??0),gorilla:profile.heroShards.gorilla+(run.heroShards?.gorilla??0),bot:profile.heroShards.bot+(run.heroShards?.bot??0)},
    heroUnlocks:{snow:profile.heroUnlocks.snow||run.heroUnlocked?.snow===true,gorilla:profile.heroUnlocks.gorilla||run.heroUnlocked?.gorilla===true,bot:profile.heroUnlocks.bot||run.heroUnlocked?.bot===true},
    discoveries:discoveries([...profile.discoveries,...run.secrets]),history:[result,...profile.history].slice(0,40),
    completedIds:[...profile.completedIds,run.id].slice(-512),checkpoint:profile.checkpoint?.id===run.id?null:profile.checkpoint};
}
// In-memory ownership of the exact uncertain caravan write, not a persisted unlock.
export type StoreSnapshot={profile:ExpeditionProfile;ready:boolean;saving:boolean;error:string|null;caravanWritePending?:true};
/** Serialized writes prevent a delayed checkpoint from resurrecting a finished run. */
export function createExpeditionStore(storage:StorageAdapter) {
  let snapshot:StoreSnapshot={profile:emptyExpeditionProfile(),ready:false,saving:false,error:null};
  let queue=Promise.resolve(),loadPromise:Promise<void>|null=null,pending=0,disposed=false,gateDeparture=false,caravanWriting=false;
  // The most recent exact payload owns its durable acknowledgement. Identical
  // road and river lifecycle callbacks can join it without another native write.
  let lastWrite:{payload:string;acknowledged:boolean;completion:Promise<void>}|null=null;
  const listeners=new Set<()=>void>();
  // View subscribers are not part of the durable storage transaction. In
  // particular an exception from the completion notification must not reject
  // the serialized queue and prevent every later checkpoint from being written.
  const reportedListeners=new WeakSet<()=>void>();
  const emit=()=>{
    if(disposed)return;
    for(const listener of listeners){
      try{listener();}
      catch(error){
        if(reportedListeners.has(listener))continue;
        reportedListeners.add(listener);
        try{console.error('Expedition store subscriber failed',error);}catch{/* Diagnostics cannot own the write queue. */}
      }
    }
  };
  const load=()=>{
    if(loadPromise)return loadPromise;
    // A mounted store owns live progress, including pending or failed writes.
    // Only a fresh store or an unsuccessful initial read may load from disk.
    if(snapshot.ready)return Promise.resolve();
    lastWrite=null;
    // Publish ownership before invoking even a synchronous or reentrant adapter.
    loadPromise=Promise.resolve().then(async()=>{
      try{const text=await storage.getItem(EXPEDITION_KEY);
        // Only an explicit missing key permits a fresh profile. An empty or
        // non-string storage result must not authorize overwriting a record.
        if(text!==null&&typeof text!=='string')throw Error('Invalid saved record transfer');
        const parsed=text===null?null:JSON.parse(text);
        if(text!==null&&(!parsed||typeof parsed!=='object'||Array.isArray(parsed)||parsed.version!==1))throw Error('Unsupported saved record');
        snapshot={profile:normalizeProfile(parsed),ready:true,saving:false,error:null};
      }catch{snapshot={...snapshot,ready:false,error:'Saved expedition could not be loaded. Retry; your existing record has not been overwritten.'};}
      finally{loadPromise=null;emit();}
    });return loadPromise;
  };
  const persist=(onWritten?:()=>void)=>{
    if(!snapshot.ready)return Promise.resolve();
    const payload=JSON.stringify(snapshot.profile);pending++;snapshot={...snapshot,saving:true};
    // Register this exact write before notifying synchronous subscribers.
    // A subscriber may immediately flush or enqueue a newer profile.
    const receipt={payload,acknowledged:false,completion:Promise.resolve()};
    const write=queue=queue.then(async()=>{
      try{await storage.setItem(EXPEDITION_KEY,payload);receipt.acknowledged=true;onWritten?.();snapshot={...snapshot,error:null};}
      catch{snapshot={...snapshot,error:'Progress is in memory only. Retry saving before closing the game.'};}
      finally{pending--;snapshot={...snapshot,saving:pending>0};emit();}
    });
    receipt.completion=write;lastWrite=receipt;
    emit();
    return write;
  };
  // Exact full-profile receipts cover movement, visited rooms and quest state.
  // A cold-loaded pose gets a fresh receipt; stationary live samples reuse it.
  const persistPosition=(profile:ExpeditionProfile)=>{
    const previous=lastWrite;
    if(!snapshot.error&&previous?.payload===JSON.stringify(profile))return previous.completion.then(()=>previous.acknowledged);
    let written=false;
    snapshot={...snapshot,profile};
    return persist(()=>{written=true;}).then(()=>written);
  };
  // The caravan uses this same queue. Publish the write lock before emit(),
  // including terminal writes that remove the active journey field. Failed
  // terminal acknowledgements retain ownership until the exact retry succeeds.
  const caravanOwnsProfile=()=>Boolean(caravanWriting||snapshot.profile.caravanJourney||snapshot.caravanWritePending);
  const caravan=createCaravanTransactions(()=>snapshot,(expected,next)=>{
    if(disposed||caravanWriting||!snapshot.ready||snapshot.saving||snapshot.profile!==expected||
       (snapshot.error&&!snapshot.caravanWritePending))return Promise.resolve(false);
    const before=snapshot;
    caravanWriting=true;gateDeparture=false;
    // A historical terminal receipt can coexist with later failed ordinary
    // writes. Only the actual caravan transaction owns its ACK recovery.
    snapshot={...snapshot,caravanWritePending:true};
    try{return persistPosition(next).then(ok=>{
      if(ok){const {caravanWritePending:acknowledged,...rest}=snapshot;void acknowledged;snapshot=rest;}
      return ok;
    }).finally(()=>{caravanWriting=false;emit();});}
    catch(error){snapshot=before;caravanWriting=false;throw error;}
  });
  return {
    caravan,
    init:load,subscribe:(listener:()=>void)=>{listeners.add(listener);return()=>listeners.delete(listener);},getSnapshot:()=>snapshot,
    checkpoint:(run:Expedition)=>{if(caravanOwnsProfile()||!snapshot.ready||snapshot.profile.riverJourney||run.finished||snapshot.profile.completedIds.includes(run.id)||run.mode==='ready'||!supportedTransitState(run)||!liveRoadSampleCanRecover(run))return Promise.resolve(false);
      if(!roadTickIsCurrent(run,snapshot.profile.checkpoint))return Promise.resolve(false);
      const journey=snapshot.profile.world?.journey;
      if(journey&&(journey.runId!==run.id||(snapshot.profile.checkpoint&&snapshot.profile.checkpoint.seed!==run.seed)))return Promise.resolve(false);
      if((run.transitBoard!==undefined||journey?.transitBoard!==undefined)&&(!journey||journey.runId!==run.id||!transitBoardMatchesJourney(run.transitBoard,journey)||!sameTransitBoard(journey.transitBoard,run.transitBoard)))return Promise.resolve(false);
      const copy=JSON.parse(JSON.stringify(run)) as Expedition;
      const profile={...snapshot.profile,checkpoint:copy},previous=lastWrite;
      // Duplicate lifecycle samples share only the exact full-profile receipt.
      if(!snapshot.error&&previous?.payload===JSON.stringify(profile))return previous.completion.then(()=>previous.acknowledged);
      let written=false;
      snapshot={...snapshot,profile};
      return persist(()=>{written=true;}).then(()=>written);
    },
    finishGuidedPassage:(result:GuidedPassageResult):Promise<boolean>=>{
      const p=snapshot.profile;
      if(disposed||caravanOwnsProfile()||!snapshot.ready||snapshot.saving||snapshot.error||!p.world||
         p.world.journey||p.checkpoint||p.riverJourney)return Promise.resolve(false);
      const world=completeGuidedPassage(p.world,result);
      if(!world)return Promise.resolve(false);
      gateDeparture=false;
      // Publish before subscribers run, then await this exact write. The
      // existing retry queue retains a failed arrival without charging again.
      return persistPosition({...p,world});
    },
    // Separate river transaction; never route this through the road board.
    departRiver:(runId:string,seed:number)=>{
      const p=snapshot.profile;
      if(caravanOwnsProfile()||!snapshot.ready||snapshot.error||snapshot.saving||p.riverJourney)return false;
      const journey=beginRiverJourney(p,runId,seed);if(!journey)return false;
      gateDeparture=false;
      snapshot={...snapshot,profile:{...p,riverJourney:journey}};void persist();return true;
    },
    saveRiverCheckpoint:(runId:string,state:unknown)=>{
      const p=snapshot.profile;
      if(caravanOwnsProfile()||!snapshot.ready||!p.riverJourney)return Promise.resolve(false);
      const journey=checkpointRiverJourney(p,p.riverJourney,runId,state);
      if(!journey)return Promise.resolve(false);
      const profile={...p,riverJourney:journey};
      const previous=lastWrite;
      // Compare the whole serialized profile, not just tick or river mode.
      // A failed write must still be retried; an in-flight duplicate must wait
      // for that exact receipt, not infer success from a later queue write.
      if(!snapshot.error&&previous?.payload===JSON.stringify(profile))return previous.completion.then(()=>previous.acknowledged);
      let written=false;
      snapshot={...snapshot,profile};
      return persist(()=>{written=true;}).then(()=>written);
    },
    // Only a terminal checkpoint already bound to this store can settle.
    // One serialized profile write removes intent and records the outcome.
    finishRiver:(runId:string)=>{
      const p=snapshot.profile;
      // The terminal checkpoint must be durable before it can grant arrival.
      if(caravanOwnsProfile()||!snapshot.ready||snapshot.error||snapshot.saving||!p.riverJourney)return Promise.resolve(false);
      const result=settleRiverJourney(p,p.riverJourney,runId);if(!result)return Promise.resolve(false);
      const {riverJourney:completed,...profile}=result.profile;
      void completed;
      let written=false;
      snapshot={...snapshot,profile:{...profile,...(result.report?{riverArrival:{runId,report:result.report}}:{})}};
      return persist(()=>{written=true;}).then(()=>written);
    },
    cancelGateDeparture:()=>{gateDeparture=false;},
    depart:(run:Expedition,routeId:RouteId)=>{if(caravanOwnsProfile()||!snapshot.ready||snapshot.error||snapshot.saving||run.finished||run.mode!=='countdown'||snapshot.profile.riverJourney||snapshot.profile.checkpoint||snapshot.profile.completedIds.includes(run.id)||!supportedTransitState(run)||!liveRoadSampleCanRecover(run))return false;
      if(!roadTickIsCurrent(run,null))return false;
      const origin=snapshot.profile.world??freshWorld();
      if(origin.at==='burrow'&&(!gateDeparture||!nearHubStation('gate',normalizeHub(origin.hub).position)))return false;
      const route=routeById(routeId),to=route?destination(origin.at,route):null;
      if(!to||!sameTransitBoard(run.transitBoard,transitBoardForJourney(routeId,origin.at,to)))return false;
      const world=beginJourney(origin,routeId,run.id,run.transitBoard);if(!world)return false;
      gateDeparture=false;
      const copy=JSON.parse(JSON.stringify(run)) as Expedition;
      // The travel intent and run checkpoint must survive or fail together.
      snapshot={...snapshot,profile:{...snapshot.profile,world,checkpoint:copy}};void persist();return true;},
    saveHubPosition:(position:HubPosition)=>{
      const p=snapshot.profile,world=p.world??freshWorld();
      if(caravanOwnsProfile()||!snapshot.ready||snapshot.error||p.riverJourney||p.checkpoint||world.at!=='burrow'||world.journey||!hubPositionAllowed(position))return Promise.resolve(false);
      const local=normalizeHub(world.hub),hub=normalizeHub({...local,position});
      if(!nearHubStation('gate',hub.position))gateDeparture=false;
      return persistPosition({...p,world:{...world,hub}});},
    interactHub:(station:HubStation,position:HubPosition):HubReply=>{
      const p=snapshot.profile,world=p.world??freshWorld();
      if(caravanOwnsProfile()||!snapshot.ready||snapshot.error||snapshot.saving||p.riverJourney||p.checkpoint||world.at!=='burrow'||world.journey)return {message:'Progress is saving or a journey is active. Try again shortly.',stage:normalizeHub(world.hub).stage};
      const result=hubInteraction(p,station,position);
      gateDeparture=result.reply.open==='map';
      if(result.profile!==p){snapshot={...snapshot,profile:result.profile};void persist();}
      return result.reply;},
    saveLatchfordPosition:(position:HubPosition)=>{
      const p=snapshot.profile,world=p.world??freshWorld();
      if(caravanOwnsProfile()||!snapshot.ready||snapshot.error||p.riverJourney||p.checkpoint||world.at!=='latchford'||world.journey||!latchfordPositionAllowed(position))return Promise.resolve(false);
      const local=normalizeLatchford(world.settlements?.latchford),room=latchfordRoomAt(position);
      const next=normalizeLatchford({...local,position,visitedRooms:room?[...local.visitedRooms,room]:local.visitedRooms});
      return persistPosition({...p,world:{...world,settlements:{...world.settlements,latchford:next}}});},
    interactLatchford:(station:LatchfordStation,position:HubPosition):LatchfordReply=>{
      const p=snapshot.profile,world=p.world??freshWorld(),local=normalizeLatchford(world.settlements?.latchford);
      if(caravanOwnsProfile()||!snapshot.ready||snapshot.error||snapshot.saving||p.riverJourney||p.checkpoint||world.at!=='latchford'||world.journey)return {message:'Progress is saving or a journey is active. Try again shortly.',stage:local.stage};
      const result=latchfordInteraction(p,station,position);
      if(result.profile!==p){snapshot={...snapshot,profile:result.profile};void persist();}
      return result.reply;},
    saveReedbankPosition:(position:HubPosition)=>{
      const p=snapshot.profile,world=p.world??freshWorld(),local=normalizeReedbank(world.settlements?.reedbank);
      if(caravanOwnsProfile()||!snapshot.ready||snapshot.error||p.riverJourney||p.checkpoint||world.at!=='reedbank'||world.journey||!reedbankPositionAllowed(position,local.stage))return Promise.resolve(false);
      const room=reedbankRoomAt(position)!;
      const next=normalizeReedbank({...local,position,visitedRooms:[...local.visitedRooms,room]});
      return persistPosition({...p,world:{...world,settlements:{...world.settlements,reedbank:next}}});},
    interactReedbank:(station:ReedbankStation,position:HubPosition):ReedbankReply=>{
      const p=snapshot.profile,world=p.world??freshWorld(),local=normalizeReedbank(world.settlements?.reedbank);
      if(caravanOwnsProfile()||!snapshot.ready||snapshot.error||snapshot.saving||p.riverJourney||p.checkpoint||world.at!=='reedbank'||world.journey)return {message:'Progress is saving or a journey is active. Try again shortly.',stage:local.stage};
      const result=reedbankInteraction(p,station,position);
      if(result.profile!==p){snapshot={...snapshot,profile:result.profile};void persist();}
      return result.reply;},
    saveMillmerePosition:(position:HubPosition)=>{
      const p=snapshot.profile;
      if(caravanOwnsProfile()||!snapshot.ready||snapshot.error||!millmereEligible(p)||!millmerePositionAllowed(position))return Promise.resolve(false);
      const world=p.world!,local=normalizeMillmere(world.settlements?.millmere);
      const next=normalizeMillmere({...local,position,visitedRooms:[...local.visitedRooms,millmereRoomAt(position)!]});
      return persistPosition({...p,world:{...world,settlements:{...world.settlements,millmere:next}}});},
    interactMillmere:(station:MillmereStation,position:HubPosition):MillmereReply=>{
      const p=snapshot.profile,local=normalizeMillmere(p.world?.settlements?.millmere);
      if(caravanOwnsProfile()||!snapshot.ready||snapshot.error||snapshot.saving)return {message:'Progress is saving. Try again shortly.',stage:local.stage};
      const result=millmereInteraction(p,station,position);
      if(result.profile!==p){snapshot={...snapshot,profile:result.profile};void persist();}
      return result.reply;
    },
    finish:(run:Expedition)=>{if(caravanOwnsProfile()||!snapshot.ready)return Promise.resolve();const next=bankExpedition(snapshot.profile,run);if(next===snapshot.profile)return Promise.resolve();snapshot={...snapshot,profile:next};return persist();},
    preferences:(settings:Partial<ExpeditionProfile['settings']>)=>{if(caravanOwnsProfile()||!snapshot.ready)return Promise.resolve();snapshot={...snapshot,profile:{...snapshot.profile,settings:{...snapshot.profile.settings,...settings}}};return persist();},
    buy:(id:MetaUpgrade)=>{if(caravanOwnsProfile()||!snapshot.ready||snapshot.error)return Promise.resolve(false);
      const p=snapshot.profile,level=p.upgrades[id],cost=upgradeCost(id,level);
      if(level>=3||p.coins<cost)return Promise.resolve(false);
      snapshot={...snapshot,profile:{...p,coins:p.coins-cost,upgrades:{...p.upgrades,[id]:level+1}}};
      let written=false;
      return persist(()=>{written=true;}).then(()=>written);
    },
    retry:()=>caravanWriting?queue:snapshot.caravanWritePending?Promise.resolve():snapshot.ready?persist():load(),
    flush:()=>queue,
    dispose:()=>{disposed=true;caravan.dispose();listeners.clear();},
  };
}
/** An exit needs the exact paused road checkpoint, not merely an empty
 * error field after a later save. A resumed/replaced run must stay open. */
export async function confirmRoadExit(
  store:Pick<ReturnType<typeof createExpeditionStore>,'flush'|'getSnapshot'>,
  write:Promise<boolean>,getRun:()=>Expedition
):Promise<boolean>{
  const expected=JSON.stringify(getRun());
  const written=await write;
  await store.flush();
  const current=getRun(),saved=store.getSnapshot();
  if(!written||saved.error||saved.saving||saved.caravanWritePending||saved.profile.caravanJourney||JSON.stringify(current)!==expected)return false;
  if(current.mode==='ready')return true;
  return saved.ready&&(current.finished?saved.profile.completedIds.includes(current.id):
    JSON.stringify(saved.profile.checkpoint)===expected);
}
/** A terminal result is not permission to abandon its recovery point.
 * All activity transitions must wait for the banked profile, not just an
 * idle write queue: a rejected terminal callback queues no write at all. */
export function roadActivityReady(saved:StoreSnapshot,run:Pick<Expedition,'id'|'mode'|'finished'>):boolean{
  if(!saved.ready||saved.saving||saved.error||saved.caravanWritePending||saved.profile.checkpoint||saved.profile.riverJourney||saved.profile.caravanJourney||saved.profile.world?.journey)return false;
  return run.finished?(run.mode==='won'||run.mode==='lost')&&saved.profile.completedIds.includes(run.id):run.mode==='ready';
}
/** Resume only from the exact durable paused sample. A pending or rejected
 * checkpoint must not be advanced by a second tap or keyboard toggle. */
export function roadResumeReady(saved:StoreSnapshot,run:Expedition):boolean{
  return saved.ready&&!saved.saving&&!saved.error&&!saved.caravanWritePending&&!saved.profile.riverJourney&&!saved.profile.caravanJourney&&
    run.mode==='paused'&&!run.finished&&
    JSON.stringify(saved.profile.checkpoint)===JSON.stringify(run);
}
/** A branching decision is part of the recovery point. Do not consume a
 * secret, select a path or leave a workshop until that exact sample is saved. */
export function roadDecisionReady(saved:StoreSnapshot,run:Expedition,mode:'fork'|'chamber'|'upgrade'):boolean{
  return saved.ready&&!saved.saving&&!saved.error&&!saved.caravanWritePending&&!saved.profile.riverJourney&&!saved.profile.caravanJourney&&
    (mode==='fork'||mode==='chamber'||mode==='upgrade')&&run.mode===mode&&!run.finished&&
    JSON.stringify(saved.profile.checkpoint)===JSON.stringify(run);
}
/** A departure or choice must be durable before the next simulation step.
 * A later unrelated successful write or an unchanged in-memory profile cannot replace its receipt. */
export function roadDecisionContinuation(saved:StoreSnapshot,run:Expedition,expected:string,acknowledged:boolean|null,expectedMode:'running'|'countdown'='running'):'hold'|'release'|'reject'{
  if(!saved.ready||saved.error||saved.caravanWritePending||saved.profile.riverJourney||saved.profile.caravanJourney||(expectedMode!=='running'&&expectedMode!=='countdown')||run.mode!==expectedMode||run.finished||JSON.stringify(run)!==expected||acknowledged===false)return 'reject';
  if(acknowledged===null)return 'hold';
  if(JSON.stringify(saved.profile.checkpoint)!==expected)return 'reject';
  return saved.saving?'hold':'release';
}
export function isActive(mode:Mode) {return ['running','countdown','paused','fork','chamber','upgrade'].includes(mode);}

/** Open Ways campaign prototype, based on the World Bible 3.4 route register.
 * Anchors are regional coordinates in km relative to the Sunwell. Connections
 * are schematic, not surveyed roads; Bellwater is a local site, not a surface
 * coordinate. Existing 3D boards are reusable prototype travel challenges. */
export const PLACES={
 burrow:{name:'The Burrow',x:0,y:0},latchford:{name:'Latchford',x:28,y:-8},
 reedbank:{name:'Reedbank',x:5,y:-45},millmere:{name:'Millmere',x:54,y:-36},
 stonewake:{name:'Stonewake',x:-36,y:55},willowmere:{name:'Willowmere',x:40,y:65},
 crownrest:{name:'Crownrest',x:100,y:135},ossara:{name:'Ossara',x:230,y:25},
 nacre:{name:'Nacre Quay',x:170,y:-170},aurel:{name:'Aurel Quay',x:235,y:140},
 hushvale:{name:'Hushvale',x:-60,y:260},cinder:{name:'Cinder Cuts',x:-140,y:-42},
 kettle:{name:'Kettle Crown',x:-180,y:-40},lumen:{name:'Lumen Tide',x:-42,y:63},
 bellwater:{name:'Bellwater Narrows',x:null,y:null},
} as const;
export type PlaceId=keyof typeof PLACES;
type TravelMode='Road'|'River'|'Guided forest'|'Caravan'|'Sky'|'Mountain'|'Descent'|'Boat';
type RouteRecord={id:string;from:PlaceId;to:PlaceId;km:number;days:number;mode:TravelMode;playable:boolean;brief:string};
export const WORLD_ROUTES=[
 {id:'WAY-01',from:'burrow',to:'latchford',km:34,days:2,mode:'Road',playable:true,brief:'Leave by the east public gate and cross the lowland approach.'},
 {id:'WAY-02',from:'latchford',to:'reedbank',km:48,days:3,mode:'Road',playable:true,brief:'Raised causeway, flood marks and hazardous low approaches.'},
 {id:'WAY-03',from:'reedbank',to:'millmere',km:58,days:2,mode:'River',playable:false,brief:'Current, docking and upstream allowance; reassess return timing.'},
 {id:'WAY-04',from:'latchford',to:'millmere',km:44,days:3,mode:'Road',playable:true,brief:'Canal service road and overnight staging.'},
 {id:'WAY-05',from:'burrow',to:'stonewake',km:78,days:5,mode:'Road',playable:true,brief:'Depart the east public gate, then turn northwest outside the basin.'},
 {id:'WAY-06',from:'latchford',to:'willowmere',km:82,days:5,mode:'Road',playable:true,brief:'Forest-margin road; canopy navigation requires a separate guide.'},
 {id:'WAY-07',from:'willowmere',to:'crownrest',km:100,days:6,mode:'Guided forest',playable:false,brief:'Dated guide inspection; wet-season detour adds two days.'},
 {id:'WAY-08',from:'millmere',to:'ossara',km:200,days:12,mode:'Caravan',playable:false,brief:'Water stops, animal rest and storm reserve.'},
 {id:'WAY-09',from:'ossara',to:'nacre',km:230,days:15,mode:'Caravan',playable:false,brief:'Loaded descent, transfer days and protected cargo.'},
 {id:'WAY-10',from:'nacre',to:'aurel',km:340,days:6,mode:'Sky',playable:false,brief:'Scheduled service; weather and load transfers, not a surveyed flight corridor.'},
 {id:'WAY-11',from:'ossara',to:'aurel',km:130,days:4,mode:'Sky',playable:false,brief:'Scheduled passage with weather and transfer allowance.'},
 {id:'WAY-12',from:'stonewake',to:'hushvale',km:240,days:15,mode:'Mountain',playable:false,brief:'Ridge wayhouses and winter closures.'},
 {id:'WAY-13',from:'stonewake',to:'cinder',km:150,days:9,mode:'Road',playable:false,brief:'Public and raider-controlled branches have different access conditions.'},
 {id:'WAY-14',from:'cinder',to:'kettle',km:46,days:3,mode:'Road',playable:false,brief:'Basalt freight terraces and conditional gas detours.'},
 {id:'WAY-15',from:'stonewake',to:'lumen',km:16,days:2,mode:'Descent',playable:false,brief:'Pressure and air checks; 1,920 m elevation change, not a straight shaft.'},
 {id:'WAY-16',from:'lumen',to:'bellwater',km:3,days:1,mode:'Boat',playable:false,brief:'Quiet local passage requires safe tide and navigator clearance.'},
] as const satisfies readonly RouteRecord[];
export type RouteId=typeof WORLD_ROUTES[number]['id'];
export type WorldRoute=typeof WORLD_ROUTES[number];
export type Journey={runId:string;routeId:RouteId;from:PlaceId;to:PlaceId;transitBoard?:TransitBoard};
export type WorldProgress={version:1;at:PlaceId;visited:PlaceId[];completed:RouteId[];gameDays:number;journey:Journey|null;hub?:HubProgress;settlements?:{latchford?:LatchfordProgress;reedbank?:ReedbankProgress;millmere?:MillmereProgress}};
export const WORLD_START:PlaceId='burrow';
export const freshWorld=():WorldProgress=>({version:1,at:WORLD_START,visited:[WORLD_START],completed:[],gameDays:0,journey:null});
export const routeById=(id:unknown)=>WORLD_ROUTES.find(route=>route.id===id);
const isPlace=(v:unknown):v is PlaceId=>typeof v==='string'&&Object.prototype.hasOwnProperty.call(PLACES,v);
const isRoute=(v:unknown):v is RouteId=>!!routeById(v);
export function destination(at:PlaceId,route:WorldRoute):PlaceId|null {
 // Return travel is a prototype convenience; only outward planning days are canon.
 return at===route.from?route.to:at===route.to?route.from:null;
}
export const availableJourneys=(at:PlaceId)=>WORLD_ROUTES.filter(route=>route.playable&&destination(at,route)!==null);
// Local draft candidate: the road register's playable flag stays false for WAY03.
// The atlas can offer the dedicated outward voyage only after an earned WAY02
// arrival. No generic road board or reverse river timetable is authorized.
export const riverMapDeparture=(world:WorldProgress)=>riverWorldEligible(world)?routeById('WAY-03'):undefined;
export const availableMapJourneys=(world:WorldProgress,riverSupported:boolean)=>{
 const roads=availableJourneys(world.at),river=riverSupported?riverMapDeparture(world):undefined;
 return river?[...roads,river]:roads;
};
export function normalizeWorld(input:unknown,checkpointId?:string,checkpointBoard?:TransitBoard):WorldProgress {
 if(!input||typeof input!=='object')return freshWorld();
 const raw=input as Partial<WorldProgress>;
 if(raw.version!==1||!isPlace(raw.at))return freshWorld();
 const at=raw.at;
 const visited:PlaceId[]=[...new Set([WORLD_START,...(Array.isArray(raw.visited)?raw.visited.filter(isPlace):[]),at])];
 const completed:RouteId[]=[...new Set(Array.isArray(raw.completed)?raw.completed.filter(isRoute):[])];
 const gameDays=typeof raw.gameDays==='number'&&Number.isSafeInteger(raw.gameDays)?Math.max(0,Math.min(raw.gameDays,1000000)):0;
 const j=raw.journey,route=routeById(j?.routeId);
  const board=j?.transitBoard===undefined?undefined:parseTransitBoard(j.transitBoard);
  const compatible=j?.transitBoard===undefined?checkpointBoard===undefined:Boolean(board&&j&&transitBoardMatchesJourney(board,j)&&sameTransitBoard(board,checkpointBoard));
  const journey:Journey|null=compatible&&j&&typeof j.runId==='string'&&j.runId===checkpointId&&j.runId.length<=100&&route?.playable&&j.from===at&&j.to===destination(at,route)
   ?{runId:j.runId,routeId:route.id,from:at,to:j.to,...(board?{transitBoard:board}:{})}:null;
 const settlements={...(raw.settlements?.latchford?{latchford:normalizeLatchford(raw.settlements.latchford)}:{}),...(raw.settlements?.reedbank?{reedbank:normalizeReedbank(raw.settlements.reedbank)}:{}),...(raw.settlements?.millmere&&completed.includes('WAY-03')&&visited.includes('millmere')?{millmere:normalizeMillmere(raw.settlements.millmere)}:{})};
 return {version:1,at,visited,completed,gameDays,journey,...(raw.hub?{hub:normalizeHub(raw.hub)}:{}),...(Object.keys(settlements).length?{settlements}:{})};
}
export function beginJourney(world:WorldProgress,routeId:RouteId,runId:string,board?:TransitBoard):WorldProgress|null {
 const route=routeById(routeId);
 if(!route?.playable||world.journey||typeof runId!=='string'||!runId||runId.length>100)return null;
 const to=destination(world.at,route);
 if(!to)return null;
  if(board!==undefined&&!transitBoardMatchesJourney(board,{routeId,from:world.at,to}))return null;
  return {...world,journey:{runId,routeId,from:world.at,to,...(board?{transitBoard:parseTransitBoard(board)!}:{})}};
}
export function finishJourney(world:WorldProgress,runId:string,won:boolean,board?:TransitBoard):WorldProgress {
 const j=world.journey,route=routeById(j?.routeId);
 if(!j||j.runId!==runId||!route?.playable||j.from!==world.at||destination(world.at,route)!==j.to)return world;
  if(!sameTransitBoard(j.transitBoard,board))return world;
  if(board!==undefined&&!transitBoardMatchesJourney(board,j))return world;
 if(!won)return {...world,journey:null};
 return {...world,at:j.to,visited:[...new Set([...world.visited,j.to])],
   completed:[...new Set([...world.completed,j.routeId])],gameDays:Math.min(1000000,world.gameDays+route.days),journey:null,
   ...(j.to==='burrow'?{hub:{...normalizeHub(world.hub),position:[288,0,0] as HubPosition}}:{}),
   ...(j.to==='latchford'?{settlements:{...world.settlements,latchford:normalizeLatchford(world.settlements?.latchford)}}:{}),
   ...(j.to==='reedbank'?{settlements:{...world.settlements,reedbank:normalizeReedbank(world.settlements?.reedbank)}}:{})};
}
/** Final summary of a completed south-span crossing. No intermediate save,
 * road checkpoint, currency, hero progress or board score is involved. */
export type GuidedPassageResult={
 day:number;direction:'out'|'back';condition:'spring'|'wet';
 seals:number;retries:number;elapsed:number;span:'south';
};
const guidedRoute=WORLD_ROUTES.find(route=>route.id==='WAY-07')!;
const guidedDayLimit=1000000;
export function guidedDeparture(world:WorldProgress):'out'|'back'|null {
 if(!world||world.version!==1||world.journey!==null||
    !Number.isSafeInteger(world.gameDays)||world.gameDays<0||world.gameDays+guidedRoute.days>=guidedDayLimit||
    !Array.isArray(world.visited)||!world.visited.includes(world.at)||!Array.isArray(world.completed))return null;
 if(world.at===guidedRoute.from&&world.completed.includes('WAY-06'))return 'out';
 if(world.at===guidedRoute.to&&world.completed.includes(guidedRoute.id))return 'back';
 return null;
}
const passageFields=['day','direction','condition','seals','retries','elapsed','span'] as const;
function completeGuidedPassage(world:WorldProgress,result:GuidedPassageResult):WorldProgress|null {
 const direction=guidedDeparture(world);
 if(!direction||!result||typeof result!=='object'||Array.isArray(result))return null;
 // Require the course's exact data record. Inherited defaults and getters
 // cannot fill gaps in an incomplete terminal callback.
 const fields=Object.getOwnPropertyDescriptors(result);
 if(Reflect.ownKeys(fields).length!==passageFields.length||
    passageFields.some(k=>!fields[k]?.enumerable||!('value' in fields[k])))return null;
 const {day,condition,seals,retries,elapsed,span}=result;
 if(day!==world.gameDays||result.direction!==direction||span!=='south'||
    (condition!=='spring'&&condition!=='wet')||
    !Number.isSafeInteger(seals)||seals<0||seals>8||
    !Number.isSafeInteger(retries)||retries<0||!Number.isFinite(elapsed)||elapsed>Number.MAX_SAFE_INTEGER)return null;
 // Both directions traverse the same two approaches and the 35 m deck.
 // Use theoretical top speeds, ignoring acceleration and voluntary stops.
 // Each failed attempt requires a gust (4 s) and sustained exposure (>0.6 s).
 const wet=condition==='wet',land=108.4+Math.hypot(35,30);
 const minimum=land/(wet?5.4:6.2)+35/(wet?3.1:3.7)+4.6*retries;
 if(elapsed<minimum)return null;
 // Return times are prototype estimates. Reject saturation so that each
 // accepted trip consumes its own unique departure day, even after reload.
 const gameDays=day+guidedRoute.days+(wet?2:0);
 if(gameDays>=guidedDayLimit)return null;
 const at=direction==='out'?guidedRoute.to:guidedRoute.from;
 return {...world,at,gameDays,visited:[...new Set([...world.visited,at])],
  completed:[...new Set([...world.completed,guidedRoute.id])]};
}
/** Salt the deterministic board generator with the selected journey. */
export function travelSeed(seed:number,id:RouteId):number {
 let n=seed>>>0;
 for(let i=0;i<id.length;i++)n=Math.imul(n^id.charCodeAt(i),16777619)>>>0;
 return n;
}

/** Local hub quest and position share the existing versioned profile and
 * serialized write queue. These are game-only rewards, not tokens or cash. */
export type HubPosition=[number,number,number];
export const HUB_STATIONS=['market','workshop','records','training','care','tables','garden','store','makers','arrival','gate'] as const;
export type HubStation=typeof HUB_STATIONS[number];
export type HubProgress={position:HubPosition;stage:0|1|2|3;terraceErrand:0|1|2|3;visited:HubStation[]};
export type HubReply={message:string;stage:HubProgress['stage'];terraceErrand?:HubProgress['terraceErrand'];open?:'map'|'shop'};
// Live samples must satisfy the same bounds as restored positions; only migration may fall back to spawn.
// Check each tuple element explicitly: Array.every skips sparse slots.
function finiteHubPosition(v:unknown):v is HubPosition {
 return Array.isArray(v)&&v.length===3&&Number.isFinite(v[0])&&Number.isFinite(v[1])&&Number.isFinite(v[2]);
}
export function hubPositionAllowed(v:unknown):v is HubPosition {
 return finiteHubPosition(v)&&Math.abs(v[0])<=293&&Math.abs(v[1])<=220&&v[2]>=0&&v[2]<=18;
}
export function normalizeHub(input:unknown):HubProgress {
 const p=input&&typeof input==='object'?input as Partial<HubProgress>:{};
 const v=p.position;
 const position:HubPosition=hubPositionAllowed(v)
  ?[v[0],v[1],v[2]]:[0,-9,0];
 const stage=([0,1,2,3].includes(p.stage??-1)?p.stage:0) as HubProgress['stage'];
 const terraceErrand=([0,1,2,3].includes(p.terraceErrand??-1)?p.terraceErrand:0) as HubProgress['terraceErrand'];
 const visited=[...new Set(Array.isArray(p.visited)?p.visited.filter((s):s is HubStation=>(HUB_STATIONS as readonly unknown[]).includes(s)):[])];
 return {position,stage,terraceErrand,visited};
}
// Deliberately explicit proximity checks for local quest interactions. They
// mirror the fixed, public station anchors in the hub layout.
const HUB_POINTS:Record<HubStation,HubPosition>={market:[10,0,0],workshop:[-163,18,0],records:[62,28,0],training:[-153,-73,0],care:[-86,-56,0],tables:[-5,-58,0],garden:[0,135,12],store:[130,-40,0],makers:[-66,5,0],arrival:[225,0,0],gate:[288,0,0]};
function nearHubStation(station:HubStation,position:HubPosition):boolean {
 const point=HUB_POINTS[station];
 return hubPositionAllowed(position)&&Math.hypot(position[0]-point[0],position[1]-point[1],2*(position[2]-point[2]))<=7.05;
}
export function hubInteraction(profile:ExpeditionProfile,station:HubStation,position:HubPosition):{profile:ExpeditionProfile;reply:HubReply}{
 const world=profile.world??freshWorld(),hub=normalizeHub(world.hub);
 const deny=(message:string)=>({profile,reply:{message,stage:hub.stage,terraceErrand:hub.terraceErrand}});
 if(world.at!=='burrow'||world.journey||profile.riverJourney||profile.caravanJourney||profile.checkpoint||!HUB_STATIONS.includes(station))return deny('Finish the current journey first.');
 if(!nearHubStation(station,position))return deny('Move closer to interact.');
 const next=normalizeHub({...hub,position,visited:[...hub.visited,station]});
 let message='Welcome to the Burrow.',open:HubReply['open'],reward=0;
 switch(station){
  case 'market':
   if(next.stage===0){next.stage=1;message='SUPPLY RUN: Take the repair requisition to the workshop. Follow the gold objective west.';}
   else if(next.stage===3)message='The repair delivery is logged. Thank you for helping the community.';
   else message='The supply run is already in progress.';break;
  case 'workshop':
   if(next.stage===1){next.stage=2;message='Repair supplies checked. Carry the receipt to Records House.';}
   else {message='The workshop is open for earned equipment upgrades.';open='shop';}break;
  case 'records':
   if(next.stage===2){next.stage=3;reward=18;message='SUPPLY RUN COMPLETE. Earned 18 gameplay coins. The East Gate is your next objective.';}
   else message='A stamped receipt tells us a message arrived. We still check who came through the gate.';break;
  case 'training':message='Practice route timing in Expedition. Steer early, leap onto raised trails, and burrow only through open soil.';break;
  case 'care':
   if(next.terraceErrand===0){next.terraceErrand=1;message='TERRACE PROVISIONS: Collect the prepared bundle from the Garden Terraces, then bring it here. Follow the blue optional objective across the north footbridge and up the public terrace path.';}
   else if(next.terraceErrand===1)message='The garden bundle is waiting on the middle terrace, 12 m above the Sunwell. Stay on the public paths; the spring inspection is closed.';
   else if(next.terraceErrand===2){next.terraceErrand=3;reward=12;message='TERRACE PROVISIONS COMPLETE. The Care House has its supplies. Earned 12 gameplay coins.';}
   else message='Your terrace delivery is recorded. Thank you for helping our travelers and neighbors.';break;
  case 'tables':message='Pull up the short bench. The bridge crew always leaves room for one more.';break;
  case 'garden':
   if(next.terraceErrand===1){next.terraceErrand=2;message='BUNDLE COLLECTED. Bring the terrace provisions to the Care House. The supplies will stay with you if you leave and return.';}
   else if(next.terraceErrand===2)message='You already have the prepared bundle. Return it to the Care House.';
   else message='The north terraces supply the market; stay on marked paths and protect the planted beds.'+(next.terraceErrand===0?' The Care House has an optional delivery request.':' Your Care House delivery is complete.');break;
  case 'store':message='Supplies and earned coins support travel. Equipment upgrades are available at the workshop.';break;
  case 'makers':message='The archive preserves discoveries and credited work.';break;
  case 'arrival':message='The east vestibule is ahead. Only the public gate leads to the regional journeys.';break;
  case 'gate':message='The East Gate is open. Choose a registered journey before last entry.';open='map';break;
 }
 return {profile:{...profile,coins:Math.min(1000000,profile.coins+reward),world:{...world,hub:next}},reply:{message,stage:next.stage,terraceErrand:next.terraceErrand,...(open?{open}:{})}};
}

/** Latchford arrival state uses local metres above its own +12 m datum.
 * Exact footprint/wall boxes below are derived from Blueprint_Data 3.0.0
 * SHA fba915b1c13a56caee9b065779ce8446797eb5b8648a18248e6895c08b4c6df8.
 * A cross-runtime contract test compares them to the full source subset.
 * The spawn and movable task notices are gameplay staging, not new canon.
 */
export const LATCHFORD_SPAWN:HubPosition=[-120,-11,0];
export const LATCHFORD_ROOMS=['Passage','Shelter west','Shelter east','Dry store','Guide/wash'] as const;
export type LatchfordRoom=typeof LATCHFORD_ROOMS[number];
export const LATCHFORD_POINTS={
 arrival:{at:[-120,-5.2,0] as HubPosition,room:'Passage' as LatchfordRoom},
 list:{at:[-126,-3,0] as HubPosition,room:'Shelter west' as LatchfordRoom},
 guide:{at:[-114,5,0] as HubPosition,room:'Guide/wash' as LatchfordRoom},
 dispatch:{at:[-120,5.2,0] as HubPosition,room:'Passage' as LatchfordRoom},
};
export type LatchfordStation=keyof typeof LATCHFORD_POINTS;
export type LatchfordProgress={position:HubPosition;space:'civic'|'accord';floor:0;stage:0|1|2|3|4;visited:LatchfordStation[];visitedRooms:LatchfordRoom[]};
export type LatchfordReply={message:string;stage:LatchfordProgress['stage'];open?:'map'};
// Movable staged props, separately identified from the measured wall boxes.
// The scene/layout contract verifies these exact solids before packaging.
export const LATCHFORD_FURNITURE_BOXES:readonly (readonly number[])[]=[[-128.3,6.5,2.3,1.2],[-125.5,6.5,2.5,1.2],[-111.1,6.2,1.1,1.5]];
export const LATCHFORD_COLLISION_BOXES:readonly (readonly number[])[]=[[-705,-140,30,20],[-405,-560,30,20],[195,-560,30,20],[495,-140,30,20],[195,280,30,20],[-405,280,30,20],[-635,-140,30,20],[-335,-560,30,20],[265,-560,30,20],[565,-140,30,20],[265,280,30,20],[-335,280,30,20],[-565,-140,30,20],[-265,-560,30,20],[335,-560,30,20],[635,-140,30,20],[335,280,30,20],[-265,280,30,20],[-495,-140,30,20],[-195,-560,30,20],[405,-560,30,20],[705,-140,30,20],[405,280,30,20],[-195,280,30,20],[-705,-70,30,20],[-405,-490,30,20],[195,-490,30,20],[495,-70,30,20],[195,350,30,20],[-405,350,30,20],[-635,-70,30,20],[-335,-490,30,20],[265,-490,30,20],[565,-70,30,20],[265,350,30,20],[-335,350,30,20],[-565,-70,30,20],[-265,-490,30,20],[335,-490,30,20],[635,-70,30,20],[0,0,24,20],[120,0,24,18],[-250,100,20,16],[-150,100,22,16],[-50,100,24,18],[50,100,24,20],[150,100,30,18],[250,100,36,24],[-130,0,0.25,16],[-122,-5.8,0.25,4.4],[-122,1,0.25,6.800000000000001],[-122,6.800000000000001,0.25,2.4000000000000004],[-125.6,-8,8.8,0.25],[-114.4,-8,8.8,0.25],[-126,2,8,0.25],[-114,2,8,0.25],[-118,-5.8,0.25,4.4],[-118,1,0.25,6.800000000000001],[-118,6.800000000000001,0.25,2.4000000000000004],[-110,0,0.25,16],[-125.45,8,9.1,0.25],[-114.55,8,9.1,0.25]];
export function latchfordPositionAllowed(position:unknown):position is HubPosition {
 if(!finiteHubPosition(position))return false;
 const [x,n,h]=position,r=.37;
 if(h!==0||x< -810+r||x>810-r||n< -640+r||n>640-r)return false;
 const overlaps=([cx,cn,w,d]:readonly number[])=>Math.hypot(x-clamp(x,cx-w/2,cx+w/2),n-clamp(n,cn-d/2,cn+d/2))<r-1e-8;
 return !LATCHFORD_COLLISION_BOXES.some(overlaps)&&!LATCHFORD_FURNITURE_BOXES.some(overlaps);
}
export function latchfordRoomAt(position:HubPosition):LatchfordRoom|null {
 const [x,n,h]=position;if(h!==0||x< -130||x>= -110||n< -8||n>=8)return null;
 if(x>= -122&&x< -118)return 'Passage';
 return x< -122?(n<2?'Shelter west':'Dry store'):(n<2?'Shelter east':'Guide/wash');
}
export function normalizeLatchford(input:unknown):LatchfordProgress {
 const raw=input&&typeof input==='object'?input as Partial<LatchfordProgress>:{};
 const p=latchfordPositionAllowed(raw.position)?raw.position:LATCHFORD_SPAWN,position:HubPosition=[...p];
 const room=latchfordRoomAt(position),stage=([0,1,2,3,4].includes(raw.stage??-1)?raw.stage:0) as LatchfordProgress['stage'];
 const visited=[...new Set(Array.isArray(raw.visited)?raw.visited.filter((id):id is LatchfordStation=>typeof id==='string'&&Object.prototype.hasOwnProperty.call(LATCHFORD_POINTS,id)):[])];
 const visitedRooms=[...new Set(Array.isArray(raw.visitedRooms)?raw.visitedRooms.filter((id):id is LatchfordRoom=>(LATCHFORD_ROOMS as readonly unknown[]).includes(id)):[])];
 return {position,space:room?'accord':'civic',floor:0,stage,visited,visitedRooms};
}
export function latchfordInteraction(profile:ExpeditionProfile,station:LatchfordStation,position:HubPosition):{profile:ExpeditionProfile;reply:LatchfordReply}{
 const world=profile.world??freshWorld(),local=normalizeLatchford(world.settlements?.latchford),point=LATCHFORD_POINTS[station];
 const deny=(message:string)=>({profile,reply:{message,stage:local.stage}});
 if(world.at!=='latchford'||world.journey||profile.riverJourney||profile.caravanJourney||profile.checkpoint||!Object.prototype.hasOwnProperty.call(LATCHFORD_POINTS,station))return deny('Finish the current journey before exploring Latchford.');
 // Each task station occupies one convex measured room. Requiring that room
 // prevents talking through its walls, even when a nearby doorway is open.
 if(!latchfordPositionAllowed(position)||latchfordRoomAt(position)!==point.room||Math.hypot(position[0]-point.at[0],position[1]-point.at[1])>2.45)return deny('Enter the indicated room and move closer to interact.');
 const next=normalizeLatchford({...local,position,visited:[...local.visited,station],visitedRooms:[...local.visitedRooms,point.room]});
 let message='',reward=0,open:LatchfordReply['open'];
 if(station==='arrival'){
  if(next.stage===0){next.stage=1;message='ARRIVAL ROUND: Check the traveler list in the west shelter, then collect the road briefing in Guide/wash. Passenger and goods records are kept separately.';}
  else if(next.stage===3){next.stage=4;reward=10;message='ARRIVAL RECORDED. The traveler list and road briefing are checked. Earned 10 gameplay coins. Registered departures are posted in the north passage.';}
  else if(next.stage===4)message='Your arrival round is already recorded. The Accord refuge is open; choose your next registered journey when ready.';
  else message='Your arrival round is in progress. Follow the gold marker to the next public notice.';
 }else if(station==='list'){
  if(next.stage===1){next.stage=2;message='TRAVELER LIST CHECKED. People and cargo have separate records. Collect the current road briefing from Guide/wash, through the north passage doorway.';}
  else message=next.stage===0?'The arrival desk can start an optional check-in round.':'The traveler list is checked. Continue with your current objective.';
 }else if(station==='guide'){
  if(next.stage===2){next.stage=3;message='ROAD BRIEFING COLLECTED. Reedbank’s lower river branch can close in flood season; the high route is assessed separately. Take the checked briefing back to the arrival desk.';}
  else message=next.stage===0?'Register at the arrival desk for an optional arrival round.':'Keep the road briefing with the traveler record. Only registered connections appear on the world map.';
 }else{message='Choose a registered journey from Latchford. Road access and onward route conditions remain separate decisions.';open='map';}
 return {profile:{...profile,coins:Math.min(1000000,profile.coins+reward),world:{...world,settlements:{...world.settlements,latchford:next}}},reply:{message,stage:next.stage,...(open?{open}:{})}};
}

/** EXT-01-B01 ground floor: the +2.4 m datum and measured openings are never
 * flattened into the outside lanes. Entry is an explicit staged transition.
 * Blueprint 3.0.0 and Living Places 3.1.0 identities live in the bundled subset.
 * The optional carry task, access scope and reward are authored gameplay. */
export const REEDBANK_SPAWN:HubPosition=[-120,-8,2.4];
export const REEDBANK_ROOMS=['Common room','Kitchen','Passage/stairs'] as const;
export type ReedbankRoom=typeof REEDBANK_ROOMS[number];
export const REEDBANK_POINTS={
 serving:{at:[-129.95,-8.825,2.4] as HubPosition,room:'Common room' as ReedbankRoom,prop:'INT-EXT-01-B01-P01'},
 basket:{at:[-123.35,-2.95,2.4] as HubPosition,room:'Common room' as ReedbankRoom,prop:'INT-EXT-01-B01-P04'},
 wash:{at:[-110.05,-3.175,2.4] as HubPosition,room:'Kitchen' as ReedbankRoom,prop:'INT-EXT-01-B01-P08'},
 token:{at:[-130.65,-2.95,2.4] as HubPosition,room:'Common room' as ReedbankRoom,prop:'INT-EXT-01-B01-P02'},
 departures:{at:[-120,-8.4,2.4] as HubPosition,room:'Passage/stairs' as ReedbankRoom,prop:null},
};
export type ReedbankStation=keyof typeof REEDBANK_POINTS;
export type ReedbankStage=0|1|2|3|4|5;
export type ReedbankProgress={version:1;position:HubPosition;space:'kitchen';floor:0;stage:ReedbankStage;carrying:'empty'|'prepared'|null;visited:ReedbankStation[];visitedRooms:ReedbankRoom[]};
export type ReedbankReply={message:string;stage:ReedbankStage;open?:'map'};
export const reedbankCarry=(stage:number):ReedbankProgress['carrying']=>stage===2?'empty':stage===3?'prepared':null;
export const reedbankRadius=(stage:number)=>reedbankCarry(stage)?.52:.37;
// Generated from the unchanged measured wall and door records. Closed leaves
// occupy original private/unavailable and exterior openings; they add no door.
export const REEDBANK_WALL_BOXES:readonly (readonly number[])[]=[[-132,0,0.25,20],[-122,-8.3,0.25,3.4],[-122,-2.5,0.25,5.800000000000001],[-122,4,0.25,4.799999999999999],[-122,8.8,0.25,2.3999999999999986],[-126.6,-10,10.8,0.25],[-113.4,-10,10.8,0.25],[-127,-2,10,0.25],[-113,-2,10,0.25],[-118,-8.3,0.25,3.4],[-118,-2.5,0.25,5.800000000000001],[-118,4,0.25,4.799999999999999],[-118,8.8,0.25,2.3999999999999986],[-108,0,0.25,20],[-126.45,10,11.1,0.25],[-113.55,10,11.1,0.25],[-127,4,10,0.25],[-113,4,10,0.25]];
export const REEDBANK_CLOSED_DOORS:readonly (readonly number[])[]=[[-122,1,.12,1.2],[-118,1,.12,1.2],[-122,7,.12,1.2],[-118,7,.12,1.2],[-120,-10,2.4,.12],[-120,10,1.8,.12]];
export const REEDBANK_FURNITURE=Object.freeze([
 {id:'INT-EXT-01-B01-P01',box:[-129.95,-8.825,3,1.25]},
 {id:'INT-EXT-01-B01-P02',box:[-130.65,-2.95,1.6,.8]},
 {id:'INT-EXT-01-B01-P03',box:[-123.125,-9.175,1.15,.55]},
 {id:'INT-EXT-01-B01-P04',box:[-123.35,-2.95,.56,.4]},
 {id:'INT-EXT-01-B01-P05',box:[-115.95,-8.825,3,1.25]},
 {id:'INT-EXT-01-B01-P06',box:[-116.2,-2.9,2.5,.7]},
 {id:'INT-EXT-01-B01-P07',box:[-109.35,-9.05,1.6,.8]},
 {id:'INT-EXT-01-B01-P08',box:[-110.05,-3.175,3,1.25]},
]);
export function reedbankRoomAt(position:HubPosition):ReedbankRoom|null {
 const [x,n,h]=position;
 if(h!==2.4||x< -132||x>= -108||n< -10||n>=10)return null;
 if(x>= -122&&x< -118)return 'Passage/stairs';
 return n< -2?(x< -122?'Common room':'Kitchen'):null;
}
function reedbankPositionClear(position:unknown,stage:number,radius=reedbankRadius(stage),ignoreProp:string|null=null):position is HubPosition {
 if(!finiteHubPosition(position)||![0,1,2,3,4,5].includes(stage))return false;
 const [x,n,h]=position;if(h!==2.4||x< -132+radius||x> -108-radius||n< -10+radius||n>10-radius||!reedbankRoomAt(position as HubPosition))return false;
 const overlap=([cx,cn,w,d]:readonly number[])=>Math.hypot(x-clamp(x,cx-w/2,cx+w/2),n-clamp(n,cn-d/2,cn+d/2))<radius-1e-8;
 return !REEDBANK_WALL_BOXES.some(overlap)&&!REEDBANK_CLOSED_DOORS.some(overlap)&&!REEDBANK_FURNITURE.some(p=>p.id!==ignoreProp&&(p.id!=='INT-EXT-01-B01-P04'||!reedbankCarry(stage))&&overlap(p.box));
}
export const reedbankPositionAllowed=(position:unknown,stage=0):position is HubPosition=>reedbankPositionClear(position,stage);
export function nearReedbankStation(station:ReedbankStation,position:HubPosition,stage:ReedbankStage){
 if(!Object.prototype.hasOwnProperty.call(REEDBANK_POINTS,station)||!reedbankPositionAllowed(position,stage))return false;
 const point=REEDBANK_POINTS[station];if(reedbankRoomAt(position)!==point.room)return false;
 const distance=Math.hypot(position[0]-point.at[0],position[1]-point.at[1]);if(distance>2.2)return false;
 // Prevent a notice being used through a neighboring solid furnishing. Only
 // the interacted prop itself is ignored at the final ray endpoint.
 const steps=Math.max(1,Math.ceil(distance/.1));for(let i=0;i<=steps;i++)if(!reedbankPositionClear([position[0]+(point.at[0]-position[0])*i/steps,position[1]+(point.at[1]-position[1])*i/steps,2.4],stage,.05,point.prop))return false;
 return true;
}
export function normalizeReedbank(input:unknown):ReedbankProgress {
 const raw=input&&typeof input==='object'?input as Partial<ReedbankProgress>:{};
 const stage=(raw.version===1&&[0,1,2,3,4,5].includes(raw.stage??-1)?raw.stage:0) as ReedbankStage;
 const p=reedbankPositionAllowed(raw.position,stage)?raw.position:REEDBANK_SPAWN;
 const visited=[...new Set(Array.isArray(raw.visited)?raw.visited.filter((id):id is ReedbankStation=>typeof id==='string'&&Object.prototype.hasOwnProperty.call(REEDBANK_POINTS,id)):[])];
 const visitedRooms=[...new Set(Array.isArray(raw.visitedRooms)?raw.visitedRooms.filter((id):id is ReedbankRoom=>(REEDBANK_ROOMS as readonly unknown[]).includes(id)):[])];
 return {version:1,position:[...p],space:'kitchen',floor:0,stage,carrying:reedbankCarry(stage),visited,visitedRooms};
}
export function reedbankInteraction(profile:ExpeditionProfile,station:ReedbankStation,position:HubPosition):{profile:ExpeditionProfile;reply:ReedbankReply}{
 const world=profile.world??freshWorld(),local=normalizeReedbank(world.settlements?.reedbank);
 const deny=(message:string)=>({profile,reply:{message,stage:local.stage}});
 if(world.at!=='reedbank'||world.journey||profile.riverJourney||profile.caravanJourney||profile.checkpoint||!Object.prototype.hasOwnProperty.call(REEDBANK_POINTS,station))return deny('Finish the current journey before entering Reedbank Kitchen.');
 if(!nearReedbankStation(station,position,local.stage))return deny('Enter the indicated room and move closer to use this furnishing.');
 let stage=local.stage,message='',reward=0,open:ReedbankReply['open'];
 if(station==='serving'){
  if(stage===0){stage=1;message='OPTIONAL KITCHEN CARRY. Collect the repaired river basket, take it through the Passage to the covered wash bench, then return it. Meals never depend on doing this errand.';}
  else if(stage===4){stage=5;reward=10;message='KITCHEN CARRY COMPLETE. The prepared basket is back in its place. Earned 10 gameplay coins once. The meal fund remains open independently of this errand.';}
  else if(stage===5)message='Your kitchen carry is already recorded. Explore the available rooms or return to the map for registered departures.';
  else message='Follow the gold marker for the next carry step. The basket belongs back in its original place before you report here.';
 }else if(station==='basket'){
  if(stage===1){stage=2;message='BASKET COLLECTED. Carry it through the measured Common room doorway and Passage to the covered wash bench in the Kitchen. Leave clearance at the narrow doors.';}
  else if(stage===3){stage=4;message='BASKET RETURNED. The prepared basket is back at its original Common room place. Report at the long serving table.';}
  else if(stage===2)message='The empty basket is with you. Take it to the covered wash bench in the Kitchen.';
  else message=stage===0?'The repaired river basket is ready. Offer a hand at the serving table to begin the optional errand.':'The basket is in its original place. Continue with the current objective.';
 }else if(station==='wash'){
  if(stage===2){stage=3;message='BASKET PREPARED. Carry it back through the Passage to its original place in the Common room. Cooking stays in the separate Kitchen.';}
  else message=stage===3?'The prepared basket is still with you. Return it to the Common room.':'The covered wash bench serves the separate Kitchen. The optional carry errand begins at the long serving table.';
 }else if(station==='token')message='A red token means a bowl has already been paid for. Nobody receiving it must explain why. Taking part in the optional carry errand is never required.';
 else{message='Choose a registered departure from Reedbank. This interior visit does not open a river route or change route conditions.';open='map';}
 // Picking up enlarges the carried clearance; returning restores the visible
 // basket solid. Neither action may push, snap or trap the player in geometry.
 if(!reedbankPositionAllowed(position,stage))return deny(station==='basket'&&stage===4?'Step clear of the basket’s original place before returning it.':'Step away from the nearby wall or furnishing to make room for the basket.');
 const next=normalizeReedbank({...local,position,stage,visited:[...local.visited,station],visitedRooms:[...local.visitedRooms,REEDBANK_POINTS[station].room]});
 return {profile:{...profile,coins:Math.min(1000000,profile.coins+reward),world:{...world,settlements:{...world.settlements,reedbank:next}}},reply:{message,stage:next.stage,...(open?{open}:{})}};
}

/** Public Records House visit: measured EXT-04-B02 floor, provisional notice task.
 * An informational boat report alone is never permission to enter. No route,
 * currency, calendar, private archive permission or story event is awarded. */
export const MILLMERE_SPAWN:HubPosition=[0,-7,1.2];
export const MILLMERE_ROOMS=['Public reading','Passage/stairs'] as const;
export type MillmereRoom=typeof MILLMERE_ROOMS[number];
export const MILLMERE_POINTS={
 'public-records':{at:[-8,-6,1.2] as HubPosition,room:'Public reading' as MillmereRoom},
 departure:{at:[0,-7,1.2] as HubPosition,room:'Passage/stairs' as MillmereRoom},
};
export type MillmereStation=keyof typeof MILLMERE_POINTS;
export type MillmereStage=0|1|2;
export type MillmereProgress={version:1;position:HubPosition;space:'records';floor:0;stage:MillmereStage;visitedRooms:MillmereRoom[]};
export type MillmereReply={message:string;stage:MillmereStage;open?:'map'};
export const MILLMERE_WALL_BOXES:readonly (readonly number[])[]=[[-12,0,.25,18],[-2,-7.3,.25,3.4],[-2,-.5,.25,7.800000000000001],[-2,6.800000000000001,.25,4.4],[-6.6,-9,10.8,.25],[6.600000000000001,-9,10.8,.25],[-7,-1,10,.25],[7,-1,10,.25],[2,-7.3,.25,3.4],[2,-.5,.25,7.800000000000001],[2,6.800000000000001,.25,4.4],[12,0,.25,18],[-6.45,9,11.1,.25],[6.449999999999999,9,11.1,.25]];
export const MILLMERE_CLOSED_DOORS:readonly (readonly number[])[]=[[2,-5,.12,1.2],[-2,4,.12,1.2],[2,4,.12,1.2],[0,-9,2.4,.12],[0,9,1.8,.12]];
export function millmereRoomAt([x,n,h]:HubPosition):MillmereRoom|null {
 if(h!==1.2||n< -9||n>=9)return null;
 if(x>=-2&&x<2)return 'Passage/stairs';
 if(x>=-12&&x< -2&&n< -1)return 'Public reading';
 return null;
}
export function millmerePositionAllowed(p:unknown,radius=.37):p is HubPosition {
 if(!finiteHubPosition(p)||!Number.isFinite(radius)||radius<0)return false;
 const [x,n,h]=p;if(h!==1.2||Math.abs(x)>12-radius||Math.abs(n)>9-radius||!millmereRoomAt(p as HubPosition))return false;
 const overlap=([cx,cn,w,d]:readonly number[])=>(x>=cx-w/2&&x<=cx+w/2&&n>=cn-d/2&&n<=cn+d/2)||Math.hypot(x-Math.max(cx-w/2,Math.min(cx+w/2,x)),n-Math.max(cn-d/2,Math.min(cn+d/2,n)))<radius-1e-8;
 return !MILLMERE_WALL_BOXES.some(overlap)&&!MILLMERE_CLOSED_DOORS.some(overlap);
}
export function nearMillmereStation(station:MillmereStation,p:HubPosition){
 if(!Object.prototype.hasOwnProperty.call(MILLMERE_POINTS,station)||!millmerePositionAllowed(p))return false;
 const point=MILLMERE_POINTS[station],d=Math.hypot(p[0]-point.at[0],p[1]-point.at[1]);
 if(millmereRoomAt(p)!==point.room||d>2.2)return false;
 const steps=Math.max(1,Math.ceil(d/.05));
 for(let i=0;i<=steps;i++)if(!millmerePositionAllowed([p[0]+(point.at[0]-p[0])*i/steps,p[1]+(point.at[1]-p[1])*i/steps,1.2],.05))return false;
 return true;
}
export function normalizeMillmere(input:unknown):MillmereProgress{
 const raw=input&&typeof input==='object'?input as Partial<MillmereProgress>:{};
 const position=raw.version===1&&millmerePositionAllowed(raw.position)?raw.position:MILLMERE_SPAWN;
 const stage=(raw.version===1&&[0,1,2].includes(raw.stage??-1)?raw.stage:0) as MillmereStage;
 const visitedRooms=[...new Set(raw.version===1&&Array.isArray(raw.visitedRooms)?raw.visitedRooms.filter((room):room is MillmereRoom=>(MILLMERE_ROOMS as readonly unknown[]).includes(room)):[])];
 return {version:1,position:[...position],space:'records',floor:0,stage,visitedRooms};
}
export function millmereEligible(p:ExpeditionProfile){
 const w=p.world;
 return Boolean(w?.at==='millmere'&&w.visited.includes('millmere')&&w.completed.includes('WAY-03')&&!w.journey&&!p.checkpoint&&!p.riverJourney&&!p.caravanJourney&&normalizeRiverArrival(p,p.riverArrival));
}
export type RecordsHouseAtlasStatus='needs-river'|'earned-away'|'ready'|'notices-read'|'complete'|'journey-active';
/** Presentation only: use the existing retained arrival and public visit rules. */
export function recordsHouseAtlasStatus(p:ExpeditionProfile):RecordsHouseAtlasStatus{
 const w=p.world;
 if(w?.journey||p.checkpoint||p.riverJourney||p.caravanJourney)return 'journey-active';
 if(!normalizeRiverArrival(p,p.riverArrival))return 'needs-river';
 if(!millmereEligible(p))return 'earned-away';
 const stage=normalizeMillmere(w?.settlements?.millmere).stage;
 return stage===2?'complete':stage===1?'notices-read':'ready';
}
export function millmereInteraction(profile:ExpeditionProfile,station:MillmereStation,position:HubPosition):{profile:ExpeditionProfile;reply:MillmereReply}{
 const world=profile.world??freshWorld(),local=normalizeMillmere(world.settlements?.millmere);
 const deny=(message:string)=>({profile,reply:{message,stage:local.stage}});
 if(!millmereEligible(profile))return deny('Complete the outward river arrival before visiting the Records House.');
 if(!nearMillmereStation(station,position))return deny('Move closer in the public room to use this station.');
 let stage=local.stage,message:string,open:MillmereReply['open'];
 if(station==='public-records'){
  if(stage===0)stage=1;
  message='Public notices checked. Wheel pits and locked sluice works are hazardous. Return to the exit when ready.';
 }else{
  if(stage===1)stage=2;
  message=stage===2?'Records visit complete. Return to the atlas.':'Return to the atlas; the public notices can be checked on another visit.';
  open='map';
 }
 const next=normalizeMillmere({...local,stage,position,visitedRooms:[...local.visitedRooms,MILLMERE_POINTS[station].room]});
 return {profile:JSON.stringify(next)===JSON.stringify(local)?profile:{...profile,world:{...world,settlements:{...world.settlements,millmere:next}}},reply:{message,stage,...(open?{open}:{})}};
}
