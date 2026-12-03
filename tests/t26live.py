"""Manual: the real ISAP API (api.sejm.gov.pl) from the page – search, unified text, articles with superscript indexes.
Needs internet. Usage: python3 t26live.py [page address], default http://localhost:8766/index.html
(run python3 -m http.server 8766 in the repository root first), e.g. https://suchoklatens.github.io/S-ucham/ for the live site.
Uses the HTTPS_PROXY of the environment when there is one."""
import asyncio, os, sys
from playwright.async_api import async_playwright
import cspwait  # noqa: F401
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8766/index.html'
RES = []
def ok(n, c, e=''):
    print(('PASS ' if c else 'FAIL ') + n + (' | ' + str(e)[:300] if e != '' else '')); RES.append(bool(c))
ONE = r"""async (eli) => {
  const rec = await isapDownload(eli, 'Test ISAP', '', null), ch = await DB.byIndex('mchunks', 'mid', rec.id), a = ch.filter(c => c.art);
  const sup = a.filter(c => new RegExp(SUP_RE).test(c.art));
  const r = {name:rec.name, what:rec.isap.what, arts:new Set(a.map(c => c.art)).size, sup:sup.length, ex:sup.slice(0, 2).map(c => c.text.slice(0, 50)),
             brackets:ch.filter(c => /\d\[\d/.test(c.text)).length, a415:(a.find(c => c.art === '415') || {}).text || ''};
  await deleteMaterial(rec.id); return r; }"""
async def main():
    async with async_playwright() as p:
        px = os.environ.get('HTTPS_PROXY') or os.environ.get('https_proxy')
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'], proxy={'server': px, 'bypass': 'localhost,127.0.0.1'} if px else None)
        ctx = await b.new_context(service_workers='block', ignore_https_errors=bool(px))
        page = await ctx.new_page(); errs = []; csp = []
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.on('console', lambda m: csp.append(m.text) if 'Content Security Policy' in m.text else None)
        await page.goto(URL); await page.wait_for_function("!!DB.db")
        ok('page version', True, await page.evaluate("APP_VERSION"))
        found = await page.evaluate("(async () => { const j = await eliGet('/acts/search?' + new URLSearchParams({title:'kodeks pracy', publisher:'DU', limit:'500'})); return isapRank(j.items, 'kodeks pracy').map(a => a.ELI + ' ' + eliShort(a.title)); })()")
        ok('search "kodeks pracy": the code first, no amending acts', found[:1] == ['DU/1974/141 Kodeks pracy'] and not any('zmianie' in f for f in found), found)
        kc = await page.evaluate(ONE, 'DU/1964/93')
        ok('Kodeks cywilny: unified text, > 1000 articles, art. 415', kc['what'] == 'tekst ujednolicony' and kc['arts'] > 1000 and kc['a415'].startswith('Art. 415. Kto z winy swej wyrządził drugiemu szkodę'), kc)
        kp = await page.evaluate(ONE, 'DU/1974/141')
        ok('Kodeks pracy: articles with superscript indexes (art. 22¹ …)', kp['sup'] > 100 and kp['brackets'] == 0, kp)
        kon = await page.evaluate(ONE, 'DU/1997/483')
        ok('Konstytucja: 243 articles', kon['arts'] == 243 and kon['name'] == 'Konstytucja Rzeczypospolitej Polskiej', kon)
        ok('no page errors', not errs, errs)
        ok('no CSP violations', not csp, csp)
        await b.close()
    print('%d/%d passed' % (sum(RES), len(RES)))
asyncio.run(main())
