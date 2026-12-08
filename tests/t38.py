# v.38: flashcards from chosen sources – any mix of class notes, presentations, books and statutes.
import asyncio, json, os, re
from playwright.async_api import async_playwright
import cspwait  # noqa: F401
from rt import roundtrip

URL = os.environ.get('T38_URL', 'http://localhost:8766/index.html')
RES = []
def ok(n, c, e=''):
    print(('PASS ' if c else 'FAIL ') + n + (' | ' + str(e)[:300] if e != '' else '')); RES.append(bool(c))

def deck_html(slides):
    css = "<style>@page{size:1280px 720px;margin:0}body{margin:0}section{width:1280px;height:720px;page-break-after:always;font-family:sans-serif;box-sizing:border-box;padding:60px}h1{font-size:50px;margin:0 0 30px}li{font-size:30px}</style>"
    return '<html><head><meta charset="utf-8">' + css + '</head><body>' + ''.join('<section><h1>%s</h1><ul>%s</ul></section>' % (t, ''.join('<li>%s</li>' % x for x in b)) for t, b in slides) + '</body></html>'
def book_html(pages):
    css = "<style>@page{size:A4;margin:20mm}body{font-family:serif;font-size:12pt;line-height:1.5}section{page-break-after:always}</style>"
    return '<html><head><meta charset="utf-8">' + css + '</head><body>' + ''.join('<section><h2>%s</h2>%s</section>' % (h, ''.join('<p>%s</p>' % p for p in ps)) for h, ps in pages) + '</body></html>'

DECK_A = [('Teorie kary', ['Wykład 1', 'Prawo karne']), ('Teoria absolutna', ['kara jako odpłata za zło', 'sprawiedliwa odplata – Kant, Hegel']), ('Teoria względna', ['kara ma zapobiegać przestępstwom', 'prewencja ogólna i szczególna']), ('Teorie mieszane', ['łączą odpłatę z prewencją'])]
DECK_B = [('Struktura przestępstwa', ['Wykład 2']), ('Czyn zabroniony', ['zachowanie człowieka', 'znamiona typu czynu zabronionego']), ('Bezprawność', ['sprzeczność z normą sankcjonowaną']), ('Karygodność', ['społeczna szkodliwość wyższa niż znikoma'])]
TOPICS = ['kara absolutna i odpłata', 'prewencja ogólna', 'prewencja szczególna', 'bezprawność czynu', 'wina i jej stopnie', 'obrona konieczna', 'stan wyższej konieczności', 'usiłowanie', 'przygotowanie', 'współsprawstwo', 'podżeganie', 'pomocnictwo']
BOOK = [('Rozdział %d. %s' % (i + 1, t.capitalize()), ['Ten rozdział omawia zagadnienie: %s. Znacznik%02d. ' % (t, i + 1) + ('Zagadnienie %s jest jednym z podstawowych pojęć części ogólnej prawa karnego i wymaga starannego omówienia przesłanek, skutków oraz poglądów doktryny. ' % t) * 9]) for i, t in enumerate(TOPICS)]
LAW = [('Kodeks karny', ['Art. 1. § 1. Odpowiedzialności karnej podlega ten tylko, kto popełnia czyn zabroniony pod groźbą kary przez ustawę obowiązującą w czasie jego popełnienia.', '§ 2. Nie stanowi przestępstwa czyn zabroniony, którego społeczna szkodliwość jest znikoma.',
        'Art. 25. § 1. Nie popełnia przestępstwa, kto w obronie koniecznej odpiera bezpośredni, bezprawny zamach na jakiekolwiek dobro chronione prawem.', '§ 2. W razie przekroczenia granic obrony koniecznej sąd może zastosować nadzwyczajne złagodzenie kary.',
        'Art. 26. § 1. Nie popełnia przestępstwa, kto działa w celu uchylenia bezpośredniego niebezpieczeństwa grożącego jakiemukolwiek dobru chronionemu prawem.'] * 3)]

async def main():
    px = os.environ.get('HTTPS_PROXY') if URL.startswith('https') else None
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'], proxy={'server': px} if px else None)
        mk = await b.new_page(); pdfs = {}
        for k, h in [('a', deck_html(DECK_A)), ('b', deck_html(DECK_B))]:
            await mk.set_content(h); pdfs[k] = list(await mk.pdf(width='1280px', height='720px', print_background=True))
        await mk.set_content(book_html(BOOK)); pdfs['book'] = list(await mk.pdf(format='A4'))
        await mk.set_content(book_html(LAW)); pdfs['law'] = list(await mk.pdf(format='A4'))
        await mk.close()
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, service_workers='block', ignore_https_errors=bool(px))
        await ctx.add_init_script("(() => { try { const d = JSON.parse(localStorage.getItem('slucham_debug') || '{}'); if (d.quizLv === undefined){ d.quizLv = 1; localStorage.setItem('slucham_debug', JSON.stringify(d)); } } catch {} })()")  # questions from before v.57: the easy level, so the old mocks pass its checks
        page = await ctx.new_page(); errs = []; csp = []
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.on('console', lambda m: csp.append(m.text) if 'Content Security Policy' in m.text else None)
        G = {'reqs': []}
        async def g(route):
            j = json.loads(route.request.post_data or '{}'); sysm = j['messages'][0]['content']; u = j['messages'][1]['content']
            G['reqs'].append({'sys': sysm, 'u': u})
            marks = re.findall(r'\{(@[\d.]+)\}', u)
            n = len(G['reqs'])
            ask = int(re.search(r'Liczba pytań: (\d+)', u).group(1)); G['asks'] = G.get('asks', []) + [ask]
            cnt = ask
            items = [{'q': 'Pytanie %d.%d o %s?' % (n, i, (marks[i % len(marks)] if marks else 'notatki')), 'a': 'Odpowiedź %d.%d.' % (n, i), 'src': [marks[i % len(marks)]] if marks else []} for i in range(cnt)]
            await route.fulfill(json={'choices': [{'message': {'content': json.dumps({'items': items})}}], 'usage': {'total_tokens': 900}})
        await ctx.route('https://api.groq.com/**', g)
        await page.goto(URL)
        await page.evaluate("localStorage.clear(); localStorage.setItem('slucham_cfg', JSON.stringify({sttKey:'gsk_FAKE', keyOk:true, courses:{'Prawo karne':{}}})); localStorage.setItem('slucham_debug', JSON.stringify({tpm:100000}))")
        await page.reload(); await page.wait_for_function('!!DB.db')
        await page.evaluate("""async ps => {
          const add = async (d, kind, name) => { const r = await readMaterial(new Blob([new Uint8Array(d)]), kind, null); return saveMaterial(r.pages, kind, name, 'Prawo karne', ''); };
          await add(ps.a, 'slides', 'W1 Teorie kary'); await add(ps.b, 'slides', 'W2 Przestępstwo'); await add(ps.book, 'book', 'Podręcznik prawa karnego'); await add(ps.law, 'law', 'Kodeks karny');
          for (const L of [{id:'K1', course:'Prawo karne', topic:'Teorie kary', startedAt:Date.now() - 9 * 864e5, status:'done', notes:'## Teorie kary\\n- teoria absolutna: odpłata\\n- teoria względna: prewencja', transcript:[{t:0, text:'teorie kary'}]},
                           {id:'K2', course:'Prawo karne', topic:'Obrona konieczna', startedAt:Date.now() - 2 * 864e5, status:'done', notes:'## Obrona konieczna\\n- odparcie bezpośredniego bezprawnego zamachu\\n- przekroczenie granic obrony koniecznej, stan wyższej konieczności', transcript:[{t:0, text:'obrona konieczna'}]}]){ LECT.push(L); await DB.put(L); }
        }""", pdfs)
        await page.wait_for_timeout(500)
        mats = await page.evaluate("MATS.map(m => [m.name, m.kind, m.chunks])")
        ok('test materials loaded', len(mats) == 4, mats)

        # ---- the picker on a subject without questions
        await page.evaluate("go('quiz', {kind:'course', course:'Prawo karne'})")
        txt = await page.inner_text('#qpick')
        ok('picker: "Nowy zestaw fiszek" with groups', all(x in txt for x in ['Nowy zestaw fiszek', 'Sprawdzające', 'Do nauki', 'Notatki z zajęć', 'Prezentacje', 'Podręczniki', 'Ustawy', 'W1 Teorie kary', 'Podręcznik prawa karnego', 'Kodeks karny']), txt[:400])
        checked = await page.evaluate("[...document.querySelectorAll('#qpick input:checked')].map(i => i.dataset.qp)")
        ok('by default all class notes of the subject are ticked, materials not', sorted(checked) == ['L:K1', 'L:K2'], checked)
        ok('one button: "Ułóż 15 pytań"', 'Ułóż 15 pytań' in await page.inner_text('#qpgo'))
        await page.click('#qpick [data-act=qpall][data-g=notes]')
        ok('nothing ticked: button off, a hint says why', await page.is_disabled('#qpgo') and 'co najmniej jedno' in await page.inner_text('#qpcount'))
        await page.click('#qpick .qp-row:has-text("W1 Teorie kary")')
        ok('ticking a row turns the button back on', not await page.is_disabled('#qpgo') and 'Zaznaczone: 1 źródło' in await page.inner_text('#qpcount'))

        # ---- presentation 1 only (4 questions at a time in this test)
        await page.fill('#qpn', '4'); await page.locator('#qpn').blur()
        await page.click('#qpgo'); await page.wait_for_function("quizCount(CFG.courses['Prawo karne'].quiz) > 0", timeout=20000)
        r1 = G['reqs'][-1]
        ok('made from the mixed-sources prompt', r1['sys'].startswith('Na podstawie podanych materiałów'), r1['sys'][:80])
        ok('only presentation 1 was sent', 'Teoria absolutna' in r1['u'] and 'Bezprawność' not in r1['u'] and 'Znacznik' not in r1['u'] and 'odpłata\n' not in r1['u'] and 'Wykład ' not in r1['u'].split('Materiały')[1][:40], r1['u'][:500])
        ok('title slide left out', '### slajd 1 ' not in r1['u'], re.findall(r'### [^\n]*', r1['u']))
        q = await page.evaluate("CFG.courses['Prawo karne'].quiz")
        ok('questions keep their source on the card', all(it.get('s') and it['s'][0]['kind'] == 'slides' and it['s'][0]['name'] == 'W1 Teorie kary' for it in q['items'][:3]), q['items'][:2])
        ok('choice remembered with the questions', q.get('pick') == ['M:' + await page.evaluate("MATS.find(m => m.name === 'W1 Teorie kary').id")] and q.get('from') == 'mix', [q.get('pick'), q.get('from')])
        await page.click('.set-card >> nth=0'); await page.wait_for_selector('.qcard')      # v.67: the questions are in the set
        await page.click('.qcard summary'); await page.click('.qcard[open] [data-act=qsrc]'); await page.wait_for_selector('#srcpanel:not([hidden])')
        sp = await page.inner_text('#srcpanel')
        ok('source chip opens the slide', 'W1 Teorie kary' in sp and re.search(r'odpłat|prewencj|odpłatą', sp), sp[:200])
        await page.click('[data-act=srcclose]'); await page.click('header [data-act=quiz]'); await page.wait_for_timeout(300)      # v.67: back from the set

        # ---- a book alone: the next stretch each time
        await page.click('[data-act=qpopen]'); await page.wait_for_selector('#qpick')
        last = await page.evaluate("[...document.querySelectorAll('#qpick input:checked')].map(i => i.dataset.qp)")
        ok('...last choice ticked', len(last) == 1 and last[0].startswith('M:'), last)
        await page.click('#qpick .qp-row:has-text("W1 Teorie kary")'); await page.click('#qpick .qp-row:has-text("Podręcznik prawa karnego")')
        n0 = len(G['reqs']); await page.click('#qpgo'); await page.wait_for_function("document.querySelector('#qpick') === null", timeout=20000)
        u1 = G['reqs'][n0]['u']; z1 = sorted(set(re.findall(r'Znacznik(\d\d)', u1)))
        n0b = len(G['reqs']); await page.click('[data-act=qpopen]'); await page.click('#qpgo'); await page.wait_for_function("document.querySelector('#qpick') === null", timeout=20000)
        u2 = G['reqs'][n0b]['u']; z2 = sorted(set(re.findall(r'Znacznik(\d\d)', u2)))
        ok('book only: no slides or notes sent', 'Teoria absolutna' not in u1 and 'Znacznik' in u1, u1[:300])
        ok('the next time: further chapters of the book', z1 and z2 and not set(z1) & set(z2), [z1, z2])
        ok('book questions point at pages', await page.evaluate("CFG.courses['Prawo karne'].quiz.items.some(it => it.s && it.s[0].kind === 'book' && /^s\\. /.test(it.s[0].label))"))

        # ---- notes + book: the matching chapters
        await page.click('[data-act=qpopen]'); await page.click('#qpick .qp-row:has-text("Obrona konieczna")')
        n1 = len(G['reqs']); await page.click('#qpgo'); await page.wait_for_function("document.querySelector('#qpick') === null", timeout=20000)
        u3 = G['reqs'][n1]['u']
        ok('class notes and the book together', 'odparcie bezpośredniego' in u3 and 'Znacznik' in u3, u3[:300])
        ok('with notes: the book chapters that fit the lecture', 'Znacznik06' in u3 or 'Znacznik07' in u3, sorted(set(re.findall(r'Znacznik(\d\d)', u3))))
        # ---- statute with presentation 2
        await page.click('[data-act=qpopen]')
        for name in ['Obrona konieczna', 'Podręcznik prawa karnego', 'W2 Przestępstwo', 'Kodeks karny']:
            await page.click('#qpick .qp-row:has-text("%s")' % name)
        n2 = len(G['reqs']); await page.click('#qpgo'); await page.wait_for_function("document.querySelector('#qpick') === null", timeout=20000)
        u4 = G['reqs'][n2]['u']
        ok('presentation 2 + statute: both sent, nothing else', 'Bezprawność' in u4 and 'Art. 25' in u4 and 'Znacznik' not in u4 and 'Teoria absolutna' not in u4, u4[:300])
        ok('statute questions point at articles', await page.evaluate("CFG.courses['Prawo karne'].quiz.items.some(it => it.s && it.s.some(r => r.kind === 'law' && /art/.test(r.label)))"))

        # ---- learning: the flashcard shows the source
        await page.evaluate("(() => { const q = CFG.courses['Prawo karne'].quiz; q.items.forEach(i => { delete i.f; delete i.due; }); const i = q.items.findIndex(x => x.s); q.items.unshift(q.items.splice(i, 1)[0]); saveCfg(); })()")
        await page.click('[data-act=studyon]'); await page.click('[data-act=flip]')
        ok('flashcard back has the source chip', await page.locator('.fc-back [data-act=qsrc]').count() >= 1)
        await page.click('.fc-back [data-act=qsrc]'); await page.wait_for_selector('#srcpanel:not([hidden])')
        ok('...and it opens the fragment (card stays turned)', await page.locator('.fc.flipped').count() == 1)
        await page.click('[data-act=srcclose]'); await page.click('[data-act=studyoff]')

        # ---- a lecture's own flashcards: as before unless something else is ticked
        await page.evaluate("go('quiz', {kind:'lecture', id:'K1'})")
        lc = await page.evaluate("[...document.querySelectorAll('#qpick input:checked')].map(i => i.dataset.qp)")
        ok('lecture flashcards: that lecture ticked by default', lc == ['L:K1'], lc)
        ok('...and it offers the subject\'s materials too', await page.locator('#qpick .qp-row').count() == 6)
        n3 = len(G['reqs']); await page.click('#qpgo'); await page.wait_for_function("quizCount(LECT.find(l => l.id === 'K1').quiz) > 0", timeout=20000)
        ok('lecture alone: the usual prompt from notes', G['reqs'][n3]['sys'].startswith('Na podstawie notatek z wykładu'), G['reqs'][n3]['sys'][:60])

        # ---- material removed later: the card keeps a short excerpt
        await page.evaluate("(async () => { await deleteMaterial(MATS.find(m => m.name === 'W1 Teorie kary').id); go('quiz', {kind:'course', course:'Prawo karne'}); })()")
        await page.wait_for_timeout(300)
        await page.evaluate("(() => { const q = CFG.courses['Prawo karne'].quiz, S = q.sets.find(S => S.ids.some(id => q.items.some(i => i.id === id && (i.s || []).some(r => r.name === 'W1 Teorie kary')))); go('qset', {kind:'course', course:'Prawo karne', set:S.id}); })()")
        await page.wait_for_selector('.qcard')      # v.67: the set that holds the slide questions
        await page.evaluate("document.querySelectorAll('.qcard').forEach(d => d.open = true)")
        chip = page.locator('.qcard [data-act=qsrc][aria-label*="W1 Teorie kary"]').first
        await chip.click(); await page.wait_for_selector('#srcpanel:not([hidden])')
        ok('deleted material: the saved excerpt is shown with a note', 'nie ma już na urządzeniu' in await page.inner_text('#srcpanel'))
        await page.click('[data-act=srcclose]')
        ok('picker no longer lists the deleted presentation', 'W1 Teorie kary' not in (await page.evaluate("quizOptions({kind:'course', course:'Prawo karne'}).map(o => o.name).join('|')")))

        # ---- how many questions: typed, 1–60, made in batches of 15
        await page.evaluate("go('quiz', {kind:'lecture', id:'K2'})"); await page.wait_for_selector('#qpn')
        ok('count field instead of a fixed number (lecture: 10)', await page.input_value('#qpn') == '10' and 'Ułóż 10 pytań' in await page.inner_text('#qpgo'))
        await page.fill('#qpn', '999'); await page.wait_for_timeout(100)      # the field takes 3 digits
        ok('999 becomes 150 (v.67), with a note', await page.input_value('#qpn') == '150' and 'Maksymalnie 150' in await page.inner_text('#qpmax') and 'Ułóż 150 pytań' in await page.inner_text('#qpgo'), [await page.input_value('#qpn'), await page.inner_text('#qpmax')])
        ok('"+" switched off at the top', await page.is_disabled('[data-act=qpn][data-d="1"]'))
        await page.fill('#qpn', 'abc'); await page.locator('#qpn').blur(); await page.wait_for_timeout(100)
        ok('letters and empty: back to 1 when leaving the field', await page.input_value('#qpn') == '1' and await page.is_disabled('[data-act=qpn][data-d="-1"]'), await page.input_value('#qpn'))
        await page.fill('#qpn', '0'); await page.locator('#qpn').blur(); ok('zero becomes 1', await page.input_value('#qpn') == '1')
        await page.fill('#qpn', '38'); await page.click('[data-act=qpn][data-d="1"]'); await page.click('[data-act=qpn][data-d="1"]'); await page.click('[data-act=qpn][data-d="-1"]')
        ok('steppers move by one', await page.input_value('#qpn') == '39')
        ok('a hint says big numbers take longer', 'partiami' in await page.inner_text('#qpmax'))
        a0 = len(G.get('asks', [])); await page.click('#qpgo')
        await page.wait_for_function("quizCount(LECT.find(l => l.id === 'K2').quiz) >= 39", timeout=30000)
        asks = G['asks'][a0:]
        ok('39 questions asked as 15 + 15 + 9', asks == [15, 15, 9], asks)
        ok('later batches are told what not to repeat', 'Te pytania już są' in G['reqs'][-1]['u'] and 'Te pytania już są' not in G['reqs'][-3]['u'], [r['u'][:60] for r in G['reqs'][-3:]])
        q39 = await page.evaluate("LECT.find(l => l.id === 'K2').quiz")
        ok('all 39 saved, the number remembered', len(q39['items']) == 39 and q39.get('n') == 39, [len(q39['items']), q39.get('n')])
        await page.click('[data-act=qpopen]'); await page.wait_for_selector('#qpn')
        ok('next time: same number, limit = what still fits (150 - 39)', await page.input_value('#qpn') == '39' and await page.get_attribute('#qpn', 'data-max') == '111' and 'tyle jeszcze się zmieści' in await page.inner_text('#qpmax'), [await page.input_value('#qpn'), await page.get_attribute('#qpn', 'data-max')])
        await page.evaluate("(async () => { const L = LECT.find(l => l.id === 'K2'); L.quiz.items.forEach((it, i) => { if (i < 50) it.due = Date.now() + 864e5; }); await DB.put(L); render(); })()")
        await page.evaluate("render()"); await page.wait_for_timeout(200)
        ok('v.67: answered or not, every question in a set counts – still 111', await page.get_attribute('#qpn', 'data-max') == '111' and await page.input_value('#qpn') == '39', [await page.get_attribute('#qpn', 'data-max'), await page.input_value('#qpn')])
        await page.click('[data-act=qpclose]')
        rt = await roundtrip(page); ok('archive import keeps sources, choice and reading position', rt == [], rt)
        bad = await page.evaluate("cleanQuiz({from:'mix', pick:['M:ok1', 'X:bad', 'L:__proto__x', 5], seen:{'__proto__':3, ok1:2, bad:-1}, items:[{q:'a', a:'b', s:[{kind:'evil', name:'x'}, {kind:'book', name:'B', label:'s. 3', mid:'ok1', key:'k', x:'t'}]}]})")
        ok('cleanQuiz keeps only valid sources and choices', bad == {'from': 'mix', 'items': [{'q': 'a', 'a': 'b', 's': [{'kind': 'book', 'name': 'B', 'label': 's. 3', 'mid': 'ok1', 'key': 'k', 'x': 't'}]}], 'pick': ['M:ok1', 'L:__proto__x'], 'seen': {'ok1': 2}}, bad)
        ok('no page errors', not errs, errs)
        ok('no CSP violations', not csp, csp)
        await b.close()
    print('%d/%d passed' % (sum(RES), len(RES)))
if __name__ == '__main__':
    asyncio.run(main())
