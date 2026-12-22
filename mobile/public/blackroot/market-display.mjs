// Decorative merchandise stays completely inside existing stall collision footprints.
// No new shop inventory, purchases or canon assignments are implied.
import {STALLS} from './hub-layout.mjs';
export function marketDisplayPlan(){
 const boxes=[],produce=[],pots=[],leaves=[];
 const jitter=(i,j)=>Math.sin((i+1)*29+(j+3)*41)*.035;
 for(const [i,[x,n,w,d]] of STALLS.entries()){
  const palette=['#aa422b','#c99a32','#658643','#7b4470','#be7442','#a8a052','#b65531','#7f9a48'];
  // Two shallow slatted display trays across the existing counter top.
  for(const side of [-1,1]){
   const tx=x+side*w*.23,z=-n;
   boxes.push({p:[tx,1.15,z],s:[2.45,.10,1.5],c:'#9f7548'});
   for(const sign of [-1,1]){
    boxes.push({p:[tx+sign*1.20,1.27,z],s:[.09,.25,1.5],c:'#c2a16e'});
    boxes.push({p:[tx,1.27,z+sign*.72],s:[2.45,.25,.09],c:'#c2a16e'});
   }
   if(i===3||i===6){
    for(let k=0;k<4;k++)pots.push({p:[tx+(k-1.5)*.52,1.45,z],s:[.23,.45,.23],c:k%2?'#937b63':'#ba7752'});
   }else{
    for(let j=0;j<15;j++){
     const sx=tx+(j%5-2)*.40+jitter(i,j),sz=z+(Math.floor(j/5)-1)*.38;
     const r=.145+(j%3)*.017;
     produce.push({p:[sx,1.24+r,sz],s:[r,r*(i%2?.85:1.1),r],c:palette[(i+(j%4===0?1:0))%palette.length]});
     if(j%3===0)leaves.push({p:[sx,1.24+2*r,sz],s:[.032,.10,.032],c:'#47764a'});
    }
   }
  }
 }
 return {boxes,produce,pots,leaves};
}
