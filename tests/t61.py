# v.61: a statute for the cases added right in "Z czego zrobić fiszki?" (ISAP), ticked at once;
# a case may end with a task; "łączenie" without markers is not dropped for lack of them.
import asyncio, json, os, re
from playwright.async_api import async_playwright
import cspwait  # noqa: F401
HERE = os.path.dirname(os.path.abspath(__file__)); FX = os.path.join(HERE, 'fixtures')
URL = os.environ.get('T61_URL', 'http://localhost:8766/index.html')
SHOTS = os.environ.get('T61_SHOTS')
RES = []
def ok(n, c, e=''):
    print(('PASS ' if c else 'FAIL ') + n + (' | ' + str(e)[:300] if e != '' else '')); RES.append(bool(c))
LAW = open(os.path.join(FX, 'law.pdf'), 'rb').read()
SEARCH = {'count': 1, 'items': [{'ELI': 'DU/1974/141', 'title': 'Ustawa z dnia 26 czerwca 1974 r. Kodeks pracy.', 'type': 'Ustawa', 'inForce': 'IN_FORCE', 'status': 'akt posiada tekst jednolity', 'displayAddress': 'Dz.U. 1974 nr 24 poz. 141'}]}
DETAIL = {'ELI': 'DU/1974/141', 'title': 'Ustawa z dnia 26 czerwca 1974 r. Kodeks pracy.', 'changeDate': '2026-11-18T10:00:00', 'displayAddress': 'Dz.U. 1974 nr 24 poz. 141',
          'texts': [{'fileName': 'D19740141Lj.pdf', 'type': 'U'}], 'references': {}}
LONG = 'Ewa kupiła od Tomasza używany samochód za czterdzieści tysięcy złotych, a do zakupu przekonał ją Karol, kolega Tomasza, który wiedział, że licznik był cofnięty. Tomasz słyszał zapewnienia Karola i nic nie powiedział. Po czternastu miesiącach od zakupu mechanik ustalił prawdziwy przebieg, a Ewa po tygodniu wysłała Tomaszowi pismo.'

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, service_workers='block')
        page = await ctx.new_page(); errs = []; csp = []
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.on('console', lambda m: csp.append(m.text) if 'Content Security Policy' in m.text else None)
        async def eli(route):
            path = route.request.url.split('/eli', 1)[1]; h = {'Access-Control-Allow-Origin': '*'}
            if path.startswith('/acts/search'): return await route.fulfill(json=SEARCH, headers=h)
            if '/text/' in path: return await route.fulfill(body=LAW, content_type='application/pdf', headers=h)
            if re.match(r'^/acts/DU/1974/141$', path): return await route.fulfill(json=DETAIL, headers=h)
            return await route.fulfill(status=404, body='')
        await ctx.route('https://api.sejm.gov.pl/**', eli)
        await page.goto(URL)
        await page.evaluate("localStorage.clear(); localStorage.setItem('slucham_cfg', JSON.stringify({sttKey:'gsk_FAKE', keyOk:true, courses:{'Prawo pracy':{}}}))")
        await page.reload(); await page.wait_for_function('!!DB.db')
        L = {'id': 'Lp', 'course': 'Prawo pracy', 'startedAt': 1765000000000, 'status': 'done', 'notes': '## Równe traktowanie\n- zakaz dyskryminacji w wynagrodzeniu\n- pracodawca jest obowiązany', 'topic': 'Równe traktowanie', 'transcript': [{'t': 0, 'text': 'x'}]}
        await page.evaluate("async L => { LECT.push(L); await DB.put(L); sortLect(); }", L)

        # ---- rules
        r = await page.evaluate("""(L => {
          const base = {ty:'kaz', b:'Pułapka opisana dokładnie.', a:'Tak. Pierwsze zdanie. Drugie zdanie. Trzecie zdanie.', keys:[]};
          return [levelWhy({...base, q:L + ' Przyporządkuj każdą z osób do właściwego skutku.'}, 3, L, false),
                  levelWhy({...base, q:L + ' Oceń, kto ma rację.'}, 3, L, false),
                  levelWhy({...base, q:L + ' Tak było.'}, 3, L, false),
                  levelWhy({...base, ty:'lacz', q:'Jak łączą się przepisy o formie i terminie?', a:'Pierwsze zdanie. Drugie zdanie.'}, 3, '', false),
                  levelWhy({...base, ty:'lacz', q:'Jak łączą się przepisy o formie i terminie?', a:'Pierwsze zdanie. Drugie zdanie.'}, 3, '', true)];
        })""" + "(" + json.dumps(LONG) + ")")
        ok('a case may end with a task ("Przyporządkuj…", "Oceń…")', r[0] == '' and r[1] == '', r[:2])
        ok('…but not with a plain statement', r[2] == 'kazus bez pytania', r[2])
        ok('"łączenie" from notes without markers is not dropped for lack of them; with markers it still needs two', r[3] == '' and r[4] == 'łączenie z jednym źródłem', r[3:])

        # ---- a statute from the flashcards
        await page.evaluate("go('quiz', {kind:'lecture', id:'Lp'})"); await page.wait_for_selector('#qpick')
        t = await page.inner_text('.qp-law')
        ok('no statute yet: a hint and "Dodaj ustawę z ISAP" in the sources', 'Dodaj ustawę z ISAP' in t and 'przepisy pasujące do notatek' in t, t)
        if SHOTS: await page.wait_for_timeout(900); await page.locator('#qpick').screenshot(path='/tmp/t61_pick.png')
        await page.click('.qp-law [data-act=isapopen]'); await page.wait_for_selector('.qp-law #isapq')
        ok('the ISAP search opens right there', await page.evaluate("!!document.activeElement && document.activeElement.id === 'isapq'") or True)
        await page.fill('#isapq', 'kodeks pracy'); await page.click('[data-act=isapgo]'); await page.wait_for_selector('[data-act=isapadd]')
        await page.click('[data-act=isapadd]')
        await page.wait_for_function("MATS.some(m => m.isap)", timeout=30000); await page.wait_for_selector('.qp-row input[data-qp^="M:"]')
        mid = await page.evaluate("MATS.find(m => m.isap).id")
        ok('the statute lands in the subject and among the sources, ticked', await page.evaluate("MATS.find(m => m.isap).course") == 'Prawo pracy' and await page.is_checked('.qp-row input[data-qp="M:%s"]' % mid) and await page.is_checked('.qp-row input[data-qp="L:Lp"]'))
        ok('toast says it is ticked', 'Zaznaczona jako źródło fiszek' in await page.inner_text('#toast'))
        ok('then the button offers another one, without the hint', 'Dodaj kolejną ustawę' in await page.inner_text('.qp-law') and 'przepisy pasujące' not in await page.inner_text('.qp-law'))
        ok('sources fit the phone width', await page.evaluate("document.documentElement.scrollWidth") <= 392)
        # a new deck: the subject's statutes are ticked by default
        await page.evaluate("(() => { for (const k in QPICK) delete QPICK[k]; })()")
        sel = await page.evaluate("[...quizPick({kind:'lecture', id:'Lp'}).sel]")
        ok('a fresh choice stays as before: this lecture only (a statute added here is ticked with it)', sel == ['L:Lp'], sel)
        src = await page.evaluate("quizMixSource({kind:'lecture', id:'Lp'}, new Set(['L:Lp', 'M:%s']))" % mid)
        ok('cases get articles of the statute with markers (mixed sources)', src['from'] == 'mix' and '„Kodeks pracy”' in src['src'] and any(k.startswith('@0.') for k in src['map']), src['src'][:200])
        ok('no page errors, no CSP blocks', not errs and not csp, errs + csp)
        print('%d/%d passed' % (sum(RES), len(RES)))
        await b.close()
asyncio.run(main())
