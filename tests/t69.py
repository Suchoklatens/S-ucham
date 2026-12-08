"""v.69: reader – the notes as a book on the whole screen: pages, curl turn (tap, drag, fling), bars, typed page number,
slider, contents, letter size and paper colour, bookmark kept after a restart, chips inside, closing."""
import asyncio, os, re, time
from playwright.async_api import async_playwright
import cspwait  # noqa: F401
URL = os.environ.get('T69_URL', 'http://localhost:8766/index.html')
RES = []
def ok(n, c, e=''):
    print(('PASS ' if c else 'FAIL ') + n + (' | ' + str(e)[:300] if e != '' else '')); RES.append(bool(c))

PARA = ('Oświadczenie woli złożone pod wpływem błędu co do treści czynności prawnej można uchylić, jeżeli błąd był istotny. '
        'Przy czynności odpłatnej tylko wtedy, gdy błąd wywołała druga strona, choćby bez swojej winy, albo gdy o błędzie wiedziała lub mogła z łatwością go zauważyć. ')
SECS = []
for i in range(1, 15):
    SECS.append('## Dział %d\n' % i + '\n'.join('- punkt %d.%d o zasadzie równego traktowania w zatrudnieniu' % (i, j) for j in range(1, 5)) + '\n\n' + PARA)
TABLE = '## Porównanie\n| Instytucja | Przepis | Skutek |\n|---|---|---|\n' + '\n'.join('| Instytucja %d | art. %d KC | skutek prawny numer %d dla stron |' % (k, 80 + k, k) for k in range(1, 31))
CALL = '> [!DEF] Długa definicja\n' + '\n'.join('> zdanie %d definicji, które jest dość długie, żeby zająć miejsce' % k for k in range(1, 30))
LONG = '## Bardzo długi akapit\n' + PARA * 9
BOX = '## Przesłanki\n> [!DEF] Pojęcie\n' + '\n'.join('> ' + PARA * 2 for _ in range(3))
NOTES = '\n\n'.join(SECS[:2] + [BOX] + SECS[2:6] + [TABLE] + SECS[6:9] + [CALL, LONG] + SECS[9:]) + '\n\n## Koniec\n- ostatni punkt'
TR = [{'t': i * 30, 'text': 'Fragment %d wykładu.' % i} for i in range(40)]

ST = """(() => { if (!RD.pages) return null; const bodies = RD.pages.map(p => p.querySelector('.rd-body'));
  const over = bodies.map(b => { const l = b.lastElementChild; return l ? Math.round(l.getBoundingClientRect().bottom - b.getBoundingClientRect().top - b.clientHeight) : 0; });
  return {n:RD.pages.length, p:RD.p, open:RD.open, over, shown:RD.pages.filter(p => !p.hidden).length, cur:!RD.pages[RD.p].hidden,
    last:bodies.map(b => b.lastElementChild ? b.lastElementChild.tagName : ''), inp:document.getElementById('rdin').value, n2:document.getElementById('rdn').textContent,
    sl:document.getElementById('rdsl').value, ui:document.getElementById('reader').classList.contains('ui'), num:document.getElementById('rdnum').textContent,
    run:RD.pages[RD.p].querySelector('.rd-run').textContent, turn:!!RD.turn}; })()"""

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, service_workers='block', has_touch=True, is_mobile=True)
        page = await ctx.new_page(); errs = []
        page.on('pageerror', lambda e: errs.append(str(e)))
        await page.goto(URL)
        await page.evaluate("localStorage.setItem('slucham_cfg', JSON.stringify({sttKey:'k', keyOk:true}))"); await page.reload(); await page.wait_for_function("!!DB.db")
        now = int(time.time() * 1000)
        study = '\n\n'.join('## Temat %d\n' % i + '\n'.join('- teza %d.%d z podręcznika {@0}' % (i, j) for j in range(1, 7)) + '\n\n?? Pytanie kontrolne %d? || Odpowiedź %d, która po rozwinięciu zajmuje miejsce na stronie.' % (i, i) for i in range(1, 9))
        L1 = {'id': 'Lr1', 'course': 'Prawo cywilne', 'topic': 'Wady oświadczenia woli', 'startedAt': now - 7200000, 'status': 'done', 'notes': NOTES, 'transcript': TR}
        L3 = {'id': 'Lr3', 'course': 'Prawo pracy', 'topic': 'Stosunek pracy', 'startedAt': now - 1800000, 'status': 'done', 'notes': '\n\n'.join(SECS[:3]), 'transcript': TR,
              'study': {'v': 1, 'state': 'done', 'topics': [{'title': 'T', 'slides': [], 'win': None, 'ck': [], 'done': True, 'md': study}],
                        'refs': [{'mid': 'M', 'key': 'M:1', 'kind': 'book', 'name': 'Podręcznik', 'label': 's. 1', 'x': 'Tekst fragmentu podręcznika.'}]}}
        L4 = {'id': 'Lr4', 'course': 'Prawo pracy', 'topic': 'Bez notatek', 'startedAt': now - 900000, 'status': 'done', 'notes': '', 'transcript': TR[:2]}
        await page.evaluate("async ls => { for (const L of ls){ LECT.push(L); await DB.put(L); } sortLect(); go('home'); }", [L1, L3, L4]); await page.wait_for_timeout(300)

        await page.evaluate("go('lecture', 'Lr1')"); await page.wait_for_timeout(500)
        ok('lecture: notes scroll as before (no pages on this screen), "Czytaj" button', await page.evaluate("!document.querySelector('.bk-bar') && document.querySelectorAll('.paper .md .li').length > 50 && document.querySelector('.doc-actions [data-act=read]').textContent === 'Czytaj'"))
        await page.click('[data-act=read]'); await page.wait_for_timeout(600)
        s = await page.evaluate(ST)
        ok('reader opens on the whole screen with pages', s and s['open'] and s['n'] >= 8 and s['n2'] == str(s['n']) and s['p'] == 0 and s['shown'] == 1, s and {k: s[k] for k in ('n', 'p', 'shown')})
        box = await page.evaluate("(() => { const r = document.getElementById('reader').getBoundingClientRect(); return [r.left, r.top, r.width, r.height, getComputedStyle(document.documentElement).overflow]; })()")
        ok('covers the screen, page behind does not scroll', box[:4] == [0, 0, 390, 844] and box[4] == 'hidden', box)
        ok('bars shown at first (how to close is visible)', s['ui'])
        ok('no page overflows (text never cut at the bottom)', all(o <= 1 for o in s['over']), s['over'])
        ok('a heading never ends a page', not any(x in ('H2', 'H3') for x in s['last'][:-1]), s['last'])
        txt = await page.evaluate("""(() => { const sq = t => t.replace(/\\s+/g, '');
          const got = RD.pages.map(p => [...p.querySelectorAll('.rd-body > p, .rd-body > .li')].map(e => sq(e.textContent)).join('')).join('');
          const want = rdSource(LECT.find(l => l.id === 'Lr1'), 'notes').filter(e => e.matches('p, .li')).map(e => sq(e.textContent)).join('');
          return [got === want, got.length, want.length, RD.pages.reduce((a, p) => a + p.querySelectorAll('.rd-body > p.cont, .rd-body > .li.cont').length, 0)]; })()""")
        ok('nothing lost: every paragraph and point in order, long paragraph split between words', txt[0] and txt[3] >= 2, txt)
        rows = await page.evaluate("[RD.pages.reduce((a, p) => a + p.querySelectorAll('.ntab tbody tr').length, 0), RD.pages.reduce((a, p) => a + p.querySelectorAll('.ntab thead').length, 0), RD.pages.reduce((a, p) => a + p.querySelectorAll('.ntab').length, 0), RD.pages.reduce((a, p) => a + p.querySelectorAll('.call.cont').length, 0)]")
        ok('long table split with its header repeated, long box continued', rows[0] == 30 and rows[2] >= 2 and rows[1] == rows[2] and rows[3] >= 1, rows)
        bx = await page.evaluate("""(() => { const sq = t => t.replace(/\\s+/g, '');
          const parts = RD.pages.flatMap(p => [...p.querySelectorAll('.rd-body > .call')].filter(c => c.textContent.includes('Pojęcie') || c.classList.contains('cont') && c.textContent.includes('Oświadczenie')));
          const got = parts.map(c => [...c.children].filter(x => !x.matches('.call-lab')).map(x => sq(x.textContent)).join('')).join('');
          const src = rdSource(LECT.find(l => l.id === 'Lr1'), 'notes').find(c => c.matches('.call') && c.textContent.includes('Pojęcie'));
          const want = [...src.children].filter(x => !x.matches('.call-lab')).map(x => sq(x.textContent)).join('');
          return {n:parts.length, same:got === want, splitLine:parts.some(c => c.querySelector(':scope > p.cont'))}; })()""")
        ok('box with long lines: a line goes on on the next page (no big empty gap), nothing lost', bx['n'] >= 2 and bx['same'] and bx['splitLine'], bx)
        ok('first page: title, page number 1, no section on top', s['num'] == '1' and s['run'] == '' and await page.evaluate("!!RD.pages[0].querySelector('.rd-title h1')"))

        # tap the right edge: curl, then the next page; the bars hide
        await page.mouse.click(370, 500); await page.wait_for_timeout(250)
        mid = await page.evaluate("(() => { const T = RD.turn; return T ? {t:T.t, clip:T.turn.style.clipPath.slice(0, 7), flap:!!document.querySelector('.rd-flap'), tr:document.querySelector('.rd-flap').style.transform.slice(0, 6)} : null; })()")
        ok('tap on the right edge: the page curls (fold, mirrored back)', mid and 0 < mid['t'] < 1 and mid['clip'] == 'polygon' and mid['tr'] == 'matrix', mid)
        await page.wait_for_timeout(700)
        s = await page.evaluate(ST)
        ok('…and the next page lies flat, bars hidden, curl cleaned up', s['p'] == 1 and not s['turn'] and not s['ui'] and s['shown'] == 1 and await page.evaluate("!document.querySelector('.rd-flap, .rd-shw')"), s and (s['p'], s['turn'], s['ui']))
        ok('page shows its number and the section on top', s['num'] == '2' and s['run'].startswith('Dział'), (s['num'], s['run']))
        await page.mouse.click(20, 500); await page.wait_for_timeout(950)
        ok('tap on the left edge: previous page', (await page.evaluate(ST))['p'] == 0)
        await page.mouse.click(195, 450); await page.wait_for_timeout(300)
        ok('tap in the middle: bars show', (await page.evaluate(ST))['ui'])
        await page.mouse.click(195, 450); await page.wait_for_timeout(300)
        ok('…and hide again', not (await page.evaluate(ST))['ui'])

        ok('arrows next to the number: back is off on page 1', await page.evaluate("document.querySelector('.rd-nav [data-d=\"-1\"]').getAttribute('aria-disabled')") == 'true')
        await page.click('.rd-nav [data-d="1"]'); await page.wait_for_timeout(250)
        cm = await page.evaluate("!!RD.turn && !!document.querySelector('.rd-flap')")
        await page.wait_for_timeout(700)
        s = await page.evaluate(ST)
        ok('right arrow: the page curls and turns, number follows', cm and s['p'] == 1 and s['num'] == '2' and not s['ui'], (cm, s['p'], s['num']))
        await page.click('.rd-nav [data-d="-1"]'); await page.wait_for_timeout(950)
        ok('left arrow: back', (await page.evaluate(ST))['p'] == 0)

        # drag with a finger: the curl follows, a short pull falls back, a longer one turns
        async def drag(x0, x1, y=600, steps=10, wait=900, pause=True):
            await page.mouse.move(x0, y); await page.mouse.down()
            for k in range(1, steps + 1):
                await page.mouse.move(x0 + (x1 - x0) * k / steps, y)
                if pause: await page.wait_for_timeout(30)
            follow = await page.evaluate("RD.turn ? RD.turn.t : null")
            await page.mouse.up(); await page.wait_for_timeout(wait)
            return follow
        f = await drag(360, 320)
        ok('short pull: the curl follows the finger, then falls back', f is not None and 0 < f < .3 and (await page.evaluate(ST))['p'] == 0, f)
        f = await drag(360, 120)
        ok('long pull: the page turns', f is not None and f > .3 and (await page.evaluate(ST))['p'] == 1, f)
        await drag(40, 320)
        ok('pull from the left: back a page', (await page.evaluate(ST))['p'] == 0)
        await drag(330, 290, steps=3, pause=False)
        ok('quick flick: turns even with a short move', (await page.evaluate(ST))['p'] == 1)
        await drag(200, 205, y=300)
        ok('vertical-ish wobble does not turn', (await page.evaluate(ST))['p'] == 1)

        # keyboard
        await page.keyboard.press('ArrowRight'); await page.wait_for_timeout(950)
        ok('arrow key turns', (await page.evaluate(ST))['p'] == 2)
        await page.keyboard.press('ArrowRight'); await page.wait_for_timeout(120); await page.keyboard.press('ArrowRight'); await page.wait_for_timeout(950)
        ok('second turn while the first still moves: both count', (await page.evaluate(ST))['p'] == 4, (await page.evaluate(ST))['p'])

        # bars: typed page, slider, contents
        await page.mouse.click(195, 450); await page.wait_for_timeout(300)
        await page.fill('#rdin', '7'); await page.press('#rdin', 'Enter'); await page.wait_for_timeout(400)
        s = await page.evaluate(ST)
        ok('typed 7 + Enter opens page 7 (field and slider follow)', s['p'] == 6 and s['inp'] == '7' and s['sl'] == '7', (s['p'], s['inp'], s['sl']))
        await page.fill('#rdin', '999'); await page.press('#rdin', 'Enter'); await page.wait_for_timeout(400)
        s = await page.evaluate(ST); t = await page.text_content('#toast')
        ok('number past the end: last page and a note', s['p'] == s['n'] - 1 and 'stron' in t, (s['p'], t))
        ok('next arrow off on the last page', await page.evaluate("document.querySelector('.rd-nav [data-d=\"1\"]').getAttribute('aria-disabled')") == 'true')
        await page.fill('#rdin', 'xyz'); await page.press('#rdin', 'Enter'); await page.wait_for_timeout(300)
        ok('letters: page stays, number restored', (await page.evaluate(ST))['inp'] == str(s['p'] + 1))
        await page.evaluate("(() => { const sl = document.getElementById('rdsl'); sl.value = 3; sl.dispatchEvent(new Event('input', {bubbles:true})); })()"); await page.wait_for_timeout(300)
        ok('slider moves to its page', (await page.evaluate(ST))['p'] == 2)
        await page.click('[data-act=rdtoc]'); await page.wait_for_timeout(200)
        toc = await page.evaluate("[...document.querySelectorAll('.rd-ti')].map(b => [b.querySelector('span').textContent, +b.dataset.p, b.classList.contains('on')])")
        ok('contents: headings with pages, current one marked', len(toc) == 18 and toc[0][0] == 'Dział 1' and sum(1 for x in toc if x[2]) == 1, toc[:3])
        d10 = next(x for x in toc if x[0] == 'Dział 10')
        await page.click('.rd-ti >> text=Dział 10'); await page.wait_for_timeout(400)
        hv = await page.evaluate("(() => { const h = [...RD.pages[RD.p].querySelectorAll('h2')].find(x => x.textContent === 'Dział 10'); return !!h; })()")
        ok('contents entry opens its page, list and bars close', (await page.evaluate(ST))['p'] == d10[1] and hv and await page.evaluate("document.getElementById('rdtoc').hidden") and not (await page.evaluate(ST))['ui'])

        # Aa: bigger letters → more pages, same place; paper colour
        n0 = (await page.evaluate(ST))['n']
        await page.mouse.click(195, 450); await page.wait_for_timeout(200); await page.click('[data-act=rdaa]'); await page.wait_for_timeout(150)
        for _ in range(3): await page.click('[data-act=rdfs][data-d="1"]'); await page.wait_for_timeout(150)
        s = await page.evaluate(ST)
        hv = await page.evaluate("[...RD.pages[RD.p].querySelectorAll('h2')].some(x => x.textContent === 'Dział 10')")
        ok('bigger letters: pages made again, more of them, still at "Dział 10", nothing cut', s['n'] > n0 and hv and all(o <= 1 for o in s['over']) and await page.evaluate("rdFs()") == 22, (n0, s['n'], hv))
        await page.click('[data-act=rdtheme][data-t=sepia]'); await page.wait_for_timeout(200)
        bg = await page.evaluate("getComputedStyle(RD.pages[RD.p]).backgroundColor")
        ok('sepia paper', bg == 'rgb(246, 238, 220)', bg)

        # chips inside: a source opens above the reader; a recording chip goes back to the lecture
        await page.evaluate("rdSheet(null); document.getElementById('reader').classList.remove('ui')")
        await page.keyboard.press('Escape'); await page.wait_for_timeout(400)
        ok('Escape closes the reader', not (await page.evaluate("RD.open")) and await page.evaluate("document.getElementById('reader').hidden") and await page.evaluate("getComputedStyle(document.documentElement).overflow") != 'hidden')
        ok('"Czytaj dalej" when there is a bookmark', await page.evaluate("document.querySelector('[data-act=read]').textContent") == 'Czytaj dalej')
        pg_before = await page.evaluate("RD.at")
        await page.reload(); await page.wait_for_function("!!DB.db"); await page.evaluate("go('lecture', 'Lr1')"); await page.wait_for_timeout(400)
        await page.click('[data-act=read]'); await page.wait_for_timeout(600)
        hv = await page.evaluate("[...RD.pages[RD.p].querySelectorAll('h2')].some(x => x.textContent === 'Dział 10')")
        ok('after closing the app: opens at the same place, letter size and paper kept', hv and await page.evaluate("rdFs() === 22 && document.getElementById('reader').classList.contains('th-sepia')") and await page.evaluate("RD.at") == pg_before, (hv, pg_before))
        await page.click('[data-act=rdclose]') if await page.evaluate("document.getElementById('reader').classList.contains('ui')") else await page.evaluate("readerClose()")
        await page.wait_for_timeout(400)
        ok('close button / closing works', not await page.evaluate("RD.open"))

        # study notes with source chips and answers to open
        await page.evaluate("CFG.rdFs = 17; CFG.rdTheme = 'app'; saveCfg(); go('lecture', 'Lr3')"); await page.wait_for_timeout(400)
        await page.click('[data-act=read]'); await page.wait_for_timeout(600)
        s = await page.evaluate(ST)
        ok('"Do nauki" opens in the reader', s['n'] >= 2 and await page.evaluate("RD.tab === 'study' && RD.pages.some(p => p.querySelector('.src-chip'))"), s['n'])
        await page.evaluate("rdJump(1)"); await page.wait_for_timeout(300)
        chip = page.locator('.rd-page:not([hidden]) .src-chip').first
        await chip.click(); await page.wait_for_timeout(300)
        ok('source chip: panel opens above the reader, reader stays', await page.evaluate("!document.getElementById('srcpanel').hidden && RD.open && +getComputedStyle(document.getElementById('srcpanel')).zIndex > +getComputedStyle(document.getElementById('reader')).zIndex"))
        await page.click('[data-act=srcclose]'); await page.wait_for_timeout(200)
        n1 = (await page.evaluate(ST))['n']
        q = page.locator('.rd-page:not([hidden]) details.qk summary').first
        if await q.count():
            await q.click(); await page.wait_for_timeout(400)
            s = await page.evaluate(ST)
            ok('opened answer: pages made again, nothing cut, same page', all(o <= 1 for o in s['over']) and s['p'] == 1 and await page.evaluate("RD.pages[RD.p].querySelector('details.qk[open]') !== null"), (n1, s['n'], s['over'][:4]))
        else:
            ok('opened answer: pages made again, nothing cut, same page', False, 'no question on page 2')
        await page.evaluate("readerClose()"); await page.wait_for_timeout(300)
        await page.click('[data-act=stab][data-t=notes]'); await page.wait_for_timeout(300)
        await page.click('[data-act=read]'); await page.wait_for_timeout(500)
        ok('"Z zajęć" has its own bookmark (starts at page 1)', await page.evaluate("RD.tab === 'notes' && RD.p === 0"))
        jb = page.locator('.rd-page:not([hidden]) .jump').first
        await jb.click(); await page.wait_for_timeout(900)
        ok('recording chip: reader closes, transcript opens', not await page.evaluate("RD.open") and await page.evaluate("document.getElementById('trbox').open"))

        await page.evaluate("go('lecture', 'Lr4')"); await page.wait_for_timeout(300)
        ok('no notes: no "Czytaj"', await page.evaluate("!document.querySelector('[data-act=read]')"))
        ok('no page errors', not errs, errs)
        await b.close()
    print('%d/%d passed' % (sum(RES), len(RES)))
if __name__ == '__main__':
    asyncio.run(main())
