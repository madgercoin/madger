import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import type { WorldProgress } from './profile';

// Local activities have no access to travel, quest or profile mutation.
type Site='stonewake'|'willowmere';
type Board={name:string;ground:string;par:number};
const ridge=(name:string,rows:string[],par:number):Board=>({name,ground:rows.join(''),par});
const adjacent=(a:number,b:number)=>Math.abs(a%5-b%5)+Math.abs(Math.floor(a/5)-Math.floor(b/5))===1;
const valid=(n:number)=>Number.isInteger(n)&&n>=0&&n<25;
const pulse=(cells:string,i:number)=>cells.split('').map((v,j)=>
  v!=='#'&&(i===j||adjacent(i,j))?(v==='*'?'.':'*'):v).join('');
// Scramble from a lit board to guarantee restoration is possible.
function grove(name:string,rows:string[],switches:number[]):Board {
 const ground=switches.reduce(pulse,rows.join(''));
 return {name,ground,par:switches.length};
}
export const trials={
 stonewake:[
  ridge('The split pass',['S..#F','.#...','*..#.','.#.#.','..*.*'],12),
  ridge('Windcut steps',['*...*','..#..','..S..','...#.','*.F.*'],18),
  ridge('Last light',['*...F','.#.#.','*..#*','.#...','S.*.*'],16),
 ],
 willowmere:[
  grove('A single ember',['#####','##*##','#***#','##*##','#####'],[12]),
  grove('The two boughs',['##*##','#***#','*****','#***#','##*##'],[6,13,17]),
  grove('Festival lights',['#***#','*****','**#**','*****','#***#'],[1,9,10,17,23]),
 ],
} as const;
export function trialAt(w:WorldProgress,locked:boolean):Site|null {
 if(locked||w.journey||!w.visited.includes(w.at))return null;
 if(w.at==='stonewake'&&w.completed.includes('WAY-05'))return w.at;
 if(w.at==='willowmere'&&w.completed.includes('WAY-06'))return w.at;
 return null;
}
export type Turn={cells:string;at:number;won:boolean};
export const beginTrial=(board:Board):Turn=>({cells:board.ground,at:board.ground.indexOf('S'),won:false});
export function playTrial(t:Turn,i:number):Turn {
 if(t.won||!valid(i)||t.cells[i]==='#')return t;
 if(t.at<0){
  const cells=pulse(t.cells,i);
  return {cells,at:-1,won:!cells.includes('.')};
 }
 if(!adjacent(i,t.at)||t.cells[i]==='x'||(t.cells[i]==='F'&&t.cells.includes('*')))return t;
 const cells=t.cells.split('');
 cells[t.at]='x';
 cells[i]='S';
 return {cells:cells.join(''),at:i,won:t.cells[i]==='F'};
}

const pale='#FFF2D7',gold='#FFDA84',mint='#9EE7D0';
function Action({title,press,disabled=false}:{title:string;press:()=>void;disabled?:boolean}){
 return <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityState={{disabled}} disabled={disabled}
  onPress={press} style={[s.action,disabled&&{opacity:.45}]}><Text style={s.actionText}>{title}</Text></Pressable>;
}
export function FieldTrials({site}:{site:Site}){
 const stone=site==='stonewake',boards=trials[site];
 const title=stone?'Cairn Crossing':'Lantern Grove';
 const [index,setIndex]=useState(-1);
 const [path,setPath]=useState<Turn[]>([]);
 const open=(n:number)=>{setIndex(n);setPath(n<0?[]:[beginTrial(boards[n])]);};
 const t=path[path.length-1],board=boards[index];
 const moves=path.length-1;
 const choices=t?t.cells.split('').map((_,i)=>playTrial(t,i)):[];
 const trapped=t&&!t.won&&choices.every(c=>c===t);
 const label=(v:string,i:number)=>{
  if(v==='#')return stone?'Cliff':'Willow';
  if(!stone)return v==='*'?'Lit lantern':'Dark lantern';
  return v==='x'?'Fallen stone':v==='S'?'Madger':v==='*'?'Gold cairn':v==='F'?(t.cells.includes('*')?'Gate locked':'Gate open'):'Stone';
 };
 return <LinearGradient colors={stone?['#354353','#182731']:['#1F493B','#112927']} style={s.frame}>
  <View style={s.row}><MaterialCommunityIcons name={stone?'terrain':'pine-tree'} size={24} color={gold}/>
   <Text style={s.title}>{title}</Text></View>
  {!t?<><Text style={s.body}>{stone?'Find the cairns before the stones give way.':'Rekindle the lanterns under the willows.'} Three local puzzles. Progress lasts until you leave.</Text>
   <Action title={'Play '+title} press={()=>open(0)}/></>:<>
   <Text style={s.kicker}>{index+1} / {boards.length} · {board.name} · {moves} moves · Par {board.par}</Text>
   <Text style={s.body}>{stone?'Tap a neighboring stone to move the paw. Each step breaks the stone behind you. Collect every gold diamond, then reach the flag.':'Tap a lantern to switch it and its neighbors above, below and to either side. Light them all.'}</Text>
   <View style={s.grid}>
    {[0,1,2,3,4].map(r=><View key={r} style={s.cells}>
     {[0,1,2,3,4].map(c=>{
      const i=r*5+c,v=t.cells[i],active=choices[i]!==t,solid=v!=='#'&&v!=='x',lit=v==='*';
      const icon=!solid?(v==='x'?'dots-horizontal':stone?'terrain':'pine-tree'):
       !stone?(lit?'lightbulb-on':'lightbulb-outline'):v==='S'?'paw':v==='F'?'flag-checkered':lit?'diamond-stone':'circle-small';
      return <Pressable key={c} accessibilityRole="button" accessibilityLabel={label(v,i)+', row '+(r+1)+', column '+(c+1)}
       accessibilityState={{disabled:!active}} disabled={!active} onPress={()=>{if(active)setPath([...path,choices[i]]);}}
       style={[s.cell,!solid?s.void:lit?s.lit:stone?s.stone:s.leaf,active&&stone&&s.step]}>
       <MaterialCommunityIcons name={icon} size={24} color={!solid?'#66837C':lit?gold:v==='S'?mint:pale}/>
      </Pressable>;
     })}
    </View>)}
   </View>
   <Text accessibilityLiveRegion="polite" style={s.kicker}>{t.won?(index===boards.length-1?'All three solved!':'Solved!')+(moves<=board.par?'  ★ On par or better':'  · Try for par'):trapped?'No path left. Undo a step or restart.':stone?(t.cells.includes('*')?t.cells.split('*').length-1+' cairns left':'Gate open. Reach the flag.'):(t.cells.split('.').length-1)+' lanterns still dark'}</Text>
   <View style={s.row}>
    {t.won?<Action title={index+1===boards.length?'Play again':'Next puzzle'} press={()=>open((index+1)%boards.length)}/>:<Action title="Undo" disabled={moves===0} press={()=>setPath(path.slice(0,-1))}/>}
    <Action title="Restart" press={()=>open(index)}/>
    <Action title="Leave puzzle" press={()=>open(-1)}/>
   </View>
  </>}
 </LinearGradient>;
}
const s=StyleSheet.create({
 frame:{gap:10,padding:12,borderRadius:18,borderWidth:1,borderColor:'#65837C'},
 row:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:6},grid:{gap:4,alignSelf:'center',width:'100%',maxWidth:320},
 cells:{flexDirection:'row',gap:4},cell:{flex:1,minHeight:44,aspectRatio:1,alignItems:'center',justifyContent:'center',borderRadius:9,borderWidth:1,borderBottomWidth:3,borderColor:'#719389'},
 title:{color:pale,fontWeight:'900',fontSize:19},kicker:{color:mint,fontWeight:'700',fontSize:13},body:{color:pale,fontSize:14,lineHeight:20},
 void:{backgroundColor:'#0E232680',borderColor:'transparent'},lit:{backgroundColor:'#825226',borderColor:'#C29854'},stone:{backgroundColor:'#43566A'},leaf:{backgroundColor:'#21514B'},step:{borderColor:pale},
 action:{flexGrow:1,minHeight:44,justifyContent:'center',padding:8,borderRadius:10,backgroundColor:'#102625',borderWidth:1,borderColor:'#72928A'},
 actionText:{textAlign:'center',color:gold,fontWeight:'800',fontSize:14},
});
