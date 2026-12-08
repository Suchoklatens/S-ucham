"""v.63: notes from presentations alone, without a recording.
Home screen "Notatki z prezentacji, bez nagrania": several PDFs at once into one subject, one archive entry per presentation
(source 'deck') with the slides attached; picture slides asked about once and read one deck after another; "Opracuj do nauki"
with its own instructions (no lecture part, no exam remarks, no dates); flashcards and the subject screen work on these entries;
a presentation already in the subject's materials becomes an entry with "Opracuj". Groq is mocked.
Run tests/make_pdfs.py first. Serves the repo at http://localhost:8766. T63_URL=<address> runs it against another copy."""
import asyncio, base64, io, json, os, re, time
from PIL import Image, ImageDraw, ImageFont
from playwright.async_api import async_playwright
import cspwait  # noqa: F401
from rt import roundtrip
HERE = os.path.dirname(os.path.abspath(__file__)); FX = os.path.join(HERE, 'fixtures')
URL = os.environ.get('T63_URL', 'http://localhost:8766/index.html')
RES = []
def ok(n, c, e=''):
    print(('PASS ' if c else 'FAIL ') + n + (' | ' + str(e)[:300] if e != '' else '')); RES.append(bool(c))
FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'
SLIDES = open(os.path.join(FX, 'slides.pdf'), 'rb').read()

def slide_png(title, body):
    im = Image.new('RGB', (1280, 720), 'white'); d = ImageDraw.Draw(im)
    d.text((80, 70), title, fill='black', font=ImageFont.truetype(FONT, 54))
    for i, line in enumerate(body): d.text((90, 200 + i * 60), line, fill='#222', font=ImageFont.truetype(FONT, 34))
    b = io.BytesIO(); im.save(b, 'PNG'); return base64.b64encode(b.getvalue()).decode()
IMG = [('Wady oświadczenia woli', ['- błąd (art. 84 k.c.)', '- podstęp (art. 86 k.c.)']),
       ('Podstęp', ['- działanie umyślne', '- błąd nie musi być istotny']),
       ('Groźba', ['- bezprawna i poważna', '- obawa po stronie składającego'])]
def deck_html(img_slides):
    css = "<style>@page{size:1280px 720px;margin:0}body{margin:0}section{width:1280px;height:720px;page-break-after:always}img{display:block;width:1280px;height:720px}</style>"
    return '<html><head><meta charset="utf-8">' + css + '</head><body>' + ''.join('<section><img src="data:image/png;base64,%s"></section>' % slide_png(t, b) for t, b in img_slides) + '</body></html>'

STUDY_REPLY = '## {t}\n> [!DEF] **Koncesja** – zgoda na działalność o szczególnym znaczeniu {{P{n}}}\n- punkt ze slajdu {{P{n}}}\n- od wykładowcy {{W}}\n?? Czym jest koncesja? || Zgodą na działalność {{P{n}}}\n@termin 2026-12-20 | kolokwium'

async def main():
    async with async_playwright() as p:
        px = os.environ.get('HTTPS_PROXY') if URL.startswith('https:') else None
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'], proxy={'server': px} if px else None)
        mk = await b.new_page()
        await mk.set_content(deck_html(IMG)); pics = await mk.pdf(width='1280px', height='720px', print_background=True)
        await mk.set_content(deck_html(IMG[:2])); pics2 = await mk.pdf(width='1280px', height='720px', print_background=True)
        await mk.close()

        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, service_workers='block', ignore_https_errors=bool(px))
        page = await ctx.new_page(); errs = []; csp = []
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.on('console', lambda m: csp.append(m.text) if 'Content Security Policy' in m.text else None)
        page.on('dialog', lambda d: asyncio.ensure_future(d.accept()))
        G = {'study': [], 'ocr': [], 'other': [], 'hold': False}
        async def g(route):
            j = json.loads(route.request.post_data or '{}'); msgs = j.get('messages') or [{}, {}]; sys = msgs[0].get('content', ''); u = msgs[1].get('content', '')
            if isinstance(u, list):
                text = u[0]['text']; n = int(re.search(r'Slajd (\d+)', text).group(1)); G['ocr'].append(n)
                while G['hold']: await asyncio.sleep(0.1)
                t, body = IMG[n - 1] if 0 < n <= len(IMG) else ('Pusty', [])
                return await route.fulfill(json={'choices': [{'message': {'content': t + '\n' + '\n'.join(body)}}], 'usage': {'total_tokens': 1200}})
            if 'notatkę do nauki' in sys:
                G['study'].append({'sys': sys, 'user': u})
                m = re.search(r'\[P(\d+)\]', u); n = m.group(1) if m else '1'
                t = re.search(r'Temat: (.+)', u).group(1)
                return await route.fulfill(json={'choices': [{'message': {'content': STUDY_REPLY.format(t=t, n=n)}}]})
            G['other'].append(sys[:80])
            return await route.fulfill(json={'choices': [{'message': {'content': '{"topics":[]}'}}]})
        await ctx.route('https://api.groq.com/**', g)
        await page.goto(URL)
        await page.evaluate("localStorage.clear(); localStorage.setItem('slucham_cfg', JSON.stringify({sttKey:'gsk_FAKE', keyOk:true, courses:{'Prawo cywilne':{}}})); localStorage.setItem('slucham_debug', JSON.stringify({tpm:100000}))")
        await page.evaluate("new Promise(r => { const q = indexedDB.deleteDatabase('slucham'); q.onsuccess = q.onerror = q.onblocked = () => r(); })")
        await page.reload(); await page.wait_for_function('!!DB.db')
        wide = "document.documentElement.scrollWidth <= innerWidth + 1"

        # ================= 1. home screen =================
        ok('home: "Notatki z prezentacji, bez nagrania" under the dictaphone import', await page.locator('[data-act=deckpick]').count() == 1 and 'bez nagrania' in await page.inner_text('[data-act=deckpick]'))
        await page.click('[data-act=mode][data-m=talk]'); await page.wait_for_timeout(200)
        ok('not in the conversation mode', await page.locator('[data-act=deckpick]').count() == 0)
        await page.click('[data-act=mode][data-m=lecture]'); await page.wait_for_timeout(200)
        await page.fill('#course', 'Prawo administracyjne')
        await page.set_input_files('#deckf', [{'name': 'Wykład_7 reglamentacja.pdf', 'mimeType': 'application/pdf', 'buffer': SLIDES},
                                              {'name': 'Wykład 8.pdf', 'mimeType': 'application/pdf', 'buffer': SLIDES},
                                              {'name': 'notatki.txt', 'mimeType': 'text/plain', 'buffer': b'abc'}])
        await page.wait_for_selector('#deckpanel')
        names = await page.locator('#deckpanel .mat-name').all_inner_texts()
        ok('panel lists the two PDFs (the .txt left out), names without ".pdf" and "_"', names == ['Wykład 7 reglamentacja', 'Wykład 8'], names)
        ok('subject typed on the home screen carried over', await page.input_value('#deckcourse') == 'Prawo administracyjne')
        ok('no horizontal scroll with the panel (390 px)', await page.evaluate(wide))
        await page.click('[data-act=deckdrop][data-i="1"]'); await page.wait_for_timeout(100)
        ok('a file can be taken off the list', await page.locator('#deckpanel .mat').count() == 1)
        await page.set_input_files('#deckf', {'name': 'Wykład 8.pdf', 'mimeType': 'application/pdf', 'buffer': SLIDES}); await page.wait_for_timeout(200)
        ok('"Dodaj kolejne" adds to the list', await page.locator('#deckpanel .mat').count() == 2)
        await page.fill('#deckcourse', ''); await page.click('[data-act=deckgo]'); await page.wait_for_timeout(200)
        ok('without a subject: a clear message, nothing added', 'Wpisz przedmiot' in await page.inner_text('#deckmsg') and await page.evaluate("LECT.length") == 0)
        await page.fill('#deckcourse', 'Prawo administracyjne'); await page.click('[data-act=deckgo]')
        await page.wait_for_function("VIEW.name === 'course'", timeout=30000); await page.wait_for_timeout(300)
        st = await page.evaluate("""(() => LECT.map(L => ({topic:L.topic, course:L.course, source:L.source, status:L.status, tr:L.transcript.length, dur:L.durationSec,
             deck:(MATS.find(m => m.lid === L.id) || {}).name || ''})))()""")
        ok('two entries, source "deck", each with its own presentation attached', len(st) == 2 and all(x['source'] == 'deck' and x['course'] == 'Prawo administracyjne' and x['status'] == 'done' and x['tr'] == 0 and x['dur'] == 0 and x['deck'] == x['topic'] for x in st), st)
        ok('subject created', await page.evaluate("Object.hasOwn(CFG.courses, 'Prawo administracyjne')"))
        txt = await page.inner_text('#app') if await page.locator('#app').count() else await page.inner_text('body')
        ok('subject screen: "2 prezentacje bez nagrania", list "Prezentacje", both "do opracowania"', '2 prezentacje bez nagrania' in txt and 'Prezentacje' in txt and txt.count('do opracowania') == 2, txt[:400])
        ok('"Powtórka" open already (flashcards straight from the slides), "Skrypt" not yet', await page.locator('[data-act=quiz][data-kind=course]').is_enabled() and not await page.locator('[data-act=script]').is_enabled())
        opts = await page.evaluate("quizOptions({kind:'course', course:'Prawo administracyjne'}).map(o => o.g + ':' + o.name)")
        ok('flashcard sources: both presentations under "Prezentacje"', sorted(opts) == ['slides:Wykład 7 reglamentacja', 'slides:Wykład 8'], opts)

        await page.evaluate("go('home')"); await page.wait_for_timeout(200)
        arch = await page.inner_text('#arch')
        ok('archive: entries marked "prezentacja" and "do opracowania"', arch.count('prezentacja') >= 2 and arch.count('do opracowania') == 2, arch[:300])

        # ================= 2. the entry and "Opracuj do nauki" =================
        lid = await page.evaluate("LECT.find(L => L.topic === 'Wykład 8').id")
        await page.evaluate("id => go('lecture', id)", lid); await page.wait_for_timeout(300)
        body = await page.inner_text('body')
        ok('meta "z prezentacji, bez nagrania"; no transcript box, no editor, no "Napisz od nowa"', 'z prezentacji, bez nagrania' in body and await page.locator('#trbox').count() == 0 and await page.locator('[data-act=edit]').count() == 0 and await page.locator('[data-act=redo]').count() == 0)
        tools = await page.locator('.ltools .ltool').evaluate_all("bs => bs.map(b => b.dataset.t || b.dataset.act)")
        ok('tools: Slajdy (✓) and Więcej only before the notes', tools == ['slides', 'more'] and '✓' in await page.inner_text('[data-act=ltool][data-t=slides]'), tools)
        ok('"Opracuj do nauki" with a hint to add the textbook / statute', await page.locator('#studybox [data-act=studyplan]').count() == 1 and await page.locator('#studybox [data-act=course]').count() == 1 and 'Bez podręcznika i ustawy' in await page.inner_text('#studybox'))
        ok('placeholder points at "Opracuj do nauki"', 'Notatki powstaną po' in body)
        await page.click('#studybox [data-act=studyplan]'); await page.wait_for_selector('#studybox [data-act=studygo]', timeout=20000)
        plan = await page.inner_text('#studybox')
        ok('plan: topics from the slides, nothing "nie omówiono" / "na zajęciach"', 'ze slajdów' in plan and 'nie omówiono' not in plan and 'na zajęciach' not in plan and 'Funkcja policyjna' in plan, plan[:300])
        await page.click('#studybox [data-act=studygo]')
        await page.wait_for_function("id => (LECT.find(l => l.id === id).study || {}).state === 'done'", arg=lid, timeout=60000); await page.wait_for_timeout(300)
        s0 = G['study'][0] if G['study'] else {'sys': '', 'user': ''}
        ok('own instructions: no recording, no lecturer, no exam remarks, no dates', 'Nagrania wykładu nie ma' in s0['sys'] and '[!WYK]' not in s0['sys'] and '[!EGZ]' not in s0['sys'] and '@termin' not in s0['sys'], s0['sys'][:200])
        ok('request: slides and the subject, no lecture part, no lecture date', '[P' in s0['user'] and 'Prezentacja: Wykład 8' in s0['user'] and 'WYKŁAD [W]' not in s0['user'] and 'Data wykładu' not in s0['user'], s0['user'][:300])
        ok('every topic one request (all went through the deck instructions)', len(G['study']) >= 3 and all('Nagrania wykładu nie ma' in x['sys'] for x in G['study']), len(G['study']))
        S = await page.evaluate("id => { const L = LECT.find(l => l.id === id); return {md:studyMd(L), ev:(L.events || []).length, n:L.study.topics.length, refs:L.study.refs.map(r => r.kind)}; }", lid)
        ok('no "Opracowanie tylko z materiałów" on every topic, no event from a "@termin" line', '[!NOW]' not in S['md'] and S['ev'] == 0 and '@termin' not in S['md'], S['md'][:200])
        ok('sources are slides', S['refs'] and set(S['refs']) == {'slides'}, S['refs'])
        body = await page.inner_text('body')
        ok('notes shown, no "Do nauki / Z zajęć" tabs, legend without the recording', await page.locator('#studymd .src-chip').count() > 0 and await page.locator('.study-tabs').count() == 0 and 'slajd. Stuknij' in body, body[body.find('Przy każdym'):][:120])
        tools = await page.locator('.ltools .ltool').evaluate_all("bs => bs.map(b => b.dataset.t || b.dataset.act)")
        ok('after the notes: "Zapytaj" and "Powtórka" too', tools == ['ask', 'quiz', 'slides', 'more'], tools)
        q = await page.evaluate("id => { const s = quizSource({kind:'lecture', id}); return [s.from, s.src.length > 50]; }", lid)
        ok('flashcards of this entry are made from its study notes', q == ['study', True], q)
        md = await page.evaluate("id => lectureMd(LECT.find(l => l.id === id))", lid)
        ok('Word/share: "na podstawie prezentacji i materiałów, bez nagrania"', 'bez nagrania wykładu' in md and '## ' in md, md[:200])
        await page.evaluate("go('course','Prawo administracyjne')"); await page.wait_for_timeout(200)
        ok('subject: "Skrypt" now open, one entry still "do opracowania"', await page.locator('[data-act=script]').is_enabled() and (await page.inner_text('body')).count('do opracowania') == 1)
        ok('subject script includes the study notes', 'Koncesja' in await page.evaluate("scriptMd('Prawo administracyjne')"))

        # ================= 3. picture slides: asked once, read one deck after another =================
        await page.evaluate("go('home')"); await page.wait_for_timeout(200)
        G['hold'] = True
        await page.set_input_files('#deckf', [{'name': 'cywilne obrazy.pdf', 'mimeType': 'application/pdf', 'buffer': pics},
                                              {'name': 'cywilne obrazy 2.pdf', 'mimeType': 'application/pdf', 'buffer': pics2},
                                              {'name': 'cywilne tekst.pdf', 'mimeType': 'application/pdf', 'buffer': SLIDES}])
        await page.wait_for_selector('#deckpanel'); await page.fill('#deckcourse', 'Prawo cywilne'); await page.click('[data-act=deckgo]')
        await page.wait_for_selector('#deckask', timeout=30000)
        ask = await page.inner_text('#deckask')
        ok('picture decks: one question with the estimate (5 slides in 2 decks)', '2 prezentacje mają' in ask and '5 slajdów' in ask and 'Szacunek' in ask and await page.evaluate("LECT.length") == 2, ask[:200])
        ok('nothing read from pictures before the answer', G['ocr'] == [])
        await page.click('[data-act=deckocr]')
        await page.wait_for_function("VIEW.name === 'course' && VIEW.arg === 'Prawo cywilne'", timeout=30000); await page.wait_for_timeout(500)
        oc = await page.evaluate("MATS.filter(m => m.ocr).map(m => [m.name, m.ocr.state, !!LECT.find(L => L.id === m.ocr.lid && L.source === 'deck')])")
        ok('three entries; the first picture deck being read, the second waiting in the queue', await page.evaluate("LECT.filter(L => L.course === 'Prawo cywilne').length") == 3 and sorted(oc) == [['cywilne obrazy', 'run', True], ['cywilne obrazy 2', 'queue', True]], oc)
        pid = await page.evaluate("LECT.find(L => L.topic === 'cywilne obrazy 2').id")
        await page.evaluate("id => go('lecture', id)", pid); await page.wait_for_timeout(200)
        ok('entry waiting for its slides: says so instead of "Opracuj"', 'Najpierw odczytuję tekst ze slajdów' in await page.inner_text('#studybox') and await page.locator('[data-act=studyplan]').count() == 0)
        await page.click('[data-act=ltool][data-t=slides]')
        ok('queue shown under "Slajdy"', 'Czeka na odczyt' in await page.inner_text('#matpanel'))
        G['hold'] = False
        await page.wait_for_function("!MATS.some(m => m.ocr)", timeout=60000); await page.wait_for_timeout(500)
        att = await page.evaluate("LECT.filter(L => L.course === 'Prawo cywilne').map(L => [L.topic, !!slidesFor(L)])")
        ok('both decks read in turn (3 + 2 slides) and attached to their entries', sorted(G['ocr']) == [1, 1, 2, 2, 3] and all(x[1] for x in att), [G['ocr'], att])
        await page.evaluate("id => go('lecture', id)", pid); await page.wait_for_timeout(200)
        ok('then "Opracuj do nauki" is there', await page.locator('#studybox [data-act=studyplan]').count() == 1)

        # "Dodaj bez nich"
        await page.evaluate("go('home')"); await page.wait_for_timeout(200)
        await page.set_input_files('#deckf', [{'name': 'same obrazy.pdf', 'mimeType': 'application/pdf', 'buffer': pics2}, {'name': 'karne.pdf', 'mimeType': 'application/pdf', 'buffer': SLIDES}])
        await page.wait_for_selector('#deckpanel'); await page.fill('#deckcourse', 'Prawo karne'); await page.click('[data-act=deckgo]')
        await page.wait_for_selector('[data-act=decknopic]', timeout=30000); n0 = len(G['ocr'])
        await page.click('[data-act=decknopic]'); await page.wait_for_function("VIEW.name === 'lecture'", timeout=30000); await page.wait_for_timeout(300)
        ok('"Dodaj bez nich": only the text deck added, nothing read, opened at once (one entry)', await page.evaluate("LECT.filter(L => L.course === 'Prawo karne').map(L => L.topic)") == ['karne'] and len(G['ocr']) == n0 and 'Pominięte: 1' in await page.inner_text('#toast'))

        # ================= 4. a presentation already in the subject's materials =================
        await page.evaluate("go('course','Prawo karne')"); await page.wait_for_timeout(200)
        await page.click('#matpanel [data-act=matadd]'); await page.set_input_files('#matf', {'name': 'prezentacja wolna.pdf', 'mimeType': 'application/pdf', 'buffer': SLIDES})
        await page.wait_for_selector('[data-act=matgo]'); await page.click('[data-act=matkind][data-k=slides]'); await page.click('[data-act=matgo]')
        await page.wait_for_selector('[data-act=deckfree]', timeout=20000)
        ok('free presentation on the subject screen: "Opracuj" and a short explanation', 'osobny wpis' in await page.inner_text('#matpanel'))
        await page.click('[data-act=deckfree]'); await page.wait_for_function("VIEW.name === 'lecture'"); await page.wait_for_timeout(300)
        fl = await page.evaluate("(() => { const L = LECT.find(l => l.id === VIEW.arg); const m = slidesFor(L); return [L.source, L.topic, m && m.name]; })()")
        ok('"Opracuj" makes an entry of its own with that presentation', fl == ['deck', 'prezentacja wolna', 'prezentacja wolna'], fl)
        ok('and offers "Opracuj do nauki"', await page.locator('#studybox [data-act=studyplan]').count() == 1)
        await page.click('[data-act=ltool][data-t=more]'); await page.click('[data-act=del]'); await page.wait_for_function("VIEW.name === 'home'"); await page.wait_for_timeout(200)
        ok('deleting the entry gives the presentation back to the subject', await page.evaluate("(MATS.find(m => m.name === 'prezentacja wolna') || {}).lid") == '')

        # ================= 5. recorded lectures unchanged, backup =================
        now = int(time.time() * 1000)
        await page.evaluate("async L => { LECT.push(L); await DB.put(L); sortLect(); }", {'id': 'Lrec', 'course': 'Prawo karne', 'topic': 'Wykład nagrany', 'startedAt': now - 3600000, 'durationSec': 3000, 'status': 'done', 'notes': '## Wady\n- podstęp', 'transcript': [{'t': 0, 'text': 'Podstęp to wywołanie błędu.'}]})
        await page.evaluate("go('lecture','Lrec')"); await page.wait_for_timeout(200)
        ok('recorded lecture: transcript box, editor and "Zapytaj" as before', await page.locator('#trbox').count() == 1 and await page.locator('[data-act=edit]').count() == 1 and await page.locator('[data-act=ltool][data-t=ask]').count() == 1 and 'bez nagrania' not in await page.inner_text('.doc-meta'))
        rt = await roundtrip(page); ok('archive import keeps the new entries (source "deck")', rt == [], rt)
        back = await page.evaluate("cleanLecture(JSON.parse(JSON.stringify(LECT.find(L => L.source === 'deck')))).source")
        ok('source "deck" survives the copy', back == 'deck', back)
        await page.reload(); await page.wait_for_function('!!DB.db'); await page.wait_for_timeout(300)
        ok('after a reload the entries are still "deck"', await page.evaluate("LECT.filter(L => L.source === 'deck').length") == 6)
        # measured after the screen's slide-in animation (it shifts the page for a moment)
        await page.evaluate("go('home')"); await page.wait_for_timeout(1200)
        ok('no horizontal scroll: home with several subjects', await page.evaluate(wide))
        await page.evaluate("id => go('lecture', id)", lid); await page.wait_for_timeout(1200)
        ok('no horizontal scroll: entry with study notes', await page.evaluate(wide))
        await page.evaluate("id => go('lecture', id)", pid); await page.wait_for_timeout(1200)
        ok('no horizontal scroll: entry with the plan', await page.evaluate(wide))
        if os.environ.get('T63_SHOTS'):
            for theme in ['light', 'dark']:
                await page.emulate_media(color_scheme=theme)
                await page.evaluate("go('home')"); await page.wait_for_timeout(200)
                await page.set_input_files('#deckf', [{'name': 'Wykład 9.pdf', 'mimeType': 'application/pdf', 'buffer': SLIDES}, {'name': 'Wykład 10.pdf', 'mimeType': 'application/pdf', 'buffer': SLIDES}])
                await page.wait_for_selector('#deckpanel'); await page.fill('#deckcourse', 'Prawo administracyjne'); await page.wait_for_timeout(300)
                await page.screenshot(path='/tmp/t63_home_%s.png' % theme, full_page=True)
                await page.click('[data-act=deckcancel]')
                await page.evaluate("id => go('lecture', id)", lid); await page.wait_for_timeout(300); await page.screenshot(path='/tmp/t63_entry_%s.png' % theme)
                await page.evaluate("id => go('lecture', id)", pid); await page.wait_for_timeout(300); await page.screenshot(path='/tmp/t63_plan_%s.png' % theme)
                await page.evaluate("go('course','Prawo administracyjne')"); await page.wait_for_timeout(300); await page.screenshot(path='/tmp/t63_course_%s.png' % theme, full_page=True)

        ok('no page errors', not errs, errs)
        ok('no CSP violations', not csp, csp)
        await b.close()
    print('%d/%d passed' % (sum(RES), len(RES)))

if __name__ == '__main__':
    asyncio.run(main())
