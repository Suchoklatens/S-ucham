"""v.29: a search result opens the lecture at the matching place (notes, class notes behind the study tab, or the transcript)."""
import asyncio, os, time
from playwright.async_api import async_playwright
import cspwait  # noqa: F401
URL = os.environ.get('T29_URL', 'http://localhost:8766/index.html')
RES = []
def ok(n, c, e=''):
    print(('PASS ' if c else 'FAIL ') + n + (' | ' + str(e)[:300] if e != '' else '')); RES.append(bool(c))
NOTES = '\n\n'.join('## Dział %d\n- punkt %d o zasadzie równego traktowania\n- kolejny punkt %d' % (i, i, i) for i in range(1, 30)) + '\n\n## Badania\n- Widać, że 20% badanych zauważa dyskryminację ze względu na wiek'
TR = [{'t': i * 30, 'text': 'Fragment %d wykładu o równym traktowaniu.' % i} for i in range(60)]
TR[45] = {'t': 1350, 'text': 'Wykładowca wspomniał o dyrektywie rasowej 2000/43/WE jako podstawie.'}

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        page = await (await b.new_context(viewport={'width': 390, 'height': 844}, service_workers='block')).new_page(); errs = []
        page.on('pageerror', lambda e: errs.append(str(e)))
        await page.goto(URL)
        await page.evaluate("localStorage.setItem('slucham_cfg', JSON.stringify({sttKey:'k', keyOk:true}))"); await page.reload(); await page.wait_for_function("!!DB.db")
        now = int(time.time() * 1000)
        L1 = {'id': 'La', 'course': 'Prawo antydyskryminacyjne', 'topic': 'Kluczowe pojęcia', 'startedAt': now - 7200000, 'status': 'done', 'notes': NOTES, 'transcript': TR}
        L2 = {'id': 'Lb', 'course': 'Prawo pracy', 'topic': 'Stosunek pracy', 'startedAt': now - 3600000, 'status': 'done', 'notes': '## Wstęp\n- mobbing w miejscu pracy',
              'transcript': [{'t': 0, 'text': 'tekst'}],
              'study': {'v': 1, 'state': 'done', 'topics': [{'title': 'T', 'slides': [], 'win': None, 'ck': [], 'done': True, 'md': '## T\n- definicja stosunku pracy {@0}'}],
                        'refs': [{'mid': 'M', 'key': 'M:1', 'kind': 'book', 'name': 'Podręcznik', 'label': 's. 1', 'x': 'x'}]}}
        await page.evaluate("async ls => { for (const L of ls){ LECT.push(L); await DB.put(L); } sortLect(); go('home'); }", [L1, L2]); await page.wait_for_timeout(300)

        async def search(q):
            await page.evaluate("go('home')"); await page.fill('#q', q); await page.wait_for_timeout(200)
            await page.click('#arch .entry[data-find]'); await page.wait_for_timeout(1200)
            return await page.evaluate("""(() => { const m = document.querySelector('mark.find') || document.querySelector('.find-box');
              if (!m) return null; const r = m.getBoundingClientRect(); return {text:m.textContent, top:r.top, vis:r.top >= 0 && r.bottom <= innerHeight, y:scrollY}; })()""")

        h = await search('20%')
        ok('notes: phrase marked', h and h['text'] == '20%', h)
        ok('notes: scrolled to it (visible, page moved)', h and h['vis'] and h['y'] > 500, h)
        h = await search('2000/43')
        ok('transcript: row found and marked', h and h['text'] == '2000/43', h)
        ok('transcript: opened and visible', h and h['vis'] and await page.evaluate("document.getElementById('trbox').open"), h)
        h = await search('mobbing')
        ok('class notes behind the study tab: switched to "Z zajęć"', h and h['text'] == 'mobbing' and await page.evaluate("STUDY_TAB['Lb'] === 'notes'"), h)
        await page.evaluate("go('home')"); await page.fill('#q', ''); await page.wait_for_timeout(200)
        await page.click('#arch .entry[data-id=La]'); await page.wait_for_timeout(800)
        ok('opening without a search: top of the notes, nothing marked', await page.evaluate("scrollY < 50 && !document.querySelector('mark.find')"))
        ok('no page errors', not errs, errs)
        await b.close()
    print('%d/%d passed' % (sum(RES), len(RES)))
if __name__ == '__main__':
    asyncio.run(main())
