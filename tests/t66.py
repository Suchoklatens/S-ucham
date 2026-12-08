"""v.66: one set of notes from several presentations. A notes file with several parts ("# " per presentation) becomes ONE entry
("Jedne notatki" is the default): part headings, source chips named after the presentation ("wykład 2, slajd 3") that open the right
slide of the right presentation. The separate "do opracowania" entries of those presentations go away (the presentations stay in the
subject), and so does a notes PDF that had been added as a presentation. A notes PDF picked with the presentations on the home screen
is recognised and opens the same panel. Loading the file again replaces the notes. "Osobno do prezentacji" still works. No model calls.
Serves the repo at http://localhost:8766. T66_URL=<address> runs it against another copy."""
import asyncio, io, os
from pypdf import PdfWriter
from playwright.async_api import async_playwright
import cspwait  # noqa: F401
from rt import roundtrip
URL = os.environ.get('T66_URL', 'http://localhost:8766/index.html')
RES = []
def ok(n, c, e=''):
    print(('PASS ' if c else 'FAIL ') + n + (' | ' + str(e)[:300] if e != '' else '')); RES.append(bool(c))

def deck_html(slides):
    css = "<style>@page{size:1280px 720px;margin:0}body{margin:0}section{width:1280px;height:720px;page-break-after:always;font-family:sans-serif;box-sizing:border-box;padding:70px}h1{font-size:54px;margin:0 0 40px}li{font-size:34px}</style>"
    return '<html><head><meta charset="utf-8">' + css + '</head><body>' + ''.join('<section><h1>%s</h1><ul>%s</ul></section>' % (t, ''.join('<li>%s</li>' % x for x in b)) for t, b in slides) + '</body></html>'
D1 = [('Prawo rzymskie – wykład 1', ['dr Anna Nowak']), ('Źródła prawa rzymskiego', ['ustawa XII tablic', 'edykty pretorskie']),
      ('Ius civile i ius gentium', ['ius civile – prawo obywateli', 'ius gentium – prawo ludów'])]
D2 = [('Prawo rzymskie – wykład 2', ['dr Anna Nowak']), ('Osoby w prawie rzymskim', ['zdolność prawna – caput']),
      ('Capitis deminutio', ['maxima, media, minima']), ('Niewolnicy', ['servus – rzecz', 'manumissio – wyzwolenie'])]
NOTES = """# Wykład 1: Źródła prawa
## Źródła
- Ustawa XII tablic i edykty pretorskie. {P2}
- Ius civile to prawo obywateli. {P3}

# Wykład 2: Osoby
## Status osoby
> [!DEF] **Caput** – zdolność prawna osoby {P2}
- Capitis deminutio: maxima, media, minima. {P3}
## Niewolnicy
- Manumissio to wyzwolenie. {P4}
?? Czym jest caput? || Zdolnością prawną. {P2}
"""
def notes_pdf(page_pdf, md):
    w = PdfWriter(clone_from=io.BytesIO(page_pdf)); w.add_attachment('notatki-slucham.md', md.encode()); b = io.BytesIO(); w.write(b); return b.getvalue()
C = 'Prawo rzymskie'

async def main():
    async with async_playwright() as p:
        px = os.environ.get('HTTPS_PROXY') if URL.startswith('https:') else None
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'], proxy={'server': px} if px else None)
        mk = await b.new_page()
        await mk.set_content(deck_html(D1)); d1 = await mk.pdf(width='1280px', height='720px')
        await mk.set_content(deck_html(D2)); d2 = await mk.pdf(width='1280px', height='720px')
        await mk.set_content(deck_html([('Notatki', ['Prawo rzymskie – notatki do nauki'])])); plain = await mk.pdf(width='1280px', height='720px')
        await mk.close()
        npdf = notes_pdf(plain, NOTES)
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, service_workers='block', ignore_https_errors=bool(px))
        page = await ctx.new_page(); errs = []; calls = []
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.on('dialog', lambda d: asyncio.ensure_future(d.accept()))
        async def api(route): calls.append(route.request.url); await route.fulfill(status=500, body='{}')
        await ctx.route('https://api.groq.com/**', api); await ctx.route('https://api.anthropic.com/**', api)
        await page.goto(URL)
        await page.evaluate("localStorage.clear(); localStorage.setItem('slucham_cfg', JSON.stringify({sttKey:'gsk_FAKE', keyOk:true, courses:{}}))")
        await page.evaluate("new Promise(r => { const q = indexedDB.deleteDatabase('slucham'); q.onsuccess = q.onerror = q.onblocked = () => r(); })")
        await page.reload(); await page.wait_for_function('!!DB.db')
        wide = "document.documentElement.scrollWidth <= innerWidth + 1"

        # 1. what happened to the user: presentations + the notes PDF (without the attachment) all added as presentations
        await page.set_input_files('#deckf', [{'name': 'Prawo%20rzymskie%20-%20wyk%C5%82ad%201.pdf', 'mimeType': 'application/pdf', 'buffer': d1},
                                              {'name': 'Prawo rzymskie - wykład 2.pdf', 'mimeType': 'application/pdf', 'buffer': d2},
                                              {'name': 'Prawo rzymskie - notatki do nauki.pdf', 'mimeType': 'application/pdf', 'buffer': plain}])
        await page.wait_for_selector('#deckpanel'); await page.fill('#deckcourse', C); await page.click('[data-act=deckgo]')
        await page.wait_for_function("VIEW.name === 'course' && LECT.length === 3", timeout=60000); await page.wait_for_timeout(300)
        ok('starting point: 3 separate "do opracowania" entries', await page.evaluate("LECT.filter(l => isDeck(l) && !l.study).length") == 3)

        await page.click('#matpanel [data-act=notesimp]')
        await page.set_input_files('#notesf', {'name': 'Prawo%20rzymskie%20-%20notatki%20do%20nauki.pdf', 'mimeType': 'application/pdf', 'buffer': npdf})
        await page.wait_for_selector('#notespanel [data-act=notesgo]', timeout=20000); await page.wait_for_timeout(300)
        st = await page.evaluate("[NOTESIMP.mode, NOTESIMP.title, !!NOTESIMP.junk, notesSpare(NOTESIMP).length, NOTESIMP.sections.map(s => (MATS.find(m => m.id === s.pick) || {}).name)]")
        ok('two parts: "Jedne notatki" by default, title from the file name', st[0] == 'one' and st[1] == 'Prawo rzymskie - notatki do nauki', st)
        ok('parts matched to wykład 1 and 2', st[4] == ['Prawo rzymskie - wykład 1', 'Prawo rzymskie - wykład 2'], st)
        ok('the notes PDF added as a presentation is recognised, 2 spare entries', st[2] and st[3] == 2, st)
        panel = await page.inner_text('#notespanel')
        ok('panel: mode switch, title field, cleanup checkbox ticked', 'Jedne notatki' in panel and 'Osobno do prezentacji' in panel and await page.locator('#notestitle').count() == 1 and await page.is_checked('#notesclean'), panel[:300])
        ok('no horizontal scroll with the panel (390 px)', await page.evaluate(wide))
        await page.fill('#notestitle', 'Kolokwium 1'); await page.click('[data-act=notesmode][data-m=each]'); await page.wait_for_timeout(150)
        await page.click('[data-act=notesmode][data-m=one]'); await page.wait_for_timeout(150)
        ok('the title survives switching the mode', await page.input_value('#notestitle') == 'Kolokwium 1')
        await page.click('[data-act=notesgo]'); await page.wait_for_function("VIEW.name === 'lecture'", timeout=20000); await page.wait_for_timeout(1300)
        toast = await page.inner_text('#toast')
        ok('toast: added without AI, 3 entries removed', 'bez AI' in toast and 'Usunięte zbędne wpisy: 3' in toast, toast)
        ls = await page.evaluate("LECT.map(l => [l.topic, l.multi || false, (l.decks || []).length, l.study ? l.study.topics.length : 0])")
        ok('one entry left: combined notes from 2 presentations, 3 topics', ls == [['Kolokwium 1', True, 2, 3]], ls)
        mats = await page.evaluate("MATS.filter(m => m.course === 'Prawo rzymskie').map(m => [m.name, m.lid === LECT[0].id])")
        ok('both presentations kept and attached, the notes "presentation" removed', sorted(mats) == [['Prawo rzymskie - wykład 1', True], ['Prawo rzymskie - wykład 2', True]], mats)
        md = await page.evaluate("LECT[0].study.topics.map(t => t.md.split('\\n')[0])")
        ok('part headings in the notes', md[0] == '# Wykład 1: Źródła prawa' and md[1] == '# Wykład 2: Osoby' and not md[2].startswith('# '), md)
        labels = await page.evaluate("[...new Set(LECT[0].study.refs.map(r => r.label))].sort()")
        ok('chips named after the presentation', 'wykład 1, slajd 2' in labels and 'wykład 2, slajd 4' in labels, labels)
        ok('entry: h1 per part, meta "z 2 prezentacji"', await page.locator('#studymd h1').count() == 2 and 'z 2 prezentacji' in await page.inner_text('#app'))
        tools = await page.locator('.ltools .ltool').evaluate_all("bs => bs.map(b => b.dataset.t || b.dataset.act)")
        ok('tools: Zapytaj, Powtórka, Więcej (no single "Slajdy")', tools == ['ask', 'quiz', 'more'], tools)
        chip = page.locator('#studymd .src-chip', has_text='wykład 2, slajd 4').first
        await chip.click(); await page.wait_for_timeout(300)
        sp = await page.inner_text('#srcpanel')
        ok('chip "wykład 2, slajd 4" opens slide 4 of wykład 2', 'wykład 2' in sp and 'Niewolnicy' in sp, sp[:200])
        await page.click('[data-act=srcclose]')
        ok('no horizontal scroll in the entry', await page.evaluate(wide))
        q = await page.evaluate("id => { const s = quizSource({kind:'lecture', id}); return Object.keys(s.map).length; }", await page.evaluate("LECT[0].id"))
        ok('flashcards see the sources of both presentations', q >= 4, q)

        # 2. archive and subject screen
        await page.evaluate("go('home')"); await page.wait_for_timeout(600)
        arch = await page.inner_text('#app')
        ok('archive: "notatki z 2 prezentacji", not "do opracowania"', 'notatki z 2 prezentacji' in arch and 'do opracowania' not in arch, arch[-300:])
        await page.evaluate("c => go('course', c)", C); await page.wait_for_timeout(600)
        cs = await page.inner_text('#app')
        ok('subject: "1 zestaw notatek", heading "Notatki"', '1 zestaw notatek' in cs and 'Notatki' in cs, cs[:400])

        # 3. loading the file again into the combined entry replaces the notes
        lid = await page.evaluate("LECT[0].id")
        await page.evaluate("id => go('lecture', id)", lid); await page.wait_for_timeout(500)
        await page.click('[data-act=ltool][data-t=more]'); await page.click('.menu [data-act=notesimp]')
        await page.set_input_files('#notesf', {'name': 'Prawo rzymskie - notatki do nauki.pdf', 'mimeType': 'application/pdf', 'buffer': notes_pdf(plain, NOTES.replace('## Niewolnicy\n', '## Niewolnicy i wyzwolenie\n'))})
        await page.wait_for_selector('#notespanel [data-act=notesgo]', timeout=20000)
        ok('again: target is the combined entry', await page.evaluate("[NOTESIMP.mode, NOTESIMP.target]") == ['one', lid])
        await page.click('[data-act=notesgo]'); await page.wait_for_function("!NOTESIMP", timeout=20000); await page.wait_for_timeout(500)
        ls = await page.evaluate("LECT.map(l => [l.id, l.study.topics.length, l.study.topics[2].title])")
        ok('replaced, not doubled', ls == [[lid, 3, 'Niewolnicy i wyzwolenie']], ls)

        # 4. kept after reload and in the archive export
        await page.reload(); await page.wait_for_function('!!DB.db && LECT.length === 1')
        ok('after reload: still combined', await page.evaluate("[LECT[0].multi, LECT[0].decks.length, LECT[0].study.topics.length]") == [True, 2, 3])
        rt = await roundtrip(page); ok('archive import keeps multi and decks', rt == [], rt)

        # 5. home screen: the notes PDF picked together with the presentations
        await page.evaluate("go('home')"); await page.wait_for_timeout(400)
        await page.set_input_files('#deckf', [{'name': 'Historia - wykład 1.pdf', 'mimeType': 'application/pdf', 'buffer': d1},
                                              {'name': 'Historia - wykład 2.pdf', 'mimeType': 'application/pdf', 'buffer': d2},
                                              {'name': 'Historia - notatki.pdf', 'mimeType': 'application/pdf', 'buffer': npdf}])
        await page.wait_for_selector('#deckpanel'); await page.fill('#deckcourse', 'Historia'); await page.click('[data-act=deckgo]')
        await page.wait_for_selector('#notespanel [data-act=notesgo]', timeout=60000); await page.wait_for_timeout(300)
        ok('home flow: the notes PDF is not a presentation, the panel opens', await page.evaluate("[VIEW.name, MATS.filter(m => m.course === 'Historia').length, NOTESIMP.mode, notesSpare(NOTESIMP).length]") == ['course', 2, 'one', 2])
        await page.click('[data-act=notesgo]'); await page.wait_for_function("VIEW.name === 'lecture'", timeout=20000); await page.wait_for_timeout(400)
        ok('home flow: one combined entry for Historia', await page.evaluate("LECT.filter(l => l.course === 'Historia').map(l => [l.multi, l.decks.length])") == [[True, 2]])

        # 6. "Osobno do prezentacji" without cleanup keeps the old behaviour
        await page.evaluate("go('home')"); await page.wait_for_timeout(400)
        await page.set_input_files('#deckf', [{'name': 'Osobno - wykład 1.pdf', 'mimeType': 'application/pdf', 'buffer': d1},
                                              {'name': 'Osobno - wykład 2.pdf', 'mimeType': 'application/pdf', 'buffer': d2}])
        await page.wait_for_selector('#deckpanel'); await page.fill('#deckcourse', 'Osobno'); await page.click('[data-act=deckgo]')
        await page.wait_for_function("VIEW.name === 'course' && LECT.filter(l => l.course === 'Osobno').length === 2", timeout=60000); await page.wait_for_timeout(300)
        await page.click('#matpanel [data-act=notesimp]'); await page.set_input_files('#notesf', {'name': 'n.md', 'mimeType': 'text/markdown', 'buffer': NOTES.encode()})
        await page.wait_for_selector('#notespanel [data-act=notesgo]', timeout=20000)
        await page.click('[data-act=notesmode][data-m=each]'); await page.wait_for_timeout(150)
        await page.click('[data-act=notesgo]'); await page.wait_for_function("!NOTESIMP", timeout=20000); await page.wait_for_timeout(300)
        ok('"Osobno": notes in each presentation entry', sorted(await page.evaluate("LECT.filter(l => l.course === 'Osobno').map(l => [l.multi || false, l.study.topics.length])")) == [[False, 1], [False, 2]])

        ok('no request to any model', calls == [], calls)
        ok('no page errors', errs == [], errs)
        await b.close()
    print('%d/%d passed' % (sum(RES), len(RES)))
    if not all(RES): raise SystemExit(1)
asyncio.run(main())
