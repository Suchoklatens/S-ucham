# v.45: kinds of flashcards – turn over, true/false, pick the answer, type it, match pairs.
import asyncio, json, os, re
from playwright.async_api import async_playwright
import cspwait  # noqa: F401
from rt import roundtrip

URL = os.environ.get('T45_URL', 'http://localhost:8766/index.html')
RES = []
def ok(n, c, e=''):
    print(('PASS ' if c else 'FAIL ') + n + (' | ' + str(e)[:300] if e != '' else '')); RES.append(bool(c))
ITEMS = [{'q': 'Pytanie numer %d?' % i, 'a': 'Odpowiedź numer %d to klucz %d.' % (i, i)} for i in range(1, 8)]
CUR = "(() => { const c = STUDY.cur; const it = quizTarget(c.arg).store.quiz.items[c.qi]; return {qi:c.qi, q:it.q, k:it.x && it.x.k, tf:STUDY.view && STUDY.view.tf, order:STUDY.view && STUDY.view.order, round:c.round}; })()"

async def main():
    px = os.environ.get('HTTPS_PROXY') if URL.startswith('https') else None
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'], proxy={'server': px} if px else None)
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, service_workers='block', ignore_https_errors=bool(px))
        await ctx.add_init_script("(() => { try { const d = JSON.parse(localStorage.getItem('slucham_debug') || '{}'); if (d.quizLv === undefined){ d.quizLv = 1; localStorage.setItem('slucham_debug', JSON.stringify(d)); } } catch {} })()")  # questions from before v.57: the easy level, so the old mocks pass its checks
        page = await ctx.new_page(); errs = []; csp = []
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.on('console', lambda m: csp.append(m.text) if 'Content Security Policy' in m.text else None)
        G = {'plus': 0, 'bad': False}
        async def g(route):
            j = json.loads(route.request.post_data or '{}'); sysm = j['messages'][0]['content']; u = j['messages'][1]['content']
            if sysm.startswith('Dostajesz pytania z odpowiedziami'):
                G['plus'] += 1
                if G['bad']: return await route.fulfill(json={'choices': [{'message': {'content': 'to nie jest JSON'}}], 'usage': {'total_tokens': 50}})
                out = []
                for m in re.finditer(r'^(\d+)\. (?:Poziom: \S+\n)?Pytanie: Pytanie numer (\d+)\?', u, re.M):
                    i, n = m.group(1), m.group(2)
                    out.append({'i': int(i), 'k': 'klucz ' + n, 'w': ['zły %s a' % n, 'zły %s b' % n, 'zły %s c' % n], 't': 'Prawdziwe zdanie %s.' % n, 'f': 'Fałszywe zdanie %s.' % n})
                G['last_n'] = len(out)
                return await route.fulfill(json={'choices': [{'message': {'content': json.dumps({'items': out})}}], 'usage': {'total_tokens': 800}})
            await route.fulfill(json={'choices': [{'message': {'content': '{}'}}], 'usage': {'total_tokens': 10}})
        await ctx.route('https://api.groq.com/**', g)
        await page.goto(URL)
        await page.evaluate("localStorage.clear(); localStorage.setItem('slucham_cfg', JSON.stringify({sttKey:'gsk_FAKE', keyOk:true, courses:{'K':{quiz:{at:1, from:'notes', items:%s}}}})); localStorage.setItem('slucham_debug', JSON.stringify({tpm:100000}))" % json.dumps(ITEMS))
        await page.reload(); await page.wait_for_function('!!DB.db')
        await page.evaluate("go('quiz', {kind:'course', course:'K'})")
        tiles = await page.locator('.mode-tile b').all_inner_texts()
        ok('flashcards screen: "Rodzaj fiszek" with six tiles above "Ucz się" (v.58: "Mieszane")', tiles == ['Fiszka do odwrócenia', 'Prawda czy fałsz', 'Wybierz odpowiedź', 'Wpisz odpowiedź', 'Połącz w pary', 'Mieszane rodzaje'] and await page.evaluate("(() => { const m = document.querySelector('.modes'), u = document.querySelector('[data-act=studyon]'); return !!(m.compareDocumentPosition(u) & Node.DOCUMENT_POSITION_FOLLOWING); })()"), tiles)
        await page.click('.mode-tile[data-m=match]')
        ok('a tile picks the kind (radio, remembered)', await page.get_attribute('.mode-tile[data-m=match]', 'aria-checked') == 'true' and await page.evaluate("CFG.studyMode") == 'match')
        await page.click('[data-act=studyon]'); await page.wait_for_timeout(200)
        ok('...and learning starts in it', await page.inner_text('.mode-seg button.on') == 'Pary')
        await page.click('[data-act=smode][data-m=flip]'); await page.click('[data-act=studyoff]'); await page.wait_for_timeout(100)
        ok('changed during learning: the tile follows', await page.get_attribute('.mode-tile[data-m=flip]', 'aria-checked') == 'true')
        await page.click('[data-act=studyon]')
        modes = await page.locator('.mode-seg button').all_inner_texts()
        ok('six kinds to choose from, "Fiszka" by default', modes == ['Fiszka', 'Prawda?', 'Wybór', 'Wpisz', 'Pary', ''] and await page.inner_text('.mode-seg button.on') == 'Fiszka', modes)
        ok('all six fit on a phone screen', await page.evaluate("(() => { const s = document.querySelector('.mode-seg'); return s.scrollWidth <= s.clientWidth + 1; })()"))

        # ---- true / false
        await page.click('[data-act=smode][data-m=tf]')
        await page.wait_for_selector('.sx-card [data-act=sans]', timeout=15000)
        ok('extras made once for the next questions (all 7 here)', G['plus'] == 1 and G['last_n'] == 7, G)
        ok('...and kept with the questions', await page.evaluate("CFG.courses.K.quiz.items.every(i => i.x && i.x.k && i.x.w.length === 3)"))
        c = await page.evaluate(CUR); st = await page.inner_text('.sx-q')
        ok('a sentence to judge', st == ('Prawdziwe zdanie' if c['tf'] else 'Fałszywe zdanie') + ' ' + c['q'].split()[-1].rstrip('?') + '.', [st, c])
        await page.click('[data-act=sans][data-v="%s"]' % ('1' if c['tf'] else '0')); await page.wait_for_timeout(200)
        ok('right: "Dobrze", the answer and "Dalej"', 'Dobrze' in await page.inner_text('.sx-res') and 'Odpowiedź numer' in await page.inner_text('.sx-ans') and await page.locator('.sx-next').count() == 1)
        await page.click('.sx-next'); await page.wait_for_timeout(250)
        ok('...confetti, like „Potrafię”', await page.evaluate("!!document.querySelector('.confetti')"))
        await page.wait_for_timeout(900)
        it1 = await page.evaluate("CFG.courses.K.quiz.items[%d]" % c['qi'])
        ok('...graded as known (two days from the morning)', it1.get('f') and it1['due'] == await page.evaluate("dayStart(Date.now() + 2 * 864e5)"), it1)
        c2 = await page.evaluate(CUR)
        ok('next question comes', c2['qi'] != c['qi'])
        await page.click('[data-act=sans][data-v="%s"]' % ('0' if c2['tf'] else '1')); await page.wait_for_timeout(200)
        res = await page.inner_text('.sx-res')
        ok('wrong: says which it was', ('prawdziwe' if c2['tf'] else 'fałszywe') in res and res.startswith('Nie'), res)
        await page.click('.sx-next'); await page.wait_for_timeout(250)
        ok('...the quiet note, like „Do powtórki”', 'Wróci na końcu nauki' in await page.evaluate("[...document.querySelectorAll('.back-note')].map(n => n.innerText).join()"))
        await page.wait_for_timeout(900)
        it2 = await page.evaluate("CFG.courses.K.quiz.items[%d]" % c2['qi'])
        ok('...back tomorrow and in the round at the end', it2['due'] == await page.evaluate("dayStart(Date.now() + 864e5)") and await page.evaluate("STUDY.again.some(x => x.qi === %d)" % c2['qi']), it2)

        # ---- pick the answer
        await page.click('[data-act=smode][data-m=mc]'); await page.wait_for_selector('.sx-list')
        c = await page.evaluate(CUR); opts = await page.locator('.sx-list .sx-opt').all_inner_texts()
        ok('four options, the right one among them', len(opts) == 4 and c['k'] in opts, opts)
        wrong = next(i for i, o in enumerate(opts) if o != c['k'])
        await page.click('.sx-list [data-v="%d"]' % wrong); await page.wait_for_timeout(200)
        ok('wrong pick crossed out, right one shown', await page.locator('.sx-list .sx-opt.bad').inner_text() == opts[wrong] and await page.locator('.sx-list .sx-opt.ok').inner_text() == c['k'])
        await page.click('.sx-next'); await page.wait_for_timeout(1100)
        c = await page.evaluate(CUR); opts = await page.locator('.sx-list .sx-opt').all_inner_texts()
        await page.click('.sx-list [data-v="%d"]' % opts.index(c['k'])); await page.wait_for_timeout(200)
        ok('right pick: "Dobrze"', 'Dobrze' in await page.inner_text('.sx-res'))
        await page.click('.sx-next'); await page.wait_for_timeout(1100)

        # ---- type it
        await page.click('[data-act=smode][data-m=type]'); await page.wait_for_selector('#sxin')
        c = await page.evaluate(CUR)
        await page.fill('#sxin', c['k'].replace('klucz', 'kluc')); await page.press('#sxin', 'Enter'); await page.wait_for_timeout(200)
        ok('a typo still counts (Enter checks)', 'Dobrze' in await page.inner_text('.sx-res'), await page.inner_text('.sx-card'))
        await page.click('.sx-next'); await page.wait_for_timeout(1100)
        await page.fill('#sxin', 'coś zupełnie innego'); await page.click('[data-act=sans][data-v=type]'); await page.wait_for_timeout(200)
        ok('a wrong answer: "Źle" and the right one', 'Źle' in await page.inner_text('.sx-res') and 'klucz' in await page.inner_text('.sx-ans b'))
        ov = page.locator('[data-act=sover]')
        ok('the override looks like a button (v.48)', 'btn' in (await ov.get_attribute('class')).split() and (await ov.bounding_box())['width'] > 300, await ov.get_attribute('class'))
        if os.environ.get('T45_SHOTS'): await page.screenshot(path='/tmp/t45_bad.png')
        await ov.click(); await page.wait_for_timeout(150)
        ok('"Miałem rację – zalicz" turns it into right', 'Dobrze' in await page.inner_text('.sx-res') and await page.get_attribute('.sx-next', 'data-g') == '3')
        ok('…and offers "Jednak źle – wlicz do powtórki"', 'wlicz do powtórki' in await page.inner_text('[data-act=sover]'), await page.inner_text('[data-act=sover]'))
        if os.environ.get('T45_SHOTS'): await page.screenshot(path='/tmp/t45_ok.png')
        await page.click('.sx-next'); await page.wait_for_timeout(1100)
        if await page.locator('#sxin').count():
            await page.click('[data-act=sans][data-v=dunno]'); await page.wait_for_timeout(150)
            ok('"Nie wiem": shows the answer, counts as not known, no override', 'Źle' in await page.inner_text('.sx-res') and await page.locator('[data-act=sover]').count() == 0)
            await page.click('.sx-next'); await page.wait_for_timeout(1100)

        # ---- pairs
        await page.evaluate("(() => { CFG.courses.K.quiz.items.forEach(i => { delete i.f; delete i.due; }); saveCfg(); STUDY.again = []; })()")
        await page.click('[data-act=smode][data-m=match]'); await page.wait_for_selector('.mx')
        nq = await page.locator('.mx-q').count(); na = await page.locator('.mx-a').count()
        ok('five questions and five short answers to pair', nq == 5 and na == 5, [nq, na])
        refs = await page.evaluate("STUDY.set.refs.map(r => CFG.courses.K.quiz.items[r.qi].x.k)")
        ans = await page.locator('.mx-a').all_inner_texts()
        await page.click('.mx-q[data-i="0"]'); await page.click('.mx-a:text-is("%s")' % refs[1]); await page.wait_for_timeout(100)
        ok('a wrong pair shakes and marks the question', await page.evaluate("STUDY.set.miss.includes(0) && STUDY.set.done.length === 0"))
        for i in range(5):
            await page.click('.mx-a:text-is("%s")' % refs[i]); await page.click('.mx-q[data-i="%d"]' % i); await page.wait_for_timeout(60)
        await page.wait_for_timeout(500)
        ok('answer first or question first, both work; pairs lock in', await page.evaluate("STUDY.set && STUDY.set.done.length === 5") or 'Od razu dobrze' in await page.inner_text('.sx-card'))
        ok('summary: right at once 4 of 5', 'Od razu dobrze: 4 z 5' in await page.inner_text('.sx-res'), await page.inner_text('.sx-card'))
        q0 = await page.evaluate("STUDY.set.refs[0].qi"); q1 = await page.evaluate("STUDY.set.refs[1].qi")
        await page.click('.sx-next'); await page.wait_for_timeout(1100)
        its = await page.evaluate("CFG.courses.K.quiz.items")
        ok('...the missed one tomorrow and in the round, the rest known', its[q0]['due'] == await page.evaluate("dayStart(Date.now() + 864e5)") and await page.evaluate("STUDY.again.some(x => x.qi === %d)" % q0) and its[q1]['due'] == await page.evaluate("dayStart(Date.now() + 2 * 864e5)"), [its[q0].get('due'), its[q1].get('due')])

        # ---- the round at the end in the chosen kind
        await page.evaluate("(() => { CFG.courses.K.quiz.items.forEach((i, n) => { if (!STUDY.again.some(x => x.qi === n)) i.due = Date.now() + 5 * 864e5; }); saveCfg(); })()")
        await page.click('[data-act=smode][data-m=mc]'); await page.wait_for_selector('.sx-list')
        c = await page.evaluate(CUR)
        ok('round at the end in the chosen kind', c['round'] and 'Runda na koniec' in await page.inner_text('.view'), c)
        opts = await page.locator('.sx-list .sx-opt').all_inner_texts(); await page.click('.sx-list [data-v="%d"]' % opts.index(c['k'])); await page.wait_for_timeout(150)
        await page.click('.sx-next'); await page.wait_for_timeout(1100)
        ok('...right: out of the round, done for today', 'Na dziś wszystko powtórzone' in await page.inner_text('.view') and await page.evaluate("STUDY.again.length === 0"))

        # ---- remembered, works in the review of the day, falls back when the model fails
        await page.reload(); await page.wait_for_function('!!DB.db')
        ok('kind remembered after restart', await page.evaluate("studyMode()") == 'mc')
        await page.evaluate("(() => { const q = CFG.courses.K.quiz; q.items.forEach(i => { i.due = Date.now() - 1000; }); q.items.push({q:'Pytanie numer 8?', a:'Odpowiedź numer 8 to klucz 8.'}); saveCfg(); go('review'); })()")
        await page.wait_for_selector('.mode-seg')
        ok('review of the day: same kinds', await page.locator('.sx-list .sx-opt').count() == 4 and await page.inner_text('.mode-seg button.on') == 'Wybór')
        G['bad'] = True
        await page.evaluate("(() => { const q = CFG.courses.K.quiz; q.items.forEach(i => { if (i.x) i.due = Date.now() + 5 * 864e5; }); saveCfg(); RENDER_STILL = true; render(); })()")
        await page.wait_for_selector('.sx-fail', timeout=15000)
        ok('model fails: a note and the plain card instead', 'nie da się teraz przygotować' in await page.inner_text('.sx-fail') and await page.locator('.fc[data-act=flip]').count() == 1)
        G['bad'] = False; await page.click('[data-act=sretry]'); await page.wait_for_selector('.sx-list', timeout=15000)
        ok('"Spróbuj jeszcze raz" gets it', await page.locator('.sx-list .sx-opt').count() == 4)

        rt = await roundtrip(page); ok('archive import keeps the extras', rt == [], rt)
        cq = await page.evaluate("cleanQuiz({items:[{q:'a', a:'b', x:{k:'k', w:['1', '2'], t:'t', f:'f'}}, {q:'c', a:'d', x:{k:'k', w:['1'], t:'t', f:'f'}}, {q:'e', a:'f', x:'zło'}]}).items.map(i => !!i.x)")
        ok('cleanQuiz keeps only complete extras', cq == [True, False, False], cq)
        ok('no page errors', not errs, errs)
        ok('no CSP violations', not csp, csp)
        await b.close()
    print('%d/%d passed' % (sum(RES), len(RES)))
if __name__ == '__main__':
    asyncio.run(main())
