import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AppState, BackHandler, PanResponder, type GestureResponderEvent, type PanResponderGestureState, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter, type ErrorBoundaryProps } from 'expo-router';
import { GLView, type ExpoWebGLRenderingContext } from 'expo-gl';
import { LinearGradient } from 'expo-linear-gradient';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { expeditionStorage, installNativeGameStorage, nativeGameHost } from '@/game/expedition/native-host';
import { pausedCausewayDrawDue, renderAction, renderObservationInterval, renderObservationKey, renderSnapshot, type RenderedSnapshot } from '@/game/expedition/render-observation';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { Asset } from 'expo-asset';
import { nativeTextureSource } from '@/game/expedition/native-asset';
import { activateHero, canActivateHero, advance, availableForks, begin, buildOvergrownCourse, burst, chooseFork, chooseUpgrade, environmentZone, resolveChamber, CHAMBERS, createClock, MAJOR_FORKS, SUB_FORKS, freshOvergrownExpedition, HERO_SHARD_TARGET, LEGACY_HERO_SHARD_TARGET, jump, nearbyHint, pause, resume, burrow, steer, TRACK_LENGTH, ZONES, type Expedition, type GameEvent, type Route, type Upgrade } from '@/game/expedition/core';
import { type GuidedPassageResult, createExpeditionStore, confirmRoadExit, roadActivityReady, roadResumeReady, roadDecisionReady, roadDecisionContinuation, upgradeCost, freshWorld, PLACES, travelSeed, routeById, destination, riverMapDeparture, normalizeHub, normalizeLatchford, normalizeReedbank, normalizeMillmere, millmereEligible, recordsHouseAtlasStatus, type ExpeditionProfile, type MetaUpgrade, type RouteId, type PlaceId } from '@/game/expedition/profile';
import { buildExpeditionCourse, transitBoardForJourney, transitBoardPresentation } from '@/game/expedition/transit-boards';
import { ExpeditionScene } from '@/game/expedition/scene';
import { createWebExpeditionScene } from '@/game/expedition/web-renderer';
import type { GL } from '@/game/expedition/gl';
import { createExpeditionAudio, type ExpeditionAudio } from '@/game/expedition/audio';
import { COMPANION_IDS, COMPANIONS } from '@/game/expedition/companions';
import { WorldMap } from '@/game/expedition/world-map';
import { remainingAtlasIntent, type AtlasTravelIntent } from '@/game/expedition/atlas-plan';
import { BurrowHub } from '@/game/expedition/burrow-hub';
import { LatchfordSettlement } from '@/game/expedition/latchford-settlement';
import { ReedbankKitchen } from '@/game/expedition/reedbank-kitchen';
import { MillmereRecords } from '@/game/expedition/millmere-records';
import { RiverVoyage } from '@/game/expedition/river-voyage';
import { CaravanRecoveryHost } from '@/game/expedition/caravan-board-view';
import { caravanSurfaceRequired,caravanExitDisposition } from '@/game/expedition/caravan-panel.mjs';
import type { StoreSnapshot } from '@/game/expedition/profile';
import type { RiverJourney } from '@/game/expedition/river-journey';
import type { RiverState } from '@/game/expedition/river';
import { riverCheckpointConfirmed } from '@/game/expedition/river-boundary';
import type { SettlementPlace } from '@/game/expedition/settlement-boundary';
const WEB_GL_PROPS=Platform.OS==='web'?{webglContextAttributes:{alpha:false,antialias:false,depth:true,stencil:false,preserveDrawingBuffer:false,powerPreference:'high-performance' as const}}:{};
const THEME={gold:'#FFD078',cream:'#F9EED6',ink:'#071813',muted:'#B8CEC1',mint:'#8AE5C7',red:'#FFAC92'};
type Icon=React.ComponentProps<typeof MaterialCommunityIcons>['name'];
type Command='left'|'right'|'jump'|'burrow'|'burst'|'pause';
type AtlasReceipt={mode:'atlas'|'gate';from:PlaceId;serial:number;intent:AtlasTravelIntent|null};
type SettlementReceipt={place:SettlementPlace};
function roadKeyboardCommand(event:KeyboardEvent,mode:Expedition['mode'],covered:boolean):Command|undefined{
 // Road controls must not intercept browser shortcuts, assistive controls,
 // editable focus, synthetic events or input owned by another world surface.
 if(covered||!event.isTrusted||event.defaultPrevented||event.repeat||event.ctrlKey||event.altKey||event.metaKey||event.isComposing)return;
 if(mode!=='countdown'&&mode!=='running'&&mode!=='paused')return;
 const target=event.target as HTMLElement|null;
 if(target?.isContentEditable||target?.closest?.('input,textarea,select,[role="textbox"],[role="combobox"],[role="spinbutton"],[role="slider"]')||(event.key===' '&&target?.closest?.('button,[role=button]')))return;
 switch(event.key){
  case 'ArrowLeft':case 'a':return 'left';
  case 'ArrowRight':case 'd':return 'right';
  case 'ArrowUp':case 'w':case ' ':return 'jump';
  case 'ArrowDown':case 's':return 'burrow';
  case 'b':return 'burst';
  case 'p':case 'Escape':return 'pause';
  default:return undefined;
 }
}
const JOURNAL=[
 ...CHAMBERS.map(c=>({id:c.id,name:c.name,hint:c.clue,reward:c.supplies+' or a hero fragment; +8 coins and +2 relics'})),
 ...[...MAJOR_FORKS,...Object.values(SUB_FORKS).flat()].map(option=>({id:option.id,name:option.name,hint:option.description,reward:option.reward+' · '+option.risk.toLowerCase()+' risk'})),
 {id:'hollow',name:'Root Hollow',hint:'Claw marks hide a low entrance.',reward:'A safe alternate route, relics and an extra life.'},
 {id:'workshop',name:'Hidden Workshop',hint:'Look above the ordinary path.',reward:'Choose a lasting run upgrade and collect 500 bonus points.'},
 {id:'sealed-vault',name:'Sealed Vault',hint:'A key is useful farther ahead.',reward:'1,800 points, relics, restored grit and an extra life.'},
 {id:'grotto',name:'Crystal Passage',hint:'Another low opening waits in the final world.',reward:'A second shortcut, rare relics and a life reserve.'},
 {id:'finish-vault',name:'Expedition Treasure',hint:'Reach the last stretch.',reward:'A large treasure bonus before the finish.'},
];
function snapshotRun(s:Expedition){return {...s,used:[],secrets:[...s.secrets],companions:{snow:{...s.companions.snow},gorilla:{...s.companions.gorilla},bot:{...s.companions.bot}}};}
/** Crisp dual-pass icon: one-pixel contact depth, never a distant ghost shadow. */
function RaisedGlyph({name,size=26,color=THEME.cream,depth='#061812'}:{name:Icon;size?:number;color?:string;depth?:string}){
 return <View pointerEvents="none" style={{width:size+5,height:size+5,alignItems:'center',justifyContent:'center'}}>
  <MaterialCommunityIcons name={name} size={size} color={depth} style={{position:'absolute',top:3,left:3}}/>
  <MaterialCommunityIcons name={name} size={size} color={color} style={{position:'absolute',top:2,left:2}}/>
 </View>;
}
function Button({label,icon,onPress,disabled=false,secondary=false,small=false}:{label:string;icon?:Icon;onPress:()=>void;disabled?:boolean;secondary?:boolean;small?:boolean}){
 return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{disabled}} disabled={disabled} onPress={onPress} style={({pressed})=>[styles.button,secondary&&styles.secondary,small&&styles.smallButton,disabled&&styles.disabled,pressed&&styles.buttonPressed]}>
  <LinearGradient pointerEvents="none" colors={secondary?['#487E69','#1C513F','#103528']:['#FFF0B1','#FFCD65','#D99630']} start={{x:0,y:0}} end={{x:1,y:1}} style={[StyleSheet.absoluteFill,styles.buttonFace]}/>
  {icon?<RaisedGlyph name={icon} size={small?18:22} color={secondary?'#F8F0D5':THEME.ink} depth={secondary?'#071A13':'#B17A35'}/>:null}
  <Text selectable={false} style={[styles.buttonText,secondary&&styles.secondaryText,small&&styles.smallButtonText,styles.embossedText]}>{label}</Text>
 </Pressable>;
}
function IconButton({name,label,onPress,selected=false,disabled=false}:{name:Icon;label:string;onPress:()=>void;selected?:boolean;disabled?:boolean}){
 return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{selected,disabled}} disabled={disabled} onPress={onPress} style={({pressed})=>[styles.iconButton,selected&&styles.iconSelected,disabled&&styles.disabled,pressed&&styles.buttonPressed]}>
  <LinearGradient pointerEvents="none" colors={selected?['#83B591','#497457','#1D4533']:['#517F6F','#224B3C','#0D281F']} start={{x:0,y:0}} end={{x:1,y:1}} style={[StyleSheet.absoluteFill,styles.buttonFace]}/>
  <RaisedGlyph name={name} size={22} color={THEME.cream}/>
 </Pressable>;
}
/** Lobby-only navigation. Retain the original accessible names and guards.
 * The shorter visible names let two 44+ dp touch targets fit on a 320 dp phone.
 * Surface progress in the launcher, without opening or changing the save.
 */
function LobbyTile({label,icon,title,detail,onPress,disabled=false}:{label:string;icon:Icon;title:string;detail:string;onPress:()=>void;disabled?:boolean}){
 return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityHint={detail} accessibilityState={{disabled}} disabled={disabled} onPress={onPress} style={({pressed})=>[styles.lobbyTile,disabled&&styles.disabled,pressed&&styles.buttonPressed]}>
  <MaterialCommunityIcons name={icon} size={21} color={THEME.gold}/>
  <View style={styles.tileCopy}>
   <Text style={styles.tileTitle}>{title}</Text>
   <Text style={styles.tileDetail}>{detail}</Text>
  </View>
 </Pressable>;
}
export function ErrorBoundary({retry}:ErrorBoundaryProps){return <View style={styles.errorScreen}><MaterialCommunityIcons name="image-broken-variant" size={48} color={THEME.gold}/><Text style={styles.dialogTitle}>The 3D view did not start.</Text><Text style={styles.body}>Your original game and saved scores have not been changed. Retry the scene, or return to the Burrow.</Text><Button label="Retry 3D view" onPress={retry}/></View>;}
function createRoadPan(){let steps=0,steered=false,cancelled=true,axis:''|'x'|'y'='';
  let command:(action:Command)=>void=()=>{};
  const reset=()=>{steps=0;steered=false;cancelled=false;axis='';};
  // A second contact can change the gesture centroid even after it is lifted.
  // Never turn that mixed gesture into lane changes or a release-time jump.
  const multiple=(e:GestureResponderEvent,g:PanResponderGestureState)=>g.numberActiveTouches>1||(e.nativeEvent.touches?.length??0)>1;
  const invalid=(g:PanResponderGestureState)=>!Number.isFinite(g.dx)||!Number.isFinite(g.dy);
  const responder=PanResponder.create({
   onMoveShouldSetPanResponder:(_,g)=>Math.abs(g.dx)>12||Math.abs(g.dy)>12,
   onPanResponderGrant:(e,g)=>{reset();cancelled=multiple(e,g);},
   onPanResponderStart:(e,g)=>{if(multiple(e,g))cancelled=true;},
   onPanResponderMove:(e,g)=>{
    if(multiple(e,g)||invalid(g))cancelled=true;
    if(cancelled)return;
    if(!axis&&Math.max(Math.abs(g.dx),Math.abs(g.dy))>18)axis=Math.abs(g.dx)>Math.abs(g.dy)?'x':'y';
    if(axis!=='x')return;
    const target=Math.max(-2,Math.min(2,Math.trunc(g.dx/36)));
    while(steps!==target){const dir=target>steps?1:-1;command(dir>0?'right':'left');steps+=dir;steered=true;}
   },
   onPanResponderRelease:(e,g)=>{
    if(!cancelled&&!multiple(e,g)&&!invalid(g)&&Math.max(Math.abs(g.dx),Math.abs(g.dy))>=24){
     if(axis==='y'||(!axis&&Math.abs(g.dy)>Math.abs(g.dx)))command(g.dy<0?'jump':'burrow');
     else if(!steered)command(g.dx<0?'left':'right');
    }
    reset();
   },
   onPanResponderTerminate:reset,
  });
  // Input is subscribed after render. Retiring/replacing a handler also
  // invalidates an in-flight gesture: a late release cannot trigger a jump.
  return {responder,bind(next:(action:Command)=>void){
   const binding=(action:Command)=>next(action);command=binding;reset();cancelled=true;
   return ()=>{if(command===binding){command=()=>{};reset();cancelled=true;}};
  }};
}
// Called only by a validated departure input, never by the render path.
function createRunIdentity(routeId?:RouteId){
 const rawSeed=(Date.now()^Math.floor(Math.random()*0xffffffff))>>>0,seed=routeId?travelSeed(rawSeed,routeId):rawSeed,id=`expedition-${Date.now()}-${seed}`;
 return {seed,id};
}
export default function ExpeditionScreen(){
 installNativeGameStorage();
 const router=useRouter(),insets=useSafeAreaInsets();
 const [store]=useState(()=>createExpeditionStore(expeditionStorage));
 const saved=useSyncExternalStore(store.subscribe,store.getSnapshot,store.getSnapshot);
 // Initialize synchronously before any callback can observe these refs;
 // HUD rerenders must not reconstruct and discard the 614-item lobby course.
 const runRef=useRef<Expedition>(null!);
 const courseRef=useRef<ReturnType<typeof buildOvergrownCourse>>(null!),clockRef=useRef<ReturnType<typeof createClock>>(null!);
 if(runRef.current===null)runRef.current=freshOvergrownExpedition(4242,'lobby');
 if(courseRef.current===null)courseRef.current=buildOvergrownCourse(4242);
 if(clockRef.current===null)clockRef.current=createClock();
 const sceneRef=useRef<(ExpeditionScene&{setAtlasIdle?:(idle:boolean)=>void})|null>(null),audioRef=useRef<ExpeditionAudio|null>(null);
 const contextGeneration=useRef(0);
 const booted=useRef(false),mounted=useRef(true),foreground=useRef(AppState.currentState==='active'&&(Platform.OS!=='web'||(typeof document==='undefined'||!document.hidden)&&(typeof window==='undefined'||window.__madgerNativeActive!==false))),focused=useRef(true);
 const appActive=useRef(AppState.currentState==='active'),nativeActive=useRef(typeof window==='undefined'||window.__madgerNativeActive!==false),pageHidden=useRef(false);
 const preferences=useRef({sound:true,calm:false,music:true});
 const visualTime=useRef(0),lastFrame=useRef<number|null>(null),raf=useRef<number|null>(null),lastSnapshot=useRef(0),lastSave=useRef(0),lastFinish=useRef(-10000),finishedBanked=useRef('');
 const terminalVisualStart=useRef<{id:string;generation:number;time:number}|null>(null);
 const frameTask=useRef<((timestamp:number)=>void)|null>(null),frameTicket=useRef(0);
 const decisionReceipt=useRef<{expected:string;acknowledged:boolean|null;mode:'running'|'countdown';kind:'choice'|'support'}|null>(null);
 // A scheduled callback belongs to exactly one live canvas and lifecycle.
 // Cancellation invalidates even a callback already queued by the host.
 const cancelFrame=useCallback(()=>{
  frameTicket.current++;
  const pending=raf.current;raf.current=null;
  if(pending!==null)cancelAnimationFrame(pending);
 },[]);
 const retireFrame=useCallback(()=>{frameTask.current=null;cancelFrame();},[cancelFrame]);
 const scheduleFrame=useCallback(()=>{
  const task=frameTask.current;
  if(!task||!mounted.current||!sceneRef.current||!foreground.current||!focused.current||raf.current!==null)return;
  const ticket=++frameTicket.current;
  raf.current=requestAnimationFrame(timestamp=>{
   if(ticket!==frameTicket.current)return;
   frameTicket.current++;raf.current=null;
   if(mounted.current&&sceneRef.current&&foreground.current&&focused.current&&frameTask.current===task)task(timestamp);
  });
 },[]);
 const needsDraw=useRef(true),lastDrawn=useRef<{id:string;mode:Expedition['mode']|null;calm:boolean;at:number}>({id:'',mode:null,calm:false,at:0});
 const lastDrawMs=useRef(0),rendererEvidence=useRef('');
 const renderedSnapshot=useRef<RenderedSnapshot|null>(null),renderedFrames=useRef(0),lastObservation=useRef(0),lastObservedAction=useRef('');
 const [ui,setUi]=useState(()=>snapshotRun(freshOvergrownExpedition(4242,'lobby')));
 const [boundaryView,setBoundaryView]=useState<{state:Expedition|null;kind:'choice'|'support'|null}>({state:null,kind:null});
 const [ready3d,setReady3d]=useState(false),[renderError,setRenderError]=useState<string|null>(null),[contextKey,setContextKey]=useState(0),[journal,setJournal]=useState(false),[crew,setCrew]=useState(false),[shop,setShop]=useState(false);
 const [mapReceipt,setMapReceipt]=useState<AtlasReceipt|null>(null),mapOwner=useRef<AtlasReceipt|null>(null);
 const atlasIntent=useRef<AtlasTravelIntent|null>(null),mapSerial=useRef(0);
 const worldMap=mapReceipt?.mode??false;
 // Each opening gets a distinct receipt, even if React batches close/reopen.
 // The synchronous owner revokes queued callbacks before the next render.
 const setWorldMap=useCallback((mode:false|'atlas'|'gate')=>{
  let receipt:AtlasReceipt|null=null;
  if(mode){
   const profile=store.getSnapshot().profile,from=profile.world?.at??'burrow';
   if(atlasIntent.current)atlasIntent.current=remainingAtlasIntent(atlasIntent.current,from,recordsHouseAtlasStatus(profile));
   receipt={mode,from,serial:++mapSerial.current,intent:atlasIntent.current};
  }
  mapOwner.current=receipt;setMapReceipt(receipt);
 },[store]);
 const [settlementReceipt,setSettlementReceipt]=useState<SettlementReceipt|null>(null),settlementOwner=useRef<SettlementReceipt|null>(null);
 const hubOpen=settlementReceipt?.place==='burrow',latchfordOpen=settlementReceipt?.place==='latchford',reedbankOpen=settlementReceipt?.place==='reedbank',millmereOpen=settlementReceipt?.place==='millmere';
 const setSettlement=useCallback((place:SettlementPlace|null)=>{
  const receipt=place?{place}:null;
  settlementOwner.current=receipt;setSettlementReceipt(receipt);
 },[]);
 // The atlas is a full-screen planning surface. Keep the hidden idle road
 // viewport responsive without submitting an animated PBR scene every frame.
 const atlasVisible=useRef(false);
 useEffect(()=>{atlasVisible.current=Boolean(worldMap);needsDraw.current=true;},[worldMap]);
 const [riverScreen,setRiverScreen]=useState<RiverJourney|null>(null),riverOwner=useRef<RiverJourney|null>(null);
 const riverActive=riverScreen??saved.profile.riverJourney;
 const [caravanScreen,setCaravanScreen]=useState(false),caravanOwner=useRef(false),caravanExitRequested=useRef(false);
 const caravanRequired=caravanSurfaceRequired(saved),caravanActive=caravanRequired||caravanScreen;
 const [uiHint,setUiHint]=useState('');
 const [banner,setBanner]=useState<{text:string;kind:GameEvent['kind'];at:number}|null>(null);
 const bannerTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
 const publish=useCallback(()=>{if(mounted.current){const run=runRef.current;setUi(snapshotRun(run));setUiHint(nearbyHint(run,courseRef.current));
  // Only stationary decision/recovery states need the exact full serialized sample.
  // Event and simulation guards continue to check the authoritative live refs.
  const state=['paused','fork','chamber','upgrade'].includes(run.mode)?JSON.parse(JSON.stringify(run)) as Expedition:null;
  const kind=decisionReceipt.current?.kind??null;
  setBoundaryView(previous=>state===null&&previous.state===null&&kind===previous.kind?previous:{state,kind});}},[]);
 const checkpoint=useCallback(()=>{const s=runRef.current;if(!s.finished&&s.mode!=='ready')return store.checkpoint(s);return Promise.resolve(true);},[store]);
 const onEvents=useCallback((events:GameEvent[])=>{
  if(!events.length)return;const s=runRef.current;
  sceneRef.current?.events(events,s,preferences.current.calm);audioRef.current?.events(events,environmentZone(s));
  const important=events.filter(e=>e.text&&!['coin','step','land','jump','slide'].includes(e.kind)).at(-1);
  if(important&&mounted.current){setBanner({text:important.text,kind:important.kind,at:Date.now()});if(bannerTimer.current)clearTimeout(bannerTimer.current);bannerTimer.current=setTimeout(()=>{if(mounted.current)setBanner(null);},important.kind==='zone'?2400:1800);}
  if(Platform.OS!=='web'){
   if(events.some(e=>e.kind==='hit'))void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(()=>{});
   else if(events.some(e=>['secret','revive','upgrade'].includes(e.kind)))void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(()=>{});
  }
 },[]);
 const stopAndSave=useCallback(()=>{pause(runRef.current);decisionReceipt.current=null;audioRef.current?.active(false);clockRef.current.accumulator=0;lastFrame.current=null;const saved=checkpoint();publish();return saved;},[checkpoint,publish]);
 // AppState, the host and document visibility are independent vetoes.
 // A late positive hint cannot clear another source's suspension.
 const syncForeground=useCallback(()=>{
  const active=appActive.current&&nativeActive.current&&!pageHidden.current&&(Platform.OS!=='web'||typeof document==='undefined'||!document.hidden);
  if(active===foreground.current)return;
  foreground.current=active;lastFrame.current=null;needsDraw.current=true;
  if(!active){cancelFrame();stopAndSave();}else scheduleFrame();
 },[stopAndSave,cancelFrame,scheduleFrame]);
 // A queued callback can arrive after document.hidden changes but before
 // visibilitychange is delivered. Only a live negative signal is acted on here;
 // a positive signal must still pass the independent lifecycle vetoes.
 const roadForegroundNow=useCallback(()=>{
  if(!foreground.current)return false;
  if(Platform.OS==='web'&&typeof document!=='undefined'&&document.hidden){syncForeground();return false;}
  return true;
 },[syncForeground]);
 // A live road sample must be retried through its own checkpoint, not
 // followed by a generic write that could acknowledge an older profile.
 const retryRoadSave=useCallback(()=>{
  const saved=store.getSnapshot();
  if(saved.saving)return;
  const s=runRef.current;
  if(saved.ready&&!s.finished&&s.mode!=='ready'){void stopAndSave();return;}
  void store.retry();
 },[stopAndSave,store]);
 // Ref-based ownership also protects input queued before the error UI rerenders.
 const command=useCallback((action:Command)=>{
  const s=runRef.current,save=store.getSnapshot();
  // Diagnostic only: distinguish a delivered jump command, a live ownership veto
  // and a physics rejection. No new bridge, input path, or acceptance evidence.
  const observeJump=action==='jump'&&Boolean(nativeGameHost());
  const jumpState=()=>({mode:s.mode,time:s.time,distance:s.distance,lane:s.lane,y:s.y,vy:s.vy,groundHeight:s.groundHeight??0,slide:s.slide,jumpAt:s.lastJumpAt,jumpBuffer:s.jumpBuffer});
  const before=observeJump?jumpState():null,receivedAt=observeJump?Date.now():0;
  const reportJump=(veto:string|null,takeoff:boolean)=>{
   if(!before)return;
   try{console.info('MADGER_OFFLINE_JUMP_COMMAND',JSON.stringify({receivedAt,runId:s.id,veto,takeoff,before,after:jumpState()}));}catch{/* A diagnostic sink cannot change input handling. */}
  };
  // Keep the same short-circuit order, including the live foreground check.
  const veto=!save.ready?'save-not-ready':save.error?'save-error':save.caravanWritePending?'caravan-write':save.profile?.caravanJourney!==undefined?'caravan-owner':!focused.current?'unfocused':!sceneRef.current?'no-scene':raf.current===null?'no-frame':!roadForegroundNow()?'background':decisionReceipt.current&&action!=='pause'?'decision':null;
  if(veto){reportJump(veto,false);return;}
  const events:GameEvent[]=[];
  if(action==='pause'){if(s.mode==='running'||s.mode==='countdown')stopAndSave();else if(roadResumeReady(save,s)){resume(s);lastFrame.current=null;audioRef.current?.active(true,environmentZone(runRef.current));}publish();return;}
  if(action==='left')steer(s,-1);if(action==='right')steer(s,1);if(action==='jump')jump(s,events);if(action==='burrow')burrow(s,events);if(action==='burst')burst(s,events);
  if(observeJump)reportJump(null,events.some(e=>e.kind==='jump'));
  onEvents(events);publish();
 },[onEvents,publish,stopAndSave,store,roadForegroundNow]);
 useEffect(()=>{mounted.current=true;const audio=createExpeditionAudio();audioRef.current=audio;void store.init();return()=>{mounted.current=false;contextGeneration.current++;retireFrame();if(bannerTimer.current)clearTimeout(bannerTimer.current);pause(runRef.current);if(!runRef.current.finished&&runRef.current.mode!=='ready')void store.checkpoint(runRef.current);audio.dispose();audioRef.current=null;sceneRef.current?.dispose();sceneRef.current=null;store.dispose();};},[store,retireFrame]);
 useEffect(()=>{
  preferences.current={sound:saved.profile.settings.sound,calm:saved.profile.settings.calm,music:saved.profile.settings.music};
  audioRef.current?.settings(preferences.current.sound,preferences.current.music);
  if(saved.ready&&!booted.current){booted.current=true;const checkpoint=saved.profile.checkpoint;if(checkpoint){runRef.current=JSON.parse(JSON.stringify(checkpoint)) as Expedition;courseRef.current=buildExpeditionCourse(checkpoint);sceneRef.current?.setCourse(courseRef.current);publish();}}
 },[saved.ready,saved.profile.settings,saved.profile.checkpoint,publish]);
 useFocusEffect(useCallback(()=>{focused.current=true;lastFrame.current=null;needsDraw.current=true;scheduleFrame();return()=>{focused.current=false;cancelFrame();stopAndSave();};},[stopAndSave,cancelFrame,scheduleFrame]));
 useEffect(()=>{
  const state=AppState.addEventListener('change',next=>{appActive.current=next==='active';syncForeground();});
  const back=BackHandler.addEventListener('hardwareBackPress',()=>{if(['running','countdown'].includes(runRef.current.mode)){stopAndSave();return true;}return false;});
  const onHide=()=>syncForeground();
  const onPageHide=()=>{pageHidden.current=true;syncForeground();};
  const onPageShow=()=>{pageHidden.current=false;syncForeground();};
  const lifecycle=(event:Event)=>{nativeActive.current=(event as CustomEvent<{active:boolean}>).detail.active===true;syncForeground();};
  const web=Platform.OS==='web'&&typeof window!=='undefined'&&typeof document!=='undefined',host=Boolean(nativeGameHost());
  if(web){document.addEventListener('visibilitychange',onHide);window.addEventListener('pagehide',onPageHide);window.addEventListener('pageshow',onPageShow);}
  if(host){nativeActive.current=window.__madgerNativeActive!==false;window.addEventListener('madger-native-lifecycle',lifecycle);}
  appActive.current=AppState.currentState==='active';syncForeground();
  return()=>{state.remove();back.remove();if(web){document.removeEventListener('visibilitychange',onHide);window.removeEventListener('pagehide',onPageHide);window.removeEventListener('pageshow',onPageShow);}if(host)window.removeEventListener('madger-native-lifecycle',lifecycle);};
 },[stopAndSave,syncForeground]);
 useEffect(()=>{
  if(Platform.OS!=='web'||typeof window==='undefined')return;
  const onKey=(event:KeyboardEvent)=>{
   const action=roadKeyboardCommand(event,runRef.current.mode,Boolean(caravanActive||riverActive||hubOpen||latchfordOpen||reedbankOpen||millmereOpen||worldMap||journal||crew||shop));
   if(!action)return;
   event.preventDefault();command(action);
  };
  window.addEventListener('keydown',onKey);return()=>window.removeEventListener('keydown',onKey);
 },[command,caravanActive,riverActive,hubOpen,latchfordOpen,reedbankOpen,millmereOpen,worldMap,journal,crew,shop]);
 // The responder is a stable external input source; only effects subscribe.
 const [pan]=useState(createRoadPan);
 useEffect(()=>pan.bind(command),[pan,command]);

 const frame=useCallback(function tick(timestamp:number){
  if(!mounted.current||!sceneRef.current||!focused.current||!roadForegroundNow())return;
  const ownerSnapshot=store.getSnapshot();
  if(ownerSnapshot.caravanWritePending||ownerSnapshot.profile?.caravanJourney!==undefined){retireFrame();return;}
  const seconds=lastFrame.current===null?0:(timestamp-lastFrame.current)/1000;lastFrame.current=timestamp;
  const s=runRef.current,events:GameEvent[]=[];
  if(foreground.current&&focused.current){
   const was=s.mode;
   const decision=decisionReceipt.current;
   if(decision){
    const status=roadDecisionContinuation(store.getSnapshot(),s,decision.expected,decision.acknowledged,decision.mode);
    // Discard wall time while waiting; neither physics nor support timers advance.
    lastFrame.current=null;clockRef.current.accumulator=0;
    if(status!=='hold'){
     decisionReceipt.current=null;
     if(status==='reject')pause(s);
     publish();
    }
   }
   const saveBlocked=(was==='running'||was==='countdown')&&Boolean(store.getSnapshot().error);
   // A known storage failure must stop physics before the next step, even
   // if React has not yet published the save-error overlay. The existing
   // paused transition checkpoints this exact state once, never every frame.
   if(saveBlocked){pause(s);clockRef.current.accumulator=0;lastFrame.current=null;}
   // New PBR materials may compile in a long first frame. The starting
   // tutorial is guaranteed to have no hazards before metre 63. Discard a
   // warm-up time gap only in that verified hazard-free opening, so no unseen
   // damage or distance is ever simulated. Keep the 400ms protective pause
   // everywhere else, including all forks and difficult subpaths.
   const introWarmup=!decision&&!saveBlocked&&was==='running'&&s.board==='overgrown'&&s.distance<53&&seconds>.4;
   if(!decision&&!saveBlocked&&seconds>.4&&(was==='running'||was==='countdown')&&!introWarmup){try{console.warn('MADGER_EXPEDITION_FRAME_STALL',JSON.stringify({frameMs:Math.round(seconds*1000),drawMs:Math.round(lastDrawMs.current),phase:was,...sceneRef.current.stats}));}catch{/* Diagnostics must not prevent the protective simulation pause. */}}
   if(introWarmup){try{console.info('MADGER_INTRO_GPU_WARMUP',Math.round(seconds*1000));}catch{/* Warm-up policy is independent of logging. */}}
   if(!decision&&!saveBlocked&&(was==='running'||was==='countdown'))advance(s,courseRef.current,(was==='countdown'&&seconds>.4)||introWarmup?0:seconds,clockRef.current,events);
   // The atlas can cover a banked result after a settlement visit as well
   // as the lobby. Once the final reaction has actually played, retain a
   // quiet result backdrop even when the atlas closes. Avoid immediately
   // restarting continuous PBR work underneath the completed result dialog.
   // Track *visual* time, not wall time: slow frames or a covered atlas must
   // not cut off the 1.1s reaction. A new run or renderer gets its own budget.
   const terminal=s.finished&&(s.mode==='won'||s.mode==='lost');
   if(terminal){
    const presentation=terminalVisualStart.current;
    if(!presentation||presentation.id!==s.id||presentation.generation!==contextGeneration.current)
     terminalVisualStart.current={id:s.id,generation:contextGeneration.current,time:visualTime.current};
   }else terminalVisualStart.current=null;
   const settledResult=terminal&&terminalVisualStart.current!==null&&visualTime.current-terminalVisualStart.current.time>=1.25;
   const atlasIdle=typeof sceneRef.current.setAtlasIdle==='function'&&
    (settledResult||(atlasVisible.current&&(s.mode==='ready'||s.mode==='won'||s.mode==='lost')));
   if(!decision&&!atlasIdle&&(s.mode==='ready'||s.mode==='running'||s.mode==='countdown'||s.mode==='won'||s.mode==='lost'))visualTime.current+=Math.min(seconds,.075);
   // Let the final reaction finish; do not continue physics after completion.
   if(s.finished&&finishedBanked.current!==s.id){finishedBanked.current=s.id;lastFinish.current=timestamp;void store.finish(s);}
   audioRef.current?.active(!decision&&(s.mode==='running'||s.mode==='countdown'||s.mode==='upgrade'||((s.mode==='won'||s.mode==='lost')&&timestamp-lastFinish.current<1250)),environmentZone(s));
   onEvents(events);
   if(!decision&&(s.mode==='running'||s.mode==='countdown')&&timestamp-lastSave.current>2500){lastSave.current=timestamp;checkpoint();}
   if((s.mode==='upgrade'||s.mode==='fork'||s.mode==='chamber')&&was!==s.mode)checkpoint();
   if(s.mode==='paused'&&was!=='paused'){audioRef.current?.active(false);checkpoint();}
   if(((s.mode==='running'||s.mode==='countdown')&&timestamp-lastSnapshot.current>80)||was!==s.mode){lastSnapshot.current=timestamp;publish();}
   // A paused run has no changing geometry. Redraw once for state, settings,
   // layout, or lifecycle changes. WAY02 additionally refreshes the actual frozen viewport at a bounded cadence.
   const calm=preferences.current.calm,previous=lastDrawn.current;
   // Refresh real idle pixels at a bounded cadence behind the atlas; the
   // first draw, changed state, settings and active gameplay are never throttled.
   const continuous=s.mode!=='paused'&&s.mode!=='upgrade'&&s.mode!=='fork'&&s.mode!=='chamber'&&(!atlasIdle||performance.now()-previous.at>=500);
   if(continuous||needsDraw.current||previous.id!==s.id||previous.mode!==s.mode||previous.calm!==calm||pausedCausewayDrawDue(s,previous.at,performance.now())){
    try{const started=performance.now();sceneRef.current.setAtlasIdle?.(atlasIdle);sceneRef.current.draw(s,visualTime.current,calm);const completedAt=performance.now();renderedSnapshot.current={at:Date.now(),...renderSnapshot(s,nearbyHint(s,courseRef.current))};
     // Observe this completed draw, never a future simulation state. The
     // detached snapshot has no input, save setter or concealed course data.
     if(typeof window!=='undefined')(window as Window&{madgerRenderedExpedition?:RenderedSnapshot&{frameAt:number;renderedFrames:number;contextGeneration:number}}).madgerRenderedExpedition={...renderedSnapshot.current,frameAt:completedAt,renderedFrames:++renderedFrames.current,contextGeneration:contextGeneration.current};
     lastDrawMs.current=performance.now()-started;needsDraw.current=false;lastDrawn.current={id:s.id,mode:s.mode,calm,at:completedAt};// A failed diagnostic sink is not a failed draw. Consume the attempt before emission.
     try{const proof=sceneRef.current.stats as Record<string,unknown>;const proofKey=s.route+':'+Math.floor(s.distance/50);if(nativeGameHost()&&proof.madgerRig==='authored-3d'&&rendererEvidence.current!==proofKey){rendererEvidence.current=proofKey;console.info('MADGER_OFFLINE_RENDER',JSON.stringify({renderer:window.madgerActiveRenderer,distance:Math.floor(s.distance),route:s.route,...proof}));}}catch{/* Missing proof remains missing; QA still requires genuine evidence. */}}catch(error){retireFrame();try{stopAndSave();}finally{setRenderError(error instanceof Error?error.message:'The 3D view was interrupted.');setReady3d(false);}try{console.error('MADGER_RENDER_FRAME_ERROR',error);}catch{/* Diagnostic failure cannot revive the frame loop. */}return;}
   }
   // Observe submitted pixels without querying the expensive WebView accessibility
   // tree. The separate current/rendered snapshots expose stale or mismatched
   // scenes; live acceptance still requires fresh actual draw and pixel evidence.
   // Frozen geometry is reused between actual draws; a heartbeat never claims to be a draw.
   if(nativeGameHost()&&renderedSnapshot.current){const key=renderObservationKey(s);
    if(timestamp-lastObservation.current>=renderObservationInterval(s,renderedSnapshot.current.hint)||key!==lastObservedAction.current){lastObservation.current=timestamp;lastObservedAction.current=key;try{const current=renderSnapshot(s,nearbyHint(s,courseRef.current));console.info('MADGER_OFFLINE_FRAME',JSON.stringify({observedAt:Date.now(),rendered:renderedSnapshot.current,current}));}catch{/* Never invent a receipt or stop the animation loop for a failed diagnostic. */}}
   }
  }
  scheduleFrame();
 },[checkpoint,onEvents,publish,stopAndSave,store,scheduleFrame,retireFrame,roadForegroundNow]);
 const contextLost=useCallback(()=>{contextGeneration.current++;retireFrame();raf.current=null;stopAndSave();setReady3d(false);setRenderError('The graphics context was interrupted. Your run is paused.');},[stopAndSave,retireFrame]);
 // A retired canvas can finish loading after Retry, context loss or hub
 // travel. Only the latest live request owns the scene and animation loop.
 const context=useCallback(async (gl:ExpoWebGLRenderingContext)=>{
  if(!mounted.current||caravanOwner.current||caravanSurfaceRequired(store.getSnapshot()))return;
  const generation=++contextGeneration.current;
  const current=()=>mounted.current&&contextGeneration.current===generation&&!caravanOwner.current&&!caravanSurfaceRequired(store.getSnapshot());
  let scene:ExpeditionScene|null=null;
  try{
   retireFrame();
   raf.current=null;setReady3d(false);
   const previous=sceneRef.current;sceneRef.current=null;
   // A replacement canvas can arrive without a context-lost event. Retire
   // active simulation at its exact checkpoint before loading another scene.
   // A context-lost event may already have paused it; do not save twice.
   if(previous){try{if(runRef.current.mode==='running'||runRef.current.mode==='countdown')stopAndSave();}finally{previous.dispose();}}
   scene=Platform.OS==='web'?await createWebExpeditionScene(gl as unknown as GL):new ExpeditionScene(gl as unknown as GL);
   if(!current())return;
   if(Platform.OS!=='web'){
    const portrait=await nativeTextureSource(Asset.fromModule(require('../../assets/images/madger-mascot-native.png')));
    if(!current())return;
    scene.renderer.setMadgerPortrait(portrait);
    const atlas=await nativeTextureSource(Asset.fromModule(require('../../assets/expedition-world/forest-atlas.png')));
    const surfaces=await Promise.all([
     require('../../assets/expedition-world/forest_ground_04.jpg'),require('../../assets/expedition-world/bark_brown_02.jpg'),require('../../assets/expedition-world/aerial_grass_rock.jpg'),
    ].map(module=>nativeTextureSource(Asset.fromModule(module))));
    if(!current())return;
    scene.renderer.setWorldAssets(require('../../assets/expedition-world/meshes.json'),atlas,surfaces);
   }
   if(!current())return;
   scene.setCourse(courseRef.current);
   scene.draw(runRef.current,visualTime.current,preferences.current.calm);
   if(nativeGameHost()&&(window.madgerActiveRenderer!=='pbr'||(scene.stats as Record<string,unknown>).madgerRig!=='authored-3d'))throw new Error('The authored 3D world is unavailable. No simplified scene will be substituted.');
   // Clear evidence belonging to the retired renderer before publishing a new frame.
   renderedSnapshot.current=null;rendererEvidence.current='';lastObservedAction.current='';lastObservation.current=0;
   needsDraw.current=true;lastFrame.current=null;
   sceneRef.current=scene;scene=null;
   setRenderError(null);setReady3d(true);frameTask.current=frame;scheduleFrame();
  }catch(error){
   if(current()){setRenderError(error instanceof Error?error.message:'3D graphics could not start.');setReady3d(false);try{console.error('MADGER_RENDER_START_ERROR',error);}catch{/* Preserve the original initialization error and recovery UI. */}}
  }finally{
   // Failed or superseded loads never retain a second WebGL scene.
   scene?.dispose();
  }
 },[frame,retireFrame,scheduleFrame,stopAndSave,store]);
 useEffect(()=>{if(caravanActive||riverActive||hubOpen||latchfordOpen||reedbankOpen||millmereOpen||ready3d||renderError)return;const timer=setTimeout(()=>{if(mounted.current&&!sceneRef.current)setRenderError('The 3D graphics context did not become available.');},45000);return()=>clearTimeout(timer);},[ready3d,renderError,contextKey,hubOpen,latchfordOpen,reedbankOpen,millmereOpen,riverActive,caravanActive]);
 // Only one heavy 3D scene is alive. Android uses this bundled web
 // screen inside its offline native host, not a remote page.
 const closeWorldMap=useCallback(()=>{setWorldMap(false);store.cancelGateDeparture();},[store,setWorldMap]);
 const closeOwnedMap=(receipt:AtlasReceipt|null)=>{if(receipt&&mapOwner.current===receipt)closeWorldMap();};
 // Lobby presses are not settlement-exit or river-arrival receipts. An old
 // lobby callback must never replace the current gate atlas or cover active play.
 const openLobbyAtlas=()=>{
  const snapshot=store.getSnapshot(),s=runRef.current;
  if(!mounted.current||!focused.current||!roadForegroundNow()||!snapshot.ready||
     snapshot.caravanWritePending||snapshot.profile.caravanJourney!==undefined||snapshot.profile.riverJourney||snapshot.profile.checkpoint||snapshot.profile.world?.journey||
     riverActive||!ready3d||!sceneRef.current||raf.current===null||
     mapOwner.current||(s.mode!=='ready'&&!s.finished))return;
  setWorldMap('atlas');
 };
 const forgetAtlasIntent=(receipt:AtlasReceipt|null)=>{if(receipt&&mapOwner.current===receipt)atlasIntent.current=null;};
 // A queued lobby press must not replace a suspended or already retired canvas.
 const settlementEntryReady=useCallback(()=>Boolean(mounted.current&&ready3d&&!riverActive&&focused.current&&sceneRef.current&&raf.current!==null&&roadForegroundNow()&&!mapOwner.current&&!settlementOwner.current),[ready3d,riverActive,roadForegroundNow]);
 // The child has already confirmed its durable pose. Recheck the live
 // profile and consume the exact opening before accepting its UI handoff.
 // A rejected handoff must be reported to the child, not leave it locked.
 const acceptSettlementExit=useCallback((receipt:SettlementReceipt|null,place:SettlementPlace)=>{
  if(!mounted.current||!receipt||settlementOwner.current!==receipt||receipt.place!==place)return false;
  const snapshot=store.getSnapshot(),p=snapshot.profile;
  if(!snapshot.ready||snapshot.error||snapshot.saving||snapshot.caravanWritePending||p.caravanJourney!==undefined||p.checkpoint||p.riverJourney||p.world?.journey||
     (p.world?.at??'burrow')!==place||(place==='millmere'&&!millmereEligible(p)))return false;
  setSettlement(null);return true;
 },[store,setSettlement]);
 const enterHub=useCallback(()=>{
  const snapshot=store.getSnapshot(),s=runRef.current,at=snapshot.profile.world?.at??'burrow';
  if(Platform.OS!=='web'||!settlementEntryReady()||!roadActivityReady(snapshot,s)||at!=='burrow')return;
  retireFrame();
  contextGeneration.current++;raf.current=null;sceneRef.current?.dispose();sceneRef.current=null;lastFrame.current=null;setReady3d(false);
  audioRef.current?.active(false);closeWorldMap();setJournal(false);setCrew(false);setShop(false);setSettlement('burrow');
 },[settlementEntryReady,store,closeWorldMap,retireFrame,setSettlement]);
 const leaveHub=useCallback((mode:'close'|'map'|'shop'='close')=>{
  if(!acceptSettlementExit(settlementReceipt,'burrow'))return false;
  lastFrame.current=null;needsDraw.current=true;setContextKey(k=>k+1);
  if(mode==='map')setWorldMap('gate');else closeWorldMap();if(mode==='shop')setShop(true);
  return true;
 },[acceptSettlementExit,settlementReceipt,closeWorldMap,setWorldMap]);
 const enterLatchford=useCallback(()=>{
  const snapshot=store.getSnapshot(),s=runRef.current,world=snapshot.profile.world;
  if(Platform.OS!=='web'||!settlementEntryReady()||!roadActivityReady(snapshot,s)||world?.at!=='latchford')return;
  retireFrame();
  contextGeneration.current++;raf.current=null;sceneRef.current?.dispose();sceneRef.current=null;lastFrame.current=null;setReady3d(false);
  audioRef.current?.active(false);closeWorldMap();setJournal(false);setCrew(false);setShop(false);setSettlement('latchford');
 },[settlementEntryReady,store,closeWorldMap,retireFrame,setSettlement]);
 const leaveLatchford=useCallback((mode:'close'|'map'='close')=>{
  if(!acceptSettlementExit(settlementReceipt,'latchford'))return false;
  lastFrame.current=null;needsDraw.current=true;setContextKey(k=>k+1);
  closeWorldMap();if(mode==='map')setWorldMap('atlas');
  return true;
 },[acceptSettlementExit,settlementReceipt,closeWorldMap,setWorldMap]);
 const enterReedbank=useCallback(()=>{
  const snapshot=store.getSnapshot(),s=runRef.current,world=snapshot.profile.world;
  if(Platform.OS!=='web'||!settlementEntryReady()||!roadActivityReady(snapshot,s)||world?.at!=='reedbank')return;
  retireFrame();
  contextGeneration.current++;raf.current=null;sceneRef.current?.dispose();sceneRef.current=null;lastFrame.current=null;setReady3d(false);
  audioRef.current?.active(false);closeWorldMap();setJournal(false);setCrew(false);setShop(false);setSettlement('reedbank');
 },[settlementEntryReady,store,closeWorldMap,retireFrame,setSettlement]);
 const leaveReedbank=useCallback((mode:'close'|'map'='close')=>{
  if(!acceptSettlementExit(settlementReceipt,'reedbank'))return false;
  lastFrame.current=null;needsDraw.current=true;setContextKey(k=>k+1);
  closeWorldMap();if(mode==='map')setWorldMap('atlas');
  return true;
 },[acceptSettlementExit,settlementReceipt,closeWorldMap,setWorldMap]);
 const enterMillmere=useCallback(()=>{
  const snapshot=store.getSnapshot(),s=runRef.current;
  if(Platform.OS!=='web'||!settlementEntryReady()||!roadActivityReady(snapshot,s)||!millmereEligible(snapshot.profile))return;
  retireFrame();
  contextGeneration.current++;raf.current=null;sceneRef.current?.dispose();sceneRef.current=null;lastFrame.current=null;setReady3d(false);
  audioRef.current?.active(false);closeWorldMap();setJournal(false);setCrew(false);setShop(false);setSettlement('millmere');
 },[settlementEntryReady,store,closeWorldMap,retireFrame,setSettlement]);
 const leaveMillmere=useCallback((mode:'close'|'map'='close')=>{
  if(!acceptSettlementExit(settlementReceipt,'millmere'))return false;
  lastFrame.current=null;needsDraw.current=true;setContextKey(k=>k+1);
  closeWorldMap();if(mode==='map')setWorldMap('atlas');
  return true;
 },[acceptSettlementExit,settlementReceipt,closeWorldMap,setWorldMap]);
 const startRun=(routeId?:RouteId,receipt?:AtlasReceipt|null,intent?:AtlasTravelIntent|null)=>{
  const saved=store.getSnapshot();
  if(riverActive||!roadActivityReady(saved,runRef.current)||!ready3d||!focused.current||!sceneRef.current||raf.current===null||!roadForegroundNow())return;
  if(routeId){
    const from=saved.profile.world?.at??'burrow';
    if(!receipt||mapOwner.current!==receipt||receipt.from!==from||(from==='burrow'&&receipt.mode!=='gate'))return;
   }else if(mapOwner.current)return; // A queued lobby start cannot consume an open atlas.
  const {seed,id}=createRunIdentity(routeId);
  if(routeId==='WAY-03'){
   const current=store.getSnapshot(),s=runRef.current;
   if(Platform.OS!=='web'||!current.profile.world||!riverMapDeparture(current.profile.world)||
      (s.mode!=='ready'&&!s.finished)||!store.departRiver(id,seed))return;
   atlasIntent.current=intent??null;
   return; // The pending river envelope owns the viewport, not a road runner.
  }
  const next=freshOvergrownExpedition(seed,id,saved.profile.heroShards,saved.profile.upgrades,saved.profile.heroUnlocks);
  if(routeId){const route=routeById(routeId),from=saved.profile.world?.at??'burrow',to=route?destination(from,route):null;const board=to?transitBoardForJourney(routeId,from,to):undefined;if(board)next.transitBoard=board;}
  begin(next);
  if(routeId&&!store.depart(next,routeId))return;
  if(routeId)atlasIntent.current=intent??null;
  runRef.current=next;courseRef.current=buildExpeditionCourse(next);sceneRef.current?.setCourse(courseRef.current);clockRef.current=createClock();lastFrame.current=null;lastSave.current=0;finishedBanked.current='';setBanner(null);setJournal(false);setCrew(false);setShop(false);closeWorldMap();audioRef.current?.reset();saveRoadBoundary('countdown');
 };
 const start=()=>startRun();
 const continueRun=()=>{const saved=store.getSnapshot();if(!ready3d||!roadResumeReady(saved,runRef.current)||!focused.current||!sceneRef.current||raf.current===null||!roadForegroundNow())return;resume(runRef.current);lastFrame.current=null;clockRef.current.accumulator=0;audioRef.current?.active(true,environmentZone(runRef.current));publish();};
 // A restored voyage owns the viewport before any hub or road UI. Retain
 // its screen until terminal storage has been confirmed, even when the
 // store has already cleared the in-memory intent.
 useEffect(()=>{
  const live=store.getSnapshot().profile.riverJourney;
  if(!live||riverScreen||riverOwner.current)return;
  riverOwner.current=live;
  retireFrame();
  contextGeneration.current++;raf.current=null;sceneRef.current?.dispose();sceneRef.current=null;lastFrame.current=null;setReady3d(false);setRenderError(null);
  audioRef.current?.active(false);closeWorldMap();setJournal(false);setCrew(false);setShop(false);setSettlement(null);
  setRiverScreen(live);
 },[saved.profile.riverJourney,riverScreen,store,closeWorldMap,retireFrame,setSettlement]);
 const leaveRiver=useCallback((outcome:'docked'|'lost')=>{
  // A settled voyage must own this specific screen and its durable outcome.
  // Consume the receipt synchronously before exposing the replacement atlas.
  if(!mounted.current||!riverScreen||riverOwner.current!==riverScreen)return false;
  const snapshot=store.getSnapshot(),p=snapshot.profile;
  if(!snapshot.ready||snapshot.saving||snapshot.error||p.riverJourney||p.checkpoint||p.world?.journey||!p.completedIds.includes(riverScreen.runId))return false;
  if(outcome==='docked'?(p.world?.at!=='millmere'||!p.world.completed.includes('WAY-03')||p.riverArrival?.runId!==riverScreen.runId):outcome!=='lost'||p.world?.at!=='reedbank')return false;
  riverOwner.current=null;
  // A previous road victory must not reappear as the result of a river voyage.
  runRef.current=freshOvergrownExpedition(4242,'lobby');courseRef.current=buildOvergrownCourse(4242);
  clockRef.current=createClock();lastFrame.current=null;needsDraw.current=true;setContextKey(k=>k+1);
  setBanner(null);publish();setRiverScreen(null);setWorldMap('atlas');return true;
 },[publish,setWorldMap,riverScreen,store]);
 // A restored caravan retires the old road renderer before opening the
 // explicit recovery surface. Retain ownership through terminal ACK even
 // when the optimistic profile has already removed the active envelope.
 useEffect(()=>{
  if(!caravanRequired||caravanOwner.current)return;
  caravanOwner.current=true;caravanExitRequested.current=false;
  retireFrame();contextGeneration.current++;raf.current=null;
  sceneRef.current?.dispose();sceneRef.current=null;lastFrame.current=null;setReady3d(false);setRenderError(null);
  audioRef.current?.active(false);closeWorldMap();atlasIntent.current=null;
  setJournal(false);setCrew(false);setShop(false);setSettlement(null);setCaravanScreen(true);
 },[caravanRequired,retireFrame,closeWorldMap,setSettlement]);
 const caravanCanInteract=useCallback(()=>mounted.current&&focused.current&&roadForegroundNow()&&caravanOwner.current&&!caravanExitRequested.current,[roadForegroundNow]);
 const leaveCaravan=useCallback((token:StoreSnapshot,runId:string)=>{
  if(!caravanCanInteract()||token!==store.getSnapshot()||mapOwner.current||settlementOwner.current||riverOwner.current)return false;
  const disposition=caravanExitDisposition(token,runId);
  if(disposition==='checkpoint'){
   caravanExitRequested.current=true;
   try{const host=nativeGameHost();if(host)host.postMessage(JSON.stringify({type:'exit'}));else router.replace('/legacy');return true;}
   catch{caravanExitRequested.current=false;return false;}
  }
  if(disposition!=='terminal')return false;
  // Consume this surface once. The terminal profile already owns any arrival;
  // this handoff is presentation only and must never call settlement again.
  caravanOwner.current=false;setCaravanScreen(false);
  runRef.current=freshOvergrownExpedition(4242,'lobby');courseRef.current=buildOvergrownCourse(4242);
  clockRef.current=createClock();lastFrame.current=null;needsDraw.current=true;setContextKey(k=>k+1);
  setBanner(null);publish();setWorldMap('atlas');return true;
 },[caravanCanInteract,store,router,publish,setWorldMap]);
 const exitInFlight=useRef(false);
 const riverExitRequested=useRef<RiverJourney|null>(null);
 const exitRiver=useCallback(async(runId:string,state:RiverState)=>{
  // The voyage has already persisted its own boundary. A road save cannot
  // acknowledge this exit, and a delayed receipt cannot retire a newer surface.
  if(!mounted.current||!focused.current||!riverScreen||riverOwner.current!==riverScreen||
     riverScreen.runId!==runId||riverScreen.state.seed!==state.seed||state.mode==='running'||
     mapOwner.current||settlementOwner.current||exitInFlight.current||riverExitRequested.current===riverScreen)return false;
  const snapshot=store.getSnapshot(),p=snapshot.profile;
  const terminalReceipt=!p.riverJourney&&snapshot.ready&&!snapshot.saving&&!snapshot.error&&!p.checkpoint&&!p.world?.journey&&
   p.completedIds.includes(runId)&&
   (state.mode==='docked'?p.world?.at==='millmere'&&p.world.completed.includes('WAY-03')&&p.riverArrival?.runId===runId:
    state.mode==='lost'&&p.world?.at==='reedbank');
  if(!riverCheckpointConfirmed(snapshot,runId,state)&&!terminalReceipt)return false;
  riverExitRequested.current=riverScreen;
  try{
   const host=nativeGameHost();if(host)host.postMessage(JSON.stringify({type:'exit'}));else router.replace('/legacy');return true;
  }catch(error){riverExitRequested.current=null;throw error;}
 },[riverScreen,store,router]);
 const [exitWarning,setExitWarning]=useState(false);
 const exit=useCallback(async()=>{
  // Confirming a road checkpoint is not permission to exit a replacement
  // settlement, voyage or atlas. Keep the exact road surface through the
  // asynchronous save acknowledgement, even if a newer map has since closed.
  const opening=mapSerial.current,generation=contextGeneration.current;
  const ownsRoadExit=()=>mounted.current&&focused.current&&mapSerial.current===opening&&contextGeneration.current===generation&&
   !mapOwner.current&&!settlementOwner.current&&!riverOwner.current&&!caravanOwner.current&&
   !store.getSnapshot().profile.riverJourney&&!store.getSnapshot().profile.caravanJourney&&!store.getSnapshot().caravanWritePending;
  if(exitInFlight.current||!ownsRoadExit())return false;
  exitInFlight.current=true;setExitWarning(false);
  try{
   const confirmed=await confirmRoadExit(store,stopAndSave(),()=>runRef.current);
   if(!ownsRoadExit())return false;
   if(!confirmed){
    if(!store.getSnapshot().error)setExitWarning(true);
    return false;
   }
   const host=nativeGameHost();if(host)host.postMessage(JSON.stringify({type:'exit'}));else router.replace('/legacy');return true;
  }finally{exitInFlight.current=false;}
 },[stopAndSave,router,store]);
 useEffect(()=>{
  if(!nativeGameHost())return;
  const back=()=>{if(caravanActive||riverActive||millmereOpen||hubOpen||latchfordOpen||reedbankOpen)return;if(['running','countdown'].includes(runRef.current.mode)){stopAndSave();return;}if(worldMap){closeWorldMap();return;}if(journal){setJournal(false);return;}if(crew){setCrew(false);return;}if(shop){setShop(false);return;}exit();};
  window.addEventListener('madger-native-back',back);
  return()=>{window.removeEventListener('madger-native-back',back);};
 },[stopAndSave,journal,crew,shop,worldMap,hubOpen,latchfordOpen,reedbankOpen,millmereOpen,exit,closeWorldMap,riverActive,caravanActive]);
 const saveRoadBoundary=(mode:'running'|'countdown'='running',kind:'choice'|'support'='choice')=>{
  const receipt:{expected:string;acknowledged:boolean|null;mode:'running'|'countdown';kind:'choice'|'support'}={expected:JSON.stringify(runRef.current),acknowledged:null,mode,kind};
  decisionReceipt.current=receipt;lastFrame.current=null;clockRef.current.accumulator=0;
  audioRef.current?.active(false);
  // A retired receipt only changes its own object. Lifecycle pause and exit
  // use the existing paused checkpoint boundary; no async callback resumes it.
  void checkpoint().then(written=>{receipt.acknowledged=written;},()=>{receipt.acknowledged=false;});
  publish();
 };
 const upgrade=(choice:Upgrade)=>{const save=store.getSnapshot();if(!roadDecisionReady(save,runRef.current,'upgrade')||!focused.current||!sceneRef.current||raf.current===null||!roadForegroundNow())return;const events:GameEvent[]=[];chooseUpgrade(runRef.current,choice,events);if(runRef.current.mode==='running'){saveRoadBoundary();onEvents(events);}};
 const fork=(choice:Route)=>{const save=store.getSnapshot();if(!roadDecisionReady(save,runRef.current,'fork')||!focused.current||!sceneRef.current||raf.current===null||!roadForegroundNow())return;const events:GameEvent[]=[];if(chooseFork(runRef.current,choice,events)){saveRoadBoundary();onEvents(events);}};
 const [pauseAfterReward,setPauseAfterReward]=useState(false);
 const claimChamber=(choice:'fragment'|'supplies')=>{const save=store.getSnapshot();if(!roadDecisionReady(save,runRef.current,'chamber')||!focused.current||!sceneRef.current||raf.current===null||!roadForegroundNow())return;const events:GameEvent[]=[];if(resolveChamber(runRef.current,choice,events)){if(pauseAfterReward)void stopAndSave();else saveRoadBoundary();onEvents(events);}};
 const summon=(id:'snow'|'gorilla'|'bot')=>{const save=store.getSnapshot();if(decisionReceipt.current||!save.ready||save.error||!focused.current||!sceneRef.current||raf.current===null||!roadForegroundNow())return;const events:GameEvent[]=[];if(activateHero(runRef.current,id,events)){saveRoadBoundary('running','support');onEvents(events);}};
 const buy=(id:MetaUpgrade)=>{const current=store.getSnapshot();if(current.ready&&!current.saving&&!current.error)void store.buy(id);};
 const settings=(change:Partial<ExpeditionProfile['settings']>)=>{if(!store.getSnapshot().error)void store.preferences(change);};
 // A callback from a retired map cannot commit to the next visit. The guide
 // and the road host share the same foreground, save and map ownership checks.
 const acceptGuidedArrival=async(receipt:AtlasReceipt|null,result:GuidedPassageResult,intent:AtlasTravelIntent|null)=>{
  const state=store.getSnapshot();
  if(!receipt||receipt!==mapOwner.current||receipt.mode!=='atlas'||receipt.from!==state.profile.world?.at||
     !mounted.current||!focused.current||!ready3d||!sceneRef.current||raf.current===null||!roadForegroundNow()||
     riverOwner.current||settlementOwner.current||exitInFlight.current||!roadActivityReady(state,runRef.current))return false;
  const saved=await store.finishGuidedPassage(result);
  if(!saved)return false;
  if(receipt===mapOwner.current&&mounted.current){
   atlasIntent.current=intent;setWorldMap('atlas');
  }
  return true;
 };
 const phase=ui.mode,active=['running','countdown'].includes(phase),finished=ui.finished,activityReady=roadActivityReady(saved,ui),readyToPlay=activityReady&&ready3d;
 const decisionSaving=boundaryView.kind!==null;
 const recoveryConfirmed=phase==='paused'&&boundaryView.state!==null&&roadResumeReady(saved,boundaryView.state);
 const decisionConfirmed=(phase==='fork'||phase==='chamber'||phase==='upgrade')&&boundaryView.state!==null&&roadDecisionReady(saved,boundaryView.state,phase);
 const decisionSaveNotice=!decisionConfirmed&&!saved.error?<View><Text accessibilityLiveRegion="polite" style={styles.footnote}>{saved.saving?'Saving decision point…':'Decision point save not confirmed.'}</Text>{!saved.saving?<Button label="Retry decision save" secondary onPress={()=>{if(!store.getSnapshot().saving)void checkpoint();}}/>:null}</View>:null;
 const hint=active?uiHint:'';
 const transit=transitBoardPresentation(ui.transitBoard);
 const compactHud=phase==='running'||phase==='countdown';
 const retryRender=()=>{contextGeneration.current++;stopAndSave();retireFrame();raf.current=null;sceneRef.current?.dispose();sceneRef.current=null;setRenderError(null);setReady3d(false);setContextKey(k=>k+1);};
 if(caravanActive)return <CaravanRecoveryHost store={store} saved={saved} canInteract={caravanCanInteract} onExit={leaveCaravan}/>;
 if(riverActive&&Platform.OS==='web')return <RiverVoyage key={riverActive.runId} journey={riverActive} store={store} calm={saved.profile.settings.calm} saveError={saved.error} onExit={exitRiver} onSettled={leaveRiver}/>;
 if(hubOpen)return <BurrowHub store={store} progress={normalizeHub(saved.profile.world?.hub)} sound={saved.profile.settings.sound} calm={saved.profile.settings.calm} onPosition={store.saveHubPosition} onInteract={store.interactHub} onExit={leaveHub} isSaveBlocked={()=>Boolean(store.getSnapshot().error)} saveError={saved.error}/>;
 if(latchfordOpen)return <LatchfordSettlement store={store} progress={normalizeLatchford(saved.profile.world?.settlements?.latchford)} sound={saved.profile.settings.sound} calm={saved.profile.settings.calm} onPosition={store.saveLatchfordPosition} onInteract={store.interactLatchford} onExit={leaveLatchford} isSaveBlocked={()=>Boolean(store.getSnapshot().error)} saveError={saved.error}/>;
 if(millmereOpen)return <MillmereRecords store={store} progress={normalizeMillmere(saved.profile.world?.settlements?.millmere)} calm={saved.profile.settings.calm} onExit={leaveMillmere} saveError={saved.error}/>;
 if(reedbankOpen)return <ReedbankKitchen store={store} progress={normalizeReedbank(saved.profile.world?.settlements?.reedbank)} sound={saved.profile.settings.sound} calm={saved.profile.settings.calm} onPosition={store.saveReedbankPosition} onInteract={store.interactReedbank} onExit={leaveReedbank} isSaveBlocked={()=>Boolean(store.getSnapshot().error)} saveError={saved.error}/>;
 return <View style={styles.root}>
  <GLView key={contextKey} style={StyleSheet.absoluteFill} onContextCreate={context} onLayout={()=>{needsDraw.current=true;}} msaaSamples={0} {...WEB_GL_PROPS} {...(Platform.OS==='web'?{onContextLost:contextLost}:{})}/>
  <View style={StyleSheet.absoluteFill} {...pan.responder.panHandlers} accessible={false}/>
  <LinearGradient pointerEvents="none" colors={['#061710E6','#06171000']} style={[styles.topShade,{height:insets.top+210}]}/>
  <View pointerEvents="box-none" style={[styles.hud,{top:Math.max(12,insets.top+6)}]}>
   <View style={styles.topRow}><View style={{flex:1}}><Text style={styles.brand}>{transit?.brand??'MADGER / EXPEDITION'}</Text>{saved.profile.world?.journey?<Text style={styles.mini}>{PLACES[saved.profile.world.journey.from].name} → {PLACES[saved.profile.world.journey.to].name}{transit?' · '+transit.km+' km / '+transit.days+' planning days':''}</Text>:null}<Text style={[styles.zone,compactHud&&{display:'none'}]}>{transit?transit.name:ui.board==='overgrown'?'THE OVERGROWN BURROW':ZONES[ui.zone].name}</Text></View>{phase==='ready'?<Pressable accessibilityRole="button" accessibilityLabel="Classic games" onPress={()=>exit()} style={({pressed})=>[styles.classicLink,pressed&&styles.buttonPressed]}>
     <MaterialCommunityIcons name="gamepad-variant" size={18} color={THEME.gold}/>
     <Text style={styles.classicLabel}>Classic games</Text>
    </Pressable>:<IconButton name={active?'pause':phase==='paused'?'play':'home-outline'} label={active?'Pause expedition':phase==='paused'?'Resume expedition':'Classic games'} disabled={phase==='paused'&&(!ready3d||!recoveryConfirmed)} onPress={()=>active||phase==='paused'?command('pause'):exit()}/>}</View>
   {phase!=='ready'?<><View style={styles.scoreRow}><View><Text accessibilityLabel={`Current expedition score ${ui.score}`} style={[styles.score,compactHud&&{fontSize:25}]}>{ui.score.toLocaleString()}</Text><Text accessibilityLabel={`Expedition distance ${Math.floor(ui.distance)} meters; lane ${ui.lane}; ${renderAction(ui)}; route ${ui.route}`} style={styles.mini}>{Math.floor(ui.distance)} / {TRACK_LENGTH} m {transit?' · '+transit.challenge:ui.board==='overgrown'?' · '+(ui.subPath??ui.majorPath??'OVERGROWN'):(ui.route!=='main'?' · SECRET ROUTE':'')}</Text></View><View style={styles.health}><View style={styles.hearts}>{[0,1,2].map(i=><MaterialCommunityIcons key={i} name={i<ui.hp?'heart':'heart-outline'} color={i<ui.hp?THEME.red:'#76958A'} size={23}/>)}</View><Text style={styles.mini}>{ui.lives?`${ui.lives} EXTRA ${ui.lives===1?'LIFE':'LIVES'}`:compactHud?'':'NO LIFE RESERVE'}</Text></View></View><View style={styles.progress}><View style={[styles.progressFill,{width:`${Math.min(100,ui.distance/TRACK_LENGTH*100)}%`}]}/></View><View style={styles.powers}>{ui.shields>0?<Text style={styles.power}>SHIELD ×{ui.shields}</Text>:null}{ui.magnet>0?<Text style={styles.power}>MAGNET {Math.ceil(ui.magnet)}s</Text>:null}{ui.keys>0?<Text style={styles.power}>VAULT KEY</Text>:null}{ui.combo>=8?<Text style={styles.power}>×{1+Math.min(4,Math.floor(ui.combo/8))} COMBO</Text>:null}</View><View style={[styles.companionDock,ui.board==='overgrown'&&{display:'none'}]}>{COMPANION_IDS.map(id=>{const c=ui.companions[id],meta=COMPANIONS[id],present=c.timeLeft>0;return <View key={id} accessible accessibilityRole="text" accessibilityLabel={meta.name+', '+meta.role+', '+(present?Math.ceil(c.timeLeft)+' seconds remaining'+(id==='gorilla'?', '+c.charges+' guard saves':''):'find this companion on the course')} style={[styles.companionCard,present&&{borderColor:meta.color}]}><Text numberOfLines={1} style={[styles.companionName,{color:present?meta.color:THEME.muted}]}>{meta.name}</Text><Text style={styles.companionDetail}>{present?(id==='gorilla'?c.charges+' SAVES · ':'')+Math.ceil(c.timeLeft)+'s':meta.role}</Text><View style={styles.companionMeter}><View style={{height:2,width:(Math.min(100,c.timeLeft/meta.duration*100)+'%') as `${number}%`,backgroundColor:meta.color}}/></View></View>;})}</View></>:null}
   {ui.board==='overgrown'&&phase!=='ready'?<>{!compactHud?<Text style={[styles.mini,{marginTop:6}]}>HERO ENERGY {Math.floor(ui.heroCharge??0)}% · EARN FRAGMENTS TO UNLOCK SUPPORT</Text>:null}<View style={styles.companionDock}>{COMPANION_IDS.map(id=>{const c=ui.companions[id],meta=COMPANIONS[id],unlocked=ui.heroUnlocked?.[id]===true,charged=(ui.heroCharge??0)>=100,present=c.timeLeft>0,ready=saved.ready&&!saved.error&&!decisionSaving&&canActivateHero(ui,id),target=ui.courseRevision===1?LEGACY_HERO_SHARD_TARGET:HERO_SHARD_TARGET,have=(ui.baseShards?.[id]??0)+(ui.heroShards?.[id]??0);return <Pressable key={id} accessibilityRole="button" accessibilityLabel={ready?'Summon '+meta.name:meta.name+' '+(unlocked?'energy '+Math.floor(ui.heroCharge??0)+' percent':'locked '+have+' of '+target+' fragments')} accessibilityState={{disabled:!ready}} disabled={!ready} onPress={()=>summon(id)} style={[styles.companionCard,{minHeight:compactHud?44:56,paddingVertical:compactHud?5:8,borderColor:ready?meta.color:'#627B7160',backgroundColor:ready?'#16483D':'#08231FE8',opacity:ready||present?1:.78}]}><View style={{flexDirection:'row',alignItems:'center',gap:2}}><RaisedGlyph name={id==='snow'?'paw':id==='gorilla'?'shield-check':'chip'} size={14} color={meta.color}/><Text numberOfLines={1} style={[styles.companionName,{color:meta.color,flexShrink:1,fontSize:compactHud?9:10}]}>{meta.name}</Text></View><Text numberOfLines={1} style={styles.companionDetail}>{present?meta.role+' · '+Math.ceil(c.timeLeft)+'s':!unlocked?have+'/'+target+(compactHud?' SHARDS':' RARE SHARDS'):charged?(ready?'SUMMON '+meta.role:'SUPPORT READY'):'ENERGY '+Math.floor(ui.heroCharge??0)+'%'}</Text><View style={styles.companionMeter}><View style={{height:3,width:((present?c.timeLeft/meta.duration*100:unlocked?(ui.heroCharge??0):have/target*100)+'%') as `${number}%`,backgroundColor:meta.color}}/></View></Pressable>;})}</View></>:null}

  </View>
  {banner&&!['ready','paused','upgrade'].includes(phase)?<View pointerEvents="none" style={[styles.banner,{top:Math.max(232,insets.top+221)},banner.kind==='hit'&&styles.badBanner]}><Text accessibilityLiveRegion="polite" style={styles.bannerText}>{banner.text}</Text></View>:null}
  {phase==='countdown'?<View pointerEvents="none" style={styles.countdown}><Text style={styles.countNumber}>{Math.max(1,Math.ceil(ui.countdown))}</Text><Text accessibilityLiveRegion="polite" style={styles.countCaption}>{decisionSaving?'SAVING DEPARTURE':'FOLLOW THE GOLD'}</Text></View>:null}
  {phase==='chamber'&&!renderError?(()=>{const chamber=CHAMBERS.find(c=>c.id===ui.chamber);return chamber?<View style={[styles.resultScrim,{backgroundColor:'#04100A55'}]}><ScrollView contentContainerStyle={[styles.modalScroll,{justifyContent:'flex-end',paddingBottom:Math.max(20,insets.bottom+14)}]}><View style={[styles.dialog,{borderColor:chamber.accent}]}><Text style={styles.eyebrow}>SECRET CHAMBER DISCOVERED</Text><Text style={styles.dialogTitle}>{chamber.name}</Text><Text style={styles.body}>{chamber.story}</Text><Text style={[styles.mini,{color:chamber.accent}]}>EITHER CHOICE: +8 COINS · +2 RELICS · +900 SCORE</Text><Pressable accessibilityRole="checkbox" accessibilityLabel="Pause after claiming reward" accessibilityState={{checked:pauseAfterReward}} aria-checked={pauseAfterReward} onPress={()=>setPauseAfterReward(value=>!value)} style={[styles.settingsRow,{minHeight:44,alignItems:'center'}]}><MaterialCommunityIcons name={pauseAfterReward?'checkbox-marked':'checkbox-blank-outline'} size={24} color={THEME.gold}/><Text style={styles.body}>Pause after claiming reward</Text></Pressable><Button label={'Take '+COMPANIONS[chamber.hero].name+' fragment'} icon="diamond-stone" disabled={!ready3d||!decisionConfirmed} onPress={()=>claimChamber('fragment')}/><Button label="Take survival supplies" icon="medical-bag" secondary disabled={!ready3d||!decisionConfirmed} onPress={()=>claimChamber('supplies')}/><Text style={styles.footnote}>{chamber.supplies}. The world and support timers wait while you choose.</Text>{decisionSaveNotice}</View></ScrollView></View>:null;})():null}
  {phase==='fork'&&ui.board==='overgrown'&&!renderError?<View style={styles.scrim}><ScrollView contentContainerStyle={styles.modalScroll}><View style={styles.dialog}><Text style={styles.eyebrow}>{ui.forkStage===1?'THE OVERGROWN BURROW':'THE PATH DIVIDES AGAIN'}</Text><Text style={styles.dialogTitle}>{ui.forkStage===1?'Choose your destiny.':'Where will you dig next?'}</Text><Text style={styles.body}>Each route is a real branch with its own hazards, collectible fragments, hidden rewards and risk. Your decision changes the course.</Text>{availableForks(ui).map(option=><Pressable key={option.id} accessibilityRole="button" disabled={!ready3d||!decisionConfirmed||(option.id==='ancient-vault'&&ui.keys<1)} accessibilityState={{disabled:!ready3d||!decisionConfirmed||(option.id==='ancient-vault'&&ui.keys<1)}} accessibilityLabel={'Choose '+option.name+', '+option.risk.toLowerCase()+' risk, '+option.reward} onPress={()=>fork(option.id)} style={({pressed})=>[styles.upgrade,pressed&&styles.pressed,{borderColor:option.accent,backgroundColor:'#0F2B25'}]}><LinearGradient pointerEvents="none" colors={['#4E8265','#1A4935','#0C281F']} start={{x:0,y:0}} end={{x:1,y:1}} style={[StyleSheet.absoluteFill,styles.buttonFace]}/><View style={{width:7,alignSelf:'stretch',borderRadius:5,backgroundColor:option.accent}}/><RaisedGlyph name={option.risk==='LOW'?'shield-check':option.risk==='MEDIUM'?'compass-outline':'alert-octagon'} size={28} color={option.accent}/><View style={{flex:1,gap:4}}><Text style={styles.upgradeTitle}>{option.name}</Text><Text style={[styles.mini,{color:option.accent}]}>{option.risk} RISK  /  {option.reward.toUpperCase()}</Text><Text style={styles.body}>{option.description}{option.id==='ancient-vault'?(ui.keys>0?' · KEY READY':' · FIND A KEY IN DEEP BURROW'):''}</Text></View><RaisedGlyph name="chevron-right" size={25} color={option.accent}/></Pressable>)}<Text style={styles.footnote}>No timer. Choose deliberately. The world waits.</Text>{decisionSaveNotice}</View></ScrollView></View>:null}
  {phase==='ready'&&!renderError?<View pointerEvents="box-none" style={[styles.lobby,{paddingBottom:Math.max(15,insets.bottom+10)}]}>
   <LinearGradient pointerEvents="none" colors={['#06171000','#061710ED','#061710']} locations={[0,.25,1]} style={StyleSheet.absoluteFill}/>
   <ScrollView contentContainerStyle={styles.lobbyCopy}>
    <View style={styles.lobbyMeta}>
     <Text style={styles.meta}>BEST {saved.profile.best.toLocaleString()}</Text>
     <Text style={styles.meta}>RELICS {saved.profile.gems}</Text>
     <Text style={styles.meta}>COINS {saved.profile.coins}</Text>
    </View>
    <Text accessibilityRole="header" style={styles.title}>DIG <Text style={{color:THEME.gold}}>DEEPER.</Text></Text>
    <Button label={ready3d?'Start expedition':'Preparing 3D world…'} icon="play" onPress={start} disabled={!readyToPlay}/>
    {Platform.OS==='web'&&(saved.profile.world?.at??'burrow')==='burrow'?<Button label="Enter the 3D Burrow" icon="home-outline" small secondary disabled={!readyToPlay} onPress={enterHub}/>:null}
     {Platform.OS==='web'&&saved.profile.world?.at==='latchford'?<Button label="Enter Latchford" icon="home-outline" small secondary disabled={!readyToPlay} onPress={enterLatchford}/>:null}
     {Platform.OS==='web'&&saved.profile.world?.at==='reedbank'?<Button label="Enter Reedbank Kitchen" icon="home-outline" small secondary disabled={!readyToPlay} onPress={enterReedbank}/>:null}
     {Platform.OS==='web'&&millmereEligible(saved.profile)?<Button label="Enter Millmere Records House" icon="home-outline" small secondary disabled={!readyToPlay} onPress={enterMillmere}/>:null}
    <View style={styles.lobbyGrid}>
     <LobbyTile label="Explore the world map" title="World map" detail={PLACES[saved.profile.world?.at??'burrow'].name} icon="compass-outline" disabled={!saved.ready||!ready3d||Boolean(saved.profile.checkpoint||saved.profile.world?.journey||saved.profile.riverJourney)} onPress={openLobbyAtlas}/>
     <LobbyTile label="Open discovery journal" title="Journal" detail={saved.profile.discoveries.length===1?'1 secret':saved.profile.discoveries.length+' secrets'} icon="book-open-variant" onPress={()=>setJournal(true)}/>
     <LobbyTile label="Visit the Burrow Workshop" title="Workshop" detail="Gear upgrades" icon="hammer-wrench" onPress={()=>setShop(true)}/>
     <LobbyTile label="Hero unlocks" title="Hero unlocks" detail={COMPANION_IDS.filter(id=>saved.profile.heroUnlocks[id]||saved.profile.heroShards[id]>=HERO_SHARD_TARGET).length+' / '+COMPANION_IDS.length+' unlocked'} icon="account-group" onPress={()=>setCrew(true)}/>
    </View>
    <View style={styles.settingsRow}><IconButton name={saved.profile.settings.sound?'volume-high':'volume-off'} label={saved.profile.settings.sound?'Mute sound':'Enable sound'} onPress={()=>settings({sound:!saved.profile.settings.sound})}/><IconButton name={saved.profile.settings.music?'music':'music-off'} label={saved.profile.settings.music?'Mute music':'Enable music'} onPress={()=>settings({music:!saved.profile.settings.music})}/><IconButton name="motion-outline" label="Reduced effects mode" selected={saved.profile.settings.calm} onPress={()=>settings({calm:!saved.profile.settings.calm})}/><Text style={styles.controlsHint}>Swipe up to jump, down to burrow. You can also use the buttons.</Text></View>
   </ScrollView>
  </View>:null}
  {(active||phase==='paused')&&!renderError?<View pointerEvents="box-none" style={[styles.bottom,{bottom:Math.max(10,insets.bottom+6)}]}>{decisionSaving?<Text accessibilityLiveRegion="polite" style={styles.footnote}>{phase==='countdown'?'Saving departure…':boundaryView.kind==='support'?'Saving companion support…':'Saving your choice…'}</Text>:null}{hint&&active&&!decisionSaving?<View pointerEvents="none" style={styles.hint}><MaterialCommunityIcons name="paw" size={15} color={THEME.gold}/><Text style={styles.hintText}>{hint}</Text></View>:null}<View style={styles.controls}>{([['left','chevron-left','LEFT'],['jump','arrow-up-bold','JUMP'],['burst','lightning-bolt','BURST'],['burrow','arrow-collapse-down','BURROW'],['right','chevron-right','RIGHT']] as const).map(([action,icon,label])=><Pressable key={action} accessibilityRole="button" accessibilityLabel={action==='burst'?`Activate burst, ${Math.round(ui.energy)} percent charged`:label} accessibilityState={{disabled:!active||decisionSaving||(action==='burst'&&ui.energy<100)}} disabled={!active||decisionSaving||(action==='burst'&&ui.energy<100)} onPress={Platform.OS==='web'?()=>command(action):undefined} onPressIn={Platform.OS!=='web'?()=>command(action):undefined} style={({pressed})=>[styles.control,action==='burst'&&ui.energy>=100&&styles.burstReady,pressed&&styles.controlPressed]}><LinearGradient pointerEvents="none" colors={action==='burst'&&ui.energy>=100?['#FFF4C4','#EDC16B','#9E641C']:['#62A997','#286354','#0A2422']} start={{x:0,y:0}} end={{x:1,y:1}} style={[StyleSheet.absoluteFill,styles.controlFace]}/>{action==='burst'?<View pointerEvents="none" style={[styles.chargeFill,{height:`${ui.energy}%`}]}/>:null}<RaisedGlyph name={icon} size={28} color={action==='burst'&&ui.energy>=100?THEME.ink:THEME.cream} depth={action==='burst'&&ui.energy>=100?'#A76C26':'#041812'}/><Text style={[styles.controlLabel,action==='burst'&&ui.energy>=100&&{color:THEME.ink},styles.embossedText]}>{action==='burst'&&ui.energy<100?'BURST '+Math.floor(ui.energy)+'%':label}</Text></Pressable>)}</View></View>:null}
  {phase==='paused'&&!renderError?<View style={styles.scrim}><ScrollView contentContainerStyle={styles.modalScroll}><View style={styles.dialog}><Text style={styles.eyebrow}>TAKE A BREATH</Text><Text style={styles.dialogTitle}>{recoveryConfirmed?'Your run is safe.':'Expedition paused.'}</Text><Text style={styles.body}>The course and every trap are paused. Resume when you are ready.</Text><Button label="Resume expedition" icon="play" disabled={!ready3d||!recoveryConfirmed} onPress={continueRun}/>{!recoveryConfirmed&&!saved.saving&&!saved.error?<Button label="Retry recovery save" secondary onPress={retryRoadSave}/>:null}<View style={styles.settingsRow}><IconButton name={saved.profile.settings.sound?'volume-high':'volume-off'} label="Toggle sound" onPress={()=>settings({sound:!saved.profile.settings.sound})}/><IconButton name={saved.profile.settings.music?'music':'music-off'} label="Toggle music" onPress={()=>settings({music:!saved.profile.settings.music})}/><IconButton name="motion-outline" label="Reduced effects mode" selected={saved.profile.settings.calm} onPress={()=>settings({calm:!saved.profile.settings.calm})}/></View><Button label="Return to the Burrow" secondary onPress={exit}/><Text style={styles.footnote}>{saved.saving?'Saving recovery point…':saved.error?'Save needs attention.':recoveryConfirmed?'Recovery point saved on this device.':'Recovery point not confirmed. Reopen the game to recover your last saved progress if this persists.'}</Text></View></ScrollView></View>:null}
  {phase==='upgrade'&&!renderError?<View style={styles.scrim}><ScrollView contentContainerStyle={styles.modalScroll}><View style={styles.dialog}><Text style={styles.eyebrow}>HIDDEN WORKSHOP DISCOVERED</Text><Text style={styles.dialogTitle}>Make the find count.</Text><Text style={styles.body}>Choose one upgrade for the rest of this expedition. The world waits while you decide.</Text>{decisionSaveNotice}{([['magnet','magnet','Long-range magnet','A longer magnetic field. Collect relics across every lane.'],['armor','shield-check','Reinforced shield','Two blocked hits and longer protection. Gaps still require a jump.'],['fortune','diamond-stone','Treasure finder','Double the points from every relic you collect.']] as const).map(([id,icon,title,description])=><Pressable accessibilityRole="button" accessibilityLabel={`${title}. ${description}`} key={id} disabled={!ready3d||!decisionConfirmed} accessibilityState={{disabled:!ready3d||!decisionConfirmed}} onPress={()=>upgrade(id)} style={({pressed})=>[styles.upgrade,pressed&&styles.pressed]}><RaisedGlyph name={icon} size={32} color={THEME.gold}/><View style={{flex:1,gap:4}}><Text style={styles.upgradeTitle}>{title}</Text><Text style={styles.body}>{description}</Text></View><RaisedGlyph name="chevron-right" size={24} color={THEME.gold}/></Pressable>)}</View></ScrollView></View>:null}
  {finished&&!renderError?<View style={styles.resultScrim}><ScrollView contentContainerStyle={[styles.modalScroll,{justifyContent:'flex-end',paddingBottom:Math.max(20,insets.bottom+14)}]}><View style={styles.dialog}><Text style={styles.eyebrow}>{phase==='won'?(transit?transit.arrival:'TREASURE SECURED'):'DUST OFF. DIG AGAIN.'}</Text><Text style={styles.dialogTitle}>{phase==='won'?'Expedition complete.':'Every run teaches you.'}</Text><Text style={styles.resultScore}>{ui.score.toLocaleString()}</Text><View style={styles.resultStats}><View><Text style={styles.resultValue}>{ui.gems}</Text><Text style={styles.mini}>{activityReady?'RELICS BANKED':'RELICS FOUND'}</Text></View><View><Text style={styles.resultValue}>{ui.secrets.length}</Text><Text style={styles.mini}>SECRETS FOUND</Text></View><View><Text style={styles.resultValue}>{Math.floor(ui.distance)} m</Text><Text style={styles.mini}>DISTANCE</Text></View></View><Text style={styles.footnote}>{COMPANION_IDS.reduce((total,id)=>total+ui.companions[id].actions,0)} TEAM ASSISTS · {ui.companions.snow.actions} ATTACKS / {ui.companions.gorilla.actions} SAVES / {ui.companions.bot.actions} HACKS</Text><Text style={styles.body}>{!activityReady?(saved.saving?'Saving this expedition’s rewards…':saved.error?'Rewards need a successful save before continuing.':'This result has not been confirmed. Reopen the game to recover your last saved progress if this persists.'):ui.board==='overgrown'?'Your coins and hero fragments are banked. Each route provides different unlock opportunities. Choose another path next time.':ui.secrets.length?'Your discoveries are recorded in the journal.':'Claw markings hide low entrances. Try burrowing through one.'}</Text><Button label={saved.saving?'Saving progress…':!activityReady?'Progress not confirmed':'Run another expedition'} icon="restart" disabled={!readyToPlay} onPress={start}/>{Platform.OS==='web'&&(saved.profile.world?.at??'burrow')==='burrow'?<Button label="Enter the 3D Burrow" icon="home-outline" small secondary disabled={!readyToPlay} onPress={enterHub}/>:null}{Platform.OS==='web'&&saved.profile.world?.at==='latchford'?<Button label="Enter Latchford" icon="home-outline" small secondary disabled={!readyToPlay} onPress={enterLatchford}/>:null}{Platform.OS==='web'&&saved.profile.world?.at==='reedbank'?<Button label="Enter Reedbank Kitchen" icon="home-outline" small secondary disabled={!readyToPlay} onPress={enterReedbank}/>:null}{Platform.OS==='web'&&millmereEligible(saved.profile)?<Button label="Enter Millmere Records House" icon="home-outline" small secondary disabled={!readyToPlay} onPress={enterMillmere}/>:null}<Button label="Explore the world map" icon="compass-outline" secondary disabled={!saved.ready||!ready3d||Boolean(saved.profile.checkpoint||saved.profile.world?.journey||saved.profile.riverJourney)} onPress={openLobbyAtlas}/><Button label="Open discovery journal" secondary onPress={()=>setJournal(true)}/><Button label="Return to the Burrow" secondary small onPress={exit}/></View></ScrollView></View>:null}
  {shop?<View style={styles.scrim}><ScrollView contentContainerStyle={styles.modalScroll}><View style={styles.dialog}><Text style={styles.eyebrow}>THE BURROW WORKSHOP</Text><Text style={styles.dialogTitle}>Earn it. Keep it.</Text><Text style={[styles.resultScore,{fontSize:34}]}>{saved.profile.coins} COINS</Text><Text style={styles.body}>Coins come from gameplay, not purchases. Upgrades remain unlocked across runs. Each level gets stronger and costs more.</Text><Text accessibilityLiveRegion="polite" style={styles.footnote}>{saved.error?'Workshop progress needs saving. Retry before continuing.':!saved.ready?'Loading workshop progress…':saved.saving?'Saving workshop progress…':'Workshop progress saved on this device.'}</Text>{([['armor','shield-check','Guardian Armor','Adds lasting shield capacity and extends protection from shield pickups.'],['magnet','magnet','Relic Magnet','Wider pickup reach throughout the run and faster burst-energy charging.'],['fortune','diamond-stone','Treasure Fortune','Richer hidden-cache rewards and a longer range for spotting subtle clues.']] as const).map(([id,icon,name,description])=>{const level=saved.profile.upgrades[id],cost=upgradeCost(id,level),canBuy=saved.ready&&!saved.saving&&!saved.error&&level<3&&saved.profile.coins>=cost;return <Pressable key={id} accessibilityRole="button" accessibilityLabel={name+', level '+level+', '+cost+' coins to upgrade'} accessibilityState={{disabled:!canBuy}} disabled={!canBuy} onPress={()=>buy(id)} style={[styles.upgrade,!canBuy&&{opacity:.55}]}><RaisedGlyph name={icon} size={29} color={THEME.gold}/><View style={{flex:1,gap:4}}><Text style={styles.upgradeTitle}>{name} · Lv {level}/3</Text><Text style={styles.body}>{description}</Text><Text style={[styles.mini,{color:THEME.gold}]}>{level===3?'MAX LEVEL':cost+' COINS'}</Text></View></Pressable>;})}<Button label="Return to the expedition" onPress={()=>setShop(false)}/></View></ScrollView></View>:null}

  {crew?<View style={styles.scrim}><ScrollView contentContainerStyle={styles.modalScroll}><View style={styles.dialog}><Text style={styles.eyebrow}>YOUR BURROW BACKUP</Text><Text style={styles.dialogTitle}>Three allies. Three advantages.</Text><Text style={styles.body}>Earn eight rare hero fragments to permanently unlock each ally. Existing unlocked allies stay yours. Charge the hero meter by collecting treasure, then summon one ally when you need their power. They stay briefly and leave when the timer expires. Each run starts without automatic companions.</Text>{COMPANION_IDS.map(id=><View key={id} style={styles.journalEntry}><MaterialCommunityIcons name={id==='snow'?'paw':id==='gorilla'?'shield-check':'chip'} size={29} color={COMPANIONS[id].color}/><View style={{flex:1,gap:5}}><Text style={[styles.upgradeTitle,{color:COMPANIONS[id].color}]}>{COMPANIONS[id].name} · {COMPANIONS[id].role}</Text><Text style={styles.body}>{COMPANIONS[id].description}</Text><Text style={styles.mini}>{saved.profile.heroShards[id]}/{HERO_SHARD_TARGET} FRAGMENTS BANKED · {(saved.profile.heroUnlocks[id]||saved.profile.heroShards[id]>=HERO_SHARD_TARGET)?'UNLOCKED':HERO_SHARD_TARGET-saved.profile.heroShards[id]+' TO UNLOCK'} · {COMPANIONS[id].duration}s SUPPORT</Text></View></View>)}<Button label="Back to the expedition" onPress={()=>setCrew(false)}/></View></ScrollView></View>:null}
  {journal?<View style={styles.scrim}><ScrollView contentContainerStyle={styles.modalScroll}><View style={styles.dialog}><Text style={styles.eyebrow}>DISCOVERY JOURNAL</Text><Text style={styles.dialogTitle}>The world remembers.</Text><Text style={styles.body}>{saved.profile.discoveries.length} discoveries · {saved.profile.gems} banked relics · {saved.profile.coins} coins</Text>{JOURNAL.map(entry=>{const found=saved.profile.discoveries.includes(entry.id);return <View key={entry.id} style={styles.journalEntry}><MaterialCommunityIcons name={found?'check-decagram':'map-marker-question-outline'} size={26} color={found?THEME.gold:THEME.muted}/><View style={{flex:1,gap:4}}><Text style={styles.upgradeTitle}>{entry.name}</Text><Text style={styles.body}>{found?entry.reward:entry.hint}</Text></View></View>;})}<Button label="Back to the expedition" onPress={()=>setJournal(false)}/></View></ScrollView></View>:null}
  {worldMap&&!renderError?<WorldMap key={mapReceipt?.serial} calm={saved.profile.settings.calm} carriedIntent={mapReceipt?.intent} onForgetIntent={()=>forgetAtlasIntent(mapReceipt)} world={saved.profile.world??freshWorld()} recordsHouseStatus={recordsHouseAtlasStatus(saved.profile)} disabled={!readyToPlay} riverSupported={Platform.OS==='web'} gateRequired={(saved.profile.world?.at??'burrow')==='burrow'&&worldMap!=='gate'} onGuidedArrival={(result,intent)=>acceptGuidedArrival(mapReceipt,result,intent)} onDepart={(id,intent)=>startRun(id,mapReceipt,intent)} onClose={()=>closeOwnedMap(mapReceipt)}/>:null}
  {renderError?<View style={styles.scrim}><View style={styles.dialog}><MaterialCommunityIcons name="image-broken-variant" size={38} color={THEME.gold}/><Text style={styles.dialogTitle}>The 3D view needs a restart.</Text><Text style={styles.body}>Your progress is kept separately from the graphics. Restart the view without deleting game data.</Text><Text style={styles.footnote}>{renderError}</Text><Button label="Restart 3D view" icon="refresh" onPress={retryRender}/><Button label="Return to the Burrow" secondary onPress={exit}/></View></View>:null}
  {exitWarning&&!saved.error?<View style={styles.scrim}><View style={styles.dialog}><Text style={styles.dialogTitle}>Recovery point not confirmed.</Text><Text accessibilityLiveRegion="polite" style={styles.body}>Your expedition is still open. Retry leaving to confirm the current recovery point, or return to the expedition.</Text><Button label="Retry leaving" onPress={exit}/><Button label="Return to the expedition" secondary onPress={()=>setExitWarning(false)}/></View></View>:null}
  {saved.error?<View style={styles.scrim}><View style={styles.dialog}><Text style={styles.dialogTitle}>Expedition save needs attention.</Text><Text accessibilityLiveRegion="polite" style={styles.body}>{saved.error}</Text><Text style={styles.footnote}>Retry before continuing the expedition.</Text><Button label="Retry save" disabled={saved.saving} onPress={retryRoadSave}/></View></View>:null}
 </View>;
}
const styles=StyleSheet.create({
 companionDock:{flexDirection:'row',gap:6,marginTop:7},companionCard:{flex:1,minWidth:0,paddingHorizontal:8,paddingTop:6,paddingBottom:7,borderRadius:10,borderWidth:1,borderTopColor:'#A5C4A680',borderLeftColor:'#739A8666',borderRightColor:'#284A3D',borderBottomWidth:4,borderBottomColor:'#06160F',backgroundColor:'#163B30F0',shadowColor:'#000',shadowOffset:{width:0,height:3},shadowOpacity:.35,shadowRadius:3,elevation:5},companionName:{fontSize:10,fontWeight:'800'},companionDetail:{fontSize:8,fontWeight:'700',color:THEME.muted,marginTop:3},companionMeter:{height:2,marginTop:5,backgroundColor:'#42665555'},
 root:{flex:1,backgroundColor:THEME.ink},topShade:{position:'absolute',top:0,left:0,right:0},hud:{position:'absolute',left:18,right:18},topRow:{flexDirection:'row',alignItems:'center',gap:10},brand:{fontSize:11,fontWeight:'900',letterSpacing:2.3,color:THEME.gold},zone:{fontSize:9,fontWeight:'600',letterSpacing:1.0,color:THEME.muted,marginTop:6},scoreRow:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',marginTop:10},score:{fontSize:32,fontWeight:'900',color:THEME.cream,letterSpacing:-1},mini:{fontSize:9,fontWeight:'600',letterSpacing:.55,color:THEME.muted,marginTop:3},health:{alignItems:'flex-end',gap:4},hearts:{flexDirection:'row',gap:2},progress:{height:3,backgroundColor:'#8CAE8140',borderRadius:2,marginTop:11},progressFill:{height:3,backgroundColor:THEME.gold,borderRadius:2},powers:{flexDirection:'row',flexWrap:'wrap',gap:6,marginTop:9},power:{color:THEME.cream,backgroundColor:'#153B2DBB',fontSize:9,fontWeight:'700',letterSpacing:.4,paddingHorizontal:7,paddingVertical:5,borderRadius:6},iconButton:{height:47,width:47,borderRadius:17,backgroundColor:'#13372ECC',borderWidth:1,borderTopColor:'#C9E5C5',borderLeftColor:'#7FAF94',borderRightColor:'#285644',borderBottomWidth:2,borderBottomColor:'#051B12',alignItems:'center',justifyContent:'center',shadowColor:'#000',shadowOffset:{width:0,height:1},shadowOpacity:.24,shadowRadius:2,elevation:3},iconSelected:{backgroundColor:'#567147'},pressed:{transform:[{translateY:2}],elevation:2,shadowOpacity:.15,borderBottomWidth:2},buttonPressed:{transform:[{translateY:1},{scale:.985}],borderBottomWidth:1,elevation:1,shadowOpacity:.13},embossedText:{textShadowColor:'#071B142E',textShadowOffset:{width:0,height:1},textShadowRadius:.4},lobby:{position:'absolute',left:0,right:0,bottom:0,paddingTop:36,maxHeight:'70%'},lobbyCopy:{paddingHorizontal:16,paddingVertical:4,gap:9,width:'100%',maxWidth:540,alignSelf:'center'},
 classicLink:{flexDirection:'row',alignItems:'center',gap:6,maxWidth:'48%',minHeight:44,paddingHorizontal:10,paddingVertical:6,borderRadius:14,borderWidth:1,borderColor:'#86AA8C80',backgroundColor:'#09251FDE'},
 classicLabel:{color:THEME.cream,fontSize:12,fontWeight:'700',flexShrink:1},
 lobbyGrid:{flexDirection:'row',flexWrap:'wrap',gap:8},
 lobbyTile:{flexGrow:1,flexBasis:'45%',flexDirection:'row',alignItems:'center',gap:8,minHeight:60,paddingHorizontal:10,paddingVertical:9,backgroundColor:'#122F29F5',borderRadius:13,borderWidth:1,borderColor:'#83B89A55'},
 tileCopy:{flex:1,minWidth:0,gap:2},
 tileTitle:{color:THEME.cream,fontSize:13,lineHeight:17,fontWeight:'800'},
 tileDetail:{fontSize:11,lineHeight:15,color:THEME.muted},eyebrow:{color:THEME.gold,fontSize:9,fontWeight:'900',letterSpacing:2.6,textAlign:'center'},title:{fontSize:36,fontWeight:'900',color:THEME.cream,letterSpacing:-1.4,textAlign:'center',lineHeight:41},button:{minHeight:55,borderRadius:16,paddingHorizontal:16,paddingVertical:11,backgroundColor:'#A36C24',borderWidth:1,borderTopColor:'#FFF2BD',borderLeftColor:'#F8D992',borderRightColor:'#C48A36',borderBottomWidth:2,borderBottomColor:'#794C18',flexDirection:'row',alignItems:'center',justifyContent:'center',gap:9,shadowColor:'#000',shadowOffset:{width:0,height:2},shadowOpacity:.26,shadowRadius:3,elevation:4},buttonFace:{borderRadius:13,top:1,left:1,right:1,bottom:2},buttonText:{flexShrink:1,color:THEME.ink,fontSize:15,fontWeight:'900',textAlign:'center'},secondary:{backgroundColor:'#143A2C',borderWidth:1,borderTopColor:'#BBD4B0',borderLeftColor:'#649880',borderRightColor:'#275444',borderBottomWidth:2,borderBottomColor:'#061D13'},secondaryText:{color:THEME.cream},smallButton:{minHeight:44,paddingVertical:9},smallButtonText:{fontSize:12},disabled:{opacity:.45},lobbyMeta:{alignSelf:'center',flexDirection:'row',flexWrap:'wrap',alignItems:'center',justifyContent:'center',gap:12,paddingHorizontal:12,paddingVertical:6,borderRadius:14,backgroundColor:'#071813DB'},meta:{fontSize:10,letterSpacing:.6,fontWeight:'800',color:THEME.cream},settingsRow:{flexDirection:'row',gap:8,alignItems:'center',justifyContent:'center'},controlsHint:{flex:1,color:THEME.muted,fontSize:10,lineHeight:15,marginLeft:3},bottom:{position:'absolute',left:12,right:12,gap:9},controls:{flexDirection:'row',gap:7},control:{flex:1,minWidth:48,height:75,borderRadius:19,borderWidth:1,borderTopColor:'#B2E5D5',borderLeftColor:'#538E7E',borderRightColor:'#23564E',borderBottomWidth:2,borderBottomColor:'#091A17',backgroundColor:'#102D23',justifyContent:'center',alignItems:'center',gap:2,shadowColor:'#000',shadowOffset:{width:0,height:2},shadowOpacity:.24,shadowRadius:2,elevation:3},controlLabel:{fontSize:9,fontWeight:'900',letterSpacing:.4,color:THEME.cream},controlFace:{borderRadius:17,top:1,left:1,right:1,bottom:1},controlPressed:{transform:[{translateY:1},{scale:.97}],borderBottomWidth:1,elevation:1,shadowOpacity:.12},burstReady:{backgroundColor:'#B48439',borderTopColor:'#FFF5CD',borderLeftColor:'#F4D28C',borderRightColor:'#BD8226',borderBottomColor:'#694113'},chargeFill:{position:'absolute',bottom:0,left:0,right:0,backgroundColor:'#FFD07828'},hint:{alignSelf:'center',maxWidth:'100%',flexDirection:'row',alignItems:'center',gap:7,paddingHorizontal:10,paddingVertical:9,borderRadius:11,backgroundColor:'#092119EC',borderWidth:1,borderColor:'#E0B86566'},hintText:{flexShrink:1,color:THEME.gold,fontSize:10,fontWeight:'800',letterSpacing:.3,textAlign:'center'},banner:{position:'absolute',left:30,right:30,borderRadius:13,backgroundColor:'#164A35E8',borderWidth:1,borderColor:'#D6C78670',padding:12},badBanner:{backgroundColor:'#683628E6',borderColor:'#EA926466'},bannerText:{textAlign:'center',color:THEME.cream,fontWeight:'800',fontSize:12,letterSpacing:.2},countdown:{position:'absolute',top:'27%',alignSelf:'center',alignItems:'center'},countNumber:{fontSize:98,fontWeight:'900',color:THEME.gold,textShadowColor:'#071813',textShadowRadius:10},countCaption:{fontSize:12,fontWeight:'900',letterSpacing:3,color:THEME.cream},scrim:{position:'absolute',left:0,right:0,top:0,bottom:0,backgroundColor:'#04100AD9',alignItems:'center',justifyContent:'center',padding:18},resultScrim:{position:'absolute',left:0,right:0,top:0,bottom:0,backgroundColor:'#04100A70'},modalScroll:{flexGrow:1,justifyContent:'center',paddingVertical:32,width:'100%',maxWidth:480,alignSelf:'center'},dialog:{width:'100%',maxWidth:440,alignSelf:'center',padding:22,gap:16,borderRadius:25,borderWidth:1,borderColor:'#D3C39144',backgroundColor:'#09231EF5'},dialogTitle:{fontSize:27,lineHeight:32,fontWeight:'900',letterSpacing:-.6,color:THEME.cream,textAlign:'center'},body:{fontSize:12,lineHeight:19,color:THEME.muted},footnote:{fontSize:10,lineHeight:16,textAlign:'center',color:THEME.muted},upgrade:{flexDirection:'row',alignItems:'center',gap:12,minHeight:94,padding:12,borderRadius:16,borderWidth:1,borderTopColor:'#BCD1B2',borderLeftColor:'#719B7B',borderRightColor:'#235042',borderBottomWidth:2,borderBottomColor:'#051C14',backgroundColor:'#1B4737',shadowColor:'#000',shadowOffset:{width:0,height:2},shadowOpacity:.23,shadowRadius:3,elevation:3},upgradeTitle:{fontSize:14,fontWeight:'800',color:THEME.cream},resultScore:{color:THEME.gold,fontSize:48,fontWeight:'900',textAlign:'center',letterSpacing:-1.6},resultStats:{flexDirection:'row',justifyContent:'space-between',gap:10},resultValue:{fontSize:22,fontWeight:'900',color:THEME.cream},journalEntry:{flexDirection:'row',gap:12,alignItems:'center',paddingVertical:9,borderBottomWidth:1,borderBottomColor:'#95BBA233'},saveError:{marginTop:10,borderRadius:10,padding:10,gap:8,backgroundColor:'#472C1EEF'},saveErrorText:{fontSize:11,lineHeight:16,color:'#FFD6BE'},errorScreen:{flex:1,backgroundColor:THEME.ink,padding:28,justifyContent:'center',gap:22},
});
