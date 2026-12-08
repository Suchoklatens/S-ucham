"""v.64–v.65: ready notes from a file, without AI. A .md file in the app's "Do nauki" format ("# " = a presentation, "## " = a topic,
{P7} / {slajd 7} = slide 7 of that presentation) is matched to the subject's presentations (number in the names, then words),
checked by the same finishTopic as "Opracuj do nauki" and saved as the entries' study notes: source chips open the right slide of the
right presentation, flashcards, "Zapytaj" and Word work. No request to any model. Also: "art. 31 ust. 3" is article 31 for the number
check (it was flagged "do sprawdzenia" before). Serves the repo at http://localhost:8766. T64_URL=<address> runs it against another copy."""
import asyncio, io, json, os, time
from pypdf import PdfWriter
from playwright.async_api import async_playwright
import cspwait  # noqa: F401
from rt import roundtrip
URL = os.environ.get('T64_URL', 'http://localhost:8766/index.html')
RES = []
def ok(n, c, e=''):
    print(('PASS ' if c else 'FAIL ') + n + (' | ' + str(e)[:300] if e != '' else '')); RES.append(bool(c))

def deck_html(slides):
    css = "<style>@page{size:1280px 720px;margin:0}body{margin:0}section{width:1280px;height:720px;page-break-after:always;font-family:sans-serif;box-sizing:border-box;padding:70px}h1{font-size:54px;margin:0 0 40px}li{font-size:34px}</style>"
    return '<html><head><meta charset="utf-8">' + css + '</head><body>' + ''.join('<section><h1>%s</h1><ul>%s</ul></section>' % (t, ''.join('<li>%s</li>' % x for x in b)) for t, b in slides) + '</body></html>'
D1 = [('Prawo rzymskie – wykład 1', ['dr Anna Nowak']), ('Źródła prawa rzymskiego', ['ustawa XII tablic', 'edykty pretorskie']),
      ('Ius civile i ius gentium', ['ius civile – prawo obywateli', 'ius gentium – prawo ludów']), ('Kodyfikacja Justyniana', ['Digesta, Instytucje, Kodeks', 'art. 5 ust. 2 ustawy przykładowej'])]
D2 = [('Prawo rzymskie – wykład 2', ['dr Anna Nowak']), ('Osoby w prawie rzymskim', ['zdolność prawna – caput', 'status libertatis, civitatis, familiae']),
      ('Capitis deminutio', ['maxima, media, minima']), ('Niewolnicy', ['servus – rzecz', 'manumissio – wyzwolenie']), ('Patria potestas', ['władza ojcowska', 'ius vitae ac necis'])]

NOTES = """Ten wstęp przed pierwszym nagłówkiem jest pomijany.

# Wykład 2: Osoby
## Status osoby
> [!DEF] **Caput** – zdolność prawna osoby {P2}
- Trzy statusy: libertatis, civitatis, familiae. {slajd 2}
| Rodzaj | Co traci |
|---|---|
| maxima | wolność |
{P3}
- Niewolnik był rzeczą, a manumissio to wyzwolenie. {P4, P2}
- Punkt do slajdu, którego nie ma. {P99}
```
## To nie jest temat, bo stoi w bloku kodu
```
?? Czym jest caput? || Zdolnością prawną. {P2}
## Władza ojcowska
- Patria potestas obejmowała ius vitae ac necis. {P5}

# Wykład 1: Źródła prawa
## Źródła
- Ustawa XII tablic i edykty pretorskie. {P2}
- Ius civile to prawo obywateli, ius gentium – prawo ludów. {slajdy 3, 2}
- Kodyfikacja Justyniana; art. 5 ust. 2 ustawy przykładowej. {P4}
- Liczba spoza slajdu: art. 999 i 12 345 osób. {P4}
"""
def notes_pdf(page_pdf, md):
    w = PdfWriter(clone_from=io.BytesIO(page_pdf)); w.add_attachment('notatki-slucham.md', md.encode()); b = io.BytesIO(); w.write(b); return b.getvalue()

ONE = """## Nowe notatki
- Tylko jeden temat, do slajdu 3. {P3}
"""

async def main():
    async with async_playwright() as p:
        px = os.environ.get('HTTPS_PROXY') if URL.startswith('https:') else None
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'], proxy={'server': px} if px else None)
        mk = await b.new_page()
        await mk.set_content(deck_html(D1)); d1 = await mk.pdf(width='1280px', height='720px')
        await mk.set_content(deck_html(D2)); d2 = await mk.pdf(width='1280px', height='720px')
        await mk.close()
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, service_workers='block', ignore_https_errors=bool(px))
        page = await ctx.new_page(); errs = []; csp = []; calls = []; dialogs = []
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.on('console', lambda m: csp.append(m.text) if 'Content Security Policy' in m.text else None)
        page.on('dialog', lambda d: (dialogs.append(d.message), asyncio.ensure_future(d.accept())))
        async def api(route): calls.append(route.request.url); await route.fulfill(status=500, body='{}')
        await ctx.route('https://api.groq.com/**', api); await ctx.route('https://api.anthropic.com/**', api)
        await page.goto(URL)
        await page.evaluate("localStorage.clear(); localStorage.setItem('slucham_cfg', JSON.stringify({sttKey:'gsk_FAKE', keyOk:true, courses:{}}))")
        await page.evaluate("new Promise(r => { const q = indexedDB.deleteDatabase('slucham'); q.onsuccess = q.onerror = q.onblocked = () => r(); })")
        await page.reload(); await page.wait_for_function('!!DB.db')
        wide = "document.documentElement.scrollWidth <= innerWidth + 1"

        # the number check (finishTopic, also for model-written notes)
        nn = await page.evaluate("""[numberOk('art. 31', numNorm('ART. 31 UST. 3 KONSTYTUCJI')), numberOk('art. 46', numNorm('Art. 46. Stan po użyciu')),
           numberOk('art. 31', numNorm('art. 31a ust. 2')), numberOk('art. 18³', numNorm('art. 18³ᵃ § 1')), numberOk('art. 18³ᵃ', numNorm('Art. 18³ᵃ ust. 1')),
           numberOk('0,2‰', numNorm('od 0,2 ‰ do 0,5 ‰'))]""")
        ok('number check: "art. 31 ust. 3" counts as art. 31, "art. 31a" / "18³ᵃ" still do not', nn == [True, True, False, False, True, True], nn)

        # two presentations, added in the "wrong" order
        await page.set_input_files('#deckf', [{'name': 'Prawo%20rzymskie%20-%20wyk%C5%82ad%202.pptx.pdf', 'mimeType': 'application/pdf', 'buffer': d2},
                                              {'name': 'Prawo rzymskie - wyklad 1.pdf', 'mimeType': 'application/pdf', 'buffer': d1}])
        await page.wait_for_selector('#deckpanel'); await page.fill('#deckcourse', 'Prawo rzymskie'); await page.click('[data-act=deckgo]')
        await page.wait_for_function("VIEW.name === 'course'", timeout=30000); await page.wait_for_timeout(300)
        names = await page.evaluate("MATS.map(m => m.name).sort()")
        ok('".pptx" left out, URL-encoded name (Safari on the iPhone) decoded', names == ['Prawo rzymskie - wyklad 1', 'Prawo rzymskie - wykład 2'], names)
        ok('notes picker has no type filter (the iPhone greys out .md otherwise)', await page.get_attribute('#notesf', 'accept') is None)
        ok('"Wczytaj gotowe notatki" fits in its box (390 px)', await page.evaluate("(() => { const b = document.querySelector('#matpanel [data-act=notesimp]'), p = b.closest('.panel'); return b.scrollWidth <= b.clientWidth + 1 && b.getBoundingClientRect().right <= p.getBoundingClientRect().right; })()"))
        ok('subject screen: "Wczytaj gotowe notatki (bez AI)"', await page.locator('#matpanel [data-act=notesimp]').count() == 1)

        # wrong files first
        await page.click('#matpanel [data-act=notesimp]'); await page.set_input_files('#notesf', {'name': 'zdjecie.png', 'mimeType': 'image/png', 'buffer': b'\x89PNG'})
        await page.wait_for_timeout(300)
        ok('not a text file or PDF: a toast, no panel', 'PDF z notatkami albo plik .md' in await page.inner_text('#toast') and await page.locator('#notespanel').count() == 0)
        await page.click('#matpanel [data-act=notesimp]'); await page.set_input_files('#notesf', {'name': 'puste.md', 'mimeType': 'text/markdown', 'buffer': 'tylko tekst, bez nagłówków'.encode()})
        await page.wait_for_selector('#notespanel')
        ok('file without topics: says how a topic starts, with the format help', '„## Tytuł”' in await page.inner_text('#notespanel') and await page.locator('#notespanel .notes-help').count() == 1)
        await page.click('#notespanel [data-act=notescancel]')
        await page.click('#matpanel [data-act=notesimp]'); await page.set_input_files('#notesf', {'name': 'zwykly.pdf', 'mimeType': 'application/pdf', 'buffer': d1})
        await page.wait_for_selector('#notespanel')
        ok('a PDF without notes inside: explains what PDF can be read', 'nie ma w sobie notatek w formacie aplikacji' in await page.inner_text('#notespanel'))
        await page.click('#notespanel [data-act=notescancel]')

        # the real file
        await page.click('#matpanel [data-act=notesimp]'); await page.set_input_files('#notesf', {'name': 'Notatki%20rzymskie.pdf', 'mimeType': 'application/pdf', 'buffer': notes_pdf(d1, NOTES)})
        await page.wait_for_selector('#notespanel [data-act=notesgo]')
        sec = await page.evaluate("NOTESIMP.sections.map(s => [s.title, s.topics.length, s.slides.join(','), (MATS.find(m => m.id === s.pick) || {}).name])")
        ok('two parts found, the text before "#" and the code block left out', [s[:3] for s in sec] == [['Wykład 2: Osoby', 2, '2,3,4,5,99'], ['Wykład 1: Źródła prawa', 1, '2,3,4']], sec)
        ok('notes read from the .md attached to the PDF', len(sec) == 2 and 'Notatki rzymskie.pdf' in await page.inner_text('#notespanel'))
        ok('each part matched to its presentation by the number in the names', [s[3] for s in sec] == ['Prawo rzymskie - wykład 2', 'Prawo rzymskie - wyklad 1'], sec)
        panel = await page.inner_text('#notespanel')
        ok('panel: warning about the slide the presentation does not have, "nie idą do AI"', 'których ta prezentacja nie ma (ma 5)' in panel and 'nie idą do AI' in panel, panel[:400])
        ok('no horizontal scroll with the panel (390 px)', await page.evaluate(wide))
        other = await page.evaluate("MATS.find(m => /wyklad 1/.test(m.name)).id")
        await page.select_option('#np0', other); await page.wait_for_timeout(150)
        ok('the same presentation twice: a message and "Dodaj" off', 'tę samą prezentację' in await page.inner_text('#notespanel') and not await page.locator('[data-act=notesgo]').is_enabled())
        await page.select_option('#np0', await page.evaluate("MATS.find(m => /wykład 2/.test(m.name)).id")); await page.wait_for_timeout(150)
        ok('two parts: "Jedne notatki" is the default (v.66)', await page.evaluate("NOTESIMP.mode") == 'one')
        await page.click('[data-act=notesmode][data-m=each]'); await page.wait_for_timeout(150)      # this test is about the per-presentation mode
        await page.click('[data-act=notesgo]'); await page.wait_for_function("!NOTESIMP", timeout=20000); await page.wait_for_timeout(300)
        toast = await page.inner_text('#toast')
        ok('added to both entries, nothing sent to a model', calls == [] and 'bez AI do 2 wpisów' in toast, [calls, toast])
        ok('toast: 1 reference to a missing slide, 1 thing to check', '1 odwołanie do nieistniejących slajdów' in toast and 'Do sprawdzenia: 1' in toast, toast)
        st = await page.evaluate("""LECT.map(L => { const m = slidesFor(L); return {t:L.topic, src:L.source, n:L.study.topics.length, state:L.study.state,
             refs:L.study.refs.map(r => r.mid === m.id && r.kind === 'slides' && r.label).join(','), md:studyMd(L)}; })""")
        s2 = next(x for x in st if x['t'].endswith('2')); s1 = next(x for x in st if x['t'].endswith('1'))
        ok('study notes saved as done, sources point at the slides of the right presentation', s2['state'] == 'done' and s2['n'] == 2 and s2['refs'] == 'slajd 2,slajd 3,slajd 4,slajd 5' and s1['refs'] == 'slajd 2,slajd 3,slajd 4', st)
        ok('{slajd 2} and {slajdy 3, 2} work like {P2}', '{P' not in s2['md'] + s1['md'] and '{slajd' not in s2['md'] + s1['md'] and 'ludów. {@1}{@0}' in s1['md'], s1['md'][:200])
        ok('"art. 5 ust. 2" from the slide is fine, "art. 999" / "12 345" flagged', s1['md'].count('{?}') == 1 and 'art. 999 i 12 345 osób. {@2} {?}' in s1['md'], s1['md'])
        ok('no "[!NOW] tylko z materiałów", the point without an existing slide keeps no source', '[!NOW]' not in s2['md'] and 'Punkt do slajdu, którego nie ma.' in s2['md'] and 'którego nie ma. {@' not in s2['md'], s2['md'])

        lid = await page.evaluate("LECT.find(L => L.topic.endsWith('2')).id")
        await page.evaluate("id => go('lecture', id)", lid); await page.wait_for_timeout(1200)
        tools = await page.locator('.ltools .ltool').evaluate_all("bs => bs.map(b => b.dataset.t || b.dataset.act)")
        ok('entry: notes shown with "Zapytaj" and "Powtórka", no "Opracuj"', tools == ['ask', 'quiz', 'slides', 'more'] and await page.locator('#studymd .src-chip').count() >= 5 and await page.locator('[data-act=studyplan]').count() == 0, tools)
        await page.locator('#studymd .src-chip').first.click(); await page.wait_for_timeout(300)
        sp = await page.inner_text('#srcpanel')
        ok('chip "slajd 2" opens slide 2 of that presentation', 'Prawo rzymskie - wykład 2' in sp and 'slajd 2' in sp and 'Osoby w prawie rzymskim' in sp, sp[:200])
        await page.click('[data-act=srcclose]')
        q = await page.evaluate("id => { const s = quizSource({kind:'lecture', id}); return [s.from, Object.keys(s.map).length, /\\{@0\\.0\\}|\\{@\\d+\\}/.test(s.src)]; }", lid)
        ok('flashcards are made from these notes, with the slide sources', q[0] == 'study' and q[1] >= 4 and q[2], q)
        ok('Word / share: the notes, not "(brak notatek)"', 'Caput' in (md := await page.evaluate("id => lectureMd(LECT.find(l => l.id === id))", lid)) and 'brak notatek' not in md, md[:200])
        await page.evaluate("go('home')"); await page.wait_for_timeout(200)
        ok('archive: no "do opracowania" any more', 'do opracowania' not in await page.inner_text('#arch'))

        # from the entry: one part, its own presentation, replaces after asking
        await page.evaluate("id => go('lecture', id)", lid); await page.wait_for_timeout(300)
        await page.click('[data-act=ltool][data-t=more]')
        ok('"Więcej": "Wczytaj gotowe notatki"', await page.locator('.menu [data-act=notesimp]').count() == 1)
        await page.click('.menu [data-act=notesimp]'); await page.set_input_files('#notesf', {'name': 'jeden.md', 'mimeType': 'text/markdown', 'buffer': ONE.encode()})
        await page.wait_for_selector('#notespanel [data-act=notesgo]')
        pick = await page.evaluate("(MATS.find(m => m.id === NOTESIMP.sections[0].pick) || {}).name")
        ok('from an entry: its presentation chosen, warning that it replaces the notes', pick == 'Prawo rzymskie - wykład 2' and 'Zastąpi obecne opracowanie' in await page.inner_text('#notespanel'), pick)
        await page.click('[data-act=notesgo]'); await page.wait_for_function("VIEW.name === 'lecture'"); await page.wait_for_timeout(400)
        ok('asked first, then replaced', any('Zastąpić' in d for d in dialogs) and await page.evaluate("id => LECT.find(l => l.id === id).study.topics.map(t => t.title)", lid) == ['Nowe notatki'])

        # a deck entry without notes: second way in, under "Opracuj do nauki"
        await page.evaluate("go('home')"); await page.wait_for_timeout(200)
        await page.set_input_files('#deckf', {'name': 'Prawo rzymskie - wyklad 3.pdf', 'mimeType': 'application/pdf', 'buffer': d1})
        await page.wait_for_selector('#deckpanel'); await page.fill('#deckcourse', 'Prawo rzymskie'); await page.click('[data-act=deckgo]')
        await page.wait_for_function("VIEW.name === 'lecture'", timeout=20000); await page.wait_for_timeout(300)
        ok('new entry: "Mam gotowe notatki" next to "Opracuj do nauki"', await page.locator('#studybox [data-act=notesimp]').count() == 1)

        rt = await roundtrip(page); ok('archive import keeps the imported notes', rt == [], rt)
        await page.evaluate("async () => { const m = MATS.find(x => /wyklad 1/.test(x.name)); m.name = 'Prawo%20rzymskie%20-%20wyk%C5%82ad%201'; await DB.putIn('materials', m); const L = LECT.find(l => l.id === m.lid); L.topic = m.name; await DB.put(L); }")
        await page.reload(); await page.wait_for_function('!!DB.db'); await page.wait_for_timeout(300)
        ok('after a reload the notes are there', await page.evaluate("LECT.filter(L => L.study && L.study.state === 'done').length") == 2)
        ok('names saved URL-encoded before v.65 repaired at start', await page.evaluate("[MATS.some(m => m.name === 'Prawo rzymskie - wykład 1'), LECT.some(l => l.topic === 'Prawo rzymskie - wykład 1'), !MATS.some(m => /%[0-9A-F]{2}/.test(m.name))]") == [True, True, True])
        ok('still no request to any model', calls == [], calls)
        ok('no page errors', not errs, errs)
        ok('no CSP violations', not csp, csp)
        await b.close()
    print('%d/%d passed' % (sum(RES), len(RES)))

if __name__ == '__main__':
    asyncio.run(main())
