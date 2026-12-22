#!/usr/bin/env python3
"""Trusted Chromium keyboard release/focus contracts for the four settlement scenes.
Isolated production bindings and keyboard state, not integrated 3D or Android acceptance.
"""
import argparse
import json
import os
import re
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1] / 'public/blackroot'
SCENES = ('hub-scene.mjs', 'latchford-scene.mjs', 'reedbank-scene.mjs', 'millmere-visit.mjs')


def extract(root, name):
    layout = (root / 'hub-layout.mjs').read_text(encoding='utf-8')
    helper = layout[layout.index('export function createSettlementKeyboardState()'):layout.index('/** Own only genuine vertical game-camera wheel input')]
    lifetime = (root / 'settlement-texture-lifetime.mjs').read_text(encoding='utf-8')
    lifetime = lifetime[lifetime.index('export function createSettlementSurfaceLifetime('):lifetime.index('/** Audio teardown')]
    scene = (root / name).read_text(encoding='utf-8')
    bindings = re.findall(r"listen\(window,'keydown'.*?(?=listen\(interact,'click')", scene)
    assert len(bindings) == 1, name
    return helper.replace('export function','function') + lifetime.replace('export function','function'), bindings[0]


def run(root, report):
    results = []
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'), headless=True, chromium_sandbox=True)
        try:
            for width, height in [(320,740),(480,960)]:
                for name in SCENES:
                    helper, bindings = extract(root, name)
                    page = browser.new_page(viewport={'width':width,'height':height})
                    errors = []
                    page.on('pageerror', lambda e: errors.append(str(e)))
                    page.set_content('<button id="control">Control</button><input id="field" aria-label="Text field"><div id="editor" contenteditable="true">Edit</div>')
                    page.add_script_tag(content=helper + '''
const keys=createSettlementKeyboardState(),blocked=()=>false,pointerBlocked=blocked,wake=()=>{};
let interactions=0;const doInteract=()=>interactions++;
const releaseAll=(items,release)=>items.forEach(release);
const lifetime=createSettlementSurfaceLifetime({retire:keys.clear,checkpoint:()=>{},beforeListeners:[],afterListeners:[]});
const {listen}=lifetime;
''' + bindings + '''
const control=document.querySelector('#control');
control.addEventListener('keyup',e=>e.stopPropagation());
for(const id of ['field','editor'])document.querySelector('#'+id).addEventListener('focusin',e=>e.stopPropagation());
window.read=()=>({w:keys.has('w'),shift:keys.has('shift'),size:keys.size,interactions});
window.dispose=()=>lifetime.dispose();
window.fake=()=>control.dispatchEvent(new KeyboardEvent('keyup',{key:'w',code:'KeyW',bubbles:true}));
''')
                    read = lambda: page.evaluate('read()')
                    focus = lambda name: page.locator('#'+name).focus()
                    checks = {}
                    focus('control'); page.keyboard.down('w')
                    checks['trusted_press'] = read()['w']
                    page.evaluate('fake()'); checks['synthetic_release_ignored'] = read()['w']
                    page.keyboard.up('w'); checks['nested_release_clears'] = read()['size']==0
                    for target in ['field','editor']:
                        focus('control'); page.keyboard.down('w'); focus(target)
                        checks[target+'_focus_clears'] = read()['size']==0
                        page.keyboard.up('w')
                    focus('control'); page.keyboard.down('ShiftLeft'); page.keyboard.down('ShiftRight')
                    page.keyboard.up('ShiftLeft'); checks['independent_shift_retained'] = read()['shift']
                    page.keyboard.up('ShiftRight'); checks['last_shift_released'] = not read()['shift']
                    page.keyboard.down('e'); page.keyboard.down('e'); page.keyboard.up('e')
                    checks['interaction_once'] = read()['interactions']==1
                    page.keyboard.down('w'); page.evaluate('dispose()'); page.keyboard.up('w'); page.keyboard.press('w')
                    checks['retired_surface_ignores_input'] = read()['size']==0
                    checks['no_page_errors'] = not errors
                    results.append({'viewport':[width,height],'scene':name,'checks':checks,'errors':errors})
                    page.close()
        finally:
            browser.close()
    failures = sum(not v for row in results for v in row['checks'].values())
    total = sum(len(row['checks']) for row in results)
    report.write_text(json.dumps({'scope':'isolated production keyboard bindings','checks':total,'failures':failures,'results':results},indent=2)+'\n',encoding='utf-8')
    print(f'{total-failures}/{total} checks passed')
    return 1 if failures else 0


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root',type=Path,default=ROOT)
    parser.add_argument('--report',type=Path,required=True)
    args = parser.parse_args()
    raise SystemExit(run(args.root,args.report))
