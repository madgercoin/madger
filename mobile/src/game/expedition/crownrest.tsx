import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { MaterialCommunityIcons } from '@expo/vector-icons';

// Standalone line-handling practice. A move redistributes the existing rope
// on the crew's workbench. No move operates a closure or changes a journey.
type Job = {
 title:string; order:string; signed:string; sizes:number[]; goal:number[]; par:number; beside:boolean;
};
export const crewBoards:readonly Job[]=[
 {title:'First inspection',order:'Set the practice reels to the guide’s marks.',signed:'All inspection marks match.',
  sizes:[5,3,2],goal:[2,1,2],par:2,beside:false},
 {title:'Drying racks',order:'Divide the damp line between three drying racks.',signed:'The coils are hung to dry.',
  sizes:[7,4,3],goal:[2,4,1],par:5,beside:false},
 {title:'Paired stays',order:'Balance the two main stays and empty the spare reel.',signed:'The paired stays have equal tension.',
  sizes:[8,5,3],goal:[4,4,0],par:7,beside:false},
 {title:'Rescue shelf',order:'Leave two coils on D for the rescue shelf.',signed:'The rescue shelf has its two spare coils.',
  sizes:[8,5,3,2],goal:[1,4,1,2],par:8,beside:true},
 {title:'Rain check',order:'Split the line evenly across A, B and C. Leave D dry.',signed:'Three equal bundles, with D clear.',
  sizes:[9,7,4,3],goal:[3,3,3,0],par:10,beside:true},
 {title:'Season’s end',order:'Use the long rack to prepare four inspection kits.',signed:'All four kits match the crew’s list.',
  sizes:[9,7,5,3],goal:[3,1,2,3],par:16,beside:true},
];
type Shift=[number,number];
type Position={ amounts:number[]; moves:number; prior:Position|null };
type Session={job:number; current:Position; selected:number|null; hint:Shift|null};
type Order={kind:'reel';slot:number}|{kind:'restart'|'undo'|'hint'};
const letter=(i:number)=>'ABCD'[i];
const match=(job:Job,amounts:number[])=>job.goal.every((v,i)=>amounts[i]===v);
export function startCrew(job:number):Session{
 if(!Number.isInteger(job)||job<0||job>=crewBoards.length)throw new RangeError('Unknown work order');
 const sizes=crewBoards[job].sizes;
 const amounts=sizes.map((size,i)=>i===0?size:0);
 return {job,current:{amounts,moves:0,prior:null},selected:null,hint:null};
}
export function lineCount(job:Job,amounts:number[],from:number,to:number){
 if(!Number.isInteger(from)||!Number.isInteger(to)||from<0||to<0||
    from>=job.sizes.length||to>=job.sizes.length||to===from||
    (job.beside&&Math.abs(from-to)!==1))return 0;
 return Math.min(amounts[from],job.sizes[to]-amounts[to]);
}
function transfer(amounts:number[],from:number,to:number,size:number){
 const next=amounts.slice();next[from]-=size;next[to]+=size;return next;
}
// Search from the current position only when requested, so the hint works
// after a detour. Store only the first move on each shortest path.
function suggestion(job:Job,amounts:number[]):Shift|null{
 const queue:{amounts:number[];first:Shift|null}[]=[{amounts,first:null}];
 const seen=new Set([amounts.join(',')]);
 for(let head=0;head<queue.length;head++){
  const node=queue[head];
  for(let a=0;a<amounts.length;a++)for(let b=0;b<amounts.length;b++){
   const count=lineCount(job,node.amounts,a,b);
   if(!count)continue;
   const next=transfer(node.amounts,a,b,count),key=next.join(',');
   if(seen.has(key))continue;
   const first:Shift=node.first??[a,b];
   if(match(job,next))return first;
   seen.add(key);queue.push({amounts:next,first});
  }
 }
 return null;
}
export function crewAction(state:Session,action:Order):Session{
 const {job,current,selected}=state,board=crewBoards[job],amounts=current.amounts;
 if(action.kind==='restart')return startCrew(job);
 if(action.kind==='undo'){
  return current.prior?{job,current:current.prior,selected:null,hint:null}:state;
 }
 if(match(board,amounts))return state;
 if(action.kind==='hint'){
  const hint=suggestion(board,amounts);
  return {...state,selected:hint?.[0]??null,hint};
 }
 if(action.kind!=='reel')return state;
 const slot=action.slot;
 if(selected===null){
  if(!board.sizes.some((_,i)=>lineCount(board,amounts,slot,i)>0))return state;
  return {...state,selected:slot,hint:null};
 }
 if(slot===selected)return {...state,selected:null,hint:null};
 const count=lineCount(board,amounts,selected,slot);
 if(!count)return state;
 const next=transfer(amounts,selected,slot,count);
 return {job,current:{amounts:next,moves:current.moves+1,prior:current},selected:null,hint:null};
}

const gold='#ffdc86',light='#fff4d8',mint='#a4ebc9',cream='#fbe5b2',ink='#132b25';
const pct=(n:number):`${number}%`=>`${n}%`;
// A miniature canopy and a sagging, tagged-off span. The red crossed
// barrier is permanent, even when every reel is balanced.
function Canopy(){
 return <View pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={s.picture}>
  <LinearGradient colors={['#386e64','#7ea983','#fed990']} style={StyleSheet.absoluteFill}/>
  <View style={s.sun}/>
  {[0,1,2,3,4,5,6,7,8,9,10].map(i=>
   <View key={i} style={[s.tree,{left:pct(i*10-3),top:23+8*Math.sin(i*2.4),backgroundColor:i%2?'#54846b':'#679370'}]}/>)}
  <LinearGradient colors={['#254f43','#092c2b']} style={s.gorge}/>
  {([-1,1] as const).map(side=><View key={side} style={[s.bank,side===-1?{left:0}:{right:0,transform:[{scaleX:-1}]}]}>
   <View style={s.ledge}/>
   <View style={s.trunk}/>
   {[0,1,2,3,4,5].map(i=><View key={i} style={[s.leaves,{left:pct(14*i-24),top:[-8,-21,-18,-15,-24,-12][i],backgroundColor:['#1c5640','#2e7051','#54824d'][i%3]}]}/>)}
   <View style={s.post}/><View style={s.peg}/>
  </View>)}
  <View style={s.span}>
   {Array.from({length:17},(_,i)=>{
    const sag=Math.sin(i*Math.PI/16);
    return <View key={i} style={{flex:1,top:11*sag}}>
     <View style={[s.board,{backgroundColor:i%3?'#bc8752':'#d9a15a'}]}/>
     <View style={[s.cord,{top:0}]}/><View style={[s.cord,{top:12}]}/>
     {i%4===0?<View style={s.ties}/>:null}
    </View>;
   })}
  </View>
  <View style={s.barrier}>
   <View style={[s.cross,{transform:[{rotate:'39deg'}]}]}/>
   <View style={[s.cross,{transform:[{rotate:'-39deg'}]}]}/>
   <View style={s.rivet}/>
  </View>
 </View>;
}

function Button({label,press,primary=false,disabled=false,calm}:{label:string;press:()=>void;primary?:boolean;disabled?:boolean;calm:boolean}){
 return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} accessibilityState={{disabled}}
  onPress={()=>{if(!disabled)press();}}
  style={({pressed})=>[s.action,primary&&s.goldAction,disabled&&s.inactive,pressed&&!calm&&s.pressed]}>
  <Text style={[s.actionLabel,primary&&{color:ink}]}>{label}</Text>
 </Pressable>;
}

function Reel({i,state,calm,press}:{i:number;state:Session;calm:boolean;press:()=>void}){
 const {selected,current:{amounts}}=state,job=crewBoards[state.job];
 const level=amounts[i],size=job.sizes[i],target=job.goal[i],balanced=target===level;
 const picked=selected===i,hinted=state.hint?.[1]===i;
 const receives=selected===null?0:lineCount(job,amounts,selected,i);
 const enabled=!match(job,amounts)&&(selected===null?
  amounts.some((_,to)=>lineCount(job,amounts,i,to)>0):picked||receives>0);
 const name='Reel '+letter(i)+', '+level+' of '+size+' coils, goal '+target;
 const after=level+receives;
 const desc=(balanced?', on target':'')+(picked?', selected source':receives?
  ', receive '+receives+' to reach '+after+(after===target?', exact match':''):
  selected===null&&level>0&&!enabled&&!match(job,amounts)?', no free receiver':'');
 const hint=picked?'Cancel source selection':receives&&selected!==null?'Transfer from '+letter(selected):'Select as source';
 const face=picked?gold:hinted?'#a4dfff':balanced?mint:light;
 return <Pressable accessibilityRole="button" accessibilityLabel={name+desc} accessibilityState={{selected:picked,disabled:!enabled}}
  accessibilityHint={enabled?hint:undefined} disabled={!enabled} onPress={()=>{if(enabled)press();}}
  style={({pressed})=>[s.reel,balanced&&s.balanced,receives>0&&s.receiver,picked&&s.chosen,hinted&&s.hinted,pressed&&!calm&&s.pressed]}>
  <Text style={[s.letter,{color:face}]}>{letter(i)}</Text>
  <Text style={[s.reading,{color:face}]}>{level}/{size}</Text>
  <View style={s.spindle} pointerEvents="none">
   <View style={s.core}/>
   <View style={s.cap}/>
   {Array.from({length:size},(_,j)=>{
    const wound=j>=size-level,preview=!wound&&j>=size-after;
    return <View key={j} style={[s.coil,wound?s.wound:preview?s.previewCoil:s.gap,balanced&&wound&&s.tealCoil]}>
     {wound?[0,1,2,3,4].map(k=><View key={k} style={s.braid}/>):preview?<View style={s.previewDash}/>:null}
    </View>;
   })}
   <View style={s.cap}/>
   <View style={[s.mark,{bottom:target*9+2}]}/>
  </View>
  <Text style={s.goal}>Goal {target}</Text>
  <Text style={[s.footerText,{color:face}]}>{picked?'Send':receives?'+'+receives:balanced?'✓':level===0?'Empty':!enabled&&selected===null?'Hold':level===size?'Full':' '}</Text>
 </Pressable>;
}

function instruction(state:Session){
 const {current:{amounts},selected,hint}=state,job=crewBoards[state.job];
 if(hint){
  const [a,b]=hint;
  return 'Hint · Send '+lineCount(job,amounts,a,b)+' from '+letter(a)+' to '+letter(b)+'. Tap '+letter(b)+'.';
 }
 if(selected!==null){
  const options=amounts.map((_,i)=>lineCount(job,amounts,selected,i)?letter(i):'').filter(Boolean);
  return 'Send from '+letter(selected)+' to '+options.join(' or ')+'. Blue slots show the transfer. Tap '+letter(selected)+' to cancel.';
 }
 const count=amounts.filter((v,i)=>v===job.goal[i]).length;
 return count+' of '+amounts.length+' on target. Choose a reel with rope.';
}

type CrewView={current:Session|null;list:boolean;best:(number|undefined)[]};
export function CrownrestActivity({calm}:{calm:boolean}){
 const [view,setView]=useState<CrewView>({current:null,list:false,best:[]});
 const {current:state,list,best}=view;
 // A callback from a previous board must never apply to a new work order.
 const change=(next:CrewView)=>setView(now=>now===view?next:now);
 const open=(job:number)=>change({current:startCrew(job),list:false,best});
 const close=()=>change({current:null,list:false,best});
 const menu=()=>change({current:null,list:true,best});
 const heading=<View style={s.row}>
  <View style={s.badge}><MaterialCommunityIcons name="bridge" size={23} color={gold}/></View>
  <View style={{flex:1}}>
   <Text style={s.kicker}>CROWNREST</Text><Text accessibilityRole="header" style={s.title}>Bridge Crew</Text>
  </View>
 </View>;
 if(!state)return <LinearGradient colors={['#214b3d','#0d2824']} style={s.frame}>
  {heading}
  {list?<><Text style={s.body}>Choose a work order. Best moves last until you leave the atlas.</Text>
   {crewBoards.map((job,i)=><Pressable key={i} accessibilityRole="button" accessibilityLabel={'Play '+job.title} accessibilityHint={job.sizes.length+' reels, par '+job.par+(best[i]!==undefined?', best '+best[i]:'')}
    onPress={()=>open(i)} style={({pressed})=>[s.order,pressed&&!calm&&s.pressed]}>
    <Text style={s.number}>{i+1}</Text>
    <View style={{flex:1}}><Text style={s.jobTitle}>{job.title}</Text>
     <Text style={s.small}>{job.sizes.length} reels · Par {job.par}{best[i]!==undefined?' · Best '+best[i]:''}</Text></View>
    <MaterialCommunityIcons name={best[i]===undefined?'chevron-right':'check-circle'} size={20} color={mint}/>
   </Pressable>)}
   <Button label="Close work orders" calm={calm} press={close}/>
  </>:<>
   <Canopy/>
   <Text style={s.body}>Balance rope on the crew’s reels, from drying gear to stocking the rescue shelf. Six local puzzles. The marked span stays closed.</Text>
   <Button primary label="Play Bridge Crew" calm={calm} press={()=>open(0)}/>
   {best.length>0?<Button label="Work orders" calm={calm} press={menu}/>:null}
  </>}
 </LinearGradient>;
 const job=crewBoards[state.job],done=match(job,state.current.amounts),moves=state.current.moves;
 function act(action:Order){
  if(!state)return;
  const next=crewAction(state,action);
  if(next===state)return;
  const record=best.slice();
  if(match(job,next.current.amounts))record[state.job]=Math.min(record[state.job]??Infinity,next.current.moves);
  change({current:next,list:false,best:record});
 }
 return <LinearGradient colors={['#214b3d','#0d2824']} style={s.frame}>
  <View style={s.row}>
   <Text style={s.kicker}>BRIDGE CREW · {state.job+1}/{crewBoards.length}</Text>
   <Text style={s.counter}>{moves} {moves===1?'move':'moves'} · Par {job.par}</Text>
  </View>
  <Text accessibilityRole="header" style={s.title}>{job.title}</Text>
  <Text style={s.body}>{job.order}</Text>
  <View style={s.rules}>
   <Text style={s.small}>Tap a source, then a destination. Rope winds until the first reel empties or the second fills. Match every goal.</Text>
   <Text style={s.constraint}>{job.beside?'↔  Neighboring reels only':'↔  Transfer between any two reels'}</Text>
  </View>
  <View style={s.rack}>
   {job.sizes.map((_,i)=><Reel key={i} i={i} calm={calm} state={state} press={()=>act({kind:'reel',slot:i})}/>)}
  </View>
  <Text accessibilityLiveRegion="polite" style={s.status}>
   {done?job.signed+' '+(moves===job.par?'Perfect par!':'Best '+best[state.job]+' moves.'):instruction(state)}
  </Text>
  {done?<View style={s.finish}>
   <Canopy/>
   <Text style={s.small}>The closure stays in place.</Text>
   <Button primary calm={calm} label={state.job+1===crewBoards.length?'Play again':'Next order'}
    press={()=>open((state.job+1)%crewBoards.length)}/>
  </View>:null}
  <View style={s.row}>
   <Button label="Undo" calm={calm} disabled={!state.current.prior} press={()=>act({kind:'undo'})}/>
   {!done?<Button label="Hint" calm={calm} press={()=>act({kind:'hint'})}/>:null}
   <Button label="Restart" calm={calm} press={()=>act({kind:'restart'})}/>
  </View>
  <View style={s.row}>
   <Button label="Work orders" calm={calm} press={menu}/>
   <Button label="Leave board" calm={calm} press={close}/>
  </View>
 </LinearGradient>;
}

const s=StyleSheet.create({
 frame:{borderRadius:18,borderColor:'#749378',borderWidth:1,padding:12,gap:9},
 row:{flexDirection:'row',flexWrap:'wrap',gap:6,alignItems:'center'},
 badge:{borderRadius:15,padding:7,backgroundColor:'#16352d',borderColor:'#738b5a',borderWidth:1,marginRight:3},
 title:{fontWeight:'900',fontSize:21,color:light},
 kicker:{color:gold,fontSize:11,letterSpacing:1.4,fontWeight:'900'},
 counter:{fontSize:13,fontWeight:'800',color:mint,marginLeft:'auto'},
 body:{color:light,fontSize:14,lineHeight:20},
 order:{flexDirection:'row',alignItems:'center',gap:10,backgroundColor:'#193a32',borderWidth:1,borderColor:'#638578',borderRadius:11,minHeight:56,padding:9},
 number:{color:gold,fontSize:21,fontWeight:'900',width:24,textAlign:'center'},
 jobTitle:{fontSize:16,fontWeight:'800',color:light},
 small:{fontSize:13,lineHeight:18,color:'#d7e8da'},
 action:{minHeight:46,flexGrow:1,justifyContent:'center',alignItems:'center',paddingHorizontal:9,paddingVertical:8,backgroundColor:'#0c2824',borderRadius:11,borderWidth:1,borderBottomWidth:3,borderColor:'#64877b'},
 goldAction:{backgroundColor:gold,borderColor:'#d7a556'},
 actionLabel:{color:gold,fontSize:14,fontWeight:'800',textAlign:'center'},
 inactive:{opacity:.48},pressed:{opacity:.83,transform:[{scale:.974}]},
 picture:{height:88,borderWidth:1,borderColor:'#71937d',borderRadius:12,overflow:'hidden'},
 sun:{position:'absolute',left:'60%',top:6,width:25,height:25,borderRadius:14,backgroundColor:'#ffdf8d',borderColor:'#f8d479',borderWidth:3},
 tree:{position:'absolute',width:'17%',height:78,borderRadius:50},
 gorge:{position:'absolute',left:0,right:0,bottom:0,height:35,borderTopLeftRadius:60,borderTopRightRadius:60},
 bank:{position:'absolute',width:'22%',top:38,bottom:-4,backgroundColor:'#573e2c',borderTopRightRadius:10},
 ledge:{position:'absolute',top:-6,width:'104%',height:12,backgroundColor:'#879e4f',borderRadius:7,borderBottomWidth:4,borderBottomColor:'#4e6b39'},
 trunk:{position:'absolute',left:'30%',top:-35,height:33,width:9,backgroundColor:'#6c5135',transform:[{rotate:'9deg'}]},
 leaves:{position:'absolute',height:38,width:'65%',borderRadius:32},
 post:{position:'absolute',right:1,top:-23,width:7,height:36,borderRadius:2,backgroundColor:'#5a3626',borderColor:'#986343',borderWidth:1},
 peg:{position:'absolute',right:0,top:-21,width:9,height:5,backgroundColor:gold,borderRadius:3},
 span:{position:'absolute',left:'20%',right:'20%',top:22,flexDirection:'row',height:24},
 board:{position:'absolute',top:16,left:0,right:0,height:9,borderWidth:1,borderBottomWidth:3,borderColor:'#72472d'},
 cord:{position:'absolute',left:-1,right:-1,height:3,borderRadius:2,backgroundColor:'#67432c'},
 ties:{position:'absolute',left:0,top:0,width:3,height:18,backgroundColor:'#52372b'},
 barrier:{position:'absolute',left:'23%',top:21,width:26,height:25,alignItems:'center',justifyContent:'center'},
 cross:{position:'absolute',width:28,height:7,borderRadius:2,borderWidth:1,borderColor:'#762e21',backgroundColor:'#ef7250'},
 rivet:{width:5,height:5,borderRadius:3,backgroundColor:cream},
 rules:{borderRadius:10,backgroundColor:'#112e28',padding:9,gap:4},
 constraint:{color:gold,fontWeight:'800',fontSize:13,lineHeight:18},
 rack:{width:'100%',maxWidth:380,alignSelf:'center',flexDirection:'row',gap:4},
 reel:{flex:1,minWidth:44,paddingVertical:7,gap:2,borderRadius:11,alignItems:'center',borderColor:'#5b8073',borderWidth:1.5,borderBottomWidth:4,backgroundColor:'#15352f'},
 receiver:{backgroundColor:'#2d5542',borderColor:'#96cb97'},
 balanced:{backgroundColor:'#1c4e43',borderColor:'#61a58a'},
 chosen:{backgroundColor:'#593f28',borderColor:gold},
 hinted:{backgroundColor:'#205064',borderColor:'#a4dfff'},
 letter:{fontSize:16,fontWeight:'900'},reading:{fontSize:16,fontWeight:'800',fontVariant:['tabular-nums']},
 spindle:{height:98,width:'91%',maxWidth:69,justifyContent:'flex-end',alignItems:'center',marginVertical:4},
 core:{position:'absolute',width:'38%',top:5,bottom:4,backgroundColor:'#8a6746',borderRadius:3},
 cap:{height:7,width:'87%',backgroundColor:'#b98650',borderColor:'#e5b77d',borderWidth:1,borderBottomWidth:2,borderBottomColor:'#62432e',borderRadius:3},
 coil:{width:'72%',height:9,borderRadius:5,borderWidth:1,flexDirection:'row',justifyContent:'space-evenly',overflow:'hidden'},
 gap:{borderColor:'#805f40',backgroundColor:'#443928'},
 wound:{borderColor:'#a26b2d',backgroundColor:'#ffce69'},
 tealCoil:{borderColor:'#3a8069',backgroundColor:'#8ee0b1'},
 previewCoil:{backgroundColor:'#326379',borderColor:'#9cdcf3',alignItems:'center'},
 previewDash:{width:'55%',height:2,borderRadius:1,backgroundColor:'#c8f2ff'},
 braid:{height:11,width:2,backgroundColor:'#48341755',transform:[{rotate:'27deg'}],top:-2},
 mark:{position:'absolute',width:'22%',right:0,height:5,borderRadius:2,backgroundColor:light,borderWidth:1,borderColor:'#2e3228'},
 goal:{fontSize:12,fontWeight:'800',color:cream,textAlign:'center'},
 footerText:{fontSize:13,fontWeight:'800',textAlign:'center'},
 status:{fontSize:14,lineHeight:19,color:mint,fontWeight:'700'},finish:{gap:7},
});
