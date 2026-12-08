"""v.68: notes read like a book – screen-high pages, swipe / arrows / bar, jump to a typed page number, table of contents, "Czytaj ciągiem"."""
import asyncio, os, time
from playwright.async_api import async_playwright
import cspwait  # noqa: F401
URL = os.environ.get('T68_URL', 'http://localhost:8766/index.html')
RES = []
def ok(n, c, e=''):
    print(('PASS ' if c else 'FAIL ') + n + (' | ' + str(e)[:300] if e != '' else '')); RES.append(bool(c))

SECS = []
for i in range(1, 19):
    SECS.append('## Dział %d\n' % i + '\n'.join('- punkt %d.%d o zasadzie równego traktowania w zatrudnieniu i jej wyjątkach' % (i, j) for j in range(1, 7)))
TABLE = '## Porównanie\n| Instytucja | Przepis | Skutek |\n|---|---|---|\n' + '\n'.join('| Instytucja %d | art. %d KC | skutek prawny numer %d dla stron umowy |' % (k, 80 + k, k) for k in range(1, 41))
CALL = '> [!DEF] Długa definicja\n' + '\n'.join('> zdanie %d definicji, które jest dość długie, żeby zająć miejsce na stronie' % k for k in range(1, 36))
NOTES = '\n\n'.join(SECS[:9] + [TABLE] + SECS[9:13] + [CALL] + SECS[13:]) + '\n\n## Koniec\n- ostatni punkt z frazą jedynorożec'
N_LI = 18 * 6 + 1
TR = [{'t': i * 30, 'text': 'Fragment %d wykładu.' % i} for i in range(40)]

PAGES_JS = """(() => { const md = document.querySelector('.paper .md.book'); if (!md) return null; const B = md._bk;
  return {n:B.pages.length, p:B.p, H:B.H, hs:B.pages.map(x => x.scrollHeight), inert:B.pages.map(x => x.inert),
    last:B.pages.map(x => x.lastElementChild ? x.lastElementChild.tagName + '.' + x.lastElementChild.className : ''),
    li:md.querySelectorAll('.li').length, rows:md.querySelectorAll('.ntab tbody tr').length, tables:md.querySelectorAll('.ntab').length,
    heads:md.querySelectorAll('.ntab thead').length, calls:md.querySelectorAll('.call').length, cont:md.querySelectorAll('.call.cont').length,
    callLines:[...md.querySelectorAll('.call')].reduce((a, c) => a + c.children.length - 1, 0),
    bar:(document.querySelector('.bk-bar .bk-n') || {}).textContent, inp:(document.querySelector('.bk-in') || {}).value,
    h:md.offsetHeight, top:md.getBoundingClientRect().top}; })()"""

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, service_workers='block', has_touch=True, is_mobile=True)
        page = await ctx.new_page(); errs = []
        page.on('pageerror', lambda e: errs.append(str(e)))
        await page.goto(URL)
        await page.evaluate("localStorage.setItem('slucham_cfg', JSON.stringify({sttKey:'k', keyOk:true}))"); await page.reload(); await page.wait_for_function("!!DB.db")
        now = int(time.time() * 1000)
        L1 = {'id': 'Lb1', 'course': 'Prawo cywilne', 'topic': 'Wady oświadczenia woli', 'startedAt': now - 7200000, 'status': 'done', 'notes': NOTES, 'transcript': TR}
        L2 = {'id': 'Lb2', 'course': 'Prawo cywilne', 'topic': 'Krótki', 'startedAt': now - 3600000, 'status': 'done', 'notes': '## Wstęp\n- jeden punkt\n- drugi punkt', 'transcript': TR[:3]}
        study = '\n\n'.join('## Temat %d\n' % i + '\n'.join('- teza %d.%d z podręcznika {@0}' % (i, j) for j in range(1, 9)) + '\n\n?? Pytanie kontrolne %d? || Odpowiedź %d, która po rozwinięciu zajmuje miejsce.' % (i, i) for i in range(1, 9))
        L3 = {'id': 'Lb3', 'course': 'Prawo pracy', 'topic': 'Stosunek pracy', 'startedAt': now - 1800000, 'status': 'done', 'notes': '\n\n'.join(SECS[:8]), 'transcript': TR,
              'study': {'v': 1, 'state': 'done', 'topics': [{'title': 'T', 'slides': [], 'win': None, 'ck': [], 'done': True, 'md': study}],
                        'refs': [{'mid': 'M', 'key': 'M:1', 'kind': 'book', 'name': 'Podręcznik', 'label': 's. 1', 'x': 'x'}]}}
        await page.evaluate("async ls => { for (const L of ls){ LECT.push(L); await DB.put(L); } sortLect(); go('home'); }", [L1, L2, L3]); await page.wait_for_timeout(300)

        await page.evaluate("go('lecture', 'Lb1')"); await page.wait_for_timeout(500)
        s = await page.evaluate(PAGES_JS)
        ok('book made: several pages, bar shows the count', s and s['n'] >= 4 and s['bar'] == str(s['n']) and s['inp'] == '1', s and {k: s[k] for k in ('n', 'bar', 'inp')})
        ok('page height fits the screen with the bar (iPhone 390×844)', s and 600 <= s['H'] <= 760, s and s['H'])
        ok('no page taller than one screen', s and all(h <= s['H'] + 1 for h in s['hs']), s and (s['H'], s['hs']))
        ok('nothing lost: every list item, every table row, every box line', s and s['li'] == N_LI and s['rows'] == 40 and s['callLines'] == 36, s and (s['li'], s['rows'], s['callLines']))
        ok('long table split, header repeated on each part', s and s['tables'] >= 2 and s['heads'] == s['tables'], s and (s['tables'], s['heads']))
        ok('long box split, continuation marked "(cd.)"', s and s['calls'] >= 2 and s['cont'] == s['calls'] - 1, s and (s['calls'], s['cont']))
        ok('a heading never ends a page', s and not any(x.startswith('H2') or x.startswith('H3') for x in s['last'][:-1]), s and s['last'])
        ok('only the page being read is active (others inert)', s and s['inert'] == [i != 0 for i in range(s['n'])], s and s['inert'])
        bar = await page.evaluate("(() => { const r = document.querySelector('.bk-bar').getBoundingClientRect(); return {b:r.bottom, h:r.height}; })()")
        ok('bar stays at the bottom of the screen', abs(bar['b'] - (844 - 10)) <= 2, bar)

        await page.click('.bk-nav[data-d="1"]'); await page.wait_for_timeout(700)
        s = await page.evaluate(PAGES_JS)
        ok('next arrow: page 2, field shows 2', s['p'] == 1 and s['inp'] == '2', (s['p'], s['inp']))
        ok('turning brings the page to the top of the screen', abs(s['top'] - 16) <= 6, s['top'])
        vis = await page.evaluate("(() => { const md = document.querySelector('.md.book'), pg = md._bk.pages[1].firstElementChild.getBoundingClientRect(), r = md.getBoundingClientRect(); return pg.left >= r.left - 1 && pg.right <= r.right + 1; })()")
        ok('page 2 is the one shown', vis)

        await page.fill('.bk-in', '4'); await page.press('.bk-in', 'Enter'); await page.wait_for_timeout(700)
        s = await page.evaluate(PAGES_JS)
        ok('typed 4 + Enter opens page 4', s['p'] == 3 and s['inp'] == '4', (s['p'], s['inp']))
        await page.fill('.bk-in', '999'); await page.press('.bk-in', 'Enter'); await page.wait_for_timeout(500)
        s = await page.evaluate(PAGES_JS); t = await page.text_content('#toast')
        ok('number past the end: last page and a note', s['p'] == s['n'] - 1 and 'stron' in t and 'ostatni' in t, (s['p'], t))
        nx = await page.evaluate("document.querySelector('.bk-nav[data-d=\"1\"]').getAttribute('aria-disabled')")
        ok('next arrow off on the last page (no spinner)', nx == 'true' and not await page.evaluate("document.querySelector('.bk-nav[data-d=\"1\"]').classList.contains('busy')"), nx)
        await page.fill('.bk-in', 'abc'); await page.press('.bk-in', 'Enter'); await page.wait_for_timeout(300)
        s2 = await page.evaluate(PAGES_JS)
        ok('letters: stays on the page, field restored', s2['p'] == s['p'] and s2['inp'] == str(s['p'] + 1), (s2['p'], s2['inp']))

        await page.keyboard.press('ArrowLeft'); await page.wait_for_timeout(500)
        s = await page.evaluate(PAGES_JS)
        ok('arrow key turns back', s['p'] == s['n'] - 2, s['p'])

        # swipe (touch events)
        async def swipe(dx, dy=0):
            await page.evaluate("""([dx, dy]) => { const md = document.querySelector('.md.book'), el = md._bk.pages[md._bk.p].querySelector('.li') || md;
              const mk = (x, y) => new Touch({identifier:1, target:el, clientX:x, clientY:y});
              const fire = (type, x, y) => el.dispatchEvent(new TouchEvent(type, {bubbles:true, cancelable:true, touches: type === 'touchend' ? [] : [mk(x, y)], changedTouches:[mk(x, y)]}));
              fire('touchstart', 200, 400); for (let k = 1; k <= 6; k++) fire('touchmove', 200 + dx * k / 6, 400 + dy * k / 6); fire('touchend', 200 + dx, 400 + dy); }""", [dx, dy])
            await page.wait_for_timeout(600)
        before = (await page.evaluate(PAGES_JS))['p']
        await swipe(-160); s = await page.evaluate(PAGES_JS)
        ok('swipe left: next page', s['p'] == before + 1, (before, s['p']))
        await swipe(140); s = await page.evaluate(PAGES_JS)
        ok('swipe right: previous page', s['p'] == before, s['p'])
        await swipe(-20); s = await page.evaluate(PAGES_JS)
        ok('short drag springs back', s['p'] == before, s['p'])
        await swipe(-30, -200); s = await page.evaluate(PAGES_JS)
        ok('vertical drag does not turn', s['p'] == before, s['p'])

        await page.click('.bk-tocb'); await page.wait_for_timeout(200)
        toc = await page.evaluate("[...document.querySelectorAll('.bk-ti')].map(b => [b.querySelector('span').textContent, +b.dataset.p, b.classList.contains('on')])")
        ok('contents: every heading with its page, current section marked', len(toc) == 20 and toc[0] == ['Dział 1', 0, False] and sum(1 for x in toc if x[2]) == 1, toc[:3])
        d12 = next(x for x in toc if x[0] == 'Dział 12')
        await page.click('.bk-ti[data-p="%d"] >> text=Dział 12' % d12[1]); await page.wait_for_timeout(600)
        s = await page.evaluate(PAGES_JS)
        hv = await page.evaluate("(() => { const h = [...document.querySelectorAll('.md.book h2')].find(x => x.textContent === 'Dział 12'); return !!h && !h.closest('.bk-page').inert; })()")
        ok('contents entry opens its page, list closes', s['p'] == d12[1] and hv and await page.evaluate("document.querySelector('.bk-toc').hidden"), (s['p'], d12))
        await page.click('.bk-tocb'); await page.wait_for_timeout(150); await page.click('.doc-title'); await page.wait_for_timeout(150)
        ok('tap outside closes the contents', await page.evaluate("document.querySelector('.bk-toc').hidden"))

        # redraw and coming back keep the page
        await page.evaluate("render()"); await page.wait_for_timeout(300)
        ok('redraw keeps the page', (await page.evaluate(PAGES_JS))['p'] == d12[1])
        await page.evaluate("go('home')"); await page.wait_for_timeout(200); await page.evaluate("go('lecture', 'Lb1')"); await page.wait_for_timeout(500)
        ok('leaving and coming back: same page', (await page.evaluate(PAGES_JS))['p'] == d12[1])

        # another screen size: pages made again, the same place stays open
        await page.set_viewport_size({'width': 390, 'height': 600}); await page.wait_for_timeout(700)
        s = await page.evaluate(PAGES_JS)
        hv = await page.evaluate("(() => { const h = [...document.querySelectorAll('.md.book h2')].find(x => x.textContent === 'Dział 12'); return !!h && !h.closest('.bk-page').inert; })()")
        ok('lower screen: more pages, still at "Dział 12"', s['H'] < 520 and hv and all(h <= s['H'] + 1 for h in s['hs']), (s['H'], s['n'], hv))
        await page.set_viewport_size({'width': 390, 'height': 844}); await page.wait_for_timeout(700)

        # search result on another page
        await page.evaluate("go('home')"); await page.fill('#q', 'jedynorożec'); await page.wait_for_timeout(200)
        await page.click('#arch .entry[data-find]'); await page.wait_for_timeout(1300)
        h = await page.evaluate("""(() => { const m = document.querySelector('mark.find'); if (!m) return null; const r = m.getBoundingClientRect(), md = document.querySelector('.md.book');
          return {pg:md._bk.p, n:md._bk.pages.length, vis:r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= 390}; })()""")
        ok('search hit on the last page: that page opened, phrase on screen', h and h['pg'] == h['n'] - 1 and h['vis'], h)

        # study notes tab, answers that open, an update in place
        await page.evaluate("go('lecture', 'Lb3')"); await page.wait_for_timeout(500)
        s = await page.evaluate(PAGES_JS)
        ok('"Do nauki" is paged too', s and s['n'] >= 2 and await page.evaluate("!!document.querySelector('#studymd.book')"), s and s['n'])
        h0 = s['h']
        await page.evaluate("document.querySelector('.md.book')._bk.pages[0].querySelector('details.qk').open = true"); await page.wait_for_timeout(400)
        h1 = (await page.evaluate(PAGES_JS))['h']
        ok('opened answer: the book grows with the page', h1 > h0 - 1 and await page.evaluate("(() => { const md = document.querySelector('.md.book'); return Math.abs(md.offsetHeight - md._bk.pages[0].offsetHeight) <= 1; })()"), (h0, h1))
        await page.click('.bk-nav[data-d="1"]'); await page.wait_for_timeout(500)
        await page.evaluate("uiStudy(LECT.find(l => l.id === 'Lb3'))"); await page.wait_for_timeout(300)
        s = await page.evaluate(PAGES_JS)
        ok('content updated in place (new topic): still paged, same page', s and s['p'] == 1 and s['bar'] == str(s['n']), s and s['p'])
        await page.click('[data-act=stab][data-t=notes]'); await page.wait_for_timeout(400)
        s = await page.evaluate(PAGES_JS)
        ok('"Z zajęć" has its own place (page 1)', s and s['p'] == 0, s and s['p'])

        # short notes: no pages
        await page.evaluate("go('lecture', 'Lb2')"); await page.wait_for_timeout(400)
        ok('short notes: plain text, no bar', await page.evaluate("!document.querySelector('.md.book') && !document.querySelector('.bk-bar') && document.querySelectorAll('.paper .md[data-book] .li').length === 2"))

        # one long text instead of pages
        await page.evaluate("go('lecture', 'Lb1')"); await page.wait_for_timeout(400)
        await page.click('.bk-tocb'); await page.click('[data-act=bkmode][data-m=scroll]'); await page.wait_for_timeout(400)
        st = await page.evaluate("({book:!!document.querySelector('.md.book'), bar:!!document.querySelector('.bk-bar'), btn:!!document.querySelector('.bk-mode-row [data-act=bkmode]'), li:document.querySelectorAll('.paper .md .li').length, mode:JSON.parse(localStorage.getItem('slucham_cfg')).readMode})")
        ok('"Czytaj ciągiem": one long text, everything there, choice saved', not st['book'] and not st['bar'] and st['btn'] and st['li'] == N_LI and st['mode'] == 'scroll', st)
        await page.reload(); await page.wait_for_function("!!DB.db"); await page.evaluate("go('lecture', 'Lb1')"); await page.wait_for_timeout(400)
        ok('after restart still one long text', not await page.evaluate("!!document.querySelector('.md.book')"))
        await page.click('.bk-mode-row [data-act=bkmode]'); await page.wait_for_timeout(400)
        s = await page.evaluate(PAGES_JS)
        ok('"Czytaj stronami" brings the pages back', s and s['n'] >= 4 and s['li'] == N_LI, s and s['n'])

        # dark theme draws the bar without errors; transcript jump and back
        await page.evaluate("THEME.set('dark')"); await page.wait_for_timeout(200)
        ok('no page errors', not errs, errs)
        await b.close()
    print('%d/%d passed' % (sum(RES), len(RES)))
if __name__ == '__main__':
    asyncio.run(main())
