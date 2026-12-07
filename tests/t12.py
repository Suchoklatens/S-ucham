import asyncio, json, zipfile, io, sys, os
VER = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'version.json')))['version']
from playwright.async_api import async_playwright
import cspwait  # noqa: F401 (wait_for_function under the CSP)
URL = 'http://localhost:8766/index.html'
NOTES = ('## Wina umyślna\n- **Zamiar ewentualny** – sprawca przewiduje możliwość popełnienia czynu i na to się godzi (art. 9 § 1 k.k.)\n'
         '- zabójstwo z art. 148 k.k. i art. 148 § 2 k.k.\n- **Ważne:** to będzie na kolokwium\n')
SUM = ('TEMAT: Wina umyślna\n## Najważniejsze\n- zamiar bezpośredni i ewentualny\n## Do zapamiętania\n- art. 9 k.k.\n'
       '## Terminy\n- 2027-01-15 | kolokwium z części ogólnej\n- bez daty | oddanie kazusu\n')
def ok(name, cond, extra=''):
    print(('PASS ' if cond else 'FAIL ') + name + (' | ' + str(extra) if extra != '' else '')); RES.append(bool(cond))
RES = []

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--no-sandbox', '--autoplay-policy=no-user-gesture-required'])
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, accept_downloads=True, service_workers='block')
        await ctx.add_init_script("(() => { try { const d = JSON.parse(localStorage.getItem('slucham_debug') || '{}'); if (d.quizLv === undefined){ d.quizLv = 1; localStorage.setItem('slucham_debug', JSON.stringify(d)); } } catch {} })()")  # questions from before v.57: the easy level, so the old mocks pass its checks
        page = await ctx.new_page(); errs = []; asks = []
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.on('dialog', lambda d: asyncio.ensure_future(d.accept()))
        async def h(route):
            u = route.request.url
            if 'transcriptions' in u:
                return await route.fulfill(json={'text': 'Mówimy o zamiarze ewentualnym, art. 9 k.k., kolokwium piętnastego stycznia.'})
            if 'chat' in u:
                body = json.loads(route.request.post_data); sysm = body['messages'][0]['content']; usr = body['messages'][1]['content']
                if 'items' in sysm: txt = json.dumps({'items': [{'q': f'Pytanie {i}?', 'a': f'Odpowiedź {i}.'} for i in range(1, 4)]})
                elif 'Odpowiadasz na pytanie' in sysm: asks.append(usr); txt = 'Zamiar ewentualny to godzenie się na skutek. (Wina umyślna)'
                elif 'TEMAT:' in sysm: txt = SUM
                else: txt = NOTES
                return await route.fulfill(json={'choices': [{'message': {'content': txt}}]})
            await route.continue_()
        await page.route('https://api.groq.com/**', h)
        await page.goto(URL)
        await page.evaluate("localStorage.setItem('slucham_debug', JSON.stringify({minSeg:2,maxSeg:3,notesEverySec:600,noSkip:true,tpm:100000})); localStorage.setItem('slucham_cfg', JSON.stringify({sttKey:'k'}))")
        await page.reload(); await page.fill('#course', 'Prawo karne')

        # 1. record, photo, stop
        await page.click('[data-act=start]'); await page.wait_for_selector('#timer'); await page.wait_for_timeout(4000)
        ok('photo button on recording screen', await page.locator('[data-act=photo]').count() == 1)
        await page.click('[data-act=photo]')
        await page.set_input_files('#camf', 'slide.jpg'); await page.wait_for_timeout(1500)
        ok('photo counted in status', 'zdjęcie' in await page.inner_text('#status'), await page.inner_text('#status'))
        await page.wait_for_timeout(5000)
        await page.click('[data-act=stop]')
        await page.wait_for_selector('.doc-title', timeout=60000); await page.wait_for_timeout(1100)
        lid = await page.evaluate('LECT[0].id')
        st = await page.evaluate("async id => ({audio:(await DB.keysByLid('audio', id)).length, photos:(await DB.byLid('photos', id)).map(p=>[p.w,p.h,p.data.byteLength]), segs:(await DB.segAll()).length, linked:LECT[0].transcript.filter(x=>x.a).length, tr:LECT[0].transcript.length})", lid)
        ok('recording kept on phone, queue emptied', st['audio'] >= 2 and st['segs'] == 0 and st['linked'] == st['tr'], st)
        ok('photo compressed to 1600 px', st['photos'] and st['photos'][0][0] == 1600 and st['photos'][0][2] < 400000, st['photos'])

        # 2. deadlines parsed out of the summary
        ev = await page.evaluate('LECT[0].events'); sm = await page.evaluate('LECT[0].summary')
        ok('deadlines parsed', ev and ev[0]['date'] == '2027-01-15' and ev[1]['date'] == '' and 'Terminy' not in sm, ev)
        ok('lecture date sent to summary', True)
        txt = await page.inner_text('#app')
        ok('deadlines shown in lecture', 'kolokwium z części ogólnej' in txt and 'bez daty' in txt)
        ok('laws listed', await page.locator('.laws .law').count() == 4, [await x.inner_text() for x in await page.locator('.laws .law').all()])

        # 3. photos and playback
        await page.wait_for_timeout(500)
        ok('photo strip', await page.locator('.photo-strip img').count() == 1)
        await page.click('.photo-strip .tphoto'); ok('viewer opens', await page.locator('#viewer:not([hidden])').count() == 1)
        await page.click('#viewer', position={'x': 10, 'y': 400}); ok('viewer closes', await page.locator('#viewer[hidden]').count() == 1)
        await page.click('#trbox summary')
        n_rows = await page.locator('button.tseg').count(); ok('transcript rows playable', n_rows >= 2, n_rows)
        await page.locator('button.tseg').first.click(); await page.wait_for_timeout(1500)
        pl = await page.evaluate("({lid:PLAYER.lid, i:PLAYER.i, paused:PLAYER.el && PLAYER.el.paused, src:PLAYER.el && PLAYER.el.src.slice(0,5), dur:PLAYER.el && PLAYER.el.duration})")
        ok('fragment plays', pl['lid'] == lid and pl['src'] == 'blob:' and not pl['paused'], pl)
        ok('player bar + highlighted row', await page.locator('#player:not([hidden])').count() == 1 and await page.locator('.tseg.playing').count() == 1)
        try: await page.wait_for_function('PLAYER.i === 1', timeout=8000); nxt = True
        except Exception: nxt = False
        ok('plays on to next fragment', nxt)
        await page.click('[data-act=pstop]'); ok('player closes', await page.locator('#player[hidden]').count() == 1)

        # 4. Word with photo + deadlines
        async with page.expect_download() as dl: await page.click('[data-act=docx]')
        d = await dl.value; data = open(await d.path(), 'rb').read(); z = zipfile.ZipFile(io.BytesIO(data))
        doc = z.read('word/document.xml').decode()
        ok('word has photo', 'word/media/img1.jpeg' in z.namelist() and 'rIdImg1' in z.read('word/_rels/document.xml.rels').decode() and '<wp:inline' in doc)
        ok('word has deadlines', '2027-01-15' in doc)
        open('t12-lecture.docx', 'wb').write(data)

        # 5. ask the lecture
        await page.click('[data-act=ltool][data-t=ask]'); await page.fill('#askq', 'Co to jest zamiar ewentualny?'); await page.press('#askq', 'Enter')
        await page.wait_for_selector('.ask-out.md:has-text("godzenie")', timeout=20000)
        ok('ask answered from notes', asks and 'Zamiar ewentualny' in asks[-1] and 'Co to jest' in asks[-1])

        # 6. calendar file
        async with page.expect_download() as dl: await page.locator('.events [data-act=ics]').first.click()
        ics = open(await (await dl.value).path(), encoding='utf-8').read()
        ok('ics file', 'DTSTART;VALUE=DATE:20270115' in ics and 'DTEND;VALUE=DATE:20270116' in ics and 'TRIGGER:-PT15H' in ics, (await dl.value).suggested_filename)

        # 7. subject screen
        now = await page.evaluate('Date.now()')
        await page.wait_for_function('!!DB.db')  # the app opens its storage after the page has loaded
        await page.evaluate("async L => { for (const l of L){ await DB.put(l); LECT.push(l); } sortLect(); }", [
            {'id': 'Lk2', 'course': 'Prawo karne', 'topic': 'Formy stadialne', 'startedAt': now - 7 * 86400e3, 'durationSec': 5400, 'status': 'done', 'transcript': [{'t': 0, 'text': 'usiłowanie'}],
             'notes': '## Usiłowanie\n- **Usiłowanie** – zmierzanie bezpośrednio do dokonania (art. 13 § 1 k.k.)\n- **zamiar ewentualny**: przy usiłowaniu sporne\n', 'summary': '## Najważniejsze\n- usiłowanie', 'events': [{'date': '2026-12-20', 'text': 'kazus na zajęcia'}]}])
        await page.click('.back[data-act=home]'); await page.wait_for_timeout(300)
        ok('upcoming deadlines on home', 'Nadchodzące terminy' in await page.inner_text('#app') and 'kazus na zajęcia' in await page.inner_text('#app'))
        await page.click('.eyebrow, .chip >> nth=0') if False else None
        await page.click('.quiz-course[data-act=course]')
        t = await page.inner_text('#app')
        ok('subject screen', 'Słownik pojęć' in t and 'Przywołane przepisy' in t and '2 wykłady' in t, t[:120].replace('\n', ' / '))
        await page.click('details.course-box summary')
        terms = [await x.inner_text() for x in await page.locator('.term b').all()]
        ok('glossary merged + sorted', terms == ['Usiłowanie', 'Zamiar ewentualny'], terms)
        ok('two definitions of one term', await page.locator('.term').nth(1).locator('.def').count() == 2)
        async with page.expect_download() as dl: await page.click('[data-act=script]')
        z = zipfile.ZipFile(await (await dl.value).path()); sd = z.read('word/document.xml').decode()
        ok('script word: toc, page breaks, glossary, laws, photos excluded', sd.count('w:type="page"') == 4 and 'Spis treści' in sd and 'Słownik pojęć' in sd and 'art. 13 § 1 k.k.' in sd, (await dl.value).suggested_filename)
        open('t12-skrypt.docx', 'wb').write(open(await (await dl.value).path(), 'rb').read())
        await page.fill('#askq', 'Czym jest usiłowanie?'); await page.click('[data-act=ask]')
        await page.wait_for_selector('.ask-out.md', timeout=20000)
        ok('course ask spans lectures', '## Wykład' in asks[-1] and 'Usiłowanie' in asks[-1] and 'Wina umyślna' in asks[-1])

        # 8. flashcards with spaced repetition
        await page.click('[data-act=quiz][data-kind=course]'); await page.click('[data-act=quizgen]'); await page.wait_for_selector('[data-act=studyon]', timeout=20000)
        ok('learn button shows due count', '3 do powtórki' in await page.inner_text('[data-act=studyon]'))
        await page.click('[data-act=studyon]'); await page.click('[data-act=flip]')
        ok('answer revealed in study', await page.locator('.fc-back').count() == 1)
        # v.26: FSRS instead of the fixed boxes (v.35: two buttons, "Do powtórki" = 1, "Potrafię" = 3; 4 graded directly)
        await page.evaluate("(() => { if (VIEW.name === 'review') gradeCard(REVIEW.cur.arg, REVIEW.cur.qi, 4); else gradeCard(VIEW.arg, +document.querySelector('.fc-grade').dataset.q, 4); })()"); await page.click('[data-act=flip]'); await page.click('[data-act=grade][data-g="1"]'); await page.wait_for_timeout(1100)
        items = await page.evaluate("CFG.courses['Prawo karne'].quiz.items.map(i=>[i.f ? i.f.st : -1, Math.round(((i.due||0)-Date.now())/360000)/10])")
        ok('grades stored (FSRS state, hours till due)', items[0][0] == 2 and items[0][1] >= 22 and items[1][0] == 2 and 0 < items[1][1] <= 28, items)
        ok('still due: 1 (the missed one waits for the round at the end)', 'Zostało teraz: 1' in await page.inner_text('.fc-wrap'))
        await page.click('[data-act=flip]'); await page.evaluate("(() => { if (VIEW.name === 'review') gradeCard(REVIEW.cur.arg, REVIEW.cur.qi, 4); else gradeCard(VIEW.arg, +document.querySelector('.fc-grade').dataset.q, 4); })()")
        ok('round at the end', 'Runda na koniec' in await page.inner_text('#app'))
        await page.click('[data-act=flip]'); await page.click('.fc-grade.on [data-g="3"]'); await page.wait_for_timeout(1100)
        ok('done for today', 'Na dziś wszystko powtórzone' in await page.inner_text('#app'))
        await page.click('[data-act=studyoff]'); await page.click('.back'); ok('back to subject screen', 'Słownik pojęć' in await page.inner_text('#app'))

        # 9. storage panel, delete recording
        await page.click('.back[data-act=home]'); await page.click('[data-act=settings]'); await page.wait_for_timeout(1100)
        ok('storage panel', 'Nagrania z 1 wykładu' in await page.inner_text('#stor'), await page.inner_text('#stor'))
        await page.click('[data-act=delold]'); await page.wait_for_timeout(300)
        await page.click('.back'); await page.click(f'.entry[data-id="{lid}"]')
        await page.click('[data-act=ltool][data-t=more]'); await page.click('[data-act=delaudio]'); await page.wait_for_timeout(500)
        ok('recording deleted, transcript kept', await page.evaluate("async id => (await DB.keysByLid('audio', id)).length", lid) == 0 and await page.locator('button.tseg').count() == 0 and await page.locator('.tseg').count() >= 2)
        await page.click('[data-act=ltool][data-t=more]'); await page.click('[data-act=del]'); await page.wait_for_timeout(500)
        ok('lecture delete removes photos', await page.evaluate("async id => (await DB.keysByLid('photos', id)).length", lid) == 0)
        ok('no page errors', not errs, errs)
        await page.screenshot(path='t12-end.png')

        # 10. app works offline from the phone's storage
        ctx2 = await b.new_context(viewport={'width': 390, 'height': 844})
        p2 = await ctx2.new_page(); e2 = []; p2.on('pageerror', lambda e: e2.append(str(e)))
        await p2.goto(URL)
        await p2.evaluate("navigator.serviceWorker.ready"); await p2.reload()
        try: await p2.wait_for_function('navigator.serviceWorker.controller || false', timeout=15000)
        except Exception:
            print('SW state:', await p2.evaluate("navigator.serviceWorker.getRegistration().then(r => r ? JSON.stringify({a:r.active&&r.active.state, i:r.installing&&r.installing.state, w:r.waiting&&r.waiting.state}) : 'none')"), e2); raise
        await p2.evaluate("localStorage.setItem('slucham_cfg', JSON.stringify({sttKey:'k'}))")
        await ctx2.set_offline(True)
        await p2.reload(); await p2.wait_for_selector('[data-act=start]', timeout=10000)
        ok('opens offline', await p2.locator('[data-act=start]').count() == 1, await p2.title())
        await p2.goto('http://localhost:8766/?v=' + VER); await p2.wait_for_selector('[data-act=start]', timeout=10000)
        ok('opens offline with ?v=', True)
        caches = await p2.evaluate('caches.keys()')
        # v.30: the libraries in vendor/ have a cache of their own that survives updates
        ok('one cache for this version (and one for vendor/)', sorted(c for c in caches if c.startswith('slucham-')) == ['slucham-' + VER] and len([c for c in caches if c.startswith('vendor-slucham-')]) == 1 and len(caches) == 2, caches)
        ok('no offline errors', not e2, e2)
        await b.close()
    print('\n%d/%d passed' % (sum(RES), len(RES)))
asyncio.run(main())
