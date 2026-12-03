"""v.31: light / dark theme switch (Settings -> Wygląd, and the button on the home screen).
T31_URL=<address> runs it against another copy, e.g. the live site (through HTTPS_PROXY if set)."""
import asyncio, os
from playwright.async_api import async_playwright
import cspwait  # noqa: F401
URL = os.environ.get('T31_URL', 'http://localhost:8766/index.html')
RES = []
def ok(n, c, e=''):
    print(('PASS ' if c else 'FAIL ') + n + (' | ' + str(e)[:300] if e != '' else '')); RES.append(bool(c))
BG = "getComputedStyle(document.body).backgroundColor"
LIGHT, DARK = 'rgb(247, 244, 238)', 'rgb(20, 20, 21)'
STATE = """(() => ({attr:document.documentElement.getAttribute('data-theme'), bg:getComputedStyle(document.body).backgroundColor,
  scheme:getComputedStyle(document.documentElement).colorScheme, metas:[...document.querySelectorAll('meta[name=theme-color]')].map(m => [m.getAttribute('media'), m.getAttribute('content')]),
  stored:localStorage.getItem('slucham_theme')}))()"""

async def main():
    async with async_playwright() as p:
        px = os.environ.get('HTTPS_PROXY') if URL.startswith('https:') else None
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'], proxy={'server': px} if px else None)
        for system in ('light', 'dark'):
            ctx = await b.new_context(viewport={'width': 390, 'height': 844}, service_workers='block', color_scheme=system, ignore_https_errors=bool(px))
            page = await ctx.new_page(); errs = []; csp = []
            page.on('pageerror', lambda e: errs.append(str(e)))
            page.on('console', lambda m: csp.append(m.text) if 'Content Security Policy' in m.text else None)
            await page.goto(URL)
            await page.evaluate("localStorage.clear(); localStorage.setItem('slucham_cfg', JSON.stringify({sttKey:'k', keyOk:true}))"); await page.reload(); await page.wait_for_function('!!DB.db')
            other = 'dark' if system == 'light' else 'light'
            sys_bg, other_bg = (LIGHT, DARK) if system == 'light' else (DARK, LIGHT)
            st = await page.evaluate(STATE)
            ok(system + ': automatic by default, follows the system', st['attr'] is None and st['bg'] == sys_bg and st['stored'] is None, st)
            # home button: switches to the other theme at once
            lab = await page.get_attribute('[data-act=themetoggle]', 'aria-label')
            ok(system + ': home button says what it does', lab == ('Włącz tryb ciemny' if system == 'light' else 'Włącz tryb jasny'), lab)
            await page.click('[data-act=themetoggle]'); await page.wait_for_timeout(200)
            st = await page.evaluate(STATE)
            ok(system + ': button switches to ' + other, st['attr'] == other and st['bg'] == other_bg and st['stored'] == other and st['scheme'] == other, st)
            ok(system + ': top bar colour follows', all(m[0] is None and m[1] == ('#141415' if other == 'dark' else '#f7f4ee') for m in st['metas']), st['metas'])
            ok(system + ': button label updated', await page.get_attribute('[data-act=themetoggle]', 'aria-label') == ('Włącz tryb jasny' if other == 'dark' else 'Włącz tryb ciemny'))
            # survives a restart, and is there before the app script runs (no flash)
            await page.route('**/app.js*', lambda r: r.abort()); await page.reload(); await page.wait_for_timeout(300)
            st = await page.evaluate(STATE)
            ok(system + ': kept after restart, set before app.js (no flash)', st['attr'] == other and st['bg'] == other_bg, st)
            await page.unroute('**/app.js*'); await page.reload(); await page.wait_for_function('!!DB.db')
            # settings: three options, the current one marked; switching keeps a half-typed form
            await page.evaluate("go('settings')"); await page.wait_for_timeout(200)
            opts = await page.locator('.theme-seg button').all_inner_texts()
            ok(system + ': settings offer Automatycznie / Jasny / Ciemny', opts == ['Automatycznie', 'Jasny', 'Ciemny'] and await page.get_attribute('.theme-seg [data-t=%s]' % other, 'aria-checked') == 'true', opts)
            await page.fill('#sttKey', 'gsk_niezapisany')
            await page.click('.theme-seg [data-t=%s]' % system); await page.wait_for_timeout(200)
            st = await page.evaluate(STATE)
            ok(system + ': choosing ' + system + ' explicitly', st['attr'] == system and st['bg'] == sys_bg and st['stored'] == system, st)
            ok(system + ': typed text in the form stays', await page.input_value('#sttKey') == 'gsk_niezapisany' and await page.get_attribute('.theme-seg [data-t=%s]' % system, 'aria-checked') == 'true')
            await page.click('.theme-seg [data-t=auto]'); await page.wait_for_timeout(200)
            st = await page.evaluate(STATE)
            ok(system + ': back to automatic', st['attr'] is None and st['bg'] == sys_bg and st['stored'] is None and [m[0] for m in st['metas']] == ['(prefers-color-scheme: light)', '(prefers-color-scheme: dark)'], st)
            # automatic follows a change of the system setting while the app is open
            await page.emulate_media(color_scheme=other); await page.wait_for_timeout(200)
            ok(system + ': automatic follows the system live', await page.evaluate(BG) == other_bg)
            await page.emulate_media(color_scheme=system)
            # an explicit choice wins over the system
            await page.click('.theme-seg [data-t=%s]' % other); await page.emulate_media(color_scheme=system); await page.wait_for_timeout(200)
            ok(system + ': explicit choice wins over the system', await page.evaluate(BG) == other_bg)
            # dark-only colours (source chips, speakers, highlights) follow the explicit theme too
            chip = await page.evaluate("""(() => { const d = document.createElement('div'); d.innerHTML = '<span class="src-chip k-law">x</span><span class="spk s0">y</span>'; document.body.appendChild(d);
              const r = [getComputedStyle(d.firstChild).color, getComputedStyle(d.lastChild).color, getComputedStyle(document.documentElement).getPropertyValue('--hit').trim()]; d.remove(); return r; })()""")
            ok(system + ': extra colours follow the theme', (chip[0] == 'rgb(189, 184, 243)' and chip[2] == '#7EAAF0') if other == 'dark' else (chip[0] != 'rgb(189, 184, 243)' and chip[2] != '#7EAAF0'), chip)
            await page.evaluate("go('home')")
            ok(system + ': no page errors or CSP violations', not errs and not csp, [errs, csp])
            await ctx.close()
        await b.close()
    print('%d/%d passed' % (sum(RES), len(RES)))
if __name__ == '__main__':
    asyncio.run(main())
