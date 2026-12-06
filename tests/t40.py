# v.40: the app's version in Settings and a button that fetches a newer one right away.
import asyncio, json, os
from playwright.async_api import async_playwright
import cspwait  # noqa: F401

URL = os.environ.get('T40_URL', 'http://localhost:8766/index.html')
RES = []
def ok(n, c, e=''):
    print(('PASS ' if c else 'FAIL ') + n + (' | ' + str(e)[:300] if e != '' else '')); RES.append(bool(c))

async def main():
    px = os.environ.get('HTTPS_PROXY') if URL.startswith('https') else None
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'], proxy={'server': px} if px else None)
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, service_workers='block', ignore_https_errors=bool(px))
        page = await ctx.new_page(); errs = []
        page.on('pageerror', lambda e: errs.append(str(e)))
        await page.goto(URL); await page.wait_for_function('!!DB.db')
        ver = await page.evaluate('APP_VERSION')
        await page.evaluate("go('settings')")
        txt = await page.inner_text('.view')
        n = ver.split('.')[-1]; y, m, d = ver.split('.')[0].split('-')
        ok('Settings show the version in plain words', ('Wersja %s z %d.%s.%s' % (n, int(d), m, y)) in txt, txt[-400:])
        await page.click('[data-act=forceupd]'); await page.wait_for_timeout(800)
        ok('same version: "Masz najnowszą wersję"', 'Masz najnowszą wersję' in await page.inner_text('#toast'), await page.inner_text('#toast'))
        newer = ver.split('.')[0] + '.' + str(int(n) + 1)
        await ctx.route('**/version.json*', lambda r: r.fulfill(json={'version': newer}))
        async with page.expect_navigation(timeout=15000):
            await page.click('[data-act=forceupd]')
        ok('newer version: the app restarts on it', ('v=' + newer) in page.url, page.url)
        ok('no page errors', not errs, errs)
        await b.close()
    print('%d/%d passed' % (sum(RES), len(RES)))
if __name__ == '__main__':
    asyncio.run(main())
