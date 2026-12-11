"""v.72: a slide chip says which presentation it is from ("konw. 3, slajd 5")."""
import asyncio, os, time
from playwright.async_api import async_playwright
import cspwait  # noqa: F401
URL = os.environ.get('T72_URL', 'http://localhost:8766/index.html')
RES = []
def ok(n, c, e=''):
    print(('PASS ' if c else 'FAIL ') + n + (' | ' + str(e)[:300] if e != '' else '')); RES.append(bool(c))

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, service_workers='block')
        page = await ctx.new_page(); errs = []
        page.on('pageerror', lambda e: errs.append(str(e)))
        await page.goto(URL)
        await page.evaluate("localStorage.setItem('slucham_cfg', JSON.stringify({sttKey:'k', keyOk:true}))"); await page.reload(); await page.wait_for_function("!!DB.db")
        cases = {'Ochrona praw człowieka konwersatorium 3.pdf': 'konw. 3', 'Wykład_2 – prawo spadkowe': 'wykł. 2', 'Ćwiczenia nr 4': 'ćw. 4', 'Zajęcia 10 umowy': 'zaj. 10',
                 '3. Prawa człowieka': 'prez. 3', 'Ochrona PC 1': 'prez. 1', 'Prezentacja 7': 'prez. 7', 'Kodeks pracy 2026': '', 'Wstęp do prawa': ''}
        got = await page.evaluate("cs => Object.fromEntries(Object.keys(cs).map(k => [k, deckTag(k)]))", cases)
        ok('presentation number from the name', got == cases, {k: v for k, v in got.items() if v != cases[k]})
        # a name without a number: its place among the subject's decks
        await page.evaluate("""MATS.push({id:'Ma', kind:'slides', course:'PC', name:'Wstęp do prawa', added:1}, {id:'Mb', kind:'slides', course:'PC', name:'Źródła prawa', added:2})""")
        ok("no number in the name: place among the subject's decks", await page.evaluate("deckTag('Źródła prawa', 'Mb')") == 'prez. 2')
        labs = await page.evaluate("""[REF_LAB({kind:'slides', name:'OPC konwersatorium 3', label:'slajd 5'}), REF_LAB({kind:'slides', name:'konw 3', label:'konw. 3, slajd 5'}),
          REF_LAB({kind:'law', name:'Kodeks pracy', label:'art. 22'}), REF_LAB({kind:'book', name:'Podręcznik 2', label:'s. 12'}), REF_LAB({kind:'slides', name:'Wstęp', label:'slajd 2'})]""")
        ok('chip text: slides get the presentation, labels that have it already, laws and books unchanged', labs == ['konw. 3, slajd 5', 'konw. 3, slajd 5', 'art. 22', 's. 12', 'slajd 2'], labs)
        L = {'id': 'Lt', 'course': 'PC', 'topic': 'Konw 3', 'startedAt': int(time.time() * 1000), 'status': 'done', 'notes': '', 'transcript': [], 'source': 'deck',
             'study': {'v': 1, 'state': 'done', 'topics': [{'title': 'T', 'slides': [5], 'done': True, 'md': '## Prawa\n- Punkt pierwszy. {@0}'}],
                       'refs': [{'mid': 'Mx', 'key': 'Mx:4', 'kind': 'slides', 'name': 'OPC konwersatorium 3', 'label': 'slajd 5', 'x': 'tekst slajdu'}]}}
        await page.evaluate("async L => { LECT.push(L); await DB.put(L); go('lecture', 'Lt'); }", L); await page.wait_for_timeout(400)
        chip = await page.evaluate("document.querySelector('.study-md .src-chip').textContent")
        ok('chip in the notes: "konw. 3, slajd 5"', chip == 'konw. 3, slajd 5', chip)
        ok('legend mentions the presentation', 'prezentacja i slajd' in await page.evaluate("document.querySelector('.study-legend').textContent"))
        q = await page.evaluate("quizSrcHtml({s:[{kind:'slides', name:'Wykład 2', label:'slajd 9', mid:'Mz', key:'Mz:8', x:'t'}]})")
        ok('chip on a flashcard too', 'wykł. 2, slajd 9' in q, q[-120:])
        ok('no page errors', not errs, errs)
        await b.close()
    print('%d/%d passed' % (sum(RES), len(RES)))
if __name__ == '__main__':
    asyncio.run(main())
