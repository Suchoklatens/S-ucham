# pause/resume, important mark, mic restart after a "locked screen" in a home-screen app
import asyncio, json, time
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--no-sandbox'])
        ctx = await b.new_context(service_workers='block', viewport={'width':390,'height':844})
        await ctx.add_init_script("""
          Object.defineProperty(navigator, 'standalone', {get: () => true});
          window.__vis = 'visible';
          Object.defineProperty(document, 'visibilityState', {get: () => window.__vis, configurable: true});
          Object.defineProperty(document, 'hidden', {get: () => window.__vis !== 'visible', configurable: true});
        """)
        page = await ctx.new_page(); errs=[]; stt=[]; notes_req=[]
        page.on('pageerror', lambda e: errs.append(str(e)))
        async def h(route):
            u=route.request.url
            if 'transcriptions' in u:
                stt.append(round(time.time()-T0,1))
                await route.fulfill(json={'text':f'Zdanie numer {len(stt)} o zasadzie winy w prawie karnym, które kończy się tutaj.'})
            elif 'chat' in u:
                body=json.loads(route.request.post_data); notes_req.append(body['messages'][1]['content'])
                sysm=body['messages'][0]['content']
                txt='TEMAT: Wina\n## Najważniejsze\n- a' if 'TEMAT:' in sysm else '## Wina\n- **Ważne:** punkt oznaczony przez użytkownika, wystarczająco długi, żeby przekroczyć próg podsumowania notatek wykładu\n- zwykły punkt'
                await route.fulfill(json={'choices':[{'message':{'content':txt}}]})
            else: await route.continue_()
        await page.route('https://api.groq.com/**', h)
        await page.goto('http://localhost:8766/index.html')
        await page.evaluate("localStorage.setItem('slucham_debug', JSON.stringify({minSeg:2,maxSeg:3,notesEverySec:3,notesMin:40,noSkip:true,tpm:100000})); localStorage.setItem('slucham_cfg', JSON.stringify({sttKey:'k'}))")
        await page.reload()
        print('standalone hint:', 'Nie blokuj ekranu' in await page.inner_text('.panel'))
        await page.fill('#course','Prawo karne')
        global T0; T0=time.time()
        await page.click('[data-act=start]'); await page.wait_for_selector('#timer'); await page.wait_for_timeout(4500)
        # --- important mark
        await page.click('[data-act=mark]'); await page.wait_for_timeout(2500)
        tr = await page.evaluate("R.lecture.transcript.map(x=>x.text).join(' | ')")
        print('marked fragment in transcript:', '⟦WAŻNE⟧' in tr)
        # --- pause
        await page.click('[data-act=pause]'); await page.wait_for_timeout(800)
        print('pause button now:', await page.inner_text('#pausebtn'), '| label:', await page.inner_text('#rlabel'))
        t_a = await page.inner_text('#timer'); n_a = len(stt); await page.wait_for_timeout(4000)
        t_b = await page.inner_text('#timer'); n_b = len(stt)
        print('timer frozen in pause:', t_a == t_b, t_a, '| no new uploads in pause:', n_a == n_b)
        await page.click('[data-act=resume]'); await page.wait_for_timeout(4500)
        print('after resume uploads grew:', len(stt) > n_b, '| button:', await page.inner_text('#pausebtn'))
        # --- "lock" the screen for 4.5 s in home-screen mode
        await page.evaluate("window.__vis='hidden'; document.dispatchEvent(new Event('visibilitychange'))")
        await page.wait_for_timeout(4500)
        n_c = len(stt)
        await page.evaluate("window.__vis='visible'; document.dispatchEvent(new Event('visibilitychange'))")
        await page.wait_for_timeout(1200)
        toast = await page.inner_text('#toast')
        print('gap toast:', toast[:90])
        await page.wait_for_timeout(4000)
        print('recording continues after restart:', len(stt) > n_c, '| gaps:', await page.evaluate("JSON.stringify(R.lecture.gaps)"))
        print('notes prompt carries the mark:', any('⟦WAŻNE⟧' in r for r in notes_req))
        await page.click('[data-act=stop]'); await page.wait_for_selector('[data-act=docx]', timeout=60000); await page.wait_for_timeout(300)
        L = await page.evaluate("JSON.stringify((()=>{const l=LECT[0]; return {dur:l.durationSec, marks:l.marks, gaps:l.gaps}})())")
        print('lecture:', L, '| gap note:', await page.locator('.gap-note').count(), '| important bullet styled:', await page.locator('.md .li.imp').count() > 0)
        print('segments left on phone:', await page.evaluate("DB.segAll().then(a=>a.length)"))
        print('errors', errs)
        await b.close()
T0=0
asyncio.run(main())
