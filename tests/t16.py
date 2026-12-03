import asyncio, json, zipfile, io
from playwright.async_api import async_playwright
import cspwait  # noqa: F401 (wait_for_function under the CSP)
RES=[]
def ok(n,c,e=''):
    print(('PASS ' if c else 'FAIL ')+n+(' | '+str(e) if e!='' else '')); RES.append(bool(c))
TR=['Dobrze, to tyle o błędzie. Przechodzimy do kolejnej wady oświadczenia woli.',
    'Podstęp, artykuł osiemdziesiąty szósty. Ktoś umyślnie wywołuje u nas błąd, druga strona albo osoba trzecia.',
    'I tu uwaga, bo to państwo mylą na egzaminie: przy podstępie błąd nie musi być istotny ani dotyczyć treści czynności.',
    'Przykład: sprzedawca zapewnia, że obraz jest oryginałem, choć wie, że to kopia. Kupujący działa pod wpływem podstępu.',
    'Porównajmy. Błąd musi być istotny, przy podstępie istotność nie jest wymagana. Błąd może wywołać sam składający.']
NOTES = ('## Podstęp\n> [!DEF] **Podstęp** – umyślne wywołanie błędu przez drugą stronę albo osobę trzecią (art. 86 k.c.)\n\n'
  '> [!PRZ] Elementy\n> 1. umyślność\n> 2. wywołanie błędu\n\n> [!EX] Sprzedawca zapewnia, że obraz jest oryginałem, choć wie, że to kopia\n\n'
  '> [!EGZ] Przy podstępie błąd nie musi być istotny – często mylone na egzaminie\n\n'
  '| Cecha | Błąd | Podstęp |\n|---|---|---|\n| Istotność | wymagana | niewymagana |\n| Kto wywołuje | może sam składający | druga strona albo osoba trzecia |\n\n'
  '- Kupujący działa pod wpływem podstępu\n\n?? Czy przy podstępie błąd musi być istotny? || Nie, istotność nie jest wymagana.\n?? Kto może wywołać podstęp? || Druga strona albo osoba trzecia.')
SUM='TEMAT: Podstęp\n## Najważniejsze\n- Podstęp to umyślne wywołanie błędu\n- Istotność błędu nie jest wymagana\n- Może pochodzić od osoby trzeciej\n## Do zapamiętania\n- art. 86 k.c.'
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--no-sandbox','--autoplay-policy=no-user-gesture-required'])
        ctx=await b.new_context(viewport={'width':390,'height':844},device_scale_factor=2,accept_downloads=True,service_workers='block')
        page=await ctx.new_page(); errs=[]; sys=[]; n={'s':0}
        page.on('pageerror',lambda e: errs.append(str(e)))
        page.on('dialog',lambda d: asyncio.ensure_future(d.accept()))
        async def h(route):
            u=route.request.url
            if 'transcriptions' in u:
                i=n['s']; n['s']+=1; return await route.fulfill(json={'text':TR[i] if i<len(TR) else ''})
            body=json.loads(route.request.post_data); sm=body['messages'][0]['content']
            if 'TEMAT:' in sm: txt=SUM
            elif 'Robisz notatki' in sm: sys.append(sm); txt=NOTES
            else: txt='ok'
            await route.fulfill(json={'choices':[{'message':{'content':txt}}]})
        await page.route('https://api.groq.com/**',h)
        await page.goto('http://localhost:8766/index.html')
        await page.evaluate("localStorage.setItem('slucham_debug', JSON.stringify({minSeg:2,maxSeg:3,notesEverySec:600,noSkip:true,tpm:100000})); localStorage.setItem('slucham_cfg', JSON.stringify({sttKey:'k'}))")
        await page.reload(); await page.fill('#course','Prawo cywilne')
        await page.click('[data-act=start]'); await page.wait_for_selector('#timer'); await page.wait_for_timeout(13000)
        await page.click('[data-act=stop]'); await page.wait_for_selector('.doc-title',timeout=60000); await page.wait_for_timeout(500)
        ok('study style in prompt', sys and '[!DEF]' in sys[0] and '?? pytanie' in sys[0])
        notes=await page.evaluate('LECT[0].notes')
        ok('notes start with transcript marker', notes.startswith('⟦t:0-'), notes[:20])
        ok('callouts rendered', await page.locator('.md .call').count()==4 and 'Definicja' in await page.inner_text('.call.def'))
        ok('numbered elements', await page.locator('.call.prz .cl-ol').count()==2)
        ok('table with borders', await page.locator('.ntab tbody tr').count()==2 and await page.locator('.ntab').evaluate("t=>getComputedStyle(t.querySelector('td')).borderTopStyle")=='solid')
        ok('questions', await page.locator('.qk').count()==2 and await page.locator('.q-head').count()==1)
        ok('summary numbered', await page.locator('.summary .li').count()==4 and await page.locator('.summary .li').first.evaluate("e=>getComputedStyle(e,'::before').content")=='"1"' and await page.locator('.summary .li').nth(3).evaluate("e=>getComputedStyle(e,'::before').content")=='"1"')
        ok('no marker text visible', '⟦' not in await page.inner_text('#app'))
        chips=await page.locator('.md .jump').count(); ok('jump chips', chips>=5, chips)
        # chip on the example points at the example sentence
        ex=page.locator('.call.ex .jump'); i=await ex.get_attribute('data-i')
        ok('example linked to right sentence', i=='3', i)
        await ex.click(); await page.wait_for_timeout(800)
        ok('transcript opened + highlighted', await page.locator('#trbox[open]').count()==1 and await page.locator('.tseg.hit[data-i="3"]').count()==1 and await page.locator('.tseg.hit mark').count()>=2)
        ok('plays from there', await page.evaluate('PLAYER.i')==3)
        ok('back button shown', await page.locator('#backnotes:not([hidden])').count()==1 and 'Wróć do notatek' in await page.inner_text('#backnotes'))
        await page.wait_for_timeout(1300); await page.click('#backnotes'); await page.wait_for_timeout(1200)
        src=page.locator('.call.ex'); top=await src.evaluate("e=>e.getBoundingClientRect().top")
        ok('back returns to the note', 0 < top < 844 and await page.locator('#backnotes[hidden]').count()==1, top)
        egz=await page.locator('.call.egz .jump').get_attribute('data-i'); ok('exam note linked', egz=='2', egz)
        await page.click('[data-act=pstop]')
        await page.locator('.call.def').scroll_into_view_if_needed(); await page.screenshot(path='t16-lecture.png',full_page=True)
        async with page.expect_download() as dl: await page.click('[data-act=docx]')
        z=zipfile.ZipFile(await (await dl.value).path()); d=z.read('word/document.xml').decode()
        ok('word: table, callout shading, questions', '<w:tbl>' in d and 'w:fill="F3F2FB"' in d and 'Pytanie: ' in d and '⟦' not in d)
        open('t16.docx','wb').write(open(await (await dl.value).path(),'rb').read())
        cp=await page.evaluate("mdPlain(lectureMd(LECT[0]))"); ok('plain copy readable', 'DEFINICJA:' in cp and 'Pytanie:' in cp and '⟦' not in cp)
        await page.click('.eyebrow.linkish'); await page.click('details.course-box summary')
        ok('glossary picks definition block', 'Podstęp' in await page.inner_text('.terms'))
        await page.select_option('#c-style','zwykle')
        ok('per-course style saved', await page.evaluate("CFG.courses['Prawo cywilne'].style")=='zwykle')
        await page.click('[data-act=open]'); sys.clear(); await page.click('[data-act=ltool][data-t=more]'); await page.click('[data-act=redo]'); await page.wait_for_function("!document.querySelector('[data-act=redo][disabled]') && LECT[0].status==='done'",timeout=30000); await page.wait_for_timeout(800)
        ok('rewrite uses plain style', sys and '[!DEF]' not in sys[0])
        await page.click('[data-act=ltool][data-t=more]'); await page.click('[data-act=delaudio]'); await page.wait_for_timeout(400)
        await page.evaluate("document.querySelector('#trbox').open=false; window.scrollTo(0,0)")
        jb=page.locator('.md .jump').nth(2); ji=await jb.get_attribute('data-i'); await jb.click(); await page.wait_for_timeout(1200)
        row=page.locator(f'.tseg[data-i="{ji}"]')
        top=await row.evaluate("r=>r.getBoundingClientRect().top")
        ok('jump works without recording: highlighted + scrolled into view', await row.evaluate("r=>r.classList.contains('hit')") and 0 < top < 844, top)
        ok('blue highlight', 'rgb(47, 111, 209)' in await row.evaluate("r=>getComputedStyle(r).boxShadow"), await row.evaluate("r=>getComputedStyle(r).boxShadow"))
        await page.click('[data-act=edit]'); ok('edit hides markers', '⟦' not in await page.input_value('#e-notes'))
        ok('no page errors', not errs, errs)
        await b.close()
    print('\n%d/%d passed'%(sum(RES),len(RES)))
asyncio.run(main())
