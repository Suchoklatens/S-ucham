import asyncio, json
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width':390,'height':844}, device_scale_factor=2, color_scheme='dark', service_workers='block')
        page = await ctx.new_page(); errs=[]; calls=[]
        page.on('pageerror', lambda e: errs.append(str(e)))
        await page.route('https://api.groq.com/**', lambda r: (calls.append(1), r.abort())[1])
        await page.goto('http://localhost:8766/index.html')
        await page.evaluate("localStorage.setItem('slucham_cfg', JSON.stringify({sttKey:'k'}))"); await page.reload()
        await page.click('.top-btns [data-act=cal]'); await page.click('[data-act=evimport]')
        await page.fill('#imptext', open('paste.json', encoding='utf-8').read()); await page.click('[data-act=impread]')
        await page.wait_for_selector('.imp-row')
        print('rows', await page.locator('.imp-row').count(), '| model calls', len(calls), '|', await page.inner_text('[data-act=impadd]'))
        await page.click('[data-act=impadd]'); await page.wait_for_timeout(300)
        print('month', await page.inner_text('.cal-month'), '| marked days', await page.locator('.cal-d.has:not(.out)').count(), '| exam dots', await page.locator('.cal-d b.exam').count(), 'test dots', await page.locator('.cal-d b.test').count())
        print('15th:', await page.locator('.cal-d[data-d="2026-12-15"] b').evaluate_all('x=>x.map(e=>e.className)'))
        await page.screenshot(path='t15-dec.png', full_page=True)
        await page.click('[data-act=calnext]'); await page.click('.cal-d[data-d="2027-01-27"]'); await page.wait_for_timeout(200)
        await page.screenshot(path='t15-jan.png', full_page=True)
        print('errors', errs)
        await b.close()
asyncio.run(main())
