import {useEffect,useRef,useState,useSyncExternalStore} from 'react';
import type {createExpeditionStore,StoreSnapshot} from './profile';
import {caravanHostStatus,caravanExitDisposition,openOwnedCaravanPanel,recoverOwnedCaravanPanel,exitOwnedCaravanPanel,caravanEncounterLease,type CaravanEncounterLease,type OwnedCaravanPanel} from './caravan-panel.mjs';
import {Platform,Pressable,ScrollView,StyleSheet,Text,View} from 'react-native';

// This view is deliberately independent of the world route selector. The
// parent must supply an already-reserved session panel and exact durable
// arrival acknowledgement. Do not enable WAY-08 until both hosts own it.
type Choice={id:string;label:string};
type Stop={stop:number;measured:number;added:number;before:number;after:number;containers:number};
type Board={status:'active'|'complete'|'lost'|'cancelled';step:number;
 water:readonly number[];waterTotal:number;feed:number;cargo:number;load:number;capacity:number;fatigue:number;
 inspected:boolean;reserveUsed:boolean;stops:readonly Stop[];reason:string|null;
 stage:{title:string;description:string;choices:readonly Choice[]}|null};
export type CaravanPanelSnapshot={revision:number;phase:string;runId:string;board:Board;
 canChoose:boolean;canRetry:boolean;canSettle:boolean;canLeave:boolean};
export type CaravanPanelController={
 getSnapshot:()=>CaravanPanelSnapshot;subscribe:(listener:()=>void)=>()=>void;
 choose:(token:CaravanPanelSnapshot,action:string)=>Promise<boolean>;
 retry:(token:CaravanPanelSnapshot)=>Promise<boolean>;
 finish:(token:CaravanPanelSnapshot)=>Promise<boolean>;leave:(token:CaravanPanelSnapshot)=>boolean;
};
function Action({label,onPress,disabled=false,quiet=false}:{label:string;onPress:()=>void;disabled?:boolean;quiet?:boolean}){
 return <Pressable accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled}
  onPress={onPress} style={({pressed})=>[styles.action,quiet&&styles.quiet,disabled&&styles.disabled,pressed&&styles.pressed]}>
  <Text style={[styles.actionText,quiet&&styles.quietText]}>{label}</Text>
 </Pressable>;
}
function Meter({label,value,max}:{label:string;value:number;max:number}){
 return <View style={styles.meter}>
  <Text style={styles.small}>{label} · {value}/{max}</Text>
  <View style={styles.track} pointerEvents="none"><View style={[styles.fill,{width:`${Math.min(100,Math.max(0,value/max*100))}%`}]}/></View>
 </View>;
}
export function CaravanBoardView({controller,onExit,onRecover,onExplore,canInteract=()=>true}:{controller:CaravanPanelController;onExit:(token:CaravanPanelSnapshot)=>void;onRecover:()=>void;onExplore?:(token:CaravanPanelSnapshot)=>void;canInteract?:()=>boolean}){
 const s=useSyncExternalStore(controller.subscribe,controller.getSnapshot,controller.getSnapshot),b=s.board;
 const busy=s.phase==='saving'||s.phase==='settling';
 const terminal=b.status!=='active';
 const status=s.phase==='settled'?'Journey record saved.':s.phase==='closed'?'Checkpoint retained.':
  busy?'Saving the exact journey record…':s.phase==='retry'||s.phase==='settle-retry'?'Save not acknowledged. Retry the same record.':
  s.phase==='conflict'?'The journey record changed. Reopen from saved progress.':
  b.status==='complete'?'Inspection complete. Confirm the saved arrival.':
  b.status==='lost'?'Journey failed. Confirm return to Millmere.':
  b.status==='cancelled'?'Journey cancelled. Confirm return to Millmere.':'Choose the next caravan action.';
 return <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
  <Text style={styles.eyebrow}>WAY-08 · CARAVAN JOURNAL</Text>
  <Text accessibilityRole="header" style={styles.title}>Millmere to Ossara</Text>
  <Text style={styles.subtitle}>200 km · 12 planning days · includes storm reserve</Text>
  <View style={styles.card}>
   <Text style={styles.section}>Itinerary decisions · {Math.min(9,b.step)}/9</Text>
   <View style={styles.progress} pointerEvents="none">{Array.from({length:9},(_,i)=><View key={i} style={[styles.segment,i<b.step&&styles.done]}/>)}</View>
   <Meter label="Load" value={b.load} max={b.capacity}/>
   <Meter label="Animal fatigue" value={b.fatigue} max={4}/>
   <Text style={styles.section}>Water · {b.waterTotal} units</Text>
   <View style={styles.containers}>{b.water.map((units,i)=><View key={i} style={styles.container}><Text style={styles.small}>Vessel {i+1}</Text><Meter label="Water" value={units} max={3}/></View>)}</View>
   <Text style={styles.body}>Feed {b.feed} · Cargo {b.cargo}</Text>
   <Text style={styles.small}>Harness: {b.inspected?'checked':'pending'} · Storm reserve: {b.reserveUsed?'used':'available'}</Text>
  </View>
  <View style={styles.card}>
   <Text accessibilityRole="header" style={styles.section}>{b.stage?.title??(b.status==='complete'?'Arrival inspection':b.status==='cancelled'?'Cancelled':'Journey interrupted')}</Text>
   <Text style={styles.body}>{b.stage?.description??b.reason??'The journey record awaits confirmation.'}</Text>
   <Text accessibilityLiveRegion="polite" style={styles.notice}>{status}</Text>
   {onExplore&&s.canChoose&&<Action quiet label="Explore local encounter" onPress={()=>{if(canInteract())onExplore(s);}}/>}
   {b.stage?.choices.map(c=><Action key={c.id} label={c.label} quiet={c.id==='cancel'} disabled={!s.canChoose} onPress={()=>{if(canInteract())void controller.choose(s,c.id);}}/>)}
   {s.canRetry&&<Action label="Retry exact save" onPress={()=>{if(canInteract())void controller.retry(s);}}/>}
   {s.canSettle&&<Action label={b.status==='complete'?'Confirm arrival at Ossara':'Confirm return to Millmere'} onPress={()=>{if(canInteract())void controller.finish(s);}}/>}
   {s.canLeave&&<Action quiet label="Leave at saved checkpoint" onPress={()=>{if(canInteract())onExit(s);}}/>}
   {s.phase==='conflict'&&<Action quiet label="Reopen saved journey" onPress={()=>{if(canInteract())onRecover();}}/>}
   {s.phase==='settled'&&<Action label="Return to world" onPress={()=>{if(canInteract())onExit(s);}}/>}
   {terminal&&s.phase!=='settled'&&<Text style={styles.small}>Opening this journal does not award travel days or access.</Text>}
  </View>
  {b.stops.length>0&&<View style={styles.card}><Text accessibilityRole="header" style={styles.section}>Measured water ledger</Text>{b.stops.map(stop=><Text key={stop.stop} style={styles.body}>Stop {stop.stop} · measured {stop.measured} · loaded {stop.added} · {stop.before} → {stop.after} units</Text>)}</View>}
 </ScrollView>;
}

type EncounterSurface={dispose:()=>void;readonly ready:boolean};
type EncounterOptions={seed:number;stage:number;supplies:CaravanEncounterLease['supplies'];canInteract:()=>boolean;onError:(message:string)=>void;onReady:()=>void;action:CaravanEncounterLease['localAction'];onAction:(propId:string,actionId:string)=>void};
declare global {interface Window {madgerMountCaravanEncounter?:(host:HTMLElement,options:EncounterOptions,signal:AbortSignal)=>EncounterSurface;}}
let encounterLoad:Promise<void>|null=null;
function loadEncounter(){
 if(window.madgerMountCaravanEncounter)return Promise.resolve();
 if(!encounterLoad)encounterLoad=new Promise<void>((resolve,reject)=>{
  const script=document.createElement('script');script.type='module';script.src='/blackroot/caravan-stage.mjs?v=way08-20261229-1';
  const fail=()=>{encounterLoad=null;script.remove();reject(Error('The bundled caravan encounter could not load.'));};
  script.onload=()=>window.madgerMountCaravanEncounter?resolve():fail();
  script.onerror=fail;document.head.appendChild(script);
 });
 return encounterLoad;
}
function CaravanEncounterView({lease,canInteract,onBack,onAction}:{lease:CaravanEncounterLease;canInteract:()=>boolean;onBack:()=>void;onAction:(propId:string,actionId:string)=>void}){
 const [ready,setReady]=useState(false),[error,setError]=useState(''),[attempt,setAttempt]=useState(0);
 const latest=useRef(canInteract),latestAction=useRef(onAction);useEffect(()=>{latest.current=canInteract;latestAction.current=onAction;},[canInteract,onAction]);
 useEffect(()=>{
  if(Platform.OS!=='web')return;
  const controller=new AbortController();let surface:EncounterSurface|null=null;
  const live=()=>!controller.signal.aborted&&lease.isCurrent();
  const fail=(message:string)=>{if(live()){setReady(false);setError(message);}};
  void loadEncounter().then(()=>{
   if(!live())return;
   const host=document.getElementById('madger-caravan-encounter-host');
   if(!host||!window.madgerMountCaravanEncounter)throw Error('The caravan viewport is unavailable.');
   const mounted=window.madgerMountCaravanEncounter(host,{seed:lease.seed,stage:lease.stage,supplies:lease.supplies,
    canInteract:()=>live()&&latest.current(),action:lease.localAction,onAction:(propId,actionId)=>{if(live()&&latest.current())latestAction.current(propId,actionId);},onReady:()=>{if(live())setReady(true);},onError:fail},controller.signal);
   if(!live())mounted.dispose();else surface=mounted;
  }).catch(e=>fail(e instanceof Error?e.message:'The caravan scene could not start.'));
  return()=>{try{controller.abort();}finally{surface?.dispose();}};
 },[lease,attempt]);
 return <View style={styles.encounterScreen}>
  <View style={styles.encounterHeader}><Text accessibilityRole="header" style={styles.section}>Local encounter · {lease.stage+1}/9</Text>
   <Action quiet label="Return to caravan journal" onPress={onBack}/></View>
  <View style={styles.encounterViewport}>
   <View nativeID="madger-caravan-encounter-host" style={StyleSheet.absoluteFill}/>
   {(!ready||error)?<View pointerEvents="box-none" style={styles.encounterStatus}>
    <Text accessibilityLiveRegion="polite" style={styles.notice}>{error||'Preparing the local encounter…'}</Text>
    {error?<Action label="Retry encounter graphics" onPress={()=>{if(lease.isCurrent()&&canInteract()){setReady(false);setError('');setAttempt(a=>a+1);}}}/>:null}
   </View>:null}
  </View>
  <Text style={styles.encounterFooter}>Vessels: {lease.supplies.water.map((units,i)=>`${i+1}: ${units}/3`).join(' · ')} · Feed {lease.supplies.feed} · Cargo {lease.supplies.cargo} · Load {lease.supplies.load}/{lease.supplies.capacity}{'\n'}Walk or orbit freely. Inspect the harness, water stop, shelter or arrival ledger for its journal action, or return to the journal for all choices. Local movement does not advance the journey.</Text>
 </View>;
}

// The host is only for a durably restored reservation or the exact pending
// acknowledgement. It does not reserve a new route, manufacture an arrival,
// or grant access from a map selection. Opening is an explicit player input.
type CaravanStore=ReturnType<typeof createExpeditionStore>;
export function CaravanRecoveryHost({store,saved,canInteract,onExit}:{store:CaravanStore;saved:StoreSnapshot;canInteract:()=>boolean;onExit:(token:StoreSnapshot,runId:string)=>boolean}){
 const [panel,setPanel]=useState<OwnedCaravanPanel|null>(null);
 const [encounter,setEncounter]=useState<CaravanEncounterLease|null>(null);
 const owner=useRef<OwnedCaravanPanel|null>(null),recovering=useRef(false);
 useEffect(()=>()=>{owner.current?.dispose();owner.current=null;},[]);
 const close=()=>{owner.current?.dispose();owner.current=null;setEncounter(null);setPanel(null);};
 const status=caravanHostStatus(saved);
 const open=()=>{
  if(!canInteract()||owner.current||recovering.current||saved!==store.getSnapshot()||status.kind!=='journal')return;
  const next=openOwnedCaravanPanel(store);if(next){owner.current=next;setPanel(next);}
 };
 const recover=()=>{
  if(!canInteract()||owner.current||recovering.current||saved!==store.getSnapshot()||status.kind!=='recover')return;
  recovering.current=true;void recoverOwnedCaravanPanel(store,saved).finally(()=>{recovering.current=false;});
 };
 const leave=(token:StoreSnapshot,runId:string)=>{
  if(!canInteract()||token!==store.getSnapshot()||!caravanExitDisposition(token,runId))return false;
  return onExit(token,runId);
 };
 // Discard an invalid lease before committing a view. This guarded render reset
 // terminates on null and prevents an old encounter from reopening after rollback.
 if(encounter&&!encounter.isCurrent())setEncounter(null);
 if(panel&&encounter&&encounter.isCurrent())return <CaravanEncounterView lease={encounter} canInteract={canInteract} onBack={()=>setEncounter(null)} onAction={(propId,actionId)=>{if(!canInteract()||owner.current!==panel||!encounter.isCurrent()||encounter.localAction?.prop!==propId||encounter.localAction.id!==actionId)return;void encounter.chooseLocalAction(propId,actionId);setEncounter(null);}}/>;
 if(panel)return <CaravanBoardView controller={panel} canInteract={canInteract} onRecover={close}
 onExplore={Platform.OS==='web'?token=>{
  if(!canInteract()||owner.current!==panel)return;
  const lease=caravanEncounterLease(store,panel,token);if(lease)setEncounter(lease);
 }:undefined} onExit={token=>{
  if(owner.current!==panel)return;
  if(exitOwnedCaravanPanel(store,panel,token,leave)&&owner.current===panel)close();
 }}/>;
 const canLeave=status.runId!==null&&caravanExitDisposition(saved,status.runId)==='checkpoint';
 return <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
  <Text style={styles.eyebrow}>WAY-08 · CARAVAN RECORD</Text>
  <Text accessibilityRole="header" style={styles.title}>Millmere to Ossara</Text>
  <View style={styles.card}>
   <Text accessibilityLiveRegion="polite" style={styles.body}>{status.kind==='saving'?'Waiting for the exact save acknowledgement.':status.kind==='recover'?'The caravan record is in memory. Retry the same save before continuing.':status.kind==='journal'?'Continue your recorded caravan decisions.':status.kind==='settled'?'Your journey outcome is saved.':'The caravan record cannot be safely opened. No progress has been granted.'}</Text>
   {status.kind==='recover'&&<Action label="Retry exact caravan save" onPress={recover}/>}
   {status.kind==='journal'&&<Action label="Open saved caravan journal" onPress={open}/>}
   {canLeave&&<Action quiet label="Leave expedition at saved checkpoint" onPress={()=>{if(status.runId)leave(saved,status.runId);}}/>}
   {status.kind==='settled'&&<Action label="Return to world" onPress={()=>{if(status.runId)leave(saved,status.runId);}}/>}
  </View>
 </ScrollView>;
}

const styles=StyleSheet.create({
 encounterScreen:{flex:1,backgroundColor:'#10251F'},encounterHeader:{padding:10,gap:8},encounterViewport:{flex:1,minHeight:180},
 encounterStatus:{position:'absolute',top:0,right:0,bottom:0,left:0,alignItems:'center',justifyContent:'center',padding:16,gap:8,backgroundColor:'#10251FCC'},
 encounterFooter:{padding:10,color:'#B8CEC1',fontSize:13,lineHeight:18},
 screen:{flex:1,backgroundColor:'#10251F'},content:{padding:16,paddingBottom:32,gap:12,maxWidth:680,width:'100%',alignSelf:'center'},
 eyebrow:{fontSize:12,fontWeight:'700',letterSpacing:1.5,color:'#D7B375'},title:{fontSize:26,fontWeight:'800',color:'#F9EED6'},subtitle:{color:'#B8CEC1',fontSize:14},
 card:{padding:14,gap:10,borderWidth:1,borderColor:'#557261',borderRadius:12,backgroundColor:'#1A342B'},
 section:{color:'#F9EED6',fontSize:17,fontWeight:'700'},body:{color:'#F9EED6',fontSize:15,lineHeight:22},small:{color:'#C0D2C5',fontSize:12},notice:{color:'#FFD078',fontSize:14,lineHeight:21},
 progress:{flexDirection:'row',gap:4},segment:{flex:1,height:6,borderRadius:3,backgroundColor:'#50665D'},done:{backgroundColor:'#FFD078'},
 meter:{gap:4},track:{height:7,borderRadius:4,backgroundColor:'#0B1D17',overflow:'hidden'},fill:{height:7,backgroundColor:'#8AE5C7'},
 containers:{flexDirection:'row',gap:6},container:{flex:1,minWidth:0,padding:8,gap:5,backgroundColor:'#243F35',borderRadius:6},
 action:{minHeight:48,paddingVertical:12,paddingHorizontal:14,borderRadius:8,backgroundColor:'#FFD078',justifyContent:'center'},
 actionText:{color:'#10251F',fontSize:15,fontWeight:'700'},quiet:{backgroundColor:'#36574A',borderWidth:1,borderColor:'#7D9F8D'},quietText:{color:'#F9EED6'},disabled:{opacity:.48},pressed:{opacity:.8}
});
