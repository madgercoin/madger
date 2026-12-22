#!/usr/bin/env python3
"""Trusted Chromium input over the production river command handlers.

Real DOM focus, pointer capture and keyboard events; no WebGL, simulation,
profile, Android, or route-acceptance claims. No simulated trusted JS events.
"""
import argparse
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright


def between(source, start, end):
    first = source.index(start)
    return source[first:source.index(end, first + len(start))]


def production_blocks(source):
    return [
        between(source, 'const keys=', '\n\n/** Shared browser'),
        between(source, ' const guardEvent=', ' // Visibility may change'),
        between(source, ' const capture=', ' const controls='),
        between(source, ' const controls=()=>{', ' // Retire the surface'),
        between(source, "   listen(b,'pointerdown'", '\n  }\n  // The full-width pad'),
        between(source, '  const editable=', '  // Each lifecycle source'),
    ]


def fixture(blocks):
    keys, guard, capture, controls, pointer, keyboard = blocks
    return '''<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
<style>button{width:110px;height:56px;touch-action:none}#helm{height:70px}</style>
<button id="first">Before</button><button id="power">Throttle</button><button id="last">After</button>
<input id="field" aria-label="Editable control"><div id="helm"></div><script>
const held=new Map(),pressed=new Set(),buttons=new Map();
const helm=document.querySelector('#helm'),b=document.querySelector('#power'),name='throttle';buttons.set(name,b);
let stickId=null,stick={steer:0,throttle:0},dead=false,recovering=false;
const RIVER_BERTH_CREEP=.055,canDrive=()=>true;
const setAttr=(n,k,v)=>{if(n.getAttribute(k)!==v)n.setAttribute(k,v);};
const setData=(n,k,v)=>{if(n.dataset[k]!==v)n.dataset[k]=v;};
const releaseCapture=(n,id)=>{try{if(n?.hasPointerCapture(id))n.releasePointerCapture(id);}catch{}};
const listen=(n,k,f,o)=>n.addEventListener(k,f,o);
const failGraphics=error=>{recovering=true;window.recoveryError=String(error);};
''' + keys + guard + capture + controls + pointer + '\n' + keyboard + '''
controls();window.events=[];
window.addEventListener('keydown',e=>window.events.push({code:e.code,trusted:e.isTrusted,repeat:e.repeat,prevented:e.defaultPrevented}));
</script>'''


def run(source, report):
    html = fixture(production_blocks(source))
    results = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ.get('MADGER_CHROME', '/usr/bin/chromium'), headless=True, chromium_sandbox=True)
        for w,h in [(320,740),(480,960)]:
            for direction in ('Tab','Shift+Tab'):
                for key,axis in [('ArrowUp',[0,1]),('KeyC',[0,.055]),('ArrowRight',[1,0]),('KeyS',[0,-1])]:
                    # Playwright uses character names for letter key presses.
                    physical = {'KeyC':'c','KeyS':'s'}.get(key,key)
                    page = browser.new_page(viewport={'width':w,'height':h})
                    errors = []
                    page.on('pageerror', lambda error: errors.append(str(error)))
                    page.set_content(html)
                    page.locator('#power').focus()
                    read = lambda: page.locator('#helm').evaluate('(n)=>[Number(n.dataset.steer),Number(n.dataset.throttle)]')
                    page.keyboard.down(physical)
                    started = read()
                    page.keyboard.press(direction)
                    cleared = read()
                    target = page.evaluate('document.activeElement.id')
                    event = page.evaluate('events.findLast(e=>e.code==="Tab")')
                    page.keyboard.down(physical) # actual repeated keydown while physically held
                    repeated = read()
                    rep = page.evaluate('events.at(-1)')
                    page.keyboard.up(physical)
                    page.keyboard.down(physical)
                    restarted = read()
                    page.keyboard.up(physical)
                    ended = read()
                    # A separate real mouse contact retains throttle even when Tab clears rudder.
                    page.locator('#power').focus()
                    bounds=page.locator('#power').bounding_box();page.mouse.move(bounds['x']+20,bounds['y']+20);page.mouse.down()
                    page.keyboard.down('ArrowRight');mixed=read()
                    page.keyboard.press(direction);pointer_only=read()
                    page.keyboard.up('ArrowRight');page.mouse.up();released=read()
                    checks={'started':started==axis,'cleared':cleared==[0,0],
                            'native_focus':target==('last' if direction=='Tab' else 'first'),
                            'trusted_tab':event=={'code':'Tab','trusted':True,'repeat':False,'prevented':False},
                            'repeat_ignored':repeated==[0,0] and rep['trusted'] and rep['repeat'],
                            'fresh_press':restarted==axis and ended==[0,0],
                            'pointer_independence':mixed==[1,1] and pointer_only==[0,1] and released==[0,0]}
                    # Nested controls can consume release/focus events before they bubble to window.
                    page.locator('#power').focus()
                    page.evaluate("document.querySelector('#power').addEventListener('keyup',e=>e.stopPropagation())")
                    page.keyboard.down(physical);held_before_release=read();page.keyboard.up(physical);consumed_release=read()
                    page.keyboard.down(physical)
                    page.evaluate("document.querySelector('#field').addEventListener('focusin',e=>e.stopPropagation())")
                    page.locator('#field').focus();consumed_focus=read();page.keyboard.up(physical)
                    page.locator('#power').focus();page.mouse.move(bounds['x']+20,bounds['y']+20);page.mouse.down()
                    page.keyboard.down('ArrowRight');consumed_mix=read();page.keyboard.up('ArrowRight');consumed_pointer=read();page.mouse.up();consumed_end=read()
                    checks.update({'consumed_keyup_clears':held_before_release==axis and consumed_release==[0,0],
                                   'consumed_editable_focus_clears':consumed_focus==[0,0],
                                   'consumed_keyup_keeps_pointer':consumed_mix==[1,1] and consumed_pointer==[0,1] and consumed_end==[0,0],
                                   'no_recovery_error':page.evaluate('!window.recoveryError')})
                    assert not errors, (w,h,direction,key,errors)
                    results.append({'viewport':[w,h],'navigation':direction,'key':key,'checks':checks,'observed':{'cleared':cleared,'repeated':repeated,'pointer_only':pointer_only}})
                    page.close()
        browser.close()
    total=sum(len(r['checks']) for r in results);passed=sum(sum(r['checks'].values()) for r in results)
    output={'scope':'real Chromium events, extracted production command handlers; not gameplay','passed':passed,'total':total,'scenarios':results}
    if report: Path(report).write_text(json.dumps(output,indent=2)+'\n')
    print(json.dumps({'passed':passed,'total':total,'failed':[r for r in results if not all(r['checks'].values())]},indent=2))
    return passed==total


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source',type=Path,default=Path(__file__).resolve().parent.parent/'public/blackroot/river-voyage.mjs')
    parser.add_argument('--report',type=Path)
    args=parser.parse_args()
    raise SystemExit(0 if run(args.source.read_text(),args.report) else 1)
