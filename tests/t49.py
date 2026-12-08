# v.49: achievements – the streak of days, badges with levels, hidden ones, banners, backup.
import asyncio, json, os
from playwright.async_api import async_playwright
import cspwait  # noqa: F401

URL = os.environ.get('T49_URL', 'http://localhost:8766/index.html')
SHOTS = os.environ.get('T49_SHOTS')
RES = []
def ok(n, c, e=''):
    print(('PASS ' if c else 'FAIL ') + n + (' | ' + str(e)[:300] if e != '' else '')); RES.append(bool(c))

DAY = 86400000
# a subject with 30 questions: 26 known for 3+ weeks (last reviews spread over the past days), 4 new
SEED = """async () => {
  const now = Date.now(), D = 864e5, items = [];
  for (let i = 0; i < 30; i++){
    const it = {q:'Pytanie ' + i + '?', a:'Odpowiedź ' + i + '.', x:{k:'klucz ' + i, w:['zły a', 'zły b', 'zły c'], t:'Prawda ' + i + '.', f:'Fałsz ' + i + '.'}};
    if (i < 26){ const lr = now - (1 + (i % 13)) * D; it.f = {due:now + 30 * D, s:40, d:5, sd:30, r:4, l:0, ls:0, st:2, lr}; it.due = now + 30 * D; }
    if (i < 3) it.s = [{kind:'law', name:'Kodeks pracy', label:'art. ' + (10 + i)}];
    items.push(it);
  }
  CFG.courses['Prawo pracy'] = {quiz:{at:now, items}}; saveCfg();
  const lec = (k, daysAgo, hours, topics) => ({id:'A' + k, course:'Prawo pracy', topic:'Wykład ' + k, startedAt:now - daysAgo * D, endedAt:now - daysAgo * D + hours * 3600e3, durationSec:hours * 3600, status:'done', notes:'## T\\n- x', transcript:[{t:0, text:'x'}],
    study:topics ? {state:'done', topics:Array.from({length:topics}, (_, j) => ({title:'Temat ' + j, slides:[], ck:[], done:true, md:'## Temat ' + j + '\\nTreść.'})), refs:[]} : undefined});
  for (const L of [lec(1, 0, 1.5, 4), lec(2, 2, 1.5, 4), lec(3, 4, 3.5, 4), lec(4, 6, 1.5, 0)]){ LECT.push(L); await DB.put(L); }
  sortLect();
}"""

async def main():
    px = os.environ.get('HTTPS_PROXY') if URL.startswith('https') else None
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'], proxy={'server': px} if px else None)
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, service_workers='block', ignore_https_errors=bool(px))
        page = await ctx.new_page(); errs = []; csp = []
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.on('console', lambda m: csp.append(m.text) if 'Content Security Policy' in m.text else None)
        await ctx.route('https://api.groq.com/**', lambda r: r.fulfill(json={'choices': [{'message': {'content': '{}'}}], 'usage': {'total_tokens': 10}}))
        await page.goto(URL)
        await page.evaluate("localStorage.clear(); localStorage.setItem('slucham_cfg', JSON.stringify({sttKey:'gsk_FAKE', keyOk:true, courses:{}}))")
        await page.reload(); await page.wait_for_function('!!DB.db')
        await page.wait_for_timeout(900)
        ok('empty app: initialised quietly, no banner, no strip', await page.evaluate('CFG.ach && CFG.ach.init === true') and await page.locator('.ach-pop').count() == 0 and await page.locator('.streak-row').count() == 0)
        ok('trophy button in the header', await page.locator('.top [data-act=ach]').count() == 1)

        # ---- earlier learning: unlocks at once, with one summary banner
        await page.evaluate("delete CFG.ach; saveCfg()")
        await page.evaluate(SEED)
        await page.evaluate("render()"); await page.wait_for_selector('.ach-pop', timeout=3000)
        t = await page.inner_text('.ach-pop')
        ok('first start with data: one banner "Masz już N odznak"', 'Masz już' in t and await page.locator('.ach-pop').count() == 1, t)
        got = await page.evaluate("JSON.parse(JSON.stringify(CFG.ach.got))")
        ok('lectures, hours, topics, known cards, marathon counted from the archive',
           len(got.get('sluchacz', [])) == 0 and len(got.get('godziny', [])) == 0 and len(got.get('opracowane', [])) == 1 and len(got.get('pamiec', [])) == 1 and len(got.get('maraton', [])) == 1, got)
        st = await page.evaluate("(() => { const s = achStats(); return {cur:s.streak.cur, best:s.best, lect:s.lectures, hours:s.hours, topics:s.topics, known:s.known}; })()")
        ok('stats: 4 lectures, 8 h, 12 topics, 26 known', st['lect'] == 4 and st['hours'] == 8 and st['topics'] == 12 and st['known'] == 26, st)
        law = await page.evaluate("""(() => { const L = LECT.find(l => l.id === 'A1'); L.study.refs = [{kind:'book'}, {kind:'law'}];
          const it = CFG.courses['Prawo pracy'].quiz.items; it[5].r = [['A1', 1]]; it[6].r = [['A1', 0]]; it[7].r = [['nope', 1]]; return achStats().lawKnown; })()""")
        ok('"Kodeks w głowie": known questions sourced from a statute (own source or study reference)', law == 4, law)
        # reviews spread on days 1..13 back: 2 a day -> not 10; days with a lecture count (0, 2, 4, 6); one gap a week forgiven
        ok('streak from recorded lectures: today plus at least one forgiven gap', 2 <= st['cur'] <= 7 and st['best'] >= st['cur'], st)
        await page.wait_for_timeout(4800)

        # ---- streak rule
        r = await page.evaluate("""(() => {
          const t = todayYmd(), k = n => ymdAdd(t, -n), day = n => ({n:n, d:false, rec:0});
          const a = {}; [1, 2, 3].forEach(i => a[k(i)] = day(12));                   // yesterday and two before: 3, today pending
          const b = {}; [0, 1, 3, 4].forEach(i => b[k(i)] = day(12));                // one gap: forgiven (unless two in one week)
          const c = {}; [0, 1, 4, 5].forEach(i => c[k(i)] = day(12));                // two missed days in a row: ends
          const d = {}; d[k(0)] = {n:3, d:true, rec:0};                              // all due done with 3 answers counts
          const e = {}; e[k(0)] = {n:3, d:false, rec:300};                           // 3 answers and 5 min recording: not yet
          return [achStreak(a).cur, achStreak(a).todayOk, achStreak(b).cur, achStreak(c).cur, achStreak(d).cur, achStreak(e).cur, achStreak(b).best];
        })()""")
        ok('streak rule: today pending, one forgiven gap, two gaps end it, "all due" day, short day', r[0] == 3 and r[1] is False and r[2] == 4 and r[3] == 2 and r[4] == 1 and r[5] == 0 and r[6] >= 4, r)

        # ---- the screen
        await page.click('.streak-row'); await page.wait_for_selector('.ach-streak')
        ok('home strip opens the achievements', await page.locator('.page-title').inner_text() == 'Osiągnięcia')
        dim = await page.evaluate("new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0).getDate()")
        ok('calendar: this month, every day, today outlined, Monday first', await page.locator('.ac-d:not(.pad)').count() == dim and await page.locator('.ac-d.hn').count() == 1 and (await page.locator('.ac-grid .cal-w').all_inner_texts())[0] == 'Pn', dim)
        ok('next month locked at the current one', await page.locator('[data-act=achcal][data-d="1"]').is_disabled())
        leg = await page.locator('.ac-leg span').all_inner_texts()
        ok('under the calendar only the two-dot legend', leg == ['dzień zaliczony', 'dzień wolny'] and await page.locator('#acinfo').count() == 0 and 'trochę' not in await page.inner_text('.ach-streak') and 'Wolne: raz' not in await page.inner_text('.ach-streak'), leg)
        ok('counted days coloured, the forgiven day ringed', await page.locator('.ac-d.ok').count() >= 1 and await page.locator('.ac-d.h1').count() == 0)
        m0 = await page.inner_text('.ach-cal .cal-month')
        await page.click('[data-act=achcal][data-d="-1"]'); await page.wait_for_timeout(150)
        m1 = await page.inner_text('.ach-cal .cal-month')
        ok('arrow back: the previous month (data from the seed reaches it)', m1 != m0 and not await page.locator('[data-act=achcal][data-d="1"]').is_disabled(), [m0, m1])
        await page.click('[data-act=achcal][data-d="1"]'); await page.wait_for_timeout(150)
        ok('arrow forward: back to this month', await page.inner_text('.ach-cal .cal-month') == m0)
        ok('7 badges with levels, 6 hidden tiles (1 unlocked)', await page.locator('.ach-row').count() == 7 and await page.locator('.ach-tile').count() == 6 and await page.locator('.ach-tile:not(.locked)').count() == 1)
        txt = await page.inner_text('.ach-list')
        ok('progress shown: "Słuchacz" 4 / 5, "Pamięć słonia" Brąz', '4 / 5' in txt and 'Pamięć słonia' in txt and 'Brąz' in txt, txt[:400])
        ok('locked hidden tiles say ???', (await page.locator('.ach-tile.locked b').all_inner_texts()).count('???') == 5)
        ok('three levels: 3 marks per badge, 27 in total', await page.locator('.ach-row').first.locator('.pips i').count() == 3 and '27' in await page.inner_text('.sec-head .count'))
        ok('frames follow the level: bronze rows t1, locked rows plain', await page.locator('.ach-row.t1').count() == 2 + (st['best'] >= 3) and await page.locator('.ach-row.locked').count() == 5 - (st['best'] >= 3))   # the streak depends on the weekday: 3+ days is bronze
        row = page.locator('.ach-row[data-id=pamiec]')
        ok('description hidden at first', not await row.locator('.ar-more').is_visible())
        await row.click(); await page.wait_for_timeout(150)
        more = await row.locator('.ar-more').inner_text()
        ok('tap: description and all three levels with what is missing', await row.locator('.ar-more').is_visible() and '3 tygodnie' in more and 'Brąz' in more and 'Złoto' in more and 'brakuje 74' in more and await row.get_attribute('aria-expanded') == 'true', more)
        ok('no "Opis i poziomy" label, only the arrow', 'Opis i poziomy' not in await page.inner_text('.ach-list') and await row.locator('.ar-tog svg').count() == 1)
        await row.click(); await page.wait_for_timeout(150)
        ok('tap again: closed, arrow still there', not await row.locator('.ar-more').is_visible() and await row.locator('.ar-tog svg').count() == 1)
        ok('locked hidden badges: no hint at all, not tappable', 'Podpowied' not in await page.inner_text('.ach-tiles') and await page.locator('.ach-tile[data-act]').count() == 0)
        if SHOTS:
            await page.wait_for_timeout(900); await page.screenshot(path='/tmp/t49_ach.png', full_page=True)
            await page.emulate_media(color_scheme='dark'); await page.evaluate("THEME.set('dark')"); await page.wait_for_timeout(200)
            await page.screenshot(path='/tmp/t49_ach_dark.png', full_page=True)
            await page.evaluate("THEME.set('light')"); await page.emulate_media(color_scheme='light')

        # ---- a new level from a new lecture: a banner with the badge, the screen updates
        await page.evaluate("(async () => { const L = {id:'A9', course:'Prawo pracy', startedAt:Date.now(), durationSec:5400, status:'done', notes:'x', transcript:[{t:0, text:'x'}]}; LECT.push(L); await DB.put(L); render(); })()")
        await page.wait_for_selector('.ach-pop', timeout=3000)
        t = await page.inner_text('.ach-pop')
        ok('banner: "Nowe osiągnięcie · Brąz" Słuchacz', 'Brąz' in t and 'Słuchacz' in t and '5 nagranych wykładów' in t, t)
        if SHOTS: await page.screenshot(path='/tmp/t49_pop.png')
        await page.wait_for_timeout(4200)
        # gold, then counting over the limit
        await page.wait_for_timeout(4200)
        await page.evaluate("(async () => { const L = {id:'A8', course:'Prawo pracy', startedAt:Date.now() - 864e5 * 9, durationSec:600, status:'done', notes:'x', transcript:[{t:0, text:'x'}], study:{state:'done', topics:Array.from({length:200}, (_, j) => ({title:'T' + j, slides:[], ck:[], done:true, md:'x'})), refs:[]}}; LECT.push(L); await DB.put(L); render(); })()")
        await page.wait_for_timeout(1200)
        r = page.locator('.ach-row[data-id=opracowane]')
        ok('gold: gold frame, "Złoto · +12" and over the limit in the text', 't3' in (await r.get_attribute('class')).split() and 'Złoto · +12' in await r.inner_text() and 'Ponad limit: +12' in await r.inner_text(), await r.inner_text())
        if SHOTS:
            await page.wait_for_timeout(6500); await r.click(); await page.wait_for_timeout(200)
            await page.locator('.ach-list').screenshot(path='/tmp/t49_rows.png')
            await page.locator('.ach-tiles').screenshot(path='/tmp/t49_tiles.png')
        ok('a fourth level from v.49 is cut to three', await page.evaluate("(() => { CFG.ach.got.przepisy = [1, 2, 3, 4]; achCheck(); return CFG.ach.got.przepisy.length; })()") == 3)
        ok('level kept after deleting the lecture', await page.evaluate("(async () => { LECT = LECT.filter(l => l.id !== 'A9'); await DB.del('A9'); achCheck(); return CFG.ach.got.sluchacz.length; })()") == 1)

        # ---- answers: type mode, "Miałem rację" counted, day logged, modes counted
        await page.evaluate("go('quiz', {kind:'course', course:'Prawo pracy'})")
        await page.evaluate("(() => { CFG.studyMode = 'type'; saveCfg(); const it = CFG.courses['Prawo pracy'].quiz.items; for (let i = 0; i < 26; i++){ it[i].due = Date.now() - 1000; it[i].f.due = Date.now() - 1000; } saveCfg(); render(); })()")
        await page.click('[data-act=studyon]'); await page.wait_for_selector('#sxin')
        n0 = await page.evaluate("(CFG.ach.days[todayYmd()] || {n:0}).n")
        await page.fill('#sxin', 'coś innego'); await page.press('#sxin', 'Enter'); await page.wait_for_timeout(200)
        await page.click('[data-act=sover]'); await page.wait_for_timeout(100)
        await page.click('.sx-next'); await page.wait_for_timeout(1200)
        a = await page.evaluate("({n:CFG.ach.days[todayYmd()].n, over:CFG.ach.ev.over || 0, type:CFG.ach.ev.modes.type || 0})")
        ok('an answer logs the day, the kind and the override', a['n'] == n0 + 1 and a['over'] == 1 and a['type'] == 1, a)
        # pairs 5 of 5 without a mistake
        await page.click('[data-act=smode][data-m=match]'); await page.wait_for_selector('.mx')
        for i in range(5):
            await page.click('.mx-q[data-i="%d"]' % i); await page.click('.mx-a[data-i="%d"]' % i)
        await page.wait_for_selector('[data-act=mnext]'); await page.click('[data-act=mnext]'); await page.wait_for_timeout(1300)
        a = await page.evaluate("({pp5:CFG.ach.ev.pp5 || 0, match:CFG.ach.ev.modes.match || 0, n:CFG.ach.days[todayYmd()].n})")
        ok('pairs 5/5: counted, 5 answers', a['pp5'] == 1 and a['match'] == 5 and a['n'] == n0 + 6, a)
        await page.wait_for_selector('.ach-pop', timeout=3000)
        seen = ''
        for _ in range(12):                     # after midnight "Nocny marek" may come first in the queue
            seen += await page.inner_text('#achpops') if await page.locator('#achpops').count() else ''
            if 'Pięć na pięć' in seen: break
            await page.wait_for_timeout(700)
        ok('hidden badge banner "Pięć na pięć"', 'Pięć na pięć' in seen, seen[:200])
        await page.wait_for_timeout(4200)
        # flip: 4 more answers -> 10 today -> the day counts
        await page.click('[data-act=smode][data-m=flip]'); await page.wait_for_selector('.fc')
        for _ in range(4):
            await page.click('.fc'); await page.wait_for_timeout(250)
            await page.click('.fc-grade [data-g="3"]'); await page.wait_for_timeout(1200)
        d = await page.evaluate("(() => { const s = achStats(); return {n:s.streak.today.n, ok:s.streak.todayOk, flip:CFG.ach.ev.modes.flip}; })()")
        ok('10 answers today: the day counts, flip counted', d['n'] >= 10 and d['ok'] and d['flip'] == 4, d)

        # ---- exam eve: everything due in the subject done the day before the test
        r = await page.evaluate("""(() => {
          const t = ymdAdd(todayYmd(), 1); CFG.events = [{id:'e1', date:t, text:'Kolokwium z prawa pracy', course:'Prawo pracy'}]; saveCfg();
          for (const it of CFG.courses['Prawo pracy'].quiz.items) if (it.due) it.due = Date.now() + 5 * 864e5;
          achAnswer('flip', 1, {kind:'course', course:'Prawo pracy'}); return {eve:CFG.ach.ev.eve || 0, d:CFG.ach.days[todayYmd()].d === true};
        })()""")
        ok('"Ostatnia prosta": all due done the day before the test; day marked all-done', r['eve'] == 1 and r['d'], r)
        await page.wait_for_timeout(4500)

        # ---- backup: kept in the archive, checked on import, merged
        r = await page.evaluate("""(() => {
          const j = JSON.parse(archiveJson()), c = cleanArchive(j).ach;
          const bad = cleanArchive({lectures:[], ach:{days:{'__proto__':{n:5}, 'x':{n:1}, '2026-01-02':{n:'7'}, '2026-01-03':{n:4, d:true}}, ev:{pp5:-1, night:3, modes:{flip:2, evil:9}}, got:{sluchacz:[1, 2, 'x'], hack:[1]}, best:7, init:true}}).ach;
          return {same:JSON.stringify(c.days) === JSON.stringify(Object.fromEntries(Object.entries(CFG.ach.days).map(([k, v]) => [k, v.d ? {n:v.n, d:true} : {n:v.n}]))), pp5:c.ev.pp5,
                  badDays:Object.keys(bad.days), badEv:bad.ev, badGot:bad.got, proto:Object.getPrototypeOf({}).n === undefined};
        })()""")
        ok('archive keeps the days and counters', r['same'] and r['pp5'] == 1, r)
        ok('import cleans junk: bad dates, negative counts, unknown kinds and badges', r['badDays'] == ['2026-01-02', '2026-01-03'] and r['badEv'] == {'night': 3, 'modes': {'flip': 2}} and r['badGot'] == {'sluchacz': [1, 2]} and r['proto'], r)
        r = await page.evaluate("""(() => { const before = CFG.ach.ev.night || 0; mergeAch(cleanAch({days:{'2020-05-05':{n:12}}, ev:{night:5, modes:{tf:7}}, got:{nocny:[1000]}})); return {day:CFG.ach.days['2020-05-05'].n, night:CFG.ach.ev.night, before, tf:CFG.ach.ev.modes.tf, nocny:CFG.ach.got.nocny}; })()""")
        ok('merge from a backup: max of counters, union of days, earliest unlock kept', r['day'] == 12 and r['night'] == max(5, r['before']) and r['tf'] == 7 and r['nocny'][0] <= 1000, r)

        ok('no page errors', not errs, errs)
        ok('no CSP violations', not csp, csp)
        await b.close()
    print('%d/%d passed' % (sum(RES), len(RES)))

if __name__ == "__main__": asyncio.run(main())
