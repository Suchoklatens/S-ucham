# Manual: the update from v.29 to the current version through the service worker.
# The PDF reader and FSRS used in v.29 (kept in its versioned cache) must move to the vendor cache and work offline after the update.
# Needs git history with the v.29 commit. Run from tests/: python3 t30upd.py
import asyncio, os, shutil, subprocess, sys
from playwright.async_api import async_playwright
import cspwait  # noqa: F401
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
OLD = sys.argv[1] if len(sys.argv) > 1 else '8e1995a'   # v.29 commit
D = '/tmp/upd30/'
def gitb(*a): return subprocess.run(['git', '-C', ROOT, *a], capture_output=True, check=True).stdout

async def main():
    shutil.rmtree(D, ignore_errors=True); os.makedirs(D)
    for f in ['index.html', 'app.js', 'sw.js', 'version.json', 'manifest.json']: open(D + f, 'wb').write(gitb('show', OLD + ':' + f))
    for f in ['icon-192.png', 'icon-512.png', 'apple-touch-icon.png']: shutil.copy(os.path.join(ROOT, f), D + f)
    shutil.copytree(os.path.join(ROOT, 'vendor'), D + 'vendor')
    srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8769'], cwd=D, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    await asyncio.sleep(1); ok = True
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
            ctx = await b.new_context(viewport={'width': 390, 'height': 844}); pg = await ctx.new_page(); errs = []; vend = []
            pg.on('pageerror', lambda e: errs.append(str(e)))
            await pg.goto('http://localhost:8769/')
            await pg.evaluate("localStorage.setItem('slucham_cfg', JSON.stringify({sttKey:'k'}))")
            await pg.evaluate('navigator.serviceWorker.ready'); await pg.reload(); await pg.wait_for_function('!!navigator.serviceWorker.controller')
            await pg.wait_for_function('!!DB.db')
            old = await pg.evaluate('APP_VERSION')
            await pg.evaluate("loadPdfjs().then(() => loadFsrs())"); await pg.wait_for_timeout(800)
            print('running', old, '| caches', await pg.evaluate('caches.keys()'))
            for f in ['index.html', 'app.js', 'sw.js', 'version.json']: shutil.copy(os.path.join(ROOT, f), D + f)
            new = open(D + 'version.json').read().split('"')[3]
            # from here the server has no vendor/ at all: everything must come from the moved cache
            shutil.rmtree(D + 'vendor')
            await pg.evaluate('checkUpdate()')
            await pg.wait_for_function("typeof APP_VERSION !== 'undefined' && APP_VERSION === '%s'" % new, timeout=30000); await pg.wait_for_function('!!DB.db'); await pg.wait_for_timeout(800)
            st = await pg.evaluate("""(async () => { const ks = await caches.keys(), vk = ks.find(k => k.startsWith('vendor-slucham-'));
              const files = vk ? (await (await caches.open(vk)).keys()).map(r => new URL(r.url).pathname.split('/').pop()) : [];
              return {v:APP_VERSION, caches:ks, files, fsrs:await loadFsrs().then(() => 'ok', () => 'fail'), pdf:await loadPdfjs().then(() => 'ok', () => 'fail')}; })()""")
            print('after update', st)
            ok = st['v'] == new and old != new and len(st['caches']) == 2 and 'pdf.min.mjs' in st['files'] and 'index.umd.js' in st['files'] and st['fsrs'] == 'ok' and st['pdf'] == 'ok'
            print('errors', errs); print('UPDATE OK' if ok and not errs else 'UPDATE FAILED')
            await b.close()
    finally:
        srv.terminate()
asyncio.run(main())
