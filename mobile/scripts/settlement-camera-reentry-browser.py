"""Trusted Chromium camera component regression; not integrated WebGL gameplay.
Read the mounted camera blend expressions and actual pointer/time helpers.
Controlled draw timestamps model suspension without sleeping or changing gates.
"""
from pathlib import Path
import hashlib
import json
import os
import re
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1] / 'public' / 'blackroot'
hub = (root / 'hub-layout.mjs').read_text(encoding='utf-8')
ptr = hub[hub.index('export function bindSettlementPointer('):hub.index('/** Own one animation callback')]
frame = re.search(r'^export function hubFrameSeconds\([\s\S]*?\n\}', hub, re.M).group()
helper = re.search(r'^export function createSettlementCameraDamping\([\s\S]*?\n\}', hub, re.M)
source = '\n'.join([ptr, frame, helper.group() if helper else '']).replace('export function ', 'function ')
scenes = {}
for name in ['hub-scene.mjs', 'latchford-scene.mjs', 'reedbank-scene.mjs', 'millmere-visit.mjs']:
    scene = (root / name).read_text(encoding='utf-8')
    factor = re.search(r'const f=([^;]+);', scene).group(1)
    camera = re.search(r'camera\.position\.lerp\(desired,([^)]*)\);look\.lerp\(target,([^)]*)\);', scene)
    assert camera, name
    scenes[name] = [factor, camera.group(1), camera.group(2)]
fixture = r'''
const surface=document.querySelector('#camera'),listen=(t,n,f)=>t.addEventListener(n,f);
let orbit=0,dragX=0,active=true,events=[],owner=null;
const clear=bindSettlementPointer(listen,surface,{blocked:()=>!active,start:e=>{owner=e.pointerId;dragX=e.clientX;events.push(e.isTrusted);},move:e=>{orbit-=(e.clientX-dragX)*.007;dragX=e.clientX;events.push(e.isTrusted);},end:()=>{owner=null;},pinch:()=>{}});
const vec=(x,y,z)=>({x,y,z,lerp(v,f){this.x+=(v.x-this.x)*f;this.y+=(v.y-this.y)*f;this.z+=(v.z-this.z)*f;}});
let eye,look,cameraDamping;
window.reset=()=>{orbit=0;eye=vec(0,5,12);look=vec(0,1,0);cameraDamping=typeof createSettlementCameraDamping==='function'?createSettlementCameraDamping():null;};
window.draw=([raw,formula,eyeFactor,lookFactor])=>{
 const dt=hubFrameSeconds(raw),f=new Function('dt','cameraDamping','return '+formula)(dt,cameraDamping);
 const desired=vec(8*Math.sin(orbit),5,8*Math.cos(orbit)),target=vec(1,1,0);
 const before=[eye.x,eye.y,eye.z,look.x,look.y,look.z];
 eye.lerp(desired,new Function('f','return '+eyeFactor)(f));look.lerp(target,new Function('f','return '+lookFactor)(f));
 return {before,after:[eye.x,eye.y,eye.z,look.x,look.y,look.z],factor:f,target:[desired.x,desired.y,desired.z,target.x,target.y,target.z]};
};
window.state=()=>({orbit,owner,events});
window.suspend=()=>{active=false;clear();};window.resume=()=>{active=true;};
'''
report = {'scope': 'Trusted drag, controlled draw times and vector fixture; not integrated gameplay', 'sourceSha256': hashlib.sha256(source.encode()).hexdigest(), 'scenarios': []}
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'), headless=True)
    try:
        report['browser'] = browser.version
        for width, height in [(320,740),(480,960)]:
            context = browser.new_context(viewport={'width':width,'height':height},has_touch=True)
            page = context.new_page()
            errors = []
            page.on('pageerror',lambda error:errors.append(str(error)))
            page.set_content('<div id="camera" style="position:absolute;inset:0;touch-action:none"></div>')
            page.evaluate('() => {'+source+'\n'+fixture+'}')
            cdp=context.new_cdp_session(page)
            def touch(kind,*points):
                cdp.send('Input.dispatchTouchEvent',{'type':kind,'touchPoints':[{'id':i,'x':x,'y':y} for i,x,y in points]})
            for name, expressions in scenes.items():
                page.evaluate('reset()')
                def draw(raw): return page.evaluate('draw',[raw,*expressions])
                first=draw(0)
                assert first['after']==first['target'], (name,'first placement',first)
                touch('touchStart',(1,250,180));touch('touchMove',(1,50,180))
                page.wait_for_function('state().orbit > 1.3 && state().owner !== null')
                moving=draw(16)
                assert moving['before']!=moving['after'] and moving['after']!=moving['target'], (name,'damping',moving)
                page.evaluate('suspend()')
                assert page.evaluate('state().owner') is None
                touch('touchMove',(1,35,180));touch('touchEnd')
                page.evaluate('resume()')
                for gap in (0,1601,0):
                    resumed=draw(gap)
                    assert resumed['before']==resumed['after'], (name,'camera snapped on recovery',gap,resumed)
                normal=draw(16)
                assert normal['before']!=normal['after'] and normal['after']!=normal['target'], (name,'recovery damping',normal)
                page.evaluate('reset()')
                fresh=draw(0)
                assert fresh['after']==fresh['target'],(name,'fresh mount',fresh)
                assert all(page.evaluate('state().events')) and not errors,errors
                report['scenarios'].append({'scene':name,'width':width,'height':height,'normalFactor':normal['factor'],'zeroDeltaPreserved':True})
            context.close()
    finally:
        browser.close()
report['status']='PASS'
print(json.dumps(report,indent=2))
