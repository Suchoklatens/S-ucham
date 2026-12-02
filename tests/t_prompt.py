import asyncio, json
from playwright.async_api import async_playwright
seen=[]
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--no-sandbox'])
        page = await (await b.new_context(service_workers='block', viewport={'width':390,'height':844})).new_page(); errs=[]
        page.on('pageerror', lambda e: errs.append(str(e)))
        n={'s':0,'c':0}
        async def h(route):
            u=route.request.url
            if 'transcriptions' in u:
                n['s']+=1; await route.fulfill(json={'text':f'Fragment {n["s"]} o funkcjach kary i potrzebie zemsty w prawie karnym, zdanie kończy się tutaj.'})
            elif 'chat' in u:
                body=json.loads(route.request.post_data); sysm=body['messages'][0]['content']; usr=body['messages'][1]['content']; seen.append((sysm[:40],usr))
                if 'TEMAT:' in sysm: txt='**TEMAT:** Funkcje kary\n## Najważniejsze\n- Kara reaguje na zło'
                else:
                    n['c']+=1; txt=f'## Funkcje kary {n["c"]}\n- punkt {n["c"]}: kara jako reakcja na zło i sposób przywracania porządku społecznego, a nie tylko zaspokojenie zemsty'
                await route.fulfill(json={'choices':[{'message':{'content':txt}}]})
            else: await route.continue_()
        await page.route('https://api.groq.com/**', h)
        await page.goto('http://localhost:8766/index.html')
        await page.evaluate("localStorage.setItem('slucham_debug', JSON.stringify({minSeg:2,maxSeg:3,notesEverySec:3,notesMin:60,noSkip:true,tpm:100000})); localStorage.setItem('slucham_cfg', JSON.stringify({sttKey:'k'}))")
        await page.reload(); await page.fill('#course','Prawo karne')
        await page.click('[data-act=start]'); await page.wait_for_selector('#timer'); await page.wait_for_timeout(11000)
        await page.click('[data-act=stop]'); await page.wait_for_selector('[data-act=docx]', timeout=30000)
        print('title:', await page.inner_text('.doc-title'))
        print('summary starts:', (await page.inner_text('.summary'))[:40].replace('\n',' | '))
        last=[u for s,u in seen if not s.startswith('Dostajesz')][-1]
        print('--- last notes request user msg ---'); print(last[:420])
        print('errors', errs)
        await b.close()
asyncio.run(main())
