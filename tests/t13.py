import asyncio, json
from playwright.async_api import async_playwright
import cspwait  # noqa: F401 (wait_for_function under the CSP)
URL = 'http://localhost:8766/index.html'
RES = []
def ok(name, cond, extra=''):
    print(('PASS ' if cond else 'FAIL ') + name + (' | ' + str(extra) if extra != '' else '')); RES.append(bool(cond))

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, accept_downloads=True, service_workers='block')
        page = await ctx.new_page(); errs = []; prompts = []; toasts = []; n = {'notes': 0}
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.on('dialog', lambda d: asyncio.ensure_future(d.accept()))
        async def h(route):
            u = route.request.url
            if 'transcriptions' in u:
                return await route.fulfill(json={'text': 'Kolokwium z części ogólnej odbędzie się piętnastego stycznia o dziesiątej. Kazus oddajecie na ćwiczeniach. Mówimy dalej o winie umyślnej i nieumyślnej sprawcy czynu zabronionego.'})
            body = json.loads(route.request.post_data); sysm = body['messages'][0]['content']; usr = body['messages'][1]['content']
            if 'TEMAT:' in sysm:
                txt = 'TEMAT: Wina\n## Najważniejsze\n- wina\n## Terminy\n- 2027-01-15 | Kolokwium z części ogólnej\n- bez daty | oddanie kazusu na ćwiczeniach\n'
            elif 'Robisz notatki' in sysm:
                prompts.append((sysm, usr)); n['notes'] += 1
                txt = '## Organizacja\n- kolokwium 15 stycznia o 10:00, obejmie całą część ogólną prawa karnego, w tym winę, formy stadialne i zasady odpowiedzialności, a wykładowca podkreślał, że trzeba umieć odróżnić zamiar ewentualny od lekkomyślności' + ('\n@termin 2027-01-15 10:00 | kolokwium z części ogólnej' if n['notes'] == 1 else '\n- dalej o winie umyślnej i nieumyślnej, punkt bez nowych terminów, wystarczająco długi')
            else: txt = 'ok'
            await route.fulfill(json={'choices': [{'message': {'content': txt}}]})
        await page.route('https://api.groq.com/**', h)
        await page.goto(URL)
        await page.evaluate("localStorage.setItem('slucham_debug', JSON.stringify({minSeg:2,maxSeg:3,notesEverySec:3,notesMin:60,noSkip:true,tpm:100000})); localStorage.setItem('slucham_cfg', JSON.stringify({sttKey:'k'}))")
        await page.reload(); await page.fill('#course', 'Prawo karne')
        await page.evaluate("(() => { const t = window.toast; window.__toasts = []; window.toast = (m, ms) => { window.__toasts.push(m); return t(m, ms); }; })()")

        # 1. events picked up live from the notes
        await page.click('[data-act=start]'); await page.wait_for_selector('#timer')
        await page.wait_for_function("R && R.events >= 1", timeout=40000)
        ok('live toast', any('W kalendarzu: 15 sty 10:00 – kolokwium' in t for t in await page.evaluate('window.__toasts')), await page.evaluate('window.__toasts'))
        ok('status shows deadline', '1 termin' in await page.inner_text('#status'), await page.inner_text('#status'))
        notes_live = await page.evaluate('R.lecture.notes')
        ok('@termin line removed from notes', '@termin' not in notes_live)
        ok('prompt has lecture date + rule', 'Data wykładu: ' in prompts[0][1] and '@termin' in prompts[0][0])
        await page.wait_for_timeout(3000)
        await page.click('[data-act=stop]'); await page.wait_for_selector('.doc-title', timeout=60000)
        ev = await page.evaluate('LECT[0].events.map(e => [e.date, e.time, e.text])')
        ok('summary merged without duplicates, time kept', len(ev) == 2 and ev[0] == ['2027-01-15', '10:00', 'kolokwium z części ogólnej'] and ev[1][0] == '', ev)
        lid = await page.evaluate('LECT[0].id')

        # 2. calendar screen
        await page.click('.back[data-act=home]'); await page.click('.top-btns [data-act=cal]')
        import datetime; _m = ['styczeń','luty','marzec','kwiecień','maj','czerwiec','lipiec','sierpień','wrzesień','październik','listopad','grudzień'][datetime.date.today().month-1] + ' ' + str(datetime.date.today().year)
        ok('calendar opens on this month', _m in (await page.inner_text('.cal-month')).lower())
        ok('today marked', await page.locator('.cal-d.today.sel').count() == 1)
        ok('undated section', 'Bez daty' in await page.inner_text('#app') and 'oddanie kazusu' in await page.inner_text('#app'))
        await page.click('[data-act=calnext]')
        ok('navigates to January', 'styczeń 2027' in (await page.inner_text('.cal-month')).lower())
        ok('dot on the 15th', await page.locator('.cal-d[data-d="2027-01-15"] i b').count() == 1)
        await page.click('.cal-d[data-d="2027-01-15"]')
        day = await page.inner_text('#app')
        ok('day list shows event with time', 'kolokwium z części ogólnej' in day and '10:00' in day and '15 stycznia' in day)

        # 3. timed event to the iPhone calendar
        async with page.expect_download() as dl: await page.locator('.list [data-act=ics]').first.click()
        ics = open(await (await dl.value).path(), encoding='utf-8').read()
        ok('ics with time and two reminders', 'DTSTART:20270115T100000' in ics and 'DTEND:20270115T113000' in ics and ics.count('BEGIN:VALARM') == 2 and 'Prawo karne: kolokwium' in ics)

        # 4. manual event on a chosen day and hour
        await page.click('.cal-d[data-d="2027-01-20"]'); await page.click('.wide[data-act=evnew]')
        ok('form prefilled with chosen day', await page.input_value('#ev-date') == '2027-01-20')
        await page.click('[data-act=evsave]'); ok('needs a title', 'Wpisz' in await page.inner_text('#evmsg'))
        await page.fill('#ev-text', 'Konsultacje u dr. Nowaka'); await page.fill('#ev-time', '12:30'); await page.fill('#ev-course', 'Prawo karne'); await page.fill('#ev-note', 'pok. 214')
        await page.click('[data-act=evsave]'); await page.wait_for_timeout(300)
        man = await page.evaluate('JSON.parse(localStorage.slucham_cfg).events')
        ok('manual event saved', man and man[0]['date'] == '2027-01-20' and man[0]['time'] == '12:30' and man[0]['src'] == 'manual', man)
        ok('back on calendar at that day', '20 stycznia' in await page.inner_text('#app') and 'Konsultacje' in await page.inner_text('#app') and 'Prawo karne' in await page.inner_text('#app'))
        await page.click('.ev-hit'); await page.fill('#ev-time', '13:00'); await page.fill('#ev-date', '2027-01-21'); await page.click('[data-act=evsave]'); await page.wait_for_timeout(300)
        man = await page.evaluate('JSON.parse(localStorage.slucham_cfg).events')
        ok('manual event edited', len(man) == 1 and man[0]['date'] == '2027-01-21' and man[0]['time'] == '13:00', man)
        ok('calendar follows the new day', '21 stycznia' in await page.inner_text('#app'))

        # 5. give the undated lecture event a date
        await page.click('.list .ev-hit:has-text("oddanie kazusu")')
        ok('form shows source lecture', 'Z wykładu' in await page.inner_text('#app'))
        await page.fill('#ev-date', '2026-12-04'); await page.click('[data-act=evsave]'); await page.wait_for_timeout(300)
        ok('undated now dated', await page.evaluate("LECT[0].events.find(e => /kazus/.test(e.text)).date") == '2026-12-04' and 'Bez daty' not in await page.inner_text('#app'))

        # 6. delete an auto event: it must not come back on rewrite
        await page.click('[data-act=calnext]'); await page.click('.cal-d[data-d="2027-01-15"]')
        await page.click('.ev-hit:has-text("kolokwium")'); await page.click('[data-act=evdel]'); await page.wait_for_timeout(300)
        back = await page.evaluate("(() => { const L = LECT[0]; return addAutoEvents(L, [{date:'2027-01-15', time:'', text:'Kolokwium z części ogólnej'}]).length; })()")
        ok('deleted event stays deleted', back == 0 and await page.locator('.cal-d[data-d="2027-01-15"] i b').count() == 0)

        # 7. home + lecture
        await page.click('.back[data-act=home]')
        home = await page.inner_text('#app')
        ok('home upcoming has the manual event (undated ones live in the calendar)', 'Konsultacje' in home)
        await page.click(f'.entry[data-id="{lid}"]')
        ok('lecture lists its events', 'oddanie kazusu' in await page.inner_text('.events'))

        # 8. backup carries the calendar
        await page.click('.back[data-act=home]'); await page.click('.top-btns [data-act=settings]')
        async with page.expect_download() as dl: await page.click('[data-act=export]')
        j = json.load(open(await (await dl.value).path(), encoding='utf-8'))
        ok('backup includes manual events', len(j.get('events', [])) == 1)
        ok('no page errors', not errs, errs)
        await page.click('.back'); await page.click('.top-btns [data-act=cal]'); await page.wait_for_timeout(200)
        await page.screenshot(path='t13-cal.png', full_page=True)
        await b.close()
    print('\n%d/%d passed' % (sum(RES), len(RES)))
asyncio.run(main())
