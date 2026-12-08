"""v.67: sets of flashcards in "Powtórka". Each "Ułóż pytania" / "Nowy zestaw fiszek" is saved as a set ("Zestaw fiszek 2 · 5 pytań");
questions made before become "Zestaw fiszek 1". The "Powtórka" screen lists the sets instead of single questions; a set has its own
screen with its questions, "Uruchom fiszki" (each question once, a score at the end, "Powtórz błędne"), statistics (runs, last and
best score, per question answers, correct ones, the last 10 as dots), rename, Word/Anki of the set and delete. The subject's
"Powtórka" also lists the sets of its lectures. Nothing is dropped any more when new questions come. Serves the repo at
http://localhost:8766. T67_URL=<address> runs it against another copy."""
import asyncio, json, os, re
from playwright.async_api import async_playwright
import cspwait  # noqa: F401
from rt import roundtrip
_src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 't57.py'), encoding='utf-8').read()
exec(_src[_src.index('REFS = '):_src.index('async def main')])          # REFS, MD, items_for: the same lecture and model replies as t57
for _r in REFS: _r.setdefault('key', '')        # as the app stores them
URL = os.environ.get('T67_URL', 'http://localhost:8766/index.html')
RES = []
def ok(n, c, e=''):
    print(('PASS ' if c else 'FAIL ') + n + (' | ' + str(e)[:300] if e != '' else '')); RES.append(bool(c))
C = 'Prawo cywilne'
OLD = [{'q': 'Stare pytanie %d?' % i, 'a': 'Stara odpowiedź %d.' % i, 'lv': 1, 'ty': 'fakt', 'r': [['Lw', 0]]} for i in range(3)]

async def main():
    async with async_playwright() as p:
        px = os.environ.get('HTTPS_PROXY') if URL.startswith('https:') else None
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'], proxy={'server': px} if px else None)
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, service_workers='block', reduced_motion='reduce', ignore_https_errors=bool(px))
        page = await ctx.new_page(); errs = []; dialogs = []
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.on('dialog', lambda d: (dialogs.append(d.message), asyncio.ensure_future(d.accept())))
        async def groq(route):
            j = json.loads(route.request.post_data or '{}'); sysm = j['messages'][0]['content']; u = j['messages'][1]['content']
            if 'surowym egzaminatorem' in sysm or sysm.startswith('Dostajesz pytania z odpowiedziami'):
                return await route.fulfill(status=500, body='{}')
            m = re.search(r'POZIOM: (ŁATWE|ŚREDNIE|TRUDNE)', sysm); lv = {'ŁATWE': 1, 'ŚREDNIE': 2, 'TRUDNE': 3}[m.group(1)] if m else 1
            ask = re.search(r'Liczba pytań: (\d+)', u).group(1)
            await route.fulfill(json={'choices': [{'message': {'content': json.dumps({'items': items_for(lv, ask, 0)}, ensure_ascii=False)}, 'finish_reason': 'stop'}], 'usage': {'total_tokens': 900}})
        await ctx.route('https://api.groq.com/**', groq)
        await page.goto(URL)
        await page.evaluate("localStorage.clear(); localStorage.setItem('slucham_cfg', JSON.stringify({sttKey:'gsk_FAKE', keyOk:true, studyMode:'flip', courses:{'Prawo cywilne':{}}})); localStorage.setItem('slucham_debug', JSON.stringify({tpm:1000000}))")
        await page.evaluate("new Promise(r => { const q = indexedDB.deleteDatabase('slucham'); q.onsuccess = q.onerror = q.onblocked = () => r(); })")
        await page.reload(); await page.wait_for_function('!!DB.db')
        L = {'id': 'Lw', 'course': C, 'startedAt': 1765000000000, 'status': 'done', 'notes': '## N\n- x', 'topic': 'Wady oświadczenia woli', 'transcript': [{'t': 0, 'text': 'x'}],
             'study': {'v': 1, 'state': 'done', 'topics': [{'title': 'Wady', 'slides': [], 'win': None, 'ck': [], 'done': True, 'md': MD}], 'refs': REFS},
             'quiz': {'at': 1765000000000, 'from': 'study', 'items': OLD}}
        await page.evaluate("async L => { await DB.put(L); }", L)
        await page.reload(); await page.wait_for_function('!!DB.db && LECT.length === 1')
        wide = "document.documentElement.scrollWidth <= innerWidth + 1"
        arg = "{kind:'lecture', id:'Lw'}"

        # 1. questions from before: "Zestaw fiszek 1", saved at start
        st = await page.evaluate("(async () => { const L = (await DB.all()).find(l => l.id === 'Lw'); return [L.quiz.items.every(it => it.id), L.quiz.sets.map(s => [s.title, s.ids.length])]; })()")
        ok('old questions become "Zestaw fiszek 1" (saved at start)', st == [True, [['Zestaw fiszek 1', 3]]], st)
        await page.evaluate("go('quiz', %s)" % arg); await page.wait_for_timeout(500)
        ok('"Powtórka": a set card instead of single questions', await page.locator('.set-card').count() == 1 and await page.locator('.qcard').count() == 0 and 'Zestaw fiszek 1' in await page.inner_text('.set-card') and '3 pytania' in await page.inner_text('.set-card'))
        ok('"Powtórka": "Nowy zestaw fiszek" and "Ucz się" stay', await page.locator('.set-new button').count() == 1 and await page.locator('[data-act=studyon]').count() == 1)
        ok('no horizontal scroll (390 px)', await page.evaluate(wide))
        await page.screenshot(path='/tmp/t67_powtorka.png', full_page=True)

        # 2. a new batch is a new set; nothing old is dropped
        await page.evaluate("(() => { const a = %s; QPICK_LV[qKey(a)] = 1; QPICK_N[qKey(a)] = 5; })()" % arg)
        await page.evaluate("makeQuiz(%s)" % arg)
        await page.wait_for_function("!document.querySelector('#msg') || !/Układam/.test(document.querySelector('#msg').textContent)", timeout=20000); await page.wait_for_timeout(300)
        q = await page.evaluate("(() => { const q = LECT[0].quiz; return [q.items.length, q.sets.map(s => [s.title, s.ids.length]), document.querySelector('#toast').innerText]; })()")
        ok('new questions: "Zestaw fiszek 2" with 5, the old 3 kept', q[0] == 8 and q[1] == [['Zestaw fiszek 1', 3], ['Zestaw fiszek 2', 5]], q)
        ok('toast names the new set', 'Nowy zestaw „Zestaw fiszek 2”' in q[2], q[2])
        ok('newest set first on the screen', (await page.locator('.set-card b').all_inner_texts())[:2] == ['Zestaw fiszek 2', 'Zestaw fiszek 1'])

        # 3. the set's own screen
        await page.locator('.set-card', has_text='Zestaw fiszek 2').click(); await page.wait_for_timeout(500)
        txt = await page.inner_text('#app')
        ok('set screen: title, "Uruchom fiszki · 5 pytań", 5 questions marked "nowe"', 'Zestaw fiszek 2' in txt and 'Uruchom fiszki · 5 pytań' in txt and await page.locator('.qcard').count() == 5 and await page.locator('.qs-badge', has_text='nowe').count() == 5, txt[:300])
        ok('set screen: stats waiting for the first run', 'Wyniki pojawią się po pierwszym rozwiązaniu' in txt)
        ok('no horizontal scroll on the set screen', await page.evaluate(wide))
        await page.screenshot(path='/tmp/t67_set.png', full_page=True)

        # 4. a run: each question once, then the score
        await page.uncheck('#setshuf')
        await page.click('[data-act=setrun][data-m=all]'); await page.wait_for_timeout(300)
        ok('run: "Pytanie 1 z 5"', 'Pytanie 1 z 5' in await page.inner_text('.mini-h'))
        order = await page.evaluate("RUN.ids.slice()")
        ok('without shuffle: the set order', order == await page.evaluate("LECT[0].quiz.sets[1].ids.slice()"))
        for i, g in enumerate([3, 3, 1, 3, 1]):
            await page.click('[data-act=flip]'); await page.wait_for_timeout(120)
            await page.click('.fc-grade [data-act=grade][data-g="%d"]' % g); await page.wait_for_timeout(250)
        txt = await page.inner_text('#app')
        ok('score: 3 z 5 (60%), "Powtórz błędne (2)"', '3 z 5' in txt and '(60%)' in txt and 'Powtórz błędne (2)' in txt and 'Błędne w tym podejściu' in txt, txt[:400])
        await page.screenshot(path='/tmp/t67_fin.png', full_page=True)
        s2 = await page.evaluate("(() => { const q = LECT[0].quiz, S = q.sets[1]; return [S.runs.map(r => [r.n, r.k]), S.ids.map(id => q.items.find(it => it.id === id).st)]; })()")
        ok('run saved, per question: answers, correct, last ones', s2[0] == [[5, 3]] and [x['n'] for x in s2[1]] == [1] * 5 and [x['h'] for x in s2[1]] == ['1', '1', '0', '1', '0'], s2)
        await page.click('[data-act=setrun][data-m=wrong]'); await page.wait_for_timeout(300)
        ok('"Powtórz błędne": a run of the 2 wrong ones', 'Pytanie 1 z 2' in await page.inner_text('.mini-h') and await page.evaluate("RUN.ids.slice()") == [order[2], order[4]])
        for g in (3, 3):
            await page.click('[data-act=flip]'); await page.wait_for_timeout(120)
            await page.click('.fc-grade [data-act=grade][data-g="%d"]' % g); await page.wait_for_timeout(250)
        ok('second run: 2 z 2', '2 z 2' in await page.inner_text('#app') and await page.locator('[data-act=setrun][data-m=wrong]').count() == 0)
        await page.click('.set-btns [data-act=setend]'); await page.wait_for_timeout(300)
        tiles = await page.locator('.set-tile').all_inner_texts()
        ok('stats: 2 runs, last 100%, best 100%', [t.split('\n')[0] for t in tiles][:3] == ['2', '100%', '100%'], tiles)
        ok('stats: runs listed, newest first', (await page.locator('.set-run b').all_inner_texts()) == ['2/2', '3/5'])
        ok('no "ostatnio źle" button after both were fixed', await page.locator('[data-act=setrun][data-m=bad]').count() == 0)
        await page.click('[data-act=setsort][data-v=weak]'); await page.wait_for_timeout(200)
        first = await page.locator('.qcard .qs-badge').first.inner_text()
        ok('"Najsłabsze": the questions answered wrong once come first', first == '1/2', first)
        await page.locator('.qcard').first.locator('summary').click(); await page.wait_for_timeout(150)
        line = await page.locator('.qcard[open] .qs-line').inner_text()
        ok('per question: answers, correct %, last answer, dots', 'Odpowiedzi: 2' in line and 'dobrze 1 (50%)' in line and 'ostatnio dobrze' in line and await page.locator('.qcard[open] .qs-dots i').count() == 2, line)

        # 5. "ostatnio źle" and an interrupted run
        await page.click('[data-act=setrun][data-m=all]'); await page.wait_for_timeout(300)
        await page.click('[data-act=flip]'); await page.wait_for_timeout(120); await page.click('.fc-grade [data-act=grade][data-g="1"]'); await page.wait_for_timeout(250)
        await page.click('header [data-act=setend]'); await page.wait_for_timeout(300)
        ok('interrupted run: not counted as a result, the answer is', await page.evaluate("LECT[0].quiz.sets[1].runs.length") == 2 and 'Tylko te, które ostatnio były źle (1)' in await page.inner_text('#app'))

        # 6. rename, reload, export
        await page.click('[data-act=setren]'); await page.fill('#setname', 'Kolokwium – wady oświadczenia'); await page.click('[data-act=setrensave]'); await page.wait_for_timeout(300)
        ok('rename', 'Kolokwium – wady oświadczenia' in await page.inner_text('h1.page-title'))
        md = await page.evaluate("quizMd(VIEW.arg)")
        ok('Word of the set: its title and its 5 questions only', 'Kolokwium – wady oświadczenia' in md and md.count('\n## ') == 5, md.count('\n## '))
        await page.reload(); await page.wait_for_function('!!DB.db && LECT.length === 1')
        k = await page.evaluate("(() => { const q = LECT[0].quiz; return [q.sets.map(s => [s.title, s.runs.length]), q.items.filter(it => it.st).length]; })()")
        ok('after reload: names, runs and answers kept', k == [[['Zestaw fiszek 1', 0], ['Kolokwium – wady oświadczenia', 2]], 5], k)
        rt = await roundtrip(page); ok('archive import keeps sets and stats', rt == [], rt)

        # 7. the subject's "Powtórka" lists the sets of its lectures
        await page.evaluate("go('quiz', {kind:'course', course:'Prawo cywilne'})"); await page.wait_for_timeout(500)
        ok('subject "Powtórka": both sets of the lecture, with its title', await page.locator('.set-card').count() == 2 and 'Wady oświadczenia woli' in await page.inner_text('.set-card >> nth=0') and 'Zestawy fiszek z wykładów' in await page.inner_text('#app'))
        await page.locator('.set-card', has_text='Zestaw fiszek 1').click(); await page.wait_for_timeout(400)
        ok('opened from the subject', 'Zestaw fiszek 1' in await page.inner_text('h1.page-title'))
        await page.click('header [data-act=quiz]'); await page.wait_for_timeout(400)
        ok('back goes to the subject\'s "Powtórka"', await page.evaluate("[VIEW.name, VIEW.arg.kind]") == ['quiz', 'course'])

        # 8. delete a set: its questions go, the others stay
        await page.locator('.set-card', has_text='Zestaw fiszek 1').click(); await page.wait_for_timeout(400)
        await page.click('[data-act=setdel]'); await page.wait_for_timeout(500)
        d = await page.evaluate("(() => { const q = LECT[0].quiz; return [q.items.length, q.sets.map(s => s.title), VIEW.name]; })()")
        ok('delete: asks, removes the set and its 3 questions', any('3 pytania znikną' in m for m in dialogs) and d == [5, ['Kolokwium – wady oświadczenia'], 'quiz'], [dialogs, d])

        ok('no page errors', errs == [], errs)
        await b.close()
    print('%d/%d passed' % (sum(RES), len(RES)))
    if not all(RES): raise SystemExit(1)
asyncio.run(main())
