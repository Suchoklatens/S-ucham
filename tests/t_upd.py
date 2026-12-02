import asyncio, json
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        page = await (await b.new_context(service_workers='block', )).new_page(); errs=[]
        page.on('pageerror', lambda e: errs.append(str(e)))
        # 1) same version: no redirect
        await page.goto('http://localhost:8766/index.html'); await page.wait_for_timeout(1200)
        print('same version url:', page.url)
        # 2) newer version on server: redirect once, then stay (no loop)
        async def newer(route): await route.fulfill(json={'version':'2099-01-01.1'})
        await page.route('**/version.json*', newer)
        await page.goto('http://localhost:8766/index.html'); await page.wait_for_timeout(2000)
        print('newer version url:', page.url)
        await page.wait_for_timeout(1500); print('after wait (no loop):', page.url)
        print('errors', errs)
        await b.close()
asyncio.run(main())
