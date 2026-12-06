"""v.32: presentations made of pictures – the text is read from each slide by the model that reads images.
Estimate before starting (time, tokens, share of the daily limit), work in the background, pause at the daily limit / while recording,
"Dokończ" later, slides attached to the lecture when done, everything else as with text slides. Groq is mocked.
T32_URL=<address> runs it against another copy, e.g. the live site (through HTTPS_PROXY if set)."""
import asyncio, base64, io, json, os, re, time
from PIL import Image, ImageDraw, ImageFont
from playwright.async_api import async_playwright
import cspwait  # noqa: F401
from rt import roundtrip
HERE = os.path.dirname(os.path.abspath(__file__)); FX = os.path.join(HERE, 'fixtures')
URL = os.environ.get('T32_URL', 'http://localhost:8766/index.html')
RES = []
def ok(n, c, e=''):
    print(('PASS ' if c else 'FAIL ') + n + (' | ' + str(e)[:300] if e != '' else '')); RES.append(bool(c))
FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'

def slide_png(title, body):
    im = Image.new('RGB', (1280, 720), 'white'); d = ImageDraw.Draw(im)
    d.text((80, 70), title, fill='black', font=ImageFont.truetype(FONT, 54))
    for i, line in enumerate(body): d.text((90, 200 + i * 60), line, fill='#222', font=ImageFont.truetype(FONT, 34))
    b = io.BytesIO(); im.save(b, 'PNG'); return base64.b64encode(b.getvalue()).decode()
IMG = [('Wady oświadczenia woli', ['- błąd (art. 84 k.c.)', '- podstęp (art. 86 k.c.)', '- groźba (art. 87 k.c.)']),
       ('Podstęp', ['- działanie umyślne', '- błąd nie musi być istotny']),
       ('Groźba', ['- bezprawna i poważna', '- obawa po stronie składającego']),
       ('Termin uchylenia się', ['- rok od wykrycia błędu (art. 88 § 2 k.c.)']),
       ('Pytania kontrolne', ['- kiedy podstęp osoby trzeciej?'])]
def deck_html(text_slides, img_slides):
    css = "<style>@page{size:1280px 720px;margin:0}body{margin:0}section{width:1280px;height:720px;page-break-after:always;font-family:sans-serif;box-sizing:border-box;padding:70px}h1{font-size:54px;margin:0 0 40px}li{font-size:34px}img{display:block;width:1280px;height:720px;margin:-70px}</style>"
    parts = ['<section><h1>%s</h1><ul>%s</ul></section>' % (t, ''.join('<li>%s</li>' % x for x in b)) for t, b in text_slides]
    parts += ['<section><img src="data:image/png;base64,%s"></section>' % slide_png(t, b) for t, b in img_slides]
    return '<html><head><meta charset="utf-8">' + css + '</head><body>' + ''.join(parts) + '</body></html>'
TEXT = [('Czynności prawne', ['oświadczenie woli', 'forma czynności']), ('Forma pisemna', ['podpis własnoręczny', 'art. 78 k.c.']),
        ('Forma dokumentowa', ['art. 77² k.c.', 'dokument']), ('Nieważność', ['art. 58 k.c.', 'sprzeczność z ustawą']),
        ('Pozorność', ['art. 83 k.c.', 'za zgodą drugiej strony']), ('Błąd', ['art. 84 k.c.', 'błąd istotny']), ('Zakończenie', ['dziękuję'])]

async def main():
    async with async_playwright() as p:
        px = os.environ.get('HTTPS_PROXY') if URL.startswith('https:') else None
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--no-sandbox'], proxy={'server': px} if px else None)
        # test decks: only pictures (5 slides), and 7 text slides + 5 picture slides
        mk = await b.new_page()
        await mk.set_content(deck_html([], IMG)); only = await mk.pdf(width='1280px', height='720px', print_background=True)
        await mk.set_content(deck_html(TEXT, IMG)); mixed = await mk.pdf(width='1280px', height='720px', print_background=True)
        await mk.set_content(deck_html(TEXT + [('Schemat', [])], IMG[:1])); few = await mk.pdf(width='1280px', height='720px', print_background=True)
        await mk.close()

        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, service_workers='block', ignore_https_errors=bool(px))
        page = await ctx.new_page(); errs = []; csp = []
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.on('console', lambda m: csp.append(m.text) if 'Content Security Policy' in m.text else None)
        page.on('dialog', lambda d: asyncio.ensure_future(d.accept()))
        G = {'calls': [], 'daily_after': None, 'reject': False, 'delay': 0}
        async def g(route):
            if '/audio/' in route.request.url:
                G['stt'] = G.get('stt', 0) + 1
                return await route.fulfill(json={'text': 'Dziś omówimy wady oświadczenia woli.', 'segments': [{'start': 0, 'end': 2, 'text': 'Dziś omówimy wady oświadczenia woli.'}]})
            j = json.loads(route.request.post_data or '{}'); msgs = j['messages']; u = msgs[1]['content']
            if isinstance(u, list):
                text = u[0]['text']; n = int(re.search(r'Slajd (\d+)', text).group(1))
                G['calls'].append({'n': n, 'model': j['model'], 'img': u[1]['image_url']['url'][:30], 'len': len(u[1]['image_url']['url']), 'sys': msgs[0]['content']})
                if G['delay']: await asyncio.sleep(G['delay'])
                if G['reject']: return await route.fulfill(status=400, json={'error': {'message': 'image input not supported'}})
                if G['daily_after'] is not None and len([c for c in G['calls'] if c['n']]) > G['daily_after']:
                    return await route.fulfill(status=429, json={'error': {'message': 'Rate limit reached for model `qwen/qwen3.8-27b` on tokens per day (TPD): Limit 200000, Used 199000. Please try again in 7m12s.'}})
                k = n - (len(TEXT) if n > len(TEXT) else 0) - 1
                t, body = IMG[k] if 0 <= k < len(IMG) else ('Pusty', [])
                return await route.fulfill(json={'choices': [{'message': {'content': t + '\n' + '\n'.join(body)}}], 'usage': {'total_tokens': 1200}})
            return await route.fulfill(json={'choices': [{'message': {'content': 'BRAK'}}]})
        await ctx.route('https://api.groq.com/**', g)
        await page.goto(URL)
        await page.evaluate("localStorage.clear(); localStorage.setItem('slucham_cfg', JSON.stringify({sttKey:'gsk_FAKE', keyOk:true, courses:{'Prawo cywilne':{}}})); localStorage.setItem('slucham_debug', JSON.stringify({tpm:100000, minSeg:2, maxSeg:3}))")
        await page.evaluate("new Promise(r => { const q = indexedDB.deleteDatabase('slucham'); q.onsuccess = q.onerror = q.onblocked = () => r(); })")
        await page.reload(); await page.wait_for_function('!!DB.db')
        now = int(time.time() * 1000)
        await page.evaluate("async L => { LECT.push(L); await DB.put(L); sortLect(); }", {'id': 'L1', 'course': 'Prawo cywilne', 'topic': 'Wady oświadczenia woli', 'startedAt': now - 3600000, 'status': 'done', 'notes': '## Wady\n- podstęp', 'transcript': [{'t': 0, 'text': 'Podstęp to wywołanie błędu.'}]})

        async def add(pdf, name, lecture=False):
            if lecture:
                await page.evaluate("go('lecture','L1')"); await page.click('[data-act=ltool][data-t=slides]'); await page.click('#matpanel [data-act=matadd]')
            else:
                await page.evaluate("go('course','Prawo cywilne')"); await page.click('#matpanel [data-act=matadd]')
            await page.set_input_files('#matf', {'name': name, 'mimeType': 'application/pdf', 'buffer': pdf})
            if not lecture: await page.click('[data-act=matkind][data-k=slides]')
            await page.click('[data-act=matgo]'); await page.wait_for_selector('.ocr-est, .mat-list .mat, .matform .err', timeout=30000)

        # ---- a deck with a few picture slides among text ones: added as before, nothing to read
        await add(few, 'kilka obrazow.pdf')
        ok('a few picture slides among text: added straight away, no question', await page.locator('.ocr-est').count() == 0 and await page.evaluate("MATS.length === 1 && !MATS[0].ocr") and not G['calls'])
        await page.evaluate("deleteMaterial(MATS[0].id)")

        # ---- the database has the new store
        ok('database v5 with a store for files being read', await page.evaluate("DB.db.version === 5 && DB.db.objectStoreNames.contains('mfiles')"))

        # ---- only pictures: the question with the estimate
        await add(only, 'same obrazy.pdf')
        est = await page.inner_text('.matform')
        ok('picture deck: explains and asks before using Groq', 'same obrazy' in est and 'Szacunek: ok.' in est and 'dziennego darmowego limitu' in est and not G['calls'], est)
        ok('...only "read" or "cancel" (no "add without them" when nothing has text)', await page.locator('[data-act=ocrgo]').count() == 1 and await page.locator('[data-act=ocrskip]').count() == 0 and '(5 slajdów)' in await page.inner_text('[data-act=ocrgo]'))
        e5 = await page.evaluate("ocrEstimate(5)"); e300 = await page.evaluate("ocrEstimate(300)")
        ok('estimate: 5 slides ~2 min, 4% of the day', e5['min'] == 2 and e5['days'] == 1 and e5['pct'] == 4, e5)
        ok('estimate: 300 slides over several days', e300['days'] == 3 and e300['min'] == 75 and e300['perDay'] == 125, e300)
        await page.evaluate("MAT_PENDING.ocr.need = Array.from({length:300}, (_, i) => i + 1); render()")
        big = await page.inner_text('.ocr-est')
        ok('big deck: warning that it takes days and stops at the limit', await page.locator('.ocr-est.big').count() == 1 and 'potrwa ok. 3 dni' in big and 'dokończysz' in big and 'ok. 125 slajdów' in big, big)
        await page.evaluate("MAT_PENDING.ocr.need = [1,2,3,4,5]; render()")
        await page.click('[data-act=ocrgo]')
        await page.wait_for_function("MATS.length === 1 && !MATS[0].ocr", timeout=60000); await page.wait_for_timeout(300)
        calls = [c['n'] for c in G['calls']]
        ok('every slide read once, with the image model and a JPEG', calls == [1, 2, 3, 4, 5] and all(c['model'] == 'qwen/qwen3.8-27b' and c['img'].startswith('data:image/jpeg;base64,') for c in G['calls']), calls)
        ok('instruction: copy faithfully, no descriptions', 'Przepisuj wiernie' in G['calls'][0]['sys'] and 'Nie opisuj zdjęć' in G['calls'][0]['sys'])
        ok('pictures small enough (under 400 kB each)', max(c['len'] for c in G['calls']) < 400 * 1024 * 4 / 3, max(c['len'] for c in G['calls']))
        m = await page.evaluate("MATS[0]")
        ch = await page.evaluate("DB.byIndex('mchunks','mid',MATS[0].id).then(c => c.map(x => [x.slide, x.label, x.title, x.text]))")
        ok('slides saved as text, in order, with titles', [c[0] for c in ch] == [1, 2, 3, 4, 5] and ch[1][2] == 'Podstęp' and 'błąd nie musi być istotny' in ch[1][3] and ch[0][1] == 'slajd 1', ch[:2])
        ok('material ready, marked as read from pictures, PDF removed', m['chunks'] == 5 and m['fromImages'] == 5 and 'tekst odczytany z obrazów' in await page.inner_text('#matpanel') and await page.evaluate("DB.get('mfiles', MATS[0].id).then(x => !x)"), m)
        ok('real cost per slide learned', await page.evaluate("CFG.ocrTok") == 1200)
        ok('usable like other slides (free slides of the subject)', await page.evaluate("freeSlides('Prawo cywilne').length === 1"))
        await page.evaluate("deleteMaterial(MATS[0].id)")

        # ---- mixed deck from the lecture screen; daily limit in the middle; resume; attached to the lecture at the end
        G['calls'].clear(); G['daily_after'] = 2
        await add(mixed, 'mieszana.pdf', lecture=True)
        txt = await page.inner_text('.matform')
        ok('mixed deck: says how many slides are pictures, offers to skip them', '5 z 12 slajdów to same obrazy' in txt and await page.locator('[data-act=ocrskip]').count() == 1, txt)
        await page.click('[data-act=ocrgo]')
        await page.wait_for_function("MATS[0] && MATS[0].ocr && MATS[0].ocr.state === 'paused'", timeout=60000); await page.wait_for_timeout(300)
        m = await page.evaluate("MATS[0]")
        ok('daily limit: stops and keeps what was read', m['ocr']['done'] == 2 and m['ocr']['err'] == 'limit' and m['ocr']['todo'] == [10, 11, 12] and 'dzienny limit' in await page.inner_text('#toast'), m['ocr'])
        await page.evaluate("go('lecture','L1')"); await page.click('[data-act=ltool][data-t=slides]')
        row = await page.inner_text('#matpanel')
        ok('lecture shows the paused slides with "Dokończ"', 'Wstrzymane na dzienny limit Groq: odczytano 2 z 5' in row and await page.locator('#matpanel [data-act=ocrresume]').count() == 1, row)
        ok('not used for notes until complete', await page.evaluate("!slidesFor(LECT[0]) && freeSlides('Prawo cywilne').length === 0"))
        await page.reload(); await page.wait_for_function('!!DB.db')
        ok('kept after closing the app (state, text slides, file)', await page.evaluate("(async () => MATS[0].ocr.done === 2 && (await DB.byIndex('mchunks','mid',MATS[0].id)).length === 9 && !!(await DB.get('mfiles', MATS[0].id)))()"))
        G['daily_after'] = None
        await page.evaluate("go('lecture','L1')"); await page.click('[data-act=ltool][data-t=slides]'); await page.click('#matpanel [data-act=ocrresume]')
        await page.wait_for_function("MATS[0] && !MATS[0].ocr", timeout=60000); await page.wait_for_timeout(300)
        calls = [c['n'] for c in G['calls']]
        ok('resume reads only the rest', calls == [8, 9, 10, 10, 11, 12], calls)
        ch = await page.evaluate("DB.byIndex('mchunks','mid',MATS[0].id).then(c => c.map(x => [x.slide, x.title, !!x.ocr]))")
        ok('text slides and read slides together, in slide order', [c[0] for c in ch] == list(range(1, 13)) and ch[0] == [1, 'Czynności prawne', False] and ch[8] == [9, 'Podstęp', True], ch)
        ok('attached to the lecture it was added for', await page.evaluate("slidesFor(LECT[0]) && slidesFor(LECT[0]).id === MATS[0].id"))
        tt = await page.evaluate("(async () => { const ch = await matChunks([MATS[0].id]); return groupSlides(ch).map(t => t.title); })()")
        ok('topics for "Do nauki" come from the read slides too', 'Podstęp' in tt and 'Forma pisemna' in tt, tt)
        terms = await page.evaluate("(async () => { for (const k of Object.keys(STT_TERMS)) delete STT_TERMS[k]; return sttTerms('Prawo cywilne', LECT[0]); })()")
        ok('speech-recognition terms include the read slides', any('podstęp' in t.lower() for t in terms), terms)

        # ---- stop, delete while reading, recording pauses it
        await page.evaluate("(async () => { for (const m of [...MATS]) await deleteMaterial(m.id); })()")
        G['calls'].clear(); G['delay'] = 0.6
        await add(only, 'druga.pdf'); await page.click('[data-act=ocrgo]')
        await page.wait_for_function("MATS[0] && MATS[0].ocr && MATS[0].ocr.done >= 1", timeout=30000)
        await page.click('#matpanel [data-act=ocrstop]')
        await page.wait_for_function("MATS[0].ocr.state === 'paused'", timeout=30000); await page.wait_for_timeout(300)
        n_stop = len(G['calls'])
        ok('"Przerwij" stops after the current slide', 'Przerwane: odczytano' in await page.inner_text('#matpanel') and n_stop <= 3, n_stop)
        await page.evaluate("go('home')"); await page.fill('#course', 'Prawo cywilne'); await page.click('[data-act=start]'); await page.wait_for_selector('#timer')
        await page.evaluate("void runOcr(MATS[0].id)"); await page.wait_for_timeout(2500)
        ok('while recording: waits, sends nothing', len(G['calls']) == n_stop and await page.evaluate("MATS[0].ocr.wait === 'rec' && matMeta(MATS[0]).includes('na czas nagrywania')"), [len(G['calls']), await page.evaluate("matMeta(MATS[0])")])
        await page.evaluate("stopRecording()"); await page.wait_for_function('!R', timeout=30000)
        for _ in range(100):
            if len(G['calls']) > n_stop: break
            await page.wait_for_timeout(200)
        ok('after recording it goes on', len(G['calls']) > n_stop, [len(G['calls']), n_stop, await page.evaluate("JSON.stringify(MATS[0] && MATS[0].ocr)")])
        await page.evaluate("go('course','Prawo cywilne')"); await page.wait_for_timeout(200)
        if await page.locator('#matpanel [data-act=matdel]').count() == 0:
            await page.click('#matpanel [data-act=ocrstop]'); await page.wait_for_function("MATS[0].ocr.state === 'paused'", timeout=30000); await page.evaluate("render()")
        mid = await page.evaluate("MATS[0].id")
        await page.click('#matpanel [data-act=matdel]'); await page.wait_for_timeout(800)
        ok('delete removes the slides, their text and the kept file', await page.evaluate("(async (id) => !MATS.length && !(await DB.byIndex('mchunks','mid',id)).length && !(await DB.get('mfiles', id)))(%s)" % json.dumps(mid)))
        G['delay'] = 0

        # ---- the model does not take images
        G['calls'].clear(); G['reject'] = True
        await add(only, 'trzecia.pdf'); await page.click('[data-act=ocrgo]')
        await page.wait_for_function("MATS[0] && MATS[0].ocr && MATS[0].ocr.state === 'paused'", timeout=30000); await page.wait_for_timeout(300)
        ok('model refuses images: clear message, can try again', 'nie przyjął obrazu slajdu' in await page.inner_text('#matpanel') and await page.locator('#matpanel [data-act=ocrresume]').count() == 1, await page.inner_text('#matpanel'))
        G['reject'] = False

        # ---- backups leave out slides still being read; scans of books still refused
        ok('backup leaves out slides still being read', await page.evaluate("(async () => { const z = await buildFullBackup(); return z.mats === 0; })()"))
        rt = await roundtrip(page); ok('archive import keeps every field the app writes', rt == [], rt)
        await page.evaluate("(async () => { for (const m of [...MATS]) await deleteMaterial(m.id); go('course','Prawo cywilne'); })()")
        await page.click('#matpanel [data-act=matadd]'); await page.set_input_files('#matf', os.path.join(FX, 'scan.pdf')); await page.click('[data-act=matkind][data-k=book]'); await page.click('[data-act=matgo]')
        await page.wait_for_selector('.matform .err', timeout=30000)
        ok('scanned book: still refused, says slides are read', 'skan' in await page.inner_text('.matform .err') and 'prezentacje złożone z obrazów odczyta' in await page.inner_text('.matform .err'))
        await page.click('[data-act=matcancel]')
        # ---- a big file: note before adding
        await page.click('#matpanel [data-act=matadd]')
        await page.set_input_files('#matf', {'name': 'duzy.pdf', 'mimeType': 'application/pdf', 'buffer': few + b'%' * (26 * 1048576)})
        note = await page.inner_text('.matform')
        ok('big file: note about time, and that text PDFs do not use Groq', 'Duży plik (26 MB)' in note and 'nie zużywa limitów Groq' in note, note)
        await page.click('[data-act=matcancel]')

        ok('no page errors', not errs, errs)
        ok('no CSP violations', not csp, csp)
        await b.close()
    print('%d/%d passed' % (sum(RES), len(RES)))
if __name__ == '__main__':
    asyncio.run(main())
