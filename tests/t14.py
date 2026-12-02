import asyncio, json
from playwright.async_api import async_playwright
URL = 'http://localhost:8766/index.html'
RES = []
def ok(name, cond, extra=''):
    print(('PASS ' if cond else 'FAIL ') + name + (' | ' + str(extra) if extra != '' else '')); RES.append(bool(cond))
ITEMS = {'items': [
    {'course': 'Prawo pracy', 'text': 'Sprawdzian testowy z warsztatów', 'date': '2026-12-15', 'time': '', 'note': 'max 30 pkt', 'done': False},
    {'course': 'Prawo handlowe', 'text': 'Egzamin pisemny', 'date': '2026-02-08', 'time': '', 'note': '35 pytań testowych', 'done': False},
    {'course': 'Legal English', 'text': 'Kartkówka', 'date': '2026-10-29', 'time': '', 'note': '', 'done': True},
    {'course': 'Legal Design w pracy prawnika', 'text': 'Prezentacja projektu', 'date': '', 'time': '', 'note': 'w grupach', 'done': False},
    {'course': 'Prawo spadkowe', 'text': 'Kolokwium I', 'date': '2026-12-15', 'time': '10:15', 'note': 'kazus z kodeksem', 'done': False}]}

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, accept_downloads=True, service_workers='block')
        page = await ctx.new_page(); errs = []; reqs = []; mode = {'vision': 'ok'}
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.on('dialog', lambda d: asyncio.ensure_future(d.accept()))
        async def h(route):
            body = json.loads(route.request.post_data); reqs.append(body)
            c = body['messages'][1]['content']
            if isinstance(c, list) and mode['vision'] == 'bad':
                return await route.fulfill(status=400, json={'error': {'message': 'model does not support image input'}})
            await route.fulfill(json={'choices': [{'message': {'content': 'Oto lista:\n' + json.dumps(ITEMS, ensure_ascii=False)}}]})
        await page.route('https://api.groq.com/**', h)
        await page.goto(URL)
        await page.evaluate("localStorage.setItem('slucham_debug', JSON.stringify({tpm:100000}))")
        cfg = {'sttKey': 'k', 'events': [{'id': 'm1', 'date': '2026-12-15', 'time': '', 'text': 'Kolokwium I', 'course': 'Prawo spadkowe', 'src': 'manual'}]}
        await page.evaluate("c => localStorage.setItem('slucham_cfg', JSON.stringify(c))", cfg)
        await page.reload()
        await page.click('.top-btns [data-act=cal]'); await page.click('[data-act=evimport]')
        ok('import screen', 'Wczytaj terminy' in await page.inner_text('h1'))
        await page.click('[data-act=impread]'); ok('asks for input', 'Dodaj zrzut' in await page.inner_text('#impmsg'))
        await page.set_input_files('#impimgf', ['slide.jpg', 'slide.jpg'])
        await page.wait_for_selector('.imp-thumb img >> nth=1')
        ok('two thumbnails', await page.locator('.imp-thumb').count() == 2)
        await page.click('[data-act=impread]'); await page.wait_for_selector('.imp-row')
        r = reqs[-1]; c = r['messages'][1]['content']
        ok('vision request', r['model'] == 'qwen/qwen3.8-27b' and r.get('reasoning_effort') == 'none' and isinstance(c, list) and sum(1 for x in c if x['type'] == 'image_url') == 2 and c[1]['image_url']['url'].startswith('data:image/jpeg;base64,'), [r['model'], r.get('reasoning_effort'), len(c)])
        ok('today in prompt', 'Dzisiaj jest ' + __import__('datetime').date.today().isoformat() in c[0]['text'])
        rows = page.locator('.imp-row'); ok('five rows', await rows.count() == 5)
        warns = [await w.inner_text() for w in await page.locator('.imp-warn').all()]
        ok('warnings', any('sprawdź rok' in w for w in warns) and any('odhaczone' in w for w in warns) and any('Bez daty' in w for w in warns) and any('już jest' in w for w in warns), warns)
        checked = [await x.is_checked() for x in await page.locator('.imp-on').all()]
        ok('done + duplicate unchecked by default', checked == [True, True, False, True, False], checked)
        ok('add button count', 'Dodaj zaznaczone (3)' in await page.inner_text('[data-act=impadd]'))
        await page.fill('.imp-date[data-i="1"]', '2027-02-08')
        await page.locator('.imp-on').nth(3).uncheck()
        ok('count follows checkboxes', 'Dodaj zaznaczone (2)' in await page.inner_text('[data-act=impadd]'))
        await page.click('[data-act=impadd]'); await page.wait_for_timeout(300)
        evs = await page.evaluate("JSON.parse(localStorage.slucham_cfg).events.map(e => [e.course, e.text, e.date, e.note])")
        ok('added with fixed date and notes', len(evs) == 3 and ['Prawo handlowe', 'Egzamin pisemny', '2027-02-08', '35 pytań testowych'] in evs, evs)
        ok('calendar opens at first new date', '15 grudnia' in await page.inner_text('#app') and 'Sprawdzian testowy' in await page.inner_text('#app'))
        # pasted text uses the notes model
        await page.click('[data-act=evimport]'); await page.fill('#imptext', 'Prawo pracy\n15.12 - sprawdzian testowy'); await page.click('[data-act=impread]'); await page.wait_for_selector('.imp-row')
        ok('text uses notes model', reqs[-1]['model'] == 'openai/gpt-oss-120b' and isinstance(reqs[-1]['messages'][1]['content'], str) and '15.12 - sprawdzian' in reqs[-1]['messages'][1]['content'])
        ok('already-added marked duplicate', 'już jest w kalendarzu' in await page.inner_text('.imp-row >> nth=0'))
        # model without image support
        mode['vision'] = 'bad'
        await page.click('.back'); await page.click('[data-act=evimport]')
        await page.set_input_files('#impimgf', ['slide.jpg']); await page.wait_for_selector('.imp-thumb img')
        await page.click('[data-act=impdrop]') if False else None
        await page.fill('#imptext', ''); await page.click('[data-act=impread]'); await page.wait_for_timeout(800)
        ok('clear error when images are refused', 'Wklej tekst zamiast zrzutu' in await page.inner_text('#impmsg'), await page.inner_text('#impmsg'))
        await page.click('[data-act=impdrop]'); ok('screenshot removed', await page.locator('.imp-thumb').count() == 0)
        # the prepared file imports through backup
        await page.click('.back'); await page.click('.back[data-act=home]'); await page.click('.top-btns [data-act=settings]')
        await page.set_input_files('#impf', 'fixtures/terminy.json'); await page.wait_for_timeout(600)
        n = await page.evaluate("JSON.parse(localStorage.slucham_cfg).events.length")
        ok('prepared file imported', n == 3 + 23, n)
        await page.click('.back'); await page.click('.top-btns [data-act=cal]'); await page.wait_for_timeout(300)
        t = await page.inner_text('#app')
        ok('undated from file listed', 'Symulacja rozprawy' in t and 'Bez daty' in t)
        ok('no page errors', not errs, errs)
        await page.click('[data-act=evimport]'); mode['vision'] = 'ok'
        await page.set_input_files('#impimgf', ['slide.jpg', 'slide.jpg']); await page.wait_for_selector('.imp-thumb img >> nth=1')
        await page.click('[data-act=impread]'); await page.wait_for_selector('.imp-row'); await page.wait_for_timeout(200)
        await page.screenshot(path='t14-import.png', full_page=True)
        await b.close()
    print('\n%d/%d passed' % (sum(RES), len(RES)))
asyncio.run(main())
