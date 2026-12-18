"""Trusted browser input against actual settlement bearing/locomotion functions.
The camera's delayed draw is controlled deliberately; this is a component
regression, not a WebGL, measured-floor, Expo or Android acceptance test.
"""
from pathlib import Path
import hashlib
import json
import os
import re
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1] / 'public' / 'blackroot'
parts = []
for name, file in [('settlementCameraInput', 'hub-layout.mjs'),
                   ('createSettlementKeyboardState', 'hub-layout.mjs'),
                   ('bindSettlementPointer', 'hub-layout.mjs'),
                   ('stepLatchford', 'latchford-layout.mjs')]:
    matches = re.findall(r'^export function ' + name + r'\([\s\S]*?\n\}', (root / file).read_text(encoding='utf-8'), re.M)
    assert len(matches) == 1, name
    parts.append(matches[0])
source = '\n\n'.join(parts)
expressions = {}
for file in ['hub-scene.mjs', 'latchford-scene.mjs', 'reedbank-scene.mjs', 'millmere-visit.mjs']:
    match = re.search(r'if\(dt>0\)step(?:Hub|Latchford|Reedbank|Millmere)\((?:state|s),([^\n]+),dt(?:,layout)?\);', (root / file).read_text(encoding='utf-8'))
    assert match, file
    expressions[file] = match.group(1)
fixture = r'''
const camera={position:{x:0,y:5,z:10}},look={x:0,y:1,z:0};
const keys=createSettlementKeyboardState(),sprint=false;
const layout={groundAt:(x,n,h)=>Math.abs(x)<=8&&Math.abs(n)<=8&&h===0?0:null};
let orbit=0,dragX=0,joy={x:0,n:0},events=[];
const listen=(t,n,f)=>t.addEventListener(n,f),blocked=()=>false;
const log=e=>events.push({trusted:e.isTrusted,type:e.pointerType??e.type});
const scene=document.querySelector('#camera'),stick=document.querySelector('#joy');
bindSettlementPointer(listen,scene,{blocked,start:e=>{dragX=e.clientX;log(e);},move:e=>{orbit-=(e.clientX-dragX)*.007;dragX=e.clientX;log(e);}});
const update=e=>{const b=stick.getBoundingClientRect(),x=(e.clientX-b.left-b.width/2)/40,n=-(e.clientY-b.top-b.height/2)/40,m=Math.max(1,Math.hypot(x,n));joy={x:x/m,n:n/m};log(e);};
bindSettlementPointer(listen,stick,{blocked,start:update,move:update,end:()=>{joy={x:0,n:0};}});
listen(window,'keydown',e=>{log(e);keys.press(e,blocked,()=>{});});listen(window,'keyup',e=>keys.release(e));
window.read=()=>({orbit,joy,events:events.slice()});
window.sample=(expression)=>{
 const ix=joy.x+Number(keys.has('d'))-Number(keys.has('a')),yn=joy.n+Number(keys.has('w'))-Number(keys.has('s'));
 const input=new Function('settlementCameraInput','ix','yn','sprint','keys','camera','look','orbit','return '+expression)(settlementCameraInput,ix,yn,sprint,keys,camera,look,orbit);
 const state={x:0,n:0,h:0,vx:0,vn:0,clock:0,heading:0,distance:0};
 stepLatchford(state,input,.25,layout);
 return {input,state};
};
// Model the next completed draw, not a synthetic user input.
window.completeDraw=()=>{camera.position.x=10*Math.sin(orbit);camera.position.z=10*Math.cos(orbit);};
'''
html = '''<style>body{margin:0;touch-action:none}#camera,#joy{position:absolute;touch-action:none;user-select:none}
#camera{left:12px;right:12px;top:40px;height:300px;background:#274f67}
#joy{left:12px;bottom:12px;width:120px;height:120px;background:#8a9b75;border-radius:50%}</style><div id="camera"></div><div id="joy"></div>'''
report = {'scope': 'Trusted input, controlled camera lag and synthetic floor; not integrated gameplay',
          'sourceSha256': hashlib.sha256(source.encode()).hexdigest(), 'expressions': expressions, 'viewports': []}
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'), headless=True)
    try:
        report['browser'] = browser.version
        for width, height in [(320, 740), (480, 960)]:
            context = browser.new_context(viewport={'width': width, 'height': height}, has_touch=True)
            page = context.new_page()
            errors = []
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.set_content(html)
            page.evaluate('() => {' + source.replace('export function ', 'function ') + '\n' + fixture + '}')
            cdp = context.new_cdp_session(page)
            def touch(kind, *points):
                cdp.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': [{'id': i, 'x': x, 'y': y} for i, x, y in points]})
            # Two genuine touch drags request a reversal, with no completed draw
            # yet. Forward input must still align with the visible old view.
            for i in range(2):
                touch('touchStart', (i+1, 260, 150))
                touch('touchMove', (i+1, 40, 150))
                touch('touchEnd')
            orbit = page.evaluate('read().orbit')
            assert 3 < orbit < 3.2, orbit
            touch('touchStart', (3, 72, height-72))
            touch('touchMove', (3, 72, height-112))
            page.wait_for_function('read().joy.n > .99')
            for file, expression in expressions.items():
                r = page.evaluate('sample', expression)
                assert r['input']['n'] > .99 and abs(r['input']['x']) < 1e-8, (file, r)
                assert 0 < r['state']['n'] < 1.8 and abs(r['state']['x']) < 1e-8, (file, r)
            touch('touchEnd')
            page.wait_for_function('read().joy.n === 0')
            page.keyboard.down('w')
            for file, expression in expressions.items():
                r = page.evaluate('sample', expression)
                assert r['state']['n'] > 0, (file, r)
            page.evaluate('completeDraw()')
            for file, expression in expressions.items():
                r = page.evaluate('sample', expression)
                assert r['input']['n'] < -.99 and r['state']['n'] < 0, (file, r)
            page.keyboard.up('w')
            for file, expression in expressions.items():
                r = page.evaluate('sample', expression)
                assert r['state']['distance'] == 0, (file, r)
            events = page.evaluate('read().events')
            assert events and all(e['trusted'] for e in events) and {e['type'] for e in events} >= {'touch', 'keydown'}
            assert not errors, errors
            report['viewports'].append({'width': width, 'height': height, 'requestedOrbit': orbit, 'trustedEvents': len(events), 'scenes': len(expressions)})
            context.close()
    finally:
        browser.close()
report['status'] = 'PASS'
print(json.dumps(report, indent=2))
