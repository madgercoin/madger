import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { drawAtlasRelief, spreadPins } from './atlas-relief';
import { CrownrestActivity } from './crownrest';
import { FieldTrials, trialAt } from './field-trials';
import { planAtlasJourney, planAtlasRiverArrival, type AtlasPlan, type AtlasTravelIntent } from './atlas-plan';
import { guidedDeparture, type GuidedPassageResult, PLACES, WORLD_ROUTES, availableMapJourneys, destination, type PlaceId, type RouteId, type WorldProgress, type RecordsHouseAtlasStatus } from './profile';

const GOLD='#FFD078',CREAM='#F9EED6',MUTED='#B8CEC1',MINT='#8AE5C7';
const places=Object.keys(PLACES) as PlaceId[];
const colors={Road:'#B99359',River:'#69B4D8','Guided forest':'#79BD84',Caravan:'#E2AF77',Sky:'#A9A0E8',Mountain:'#BAC9D4',Descent:'#BA96CB',Boat:'#69B4D8'};
function Atlas({world,guidedSupported,riverSupported,recordsHouseStatus,selected,onSelect,plan,riverPlan,followingRiver,onFollowRiver}:{world:WorldProgress;guidedSupported:boolean;riverSupported:boolean;recordsHouseStatus:RecordsHouseAtlasStatus;selected:PlaceId;onSelect:(id:PlaceId)=>void;plan:AtlasPlan|null;riverPlan:AtlasPlan|null;followingRiver:boolean;onFollowRiver:(value:boolean)=>void}){
 const [width,setWidth]=useState(0);
 const [detail,setDetail]=useState(false);
 const followedPlan=followingRiver?riverPlan:plan;
 const planEndsByRiver=plan?.legs[plan.legs.length-1]?.routeId==='WAY-03';
 const height=350;
 const anchor=PLACES[selected].x!==null?PLACES[selected]:PLACES[world.at].x!==null?PLACES[world.at]:PLACES.burrow;
 const center=detail?{x:anchor.x??0,y:anchor.y??0}:{x:27.5,y:45};
 const overviewScale=Math.min(Math.max(0,width-50)/435,(height-50)/450);
 const scale=detail?overviewScale*4:overviewScale;
 const markerSize=detail?36:24;
 const point=(id:PlaceId)=>{const p=PLACES[id];return p.x===null||p.y===null?null:{x:width/2+(p.x-center.x)*scale,y:height/2-(p.y-center.y)*scale};};
 const inView=(p:{x:number;y:number})=>p.x>=markerSize/2&&p.y>=markerSize/2&&p.x<=width-markerSize/2&&p.y<=height-markerSize/2;
 // Clip segment geometry before drawing the local map. The underlying route
 // register and itinerary stay untouched, including routes leaving the survey.
 const visible=places.flatMap(id=>{const p=point(id);return p&&inView(p)?[{id,...p}]:[];});
 // Keep surveyed dots and all leg endpoints exact. Separate only overlapping
 // touch targets, with visible leaders back to those dots.
 const pins=spreadPins(visible,width,height,markerSize,detail?selected:world.at);
 const cx=center.x,cy=center.y;
 useEffect(()=>{
  if(Platform.OS!=='web'||typeof document==='undefined'||!width||!scale)return;
  const host=document.getElementById('atlas-illustration');
  if(!host)return;
  const canvas=document.createElement('canvas');
  // Render on layout or zoom only. A different route highlight needs no repaint.
  const ratio=Math.min(2,window.devicePixelRatio||1,1536/width);
  canvas.width=Math.round(width*ratio);canvas.height=Math.round(height*ratio);
  canvas.style.cssText='width:100%;height:100%;display:block;pointer-events:none';
  canvas.setAttribute('aria-hidden','true');
  const frame=window.requestAnimationFrame(()=>{
   // The native gradient behind the illustration remains usable on context loss.
   try{
    const g=canvas.getContext('2d',{alpha:false});
    if(!g)return;
    g.scale(canvas.width/width,canvas.height/height);
    drawAtlasRelief(g,{width,height,scale,cx,cy});host.appendChild(canvas);
   }catch{canvas.remove();}
  });
  return ()=>{window.cancelAnimationFrame(frame);canvas.remove();canvas.width=canvas.height=1;};
 },[cx,cy,height,scale,width]);
 type Bounds={left:number;top:number;width:number;height:number};
 const overlaps=(a:Bounds,b:Bounds)=>a.left<b.left+b.width+3&&a.left+a.width+3>b.left&&a.top<b.top+b.height+3&&a.top+a.height+3>b.top;
 const occupied:Bounds[]=pins.map(p=>({left:p.x-markerSize/2,top:p.y-markerSize/2,width:markerSize,height:markerSize}));
 occupied.push({left:Math.max(0,width-38),top:0,width:38,height:31},{left:0,top:height-36,width:78,height:36},{left:width-60,top:height-60,width:60,height:60});
 const labelPriority=(id:PlaceId)=>id===world.at?0:id===selected?1:world.visited.includes(id)?2:3;
 const labels:{id:PlaceId;bounds:Bounds}[]=[];
 for(const p of [...pins].sort((a,b)=>labelPriority(a.id)-labelPriority(b.id))){
  const w=Math.max(43,PLACES[p.id].name.length*7+13),h=19,r=markerSize/2+5;
  const candidates=[{left:p.x+r,top:p.y-h/2},{left:p.x-r-w,top:p.y-h/2},{left:p.x-w/2,top:p.y+r},{left:p.x-w/2,top:p.y-r-h}];
  const fit=candidates.map(pos=>({...pos,width:w,height:h})).find(b=>b.left>=3&&b.top>=3&&b.left+b.width<=width-3&&b.top+b.height<=height-3&&!occupied.some(o=>overlaps(b,o)));
  if(fit){labels.push({id:p.id,bounds:fit});occupied.push(fit);}
 }
 const routeSegment=(from:PlaceId,to:PlaceId)=>{
  const a=point(from),b=point(to);if(!a||!b)return null;
  const dx=b.x-a.x,dy=b.y-a.y;let low=0,high=1;
  for(const [p,q] of [[-dx,a.x-2],[dx,width-2-a.x],[-dy,a.y-2],[dy,height-2-a.y]]){
   if(p===0){if(q<0)return null;continue;}
   const u=q/p;if(p<0)low=Math.max(low,u);else high=Math.min(high,u);
   if(low>high)return null;
  }
  return [{x:a.x+dx*low,y:a.y+dy*low},{x:a.x+dx*high,y:a.y+dy*high}];
 };
 return <>
  <View style={styles.atlasToolbar}>
   <View style={{flex:1,gap:2}}>
    <Text style={styles.atlasTitle}>{detail?'Local survey':'Regional atlas'}</Text>
    <Text style={styles.small}>{detail?'Centred on '+anchor.name:'The Open Ways'}</Text>
   </View>
   <Pressable accessibilityRole="button" accessibilityLabel="Show regional atlas" accessibilityState={{selected:!detail}} aria-pressed={!detail} onPress={()=>setDetail(false)} style={[styles.mapControl,!detail&&styles.mapControlActive]}><MaterialCommunityIcons name="map-outline" size={18} color={CREAM}/><Text style={styles.legendText}>World</Text></Pressable>
   <Pressable accessibilityRole="button" accessibilityLabel="Show local atlas detail" accessibilityState={{selected:detail}} aria-pressed={detail} onPress={()=>setDetail(true)} style={[styles.mapControl,detail&&styles.mapControlActive]}><MaterialCommunityIcons name="magnify-plus-outline" size={18} color={CREAM}/><Text style={styles.legendText}>Detail</Text></Pressable>
  </View>
  <View testID="atlas-schematic" style={styles.atlas} onLayout={event=>setWidth(event.nativeEvent.layout.width)}>
   <LinearGradient colors={['#234336','#142C2B','#101B27']} start={{x:0,y:0}} end={{x:1,y:1}} style={StyleSheet.absoluteFill}/>
   <View nativeID="atlas-illustration" pointerEvents="none" style={StyleSheet.absoluteFill}/>
   {width>0&&[.2,.4,.6,.8].map(fraction=><View key={'atlas-grid-v-'+fraction} pointerEvents="none" style={[styles.gridLine,{width:1,height,left:width*fraction,top:0}]}/>)}
   {[.2,.4,.6,.8].map(fraction=><View key={'atlas-grid-h-'+fraction} pointerEvents="none" style={[styles.gridLine,{width:'100%',height:1,left:0,top:height*fraction}]}/>)}
   {width>0&&scale>0?<View pointerEvents="none" style={styles.scaleBar}><View style={[styles.scaleLine,{width:(detail?10:50)*scale}]}/><Text style={styles.scaleText}>{detail?10:50} km</Text></View>:null}
   <Text style={styles.north}>N ↑</Text>
   <View pointerEvents="none" style={[StyleSheet.absoluteFill,{overflow:'hidden'}]}>
   {width>0&&WORLD_ROUTES.map(route=>{
    const segment=routeSegment(route.from,route.to);if(!segment)return null;const [a,b]=segment;
    const dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy),done=world.completed.includes(route.id);
    return <View key={route.id} pointerEvents="none" style={{position:'absolute',width:len,height:4,left:(a.x+b.x-len)/2,top:(a.y+b.y)/2-2,borderColor:'#0D1E21',borderTopWidth:1,borderBottomWidth:1,backgroundColor:done?MINT:route.mode==='Road'?'#EDC482':colors[route.mode],opacity:route.playable||(route.id==='WAY-03'&&riverSupported)||(guidedSupported&&route.id==='WAY-07')?1:.46,transform:[{rotate:Math.atan2(dy,dx)+'rad'}]}}/>;
   })}
   {width>0&&followedPlan&&WORLD_ROUTES.map(route=>{
    const legIndex=followedPlan.legs.findIndex(leg=>leg.routeId===route.id);
    if(legIndex<0)return null;
    const segment=routeSegment(route.from,route.to);if(!segment)return null;const [a,b]=segment;
    const dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy),thickness=legIndex===0?5:3;
    return <View key={'plan-'+route.id} testID={'atlas-plan-'+route.id} pointerEvents="none" style={{position:'absolute',width:len,height:thickness,left:(a.x+b.x-len)/2,top:(a.y+b.y-thickness)/2,backgroundColor:legIndex===0?GOLD:CREAM,transform:[{rotate:Math.atan2(dy,dx)+'rad'}]}}/>;
   })}
   </View>
   {width>0&&pins.map(p=>{
    const dx=p.x-p.sx,dy=p.y-p.sy,len=Math.hypot(dx,dy);
    if(len<1)return null;
    return <View key={'tie-'+p.id} pointerEvents="none" style={StyleSheet.absoluteFill}>
     <View style={{position:'absolute',left:p.sx+dx/2-len/2,top:p.sy+dy/2-1,width:len,height:2,backgroundColor:'#FFE5AE',transform:[{rotate:Math.atan2(dy,dx)+'rad'}]}}/>
     <View style={{position:'absolute',left:p.sx-2.5,top:p.sy-2.5,width:5,height:5,backgroundColor:CREAM,borderRadius:3}}/>
    </View>;
   })}
   {width>0&&labels.map(({id,bounds})=><View key={'atlas-label-'+id} pointerEvents="none" style={[styles.pinLabel,bounds]}><Text numberOfLines={1} style={[styles.pinLabelText,id===world.at&&{color:GOLD},id===selected&&{color:CREAM}]}>{PLACES[id].name}</Text></View>)}
   {width>0&&places.map((id,i)=>{
    const p=pins.find(pin=>pin.id===id);if(!p)return null;
    const current=id===world.at,chosen=id===selected,seen=world.visited.includes(id);
    return <Pressable key={id} accessibilityRole="button" accessibilityLabel={PLACES[id].name+(current?', current location':'')} accessibilityState={{selected:chosen}} aria-pressed={chosen} onPress={()=>onSelect(id)} hitSlop={detail?4:3} style={[styles.pin,{left:p.x-markerSize/2,top:p.y-markerSize/2,width:markerSize,height:markerSize,borderRadius:markerSize/2,borderColor:current?GOLD:chosen?CREAM:seen?MINT:'#75978D',backgroundColor:current?'#F5C669':chosen?'#3D6259':'#17312D',zIndex:current?3:chosen?2:1}]}>
     <Text style={[styles.pinNumber,detail&&{fontSize:13},current&&{color:'#15241D'}]}>{current?<MaterialCommunityIcons name="map-marker" size={detail?20:14} color="#15241D"/>:i+1}</Text>
    </Pressable>;
   })}
  </View>
  <Text style={styles.small}>Select a destination below or on the atlas. Detail view centres on the selected place.</Text>
  {followedPlan&&followedPlan.legs.length>0?<Text style={styles.small}>Selected itinerary: {followingRiver?'Records House':'shortest route'} · thick gold line: first leg · cream lines: later legs. See the ordered legs below for direction and repeat connections.</Text>:null}
  <View style={styles.statusLegend}>
   <View style={styles.statusItem}><View style={[styles.statusDot,{backgroundColor:GOLD}]}/><Text style={styles.small}>Current location</Text></View>
   <View style={styles.statusItem}><View style={[styles.statusDot,{backgroundColor:MINT}]}/><Text style={styles.small}>Travelled</Text></View>
   <View style={styles.statusItem}><View style={[styles.statusDot,{backgroundColor:'#B99359'}]}/><Text style={styles.small}>Road</Text></View>
   <View style={styles.statusItem}><View style={[styles.statusDot,{backgroundColor:colors.River}]}/><Text style={styles.small}>River</Text></View>
  </View>
  <Text style={styles.selected}>{places.indexOf(selected)+1}. {PLACES[selected].name}{world.visited.includes(selected)?' · VISITED':''}</Text>
  {selected!==world.at?<View style={styles.plan}>
   <Text style={styles.planTitle}>Route plan · {PLACES[selected].name}</Text>
   {recordsHouseStatus==='journey-active'?<Text style={styles.small}>Finish or recover your active journey before planning the next one.</Text>:plan?<>
    <Text style={styles.body}>{plan.days} estimated game days · {plan.km} km · {plan.legs.length} {plan.legs.length===1?'leg':'legs'}</Text>
    {plan.legs.some(l=>l.routeId==='WAY-07')?<Text style={styles.small}>The estimate uses a spring crossing. A wet detour adds two days. A guide inspects the span on each trip.</Text>:null}
    {plan.legs.map((leg,i)=><Text key={i} style={styles.small}>{i+1}. {PLACES[leg.from].name} → {PLACES[leg.to].name} · {leg.routeId} · {leg.days} {leg.prototypeReturn?'prototype return days':'planning days'}</Text>)}
    <Text style={styles.small}>{followingRiver&&!planEndsByRiver?(riverPlan?'This is the shortest route for ordinary travel. The selected Records House itinerary is shown below.':'This is the shortest route for ordinary travel, not your selected outward river itinerary.'):'Complete each journey to reach the next stop. Choose a departure below when you are ready.'}</Text>
    {selected==='millmere'&&recordsHouseStatus==='needs-river'?<Text style={styles.small}>Reach Millmere by river to unlock the Records House visit.</Text>:null}
   </>:<Text style={styles.small}>No playable route to this destination is available yet.</Text>}
  </View>:null}
  {selected==='millmere'&&recordsHouseStatus==='needs-river'?<View style={styles.plan}>
   <Text style={styles.planTitle}>Records House · outward river itinerary</Text>
   {!riverSupported?<Text style={styles.small}>River travel is unavailable in this version. The road does not unlock the Records House.</Text>:riverPlan? <>
    {planEndsByRiver?<Text style={styles.small}>The route plan above already ends with the outward river voyage.</Text>:<>
     <Text style={styles.body}>{riverPlan.days} estimated game days · {riverPlan.km} km · {riverPlan.legs.length} {riverPlan.legs.length===1?'leg':'legs'}</Text>
     {riverPlan.legs.map((leg,i)=><Text key={i} style={styles.small}>River leg {i+1}. {PLACES[leg.from].name} → {PLACES[leg.to].name} · {leg.routeId} · {leg.days} {leg.prototypeReturn?'prototype return days':'planning days'}</Text>)}
    </>}
    {!planEndsByRiver?<View style={styles.legend}>
     <Pressable accessibilityRole="button" accessibilityLabel="Follow shortest route" accessibilityState={{selected:!followingRiver}} aria-pressed={!followingRiver} onPress={()=>onFollowRiver(false)} style={[styles.legendChip,!followingRiver&&styles.legendSelected]}><Text style={styles.legendText}>Follow shortest route</Text></Pressable>
     <Pressable accessibilityRole="button" accessibilityLabel="Follow outward river itinerary" accessibilityState={{selected:followingRiver}} aria-pressed={followingRiver} onPress={()=>onFollowRiver(true)} style={[styles.legendChip,followingRiver&&styles.legendSelected]}><Text style={styles.legendText}>Follow outward river itinerary</Text></Pressable>
    </View>:null}
    <Text style={styles.small}>If you still need to unlock the Records House, follow this itinerary and secure the berth on WAY-03. Planning alone grants no access. Taking the highlighted first leg keeps this itinerary for the current play session. Recheck the next leg at each stop.</Text>
   </>:<Text style={styles.small}>No playable outward river itinerary from this location is available yet.</Text>}
   {followingRiver&&!riverPlan?<View style={styles.legend}><Text style={styles.small}>Your selected outward river itinerary is unavailable. Choose the shortest route or another destination to change it.</Text><Pressable accessibilityRole="button" accessibilityLabel="Follow shortest route" accessibilityState={{selected:false}} aria-pressed={false} onPress={()=>onFollowRiver(false)} style={styles.legendChip}><Text style={styles.legendText}>Follow shortest route</Text></Pressable></View>:null}
  </View>:null}
  {selected==='millmere'&&recordsHouseStatus!=='needs-river'?<View style={styles.plan}>
   <Text style={styles.planTitle}>Records House · visit status</Text>
   <Text style={styles.body}>{recordsHouseStatus==='journey-active'?'Finish or recover your active journey before planning a Records House visit.':!riverSupported?'Records House exploration is unavailable in this version. Your earned progress is retained.':recordsHouseStatus==='earned-away'?'Outward river arrival already earned. Return to Millmere on a playable route; no repeat voyage is required.':recordsHouseStatus==='complete'?'Public records visit complete. You can revisit the public rooms.':recordsHouseStatus==='notices-read'?'Public notices checked. Return to the Records House exit to complete the visit.':'Outward river arrival earned. Enter Millmere Records House from Expedition.'}</Text>
   {recordsHouseStatus!=='journey-active'&&riverSupported?<Text style={styles.small}>Only the public rooms are open. Locked works and archives remain inaccessible.</Text>:null}
  </View>:null}
  <Text style={styles.small}>Schematic regional connections. Bellwater Narrows is a local boat passage from Lumen Tide, not another surface pin.</Text>
  <View style={styles.legend}>{places.map((id,i)=><Pressable key={id} accessibilityRole="button" accessibilityState={{selected:id===selected}} aria-pressed={id===selected} accessibilityLabel={'Select '+PLACES[id].name} onPress={()=>onSelect(id)} style={[styles.legendChip,id===selected&&styles.legendSelected]}><Text style={styles.legendText}>{i+1} · {PLACES[id].name}</Text></Pressable>)}</View>
 </>;
}
type Passage={direction:GuidedPassageResult['direction'];condition:GuidedPassageResult['condition'];onFinish:(result:GuidedPassageResult)=>void};
type CrossingMount=(host:HTMLElement,day:number,calm:boolean,leave:()=>void,onError:(message:string)=>void,passage?:Passage)=>(()=>void);
declare global {interface Window {madgerMountCrossing?:CrossingMount}}
let practiceLoader:Promise<CrossingMount>|undefined;
function loadPractice(){
 if(window.madgerMountCrossing)return Promise.resolve(window.madgerMountCrossing);
 if(!practiceLoader)practiceLoader=new Promise<CrossingMount>((resolve,reject)=>{
  const script=document.createElement('script');
  script.type='module';
  script.src='/blackroot/guided-crossing.mjs';
  const failed=()=>{script.remove();practiceLoader=undefined;reject(Error('Unable to load the crossing.'));};
  script.onload=()=>window.madgerMountCrossing?resolve(window.madgerMountCrossing):failed();
  script.onerror=failed;
  document.head.appendChild(script);
 });
 return practiceLoader;
}
// Only explicit departures receive a completion callback. Free practice has no
// passage, no travel credentials and no access to the world store.
function Crossing({day,calm,leave,passage}:{day:number;calm:boolean;leave:()=>void;passage?:Passage}){
 const [error,setError]=useState('');
 const [ready,setReady]=useState(false);
 const exit=useRef(leave);
 useEffect(()=>{
  let live=true,release:(()=>void)|undefined;
  // Retire pending work immediately, even before React commits the atlas.
  const retire=()=>{live=false;const stop=release;release=undefined;stop?.();};
  const finish=()=>{if(live){retire();leave();}};
  exit.current=finish;
  const back=(event:Event)=>{event.stopImmediatePropagation();finish();};
  window.addEventListener('madger-native-back',back,true);
  void loadPractice().then(mount=>{
   if(!live)return;
   const host=document.getElementById('madger-crossing');
   if(!host)throw Error('Training surface unavailable');
   const delivery=passage?{...passage,onFinish:(result:GuidedPassageResult)=>{
    if(!live||document.hidden)return;
    retire();passage.onFinish(result);
   }}:undefined;
   const stop=mount(host,day,calm,finish,message=>{if(live)setError(message);},delivery);
   if(!live){stop();return;}
   release=stop;setReady(true);
  }).catch(()=>{if(live)setError('The guide exercise could not load.');});
  return ()=>{window.removeEventListener('madger-native-back',back,true);retire();};
 },[day,calm,leave,passage]);
 return <View style={styles.overlay}>
  <View nativeID="madger-crossing" style={StyleSheet.absoluteFill}/>
  {error||!ready?<View style={styles.scroll}>
   <Text style={styles.body}>{error||'Preparing the ridge…'}</Text>
   <Pressable accessibilityRole="button" style={styles.close} onPress={()=>exit.current()}><Text style={styles.closeText}>Return to the atlas</Text></Pressable>
  </View>:null}
 </View>;
}
export function WorldMap({world,calm=false,disabled,gateRequired,riverSupported,recordsHouseStatus,onClose,onDepart,onGuidedArrival,carriedIntent,onForgetIntent}:{world:WorldProgress;calm?:boolean;disabled:boolean;gateRequired:boolean;riverSupported:boolean;recordsHouseStatus:RecordsHouseAtlasStatus;onClose:()=>void;onDepart:(id:RouteId,intent:AtlasTravelIntent|null)=>void;onGuidedArrival?:(result:GuidedPassageResult,intent:AtlasTravelIntent|null)=>Promise<boolean>;carriedIntent?:AtlasTravelIntent|null;onForgetIntent?:()=>void}){
 const [choice,setChoice]=useState({selected:carriedIntent?.target??world.at,preferRiver:carriedIntent?.outwardRiver??false,carried:Boolean(carriedIntent)});
 const choiceRef=useRef(choice);
 const {selected,preferRiver,carried}=choice;
 // Input can arrive again before React commits a selection render. Own the
 // choice synchronously; a button drawn for an older choice cannot carry it.
 const changeChoice=(next:typeof choice)=>{choiceRef.current=next;setChoice(next);onForgetIntent?.();};
 const select=(id:PlaceId)=>{const current=choiceRef.current;if(id!==current.selected)changeChoice({selected:id,preferRiver:false,carried:false});};
 const follow=(value:boolean)=>{const current=choiceRef.current;if(current.selected==='millmere'&&value!==current.preferRiver)changeChoice({...current,preferRiver:value,carried:false});};
 const clearIntent=()=>{changeChoice({selected:world.at,preferRiver:false,carried:false});};
 // A river or standalone checkpoint is not represented by world.journey.
 // Use the full profile's existing activity status as well as the road intent.
 const activeJourney=Boolean(world.journey)||recordsHouseStatus==='journey-active';
 const status=activeJourney?'journey-active':recordsHouseStatus;
 const guidedSupported=!!onGuidedArrival&&Platform.OS==='web';
 const plan=activeJourney?null:planAtlasJourney(world,selected,riverSupported,guidedSupported);
 const riverPlan=selected==='millmere'&&status==='needs-river'?planAtlasRiverArrival(world,riverSupported,guidedSupported):null;
 // An explicitly selected outward itinerary must not silently become an ordinary road recommendation when river support is unavailable.
 const followingRiver=preferRiver&&selected==='millmere'&&status==='needs-river';
 const firstLeg=(followingRiver?riverPlan:plan)?.legs[0];
 const available=availableMapJourneys(world,riverSupported),departureDisabled=disabled||gateRequired||activeJourney;
 const site=trialAt(world,departureDisabled);
 const [training,setTraining]=useState(false);
 const leavePractice=useCallback(()=>setTraining(false),[]);
 const canTrain=site==='willowmere'&&Platform.OS==='web';
 const [passage,setPassage]=useState<Passage|null>(null);
 const [pending,setPending]=useState<'saving'|'recovery'|null>(null);
 const [season,setSeason]=useState<Passage['condition']>('spring');
 const owner=useRef<Passage|null>(null);
 const leavePassage=useCallback(()=>{owner.current=null;setPassage(null);},[]);
 const direction=guidedSupported&&!departureDisabled?guidedDeparture(world):null;
 const wetClosed=world.gameDays+8>=1_000_000;
 const guidedTarget=direction==='out'?'Crownrest':'Willowmere';
 const beginPassage=()=>{
  if(!onGuidedArrival||!direction||(season==='wet'&&wetClosed)||choiceRef.current!==choice||owner.current||pending)return;
  const intent=firstLeg?.routeId==='WAY-07'?{target:selected,outwardRiver:followingRiver}:null;
  const trip:Passage={direction,condition:season,onFinish:result=>{
   if(owner.current!==trip)return;
   owner.current=null;setPassage(null);
   if(result.day!==world.gameDays||result.direction!==direction||result.condition!==season||result.span!=='south'){setPending('recovery');return;}
   setPending('saving');
   void onGuidedArrival(result,intent).then(saved=>setPending(saved?null:'recovery'),()=>setPending('recovery'));
  }};
  owner.current=trip;setPassage(trip);
 };
 if(pending)return <View style={styles.overlay}><View style={styles.panel}>
  <Text accessibilityLiveRegion="polite" style={styles.planTitle}>{pending==='saving'?'Saving your crossing…':'Arrival could not be confirmed. Check your current location and retry any failed save.'}</Text>
  {pending==='recovery'?<Pressable accessibilityRole="button" onPress={onClose} style={styles.close}><Text style={styles.closeText}>Return to Expedition</Text></Pressable>:null}
 </View></View>;
 if(passage)return <Crossing day={world.gameDays} calm={calm} passage={passage} leave={leavePassage}/>;
 if(canTrain&&training)return <Crossing day={world.gameDays} calm={calm} leave={leavePractice}/>;
 const playable=WORLD_ROUTES.filter(route=>route.playable||(riverSupported&&route.id==='WAY-03')||(guidedSupported&&route.id==='WAY-07'));
 const connected=new Set<PlaceId>(playable.flatMap(route=>[route.from,route.to]));
 const explored=[...connected].filter(id=>world.visited.includes(id)).length;
 const crossed=playable.filter(route=>world.completed.includes(route.id)).length;
 return <View style={styles.overlay}>
  <ScrollView contentContainerStyle={styles.scroll}>
   <View style={styles.panel}>
    <View style={styles.routeTop}><Text style={[styles.kicker,{flex:1}]}>MADGER · THE OPEN WAYS</Text><Pressable accessibilityRole="button" accessibilityLabel="Close world map" hitSlop={6} onPress={onClose} style={styles.topClose}><MaterialCommunityIcons name="close" size={24} color={CREAM}/></Pressable></View>
    <Text style={styles.title}>Choose your next journey.</Text>
    <Text style={styles.body}>You are in {PLACES[world.at].name}. Complete a travel board to reach the next location. A failed journey leaves you at its departure point.</Text>
    <View style={styles.metrics}><Text style={styles.metric}>{explored}/{connected.size} PLACES VISITED</Text><Text style={styles.metric}>{crossed}/{playable.length} WAYS TRAVELLED</Text><Text style={styles.metric}>{world.gameDays} GAME DAYS</Text></View>
    {direction?<View style={[styles.plan,firstLeg?.routeId==='WAY-07'&&styles.plannedRoute]}>
     <Text style={styles.kicker}>WAY-07 · GUIDED FOREST</Text>
     <Text style={styles.routeName}>{PLACES[world.at].name} → {guidedTarget}</Text>
     {firstLeg?.routeId==='WAY-07'?<Text style={styles.planTitle}>FIRST LEG OF SELECTED ROUTE</Text>:null}
     <Text style={styles.body}>{direction==='back'?'Book a fresh return inspection. Return times are estimates.':'Choose the conditions for this 100 km journey.'} Cross the inspected span in 3D. Leave before confirming arrival to cancel the trip.</Text>
     <View style={styles.legend}>{(['spring','wet'] as const).map(condition=><Pressable key={condition} disabled={condition==='wet'&&wetClosed} accessibilityRole="button" accessibilityState={{selected:season===condition}} onPress={()=>setSeason(condition)} style={[styles.legendChip,season===condition&&styles.legendSelected]}><Text style={styles.body}>{condition==='spring'?'Spring · 6 days':wetClosed?'Wet detour unavailable':'Wet detour · 8 days'}</Text></Pressable>)}</View>
     <Text style={styles.small}>{season==='wet'?'Allow two days to take the detour and dry the gear.':'The spring span still needs a fresh inspection.'}</Text>
     <Pressable accessibilityRole="button" accessibilityLabel={'Travel to '+guidedTarget} onPress={beginPassage} style={styles.close}><Text style={styles.closeText}>Travel to {guidedTarget}</Text></Pressable>
    </View>:null}
    {direction==='back'?<CrownrestActivity calm={calm}/>:null}
    {canTrain?<View style={styles.plan}>
     <Text style={styles.planTitle}>Willowmere · Canopy Guide Lodge</Text>
     <Text style={styles.body}>Practice the Walking Root Crossing in 3D. Collect seals and brace against gusts on the inspected south span. This exercise stays in Willowmere.</Text>
     <Pressable accessibilityRole="button" accessibilityLabel="Start crossing practice" onPress={()=>setTraining(true)} style={styles.close}><Text style={styles.closeText}>Start crossing practice</Text></Pressable>
    </View>:null}
    {site?<FieldTrials key={site} site={site}/>:null}
    <Atlas world={world} guidedSupported={guidedSupported} riverSupported={riverSupported} recordsHouseStatus={status} selected={selected} onSelect={select} plan={plan} riverPlan={riverPlan} followingRiver={followingRiver} onFollowRiver={follow}/>
    {carried?<View style={styles.plan}><Text style={styles.planTitle}>Continuing your itinerary</Text><Text style={styles.small}>The next leg is recalculated from your actual location and earned progress. No journey starts automatically.</Text><Pressable accessibilityRole="button" accessibilityLabel="Clear carried itinerary" onPress={clearIntent} style={styles.legendChip}><Text style={styles.legendText}>Clear carried itinerary</Text></Pressable></View>:null}
    <Text style={styles.section}>Departures from {PLACES[world.at].name}</Text>
    <Text style={styles.small}>Five road connections are playable. From Latchford, WAY-02 follows the raised river causeway; the lower river branch is separate. WAY-04 follows the canal service road toward Millmere, with a recovery stretch before the final approach. Other road links use Expedition challenges with hazards, secret paths and earned allies. The Burrow is open to exploration. After reaching Latchford, enter the settlement and its Accord Convoy House from Expedition. After reaching Reedbank, its Kitchen visit begins inside the raised ground floor, with an optional carry errand. The surrounding settlement, exterior access and other interiors remain in development.</Text>
    {riverSupported?<Text style={styles.small}>Travel upstream from Reedbank to Millmere after completing the causeway. Secure the berth to arrive. The river currently supports this direction only; use the road connections for a return journey.</Text>:null}
    {activeJourney?<Text style={styles.body}>Finish or recover your active journey before departing again.</Text>:null}
    {gateRequired?<Text style={styles.body}>To depart the Burrow, enter the 3D settlement, walk to the East Gate and interact with the gate keeper. The map is available here for planning.</Text>:null}
    {available.map(route=>{const to=destination(world.at,route)!;const returning=world.at===route.to,river=route.id==='WAY-03';
     const planned=firstLeg?.routeId===route.id&&firstLeg.from===world.at&&firstLeg.to===to;
     return <Pressable key={route.id} accessibilityRole="button" accessibilityLabel={'Travel to '+PLACES[to].name} accessibilityState={{disabled:departureDisabled}} disabled={departureDisabled} onPress={()=>{if(!departureDisabled&&choiceRef.current===choice)onDepart(route.id,planned?{target:selected,outwardRiver:followingRiver}:null);}} style={[styles.route,planned&&styles.plannedRoute,departureDisabled&&{opacity:.5}]}>
      <View style={styles.routeTop}><MaterialCommunityIcons name={river?'sail-boat':'compass-outline'} size={23} color={GOLD}/><Text style={styles.routeName}>{PLACES[to].name}</Text><Text style={styles.small}>{route.id}</Text></View>
      {planned?<Text style={styles.planTitle}>FIRST LEG OF SELECTED ROUTE</Text>:null}
      <Text style={styles.body}>{route.km} km · {route.days} {returning?'prototype return days':'planning days'} · {route.mode}</Text>
      <Text style={styles.small}>{route.brief}</Text><Text style={styles.action}>{activeJourney?'FINISH OR RECOVER ACTIVE JOURNEY':gateRequired?'DEPART AT EAST GATE':river?'BEGIN RIVER VOYAGE':'BEGIN TRAVEL CHALLENGE →'}</Text>
     </Pressable>;
    })}
    {available.length===0&&!direction?<Text style={styles.body}>No playable departure from this location yet.</Text>:null}
    <Text style={styles.section}>Registered connections</Text>
    <Text style={styles.small}>The full register covers {places.length} places and {WORLD_ROUTES.length} connections. Only playable journeys count toward exploration.</Text>
    {WORLD_ROUTES.map(route=><View key={route.id} style={styles.register}>
      <Text style={styles.routeName}>{route.id} · {PLACES[route.from].name} → {PLACES[route.to].name}</Text>
      <Text style={styles.small}>{route.mode} · {route.km} km · {route.days} planning days · {world.completed.includes(route.id)?'Travelled':route.playable?'Prototype':route.id==='WAY-03'&&riverSupported?'Outward river preview':route.id==='WAY-07'&&guidedSupported?'Guided crossing':'In development'}</Text>
    </View>)}
    <Pressable accessibilityRole="button" onPress={onClose} style={styles.close}><Text style={styles.closeText}>Return to Expedition</Text></Pressable>
   </View>
  </ScrollView>
 </View>;
}
const styles=StyleSheet.create({
 overlay:{position:'absolute',top:0,bottom:0,left:0,right:0,backgroundColor:'#04110FED',zIndex:20},
 scroll:{flexGrow:1,justifyContent:'center',alignItems:'center',padding:16,paddingBottom:32},
 panel:{width:'100%',maxWidth:620,gap:12,padding:16,borderColor:'#5D8B75',borderWidth:1,borderRadius:18,backgroundColor:'#0B241C'},
 kicker:{fontSize:11,fontWeight:'900',letterSpacing:2,color:GOLD},title:{fontSize:29,fontWeight:'800',color:CREAM},
 body:{color:CREAM,fontSize:14,lineHeight:20},small:{color:MUTED,fontSize:12,lineHeight:17},
 metrics:{flexDirection:'row',flexWrap:'wrap',gap:7},metric:{color:MINT,fontSize:10,fontWeight:'800',backgroundColor:'#173C32',padding:7,borderRadius:6},
 atlasToolbar:{flexDirection:'row',gap:6,alignItems:'center'},
 atlasTitle:{fontSize:17,fontWeight:'800',color:CREAM},
 mapControl:{minHeight:44,minWidth:52,paddingHorizontal:8,paddingVertical:5,alignItems:'center',justifyContent:'center',gap:2,borderWidth:1,borderColor:'#416858',borderRadius:8,backgroundColor:'#142D26'},
 mapControlActive:{borderColor:GOLD,backgroundColor:'#3A4933'},
 atlas:{height:350,position:'relative',borderWidth:1,borderColor:'#78917B',borderRadius:12,overflow:'hidden',backgroundColor:'#152D29'},
 gridLine:{position:'absolute',backgroundColor:'#A6BC9D',opacity:.067},
 scaleBar:{position:'absolute',bottom:12,left:12,gap:3},
 scaleLine:{height:4,borderBottomWidth:1,borderLeftWidth:1,borderRightWidth:1,borderColor:CREAM},
 scaleText:{color:CREAM,fontSize:10,fontWeight:'700'},
 statusLegend:{flexDirection:'row',flexWrap:'wrap',gap:10},
 statusItem:{flexDirection:'row',alignItems:'center',gap:5},
 statusDot:{height:8,width:8,borderRadius:4},
 north:{position:'absolute',right:10,top:8,color:GOLD,fontWeight:'700',fontSize:12},
 pin:{position:'absolute',width:22,height:22,borderRadius:11,borderWidth:1.5,alignItems:'center',justifyContent:'center'},
 pinLabel:{position:'absolute',justifyContent:'center',alignItems:'center',borderRadius:4,backgroundColor:'#081F1DEF',paddingHorizontal:3},pinLabelText:{color:CREAM,fontSize:10,fontWeight:'700'},pinNumber:{color:CREAM,fontSize:10,fontWeight:'800'},selected:{color:GOLD,fontWeight:'800',fontSize:15},
 topClose:{width:40,height:40,borderRadius:20,alignItems:'center',justifyContent:'center',backgroundColor:'#254B3C'},legend:{flexDirection:'row',flexWrap:'wrap',gap:6},legendChip:{minHeight:44,justifyContent:'center',paddingVertical:7,paddingHorizontal:9,borderWidth:1,borderColor:'#416858',borderRadius:8},legendSelected:{borderColor:GOLD,backgroundColor:'#3A4933'},legendText:{color:CREAM,fontSize:11},
 plan:{gap:5,borderWidth:1,borderColor:'#416858',borderRadius:10,padding:10,backgroundColor:'#112F26'},planTitle:{color:GOLD,fontSize:13,fontWeight:'800'},
 section:{fontSize:19,color:CREAM,fontWeight:'800',marginTop:6},
 route:{borderWidth:1,borderColor:'#617E61',borderRadius:12,padding:12,gap:6,backgroundColor:'#16382B'},
 plannedRoute:{borderColor:GOLD},
 routeTop:{flexDirection:'row',alignItems:'center',gap:8},routeName:{color:CREAM,fontSize:14,fontWeight:'700',flexShrink:1},
 action:{color:GOLD,fontWeight:'800',fontSize:12,letterSpacing:.7,marginTop:4},
 register:{gap:3,borderBottomWidth:1,borderBottomColor:'#29483C',paddingVertical:7},
 close:{padding:14,alignItems:'center',borderRadius:10,backgroundColor:'#E6BE65'},closeText:{fontWeight:'800',color:'#142C21',fontSize:15},
});
