"""Real Chromium component check, not an Expo, 3D, or Android gameplay pass.
Uses exact production control, frame-loop, cache and locomotion functions in a
bounded synthetic floor fixture. No game profile or actual save is touched.
"""
from pathlib import Path
import hashlib
import json
import os
import re
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1] / 'public' / 'blackroot'
names = ('bindSettlementPointer', 'createSettlementFrameLoop', 'createSettlementGuideCache', 'hubFrameSeconds', 'stepLatchford')
parts = []
for name in names:
    file = root / ('latchford-layout.mjs' if name == 'stepLatchford' else 'hub-layout.mjs')
    matches = re.findall(r'^export function ' + name + r'\([\s\S]*?\n\}', file.read_text(encoding='utf-8'), re.M)
    assert len(matches) == 1, name
    parts.append(matches[0])
source = '\n\n'.join(parts) + '\n'
fixture = r'''
const s={x:0,n:0,h:0,vx:0,vn:0,clock:0,heading:0,distance:0};
const layout={groundAt:(x,n,h)=>Math.abs(x)<=8&&Math.abs(n)<=8&&h===0?0:null};
const joyEl=document.querySelector('#joy'),camEl=document.querySelector('#camera');
let joy={x:0,n:0},orbit=0,dragX=0,stage=0,active=true,last=null,frames=0,guideCalls=0,joyOwner=null,camOwner=null;
const events=[];
const log=(name,e)=>events.push({name,trusted:e.isTrusted,id:e.pointerId,type:e.pointerType});
const listen=(t,n,f)=>t.addEventListener(n,f);
const updateJoy=e=>{const b=joyEl.getBoundingClientRect(),x=(e.clientX-b.left-b.width/2)/48,n=-(e.clientY-b.top-b.height/2)/48,m=Math.max(1,Math.hypot(x,n));joy={x:x/m,n:n/m};};
const clearJoy=bindSettlementPointer(listen,joyEl,{blocked:()=>!active,start:e=>{joyOwner=e.pointerId;log('joy start',e);updateJoy(e);},move:e=>{log('joy move',e);updateJoy(e);},end:()=>{joyOwner=null;joy={x:0,n:0};}});
const clearCam=bindSettlementPointer(listen,camEl,{blocked:()=>!active,start:e=>{camOwner=e.pointerId;dragX=e.clientX;log('camera start',e);},move:e=>{orbit-=(e.clientX-dragX)*.007;dragX=e.clientX;log('camera move',e);},end:()=>{camOwner=null;}});
const guide=createSettlementGuideCache((p,stage)=>{guideCalls++;return stage===1?null:{distance:Math.hypot(...p)};});
let sample=guide([0,0,0],stage);
const loop=createSettlementFrameLoop(now=>{
 const dt=hubFrameSeconds(last===null?0:now-last);last=now;
 stepLatchford(s,{x:joy.x*Math.cos(orbit)-joy.n*Math.sin(orbit),n:joy.x*Math.sin(orbit)+joy.n*Math.cos(orbit)},dt,layout);
 sample=guide([s.x,s.n,s.h],stage);frames++;
},requestAnimationFrame.bind(window),cancelAnimationFrame.bind(window));
loop.setActive(true);
document.querySelector('#advance').onclick=()=>{stage=1;};
document.querySelector('#pause').onclick=()=>{active=!active;last=null;clearJoy();clearCam();s.vx=s.vn=0;loop.setActive(active);};
window.addEventListener('contextmenu',e=>e.preventDefault());
window.read=()=>({state:{...s},joy:{...joy},orbit,stage,active,frames,guideCalls,joyOwner,camOwner,route:sample.route,events:events.slice()});
'''
html = '''<style>body{margin:0;touch-action:none}#joy,#camera{position:absolute;touch-action:none;user-select:none}
#joy{left:12px;bottom:20px;width:126px;height:126px;background:#274f67;border-radius:50%}
#camera{right:12px;top:120px;width:148px;height:280px;background:#8a9b75}
button{margin:12px;padding:12px;touch-action:manipulation}</style>
<button id="advance">Advance fixture objective</button><button id="pause">Toggle fixture pause</button><div id="joy"></div><div id="camera"></div>'''
report = {'scope': 'Isolated real-browser production control/locomotion component; synthetic floor, not integrated gameplay', 'sourceSha256': hashlib.sha256(source.encode()).hexdigest(), 'sourceCharacters': len(source), 'viewports': [], 'status': 'FAIL'}
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'), headless=True)
    report['browser'] = browser.version
    for width, height in [(430, 920), (320, 740)]:
        context = browser.new_context(viewport={'width': width, 'height': height}, has_touch=True)
        page = context.new_page()
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.set_content(html)
        page.evaluate('() => {' + source.replace('export function ', 'function ') + fixture + '}')
        page.wait_for_function('read().frames >= 3')
        cdp = context.new_cdp_session(page)
        def read(): return page.evaluate('read()')
        def touch(kind, *points):
            cdp.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': [{'id': i, 'x': x, 'y': y} for i, x, y in points]})
        jx, jy = 75, height - 83
        cx, cy = width - 86, 240
        touch('touchStart', (1, jx, jy))
        touch('touchMove', (1, jx+40, jy))
        page.wait_for_function('read().state.distance > .2 && read().state.vx > 1')
        before = read()
        touch('touchStart', (1, jx+40, jy), (2, cx, cy))
        touch('touchMove', (1, jx+40, jy), (2, cx-40, cy+10))
        page.wait_for_function('read().joyOwner !== null && read().camOwner !== null && read().orbit > .15')
        both = read()
        assert both['joyOwner'] != both['camOwner'] and both['state']['distance'] >= before['state']['distance']
        # CDP touchEnd identifies the released contact, not the remaining one.
        touch('touchEnd', (2, cx-40, cy+10))
        page.wait_for_function('read().camOwner === null && read().joyOwner !== null')
        released = read()
        touch('touchMove', (1, jx+37, jy))
        page.wait_for_function('(d) => read().state.distance > d + .15', arg=released['state']['distance'])
        assert read()['joyOwner'] == both['joyOwner']
        touch('touchCancel')
        page.wait_for_function('read().joyOwner === null && read().camOwner === null && read().state.vx === 0 && read().state.vn === 0', timeout=5000)
        rest = read()
        page.wait_for_function('(f) => read().frames >= f + 8', arg=rest['frames'])
        idle = read()
        assert [idle['state'][k] for k in ('x','n','h','distance')] == [rest['state'][k] for k in ('x','n','h','distance')]
        assert idle['guideCalls'] == rest['guideCalls']
        page.get_by_role('button', name='Advance fixture objective').tap()
        page.wait_for_function('read().stage === 1 && read().route === null')
        completed = read()
        assert completed['guideCalls'] == idle['guideCalls'] + 1
        page.get_by_role('button', name='Toggle fixture pause').tap()
        page.wait_for_function('!read().active')
        paused = read()
        touch('touchStart', (3, jx+35, jy))
        touch('touchEnd', (3, jx+35, jy))
        assert read()['frames'] == paused['frames'] and read()['joyOwner'] is None
        page.get_by_role('button', name='Toggle fixture pause').tap()
        page.wait_for_function('(f) => read().frames >= f + 8', arg=paused['frames'])
        resumed = read()
        assert [resumed['state'][k] for k in ('x','n','h','distance')] == [paused['state'][k] for k in ('x','n','h','distance')]
        page.mouse.move(jx+35, jy)
        page.mouse.down(button='left')
        page.wait_for_function('read().joyOwner !== null')
        page.mouse.down(button='right')
        page.mouse.up(button='left')
        page.wait_for_function('read().joyOwner === null')
        assert read()['joy'] == {'x':0,'n':0}
        page.mouse.up(button='right')
        events = read()['events']
        assert all(event['trusted'] for event in events) and {event['type'] for event in events} >= {'touch','mouse'}
        assert not errors, errors
        report['viewports'].append({'width':width,'height':height,'trustedEvents':len(events),'independentContactIds':[both['joyOwner'],both['camOwner']], 'idleFrames':idle['frames']-rest['frames'],'idleGuideCalls':idle['guideCalls']-rest['guideCalls'],'objectiveInvalidations':completed['guideCalls']-idle['guideCalls'],'checks':['continuous acceleration','independent simultaneous walk/orbit','release camera preserves walking','touch cancellation brakes exactly','idle guide cache','objective invalidation','paused input rejected','resume neutral','primary mouse chord release']})
        context.close()
    browser.close()
report['status'] = 'PASS'
print(json.dumps(report, indent=2))
