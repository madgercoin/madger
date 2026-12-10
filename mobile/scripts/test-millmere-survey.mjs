import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {createMillmereSurvey} from '../public/blackroot/millmere-survey.mjs';
const bytes=fs.readFileSync(new URL('../public/blackroot/canon/millmere-3.0.json',import.meta.url));
const source=JSON.parse(bytes),survey=createMillmereSurvey(source);
test('exact source and complete exterior inventory',()=>{
 assert.equal(createHash('sha256').update(bytes).digest('hex'),'81bdba2be3b308fa9f20e2531c891530ebd7572b9b02a86f244ca9966a76f432');
 assert.deepEqual(survey.bounds,[-760,-540,760,500]);
 assert.equal(survey.buildings.length,59);assert.equal(survey.doors.length,118);
 assert.equal(survey.districts.length,6);assert.equal(survey.routes.length,6);
 assert.equal(survey.walkability,'unverified');
});
test('signature footprints preserve measured centers, orientation and elevation',()=>{
 const b=survey.buildings.filter(b=>/^EXT-04-B0/.test(b.id));
 assert.deepEqual(b.map(b=>[b.center,b.rect,b.levels]),[
 [[-120,0,1.2],[-132,-9,-108,9],1],[[0,0,1.2],[-12,-9,12,9],2],[[120,0,1.2],[105,-9,135,9],1]]);
});
test('door positions do not authorize vertical or interior transitions',()=>{
 assert(survey.doors.every(d=>d.connection==='unverified'));
 assert.deepEqual(survey.doors.filter(d=>d.building==='EXT-04-B02').map(d=>[d.side,d.center,d.width]),[
 ['S',[0,-9,1.2],2.4],['N',[0,9,1.2],1.8]]);
});
test('all six civic lane alignments conflict with surveyed footprints',()=>{
 assert.deepEqual(survey.routes.map(r=>r.length),[830,280,830,830,280,830]);
 assert.deepEqual(survey.routes.map(r=>r.segments.length),[2,1,2,2,1,2]);
 assert.deepEqual(survey.routes.map(r=>r.conflicts.length),[2,1,2,2,1,2]);
 assert(survey.routes.every(r=>r.traversal==='unverified'&&r.conflicts.some(c=>c.building==='EXT-04-B02'&&c.centerline)));
 assert.deepEqual(survey.routes[0].conflicts.map(c=>[c.building,c.fromM,c.toM]),[
 ['EXT-04-B01',415,445],['EXT-04-B02',535,550]]);
 assert.deepEqual(survey.routes[2].conflicts.map(c=>[c.building,c.fromM,c.toM]),[
 ['EXT-04-B02',535,550],['EXT-04-B03',412,448]]);
});
test('canal references preserve ambiguity rather than fabricate banks or bridges',()=>{
 assert.deepEqual(survey.canalReferences,[
 {axis:'northing',coordinate:-520,width:null,extent:null},
 {axis:'easting',coordinate:-630,width:null,extent:null},
 {axis:'easting',coordinate:630,width:null,extent:null}]);
});
test('corridor tangent counts conservatively even without centerline contact',()=>{
 const s=structuredClone(source);
 const b=s.buildings.find(b=>b.id==='EXT-04-U01');b.center_m=[-25,-50,1.2];b.width_m=44;
 for(const d of s.doors.filter(d=>d.building===b.id))d.center_m=[-25,-50+(d.side==='S'?-8:8),1.2];
 const hit=createMillmereSurvey(s).routes[1].conflicts.find(c=>c.building===b.id);
 assert(hit);assert.equal(hit.centerline,false);assert.equal(hit.fromM,219);assert.equal(hit.toM,241);
});
test('malformed source fails closed',()=>{
 for(const mutate of [
 s=>s.source.blueprint.sha256='bad',s=>s.buildings.pop(),s=>s.buildings[1].id=s.buildings[0].id,
 s=>s.buildings[0].rotation_deg=90,s=>s.buildings[0].width_m=Infinity,
 s=>s.buildings[0].center_m=[-759,0,1.2],s=>s.doors[0].center_m[2]=0,
 s=>s.doors[0].width_m=100,s=>s.doors[0].building='missing',s=>s.doors[1].id=s.doors[0].id,
 s=>s.settlement.routes[0].points_m[1][0]=-549,s=>s.settlement.routes[0].points_m[1][2]=1,
 s=>s.settlement.routes[0].width_m=8,s=>s.settlement.environment='unknown'
 ]){const s=structuredClone(source);mutate(s);assert.throws(()=>createMillmereSurvey(s),/Millmere survey:/);}
});
test('survey output is immutable and detached from mutable input',()=>{
 const s=structuredClone(source),v=createMillmereSurvey(s);
 s.buildings[0].center_m[0]=0;s.settlement.routes[0].points_m[0][0]=0;
 assert.equal(v.buildings[0].center[0],-655);assert.equal(v.routes[0].segments[0].from[0],-550);
 assert.throws(()=>v.buildings[0].rect[0]=0,TypeError);
 assert.throws(()=>v.routes[0].conflicts.push({}),TypeError);
});
