import asyncio, json
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(service_workers='block', viewport={'width':390,'height':844})
        page = await ctx.new_page(); errs=[]
        page.on('pageerror', lambda e: errs.append(str(e)))
        await page.goto('http://localhost:8766/index.html'); await page.wait_for_timeout(1500)
        s = await ctx.new_cdp_session(page)
        m = await s.send('Page.getAppManifest')
        print('manifest errors:', m.get('errors'), '| parsed name:', json.loads(m['data'])['name'] if m.get('data') else None)
        try:
            ie = await s.send('Page.getInstallabilityErrors'); print('installability errors:', ie.get('installabilityErrors'))
        except Exception as e: print('installability n/a', e)
        print('title:', await page.title(), '| brand:', await page.inner_text('.brand'))
        for f in ['manifest.json','apple-touch-icon.png','icon-192.png','icon-512.png']:
            st = await page.evaluate("f => fetch(f).then(r => r.status + ' ' + r.headers.get('content-type'))", f); print(f, st)
        print('errors', errs)
        await b.close()
asyncio.run(main())
