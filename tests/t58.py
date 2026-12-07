# v.58: "Mieszane" – each card draws its kind; how much of the answer a card shows.
import asyncio, json, os
from playwright.async_api import async_playwright
import cspwait  # noqa: F401

URL = os.environ.get('T58_URL', 'http://localhost:8766/index.html')
SHOTS = os.environ.get('T58_SHOTS')
RES = []
def ok(n, c, e=''):
    print(('PASS ' if c else 'FAIL ') + n + (' | ' + str(e)[:300] if e != '' else '')); RES.append(bool(c))

def item(i, **kw):
    it = {'q': 'Pytanie numer %d?' % i, 'a': 'Pełna odpowiedź numer %d. Drugie zdanie odpowiedzi.' % i, 'x': {'k': 'klucz %d' % i, 'w': ['zły a', 'zły b', 'zły c'], 't': 'Prawda %d.' % i, 'f': 'Fałsz %d.' % i}}
    it.update(kw); return it

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, service_workers='block')
        page = await ctx.new_page(); errs = []; csp = []
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.on('console', lambda m: csp.append(m.text) if 'Content Security Policy' in m.text else None)
        await ctx.route('https://api.groq.com/**', lambda r: r.fulfill(json={'choices': [{'message': {'content': '{"items":[]}'}}], 'usage': {'total_tokens': 10}}))
        items = [item(i) for i in range(6)]
        items.append(item(6, lv=3, ty='kaz', b='Pułapka.', q=' '.join(['Długi stan faktyczny kazusu.'] * 12) + ' Czy skutecznie?', a='Tak, skutecznie. Podstawa: art. 86. Fakty to potwierdzają.', x={'k': 'tak, skutecznie', 'w': ['nie', 'nie, po terminie', 'tak, ustnie'], 't': 'P.', 'f': 'F.'}))
        items.append({'q': 'Bez materiału?', 'a': 'Pełna odpowiedź bez klucza.'})
        items.append({'q': 'Trudne bez materiału?', 'a': 'Nie, po terminie. Termin biegnie od wykrycia. Minął.', 'lv': 3, 'ty': 'pul', 'b': 'Pułapka.',
                      's': [{'kind': 'law', 'name': 'Kodeks cywilny', 'label': 'art. 88', 'x': 'Art. 88. § 2. Uprawnienie do uchylenia się wygasa: w razie błędu – z upływem roku od jego wykrycia.'}]})
        cfg = {'sttKey': 'gsk_FAKE', 'keyOk': True, 'courses': {'K': {'quiz': {'at': 1, 'items': items}}}}
        await page.goto(URL)
        await page.evaluate("c => { localStorage.clear(); localStorage.setItem('slucham_cfg', JSON.stringify(c)); }", cfg)
        await page.reload(); await page.wait_for_function('!!DB.db')
        arg = "{kind:'course', course:'K'}"
        await page.evaluate("go('quiz', %s)" % arg); await page.wait_for_selector('.mode-tile')

        # ---- B. "Mieszane"
        ok('six kinds, "Mieszane" last', (await page.locator('.mode-tile b').all_inner_texts())[-1] == 'Mieszane rodzaje' and await page.locator('.mode-tile').count() == 6)
        await page.click('[data-act=smode][data-m=mix]'); await page.wait_for_timeout(150)
        await page.click('[data-act=studyon]'); await page.wait_for_selector('.mode-seg'); await page.wait_for_timeout(900)
        ok('bar: six kinds fit, "Mieszane" as an icon, nothing scrolls sideways', await page.locator('.mode-seg button').count() == 6 and await page.evaluate("document.documentElement.scrollWidth") <= 390 and await page.evaluate("(() => { const s = document.querySelector('.mode-seg'); return s.scrollWidth <= s.clientWidth + 1; })()") and await page.get_attribute('.mode-seg [data-m=mix]', 'aria-label') == 'Mieszane rodzaje')
        k1 = await page.evaluate("STUDY.mix && STUDY.mix.m"); await page.evaluate("RENDER_STILL = true; render(); render();")
        ok('the drawn kind stays after a render', k1 and await page.evaluate("STUDY.mix.m") == k1, k1)
        dist = await page.evaluate("""(() => { const a = %s, T = quizTarget(a), out = {}, bad = [];
          for (let n = 0; n < 60; n++) T.store.quiz.items.forEach((it, qi) => { STUDY.mix = null; const m = mixKind({arg:a, qi, it}); out[m] = (out[m] || 0) + 1;
            if (it.ty === 'kaz' && m === 'type') bad.push('kazus wpisz'); if (!hasX(it) && m !== 'flip') bad.push('bez materiału ' + m); if (m === 'match' || m === 'mix') bad.push(m); });
          STUDY.mix = null; return {out, bad}; })()""" % arg)
        ok('draws: at least three kinds, never pairs; a case never typed; no material → flashcard', len(dist['out']) >= 3 and not dist['bad'], dist)
        # answer in the drawn kind; the achievement counts the real kind
        await page.evaluate("(() => { STUDY.mix = null; const r = curRef(); STUDY.mix = {key:refKey(r), m:'tf'}; STUDY.view = STUDY.ans = null; RENDER_STILL = true; render(); })()")
        await page.wait_for_selector('.sx-two')
        before = await page.evaluate("(CFG.ach && CFG.ach.ev && CFG.ach.ev.modes && CFG.ach.ev.modes.tf) || 0")
        await page.click('[data-act=sans][data-v="1"]'); await page.wait_for_timeout(150)
        await page.click('.sx-next'); await page.wait_for_timeout(1300)
        ok('an answer counts for the drawn kind (true/false), not "mix"', await page.evaluate("CFG.ach.ev.modes.tf || 0") == before + 1 and not await page.evaluate("CFG.ach.ev.modes.mix"))
        ok('next card draws again', await page.evaluate("!!STUDY.mix") and await page.evaluate("STUDY.mix.key") != await page.evaluate("refKey({arg:%s, qi:0})" % arg))
        await page.click('[data-act=studyoff]'); await page.wait_for_selector('.alen')

        # ---- C. answer length
        ok('panel: three answer lengths, "Pełna" by default', await page.locator('.alen-seg button').all_inner_texts() == ['Krótka', 'Pełna', 'Z podstawą'] and 'Pełna' in await page.inner_text('.alen-seg .on'))
        await page.click('[data-act=alen][data-v=short]'); await page.wait_for_timeout(100)
        await page.evaluate("CFG.studyMode = 'flip'; saveCfg(); render()")
        await page.click('[data-act=studyon]'); await page.wait_for_selector('.fc')
        await page.click('.fc'); await page.wait_for_timeout(400)
        back = page.locator('.fc-back')
        want = await page.evaluate("shortAns(curRef().it)")
        ok('short: the short answer, the full one hidden', want and await page.inner_text('.fc-back .a-short') == want and not await page.locator('.fc-back .a-full').is_visible(), want)
        await page.click('.fc-back [data-act=afull]'); await page.wait_for_timeout(100)
        ok('…"Pokaż pełną odpowiedź" shows it without turning the card', await page.locator('.fc-back .a-full').is_visible() and (await page.evaluate("curRef().it.a"))[:20] in await back.inner_text() and await page.evaluate("document.querySelector('.fc').classList.contains('flipped')"))
        if SHOTS: await page.screenshot(path='/tmp/t58_short.png')
        r = await page.evaluate("""(() => { const T = quizTarget(%s), it = T.store.quiz.items;
          return {nox:ansHtml(it[7], true), hard:ansHtml(it[8], true)}; })()""" % arg)
        ok('short without the material: full answer; a hard one: its first sentence', 'Pełna odpowiedź bez klucza' in r['nox'] and 'a-more' not in r['nox'] and 'a-short">Nie, po terminie.' in r['hard'], r)
        await page.evaluate("CFG.ansLen = 'src'; saveCfg()")
        r = await page.evaluate("(() => { const it = quizTarget(%s).store.quiz.items; return {src:ansHtml(it[8], true), none:ansHtml(it[0], true)}; })()" % arg)
        ok('with the basis: the source fragment under the answer, with its label', 'a-src' in r['src'] and 'art. 88' in r['src'] and 'z upływem roku' in r['src'] and 'a-src' not in r['none'], r['src'][:200])
        await page.evaluate("(() => { STUDY.mix = null; const it = quizTarget(%s).store.quiz.items; STUDY.view = STUDY.ans = null; })()" % arg)
        await page.reload(); await page.wait_for_function('!!DB.db')
        ok('the choice stays after a restart', await page.evaluate("ansLen()") == 'src')
        await page.evaluate("CFG.studyMode = 'mc'; saveCfg(); go('quiz', %s)" % arg); await page.click('[data-act=studyon]'); await page.wait_for_selector('.sx-list')
        await page.click('.sx-list [data-act=sans] >> nth=0'); await page.wait_for_timeout(150)
        ok('other kinds: after the answer the same length applies', await page.locator('.sx-ans .a-src').count() + await page.locator('.sx-ans p').count() >= 1)
        if SHOTS: await page.screenshot(path='/tmp/t58_src.png')

        ok('no page errors', not errs, errs)
        ok('no CSP violations', not csp, csp)
        await b.close()
    print('%d/%d passed' % (sum(RES), len(RES)))

if __name__ == '__main__':
    asyncio.run(main())
