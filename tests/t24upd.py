# Manual: the update from v.23 (script inside index.html) to v.24 (app.js + CSP) through the service worker,
# with a lecture in the archive. Needs git. Run from tests/: python3 t24upd.py
import asyncio, os, shutil, subprocess, sys
from playwright.async_api import async_playwright
import cspwait  # noqa: F401
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
OLD = sys.argv[1] if len(sys.argv) > 1 else '2323ead'   # v.23 commit
D = '/tmp/upd24/'
def git(*a): return subprocess.run(['git', '-C', ROOT, *a], capture_output=True, text=True, check=True).stdout

async def main():
    shutil.rmtree(D, ignore_errors=True); os.makedirs(D)
    for f in ['index.html', 'sw.js', 'version.json', 'manifest.json']:
        open(D + f, 'w', encoding='utf-8').write(git('show', OLD + ':' + f))
    for f in ['icon-192.png', 'icon-512.png', 'apple-touch-icon.png']: shutil.copy(os.path.join(ROOT, f), D + f)
    srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8768'], cwd=D, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    await asyncio.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
            ctx = await b.new_context(viewport={'width': 390, 'height': 844}); pg = await ctx.new_page(); errs = []
            pg.on('pageerror', lambda e: errs.append(str(e)))
            await pg.goto('http://localhost:8768/')
            await pg.evaluate("localStorage.setItem('slucham_cfg', JSON.stringify({sttKey:'k'}))")
            await pg.evaluate('navigator.serviceWorker.ready'); await pg.reload(); await pg.wait_for_function('!!navigator.serviceWorker.controller')
            await pg.wait_for_function('!!DB.db')
            await pg.evaluate("(async () => { const l = {id:'Lupd', course:'Przedmiot A', topic:'Przed aktualizacją', startedAt:Date.now()-3600e3, status:'done', notes:'- punkt', transcript:[{t:0, text:'tekst'}]}; await DB.put(l); LECT.push(l); render(); })()")
            print('running', await pg.evaluate('APP_VERSION'), '| inline script:', await pg.evaluate("[...document.scripts].some(s => !s.src)"))
            # publish v.24 on the server
            for f in ['index.html', 'app.js', 'sw.js', 'version.json']: shutil.copy(os.path.join(ROOT, f), D + f)
            new = open(D + 'version.json').read().split('"')[3]
            await pg.evaluate('checkUpdate()')
            await pg.wait_for_function("typeof APP_VERSION !== 'undefined' && APP_VERSION === '%s'" % new, timeout=30000)
            await pg.wait_for_timeout(800)
            st = await pg.evaluate("""(async () => ({
                v: APP_VERSION,
                csp: !!document.querySelector('meta[http-equiv=Content-Security-Policy]'),
                script: [...document.scripts].map(s => s.getAttribute('src')),
                cache: (await caches.keys()),
                cached: await caches.open((await caches.keys())[0]).then(c => c.keys()).then(r => r.map(x => new URL(x.url).pathname.split('/').pop())),
                lectures: LECT.map(l => l.topic),
                hasImport: typeof cleanArchive === 'function'
            }))()""")
            print('after update', st)
            ok = st['v'] == new and st['csp'] and st['script'] == ['app.js?v=' + new] and 'app.js' in st['cached'] and len(st['cache']) == 1 and st['lectures'] == ['Przed aktualizacją'] and st['hasImport']
            # offline start uses the cached pair index.html + app.js
            await ctx.set_offline(True); await pg.reload(); await pg.wait_for_timeout(1500)
            off = await pg.evaluate("({v: APP_VERSION, n: LECT.length})")
            print('offline start', off)
            ok = ok and off['v'] == new and off['n'] == 1
            print('errors', errs)
            print('UPDATE OK' if ok and not errs else 'UPDATE FAILED')
            await b.close()
    finally:
        srv.terminate()
asyncio.run(main())
