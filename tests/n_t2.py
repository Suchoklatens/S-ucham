import asyncio, json
from playwright.async_api import async_playwright
calls={'stt':[], 'chat':0}
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--no-sandbox'])
        ctx = await b.new_context(service_workers='block', viewport={'width':390,'height':844})
        page = await ctx.new_page(); errs=[]
        page.on('pageerror', lambda e: errs.append('PAGEERR '+str(e)))
        async def handle(route):
            url=route.request.url
            if '/audio/transcriptions' in url:
                body=route.request.post_data_buffer or b''
                ext = 'wav' if b'filename="fragment.wav"' in body else 'other'
                calls['stt'].append((ext,len(body)))
                if ext!='wav': await route.fulfill(status=400, json={'error':{'message':'Invalid file format'}})
                else: await route.fulfill(json={'text':f'Zdanie numer {len(calls["stt"])} o postępowaniu administracyjnym i jego zasadach ogólnych.'})
            elif '/chat/completions' in url:
                calls['chat']+=1
                if calls['chat']==1: await route.fulfill(status=429, headers={'retry-after':'1'}, json={'error':{'message':'rate limit'}})
                else: await route.fulfill(json={'choices':[{'message':{'content':'- punkt notatek '+str(calls['chat'])}}]})
            else: await route.continue_()
        await page.route('https://api.groq.com/**', handle)
        await page.goto('http://localhost:8766/index.html')
        await page.evaluate("localStorage.setItem('slucham_debug', JSON.stringify({minSeg:2,maxSeg:3,notesEverySec:3,notesMin:40,noSkip:true})); localStorage.setItem('slucham_cfg', JSON.stringify({sttKey:'k', sttModel:'gpt-4o-mini-transcribe'}))")
        await page.reload()
        await page.fill('#course','Test WAV')
        await page.click('[data-act=start]'); await page.wait_for_selector('#timer')
        await page.wait_for_timeout(12000)
        print('status:', (await page.inner_text('#status')).replace('\n',' | '))
        print('stt calls:', calls['stt'])
        print('cfg autoWav:', await page.evaluate("JSON.parse(localStorage.slucham_cfg).autoWav"))
        # simulate crash: reload mid-recording
        page.on('dialog', lambda d: asyncio.ensure_future(d.accept()))
        await page.reload(); await page.wait_for_selector('.entry')
        print('after reload:', (await page.inner_text('.entry')).replace('\n',' | '))
        await page.click('.entry'); await page.click('[data-act=finish]')
        await page.wait_for_selector('text=Notatki są niepełne', state='detached', timeout=30000)
        print('recovered:', (await page.inner_text('.paper'))[:200].replace('\n',' | '))
        print('chat calls', calls['chat'], 'errors', errs)
        await b.close()
asyncio.run(main())
