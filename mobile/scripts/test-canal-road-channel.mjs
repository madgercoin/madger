import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../public/blackroot/vendor/build/three.module.js';
import {configureCanalChannelGeometry,rebuildCanalChannel,CANAL_CHANNEL_VERTEX_LIMIT} from '../public/blackroot/canal-road-channel.mjs';
const curve=d=>Math.sin(d/76)*.8+Math.sin(d/185)*1.1;
const profile=d=>({x:curve(d),y:Math.sin(d/34)*.12});
const make=()=>{const g=new T.BufferGeometry();configureCanalChannelGeometry(g);return g;};
const rebuild=(g,a)=>rebuildCanalChannel(g,a-18,a+102,a,profile,'#78855c');
const close=(a,b)=>assert(Math.abs(a-b)<1e-5,`${a} != ${b}`);

test('actual Three channel buffers are bounded, finite, level and entirely beyond the non-playable verge',()=>{
 const g=make(),attrs={...g.attributes};let occupied=0;
 for(let anchor=0;anchor<=1080;anchor+=6){
  const tris=rebuild(g,anchor),count=g.drawRange.count;
  assert.equal(count,3*tris);assert(count<=CANAL_CHANNEL_VERTEX_LIMIT);
  const lo=Math.max(180,anchor-18),hi=Math.min(590,anchor+102);
  if(hi<=lo){assert.equal(count,0);assert.equal(g.groups.length,0);continue;}
  occupied++;assert.equal(g.groups.length,2);assert.deepEqual(g.groups.map(x=>x.materialIndex),[0,1]);
  assert.equal(count,Math.ceil((hi-lo)/6)*12);
  assert.equal(g.groups[0].count,count/2);assert.equal(g.groups[1].start,count/2);
  for(const [name,a] of Object.entries(attrs)){assert.equal(g.attributes[name],a);assert.equal(a.updateRanges.length,1);assert.equal(a.updateRanges[0].count,count*a.itemSize);assert(Array.from(a.array.slice(0,count*a.itemSize)).every(Number.isFinite));}
  const p=attrs.position,n=attrs.normal;
  for(let i=0;i<count;i++){
   const d=anchor-p.getZ(i),x=p.getX(i)-curve(d);assert(d>=lo-1e-5&&d<=hi+1e-5);assert(x>=7.24&&x<=17.16);
   close(Math.hypot(n.getX(i),n.getY(i),n.getZ(i)),1);assert(n.getY(i)>0);
   if(i<count/2){close(p.getY(i),-.84);close(n.getY(i),1);}
  }
 }
 assert(occupied>0);g.dispose();
});

test('overlapping chunks retain identical world-space channel edges and colors',()=>{
 const g=make();const capture=anchor=>{rebuild(g,anchor);const p=g.attributes.position,c=g.attributes.color,rows=new Map();for(let i=0;i<g.drawRange.count;i++){const key=[i<g.groups[0].count?0:1,anchor-p.getZ(i),p.getX(i).toFixed(5),p.getY(i).toFixed(5)].join(':');rows.set(key,[c.getX(i),c.getY(i),c.getZ(i)]);}return rows;};
 for(const anchor of [180,198,300,480,558,582]){
  const a=capture(anchor),b=capture(anchor+6);let overlap=0;
  for(const [key,color] of a)if(b.has(key)){assert.deepEqual(b.get(key),color);overlap++;}
  assert(overlap>4);
 }
 g.dispose();
});

test('service-section ends narrow beneath the existing verge and empty chunks clear old draw ranges',()=>{
 const g=make();rebuild(g,180);const checkEnd=d=>{const p=g.attributes.position,anchor=d===180?180:588,water=[];for(let i=0;i<g.groups[0].count;i++)if(anchor-p.getZ(i)===d)water.push(p.getX(i)-curve(d));assert(water.length>=2);close(Math.max(...water),7.4);};
 checkEnd(180);rebuild(g,588);checkEnd(590);rebuild(g,1080);assert.equal(g.drawRange.count,0);assert.deepEqual(g.groups,[]);rebuild(g,300);assert(g.drawRange.count>0);g.dispose();
});
