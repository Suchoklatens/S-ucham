# v.42: buttons answer a touch – pressed scale, spring back, spinner while busy, nothing moves with reduced motion.
import asyncio, json, os, re
from playwright.async_api import async_playwright
import cspwait  # noqa: F401

URL = os.environ.get('T42_URL', 'http://localhost:8766/index.html')
RES = []
def ok(n, c, e=''):
    print(('PASS ' if c else 'FAIL ') + n + (' | ' + str(e)[:300] if e != '' else '')); RES.append(bool(c))
SCALE = "(sel => { const t = getComputedStyle(document.querySelector(sel)).transform; if (t === 'none') return 1; const m = t.match(/matrix\\(([^,]+)/); return m ? +(+m[1]).toFixed(3) : t; })"

async def main():
    px = os.environ.get('HTTPS_PROXY') if URL.startswith('https') else None
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'], proxy={'server': px} if px else None)
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, service_workers='block', ignore_https_errors=bool(px))
        await ctx.add_init_script("(() => { try { const d = JSON.parse(localStorage.getItem('slucham_debug') || '{}'); if (d.quizLv === undefined){ d.quizLv = 1; localStorage.setItem('slucham_debug', JSON.stringify(d)); } } catch {} })()")  # questions from before v.57: the easy level, so the old mocks pass its checks
        page = await ctx.new_page(); errs = []; csp = []
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.on('console', lambda m: csp.append(m.text) if 'Content Security Policy' in m.text else None)
        async def slow(route):
            await asyncio.sleep(1.5)
            await route.fulfill(json={'choices': [{'message': {'content': json.dumps({'items': [{'q': 'P%d?' % i, 'a': 'O%d.' % i} for i in range(5)]})}}], 'usage': {'total_tokens': 500}})
        await ctx.route('https://api.groq.com/**', slow)
        await page.goto(URL)
        await page.evaluate("localStorage.clear(); localStorage.setItem('slucham_cfg', JSON.stringify({sttKey:'gsk_FAKE', keyOk:true, courses:{'Karne':{}}})); localStorage.setItem('slucham_debug', JSON.stringify({tpm:100000}))")
        await page.reload(); await page.wait_for_function('!!DB.db')
        await page.evaluate("(async () => { const L = {id:'Q1', course:'Karne', topic:'Kara', startedAt:Date.now() - 864e5, status:'done', notes:'## Kara\\n- odpłata\\n- prewencja', transcript:[{t:0, text:'kara'}]}; LECT.push(L); await DB.put(L); go('home'); })()")
        await page.wait_for_timeout(500)

        # press and release
        await page.locator('.btn-rec:not([data-kind])').scroll_into_view_if_needed(); box = await page.locator('.btn-rec:not([data-kind])').bounding_box()
        await page.mouse.move(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2); await page.mouse.down(); await page.wait_for_timeout(200)
        down = await page.evaluate(SCALE, '.btn-rec:not([data-kind])')
        await page.mouse.move(5, 5); await page.mouse.up(); await page.wait_for_timeout(700)
        up = await page.evaluate(SCALE, '.btn-rec:not([data-kind])')
        ok('record button sinks firmly when pressed', 0.935 <= down <= 0.95, down)
        ok('...and comes back when let go', up == 1, up)
        box = await page.locator('.entry').first.bounding_box()
        await page.mouse.move(box['x'] + 40, box['y'] + 20); await page.mouse.down(); await page.wait_for_timeout(200)
        ent = await page.evaluate(SCALE, '.entry'); bg = await page.evaluate("getComputedStyle(document.querySelector('.entry')).backgroundColor")
        await page.mouse.move(5, 5); await page.mouse.up()
        ok('list rows press in less', 0.97 <= ent <= 0.98, ent)
        await page.evaluate("go('quiz', {kind:'lecture', id:'Q1'})"); await page.wait_for_selector('#qpgo')
        await page.locator('#qpgo').scroll_into_view_if_needed(); await page.wait_for_timeout(300); box = await page.locator('#qpgo').bounding_box(); await page.mouse.move(box['x'] + 30, box['y'] + 15); await page.wait_for_timeout(400)
        hov = await page.evaluate("getComputedStyle(document.querySelector('#qpgo')).transform")
        await page.mouse.down(); await page.wait_for_timeout(200); pr = await page.evaluate(SCALE, '#qpgo'); await page.mouse.move(5, 5); await page.mouse.up()
        ok('main button: lifts on mouse hover, sinks when pressed', hov != 'none' and 0.935 <= pr <= 0.95, [hov, pr])
        await page.evaluate("go('home')"); await page.wait_for_timeout(300)
        # a quick tap is still seen: down, a small overshoot, back
        await page.locator('.btn-rec:not([data-kind])').scroll_into_view_if_needed(); box = await page.locator('.btn-rec:not([data-kind])').bounding_box()
        await page.mouse.move(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2)
        await page.evaluate("window.__sc = []; const el = document.querySelector('.btn-rec:not([data-kind])'); const t0 = performance.now(); (function f(){ const m = getComputedStyle(el).transform.match(/matrix\\(([^,]+)/); __sc.push(m ? +m[1] : 1); if (performance.now() - t0 < 700) requestAnimationFrame(f); })();")
        await page.mouse.down(); await page.mouse.up(); await page.mouse.move(5, 5); await page.wait_for_timeout(800)
        sc = await page.evaluate("__sc")
        ok('a quick tap still shows the press and a springy return', min(sc) <= 0.95 and max(sc) >= 1.015 and abs(sc[-1] - 1) < 0.003, [round(min(sc), 3), round(max(sc), 3), sc[-1]])
        # page entrance only when the screen changes
        await page.evaluate("go('settings')"); c1 = await page.evaluate("document.querySelector('.view').className")
        await page.evaluate("go('home')"); c2 = await page.evaluate("document.querySelector('.view').className")
        await page.evaluate("render()"); c3 = await page.evaluate("document.querySelector('.view').className")
        ok('going deeper: the page comes in from the right', c1 == 'view enter nav-fwd', c1)
        ok('going back: from the left', c2 == 'view enter nav-back', c2)
        ok('a plain refresh of the same screen does not replay it', c3 == 'view', c3)
        an = await page.evaluate("(() => { go('settings'); const e = document.querySelector('.view').children[0]; const s = getComputedStyle(e); return [s.animationName, s.animationDuration]; })()")
        ok('entrance is slower and staggered', an[0] == 'page-in' and an[1] == '0.56s', an)
        await page.evaluate("go('home')")

        # busy spinner
        await page.evaluate("go('quiz', {kind:'lecture', id:'Q1'})"); await page.wait_for_selector('#qpgo')
        await page.click('#qpgo'); await page.wait_for_timeout(300)
        busy = await page.evaluate("(() => { const b = document.querySelector('#qpgo'); return b && [b.classList.contains('busy'), getComputedStyle(b, '::before').animationName, getComputedStyle(b).opacity]; })()")
        ok('a button that starts longer work shows a spinner (not faded out)', busy and busy[0] and busy[1] == 'btnspin' and busy[2] == '1', busy)
        await page.wait_for_function("quizCount(LECT.find(l => l.id === 'Q1').quiz) > 0", timeout=15000)
        ok('...gone when the work is done', await page.locator('.btn.busy').count() == 0)
        await page.evaluate("go('settings')"); await page.wait_for_timeout(300)
        await page.evaluate("document.querySelector('#qpgo') && 0")
        ok('a plain disabled button is not busy', await page.evaluate("(() => { const b = document.createElement('button'); b.className = 'btn'; document.querySelector('.view').appendChild(b); b.disabled = true; return !b.classList.contains('busy'); })()"))

        # keyboard focus ring
        await page.evaluate("go('home')"); await page.wait_for_timeout(300)
        await page.keyboard.press('Tab'); await page.keyboard.press('Tab')
        ring = await page.evaluate("(() => { const e = document.activeElement; const s = getComputedStyle(e); return [e.className, s.outlineStyle, s.outlineWidth]; })()")
        ok('keyboard focus shows a ring', ring[1] == 'solid' and ring[2] == '2px', ring)

        # reduced motion: colour only
        await page.emulate_media(reduced_motion='reduce'); await page.wait_for_timeout(200)
        await page.locator('.btn-rec:not([data-kind])').scroll_into_view_if_needed(); box = await page.locator('.btn-rec:not([data-kind])').bounding_box()
        await page.mouse.move(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2); await page.mouse.down(); await page.wait_for_timeout(200)
        rm = await page.evaluate(SCALE, '.btn-rec:not([data-kind])'); await page.mouse.move(5, 5); await page.mouse.up()
        ok('with reduced motion nothing scales', rm == 1, rm)
        # haptic tap on iPhone for the bigger actions (a hidden switch is toggled; nothing else changes)
        await page.emulate_media(reduced_motion='no-preference')
        ctx2 = await b.new_context(viewport={'width': 390, 'height': 844}, service_workers='block', user_agent='Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1', ignore_https_errors=bool(px))
        p2 = await ctx2.new_page(); p2.on('pageerror', lambda e: errs.append(str(e)))
        await p2.goto(URL); await p2.wait_for_function('!!DB.db')
        await p2.evaluate("localStorage.setItem('slucham_cfg', JSON.stringify({sttKey:'gsk', keyOk:true, courses:{'K':{quiz:{at:1, from:'notes', items:[{q:'A?', a:'B.'}, {q:'C?', a:'D.'}]}}}}))"); await p2.reload(); await p2.wait_for_function('!!DB.db')
        await p2.evaluate("window.__hap = 0; new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => { if (n.dataset && n.dataset.haptic) __hap++; }))).observe(document.body, {childList:true})")
        await p2.evaluate("go('quiz', {kind:'course', course:'K'})"); await p2.click('[data-act=studyon]'); await p2.click('[data-act=flip]'); await p2.wait_for_selector('.fc-grade.on')
        await p2.click('.fc-grade.on [data-g="3"]'); await p2.wait_for_timeout(1100)
        hp = await p2.evaluate("[__hap, document.querySelectorAll('[data-haptic]').length]")
        ok('iPhone: a light haptic tap on flip and answer, nothing left behind', hp == [2, 0], hp)
        ok('...and the answer still counts (the hidden switch does not get in the way)', await p2.evaluate("CFG.courses.K.quiz.items.some(i => i.f)"))
        await ctx2.close()
        ok('no page errors', not errs, errs)
        ok('no CSP violations', not csp, csp)
        await b.close()
    print('%d/%d passed' % (sum(RES), len(RES)))
if __name__ == '__main__':
    asyncio.run(main())
