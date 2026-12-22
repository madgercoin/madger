// Settle every texture request before disposing a partial scene. A late load
// must not create an orphan GPU resource after another request has failed.
export async function loadAll(promises){const results=await Promise.allSettled(promises),failed=results.find(r=>r.status==='rejected');if(failed)throw failed.reason;return results.map(r=>r.value);}
/** Abort may finish the scene before an uncancellable image request settles.
 * Closed ownership immediately disposes late textures, even if another loader
 * rejects and the already-dead scene's catch cannot repeat its teardown. */
// A disposal event listener may throw. Keep draining owned resources, but
// preserve the first failure (including non-Error thrown values).
export function releaseAll(resources,release){
 let failed=false,failure;
 for(const resource of resources){try{release(resource);}catch(error){if(!failed){failed=true;failure=error;}}}
 if(failed)throw failure;
}
export function createTextureLifetime(){
 const retained=new Set(),disposed=new WeakSet();let closed=false;
 const release=texture=>{if(disposed.has(texture))return;disposed.add(texture);texture.dispose();};
 return {
  add(texture){if(disposed.has(texture))return;if(closed)release(texture);else retained.add(texture);},
  dispose(){if(closed)return;closed=true;const owned=[...retained];retained.clear();releaseAll(owned,release);},
  get size(){return retained.size;},
 };
}

/** Retire a settlement before invoking external callbacks. Even a failed
 * listener removal cannot let an obsolete surface act on a newer session.
 * Explicit exit checkpoints once; abort and frame-guard teardown do not. */
export function createSettlementSurfaceLifetime({retire,checkpoint,beforeListeners,afterListeners}){
 let closed=false,eventError=null;const listeners=[];
 const listen=(target,name,fn,opt)=>{
  if(closed)return;
  const guarded=function(...args){
   if(closed)return;
   try{return fn.apply(this,args);}
   catch(error){
    // Mount-time and teardown failures must retain their original semantics.
    // Only a still-live, fully mounted surface can enter frame recovery.
    if(closed||!eventError)throw error;
    eventError(error);
   }
  };
  listeners.push(()=>target.removeEventListener(name,guarded,opt));
  target.addEventListener(name,guarded,opt);
 };
 const dispose=(withCheckpoint=false)=>{
  if(closed)return;closed=true;
  releaseAll([
   retire,...(withCheckpoint===true?[checkpoint]:[]),...beforeListeners,
   ()=>releaseAll(listeners.splice(0),fn=>fn()),...afterListeners
  ],fn=>fn());
 };
 return {listen,dispose,setEventErrorHandler:handler=>{if(!closed)eventError=handler;},get closed(){return closed;}};
}

/** Audio teardown has three independent operations per element. */
export function releaseSettlementAudio(audio){
 releaseAll(Object.values(audio).filter(Boolean),a=>releaseAll([
  ()=>a.pause(),()=>a.removeAttribute('src'),()=>a.load()
 ],fn=>fn()));
}

/** Shared ownership for authored settlement meshes and their aliased maps. */
export function createSettlementMeshLifetime(textures){
 const instances=createTextureLifetime(),geometries=createTextureLifetime(),materials=createTextureLifetime();
 // A late GLTF can resolve after this owner has closed. Adding its resources
 // then disposes them immediately, and a throwing dispose listener must not
 // abandon the rest of that material or the rest of the scene traversal.
 const addMaterial=m=>releaseAll([
  ()=>releaseAll(Object.values(m).filter(v=>v?.isTexture),v=>textures.add(v)),
  ()=>materials.add(m),
 ],fn=>fn());
 return {
  addMaterial,
  add(root){
   let failed=false,failure;
   root.traverse(o=>{
    try{releaseAll([
     ()=>{if(o.isInstancedMesh)instances.add(o);},
     ()=>{if(o.geometry)geometries.add(o.geometry);},
     ()=>{if(o.material)releaseAll(Array.isArray(o.material)?o.material:[o.material],addMaterial);},
    ],fn=>fn());}catch(error){if(!failed){failed=true;failure=error;}}
   });
   if(failed)throw failure;
  },
  dispose(){releaseAll([instances,materials,geometries,textures],owner=>owner.dispose());}
 };
}
