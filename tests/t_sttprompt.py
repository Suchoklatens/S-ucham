import asyncio, json
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--no-sandbox'])
        page = await (await b.new_context(service_workers='block', )).new_page(); errs=[]; seen=[]
        page.on('pageerror', lambda e: errs.append(str(e)))
        async def h(route):
            u=route.request.url
            if 'transcriptions' in u:
                body=(route.request.post_data_buffer or b'').decode('latin1')
                has_prompt='name="prompt"' in body; ext='wav' if 'fragment.wav' in body else 'mp'
                pr = body.split('name="prompt"')[1].split('\r\n\r\n',1)[1].split('\r\n--')[0] if has_prompt else ''
                seen.append((ext, has_prompt, len(pr.encode('latin1').decode('utf-8','ignore'))))
                if has_prompt: return await route.fulfill(status=400, json={'error':{'message':'prompt is too long'}})
                return await route.fulfill(json={'text':'Fragment wykładu o zasadach odpowiedzialności karnej i winie sprawcy czynu zabronionego.'})
            if 'chat' in u: return await route.fulfill(json={'choices':[{'message':{'content':'BRAK'}}]})
            await route.continue_()
        await page.route('https://api.groq.com/**', h)
        await page.goto('http://localhost:8766/index.html')
        await page.evaluate("localStorage.setItem('slucham_debug', JSON.stringify({minSeg:2,maxSeg:3,noSkip:true,tpm:100000})); localStorage.setItem('slucham_cfg', JSON.stringify({sttKey:'k'}))")
        await page.reload(); await page.fill('#course','Prawo karne')
        await page.click('summary'); await page.fill('#hints', ', '.join(['Wróbel','Zoll','Kardas','Kieślowski','Ninateka','kazus','dolus eventualis','culpa','znamiona czynu zabronionego','okoliczności wyłączające bezprawność']*3))
        await page.click('[data-act=start]'); await page.wait_for_selector('#timer'); await page.wait_for_timeout(9000)
        st = await page.inner_text('#status')
        print('requests (format, had prompt, prompt chars):', seen[:6])
        print('status:', st.replace('\n',' | '))
        print('switched to WAV permanently?', await page.evaluate("JSON.parse(localStorage.slucham_cfg).autoWav || false"))
        print('errors', errs)
        await b.close()
asyncio.run(main())
