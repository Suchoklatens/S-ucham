import asyncio, json, time
from playwright.async_api import async_playwright
import cspwait  # noqa: F401 (wait_for_function under the CSP)
SENT = ' '.join(f'Zdanie numer {i} o funkcjach kary, zemście i przywracaniu porządku społecznego w prawie karnym.' for i in range(1,95))
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        page = await (await b.new_context(viewport={'width':390,'height':844})).new_page(); errs=[]
        page.on('pageerror', lambda e: errs.append(str(e)))
        log=[]; mode={'v':'first429'}
        async def h(route):
            u=route.request.url
            if 'chat' in u:
                body=json.loads(route.request.post_data); sysm=body['messages'][0]['content']
                log.append((round(time.time()-T0,1), 'sum' if 'TEMAT:' in sysm else 'notes'))
                if mode['v']=='first429' and len(log)==1:
                    return await route.fulfill(status=429, json={'error':{'message':'Rate limit reached for model `openai/gpt-oss-120b` on tokens per minute (TPM): Limit 8000, Used 6195, Requested 2957. Please try again in 2.5s. Need more tokens?'}})
                if mode['v']=='daily' and len(log)==2:
                    return await route.fulfill(status=429, json={'error':{'message':'Rate limit reached for model `openai/gpt-oss-120b` on tokens per day (TPD): Limit 200000, Used 199000, Requested 3000. Please try again in 7m12s.'}})
                txt = 'TEMAT: Funkcje kary\n## Najważniejsze\n- a' if 'TEMAT:' in sysm else '## Kara\n- punkt notatek o karze i zemście, wystarczająco długi, żeby przekroczyć próg podsumowania notatek ' + str(len(log))
                await route.fulfill(json={'choices':[{'message':{'content':txt}}],'usage':{'total_tokens':3000}})
            else: await route.continue_()
        await page.route('https://api.groq.com/**', h)
        await page.goto('http://localhost:8766/index.html')
        now = await page.evaluate('Date.now()')
        lec = {'id':'LX','course':'Prawo karne','topic':'Stary','startedAt':now-3600e3,'endedAt':now-1800e3,'durationSec':1830,'status':'done','transcript':[{'t':0,'text':SENT}],'notes':'## Stare\n- x','summary':'','notedChars':len(SENT)//2}
        await page.evaluate("localStorage.setItem('slucham_cfg', JSON.stringify({sttKey:'k'})); localStorage.setItem('slucham_debug', JSON.stringify({tpm:5000}))")
        await page.wait_for_function('!!DB.db')  # the app opens its storage after the page has loaded
        await page.evaluate("async l => { await DB.put(l); }", lec)
        await page.reload(); await page.wait_for_timeout(500)
        print('boot fix (half-done shows as unfinished):', await page.inner_text('.entry-meta'))
        # A) regenerate with one 429 (no retry-after header) + pacing
        await page.click('.entry'); page.on('dialog', lambda d: asyncio.ensure_future(d.accept()))
        global T0; T0=time.time()
        await page.click('[data-act=ltool][data-t=more]'); await page.click('[data-act=redo]')
        await page.wait_for_timeout(1500); print('msg during wait:', await page.inner_text('#msg'))
        await page.wait_for_selector('text=Notatki są niepełne', state='detached', timeout=200000)
        print('A done in', round(time.time()-T0,1), 's; calls:', log, '| title:', await page.inner_text('.doc-title'))
        # B) daily limit -> clear message and "Dokończ notatki"
        log.clear(); mode['v']='daily'; T0=time.time()
        await page.click('[data-act=ltool][data-t=more]'); await page.click('[data-act=redo]'); await page.wait_for_selector('.err', timeout=120000); await page.wait_for_timeout(300)
        print('B error:', await page.inner_text('.err'))
        print('B offers resume:', await page.locator('[data-act=finish]').count())
        print('errors', errs)
        await b.close()
T0=0
asyncio.run(main())
