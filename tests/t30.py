"""v.30: fixes from the project review (claude/przeglad-projektu-2026-12-03.md).
A: new questions keep the progress, search in the study notes, slides freed with a deleted lecture, vendor cache, storage warnings,
   full backup (ZIP), retired model -> backup model.  B: lecture toolbar, review of the day, editing the study notes, "ask" with sources.
C: tables, archive rows, collapsed panels.  Run tests/make_pdfs.py first; serves the repo at http://localhost:8766.
T30_URL=<address> runs it against another copy, e.g. the live site (through HTTPS_PROXY if set)."""
import asyncio, io, json, os, time, zipfile
from playwright.async_api import async_playwright
import cspwait  # noqa: F401
from rt import roundtrip
from t26 import lect, REFS
HERE = os.path.dirname(os.path.abspath(__file__)); FX = os.path.join(HERE, 'fixtures')
URL = os.environ.get('T30_URL', 'http://localhost:8766/index.html')
RES = []
def ok(n, c, e=''):
    print(('PASS ' if c else 'FAIL ') + n + (' | ' + str(e)[:300] if e != '' else '')); RES.append(bool(c))
JPG = open(os.path.join(HERE, 'slide.jpg'), 'rb').read()
NOW = int(time.time() * 1000)

def base_lects():
    A = lect('Lst', 'Prawo adm', NOW - 86400000)
    A['notes'] = '⟦t:0-0⟧\n## Notatki\n- dobra policyjne\n- poziomy reglamentacji\n\n⟦t:1-1⟧\n## Koncesje\n- koncesja i zezwolenie'
    A['transcript'] = [{'t': 0, 'text': 'Dobra policyjne to życie, zdrowie, mienie.'}, {'t': 40, 'text': 'Koncesja dotyczy działalności o szczególnym znaczeniu.'}]
    A['study']['topics'][0]['md'] = '## Funkcja policyjna\n⟦t:0-0⟧\n> [!DEF] **Dobra policyjne** – życie, zdrowie, mienie {@0}\n\n- wykładowca: pytanie egzaminacyjne {W}\n- próg 0,2‰ {@1} {?}\n\n| Stan | Krew |\n|---|---|\n| nietrzeźwość | powyżej 0,5‰ |'
    B = lect('Lno', 'Prawo adm', NOW - 3600000, study=False, notes='## Wstęp\n- mobbing w miejscu pracy')
    return [A, B]

async def main():
    async with async_playwright() as p:
        px = os.environ.get('HTTPS_PROXY') if URL.startswith('https:') else None
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--no-sandbox'], proxy={'server': px} if px else None)
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, service_workers='block', accept_downloads=True, ignore_https_errors=bool(px))
        await ctx.add_init_script("(() => { try { const d = JSON.parse(localStorage.getItem('slucham_debug') || '{}'); if (d.quizLv === undefined){ d.quizLv = 1; localStorage.setItem('slucham_debug', JSON.stringify(d)); } } catch {} })()")  # questions from before v.57: the easy level, so the old mocks pass its checks
        page = await ctx.new_page(); errs = []; csp = []
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.on('console', lambda m: csp.append(m.text) if 'Content Security Policy' in m.text else None)
        page.on('dialog', lambda d: asyncio.ensure_future(d.accept()))

        G = {'chat': [], 'reply': '', 'fail': None}
        async def g(route):
            u = route.request.url
            if 'chat' in u:
                j = json.loads(route.request.post_data or '{}'); G['chat'].append(j)
                if G['fail'] and G['fail'](j): return await route.fulfill(**G['fail'](j))
                return await route.fulfill(json={'choices': [{'message': {'content': G['reply']}}]})
            return await route.fulfill(json={'text': 'tekst', 'data': []})
        await ctx.route('https://api.groq.com/**', g)

        async def fresh(pg, lects=True):
            await pg.goto(URL)
            await pg.evaluate("localStorage.clear(); localStorage.setItem('slucham_cfg', JSON.stringify({sttKey:'gsk_FAKE', keyOk:true})); localStorage.setItem('slucham_debug', JSON.stringify({tpm:100000}))")
            await pg.evaluate("new Promise(r => { const q = indexedDB.deleteDatabase('slucham'); q.onsuccess = q.onerror = q.onblocked = () => r(); })")
            await pg.reload(); await pg.wait_for_function('!!DB.db')
            if lects:
                await pg.evaluate("async ls => { for (const L of ls){ LECT.push(L); await DB.put(L); } sortLect(); go('home'); }", base_lects())
        await fresh(page)

        # ================= B1. lecture toolbar =================
        await page.evaluate("go('lecture','Lst')"); await page.wait_for_timeout(300)
        tools = await page.locator('.ltools .ltool').all_inner_texts()
        ok('toolbar: ask, review, slides, transcript, more', [t.split('\n')[0] for t in tools] == ['Zapytaj', 'Powtórka', 'Slajdy', 'Transkrypcja', 'Więcej'], tools)
        top = await page.evaluate("document.querySelector('.paper .doc-title').getBoundingClientRect().top")
        ok('notes start on the first screen', top < 260, top)
        ok('panels closed at first', await page.locator('.lt-panel:not([hidden])').count() == 0)
        await page.click('[data-act=ltool][data-t=ask]'); await page.fill('#askq', 'pytanie w trakcie')
        await page.click('[data-act=ltool][data-t=more]')
        menu = await page.locator('.lt-panel[data-t=more] .menu-item').all_inner_texts()
        ok('menu: study again, write again, delete', menu == ['Opracuj do nauki od nowa', 'Napisz notatki od nowa', 'Usuń wykład'], menu)
        await page.click('[data-act=ltool][data-t=ask]')
        ok('switching panels keeps the typed question (no re-render)', await page.input_value('#askq') == 'pytanie w trakcie' and await page.locator('.lt-panel:not([hidden])').count() == 1)
        await page.click('[data-act=ltool][data-t=tr]'); await page.wait_for_timeout(700)
        ok('"Transkrypcja" opens the transcript and scrolls to it', await page.evaluate("document.getElementById('trbox').open && document.getElementById('trbox').getBoundingClientRect().top < innerHeight"))
        await page.evaluate("go('lecture','Lno')"); await page.click('[data-act=ltool][data-t=more]')
        ok('no materials: the hint sits in the menu, not above the notes', 'Dodaj materiały do notatek' in await page.inner_text('.lt-panel[data-t=more]') and await page.locator('.study-box').count() == 0)

        # ================= B4. ask from the study notes =================
        await page.evaluate("go('lecture','Lst')"); await page.click('[data-act=ltool][data-t=ask]')
        G['reply'] = 'Dobra policyjne to życie, zdrowie i mienie {@0}. Próg wynosi 0,2‰ {@1} {@7}.'
        await page.fill('#askq', 'Co to są dobra policyjne?'); await page.press('#askq', 'Enter'); await page.wait_for_selector('#askout .src-chip')
        m = G['chat'][-1]['messages']
        ok('ask: study prompt and the study notes with markers', 'notatki do nauki' in m[0]['content'] and '{@0}' in m[1]['content'] and 'Notatka do nauki' in m[1]['content'])
        chips = [await c.text_content() for c in await page.locator('#askout .src-chip').all()]
        ok('ask: sources as buttons, unknown marker dropped', chips == ['s. 212–213', 'art. 46'] and '{' not in await page.inner_text('#askout'), [chips, await page.inner_text('#askout')])
        await page.click('#askout .src-chip >> nth=1'); await page.wait_for_timeout(200)
        ok('ask: button opens the passage', 'od 0,2‰ do 0,5‰' in await page.inner_text('#srcpanel')); await page.click('[data-act=srcclose]')
        await page.evaluate("go('lecture','Lno')"); await page.click('[data-act=ltool][data-t=ask]'); G['reply'] = 'W notatkach tego nie ma.'
        await page.fill('#askq', 'Coś?'); await page.click('[data-act=ask]'); await page.wait_for_function("document.getElementById('askout').textContent.includes('nie ma')")
        ok('ask without study notes: the old prompt', 'jego notatek z wykładów' in G['chat'][-1]['messages'][0]['content'])

        # ================= A1. new questions keep the progress =================
        await page.evaluate("""(async () => { const L = LECT.find(l => l.id === 'Lst');
          L.quiz = {at:1, from:'study', items:[{q:'Stare, już powtarzane?', a:'Tak.', due:Date.now() + 5 * 86400000, f:{due:Date.now() + 5 * 86400000, s:8, d:2, sd:8, r:3, l:0, ls:0, st:2}}, {q:'Stare, nigdy nieodpowiedziane?', a:'Tak.'}]};
          await DB.put(L); go('quiz', {kind:'lecture', id:'Lst'}); })()""")
        G['reply'] = json.dumps({'items': [{'q': 'Stare, już powtarzane?', 'a': 'Duplikat.'}, {'q': 'Nowe pierwsze?', 'a': 'Tak {@0}.', 'src': ['@0']}, {'q': 'Nowe drugie?', 'a': 'Tak.'}]})
        await page.click('[data-act=qpopen]'); await page.click('#qpgo'); await page.wait_for_function("LECT.find(l => l.id === 'Lst').quiz.items.some(i => i.q === 'Nowe drugie?')")
        q = await page.evaluate("LECT.find(l => l.id === 'Lst').quiz.items")
        ok('"Nowe pytania": practised one stays with its FSRS state', q[0]['q'] == 'Stare, już powtarzane?' and q[0]['f']['s'] == 8 and q[0]['a'] == 'Tak.', q[0])
        ok('...(v.38) old unanswered one stays too, new ones add up, duplicate not added', [i['q'] for i in q] == ['Stare, już powtarzane?', 'Stare, nigdy nieodpowiedziane?', 'Nowe pierwsze?', 'Nowe drugie?'], [i['q'] for i in q])
        ok('...and the model is told which questions exist', 'Te pytania już są' in G['chat'][-1]['messages'][1]['content'] and 'Stare, już powtarzane?' in G['chat'][-1]['messages'][1]['content'])
        ok('...with a message about it', 'Nowy zestaw „Zestaw fiszek 2”: 2 z 10 pytań' in await page.inner_text('#toast'), await page.inner_text('#toast'))

        # ================= B2. review of the day =================
        await page.evaluate("(async () => { const L = LECT.find(l => l.id === 'Lst'); L.quiz.items = L.quiz.items.filter(i => i.q !== 'Stare, nigdy nieodpowiedziane?'); await DB.put(L); })()")
        await page.evaluate("CFG.courses['Prawo adm'] = {quiz:{at:1, from:'notes', items:[{q:'Z przedmiotu?', a:'Tak.', due:Date.now() - 1000, box:1}]}}; saveCfg(); go('home')")
        await page.wait_for_timeout(200)
        btn = await page.inner_text('.review-btn')
        ok('home: questions due today from lectures and subjects', btn.strip() == 'Powtórka na dziś: 3 pytania', btn)
        await page.click('.review-btn'); await page.wait_for_selector('.fc-front .fc-text')
        ok('session starts with the overdue one (from the subject)', await page.inner_text('.fc-front .fc-text') == 'Z przedmiotu?' and 'Zostało na dziś: 3' in await page.inner_text('.fc-wrap'))
        await page.click('[data-act=flip]'); await page.wait_for_selector('.fc-grade.on'); await page.evaluate("(() => { if (VIEW.name === 'review') gradeCard(REVIEW.cur.arg, REVIEW.cur.qi, 4); else gradeCard(VIEW.arg, +document.querySelector('.fc-grade').dataset.q, 4); })()"); await page.wait_for_timeout(200)
        ok('grade lands in the subject quiz (FSRS)', await page.evaluate("!!CFG.courses['Prawo adm'].quiz.items[0].f && JSON.parse(localStorage.slucham_cfg).courses['Prawo adm'].quiz.items[0].due > Date.now() + 86400000"))
        ok('next: a new question from the lecture, with its source', await page.inner_text('.fc-front .fc-text') == 'Nowe pierwsze?')
        await page.click('[data-act=flip]'); ok('source shown in the session', await page.locator('.fc-back .src-chip').count() == 1)
        await page.evaluate("(() => { if (VIEW.name === 'review') gradeCard(REVIEW.cur.arg, REVIEW.cur.qi, 4); else gradeCard(VIEW.arg, +document.querySelector('.fc-grade').dataset.q, 4); })()"); await page.click('[data-act=flip]'); await page.evaluate("(() => { if (VIEW.name === 'review') gradeCard(REVIEW.cur.arg, REVIEW.cur.qi, 4); else gradeCard(VIEW.arg, +document.querySelector('.fc-grade').dataset.q, 4); })()"); await page.wait_for_timeout(200)
        ok('all done for today', 'Na dziś wszystko powtórzone' in await page.inner_text('.view') and await page.evaluate("reviewPool(0).length") == 0)
        await page.click('.view .btn.pri'); ok('home: button gone when nothing is due', await page.locator('.review-btn').count() == 0)
        # round at the end of the review of the day: a missed question from a subject comes back once more, then tomorrow
        await page.evaluate("CFG.courses['Prawo adm'].quiz.items[0].due = Date.now() - 1000; saveCfg(); go('home')"); await page.wait_for_timeout(150)
        await page.click('.review-btn'); await page.click('[data-act=flip]'); await page.click('.fc-grade.on [data-g="1"]'); await page.wait_for_timeout(1100)
        v = await page.inner_text('.view')
        ok('review of the day: missed question asked again in a round at the end', 'Runda na koniec: jeszcze 1 pytanie' in v and 'Prawo adm' in v and await page.inner_text('.fc-front .fc-text') == 'Z przedmiotu?', v[:200])
        await page.click('[data-act=flip]'); await page.click('.fc-grade.on [data-g="3"]'); await page.wait_for_timeout(1100)
        ok('...known now: done, the question waits until tomorrow', 'Na dziś wszystko powtórzone' in await page.inner_text('.view') and await page.evaluate("CFG.courses['Prawo adm'].quiz.items[0].due === dayStart(Date.now() + 86400000)"))
        await page.click('.view .btn.pri')

        # ================= B3. editing =================
        await page.evaluate("go('lecture','Lst')"); await page.click('.icon-btn[data-act=edit]'); await page.wait_for_selector('#edit-study')
        txt = await page.input_value('#e-st-0')
        ok('study editor: readable sources, no recording marks', '{s. 212–213}' in txt and '{wykład}' in txt and '{do sprawdzenia}' in txt and '{art. 46}' in txt and '⟦' not in txt and '{@' not in txt, txt)
        new = txt.replace('życie, zdrowie, mienie', 'życie, zdrowie i mienie obywateli').replace('- próg 0,2‰ {art. 46} {do sprawdzenia}', '- próg 0,2‰ {art. 46}\n- dopisany punkt bez źródła {zmyślone}')
        await page.fill('#e-st-0', new)
        await page.click('[data-act=etab][data-t=notes]')
        ok('tabs switch without losing the text', await page.evaluate("document.getElementById('edit-study').hidden && !document.getElementById('edit-notes').hidden && document.getElementById('e-st-0').value.includes('obywateli')"))
        await page.fill('#e-notes', (await page.input_value('#e-notes')).replace('- koncesja i zezwolenie', '- koncesja, zezwolenie i licencja'))
        await page.click('[data-act=saveedit]'); await page.wait_for_timeout(300)
        L = await page.evaluate("LECT.find(l => l.id === 'Lst')"); md = L['study']['topics'][0]['md']
        ok('study topic saved with markers restored', 'mienie obywateli {@0}' in md and '{W}' in md and '- próg 0,2‰ {@1}\n' in md and '{?}' not in md, md)
        ok('unknown brace dropped, recording mark back in place', '- dopisany punkt bez źródła' in md and 'zmyślone' not in md and md.startswith('## Funkcja policyjna\n⟦t:0-0⟧\n'), md[:80])
        ok('untouched topic unchanged', L['study']['topics'][1]['md'] == '## Stan po użyciu alkoholu\n- od 0,2‰ do 0,5‰ we krwi {@1}')
        n = L['notes']
        ok('class notes edited, links to the recording kept', 'koncesja, zezwolenie i licencja' in n and n.count('⟦t:') == 2 and n.index('⟦t:1-1⟧') < n.index('koncesja, zezwolenie'), n)
        ok('edited text shows in the study view', 'mienie obywateli' in await page.inner_text('#studymd'))

        # ================= A2. search in the study notes =================
        await page.evaluate("STUDY_TAB['Lst'] = 'notes'; go('home')"); await page.fill('#q', 'mienie obywateli'); await page.wait_for_timeout(200)
        ok('search finds a phrase that is only in the study notes', await page.locator('#arch .entry[data-id=Lst]').count() == 1 and 'obywateli' in await page.inner_text('#arch .entry-snip'))
        await page.click('#arch .entry[data-id=Lst]'); await page.wait_for_timeout(1200)
        ok('...and opens it under "Do nauki", marked', await page.evaluate("STUDY_TAB['Lst'] === 'study' && (document.querySelector('mark.find') || {}).textContent === 'mienie obywateli'"))
        ok('search snippet has no markers', '{' not in await page.evaluate("studyPlain(LECT.find(l => l.id === 'Lst'))") and '[!' not in await page.evaluate("studyPlain(LECT.find(l => l.id === 'Lst'))"))

        # ================= C. look =================
        cs = await page.evaluate("(() => { const td = document.querySelector('.ntab td'); const c = getComputedStyle(td); return [c.overflowWrap, c.wordBreak]; })()")
        ok('table cells break only between words', cs == ['normal', 'normal'], cs)
        await page.evaluate("LECT.find(l => l.id === 'Lno').topic = 'Bardzo długi temat wykładu o rozwiązaniu umowy o pracę bez wypowiedzenia z winy pracownika'; LECT.find(l => l.id === 'Lno').status = 'interrupted'; LECT.find(l => l.id === 'Lno').course = 'Prawo pracy i ubezpieczeń społecznych – ćwiczenia'; go('home')")
        await page.fill('#q', ''); await page.wait_for_timeout(200)
        r = await page.evaluate("""(() => { const e = document.querySelector('#arch .entry[data-id=Lno]'), t = e.querySelector('.entry-title span'), s = e.querySelector('.em-state'), er = e.getBoundingClientRect(), sr = s.getBoundingClientRect();
          return {lines:Math.round(t.getBoundingClientRect().height / parseFloat(getComputedStyle(t).lineHeight)), stateVisible:sr.width > 30 && sr.right <= er.right && sr.left >= er.left, state:s.textContent}; })()""")
        ok('archive: long title on two lines, state always visible', r['lines'] == 2 and r['stateVisible'] and r['state'] == 'niepełne', r)
        await page.evaluate("go('lecture','Lst')"); await page.wait_for_timeout(200)
        h = await page.evaluate("(() => { const d = document.getElementById('trbox'); d.open = false; const s = d.querySelector('summary'); return [d.getBoundingClientRect().height, s.getBoundingClientRect().height, getComputedStyle(s.querySelector('.count')).whiteSpace]; })()")
        ok('collapsed panel is compact, the count does not wrap', h[0] <= 62 and h[2] == 'nowrap', h)
        ok('wording: no "iPhone" outside iPhone-only advice', await page.evaluate("!/iPhone/.test(vCal()) && !/iPhone|w (tym )?telefonie|pamięć telefonu|z telefonu/i.test(vSettings())"))

        # ================= A3. deleting a lecture frees its slides =================
        await page.evaluate("(async () => { const m = {id:'MS1', kind:'slides', course:'Prawo adm', lid:'Lno', name:'Slajdy', pages:3, chars:10, chunks:1, added:1}; await DB.putIn('materials', m); MATS.push(m); go('lecture','Lno'); })()")
        await page.click('[data-act=ltool][data-t=more]'); await page.click('[data-act=del]'); await page.wait_for_timeout(500)
        ok('slides of a deleted lecture can be chosen again', await page.evaluate("DB.allIn('materials').then(ms => ms.length === 1 && ms[0].lid === '' && freeSlides('Prawo adm').length === 1)"))
        await page.evaluate("deleteMaterial('MS1')")

        # ================= A7. a retired model =================
        await page.evaluate("CFG.exhausted = {}; saveCfg(); go('lecture','Lst')"); await page.click('[data-act=ltool][data-t=ask]')
        G['fail'] = lambda j: {'status': 404, 'json': {'error': {'message': 'The model `openai/gpt-oss-120b` does not exist or you do not have access to it.'}}} if j['model'] == 'openai/gpt-oss-120b' else None
        G['reply'] = 'Odpowiedź z modelu zapasowego.'
        await page.fill('#askq', 'Test modelu?'); await page.click('[data-act=ask]'); await page.wait_for_function("document.getElementById('askout').textContent.includes('zapasowego')")
        ok('main model gone (404): the backup model answers', [j['model'] for j in G['chat'][-2:]] == ['openai/gpt-oss-120b', 'openai/gpt-oss-20b'] and 'nie jest już dostępny' in await page.inner_text('#toast'), [j['model'] for j in G['chat'][-2:]])
        await page.evaluate("CFG.exhausted = {}; saveCfg()")
        G['fail'] = lambda j: {'status': 400, 'json': {'error': {'message': 'The model has been decommissioned and is no longer supported.', 'code': 'model_decommissioned'}}}
        await page.fill('#askq', 'Drugi test?'); await page.click('[data-act=ask]'); await page.wait_for_selector('#askout.err')
        ok('all models gone: a clear message', 'nie jest już dostępny u dostawcy' in await page.inner_text('#askout'), await page.inner_text('#askout'))
        G['fail'] = None; await page.evaluate("CFG.exhausted = {}; saveCfg()")

        # ================= A5. storage warnings =================
        await page.evaluate("go('home')")
        await page.evaluate("(() => { const real = DB.db.transaction.bind(DB.db); window.__tx = real; DB.db.transaction = () => { throw new DOMException('full', 'QuotaExceededError'); }; return DB.put(LECT[0]); })()")
        await page.wait_for_timeout(300)
        ok('failed save: message and a notice on the home screen', 'brakuje miejsca' in await page.inner_text('#toast') and await page.locator('#storewarn [data-act=exportfull]').count() == 1, await page.inner_text('#toast'))
        await page.evaluate("(() => { DB.db.transaction = window.__tx; return DB.put(LECT[0]); })()"); await page.evaluate("render()")
        ok('notice goes away after a good save', await page.locator('#storewarn').count() == 0)
        await page.evaluate("localStorage.setItem('slucham_debug', JSON.stringify({tpm:100000, lowMb:1e9, minSeg:2, maxSeg:3}))")
        await page.fill('#course', 'Próba'); await page.click('[data-act=start]'); await page.wait_for_selector('#timer'); await page.wait_for_timeout(400)
        ok('little free space: warning when the recording starts', 'Mało wolnego miejsca' in await page.inner_text('#toast'), await page.inner_text('#toast'))
        await page.evaluate("stopRecording()"); await page.wait_for_function('!R', timeout=30000)
        await page.evaluate("(async () => { const L = LECT.find(l => l.course === 'Próba'); LECT = LECT.filter(l => l !== L); await DB.del(L.id); await DB.delByLid('audio', L.id); delete CFG.courses['Próba']; saveCfg(); localStorage.setItem('slucham_debug', JSON.stringify({tpm:100000})); })()")

        # ================= A6. full backup =================
        for f, k in [('law.pdf', 'law'), ('slides.pdf', 'slides')]:
            await page.evaluate("async ([d, k]) => { await importMaterial(new Blob([new Uint8Array(d)]), k, k === 'law' ? 'Ustawa testowa' : 'Slajdy testowe', 'Prawo adm', k === 'slides' ? 'Lst' : '', null); }", [list(open(os.path.join(FX, f), 'rb').read()), k])
        await page.evaluate("async b => { await DB.putIn('photos', {key:'Lst:p:1700000000000', lid:'Lst', t:65, w:10, h:10, type:'image/jpeg', data:new Uint8Array(b).buffer}); LECT.find(l => l.id === 'Lst').photos = 1; await DB.put(LECT.find(l => l.id === 'Lst')); CFG.events = [{id:'ev1', date:'2027-01-20', time:'', text:'Egzamin', course:'Prawo adm', src:'manual'}]; saveCfg(); }", list(JPG))
        before = await page.evaluate("(async () => ({lect:JSON.stringify(LECT.find(l => l.id === 'Lst')), mats:MATS.map(m => [m.kind, m.name, m.lid, m.chunks, m.arts || 0]).sort(), chunks:(await DB.allIn('mchunks')).length, course:JSON.stringify(CFG.courses['Prawo adm'])}))()")
        await page.evaluate("go('settings')")
        async with page.expect_download() as dl: await page.click('[data-act=exportfull]')
        d = await dl.value; zpath = await d.path(); zb = open(zpath, 'rb').read()
        zf = zipfile.ZipFile(io.BytesIO(zb)); names = sorted(zf.namelist())
        ok('backup is a ZIP any program can open', d.suggested_filename.startswith('slucham-kopia-') and d.suggested_filename.endswith('.zip') and zf.testzip() is None and names == ['archiwum.json', 'materialy.json', 'zdjecia.json', 'zdjecia/1.jpg'], names)
        ok('...with the photo bytes and the materials text', zf.read('zdjecia/1.jpg') == JPG and len(json.loads(zf.read('materialy.json'))['chunks']) == before['chunks'] and 'audio' not in zb[:200].decode('latin1'))
        ok('small JSON copy still there', await page.locator('[data-act=export]').count() == 1)
        rt = await roundtrip(page); ok('archive import keeps every field the app writes', rt == [], rt)

        ctx2 = await b.new_context(viewport={'width': 390, 'height': 844}, service_workers='block', ignore_https_errors=bool(px))   # another device: empty storage
        p2 = await ctx2.new_page(); e2 = []; p2.on('pageerror', lambda e: e2.append(str(e)))
        await fresh(p2, lects=False)
        await p2.evaluate("go('settings')")
        await p2.set_input_files('#impf', {'name': 'kopia.zip', 'mimeType': 'application/zip', 'buffer': zb}); await p2.wait_for_function("LECT.length > 0 && MATS.length > 1"); await p2.wait_for_timeout(500)
        toast = await p2.inner_text('#toast')
        ok('restore: message counts lectures, photos, materials', 'Wczytano wykładów: 1' in toast and 'zdjęć: 1' in toast and 'materiałów: 2' in toast, toast)
        after = await p2.evaluate("(async () => ({lect:JSON.stringify(LECT.find(l => l.id === 'Lst')), mats:MATS.map(m => [m.kind, m.name, m.lid, m.chunks, m.arts || 0]).sort(), chunks:(await DB.allIn('mchunks')).length, course:JSON.stringify(CFG.courses['Prawo adm']), ev:(CFG.events || []).length, ph:(await DB.byLid('photos', 'Lst')).map(x => [x.key, x.t, x.type, x.data.byteLength])}))()")
        ok('restore: lecture with questions and FSRS progress identical', json.loads(after['lect']) == json.loads(before['lect']) and json.loads(after['course']) == json.loads(before['course']) and after['ev'] == 1)
        ok('restore: materials, their text and the slides of the lecture', after['mats'] == before['mats'] and after['chunks'] == before['chunks'], after['mats'])
        ok('restore: photo back', after['ph'] == [['Lst:p:1700000000000', 65, 'image/jpeg', len(JPG)]], after['ph'])
        await p2.evaluate("go('lecture','Lst')"); await p2.wait_for_selector('.photo-strip img')
        ok('restored photo shows, restored statute is usable', await p2.evaluate("document.querySelector('.photo-strip img').naturalWidth > 0") and await p2.evaluate("matChunks(MATS.filter(m => m.kind === 'law').map(m => m.id)).then(c => c.some(x => x.label === 'art. 46'))"))
        await p2.evaluate("go('settings')"); await p2.set_input_files('#impf', {'name': 'kopia.zip', 'mimeType': 'application/zip', 'buffer': zb}); await p2.wait_for_timeout(1100)
        ok('restoring twice adds nothing', await p2.evaluate("(async () => LECT.length === 1 && MATS.length === 2 && (await DB.allIn('photos')).length === 1)()"), await p2.inner_text('#toast'))

        # a hostile ZIP: wrong names, compressed entries, bad ids, a "photo" that is not a JPEG
        bad = io.BytesIO()
        with zipfile.ZipFile(bad, 'w', zipfile.ZIP_STORED) as z:
            z.writestr('archiwum.json', json.dumps({'lectures': [lect('Lz', '__proto__', NOW - 5000, study=False), lect('Lst', 'Nadpisany', NOW)], 'courses': {'__proto__': {'style': 'zwykle'}}}))
            z.writestr('../../evil.txt', 'x'); z.writestr('zdjecia/../x.jpg', JPG)
            z.writestr('zdjecia/1.jpg', b'<svg onload=alert(1)>'); z.writestr('zdjecia/2.jpg', JPG); z.writestr('zdjecia/3.jpg', JPG)
            z.writestr('zdjecia.json', json.dumps([{'file': 'zdjecia/1.jpg', 'key': 'Lz:p:1', 'lid': 'Lz', 't': 1}, {'file': 'zdjecia/2.jpg', 'key': '__proto__:p:2', 'lid': '__proto__', 't': 1},
                                                   {'file': 'zdjecia/3.jpg', 'key': 'Lz:p:3', 'lid': 'Lnone', 't': 1}, {'file': '../../evil.txt', 'key': 'Lz:p:4', 'lid': 'Lz'}, {'file': 'zdjecia/3.jpg', 'key': 'Lz:p:5', 'lid': 'Lz', 't': '<b>', 'type': 'text/html'}]))
            z.writestr('materialy.json', json.dumps({'materials': [{'id': '__proto__', 'kind': 'law', 'course': 'X', 'name': 'zły'}, {'id': 'Mok', 'kind': 'script', 'course': 'X', 'name': 'zły rodzaj'},
                                                                   {'id': 'Mgood', 'kind': 'book', 'course': 'Prawo adm', 'name': '<img src=x onerror=alert(1)>', 'lid': 'Lnone', 'polluted': 1, 'isap': {'eli': '../x'}}, {'id': 'Mempty', 'kind': 'book', 'course': 'X', 'name': 'bez tekstu'}],
                                                     'chunks': [{'key': 'Mgood:00000', 'mid': 'Mgood', 'i': 0, 'text': 'Treść fragmentu.', 'label': 's. 1', 'k': 'tresc', '__proto__': {'x': 1}, 'extra': 'x'}, {'key': 'Mgood:00001', 'mid': 'Mother', 'text': 'obcy'}, {'key': '__proto__:00000', 'mid': '__proto__', 'text': 'zły'}]}))
        z2 = io.BytesIO()
        with zipfile.ZipFile(z2, 'w', zipfile.ZIP_DEFLATED) as z: z.writestr('archiwum.json', json.dumps({'lectures': [lect('Ldef', 'Skompresowany', NOW, study=False)]}))
        await p2.set_input_files('#impf', {'name': 'zly.zip', 'mimeType': 'application/zip', 'buffer': bad.getvalue()}); await p2.wait_for_function("LECT.some(l => l.id === 'Lz')"); await p2.wait_for_timeout(500)
        st = await p2.evaluate("(async () => ({lects:LECT.map(l => [l.id, l.course]).sort(), photos:(await DB.allIn('photos')).map(x => [x.key, x.type, x.t]).sort(), mats:MATS.map(m => [m.id, m.kind, m.name, m.lid, Object.keys(m).sort().join()]).filter(m => m[0] !== undefined && !/^M[a-z0-9]{6,}/.test(m[0])), chunks:(await DB.byIndex('mchunks', 'mid', 'Mgood')).map(c => Object.keys(c).sort().join()), clean:({}).x === undefined && ({}).style === undefined && ({}).polluted === undefined}))()")
        ok('hostile ZIP: existing lecture not overwritten, prototype untouched', ['Lst', 'Prawo adm'] in st['lects'] and ['Lz', '__proto__'] in st['lects'] and st['clean'], st['lects'])
        ok('hostile ZIP: only a real JPEG of an existing lecture comes in', st['photos'] == [['Lst:p:1700000000000', 'image/jpeg', 65], ['Lz:p:5', 'image/jpeg', 0]], st['photos'])
        ok('hostile ZIP: materials checked field by field', st['mats'] == [['Mgood', 'book', '<img src=x onerror=alert(1)>', '', 'added,chars,chunks,course,id,kind,lid,name,pages']] and st['chunks'] == ['i,k,key,label,mid,text'], [st['mats'], st['chunks']])
        await p2.evaluate("go('course','Prawo adm')"); await p2.wait_for_timeout(300)
        ok('hostile ZIP: names shown as text, no markup', await p2.evaluate("!document.querySelector('#matpanel img') && document.querySelector('#matpanel').textContent.includes('<img src=x')") and not e2, e2)
        await p2.evaluate("go('settings')"); await p2.set_input_files('#impf', {'name': 'd.zip', 'mimeType': 'application/zip', 'buffer': z2.getvalue()}); await p2.wait_for_timeout(600)
        ok('compressed or foreign ZIP refused', 'To nie jest plik kopii' in await p2.inner_text('#toast') and not await p2.evaluate("LECT.some(l => l.id === 'Ldef')"), await p2.inner_text('#toast'))
        await p2.set_input_files('#impf', {'name': 'k.json', 'mimeType': 'application/json', 'buffer': json.dumps({'lectures': [lect('Ljson', 'Z pliku JSON', NOW - 9000, study=False)]}).encode()}); await p2.wait_for_timeout(500)
        ok('old JSON copies still load', await p2.evaluate("LECT.some(l => l.id === 'Ljson')"))
        await ctx2.close()

        # ================= A4. libraries survive without the network =================
        c3 = await b.new_context(ignore_https_errors=bool(px)); p3 = await c3.new_page()
        await p3.goto(URL); await p3.evaluate('navigator.serviceWorker.ready'); await p3.reload(); await p3.wait_for_function('!!navigator.serviceWorker.controller', timeout=20000); await p3.wait_for_timeout(1200)
        ks = await p3.evaluate("(async () => { const ks = await caches.keys(), v = ks.find(k => k.startsWith('vendor-slucham-')); return [ks.length, v ? (await (await caches.open(v)).keys()).map(r => new URL(r.url).pathname.split('/').slice(-2).join('/')) : null]; })()")
        ok('FSRS kept from the moment the app is installed, in its own cache', ks[0] == 2 and ks[1] == ['ts-fsrs/index.umd.js'], ks)
        await c3.set_offline(True); await p3.reload(); await p3.wait_for_function('!!DB.db')
        ok('offline, never used before: FSRS loads', await p3.evaluate("loadFsrs().then(() => typeof FSRS_LIB.s.next === 'function', () => false)"))
        await c3.close()

        ok('no page errors', not errs, errs)
        ok('no CSP violations', not csp, csp)
        await b.close()
    print('%d/%d passed' % (sum(RES), len(RES)))
if __name__ == '__main__':
    asyncio.run(main())
