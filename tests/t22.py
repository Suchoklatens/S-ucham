"""v.22 "Opracuj do nauki": course materials (PDF), topics from slides, sources, number checks, resume, view, Word.
Run tests/make_pdfs.py first. Serves the repo at http://localhost:8766 (python3 -m http.server 8766 in the repo root)."""
import asyncio, json, re, zipfile, io, os
from playwright.async_api import async_playwright
import cspwait  # noqa: F401 (wait_for_function under the CSP)
from rt import roundtrip
HERE = os.path.dirname(os.path.abspath(__file__)); FX = os.path.join(HERE, 'fixtures')
URL = 'http://localhost:8766/index.html'
RES = []
def ok(n, c, e=''):
    print(('PASS ' if c else 'FAIL ') + n + (' | ' + str(e)[:300] if e != '' else '')); RES.append(bool(c))

TR = [
 'Dzień dobry państwu, zaczynamy. Dzisiaj reglamentacja działalności gospodarczej, ale najpierw sprawy organizacyjne, lista obecności krąży po sali.',
 'Funkcja policyjna administracji to ochrona porządku i bezpieczeństwa publicznego. Dobra policyjne to życie, zdrowie, mienie. Policja administracyjna działa nakazami i zakazami.',
 'Proszę zapamiętać, dobra policyjne to klasyczne pytanie na egzaminie, zawsze się pojawia.',
 'Teraz poziomy reglamentacji. Poziom zerowy to brak reglamentacji, potem zgłoszenie, czyli rejestracja albo ewidencja, i wreszcie przyzwolenie organu.',
 'Przy ewidencji organ nie ocenia merytorycznie, przy rejestracji jest kontrola organu. To państwo często mylą na kolokwium.',
 'Koncesja, zezwolenie, licencja. Koncesja dotyczy działalności o szczególnym znaczeniu. Licencja na przykład na przewóz osób taksówką.',
 'Swoją drogą wczoraj jechałem taksówką i kierowca opowiadał mi o swoim psie, ale wróćmy do tematu.',
 'Wywłaszczenie nieruchomości, artykuł dwudziesty pierwszy Konstytucji. Musi być cel publiczny i słuszne odszkodowanie dla właściciela.',
 'Zasada proporcjonalności, artykuł trzydziesty pierwszy ustęp trzeci Konstytucji. Ograniczenia tylko w ustawie i gdy są konieczne w demokratycznym państwie.',
 'Przechodzimy do ustawy o wychowaniu w trzeźwości. Stan po użyciu alkoholu to od zero dwa do zero pięć procent alkoholu we krwi, artykuł czterdziesty szósty.',
 'Stan nietrzeźwości to powyżej zero pięć we krwi albo powyżej zero dwadzieścia pięć miligrama w wydychanym powietrzu. Ta sama definicja jest w kodeksie karnym.',
 'Reklama i promocja napojów alkoholowych. Zakaz reklamy napojów alkoholowych, wyjątkiem jest piwo. Promocja to publiczna degustacja i rozdawanie rzeczy.',
 'Kolokwium z tej części będzie piętnastego grudnia. Dziękuję, do zobaczenia za tydzień.',
]
NOTES = '⟦t:0-4⟧\n## Funkcja policyjna\n- ochrona porządku\n\n## Reglamentacja\n- poziomy reglamentacji\n⟦t:5-12⟧\n## Alkohol\n- stan po użyciu 0,2–0,5 % (z zajęć)'

def answer(user, state):
    title = re.search(r'^Temat: (.+)$', user, re.M).group(1)
    ids = re.findall(r'^\[([PKU]\d+)\]', user, re.M)
    w = [i for i in ids if i[0] in 'KU'] or ids
    first = w[0] if w else 'W'
    out = ['## ' + title, '> [!DEF] **' + title + '** – ujęcie z materiałów {' + first + '}', '', '- co wykładowca podkreślił przy tym temacie {W}', '- odwołanie do nieistniejącego źródła {K9}']
    if 'alkoholu' in title and 'nietrz' not in title:
        u = next((i for i in ids if i[0] == 'U'), first)
        out += ['- Stan po użyciu: od 0,2‰ do 0,5‰ we krwi {' + u + '}', '- Napój alkoholowy: powyżej 0,7% alkoholu {' + u + '}', '', '> [!SPR] W nagraniu progi padły w procentach, ustawa podaje promile {W, ' + u + '}', '',
                '| Stan | Krew |', '|---|---|', '| po użyciu | 0,2–0,5‰ |', '| nietrzeźwość | powyżej 0,5‰ |', '{' + u + '}']
    out += ['', '?? Czym jest ' + title.lower() + '? || Zob. definicję {' + first + '}']
    if 'Reklama' in title: out += ['@termin 2026-12-15 | kolokwium z reglamentacji']
    return '\n'.join(out)

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        # ---------- 2. migration v3 -> v4 keeps lectures ----------
        ctx0 = await b.new_context(service_workers='block'); p0 = await ctx0.new_page()
        await p0.goto('http://localhost:8766/version.json')
        await p0.evaluate("""() => new Promise(res => { const rq = indexedDB.open('slucham', 3); rq.onupgradeneeded = () => { const d = rq.result; d.createObjectStore('lectures', {keyPath:'id'}); d.createObjectStore('segments', {keyPath:'key'}); d.createObjectStore('audio', {keyPath:'key'}).createIndex('lid','lid'); d.createObjectStore('photos', {keyPath:'key'}).createIndex('lid','lid'); };
          rq.onsuccess = () => { const tx = rq.result.transaction('lectures', 'readwrite'); tx.objectStore('lectures').put({id:'Lold', course:'Stary', topic:'Wykład sprzed aktualizacji', startedAt:Date.now()-86400e3, status:'done', transcript:[{t:0,text:'x'}], notes:'## A\\n- b', summary:''}); tx.oncomplete = () => { rq.result.close(); res(); }; }; })""")
        await p0.goto(URL); await p0.wait_for_timeout(600)
        mig = await p0.evaluate("({n:LECT.filter(l=>l.id==='Lold').length, v:DB.db.version, stores:[...DB.db.objectStoreNames]})")
        ok('migration v3 -> v4 keeps lectures and adds stores', mig['n'] == 1 and mig['v'] >= 4 and 'materials' in mig['stores'] and 'mchunks' in mig['stores'], mig)
        await ctx0.close()

        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, accept_downloads=True, service_workers='block')
        page = await ctx.new_page(); errs = []; reqs = []; state = {'daily': False, 'n': 0, 'hold': False, 'limit_after': None}
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.on('dialog', lambda d: asyncio.ensure_future(d.accept()))
        async def groq(route):
            body = json.loads(route.request.post_data); sm = body['messages'][0]['content']; us = body['messages'][1]['content']
            if 'Opracowujesz jeden temat' in sm:
                if state['limit_after'] is not None and state['n'] >= state['limit_after']: state['daily'] = True
                if state['daily']: return await route.fulfill(status=429, json={'error': {'message': 'Rate limit reached for model on tokens per day (TPD): Limit 200000, Used 199000. Please try again in 7m12s.'}})
                while state['hold']: await asyncio.sleep(0.2)
                reqs.append(us); state['n'] += 1
                return await route.fulfill(json={'choices': [{'message': {'content': answer(us, state)}}]})
            await route.fulfill(json={'choices': [{'message': {'content': 'BRAK'}}]})
        await ctx.route('https://api.groq.com/**', groq)
        await page.goto(URL)
        await page.evaluate("localStorage.setItem('slucham_debug', JSON.stringify({tpm:1000000})); localStorage.setItem('slucham_cfg', JSON.stringify({sttKey:'k', llmSame:true}))")
        await page.reload(); await page.wait_for_timeout(300)
        start = await page.evaluate("new Date(2026, 11, 1, 9, 50).getTime()")
        L = {'id': 'Ladm', 'course': 'Prawo administracyjne', 'topic': 'Reglamentacja i alkohol', 'startedAt': start, 'durationSec': 3900, 'status': 'done',
             'transcript': [{'t': i * 300, 'text': t} for i, t in enumerate(TR)], 'notes': NOTES, 'summary': '## Najważniejsze\n- z zajęć', 'notedChars': 99999}
        L2 = {'id': 'Ladm2', 'course': 'Prawo administracyjne', 'topic': 'Bez prezentacji', 'startedAt': start - 7 * 86400e3, 'durationSec': 3000, 'status': 'done',
              'transcript': [{'t': i * 300, 'text': t} for i, t in enumerate(TR)], 'notes': NOTES, 'summary': '', 'notedChars': 99999}
        await page.wait_for_function('!!DB.db')  # the app opens its storage after the page has loaded
        await page.evaluate("async ls => { for (const l of ls){ await DB.put(l); LECT.push(l); } sortLect(); render(); }", [L, L2])

        # ---------- 1. materials ----------
        await page.click('.entry[data-id="Ladm"]'); await page.click('.eyebrow.linkish')
        ok('materials panel on subject screen', await page.locator('#matpanel').count() == 1)
        async def add(fname, kind, expect_err=False):
            await page.click('#matpanel [data-act=matadd]'); await page.set_input_files('#matf', os.path.join(FX, fname))
            await page.wait_for_selector('#matname')
            if kind: await page.click('[data-act=matkind][data-k=' + kind + ']')
            await page.click('[data-act=matgo]')
            if expect_err: await page.wait_for_selector('.matform .err', timeout=30000); return await page.inner_text('.matform .err')
            await page.wait_for_function("!MAT_PENDING", timeout=60000); return None
        await add('book.pdf', 'book'); await add('law.pdf', 'law')
        rows = [await r.inner_text() for r in await page.locator('#matpanel .mat').all()]
        ok('book and statute added with page and article counts', len(rows) == 2 and '40 stron' in rows[0] and 'Ustawa' in rows[1] and '7 art.' in rows[1], rows)
        law = await page.evaluate("(async()=>{ const m = MATS.find(x=>x.kind==='law'); const c = await matChunks([m.id]); return c.map(x=>x.label); })()")
        ok('statute split into articles incl. art. 2¹', 'art. 46' in law and 'art. 2¹' in law and 'art. 2' in law, law)
        bk = await page.evaluate("(async()=>{ const m = MATS.find(x=>x.kind==='book'); const c = await matChunks([m.id]); return {n:c.length, max:Math.max(...c.map(x=>x.text.length)), hdr:c.some(x=>/Podręcznik prawa administracyjnego – wydanie/.test(x.text)), hy:c.some(x=>/reglamen- ?tacja|admini- ?stracja/.test(x.text)), lab:c[3].label}; })()")
        ok('textbook chunks: size, no running header, words re-joined', bk['max'] <= 2100 and not bk['hdr'] and not bk['hy'] and bk['lab'].startswith('s. '), bk)
        err = await add('scan.pdf', None, expect_err=True)
        ok('scan without text is rejected', 'skan' in err, err)
        await page.click('[data-act=matcancel]')
        enc = await page.evaluate("textQuality('Ustawa o wychowaniu w trzeŸwoœci i przeciwdzia³aniu alkoholizmowi. '.repeat(40), 1, 'book')")
        ok('broken Polish encoding is detected', enc == 'enc', enc)

        # ---------- slides on the lecture ----------
        await page.click('.entry[data-id="Ladm"]')
        ok('lecture offers studying once materials exist', await page.locator('[data-act=studyplan]').count() == 1)
        await page.click('[data-act=ltool][data-t=slides]'); await page.click('#matpanel [data-act=matadd]'); await page.set_input_files('#matf', os.path.join(FX, 'slides.pdf'))
        await page.wait_for_selector('#matname'); await page.click('[data-act=matgo]'); await page.wait_for_function('!MAT_PENDING', timeout=60000)
        ok('presentation attached to the lecture', await page.evaluate("!!slidesFor(LECT.find(l=>l.id==='Ladm'))") and '12 slajdów' in await page.inner_text('#matpanel') and 'stron' not in await page.inner_text('#matpanel'))

        # ---------- 3. topics ----------
        await page.click('[data-act=studyplan]'); await page.wait_for_selector('[data-act=studygo]', timeout=20000)
        plan = await page.evaluate("PLANS['Ladm'].topics.map(t=>({title:t.title, slides:t.slides, win:t.win, ck:t.ck.length}))")
        titles = [t['title'] for t in plan]
        ok('topics from slides: title and closing slides skipped, (cd.) merged', titles[0] == 'Funkcja policyjna administracji' and titles.count('Poziomy reglamentacji') == 1 and not any('Dziękuję' in t for t in titles) and next(t for t in plan if t['title'] == 'Poziomy reglamentacji')['slides'] == [3, 4], titles)
        rodo = next(t for t in plan if 'danych' in t['title'])
        ok('topic not discussed in class has no lecture window', rodo['win'] is None and 'nie omówiono' in await page.inner_text('#studybox'), rodo)
        alc = next(t for t in plan if t['title'] == 'Stan po użyciu alkoholu')
        ok('alcohol topic aligned to the right part of the lecture', alc['win'] and alc['win']['a'] <= 9 <= alc['win']['b'] and alc['win']['a'] >= 7 and alc['win']['b'] <= 11, alc)
        allw = {t['title']: t['win'] for t in plan}
        ok('windows follow the slide order', allw['Funkcja policyjna administracji']['a'] <= 2 and allw['Poziomy reglamentacji']['a'] >= 1 and 3 <= allw['Poziomy reglamentacji']['b'] <= 6 and allw['Reklama i promocja napojów alkoholowych']['b'] >= 11, allw)
        ok('estimate shown', 'tys. tokenów' in await page.inner_text('#studybox'))

        # ---------- 4/6. run, daily limit, resume ----------
        # the daily limit hits after three topics (set before the start, so a fast run cannot finish first)
        state['daily'] = False; state['limit_after'] = state['n'] + 3
        await page.click('[data-act=studygo]')
        await page.wait_for_function("LECT.find(l=>l.id==='Ladm').study.state==='paused'", timeout=30000); await page.wait_for_timeout(300)
        done_at_pause = await page.evaluate("LECT.find(l=>l.id==='Ladm').study.topics.filter(t=>t.done).length")
        ok('daily limit pauses with a message', 'dzienny limit' in (await page.inner_text('#studybox')).lower() and await page.locator('[data-act=studyrun]').count() == 1 and done_at_pause == 3, done_at_pause)
        state['daily'] = False; state['limit_after'] = None
        await page.evaluate("CFG.exhausted = {}; saveCfg()")
        state['hold'] = True
        await page.click('[data-act=studyrun]'); await page.wait_for_timeout(600)
        # close the app in the middle of a topic
        await page.reload(); state['hold'] = False; await page.wait_for_timeout(800)
        st = await page.evaluate("LECT.find(l=>l.id==='Ladm').study")
        ok('closing the app mid-run keeps finished topics', st['state'] == 'paused' and sum(t['done'] for t in st['topics']) == done_at_pause and 'przerwało' in st['msg'], [st['state'], st['msg']])
        before = state['n']
        await page.click('.entry[data-id="Ladm"]'); await page.click('[data-act=studyrun]')
        await page.wait_for_function("LECT.find(l=>l.id==='Ladm').study.state==='done'", timeout=60000); await page.wait_for_timeout(500)
        n_topics = len(st['topics'])
        ok('resume continues from the next topic (no topic sent twice after success)', state['n'] - before == n_topics - done_at_pause, [state['n'], before, n_topics, done_at_pause])

        # request contents and budget
        ra = next(u for u in reqs if 'Temat: Stan po użyciu alkoholu' in u)
        ok('alcohol request: slide, art. 46, lecture window', '[P8] Prezentacja, slajd 8' in ra and re.search(r'\[U\d\] Ustawa .*art\. 46', ra) and 'zero pięć procent' in ra, ra[:400])
        rw = next(u for u in reqs if 'Temat: Wywłaszczenie' in u)
        ok('expropriation request has the textbook passage', 'słusznym odszkodowaniem' in rw and '[K1] Podręcznik' in rw)
        rr = next(u for u in reqs if 'danych osobowych' in u)
        ok('not-discussed topic says so in the request', 'nie był omawiany' in rr)
        budget = await page.evaluate("reqs => reqs.map(u => estTokens(SYS_STUDY + u))", reqs)
        ok('every request within the token budget', max(budget) <= 5400, max(budget))

        # ---------- 5. sources and checks ----------
        md = await page.evaluate("studyMd(LECT.find(l=>l.id==='Ladm'))")
        ok('unknown source id removed', 'K9' not in md and '{@' in md)
        alc_md = md[md.index('## Stan po użyciu alkoholu'):].split('\n## ')[0]
        ok('number missing from sources flagged, correct one not', '0,7% alkoholu {@' in alc_md and re.search(r'0,7% alkoholu \{@\d+\} \{\?\}', alc_md) and not re.search(r'0,5‰ we krwi \{@\d+\} \{\?\}', alc_md), alc_md[:600])
        ok('discrepancy block kept', '[!SPR]' in alc_md)
        ok('not-discussed topic marked', '[!NOW]' in md)
        ev = await page.evaluate("LECT.find(l=>l.id==='Ladm').events")
        ok('deadline from the lecture went to the calendar', any(e['date'] == '2026-12-15' for e in ev), ev)

        # ---------- 7. view ----------
        await page.reload(); await page.wait_for_timeout(400); await page.click('.entry[data-id="Ladm"]')
        ok('tabs, study tab default', await page.locator('[data-act=stab][data-t=study].on').count() == 1 and await page.locator('#studymd').count() == 1)
        ok('source chips, check chips and blocks rendered', await page.locator('#studymd .src-chip').count() > 10 and await page.locator('#studymd .chk-chip').count() >= 1 and await page.locator('#studymd .call.spr').count() == 1 and await page.locator('#studymd .call.now').count() >= 1)
        ok('no raw tags on screen', not re.search(r'\{@|\{W\}|\{\?\}', await page.inner_text('#studymd')))
        chip = page.locator('#studymd .src-chip.k-law', has_text='art. 46').first
        await chip.evaluate('el => bookShow(el)')   # v.68: notes are in pages – open the page with this chip
        await chip.click(); await page.wait_for_selector('#srcpanel:not([hidden])')
        sp = await page.inner_text('#srcpanel')
        ok('source panel shows the statute text', 'art. 46' in sp and '0,2‰' in sp, sp[:200])
        await page.click('[data-act=srcclose]')
        jb = page.locator('#studymd .jump').first; await jb.evaluate('el => bookShow(el)'); await jb.click(); await page.wait_for_timeout(1200)
        ok('lecture chip jumps to the transcript, back button shown', await page.locator('.tseg.hit').count() == 1 and await page.locator('#backnotes:not([hidden])').count() == 1)
        await page.wait_for_timeout(1300); await page.click('#backnotes'); await page.wait_for_timeout(700)
        await page.click('[data-act=stab][data-t=notes]')
        ok('class notes tab shows the original notes', 'stan po użyciu 0,2–0,5 % (z zajęć)' in await page.inner_text('article') and await page.locator('#studymd').count() == 0)
        await page.click('[data-act=stab][data-t=study]')

        # ---------- 8. Word and script ----------
        async with page.expect_download() as dl: await page.click('[data-act=docx]')
        z = zipfile.ZipFile(await (await dl.value).path()); d = z.read('word/document.xml').decode()
        ok('Word uses the study version with grey sources', '(ustawa, art. 46)' in d and 'w:val="808080"' in d and 'do sprawdzenia' in d and 'Sprawdzone ze źródłem' in d and '{@' not in d and '(z zajęć)' not in d)
        open(os.path.join(HERE, 't22-lecture.docx'), 'wb').write(open(await (await dl.value).path(), 'rb').read())
        cp = await page.evaluate("mdPlain(lectureMd(LECT.find(l=>l.id==='Ladm')))")
        ok('copy as text is clean', '⟪' not in cp and '(ustawa, art. 46)' in cp)
        await page.click('.eyebrow.linkish')
        async with page.expect_download() as dl: await page.click('[data-act=script]')
        sd = zipfile.ZipFile(await (await dl.value).path()).read('word/document.xml').decode()
        ok('subject script uses the study version', '(ustawa, art. 46)' in sd and 'Sprawdzone ze źródłem' in sd)

        # ---------- topics from notes when there is no presentation ----------
        await page.click('.entry[data-id="Ladm2"]'); await page.click('[data-act=studyplan]'); await page.wait_for_selector('[data-act=studygo]', timeout=20000)
        p2 = await page.evaluate("PLANS['Ladm2'].topics.map(t=>({title:t.title, win:t.win}))")
        ok('without slides topics come from the class notes', [t['title'] for t in p2] == ['Funkcja policyjna', 'Reglamentacja', 'Alkohol'] and p2[2]['win'] == {'a': 5, 'b': 12}, p2)
        await page.click('[data-act=studycancel]')

        # ---------- 9. layout ----------
        await page.click('.back[data-act=home]'); await page.click('.entry[data-id="Ladm"]'); await page.wait_for_timeout(800)   # after the page entrance (0.56 s, slides 22 px sideways)
        ok('no horizontal scroll at 390 px (light)', await page.evaluate("document.documentElement.scrollWidth") <= 390)
        await page.screenshot(path=os.path.join(HERE, 't22-light.png'), full_page=True)
        await page.emulate_media(color_scheme='dark'); await page.wait_for_timeout(200)
        ok('no horizontal scroll at 390 px (dark)', await page.evaluate("document.documentElement.scrollWidth") <= 390)
        await page.screenshot(path=os.path.join(HERE, 't22-dark.png'), full_page=True)
        await page.click('.eyebrow.linkish'); await page.screenshot(path=os.path.join(HERE, 't22-course.png'), full_page=True)
        await page.click('.entry[data-id="Ladm"]'); lc = page.locator('#studymd .src-chip.k-law').first; await lc.evaluate('el => bookShow(el)'); await lc.click(); await page.wait_for_timeout(200)
        await page.screenshot(path=os.path.join(HERE, 't22-source.png'))
        rt = await roundtrip(page)
        ok('archive import keeps everything the app wrote', not rt, rt)
        ok('no page errors', not errs, errs)

        # ---------- offline layer keeps the PDF reader after first use ----------
        ctx3 = await b.new_context(); p3 = await ctx3.new_page()
        await p3.goto(URL); await p3.evaluate("navigator.serviceWorker.ready"); await p3.reload(); await p3.wait_for_function("!!navigator.serviceWorker.controller", timeout=15000)
        await p3.evaluate("loadPdfjs()"); await p3.wait_for_timeout(500)
        cached = await p3.evaluate("caches.keys().then(ks => caches.open(ks.find(k => k.startsWith('vendor-slucham-')))).then(c => c.keys()).then(rs => rs.map(r => r.url).filter(u => u.includes('vendor')))")
        ok('PDF reader cached after first use', any(u.endswith('pdf.min.mjs') for u in cached), cached)
        await b.close()
    print('\n%d/%d passed' % (sum(RES), len(RES)))
asyncio.run(main())
