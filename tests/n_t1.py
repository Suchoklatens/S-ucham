import asyncio, json, sys, os
from playwright.async_api import async_playwright

HTML = 'http://localhost:8766/index.html'
calls = {'stt':0,'chat':0,'models':0}
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--no-sandbox','--allow-file-access-from-files'])
        ctx = await b.new_context(service_workers='block', viewport={'width':390,'height':844}, accept_downloads=True)
        page = await ctx.new_page()
        errs=[]
        page.on('pageerror', lambda e: errs.append('PAGEERR '+str(e)))
        page.on('console', lambda m: errs.append('CONSOLE '+m.text) if m.type=='error' else None)
        async def handle(route):
            url = route.request.url
            if url.endswith('/models'):
                calls['models']+=1
                await route.fulfill(json={'data':[{'id':'whisper-large-v3'},{'id':'whisper-large-v3-turbo'},{'id':'openai/gpt-oss-120b'},{'id':'openai/gpt-oss-20b'}]})
            elif '/audio/transcriptions' in url:
                calls['stt']+=1
                n=calls['stt']
                body = route.request.post_data_buffer or b''
                calls.setdefault('sizes',[]).append(len(body))
                calls.setdefault('hasfile',[]).append(b'filename="fragment.' in body)
                await route.fulfill(json={'text':'x','segments':[{'text':f' Decyzja administracyjna to akt numer {n}, który rozstrzyga sprawę co do istoty.','no_speech_prob':0.01,'avg_logprob':-0.2},{'text':' Napisy stworzone przez społeczność Amara.org','no_speech_prob':0.9,'avg_logprob':-1.5}]})
            elif '/chat/completions' in url:
                calls['chat']+=1
                req = json.loads(route.request.post_data)
                sysm = req['messages'][0]['content']
                if 'TEMAT:' in sysm:
                    txt = 'TEMAT: Decyzja administracyjna\n## Najważniejsze\n- Decyzja rozstrzyga sprawę co do istoty\n## Do zapamiętania\n- **k.p.a.** art. 104'
                else:
                    txt = f'## Decyzja administracyjna (część {calls["chat"]})\n- **Decyzja** – akt rozstrzygający sprawę\n  - podpunkt <script>alert(1)</script>\n- Elementy decyzji'
                await route.fulfill(json={'choices':[{'message':{'content':txt}}]})
            else:
                await route.continue_()
        await page.route('https://api.groq.com/**', handle)
        await page.goto(HTML)
        await page.evaluate("localStorage.setItem('slucham_debug', JSON.stringify({minSeg:2,maxSeg:3,notesEverySec:4,notesMin:60,noSkip:true,tpm:100000}))")
        # onboarding card
        await page.wait_for_timeout(500); print('errs0', errs); print((await page.inner_text('body'))[:200]); assert await page.locator('text=Połącz z usługą transkrypcji').count()==1
        await page.click('[data-act=settings]')
        await page.fill('#sttKey','gsk_test')
        await page.click('[data-act=test]')
        await page.wait_for_selector('#testmsg.okc')
        print('test msg:', await page.inner_text('#testmsg'))
        await page.click('[data-act=home]')
        await page.fill('#course','Prawo administracyjne')
        await page.click('[data-act=start]')
        await page.wait_for_selector('#timer')
        await page.wait_for_timeout(13000)
        print('status:', (await page.inner_text('#status')).replace('\n',' | '))
        print('notes html len:', len(await page.inner_html('#notes')))
        await page.screenshot(path='rec.png')
        await page.click('[data-act=tab][data-tab=tr]')
        print('transcript:', (await page.inner_text('#tr'))[:160])
        await page.click('[data-act=stop]')
        await page.wait_for_selector('[data-act=docx]', timeout=30000)
        await page.wait_for_timeout(300)
        await page.screenshot(path='lecture.png', full_page=True)
        html = await page.inner_html('.paper')
        assert '<script>' not in html, 'XSS!'
        print('detail text:', (await page.inner_text('.paper'))[:300].replace('\n',' | '))
        async with page.expect_download() as dl:
            await page.click('[data-act=docx]')
        d = await dl.value
        await d.save_as('out.docx'); print('download name:', d.suggested_filename)
        # archive persistence after reload
        await page.reload()
        await page.wait_for_selector('.entry')
        print('archive items:', await page.locator('.entry').count(), '|', (await page.inner_text('.entry')).replace('\n',' | '))
        await page.screenshot(path='home.png', full_page=True)
        print('calls:', {k:v for k,v in calls.items() if k not in('sizes','hasfile')}, 'sizes', calls.get('sizes'), 'hasfile', set(calls.get('hasfile',[])))
        print('errors:', errs)
        await b.close()
asyncio.run(main())
