// A mount attempt owns its callbacks even before the async scene is installed.
// A synchronous final checkpoint from the installed scene is still allowed;
// an obsolete late scene may dispose resources but may not write progression.
const owners=new WeakMap<object,object>();
export function createSettlementMount<P>(surface:{current:{snapshot:()=>P}|null}){
 type S={snapshot:()=>P;dispose:()=>void};
 const owner={};owners.set(surface,owner);
 const controller=new AbortController();let session:S|null=null,phase:'live'|'disposing'|'closed'='live';
 const owns=()=>owners.get(surface)===owner;
 const live=()=>phase==='live'&&owns()&&(!session||surface.current===session);
 const canSavePosition=()=>live()||(phase==='disposing'&&owns()&&session!==null&&surface.current===session);
 const attach=(next:S)=>{
  if(!live()){next.dispose();return false;}
  session=next;surface.current=next;return true;
 };
 const dispose=()=>{
  if(phase!=='live')return;
  phase='disposing';
  try{session?.dispose();}
  finally{
   phase='closed';
   if(owns())owners.delete(surface);
   if(session!==null&&surface.current===session)surface.current=null;
   controller.abort();
  }
 };
 return {signal:controller.signal,live,canSavePosition,attach,dispose};
}
