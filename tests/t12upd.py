import asyncio, json, re
from playwright.async_api import async_playwright
import cspwait  # noqa: F401 (wait_for_function under the CSP)
D='/tmp/upd/'
def bump(v):
    for f in ['index.html','app.js','sw.js','version.json']:
        s=open(D+f,encoding='utf-8').read(); s=re.sub(r'2026-11-27\.\d+', v, s); open(D+f,'w',encoding='utf-8').write(s)
async def main():
    bump('2026-11-27.12')
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--no-sandbox'])
        ctx = await b.new_context(viewport={'width':390,'height':844}); pg = await ctx.new_page(); errs=[]
        pg.on('pageerror', lambda e: errs.append(str(e)))
        calls=[]
        async def h(route):
            calls.append(route.request.url[-20:]); await route.fulfill(json={'text':'tekst'}) if 'transcriptions' in route.request.url else await route.fulfill(json={'choices':[{'message':{'content':'## A\n- b'}}]})
        await ctx.route('https://api.groq.com/**', h)
        await pg.goto('http://localhost:8767/'); await pg.evaluate("localStorage.setItem('slucham_cfg', JSON.stringify({sttKey:'k'})); localStorage.setItem('slucham_debug', JSON.stringify({minSeg:2,maxSeg:3,notesEverySec:600,tpm:100000}))")
        await pg.evaluate('navigator.serviceWorker.ready'); await pg.reload(); await pg.wait_for_function('!!navigator.serviceWorker.controller')
        print('running', await pg.evaluate('APP_VERSION'))
        # new version published while idle -> app swaps itself
        bump('2026-11-27.13')
        await pg.evaluate('checkUpdate()'); await pg.wait_for_timeout(3000)
        try: print(' dbg', await pg.evaluate("({p:RELOAD_PENDING, w:WORKING, v:VIEW.name, R:!!R, sw:!!SW_REG})"))
        except Exception as e: print(' dbg err', str(e)[:80])
        await pg.wait_for_function("typeof APP_VERSION !== 'undefined' && APP_VERSION === '2026-11-27.13'", timeout=20000)
        print('idle update ->', await pg.evaluate('APP_VERSION'), '| caches', await pg.evaluate('caches.keys()'))
        # new version published while recording -> waits until the recording ends
        await pg.fill('#course','Test'); await pg.click('[data-act=start]'); await pg.wait_for_selector('#timer')
        bump('2026-11-27.14')
        await pg.evaluate('R = R; (async()=>{ const r = await fetch("version.json?t="+Date.now()); const v=(await r.json()).version; await SW_REG.update(); })()')
        await pg.wait_for_timeout(5000)
        print('during recording still', await pg.evaluate('APP_VERSION'), '| reload pending:', await pg.evaluate('RELOAD_PENDING'), '| recording:', await pg.evaluate('!!R'))
        await pg.click('[data-act=stop]'); await pg.wait_for_selector('.doc-title', timeout=60000)
        print('lecture page shown after stop, still', await pg.evaluate('APP_VERSION'))
        await pg.click('.back[data-act=home]')
        await pg.wait_for_function("typeof APP_VERSION !== 'undefined' && APP_VERSION === '2026-11-27.14'", timeout=15000)
        print('after recording ->', await pg.evaluate('APP_VERSION'), '| lectures kept:', await pg.evaluate('LECT.length'))
        print('errors', errs, calls)
        await b.close()
asyncio.run(main())
