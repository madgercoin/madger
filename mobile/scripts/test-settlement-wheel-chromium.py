"""Trusted Chromium input for the production camera-wheel bindings.
Isolated DOM component regression, not mounted WebGL or Android gameplay.
Run with Python Playwright; CHROMIUM_PATH selects local Chromium.
"""
import hashlib, json, math, os, re
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1] / 'public' / 'blackroot'
source = (root / 'hub-layout.mjs').read_text(encoding='utf-8')
match = re.search(r'^export function bindSettlementWheel\([\s\S]*?\n\}', source, re.M)
assert match
helper = match.group(0)
results = []
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'), headless=True, chromium_sandbox=True)
    try:
        for width,height in [(320,740),(480,960)]:
            for name,lo,hi in [('hub-scene.mjs',7.5,17),('latchford-scene.mjs',7.5,18),('reedbank-scene.mjs',5.2,9),('millmere-visit.mjs',5.2,9)]:
                scene = (root/name).read_text(encoding='utf-8')
                calls = re.findall(r'^\s*(bindSettlementWheel\(listen,renderer\.domElement,[^\n]+\);)\s*$',scene,re.M)
                assert len(calls)==1, name
                binding = calls[0].replace('renderer.domElement','target')
                page = browser.new_page(viewport={'width':width,'height':height})
                try:
                    errors = []
                    page.on('pageerror', lambda error: errors.append(str(error)))
                    page.set_content('<div id="camera" style="height:300px;width:260px;background:#345"></div>')
                    start=(lo+hi)/2
                    setup=f"""const target=document.querySelector('#camera'),listen=(t,n,f,o)=>t.addEventListener(n,f,o);let zoom={start},locked=false,consume=false,pinch=false;const blocked=()=>locked,pointerBlocked=blocked,endDrag={{isPinching:()=>pinch}},clamp=(v,l,h)=>Math.max(l,Math.min(h,v));const receipts=[];target.addEventListener('wheel',e=>{{if(consume)e.preventDefault();}},{{capture:true,passive:false}});"""
                    setup+=helper.replace('export function','function')+'\n'+binding
                    setup+="""target.addEventListener('wheel',e=>receipts.push({trusted:e.isTrusted,prevented:e.defaultPrevented}));window.read=()=>({zoom,last:receipts.at(-1),n:receipts.length});window.reset=()=>{zoom=START;locked=false;consume=false;pinch=false;};window.lock=()=>locked=true;window.setConsume=()=>consume=true;window.setPinch=()=>pinch=true;window.fake=()=>target.dispatchEvent(new WheelEvent('wheel',{deltaY:100,cancelable:true,bubbles:true}));""".replace('START',str(start))
                    page.add_script_tag(content=setup)
                    page.mouse.move(100,100)
                    def read():return page.evaluate('read()')
                    def wheel(x,y):
                        n=read()['n'];page.mouse.wheel(x,y)
                        page.wait_for_function('(n)=>read().n>n',arg=n,timeout=2000)
                        return read()
                    def reset():page.evaluate('reset()')
                    checks={}
                    r=wheel(0,50);checks['ordinary']=math.isclose(r['zoom'],start+.75) and r['last']=={'trusted':True,'prevented':True}
                    reset();r=wheel(0,2000);checks['bounded']=math.isclose(r['zoom'],min(hi,start+1.8)) and r['last']['prevented']
                    reset();r=wheel(180,30);checks['horizontal']=r['zoom']==start and not r['last']['prevented']
                    for key in ['Control','Shift','Alt','Meta']:
                        reset();page.keyboard.down(key)
                        try:
                            r=wheel(0,50);checks[key]=r['zoom']==start and not r['last']['prevented']
                        finally:page.keyboard.up(key)
                    reset();page.evaluate('lock()');r=wheel(0,50);checks['blocked']=r['zoom']==start and not r['last']['prevented']
                    reset();page.evaluate('setPinch()');r=wheel(0,50);checks['pinching']=r['zoom']==start and not r['last']['prevented']
                    reset();page.evaluate('setConsume()');r=wheel(0,50);checks['already-consumed']=r['zoom']==start and r['last']['prevented']
                    reset();page.evaluate('fake()');r=read();checks['synthetic']=r['zoom']==start and r['last']=={'trusted':False,'prevented':False}
                    reset();r=wheel(0,-50);checks['reverse']=math.isclose(r['zoom'],start-.75) and r['last']['prevented']
                    assert not errors,(name,width,height,errors)
                    assert all(checks.values()),(name,width,height,checks)
                    results.append({'scene':name,'viewport':[width,height],'checks':checks})
                finally:page.close()
    finally:browser.close()
print(json.dumps({'status':'PASS','scope':'Isolated actual browser wheel events','helperSha256':hashlib.sha256((helper+'\n').encode()).hexdigest(),'scenarios':results},indent=2))
