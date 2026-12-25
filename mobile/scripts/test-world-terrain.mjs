import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { terrainHeight, terrainProfile, terrainBiome, terrainSurfaceHeight, sceneryProfile, atmosphereProfile, foliageSway } from '../public/blackroot/terrain.mjs';

const presets = JSON.parse(readFileSync(new URL('../public/blackroot/world-presets.json', import.meta.url), 'utf8'));
const routes = Object.keys(presets.routes);
const expected = ['main','rootway','ridge','deep','mosswalk','root-arch','log-crossing','causeway','watchtower','gearworks','mudslide','crystal-vein','ancient-vault','hollow','grotto'];

test('all 15 existing route IDs have biome and finite authored terrain profiles', () => {
  assert.deepEqual([...routes].sort(), expected.sort());
  for (const route of routes) {
    assert(['forest','ruins','cavern'].includes(terrainBiome(presets, route)), route);
    const profile = terrainProfile(presets, route);
    for (const value of Object.values(profile)) assert(Number.isFinite(value), route);
    assert(profile.bank >= 0 && profile.bank <= 4, route);
  }
  assert.equal(terrainBiome(presets,'ridge'),'ruins');
  assert.equal(terrainBiome(presets,'crystal-vein'),'cavern');
});

test('the running surface stays collision-aligned and gaps remain cut', () => {
  for (const route of routes) for (const centre of [-8.5,0,8.5]) {
    const profile=terrainProfile(presets,route);
    for (const distance of [0,140,455,680,1080]) for(const lane of [-2.15,0,2.15]) {
      assert.equal(terrainHeight(profile,centre+lane,distance,centre),-.33,route);
      assert.equal(terrainHeight(profile,centre+lane,distance,centre,true),-2.4,route);
    }
  }
});

test('all routes produce bounded, nonflat shoulder relief without unsafe lane heights', () => {
  const signatures=new Set();
  for(const route of routes) {
    const profile=terrainProfile(presets,route);
    const elevations=[40,150,260,470,700].map(d=>terrainHeight(profile,10,d,0));
    elevations.forEach(v=>assert(v>=-.33&&v<=5,route));
    assert(elevations.some(v=>v>.01),route);
    signatures.add(elevations.map(v=>v.toFixed(3)).join(','));
  }
  assert.equal(signatures.size,routes.length,'Each planned route must have identifiable geology');
});

test('malformed or unavailable visual presets cannot break the route surface', () => {
  assert.equal(terrainBiome(null,'main'),'forest');
  assert.equal(terrainProfile(null,'main').bank,1.5);
  const sanitized=terrainProfile({terrainProfiles:{main:{bank:Infinity,ripple:-8,frequency:2,strata:1e9}}},'main');
  assert.equal(terrainHeight(sanitized,2.15,33,0),-.33,'Playable running lanes remain flat');
  const shoulder=terrainHeight(sanitized,5,33,0);
  assert(Number.isFinite(shoulder)&&shoulder>=-.33&&shoulder<=5,'Malformed relief is bounded');
});

test('all fifteen boards have unique bounded, repeatable scenery direction', () => {
  assert.deepEqual(Object.keys(presets.sceneryProfiles).sort(), [...routes].sort());
  const placements = new Set();
  for (const route of routes) {
    const visual = sceneryProfile(presets, route);
    assert.deepEqual(visual, sceneryProfile(presets, route), route + ' changed between evaluations');
    assert(Number.isSafeInteger(visual.seed) && visual.seed >= 0, route);
    assert(visual.understory >= .15 && visual.understory <= 1.4, route);
    assert(visual.rootScale >= .2 && visual.rootScale <= 1.6, route);
    assert(visual.treeScale >= 0 && visual.treeScale <= 1.4, route);
    if (terrainBiome(presets, route) === 'cavern') assert.equal(visual.treeScale, 0, route);
    placements.add(visual.seed);
  }
  assert.equal(placements.size, routes.length, 'Distinct paths must not repeat the same planting layout');
  assert(sceneryProfile(presets, 'mosswalk').understory > sceneryProfile(presets, 'gearworks').understory);
  assert(sceneryProfile(presets, 'root-arch').rootScale > sceneryProfile(presets, 'causeway').rootScale);
});

test('rendered terrain and anchored scenery agree without changing the three safe lanes', () => {
  for (const route of routes) for (const centre of [-8.5, 0, 8.5]) {
    const profile = terrainProfile(presets, route);
    for (const distance of [0, 19.4, 140, 455, 680, 1080]) {
      for (const lane of [-2.15, 0, 2.15]) {
        assert.equal(terrainSurfaceHeight(profile, centre + lane, distance, centre), -.33, route);
        assert.equal(terrainSurfaceHeight(profile, centre + lane, distance, centre, true), -2.4, route);
      }
      for (const offset of [-13, -7, -4.5, 4.5, 7, 13]) {
        const x = centre + offset;
        const elevation = terrainSurfaceHeight(profile, x, distance, centre);
        assert(Number.isFinite(elevation) && elevation >= -.33 && elevation <= 5, route);
        const shoulder = Math.max(0, Math.min(1, (Math.abs(offset) - 3.5) / 3.8));
        const eased = shoulder * shoulder * (3 - 2 * shoulder);
        const expectedSurface = Math.max(-.33, Math.min(5,
          terrainHeight(profile, x, distance, centre)
          + eased * (Math.sin(distance * .31 + x * .37) * .16
            + Math.sin(distance * .67 - x * .21) * .08)));
        assert(Math.abs(elevation - expectedSurface) < 1e-10, route + ' anchor detached from terrain');
      }
    }
  }
});

test('bad scenery configuration cannot produce nonfinite transforms', () => {
  const fallback = sceneryProfile(null, 'main');
  assert.deepEqual(fallback, { seed: 0, treeScale: 1, understory: 1, rootScale: 1 });
  const invalid = sceneryProfile({ sceneryProfiles: { main: {
    seed: Infinity, treeScale: -999, understory: NaN, rootScale: 9e20
  } } }, 'missing-route');
  assert.deepEqual(invalid, { seed: 0, treeScale: 0, understory: 1, rootScale: 1.6 });
});
test('all 15 routes have unique, bounded natural-light and depth-haze presets', () => {
  assert.deepEqual(Object.keys(presets.atmosphereProfiles).sort(), [...routes].sort());
  const signatures=new Set();
  for(const route of routes){
    const profile=atmosphereProfile(presets,route);
    assert.deepEqual(profile,atmosphereProfile(presets,route),'Lighting must be stable across reloads');
    assert(profile.fogDensity>=.006&&profile.fogDensity<=.038,route+' haze');
    assert(profile.hemisphere>=.8&&profile.hemisphere<=2.5,route+' ambient');
    assert(profile.environment>=.1&&profile.environment<=.5,route+' PBR environment');
    assert(profile.fill>=5&&profile.fill<=40,route+' localized fill');
    assert(profile.exposure>=.95&&profile.exposure<=1.4,route+' exposure');
    assert(/^#[a-fA-F0-9]{6}$/.test(profile.fillColor),route+' color');
    signatures.add(profile.fogDensity+':'+profile.fillColor);
  }
  assert.equal(signatures.size,routes.length,'Biome lighting must distinguish each route');
  assert(atmosphereProfile(presets,'ridge').fogDensity<atmosphereProfile(presets,'deep').fogDensity,
    'Distant exterior architecture should be clearer than subterranean tunnels');
  assert(atmosphereProfile(presets,'crystal-vein').fill>atmosphereProfile(presets,'deep').fill,
    'Crystal veins require distinct mineral illumination');
});

test('malformed atmospheric metadata never changes gameplay or produces unsafe lighting', () => {
  const fallback=atmosphereProfile(null,'main');
  assert.equal(fallback.fogDensity,.012);
  assert.equal(fallback.fillColor,'#ffb257');
  const broken=atmosphereProfile({atmosphereProfiles:{main:{
    fogDensity:-100,hemisphere:NaN,environment:Infinity,fill:1e40,
    exposure:-Infinity,fillColor:'javascript:alert(1)'
  }}},'missing');
  assert.deepEqual(broken,{
    fogDensity:.006,hemisphere:2,environment:.32,fill:40,
    exposure:1.2,fillColor:'#ffb257'
  });
});

test('forest foliage has subtle reproducible breeze without affecting track geometry', () => {
  for(const time of [0,1.25,3,12,120])for(const distance of [0,31,140,670]){
    const tilt=foliageSway(time,distance,1);
    assert(Number.isFinite(tilt)&&Math.abs(tilt)<=.04601,'Wind exceeds safe angular bound');
    assert.equal(tilt,foliageSway(time,distance,1),'Animated plants must be deterministic');
  }
  assert.notEqual(foliageSway(1,52,1),foliageSway(2,52,1),'Frozen foliage');
  assert.equal(foliageSway(NaN,52,1),foliageSway(0,52,1),'Invalid frame time');
  const p=terrainProfile(presets,'rootway');
  assert.equal(terrainSurfaceHeight(p,2.15,52,0),-.33,
    'Sway must never change lane, collision or save geometry');
});


test('all three physical branch surfaces exist before the runner makes the choice',async()=>{
 const {visibleRoads,nearestRoad}=await import('../public/blackroot/terrain.mjs');
 const offset=(route,d)=>({rootway:-1,ridge:0,deep:1,mosswalk:-1,'root-arch':0,'log-crossing':1}[route]||0)*(2.15+6.35*Math.min(1,Math.max(0,(d-(d<450?140:455))/24)));
 const main={route:'main',forkStage:0};
 assert.deepEqual(visibleRoads(main,130,offset).map(r=>r.route),['main']);
 const split=visibleRoads(main,160,offset);
 assert.equal(split.length,3);assert(split[0].centre<split[1].centre&&split[1].centre<split[2].centre);
 assert.equal(nearestRoad(split,8).route,'deep');
 assert.deepEqual(visibleRoads({route:'rootway',majorPath:'rootway'},470,offset).map(r=>r.route),['mosswalk','root-arch','log-crossing']);
 assert.deepEqual(visibleRoads({route:'ridge',majorPath:'ridge'},470,offset).map(r=>r.route),['causeway','watchtower','gearworks']);
 assert.equal(visibleRoads(main,140,offset)[0].halfWidth,3.25/3);
});


test('narrow fork shoulders use the identical height for terrain and grounded scenery',async()=>{
 const {roadSurfaceHeight,nearestRoad}=await import('../public/blackroot/terrain.mjs');
 const roads=[{route:'lower',centre:-2.15,halfWidth:4.875,height:-.3},{route:'upper',centre:0,halfWidth:1.08,height:.65},{route:'tunnel',centre:2.15,halfWidth:1.08,height:0}];
 assert.equal(nearestRoad(roads,0).route,'upper','overlapping lower road must not swallow the raised entrance');
 for(const road of roads)for(const x of [-8,-4,-2,0,2,4,8]){
   const y=roadSurfaceHeight({bank:1.5,ripple:.9,frequency:.13,strata:0},road,x,456);
   assert(Number.isFinite(y));
   if(Math.abs(x-road.centre)<=road.halfWidth)assert(Math.abs(y-(-.33+road.height))<1e-10);
 }
});

test('legacy tunnels retain their own floor without changing modern branch geography',async()=>{
 const {visibleRoads,nearestRoad,roadSurfaceHeight}=await import('../public/blackroot/terrain.mjs');
 const {legacyCharacters}=await import('../public/blackroot/characters.mjs');
 const bridge=legacyCharacters(class {});
 const at=(run,d)=>visibleRoads(run,d,bridge.pathOffset,bridge.pathHeight,bridge.pathWidth);
 for(const route of ['hollow','grotto'])for(const d of [230,680,825]){
  const roads=at({route,majorPath:'deep'},d);
  assert.deepEqual(roads.map(r=>r.route),[route]);
  for(const lane of [-2.15,0,2.15]){
   const road=nearestRoad(roads,lane);
   assert.equal(road.height,0);
   assert.equal(roadSurfaceHeight(terrainProfile(presets,road.route),road,lane,d),-.33,
    route+' lane '+lane+' must match the playable hero floor');
  }
 }
 const before=at({route:'deep',majorPath:'deep'},680);
 assert.deepEqual(before.map(r=>r.route),['mudslide','crystal-vein','ancient-vault']);
 assert.equal(before[1].height,1.9,'modern elevated path remains intact');
 for(const route of ['mudslide','crystal-vein','ancient-vault'])
  assert.deepEqual(at({route,majorPath:'deep'},680),before,'modern branch selection preserves geography');
 const source=readFileSync(new URL('../public/blackroot/renderer.mjs',import.meta.url),'utf8');
 assert(source.includes("const terrainFamily=s.route==='hollow'||s.route==='grotto'?s.route:s.majorPath"));
 assert(source.includes('this.terrainRoute!==terrainFamily'),'same-distance legacy checkpoint invalidates modern mesh cache');
});


test('terrain sampling fast paths preserve original exact height and nearest-road ties',async()=>{
 const {roadSurfaceHeight,visibleRoads,nearestRoad}=await import('../public/blackroot/terrain.mjs');
 const smooth=v=>{const x=Math.max(0,Math.min(1,v));return x*x*(3-2*x);};
 // Frozen pre-optimization formula, independent of production helpers.
 const reference=(profile,x,d,centre,gap)=>{
  if(gap)return -2.4;
  const shoulder=smooth((Math.abs(x-centre)-3.5)/6);
  const base=!shoulder?-.33:Math.max(-.33,Math.min(5,-.33+shoulder*Math.max(.2,profile.bank+Math.sin(d*profile.frequency+x*.2)*profile.ripple+Math.cos(d*.067+x*.16)*profile.strata)));
  const fine=smooth((Math.abs(x-centre)-3.5)/3.8)*(Math.sin(d*.31+x*.37)*.16+Math.sin(d*.67-x*.21)*.08);
  return Math.max(-.33,Math.min(5,base+fine));
 };
 const profiles=[...routes.map(r=>terrainProfile(presets,r)),{bank:0,ripple:0,frequency:.5,strata:0}];
 for(const profile of profiles)for(const d of [-18,0,139.9,140,455,900,1080,Infinity,NaN])for(const centre of [-8.5,0,8.5])for(const x of [-50,-8.5,-3.5,-0,0,3.5,8.5,50,Infinity,NaN])for(const gap of [false,true])
  assert.equal(terrainSurfaceHeight(profile,x,d,centre,gap),reference(profile,x,d,centre,gap));
 for(const route of routes)for(const d of [0,139.9,140,455,680,900]){
  const roads=visibleRoads({route},d,r=>routes.indexOf(r)-7);
  for(let x=-50;x<=50;x+=.25){
   const original=roads.reduce((best,road)=>Math.abs(x-road.centre)<Math.abs(x-best.centre)?road:best,roads[0]);
   const actual=nearestRoad(roads,x);assert.equal(actual,original);
   const profile=terrainProfile(presets,actual.route);
   const shoulder=Math.max(0,Math.abs(x-actual.centre)-actual.halfWidth);
   const sample=actual.centre+Math.sign(x-actual.centre)*(shoulder+3.5);
   assert.equal(roadSurfaceHeight(profile,actual,x,d),reference(profile,sample,d,actual.centre,false)+actual.height);
  }
 }
 const tied=[{centre:2},{centre:-2},{centre:2}];
 assert.equal(nearestRoad(tied,0),tied[0]);assert.equal(nearestRoad(tied,NaN),tied[0]);assert.equal(nearestRoad([],0),undefined);
});

test('zero amplitude still propagates overflowed malformed terrain phase',()=>{
 const profile={bank:1,ripple:0,strata:0,frequency:Number.MAX_VALUE};
 assert(Number.isNaN(terrainHeight(profile,10,3,0)));
 assert(Number.isNaN(terrainSurfaceHeight(profile,10,3,0)));
});
