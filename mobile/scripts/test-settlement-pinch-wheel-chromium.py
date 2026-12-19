"""Trusted Chromium mixed camera input: pinch owns its baseline until release.
Component regression, not mounted gameplay. CHROMIUM_PATH selects Chromium.
"""
import math
import os
import re
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1] / 'public' / 'blackroot'
source = (root / 'hub-layout.mjs').read_text(encoding='utf-8')
helpers = []
for name in ['bindSettlementWheel', 'bindSettlementPointer', 'bindSettlementCameraGesture']:
    match = re.search(r'^(?:export )?function ' + name + r'\([\s\S]*?\n\}', source, re.M)
    assert match, name
    helpers.append(match.group(0).replace('export function', 'function'))
results = []
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'), headless=True)
    try:
        for width, height in [(320, 740), (480, 960)]:
            for name, lo, hi in [('hub-scene.mjs', 7.5, 17), ('latchford-scene.mjs', 7.5, 18), ('reedbank-scene.mjs', 5.2, 9), ('millmere-visit.mjs', 5.2, 9)]:
                scene = (root / name).read_text(encoding='utf-8')
                calls = [re.findall(pattern, scene, re.M) for pattern in [r'^\s*(const endDrag=bindSettlementPointer\(listen,renderer\.domElement,[^\n]+\);)\s*$', r'^\s*(bindSettlementWheel\(listen,renderer\.domElement,[^\n]+\);)\s*$']]
                assert all(len(call) == 1 for call in calls), name
                page = browser.new_page(viewport={'width': width, 'height': height}, has_touch=True)
                try:
                    page.set_content('<div id="camera" style="width:260px;height:300px;touch-action:none;background:#345"></div>')
                    base = (lo + hi) / 2
                    setup = f"""const target=document.querySelector('#camera'),renderer={{domElement:target}},listen=(t,n,f,o)=>t.addEventListener(n,f,o),blocked=()=>false,pointerBlocked=blocked,wake=()=>{{}},clamp=(v,l,h)=>Math.max(l,Math.min(h,v));let zoom={base},orbit=0,pitch=6,dragX=0,dragY=0;const receipts=[];"""
                    setup += '\n' + '\n'.join(helpers + [call[0] for call in calls])
                    setup += """\nfor(const type of ['pointerdown','pointermove','pointerup','pointercancel','wheel'])target.addEventListener(type,e=>receipts.push({type,trusted:e.isTrusted,prevented:e.defaultPrevented}));window.read=()=>({zoom,receipts});window.clearGesture=endDrag;"""
                    page.add_script_tag(content=setup)
                    cdp = page.context.new_cdp_session(page)
                    def touch(kind, points):
                        cdp.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': [{'x': x, 'y': y, 'id': i} for i,x,y in points]})
                    def wheel():
                        count = page.evaluate('read().receipts.filter(e=>e.type==="wheel").length')
                        page.mouse.move(100, 100)
                        page.mouse.wheel(0, 50)
                        page.wait_for_function('(n)=>read().receipts.filter(e=>e.type==="wheel").length>n', arg=count, timeout=2000)
                        return page.evaluate('read()')
                    def zoom_is(expected):
                        page.wait_for_function('(v)=>Math.abs(read().zoom-v)<1e-6', arg=expected, timeout=2000)
                    touch('touchStart', [(1,50,50),(2,150,50)])
                    value = wheel()
                    ignored = math.isclose(value['zoom'], base) and not value['receipts'][-1]['prevented']
                    touch('touchMove', [(1,50,50),(2,170,50)])
                    zoom_is(max(lo,base*100/120))
                    touch('touchMove', [(1,50,50),(2,150,50)])
                    zoom_is(base)
                    touch('touchEnd', [])
                    value = wheel()
                    released = math.isclose(value['zoom'], base+.75) and value['receipts'][-1]['prevented']
                    touch('touchStart', [(3,50,50),(4,150,50)])
                    page.evaluate('clearGesture()')
                    value = wheel()
                    cleared = math.isclose(value['zoom'], min(hi,base+1.5)) and value['receipts'][-1]['prevented']
                    touch('touchEnd', [])
                    assert all(e['trusted'] for e in value['receipts'])
                    results.append((name,width,ignored,released,cleared))
                finally:
                    page.close()
    finally:
        browser.close()
print(results)
assert all(all(row[2:]) for row in results), results
