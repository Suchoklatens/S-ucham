import asyncio, json, time
from playwright.async_api import async_playwright
import cspwait  # noqa: F401 (wait_for_function under the CSP)
SENT = ' '.join(f'Zdanie {i} o winie, zamiarze bezpośrednim i ewentualnym w prawie karnym.' for i in range(1,70))
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--no-sandbox'])
        ctx = await b.new_context(service_workers='block', viewport={'width':390,'height':844}, accept_downloads=True)
        await ctx.add_init_script("(() => { try { const d = JSON.parse(localStorage.getItem('slucham_debug') || '{}'); if (d.quizLv === undefined){ d.quizLv = 1; localStorage.setItem('slucham_debug', JSON.stringify(d)); } } catch {} })()")  # questions from before v.57: the easy level, so the old mocks pass its checks
        page = await ctx.new_page(); errs=[]; models=[]; mode={'stt':'down','chain':'120b+20b_out'}
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.on('dialog', lambda d: asyncio.ensure_future(d.accept()))
        TPD = lambda m: {'error':{'message':f'Rate limit reached for model `{m}` on tokens per day (TPD): Limit 200000, Used 199900. Please try again in 9m.'}}
        async def h(route):
            u=route.request.url
            if 'transcriptions' in u:
                if mode['stt']=='down': return await route.abort('internetdisconnected')
                return await route.fulfill(json={'text':'Odzyskany fragment wykładu o winie umyślnej i nieumyślnej sprawcy.'})
            if 'chat' in u:
                body=json.loads(route.request.post_data); m=body['model']; sysm=body['messages'][0]['content']; models.append((m, body.get('reasoning_effort')))
                if mode['chain']=='120b+20b_out' and m in ('openai/gpt-oss-120b','openai/gpt-oss-20b') and 'items' not in sysm: return await route.fulfill(status=429, json=TPD(m))
                if 'items' in sysm: txt=json.dumps({'items':[{'q':f'Pytanie {i}?','a':f'Odpowiedź {i}.'} for i in range(1,11)]})
                elif 'TEMAT:' in sysm: txt='TEMAT: Wina w prawie karnym\n## Najważniejsze\n- a'
                else: txt='<think>rozważam</think>## Wina\n- punkt notatek napisany przez '+m+' o winie umyślnej i nieumyślnej, wystarczająco długi do podsumowania'
                return await route.fulfill(json={'choices':[{'message':{'content':txt}}]})
            await route.continue_()
        await page.route('https://api.groq.com/**', h)
        await page.goto('http://localhost:8766/index.html')
        await page.evaluate("localStorage.setItem('slucham_debug', JSON.stringify({minSeg:2,maxSeg:3,notesEverySec:600,noSkip:true,tpm:100000})); localStorage.setItem('slucham_cfg', JSON.stringify({sttKey:'k'}))")
        await page.reload(); await page.fill('#course','Prawo karne')
        # ---- 1. network down during recording, then the tab "crashes"
        await page.click('[data-act=start]'); await page.wait_for_selector('#timer'); await page.wait_for_timeout(8000)
        print('saved on phone while offline:', await page.evaluate("DB.segAll().then(a=>a.length)"))
        mode['stt']='up'
        await page.evaluate("window.onbeforeunload=null"); 
        await page.reload(); await page.wait_for_timeout(6000)
        print('after reopen, left on phone:', await page.evaluate("DB.segAll().then(a=>a.length)"))
        print('recovered into lecture:', await page.evaluate("LECT[0].transcript.length"), 'fragments | status:', await page.evaluate("LECT[0].status"))
        # ---- 2. finish notes: 120b and 20b out -> qwen writes them
        await page.click('.entry'); await page.click('[data-act=finish]')
        await page.wait_for_selector('text=Notatki są niepełne', state='detached', timeout=60000)
        print('models tried:', [m for m,_ in models][:4], '| qwen reasoning:', [r for m,r in models if 'qwen' in m][:1])
        print('notes by qwen, <think> stripped:', 'qwen' in await page.inner_text('.paper') and 'rozważam' not in await page.inner_text('.paper'))
        print('exhausted stored:', sorted((await page.evaluate("JSON.parse(localStorage.slucham_cfg).exhausted||{}")).keys()))
        # ---- 3. edit
        lid = await page.evaluate("LECT[0].id")
        await page.click('.icon-btn[data-act=edit]'); await page.fill('#e-topic','Wina umyślna i nieumyślna'); await page.fill('#e-notes','## Wina\n- poprawiony ręcznie punkt o winie')
        await page.click('[data-act=saveedit]'); await page.wait_for_timeout(300)
        print('edited title:', await page.inner_text('.doc-title'), '| note:', 'poprawiony ręcznie' in await page.inner_text('.paper'))
        # ---- 4. quiz for the lecture
        await page.click('[data-act=quiz]'); await page.click('[data-act=quizgen]'); await page.wait_for_selector('.set-card', timeout=30000); await page.click('.set-card >> nth=0'); await page.wait_for_selector('.qcard')
        print('quiz cards:', await page.locator('.qcard').count())
        await page.click('.qcard summary'); print('answer revealed:', await page.locator('.qcard[open] .qa').inner_text())
        async with page.expect_download() as dl: await page.click('[data-act=quizdocx]')
        print('quiz word file:', (await dl.value).suggested_filename)
        # ---- 5. archive: search, subject filter, backup reminder, course quiz
        now = await page.evaluate('Date.now()')
        await page.wait_for_function('!!DB.db')  # the app opens its storage after the page has loaded
        await page.evaluate("async L => { for (const l of L){ await DB.put(l); LECT.push(l); } sortLect(); }", [
          {'id':'Lx1','course':'Prawo cywilne','topic':'Wady oświadczenia woli','startedAt':now-10*86400e3,'durationSec':5400,'status':'done','transcript':[{'t':0,'text':'błąd istotny i podstęp'}],'notes':'## Błąd\n- **Błąd istotny** – uzasadnia przekonanie, że gdyby składający nie działał pod wpływem błędu, nie złożyłby oświadczenia','summary':'','notedChars':999},
          {'id':'Lx2','course':'Prawo cywilne','topic':'Przedawnienie','startedAt':now-9*86400e3,'durationSec':5100,'status':'done','transcript':[{'t':0,'text':'terminy przedawnienia roszczeń'}],'notes':'## Przedawnienie\n- termin podstawowy sześć lat','summary':'','notedChars':999}])
        await page.click('header [data-act=quiz]'); await page.click('.back[data-act=open]'); await page.click('.back[data-act=home]'); await page.wait_for_timeout(300)      # v.67: from the set
        print('backup reminder shown:', 'Nie masz jeszcze kopii' in await page.inner_text('#app'))
        await page.fill('#q', 'BLAD istotny'); await page.wait_for_timeout(200)
        print('search hits:', await page.locator('#arch .entry').count(), '| count:', await page.inner_text('#acount'), '| snippet:', await page.inner_html('.entry-snip'))
        await page.fill('#q', ''); await page.click('.chip[data-c="Prawo cywilne"]'); await page.wait_for_timeout(200)
        print('subject filter:', await page.locator('#arch .entry').count(), 'lectures, course review button:', await page.locator('.quiz-course').count())
        await page.click('.quiz-course'); await page.click('[data-act=quiz][data-kind=course]'); await page.click('[data-act=quizgen]'); await page.wait_for_selector('.set-card', timeout=30000); await page.click('.set-card >> nth=0'); await page.wait_for_selector('.qcard')
        print('course quiz cards:', await page.locator('.qcard').count(), '| stored in settings:', await page.evaluate("!!(CFG.courses['Prawo cywilne']||{}).quiz"))
        await page.click('.back'); await page.click('.back'); await page.click('.back[data-act=home]')      # v.67: set -> subject's Powtórka -> subject
        async with page.expect_download() as dl: await page.click('[data-act=exportfull]')
        await dl.value; await page.wait_for_timeout(300)
        print('backup reminder after export:', 'Nie masz jeszcze kopii' in await page.inner_text('#app'), '| lastBackupAt set:', await page.evaluate("!!JSON.parse(localStorage.slucham_cfg).lastBackupAt"))
        await page.screenshot(path='v11-home.png', full_page=True)
        print('errors', errs)
        await b.close()
asyncio.run(main())
