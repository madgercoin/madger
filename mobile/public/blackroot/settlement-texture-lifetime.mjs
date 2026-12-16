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
