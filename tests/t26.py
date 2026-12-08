"""v.26: statutes from ISAP, terms for speech recognition from the materials, questions from the study notes with sources,
FSRS repetitions (ts-fsrs) planned around exams from the calendar, Anki export.
Run tests/make_pdfs.py first. Serves the repo at http://localhost:8766. ISAP is mocked here; t26live.py checks the real API.
T26_URL=<address of the page> runs it against another copy, e.g. the live site."""
import asyncio, json, os, re, time
from playwright.async_api import async_playwright
import cspwait  # noqa: F401 (wait_for_function under the CSP)
from rt import roundtrip
HERE = os.path.dirname(os.path.abspath(__file__)); FX = os.path.join(HERE, 'fixtures')
URL = os.environ.get('T26_URL', 'http://localhost:8766/index.html')
RES = []
def ok(n, c, e=''):
    print(('PASS ' if c else 'FAIL ') + n + (' | ' + str(e)[:300] if e != '' else '')); RES.append(bool(c))

LAW = open(os.path.join(FX, 'law.pdf'), 'rb').read()
SEARCH = {'count': 4, 'items': [
    {'ELI': 'DU/2026/184', 'title': 'Ustawa z dnia 23 stycznia 2026 r. o zmianie ustawy - Kodeks pracy', 'type': 'Ustawa', 'inForce': 'IN_FORCE', 'status': 'obowiązujący', 'displayAddress': 'Dz.U. 2026 poz. 184'},
    {'ELI': 'DU/1974/141', 'title': 'Ustawa z dnia 26 czerwca 1974 r. Kodeks pracy.', 'type': 'Ustawa', 'inForce': 'IN_FORCE', 'status': 'akt posiada tekst jednolity', 'displayAddress': 'Dz.U. 1974 nr 24 poz. 141'},
    {'ELI': 'DU/1996/1', 'title': 'Ustawa z dnia 2 lutego 1996 r. o zmianie ustawy - Kodeks pracy oraz o zmianie niektórych ustaw', 'type': 'Ustawa', 'inForce': 'IN_FORCE', 'status': 'akt objęty tekstem jednolitym', 'displayAddress': 'Dz.U. 1996 nr 24 poz. 110'},
    {'ELI': 'DU/2018/1000', 'title': 'Ustawa z dnia 10 maja 2018 r. o ochronie danych osobowych', 'type': 'Ustawa', 'inForce': 'IN_FORCE', 'status': 'akt posiada tekst jednolity', 'displayAddress': 'Dz.U. 2018 poz. 1000'},
]}
DETAILS = {
    'DU/1974/141': {'ELI': 'DU/1974/141', 'title': 'Ustawa z dnia 26 czerwca 1974 r. Kodeks pracy.', 'changeDate': '2026-11-18T10:00:00', 'displayAddress': 'Dz.U. 1974 nr 24 poz. 141',
                    'texts': [{'fileName': 'text.html', 'type': 'H'}, {'fileName': 'D19740141.pdf', 'type': 'O'}, {'fileName': 'D19740141Lj.pdf', 'type': 'U'}], 'references': {}},
    # no unified text: the newest consolidated text (by year, then position) has to be taken
    'DU/2018/1000': {'ELI': 'DU/2018/1000', 'title': 'Ustawa z dnia 10 maja 2018 r. o ochronie danych osobowych', 'changeDate': '2026-11-09T10:00:00',
                     'texts': [{'fileName': 'D20181000.pdf', 'type': 'O'}], 'references': {'Inf. o tekście jednolitym': [{'id': 'DU/2019/1781'}, {'id': 'DU/2025/77'}, {'id': 'DU/2025/5'}, {'id': '../x'}]}},
    'DU/2025/77': {'ELI': 'DU/2025/77', 'displayAddress': 'Dz.U. 2025 poz. 77', 'texts': [{'fileName': 'D20250077L.pdf', 'type': 'T'}, {'fileName': 'D20250077.pdf', 'type': 'O'}]},
}

STUDY_MD = ['## Funkcja policyjna\n> [!DEF] **Dobra policyjne** – życie, zdrowie, mienie {@0}\n\n- wykładowca: pytanie egzaminacyjne {W}\n- próg 0,2‰ {@1} {?}',
            '## Stan po użyciu alkoholu\n- od 0,2‰ do 0,5‰ we krwi {@1}']
REFS = [{'mid': 'Mb', 'key': 'Mb:00001', 'kind': 'book', 'name': 'Podręcznik administracyjny', 'label': 's. 212–213', 'x': 'Dobra policyjne to życie, zdrowie i mienie.'},
        {'mid': 'Ml', 'key': 'Ml:00046', 'kind': 'law', 'name': 'Ustawa o wychowaniu w trzeźwości', 'label': 'art. 46', 'x': 'Art. 46. Stan po użyciu alkoholu zachodzi, gdy zawartość alkoholu w organizmie wynosi od 0,2‰ do 0,5‰.'}]
def lect(id, course, started, study=True, notes='## Notatki\n- dobra policyjne\n- poziomy reglamentacji'):
    L = {'id': id, 'course': course, 'startedAt': started, 'status': 'done', 'notes': notes, 'topic': 'Reglamentacja',
         'transcript': [{'t': 0, 'text': 'Dobra policyjne to życie, zdrowie, mienie.'}]}
    if study: L['study'] = {'v': 1, 'state': 'done', 'topics': [{'title': 'Funkcja policyjna', 'slides': [2], 'win': {'a': 0, 'b': 0}, 'ck': [], 'done': True, 'md': STUDY_MD[0]},
                                                               {'title': 'Alkohol', 'slides': [8], 'win': None, 'ck': [], 'done': True, 'md': STUDY_MD[1]}], 'refs': REFS}
    return L

async def main():
    async with async_playwright() as p:
        # T26_URL=https://suchoklatens.github.io/S-ucham/index.html runs the same checks on the live site (through HTTPS_PROXY if set)
        px = os.environ.get('HTTPS_PROXY') if URL.startswith('https:') else None
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--no-sandbox'], proxy={'server': px} if px else None)
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, service_workers='block', accept_downloads=True, ignore_https_errors=bool(px))
        await ctx.add_init_script("(() => { try { const d = JSON.parse(localStorage.getItem('slucham_debug') || '{}'); if (d.quizLv === undefined){ d.quizLv = 1; localStorage.setItem('slucham_debug', JSON.stringify(d)); } } catch {} })()")  # questions from before v.57: the easy level, so the old mocks pass its checks
        page = await ctx.new_page(); errs = []; csp = []
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.on('console', lambda m: csp.append(m.text) if 'Content Security Policy' in m.text else None)

        # ---------- mocks ----------
        eli_log = []; ELI = {'down': False, 'change': '2026-11-18T10:00:00'}
        async def eli(route):
            u = route.request.url; eli_log.append(u)
            if ELI['down']: return await route.abort('internetdisconnected')
            path = u.split('/eli', 1)[1]
            if path.startswith('/acts/search'): return await route.fulfill(json=SEARCH, headers={'Access-Control-Allow-Origin': '*'})
            if '/text/' in path: return await route.fulfill(body=LAW, content_type='application/pdf', headers={'Access-Control-Allow-Origin': '*'})
            m = re.match(r'^/acts/(DU)/(\d{4})/(\d+)$', path)
            if m:
                d = json.loads(json.dumps(DETAILS.get('/'.join(m.groups()), {})))
                if d.get('ELI') == 'DU/1974/141': d['changeDate'] = ELI['change']
                return await route.fulfill(json=d, headers={'Access-Control-Allow-Origin': '*'})
            return await route.fulfill(status=404, body='')
        await ctx.route('https://api.sejm.gov.pl/**', eli)

        groq = {'prompts': [], 'chat': []}
        QUIZ = {'reply': ''}
        async def g(route):
            u = route.request.url
            if 'transcriptions' in u:
                body = (route.request.post_data_buffer or b'').decode('latin1')
                pr = body.split('name="prompt"')[1].split('\r\n\r\n', 1)[1].split('\r\n--')[0].encode('latin1').decode('utf-8', 'ignore') if 'name="prompt"' in body else ''
                groq['prompts'].append(pr)
                return await route.fulfill(json={'text': 'Reglamentacja działalności gospodarczej i koncesja na wykładzie.'})
            if 'chat' in u:
                j = json.loads(route.request.post_data or '{}'); groq['chat'].append(j)
                sys = j['messages'][0]['content']
                if 'pytania do powtórki' in sys: return await route.fulfill(json={'choices': [{'message': {'content': QUIZ['reply']}}]})
                return await route.fulfill(json={'choices': [{'message': {'content': 'BRAK'}}]})
            return await route.fulfill(json={'data': []})
        await ctx.route('https://api.groq.com/**', g)

        await page.goto(URL)
        await page.evaluate("localStorage.setItem('slucham_cfg', JSON.stringify({sttKey:'gsk_FAKE', keyOk:true, courses:{'Prawo pracy':{}, 'Prawo administracyjne':{hints:'Zimmermann, WSA'}}})); localStorage.setItem('slucham_debug', JSON.stringify({minSeg:2,maxSeg:3,noSkip:true,tpm:100000}))")
        await page.reload(); await page.wait_for_function("!!DB.db")

        # ================= 1. ISAP =================
        lines = await page.evaluate(r"""(() => {
          const it = (s, x, y, h, eol) => ({str:s, transform:[h,0,0,h,x,y], width:s.length*h*0.5, hasEOL:!!eol});
          const a = textLines([it('Art. 18', 50, 700, 12), it('[3a]', 92, 701.5, 8), it('. § 1. Pracodawca jest obowiązany.', 104, 700, 12, true)]).map(l => l.t);
          const b = textLines([it('stosuje się odpowiednio art. 104[3].', 50, 600, 12, true), it('TYTUŁ VI[1]', 50, 580, 12, true)]).map(l => l.t);
          const c = textLines([it('dm', 50, 500, 12), it('3', 66, 504, 8), it(' powietrza', 72, 500, 12, true)]).map(l => l.t);
          return [a, b, c, lawChunks([{text:a[0], page:1}, {text:'Art. 18⁴. Inny przepis.', page:1}]).map(c => c.label), artsIn('zob. art. 18³ᵃ i art. 22¹')];
        })()""")
        ok('ISAP indexes "18[3a]" become superscripts', lines[0] == ['Art. 18³ᵃ. § 1. Pracodawca jest obowiązany.'], lines[0])
        ok('inline "art. 104[3]" and "TYTUŁ VI[1]" too', lines[1] == ['stosuje się odpowiednio art. 104³.', 'TYTUŁ VI¹'], lines[1])
        ok('old superscripts unchanged (dm³)', lines[2] == ['dm³ powietrza'], lines[2])
        ok('articles with letter indexes split and found', lines[3] == ['art. 18³ᵃ', 'art. 18⁴'] and lines[4] == ['18³ᵃ', '22¹'], lines[3:])

        await page.evaluate("go('course','Prawo pracy')"); await page.wait_for_timeout(200)
        ok('"Ustawa z ISAP" next to "Dodaj PDF"', await page.locator('[data-act=isapopen]').count() == 1 and await page.locator('[data-act=matadd]').count() == 1)
        await page.click('[data-act=isapopen]'); await page.fill('#isapq', 'kodeks pracy'); await page.press('#isapq', 'Enter')
        await page.wait_for_selector('[data-act=isapadd]')
        names = await page.locator('.isap-list .mat-name').all_inner_texts()
        ok('search: the code itself first, amending acts hidden', names[:1] == ['Kodeks pracy'] and not any('zmianie' in n for n in names), names)
        ok('search asked only the Dz.U. by title', any('/eli/acts/search?' in u and 'title=kodeks+pracy' in u and 'publisher=DU' in u for u in eli_log), eli_log[-1:])
        await page.click('[data-act=isapadd][data-eli="DU/1974/141"]')
        await page.wait_for_function("MATS.some(m => m.isap)", timeout=30000); await page.wait_for_timeout(300)
        m = await page.evaluate("(() => { const m = MATS.find(x => x.isap); return {name:m.name, kind:m.kind, course:m.course, arts:m.arts, isap:m.isap, meta:matMeta(m)}; })()")
        ok('statute added as a law of the subject', m['name'] == 'Kodeks pracy' and m['kind'] == 'law' and m['course'] == 'Prawo pracy' and m['arts'] >= 5, m)
        ok('unified text (U) taken', any(u.endswith('/eli/acts/DU/1974/141/text/U/D19740141Lj.pdf') for u in eli_log) and m['isap']['what'] == 'tekst ujednolicony', [u for u in eli_log if '/text/' in u])
        ok('row says ISAP and the date', 'ISAP, tekst ujednolicony, pobrano' in await page.inner_text('#matpanel') and await page.locator('[data-act=isapupd]').count() == 1, m['meta'])
        chunks = await page.evaluate("(async () => { const m = MATS.find(x => x.isap); return (await DB.byIndex('mchunks','mid',m.id)).map(c => c.label); })()")
        ok('split into articles like any statute', 'art. 46' in chunks, chunks[:8])
        await page.click('[data-act=isapupd]'); await page.wait_for_timeout(600)
        ok('refresh: same text in ISAP -> nothing changes', 'Masz najnowszy tekst' in await page.inner_text('#toast') and await page.evaluate("MATS.filter(m => m.isap).length") == 1)
        old_id = await page.evaluate("MATS.find(m => m.isap).id")
        ELI['change'] = '2026-12-02T08:00:00'
        await page.click('[data-act=isapupd]')
        await page.wait_for_function("MATS.some(m => m.isap && m.isap.change.startsWith('2026-12-02'))", timeout=30000); await page.wait_for_timeout(300)
        ok('refresh: newer text replaces the old one', await page.evaluate("MATS.filter(m => m.isap).length === 1 && MATS.find(m => m.isap).id !== %s && MATS.find(m => m.isap).name === 'Kodeks pracy'" % json.dumps(old_id)))
        src = await page.evaluate("isapSource('DU/2018/1000').then(s => [s.eli, s.type, s.file, s.what])")
        ok('no unified text: newest consolidated text', src == ['DU/2025/77', 'T', 'D20250077L.pdf', 'tekst jednolity Dz.U. 2025 poz. 77'], src)
        bad = await page.evaluate("Promise.all([isapSource('../../x').catch(e => e.message), Promise.resolve(eliPath('DU/2020/1/../../x')), Promise.resolve(eliShort('Konstytucja Rzeczypospolitej Polskiej z dnia 2 kwietnia 1997 r.')), Promise.resolve(eliShort('Ustawa z dnia 10 maja 2018 r. o ochronie danych osobowych'))])")
        ok('identifiers checked before building the address; short names', bad[0] == 'Zły identyfikator aktu.' and bad[1] is None and bad[2] == 'Konstytucja Rzeczypospolitej Polskiej' and bad[3] == 'Ustawa o ochronie danych osobowych', bad)
        ELI['down'] = True
        await page.click('[data-act=isapopen]'); await page.fill('#isapq', 'kodeks karny'); await page.click('[data-act=isapgo]'); await page.wait_for_selector('.matform .err')
        ok('no internet: clear message', 'Nie udało się połączyć z ISAP' in await page.inner_text('.matform .err'))
        await page.click('[data-act=isapclose]'); ELI['down'] = False

        # ================= 2. terms for speech recognition =================
        await page.evaluate("go('home')"); await page.wait_for_timeout(200)
        no_terms = await page.evaluate("sttTerms('Prawo administracyjne', null)")
        ok('no materials -> no extra terms', no_terms == [], no_terms)
        for f, k in [('slides.pdf', 'slides'), ('book.pdf', 'book')]:
            data = list(open(os.path.join(FX, f), 'rb').read())
            await page.evaluate("async ([d, k]) => { await importMaterial(new Blob([new Uint8Array(d)]), k, k, 'Prawo administracyjne', '', null); }", [data, k])
        terms = await page.evaluate("sttTerms('Prawo administracyjne', null)")
        flat = ' '.join(terms)
        ok('terms from the slides (and the book)', 'koncesja' in terms and 'reglamentacja' in flat and 'wywłaszczenie nieruchomości' in terms and len(terms) >= 10, terms)
        ok('no filler words, no "Koncesja, zezwolenie" pairs', not any(t in terms for t in ['literatura', 'dziękuję', 'wykład', 'koncesja zezwolenie']) and all(len(t) >= 5 for t in terms), terms)
        await page.fill('#course', 'Prawo administracyjne'); await page.dispatch_event('#course', 'change'); await page.wait_for_timeout(300)
        prev = await page.evaluate("(() => { const e = document.getElementById('autoterms'); return [e.hidden, e.textContent]; })()")
        ok('home shows the terms it will add', prev[0] is False and prev[1].startswith('Z materiałów przedmiotu dopiszę też: ') and 'koncesja' in prev[1], prev)
        await page.click('summary'); await page.fill('#hints', 'Zimmermann, WSA')
        await page.click('[data-act=start]'); await page.wait_for_selector('#timer'); await page.wait_for_function("R && R.done >= 1", timeout=30000)
        pr = groq['prompts'][0] if groq['prompts'] else ''
        ok('prompt: typed words first, then terms from the materials', pr.startswith('Wykład: Prawo administracyjne. Terminy: Zimmermann, WSA, ') and 'koncesja' in pr, pr)
        ok('prompt stays within the limit (380 characters)', 0 < len(pr) <= 380, len(pr))
        await page.evaluate("stopRecording()"); await page.wait_for_function("!R", timeout=30000); await page.wait_for_timeout(500)
        head = await page.evaluate("termPrompt({course:'X'}, 'a'.repeat(300), ['koncesja'])")
        ok('long typed words are cut, not the terms broken', len(head) <= 281, len(head))
        talk = await page.evaluate("(async () => termPrompt({course:'Rozmowy'}, '', isTalk({kind:'talk'}) ? [] : ['x']))()")
        ok('conversations get no terms', talk == '', talk)

        # ================= 3. questions from the study notes =================
        now = int(time.time() * 1000)
        await page.evaluate("async ls => { for (const L of ls){ LECT.push(L); await DB.put(L); } sortLect(); }", [lect('Lst', 'Prawo adm', now - 86400000), lect('Lno', 'Prawo adm', now - 3600000, study=False)])
        QUIZ['reply'] = json.dumps({'items': [
            {'q': 'Jakie są dobra policyjne?', 'a': 'Życie, zdrowie i mienie {@0}.', 'src': ['@0']},
            {'q': 'Kiedy zachodzi stan po użyciu alkoholu?', 'a': 'Od 0,2‰ do 0,5‰ alkoholu we krwi.', 'src': ['@1', '@9', '{@0}']},
            {'q': 'Pytanie <b>z HTML</b>\tTab', 'a': 'Odpowiedź\nw dwóch liniach', 'src': []}]})
        await page.evaluate("go('quiz', {kind:'lecture', id:'Lst'})"); await page.wait_for_timeout(200)
        ok('picker shows the lecture as study notes', 'opracowanie do nauki' in await page.inner_text('#qpick'))
        await page.click('[data-act=quizgen]'); await page.wait_for_function("(LECT.find(l => l.id === 'Lst').quiz || {}).items", timeout=20000); await page.wait_for_timeout(200)
        req = groq['chat'][-1]['messages']
        ok('study prompt with markers sent, not the class notes', 'notatki do nauki' in req[0]['content'] and '{@0}' in req[1]['content'] and '{@1}' in req[1]['content'] and 'dobra policyjne\n- poziomy' not in req[1]['content'], req[1]['content'][:200])
        q = await page.evaluate("LECT.find(l => l.id === 'Lst').quiz")
        ok('quiz marked as from the study notes', q['from'] == 'study' and len(q['items']) == 3)
        ok('answers keep their sources, unknown ones dropped', q['items'][0].get('r') == [['Lst', 0]] and q['items'][1].get('r') == [['Lst', 1], ['Lst', 0]] and 'r' not in q['items'][2], [i.get('r') for i in q['items']])
        ok('no markers left in the text', not any('{' in i['a'] or '@' in i['a'] for i in q['items']) and q['items'][0]['a'] == 'Życie, zdrowie i mienie.', [i['a'] for i in q['items']])
        await page.click('.set-card >> nth=0'); await page.wait_for_selector('.qcard')      # v.67: the questions are in the set
        chips = [await c.text_content() for c in await page.locator('.qlist .q-src .src-chip').all()]
        ok('source chips under the answers', chips[:3] == ['s. 212–213', 'art. 46', 's. 212–213'], chips)
        await page.click('.qlist details >> nth=1'); await page.click('.qlist details >> nth=1 >> .src-chip >> nth=0'); await page.wait_for_timeout(200)
        ok('chip opens the passage of the statute', await page.evaluate("!document.getElementById('srcpanel').hidden") and 'od 0,2‰ do 0,5‰' in await page.inner_text('#srcpanel'))
        await page.click('[data-act=srcclose]')
        qmd = await page.evaluate("quizMd({kind:'lecture', id:'Lst'})")
        ok('Word: source under the answer', '*Źródło: Ustawa „Ustawa o wychowaniu w trzeźwości”, art. 46; Podręcznik „Podręcznik administracyjny”, s. 212–213*' in qmd, qmd[:400])
        # a lecture without study notes still uses the class notes
        await page.evaluate("go('quiz', {kind:'lecture', id:'Lno'})"); await page.click('[data-act=quizgen]')
        await page.wait_for_function("(LECT.find(l => l.id === 'Lno').quiz || {}).items", timeout=20000)
        ok('no study notes -> class notes and the old prompt', 'notatek z wykładu' in groq['chat'][-1]['messages'][0]['content'] and await page.evaluate("LECT.find(l => l.id === 'Lno').quiz.from === 'notes' && !LECT.find(l => l.id === 'Lno').quiz.items.some(i => i.r)"))
        # a subject: markers numbered per lecture
        QUIZ['reply'] = json.dumps({'items': [{'q': 'Próg stanu po użyciu?', 'a': 'Od 0,2‰ do 0,5‰.', 'src': ['@1.1']}, {'q': 'Z notatek', 'a': 'Poziomy reglamentacji.', 'src': ['@2.0']}]})
        await page.evaluate("go('quiz', {kind:'course', course:'Prawo adm'})"); await page.click('[data-act=quizgen]')
        await page.wait_for_function("(CFG.courses['Prawo adm'] && CFG.courses['Prawo adm'].quiz || {}).items", timeout=20000)
        u = groq['chat'][-1]['messages'][1]['content']; cq = await page.evaluate("CFG.courses['Prawo adm'].quiz")
        ok('subject: study notes and class notes together, markers per lecture', '{@1.0}' in u and '{@1.1}' in u and 'poziomy reglamentacji' in u and cq['items'][0].get('r') == [['Lst', 1]] and 'r' not in cq['items'][1], [u[:120], cq])

        # ================= 4. FSRS =================
        await page.evaluate("go('quiz', {kind:'lecture', id:'Lst'})"); await page.wait_for_timeout(300)
        await page.click('[data-act=studyon]'); await page.wait_for_timeout(300)
        ok('FSRS loaded from vendor/ts-fsrs under the CSP', await page.evaluate("!!FSRS_LIB && typeof FSRS_LIB.s.next === 'function'") and not csp, csp)
        await page.click('[data-act=flip]'); await page.wait_for_selector('.fc-grade.on')
        btn = await page.locator('.fc-grade.on .btn').all_inner_texts()
        ok('two answers saying in plain words when the question comes back', [x.split('\n')[0] for x in btn] == ['Do powtórki', 'Potrafię'] and btn[0].endswith('na końcu nauki i jutro') and btn[1].endswith('wróci pojutrze'), btn)
        ok('no "Pokaż odpowiedź" button, the card turns over', await page.locator('[data-act=reveal]').count() == 0 and await page.locator('.fc.flipped').count() == 1)
        await page.click('.fc'); ok('tapping again turns it back to the question', await page.locator('.fc.flipped').count() == 0)
        await page.click('.fc'); await page.wait_for_selector('.fc-grade.on')
        wb = await page.evaluate("""(() => { const n = new Date(2026, 11, 6, 10, 0).getTime(), D = 86400000;
          return [whenBack(n + 60000, n), whenBack(n + 10 * 60000, n), whenBack(n + 5 * 3600000, n), whenBack(n + D, n), whenBack(n + 2 * D, n), whenBack(n + 4 * D, n),
                  whenBack(n + 8 * D, n), whenBack(n + 15 * D, n), whenBack(n + 35 * D, n), whenBack(n + 100 * D, n), whenBack(n + 9 * D, n, n + 3 * D)]; })()""")
        ok('times in everyday words', wb == ['zaraz jeszcze raz', 'wróci za 10 min', 'wróci jeszcze dziś', 'wróci jutro', 'wróci pojutrze', 'wróci za 4 dni',
            'wróci za tydzień', 'wróci za 2 tygodnie', 'wróci za miesiąc', 'wróci za 3 miesiące', 'wróci przed zaliczeniem'], wb)
        ok('answer shows its source while learning', await page.locator('.fc-back .src-chip').count() >= 1)
        first_q = await page.inner_text('.fc-front .fc-text')
        await page.click('.fc-grade.on [data-g="3"]'); await page.wait_for_timeout(1100)
        cf = await page.evaluate("[document.querySelectorAll('.confetti i').length, document.querySelector('.confetti') && document.querySelector('.confetti').getAnimations({subtree:true}).length]")
        ok('"Potrafię" shoots confetti upwards', cf[0] >= 50 and cf[1] >= 50, cf)
        await page.wait_for_timeout(2900); ok('confetti cleans up after itself', await page.evaluate("!document.querySelector('.confetti')"))
        ok('next card comes face up with the question, buttons hidden', await page.locator('.fc.flipped').count() == 0 and await page.locator('.fc-grade.on').count() == 0)
        it = await page.evaluate("LECT.find(l => l.id === 'Lst').quiz.items.find(i => i.q === %s)" % json.dumps(first_q))
        day2 = await page.evaluate("dayStart(Date.now() + 2 * 86400000)")
        ok('"Potrafię" on a new card: no minute steps, back in two days from the morning', it['f']['st'] == 2 and it['due'] == day2 and 'box' not in it, [it, day2])
        ok('...so it leaves today\'s list', 'Zostało teraz: 2' in await page.inner_text('.view'), await page.inner_text('.mini-h'))
        await page.click('[data-act=flip]'); q2 = await page.inner_text('.fc-front .fc-text')
        await page.evaluate("(() => { if (VIEW.name === 'review') gradeCard(REVIEW.cur.arg, REVIEW.cur.qi, 4); else gradeCard(VIEW.arg, +document.querySelector('.fc-grade').dataset.q, 4); })()"); await page.wait_for_timeout(200)
        it2 = await page.evaluate("LECT.find(l => l.id === 'Lst').quiz.items.find(i => i.q === %s)" % json.dumps(q2))
        ok('"Łatwe": days later, in review state', it2['f']['st'] == 2 and it2['due'] - now > 3 * 86400000, it2['f'])
        # „Do powtórki”: tomorrow, and once more at the end of this sitting (Fiszkoteka-style round)
        await page.evaluate("(() => { const L = LECT.find(l => l.id === 'Lst'); L.quiz.items.forEach(i => { delete i.f; delete i.due; }); STUDY.again = []; render(); })()")
        qa = await page.inner_text('.fc-front .fc-text')
        await page.click('[data-act=flip]'); await page.click('.fc-grade.on [data-g="1"]'); await page.wait_for_timeout(1100)
        ia = await page.evaluate("LECT.find(l => l.id === 'Lst').quiz.items.find(i => i.q === %s)" % json.dumps(qa))
        bn = await page.evaluate("[...document.querySelectorAll('.back-note')].map(n => n.innerText).join('|')")
        ok('„Do powtórki”: the card drops back with a quiet note', 'Wróci na końcu nauki' in bn and await page.evaluate("!document.querySelector('.confetti')"), bn)
        ok('...and the header stays put (only the card changes)', await page.evaluate("document.querySelector('.view').classList.contains('still')"))
        ok('„Do powtórki”: back tomorrow morning', ia['due'] == await page.evaluate("dayStart(Date.now() + 86400000)"), ia)
        ok('...and not shown again right away', await page.inner_text('.fc-front .fc-text') != qa)
        for _ in range(5):
            if 'Runda na koniec' in await page.inner_text('.view'): break
            await page.click('[data-act=flip]'); await page.click('.fc-grade.on [data-g="3"]'); await page.wait_for_timeout(1100)
        view = await page.inner_text('.view')
        ok('after the rest: a round at the end with the missed question', 'Runda na koniec: jeszcze 1 pytanie' in view and await page.inner_text('.fc-front .fc-text') == qa, view[:300])
        await page.click('[data-act=flip]'); rb = await page.locator('.fc-grade.on .btn').all_inner_texts()
        ok('round buttons say what happens today', rb[0].endswith('jeszcze raz na końcu') and rb[1].endswith('na dziś wystarczy'), rb)
        await page.click('.fc-grade.on [data-g="1"]'); await page.wait_for_timeout(1100)
        ok('not yet: stays in the round', await page.inner_text('.fc-front .fc-text') == qa)
        due_before = await page.evaluate("LECT.find(l => l.id === 'Lst').quiz.items.find(i => i.q === %s).due" % json.dumps(qa))
        await page.click('[data-act=flip]'); await page.click('.fc-grade.on [data-g="3"]'); await page.wait_for_timeout(1100)
        ok('known now: round over, done for today', 'Na dziś wszystko powtórzone' in await page.inner_text('.view'))
        ok('the round does not move the date (still tomorrow)', await page.evaluate("LECT.find(l => l.id === 'Lst').quiz.items.find(i => i.q === %s).due" % json.dumps(qa)) == due_before)
        await page.click('[data-act=studyoff]'); await page.click('[data-act=studyon]')
        # an exam in 5 days caps every interval at the morning of the day before
        ex = time.strftime('%Y-%m-%d', time.localtime(time.time() + 5 * 86400))
        await page.evaluate("CFG.events = [{id:'ex1', date:%s, time:'', text:'Kolokwium z prawa adm', course:'Prawo adm', src:'manual'}]; saveCfg(); render()" % json.dumps(ex))
        ok('exam from the calendar shown on the screen', 'Kolokwium z prawa adm' in await page.inner_text('.view') and 'za 5 dni' in await page.inner_text('.exam-note'))
        cap = await page.evaluate("quizCap({kind:'lecture', id:'Lst'})")
        await page.evaluate("(() => { const q = LECT.find(l => l.id === 'Lst').quiz; q.items.forEach(i => { delete i.f; delete i.due; }); })()"); await page.evaluate("render()")
        for _ in range(3):
            await page.click('[data-act=flip]'); await page.evaluate("(() => { if (VIEW.name === 'review') gradeCard(REVIEW.cur.arg, REVIEW.cur.qi, 4); else gradeCard(VIEW.arg, +document.querySelector('.fc-grade').dataset.q, 4); })()"); await page.wait_for_timeout(150)
        dues = await page.evaluate("LECT.find(l => l.id === 'Lst').quiz.items.map(i => [i.due, i.f.due])")
        ok('no question waits past the exam', cap > 0 and all(d[0] <= cap for d in dues) and any(d[1] > cap for d in dues), [cap, dues])
        exp = await page.evaluate("new Date(%s + 'T06:00:00').getTime() - 86400000" % json.dumps(ex))
        ok('cap = 6:00 the day before the exam', cap == exp, [cap, exp])
        ok('other subjects not affected by that exam', await page.evaluate("quizCap({kind:'course', course:'Prawo pracy'})") == 0)
        await page.evaluate("CFG.events = []; saveCfg()")
        # legacy questions with the old boxes still work
        await page.evaluate("(() => { const q = LECT.find(l => l.id === 'Lno').quiz; q.items.forEach(i => { delete i.f; i.box = 2; i.due = Date.now() - 1000; }); DB.put(LECT.find(l => l.id === 'Lno')); })()")
        await page.evaluate("STUDY.on = false; go('quiz', {kind:'lecture', id:'Lno'})"); await page.click('[data-act=studyon]'); await page.click('[data-act=flip]'); await page.click('.fc-grade.on [data-g="3"]'); await page.wait_for_timeout(1100)
        ok('old box questions move to FSRS on the first grade', await page.evaluate("LECT.find(l => l.id === 'Lno').quiz.items.some(i => i.f && i.box === undefined)"))
        rt = await roundtrip(page)
        ok('backup keeps FSRS state, sources and origin (cleanQuiz)', rt == [], rt)
        bad = await page.evaluate("cleanQuiz({from:'x', items:[{q:'a', a:'b', f:{due:'1'}, r:[['__proto__', 1], ['Lst', -1], ['Lst', 2]]}]})")
        ok('cleanQuiz rejects bad cards and sources', bad == {'items': [{'q': 'a', 'a': 'b', 'r': [['Lst', 2]]}]}, bad)
        # without the FSRS file (first use offline) the old two buttons
        page2 = await ctx.new_page(); await page2.route('**/vendor/ts-fsrs/**', lambda r: r.abort())
        await page2.goto(URL); await page2.wait_for_function("!!DB.db && LECT.length > 0")
        await page2.evaluate("(() => { const L = LECT.find(l => l.id === 'Lst'); L.quiz.items.forEach(i => { delete i.f; delete i.due; }); })(); go('quiz', {kind:'lecture', id:'Lst'})"); await page2.click('[data-act=studyon]'); await page2.click('[data-act=flip]'); await page2.wait_for_selector('.fc-grade.on')
        ok('fallback without FSRS: two buttons, boxes', await page2.locator('.fc-grade .btn').count() == 2)
        await page2.click('.fc-grade [data-g="3"]'); await page2.wait_for_timeout(1100)
        ok('fallback grade saved', await page2.evaluate("LECT.find(l => l.id === 'Lst').quiz.items.some(i => i.box === 1)"))
        await page2.close()

        # ================= 5. Anki =================
        await page.reload(); await page.wait_for_function("!!DB.db && LECT.length > 0")
        await page.evaluate("go('quiz', {kind:'lecture', id:'Lst'})"); await page.wait_for_timeout(200)
        async with page.expect_download() as dl: await page.click('[data-act=quizanki]')
        d = await dl.value; path = await d.path(); txt = open(path, encoding='utf-8').read()
        rows = [l for l in txt.split('\n') if l and not l.startswith('#')]
        ok('Anki file name', d.suggested_filename == 'Anki - Reglamentacja.txt', d.suggested_filename)
        ok('Anki headers: tab, HTML, Basic, deck, tags and id columns', txt.startswith("#separator:tab\n#html:true\n#notetype:Basic\n#deck:słuch'am::Prawo adm\n#tags column:3\n#guid column:4\n"), txt[:200])
        ok('one note per question, four columns', len(rows) == 3 and all(len(r.split('\t')) == 4 for r in rows), rows)
        ok('back has the answer and the source', 'Źródło: Ustawa „Ustawa o wychowaniu w trzeźwości”, art. 46' in rows[1].split('\t')[1])
        ok('HTML escaped, tabs and new lines safe', '&lt;b&gt;z HTML&lt;/b&gt; Tab' in rows[2].split('\t')[0] and 'Odpowiedź<br>w dwóch liniach' in rows[2].split('\t')[1], rows[2])
        tags = rows[0].split('\t')[2]; guids = [r.split('\t')[3] for r in rows]
        ok('tags and stable unique ids', tags.startswith('slucham Prawo_adm wyklad_') and len(set(guids)) == 3 and all(re.match(r'^slucham-[0-9a-z]+$', x) for x in guids), [tags, guids])
        again = await page.evaluate("ankiTxt({kind:'lecture', id:'Lst'})")
        ok('same ids on the next export (Anki updates instead of duplicating)', all(x in again for x in guids))

        ok('no page errors', not errs, errs)
        ok('no CSP violations', not csp, csp)
        await b.close()
    print('%d/%d passed' % (sum(RES), len(RES)))
if __name__ == '__main__':
    asyncio.run(main())
