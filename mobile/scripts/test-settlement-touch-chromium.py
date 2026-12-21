#!/usr/bin/env python3
"""Trusted Chromium multi-touch for production settlement joystick and camera bindings.
Isolated DOM controls, not mounted WebGL, gameplay, Android or physical device acceptance.
"""
import argparse
import hashlib
import json
import math
import os
import re
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1] / 'public/blackroot'
SCENES = [('hub-scene.mjs', 4.7, 10.4, 7.5, 17),
          ('latchford-scene.mjs', 5.2, 10.4, 7.5, 18),
          ('reedbank-scene.mjs', 5.2, 6.2, 5.2, 9),
          ('millmere-visit.mjs', 5.9, 6.8, 5.2, 9)]


def extract(root, name):
    layout = (root / 'hub-layout.mjs').read_text(encoding='utf-8')
    helper = layout[layout.index('export function bindSettlementPointer('):layout.index('/** Own one animation callback')]
    scene = (root / name).read_text(encoding='utf-8')
    bindings = []
    for symbol in ('updateJoy', 'clearJoy', 'endDrag'):
        matches = re.findall(r'^\s*(const '+symbol+r'=[^\n]+;)\s*$', scene, re.M)
        assert len(matches) == 1, (name, symbol)
        bindings.append(matches[0])
    radii = []
    for symbol, source in [('SETTLEMENT_GUIDE_RADIUS', layout), ('MILLMERE_STICK_RADIUS', (root/'millmere-layout.mjs').read_text(encoding='utf-8'))]:
        matches = re.findall(r'^export (const '+symbol+r'=\d+);', source, re.M)
        assert len(matches) == 1, symbol
        radii.append(matches[0]+';')
    return helper, '\n'.join(bindings), '\n'.join(radii)


def run(root, report):
    results = []
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'), headless=True, chromium_sandbox=True)
        try:
            for width, height in [(320,740),(480,960)]:
                for name, pitch, zoom, lo, hi in SCENES:
                    helper, bindings, radii = extract(root, name)
                    context = browser.new_context(viewport={'width':width,'height':height}, is_mobile=True, has_touch=True)
                    try:
                        page = context.new_page()
                        errors = []
                        page.on('pageerror', lambda e: errors.append(str(e)))
                        page.set_content('''<meta name="viewport" content="width=device-width,initial-scale=1">
<style>*{touch-action:none}#camera{position:absolute;top:0;left:0;width:100%;height:300px;background:#345}
#joystick{position:absolute;top:350px;left:20px;width:120px;height:120px;background:#567}#knob{pointer-events:none}</style>
<div id="camera"></div><div id="joystick"><span id="knob">+</span></div>''')
                        setup = f'''const joystick=document.querySelector('#joystick'),knob=document.querySelector('#knob'),renderer={{domElement:document.querySelector('#camera')}};
const listen=(t,n,f,o)=>t.addEventListener(n,f,o),clamp=(v,l,h)=>Math.max(l,Math.min(h,v)),wake=()=>{{}};
let joy={{x:0,n:0}},dragX=0,dragY=0,orbit=0,pitch={pitch},zoom={zoom},locked=false;
const blocked=()=>locked,pointerBlocked=blocked;'''
                        setup += '\n'+radii+'\n'+helper.replace('export function','function')+'\n'+bindings
                        setup += '''
const events=[];for(const name of ['pointerdown','pointermove','pointerup','pointercancel','gotpointercapture','lostpointercapture'])document.addEventListener(name,e=>events.push({type:name,id:e.pointerId,trusted:e.isTrusted,target:e.target.id,pointerType:e.pointerType}),true);
window.read=()=>({joy,orbit,pitch,zoom,pinching:endDrag.isPinching(),events:[...events]});
window.lock=()=>{locked=true;clearJoy();endDrag();};window.unlock=()=>locked=false;
window.fake=()=>joystick.dispatchEvent(new PointerEvent('pointercancel',{pointerId:events.find(e=>e.target==='joystick'&&e.type==='pointerdown').id,bubbles:true}));'''
                        page.add_script_tag(content=setup)
                        cdp = context.new_cdp_session(page)
                        def touch(kind, *points):
                            cdp.send('Input.dispatchTouchEvent', {'type':kind,'touchPoints':[{'id':i,'x':x,'y':y} for i,x,y in points]})
                        def read():
                            return page.evaluate('read()')
                        def wait(expr):
                            page.wait_for_function(expr, timeout=2000)
                            return read()
                        def near(a,b):
                            return math.isclose(a,b,abs_tol=1e-5)
                        checks = {}
                        touch('touchStart',(1,80,410))
                        touch('touchMove',(1,80,362))
                        r=wait('()=>read().joy.n>.99');checks['forward-stick']=near(r['joy']['n'],1) and near(r['joy']['x'],0)
                        page.evaluate('fake()');checks['synthetic-cancel-rejected']=near(read()['joy']['n'],1)
                        touch('touchStart',(1,80,362),(2,110,100))
                        touch('touchMove',(1,80,362),(2,130,120))
                        r=wait('()=>read().orbit<-.1');checks['walk-and-orbit']=near(r['orbit'],-.14) and near(r['pitch'],pitch+.5) and near(r['joy']['n'],1)
                        touch('touchStart',(1,80,362),(2,130,120),(3,210,120))
                        wait('()=>read().pinching')
                        touch('touchMove',(1,80,362),(2,110,120),(3,230,120))
                        r=wait(f'()=>read().zoom<{zoom}');checks['walk-and-pinch']=near(r['zoom'],max(lo,zoom*80/120)) and near(r['orbit'],-.14) and near(r['joy']['n'],1)
                        touch('touchMove',(1,80,362),(2,130,120),(3,210,120))
                        r=wait(f'()=>Math.abs(read().zoom-{zoom})<.00001');checks['pinch-return-without-drift']=near(r['orbit'],-.14) and near(r['pitch'],pitch+.5)
                        touch('touchCancel')
                        r=wait('()=>!read().pinching&&read().joy.n===0');checks['cancel-releases-all']=r['joy']=={'x':0,'n':0} and any(e['type']=='pointercancel' and e['trusted'] for e in r['events'])
                        touch('touchStart',(4,80,410));touch('touchMove',(4,128,410))
                        r=wait('()=>read().joy.x>.99');checks['new-contact-after-cancel']=near(r['joy']['x'],1)
                        page.evaluate('lock()');checks['lock-clears']=read()['joy']=={'x':0,'n':0}
                        touch('touchMove',(4,80,362));page.evaluate('unlock()');touch('touchMove',(4,80,458));touch('touchEnd')
                        checks['old-contact-cannot-reacquire']=read()['joy']=={'x':0,'n':0}
                        touch('touchStart',(5,80,410));touch('touchMove',(5,80,458));r=wait('()=>read().joy.n<-.99');checks['fresh-contact-after-unlock']=near(r['joy']['n'],-1)
                        touch('touchEnd');r=wait('()=>read().joy.n===0');checks['release-neutral']=r['joy']=={'x':0,'n':0}
                        trusted=[e for e in r['events'] if e['type']=='pointerdown' and e['trusted']]
                        checks['trusted-touch-and-capture']=len(trusted)==5 and all(e['pointerType']=='touch' for e in trusted) and any(e['type']=='gotpointercapture' and e['trusted'] for e in r['events'])
                        assert not errors,(name,width,height,errors)
                        results.append({'scene':name,'viewport':[width,height],'checks':checks,'events':r['events'],'helperSha256':hashlib.sha256(helper.encode()).hexdigest(),'bindingsSha256':hashlib.sha256(bindings.encode()).hexdigest()})
                    finally:
                        context.close()
        finally:
            browser.close()
    total=sum(len(r['checks']) for r in results);passed=sum(sum(r['checks'].values()) for r in results)
    output={'scope':'Isolated actual Chromium multi-touch; not gameplay','passed':passed,'total':total,'scenarios':results}
    if report: report.write_text(json.dumps(output,indent=2)+'\n')
    print(json.dumps({'passed':passed,'total':total,'failed':[{'scene':r['scene'],'viewport':r['viewport'],'checks':r['checks']} for r in results if not all(r['checks'].values())]},indent=2))
    return passed==total


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root',type=Path,default=ROOT)
    parser.add_argument('--report',type=Path)
    args=parser.parse_args()
    raise SystemExit(0 if run(args.root,args.report) else 1)
