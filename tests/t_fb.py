import asyncio, json
from playwright.async_api import async_playwright
import cspwait  # noqa: F401 (wait_for_function under the CSP)
SENT = ' '.join(f'Zdanie numer {i} o funkcjach kary, zemście i przywracaniu porządku społecznego w prawie karnym.' for i in range(1,140))
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        page = await (await b.new_context(service_workers='block', viewport={'width':390,'height':844})).new_page(); errs=[]
        page.on('pageerror', lambda e: errs.append(str(e)))
        log=[]; state={'mode':'120b_out'}
        TPD = lambda m: {'error':{'message':f'Rate limit reached for model `{m}` on tokens per day (TPD): Limit 200000, Used 199500, Requested 3000. Please try again in 12m30s.'}}
        async def h(route):
            u=route.request.url
            if 'chat' in u:
                body=json.loads(route.request.post_data); m=body['model']; sysm=body['messages'][0]['content']; log.append(m)
                if m=='openai/gpt-oss-120b' and len(log)>=2: return await route.fulfill(status=429, json=TPD(m))
                if m in ('openai/gpt-oss-20b','qwen/qwen3.8-27b') and state['mode']=='both_out': return await route.fulfill(status=429, json=TPD(m))
                txt = 'TEMAT: Funkcje kary\n## Najważniejsze\n- a' if 'TEMAT:' in sysm else '## Kara\n- punkt notatek z modelu '+m+' o karze i zemście, wystarczająco długi, żeby przekroczyć próg podsumowania'
                await route.fulfill(json={'choices':[{'message':{'content':txt}}],'usage':{'total_tokens':2000}})
            else: await route.continue_()
        await page.route('https://api.groq.com/**', h)
        await page.goto('http://localhost:8766/index.html')
        await page.evaluate("localStorage.setItem('slucham_cfg', JSON.stringify({sttKey:'k', notesEveryMin:3})); localStorage.setItem('slucham_debug', JSON.stringify({tpm:100000}))")
        now = await page.evaluate('Date.now()')
        await page.wait_for_function('!!DB.db')  # the app opens its storage after the page has loaded
        await page.evaluate("async l => { await DB.put(l); }", {'id':'LF','course':'Prawo karne','topic':'','startedAt':now-3600e3,'endedAt':now-1800e3,'durationSec':1830,'status':'interrupted','transcript':[{'t':0,'text':SENT}],'notes':'','summary':'','notedChars':0})
        await page.reload(); await page.wait_for_timeout(500)
        print('migrated notesEveryMin:', await page.evaluate("JSON.parse(localStorage.slucham_cfg).notesEveryMin"))
        await page.click('.entry'); await page.click('[data-act=finish]')
        await page.wait_for_selector('text=Notatki są niepełne', state='detached', timeout=120000)
        print('A models used:', log)
        cfg = await page.evaluate("JSON.parse(localStorage.slucham_cfg)")
        print('A fallback stored:', sorted((cfg.get('exhausted') or {}).keys()), 'mins left:', round((cfg.get('fbUntil',0)-await page.evaluate('Date.now()'))/60000,1))
        print('A notes mention 20b:', 'gpt-oss-20b' in await page.inner_text('.paper'))
        # B: both out
        log.clear(); state['mode']='both_out'
        page.on('dialog', lambda d: asyncio.ensure_future(d.accept()))
        await page.click('[data-act=ltool][data-t=more]'); await page.click('[data-act=redo]'); await page.wait_for_selector('.err', timeout=60000); await page.wait_for_timeout(300)
        print('B models used:', log); print('B error:', await page.inner_text('.err'))
        print('errors', errs)
        await b.close()
asyncio.run(main())
