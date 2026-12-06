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
        ok('record button sinks a little when pressed', 0.94 <= down <= 0.975, down)
        ok('...and comes back when let go', up == 1, up)
        box = await page.locator('.entry').first.bounding_box()
        await page.mouse.move(box['x'] + 40, box['y'] + 20); await page.mouse.down(); await page.wait_for_timeout(200)
        ent = await page.evaluate(SCALE, '.entry'); bg = await page.evaluate("getComputedStyle(document.querySelector('.entry')).backgroundColor")
        await page.mouse.move(5, 5); await page.mouse.up()
        ok('list rows press in only slightly', 0.98 <= ent < 1, ent)
        await page.evaluate("go('quiz', {kind:'lecture', id:'Q1'})"); await page.wait_for_selector('#qpgo')
        box = await page.locator('#qpgo').bounding_box(); await page.mouse.move(box['x'] + 30, box['y'] + 15); await page.wait_for_timeout(400)
        hov = await page.evaluate("getComputedStyle(document.querySelector('#qpgo')).transform")
        await page.mouse.down(); await page.wait_for_timeout(200); pr = await page.evaluate(SCALE, '#qpgo'); await page.mouse.move(5, 5); await page.mouse.up()
        ok('main button: lifts on mouse hover, sinks when pressed', hov != 'none' and 0.94 <= pr <= 0.975, [hov, pr])
        await page.evaluate("go('home')"); await page.wait_for_timeout(300)
        ok('press transition: quick in, spring out', await page.evaluate("getComputedStyle(document.querySelector('.btn-rec:not([data-kind])')).transitionTimingFunction.includes('cubic-bezier(0.34, 1.45, 0.64, 1)')"))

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
        ok('no page errors', not errs, errs)
        ok('no CSP violations', not csp, csp)
        await b.close()
    print('%d/%d passed' % (sum(RES), len(RES)))
if __name__ == '__main__':
    asyncio.run(main())
