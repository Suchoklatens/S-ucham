"""v.71: flashcards that teach – lessons: kind of a new set, lessons cut from the notes, explanation cards with
„Rozumiem” (confetti) / „Nie rozumiem” (card drops, comes back simpler), gap and pair exercises, the end of a lesson,
„Sprawdź się”, the archive, an archive copy, the model's instruction."""
import asyncio, json, os, re, time
from playwright.async_api import async_playwright
import cspwait  # noqa: F401
URL = os.environ.get('T71_URL', 'http://localhost:8766/index.html')
RES = []
def ok(n, c, e=''):
    print(('PASS ' if c else 'FAIL ') + n + (' | ' + str(e)[:300] if e != '' else '')); RES.append(bool(c))

SECS = ['## Prawa człowieka\nPrawa człowieka (W. Osiatyński) – powszechne prawa moralne o charakterze podstawowym, przynależne każdej jednostce w jej kontaktach z państwem. ' + 'Zdanie wyjaśniające numer %d o źródłach i cechach praw człowieka. ' * 40,
        '## Generacje praw\nI generacja: prawa osobiste i polityczne. II generacja: prawa ekonomiczne, socjalne i kulturalne. III generacja: prawa solidarnościowe. ' + 'Zdanie numer %d o kolejnych generacjach praw. ' * 40,
        '## Historia praw człowieka\nMagna Charta Libertatum z 1215 r., Habeas Corpus Act z 1679 r., Deklaracja praw człowieka i obywatela z 1789 r. ' + 'Zdanie numer %d o historii. ' * 50,
        '## Godność\nGodność jest źródłem praw i wolności. ' + 'Zdanie numer %d o godności człowieka i jej znaczeniu. ' * 40]
NOTES = '\n\n'.join(SECS)
CALLS = []

def lesson_json(n):
    return {'title': 'Lekcja testowa %d' % n,
            'learn': [{'title': 'Prawa człowieka', 'plain': 'Prawa, które masz dlatego, że jesteś człowiekiem. Państwo ma je szanować.', 'def': 'Powszechne prawa moralne o charakterze podstawowym.', 'keys': ['powszechne', 'moralne', 'wobec państwa'], 'ex': 'Ania nie może być torturowana, nawet gdyby ustawa na to pozwalała.', 'why': 'Chronią jednostkę przed państwem.', 'hook': 'Masz je od urodzenia, jak imię.', 'alt': 'Wyobraź sobie zasady, których żadne państwo nie może Ci odebrać. To są prawa człowieka.', 'src': ['@1']},
                      {'title': 'Trzy generacje praw', 'plain': 'Prawa dzieli się na trzy grupy według tego, kiedy się pojawiły.', 'keys': ['I osobiste', 'II ekonomiczne', 'III solidarnościowe'], 'ex': 'Prawo do głosowania to I generacja, prawo do nauki to II.', 'alt': 'Najpierw wolność, potem równość, na końcu braterstwo.', 'src': []},
                      {'title': 'Godność', 'plain': 'Godność jest źródłem wszystkich praw.', 'ex': 'Bartek ma prawa, bo jest człowiekiem, a nie dlatego, że coś zrobił.', 'alt': 'Każdy ma wartość tylko dlatego, że jest człowiekiem.'}],
            'gaps': [{'c': 1, 'text': 'Prawa człowieka to ___ prawa moralne.', 'ans': 'powszechne', 'opts': ['lokalne', 'umowne'], 'hint': 'Dotyczą każdego.', 'why': 'Należą się każdemu człowiekowi.'},
                     {'c': 2, 'text': 'Prawa II generacji to prawa ____ i socjalne.', 'ans': 'ekonomiczne', 'opts': ['polityczne', 'solidarnościowe'], 'hint': 'Chodzi o równość.', 'why': 'II generacja to świadczenia od państwa.'},
                     {'c': 3, 'text': 'Bez luki.', 'ans': 'zle', 'opts': ['x']},
                     {'c': 3, 'text': 'Źródłem praw jest ___.', 'ans': 'godność', 'opts': ['godność']}],
            'pairs': [{'hint': 'Kolejność jak w haśle rewolucji.', 'items': [['I generacja', 'wolność'], ['II generacja', 'równość'], ['III generacja', 'braterstwo']]}]}

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, service_workers='block', has_touch=True, is_mobile=True)
        state = {'n': 0, 'bad': 0}
        async def claude(route):
            j = json.loads(route.request.post_data or '{}'); sysm = j['system']; u = j['messages'][0]['content']
            CALLS.append((sysm, u))
            if 'korepetytorem' in sysm:
                state['n'] += 1
                if state['bad']:
                    state['bad'] -= 1; content = 'to nie jest json'
                else:
                    content = json.dumps(lesson_json(state['n']), ensure_ascii=False)
            else:   # questions for „Sprawdź się”
                m = re.search(r'(\d+) pyta', sysm + u); k = 4
                items = [{'q': 'Pytanie sprawdzające %d %d?' % (len(CALLS), i), 'a': 'Odpowiedź %d.' % i} for i in range(k)]
                content = json.dumps({'items': items}, ensure_ascii=False)
            await asyncio.sleep(.3)
            await route.fulfill(json={'content': [{'type': 'text', 'text': content}], 'stop_reason': 'end_turn', 'usage': {'input_tokens': 500, 'output_tokens': 400}})
        await ctx.route('https://api.anthropic.com/**', claude)
        page = await ctx.new_page(); errs = []
        page.on('pageerror', lambda e: errs.append(str(e)))
        await page.goto(URL)
        await page.evaluate("localStorage.setItem('slucham_cfg', JSON.stringify({sttKey:'k', keyOk:true, claudeKey:'sk-ant-FAKE'}))"); await page.reload(); await page.wait_for_function("!!DB.db")
        now = int(time.time() * 1000)
        L1 = {'id': 'Ll1', 'course': 'Ochrona praw człowieka', 'topic': 'Ochrona PC 1', 'startedAt': now - 7200000, 'status': 'done', 'notes': NOTES, 'transcript': [{'t': 0, 'text': 'x'}]}
        await page.evaluate("async L => { LECT.push(L); await DB.put(L); sortLect(); go('quiz', {kind:'lecture', id:'Ll1'}); }", L1); await page.wait_for_timeout(400)

        # the instruction for the model follows the humanizer rules
        sysl = await page.evaluate("SYS_LEARN")
        ok('instruction: plain words, no staged contrasts, no dashes, no inflated words, facts only from the material',
           all(x in sysl for x in ('prostą polszczyzną', 'to nie X, ale Y', 'Nie łącz zdań myślnikiem', 'kluczowy', 'wyłącznie z materiału', '"alt"')), len(sysl))

        ok('new set: choice "Sprawdzające" / "Do nauki"', await page.evaluate("document.querySelectorAll('.qk-tile').length === 2 && document.querySelector('.qk-tile.on').dataset.k === 'test'"))
        await page.click('.qk-tile[data-k=learn]'); await page.wait_for_timeout(200)
        ok('"Do nauki": no level or number of questions, button "Ułóż lekcje"', await page.evaluate("!document.querySelector('#qpick .lv-seg') && !document.getElementById('qpn') && document.getElementById('qpgo').textContent === 'Ułóż lekcje'"))
        parts = await page.evaluate("learnSplit(quizSource({kind:'lecture', id:'Ll1'}).src).map(x => [x.title, x.text.length])")
        ok('material cut into lessons by its headings (small parts joined)', 2 <= len(parts) <= 4 and all(400 < x[1] < 4600 for x in parts) and parts[0][0] == 'Prawa człowieka', parts)
        await page.click('#qpgo'); await page.wait_for_timeout(300)
        st = await page.evaluate("({view:VIEW.name, n:LECT[0].learn && LECT[0].learn.kits[0].lessons.length, title:LECT[0].learn && LECT[0].learn.kits[0].title, busy:document.querySelector('.ln-spin') !== null})")
        ok('lessons made: kit screen, first lesson being prepared', st['view'] == 'learn' and st['n'] == len(parts) and st['title'] == 'Nauka 1' and st['busy'], st)
        await page.wait_for_timeout(900)
        st = await page.evaluate("(() => { const K = LECT.find(l => l.id === 'Ll1').learn.kits[0]; return {c0:!!K.lessons[0].cards, c1:!!K.lessons[1].cards, t0:K.lessons[0].title, n:K.lessons[0].cards && K.lessons[0].cards.length, order:K.lessons[0].cards && K.lessons[0].cards.map(c => c.t + (c.t === 'gap' ? c.c : ''))}; })()")
        ok('first lesson ready (title from the model), only the first one made so far', st['c0'] and not st['c1'] and st['t0'] == 'Lekcja testowa 1', st)
        ok('order: two ideas, their gaps, next idea, its gap, pairs; bad gaps dropped', st['order'] == ['learn', 'learn', 'gap0', 'gap1', 'learn', 'pairs'], st['order'])
        usr = CALLS[-1][1]
        ok('the request: lesson number and its material only', usr.startswith('Lekcja 1 z ') and 'Prawa człowieka' in usr and 'Historia praw' not in usr, usr[:120])

        await page.click('[data-act=lnopen]'); await page.wait_for_timeout(500)
        st = await page.evaluate("({card:!!document.querySelector('.ln-card'), t:document.querySelector('.ln-title').textContent, labs:[...document.querySelectorAll('.ln-card .ln-lab')].map(x => x.textContent), dots:document.querySelectorAll('.ln-dots i').length, btn:[...document.querySelectorAll('.ln-btns .btn')].map(x => x.textContent)})")
        ok('"Poznaj" card: title, plain words, definition, what to remember, example, why, hook', st['card'] and st['t'] == 'Prawa człowieka' and st['labs'] == ['Po ludzku', 'Z notatek', 'Zapamiętaj', 'Przykład', 'Dlaczego tak?', 'Skojarzenie'], st)
        ok('buttons "Nie rozumiem" and "Rozumiem", progress dots', st['btn'] == ['Nie rozumiem', 'Rozumiem'] and st['dots'] == 6, st)
        ok('next lesson prepared in the background', await page.evaluate("new Promise(r => setTimeout(() => r(!!LECT[0].learn.kits[0].lessons[1].cards), 900))"))

        await page.click('[data-act=lnok]'); await page.wait_for_timeout(150)
        conf = await page.evaluate("!!document.querySelector('.confetti')")
        await page.wait_for_timeout(900)
        st = await page.evaluate("({i:LEARN.i, t:(document.querySelector('.ln-title') || {}).textContent})")
        ok('"Rozumiem": confetti, next card', conf and st['i'] == 1 and st['t'] == 'Trzy generacje praw', (conf, st))

        await page.click('[data-act=lnno]'); await page.wait_for_timeout(200)
        note = await page.evaluate("(document.querySelector('.back-note') || {}).textContent || ''")
        await page.wait_for_timeout(900)
        st = await page.evaluate("({i:LEARN.i, q:LEARN.q.length, last:LEARN.q[LEARN.q.length - 1]})")
        ok('"Nie rozumiem": card drops with the note, comes back at the end, simpler', 'Wróci na końcu lekcji' in note and st['q'] == 7 and st['last']['alt'] and st['last']['i'] == 1, (note, st))

        # gap: wrong, then right
        ok('gap card: sentence with a gap, hint, word bank of 3', await page.evaluate("!!document.querySelector('.ln-sent .ln-gap') && !!document.querySelector('.ln-hint') && document.querySelectorAll('.ln-bank .sx-opt').length === 3"))
        await page.click('.ln-bank [data-w="lokalne"]'); await page.wait_for_timeout(250)
        st = await page.evaluate("({try:(document.querySelector('.ln-try') || {}).textContent || '', dis:document.querySelector('.ln-bank [data-w=\"lokalne\"]').disabled, next:!!document.querySelector('[data-act=lnnext]'), calm:document.querySelector('.ln-wrap').classList.contains('ln-calm')})")
        ok('wrong word: crossed out, reminder of the idea, no "Dalej" yet, card does not jump', 'Przypomnij sobie' in st['try'] and st['dis'] and not st['next'] and st['calm'], st)
        await page.click('.ln-bank [data-w="powszechne"]'); await page.wait_for_timeout(250)
        st = await page.evaluate("({gap:document.querySelector('.ln-gap').textContent, ok:document.querySelector('.ln-card').classList.contains('is-ok'), why:(document.querySelector('.ln-card .sx-ans') || {}).textContent})")
        ok('right word: in the gap, green, why it is right', st['gap'] == 'powszechne' and st['ok'] and 'każdemu' in st['why'], st)
        await page.click('[data-act=lnnext]'); await page.wait_for_timeout(400)
        # second gap: two wrong → answer shown and the gap comes back
        await page.click('.ln-bank [data-w="polityczne"]'); await page.wait_for_timeout(200)
        await page.click('.ln-bank [data-w="solidarnościowe"]'); await page.wait_for_timeout(250)
        st = await page.evaluate("({rev:document.querySelector('.ln-card').classList.contains('is-bad'), res:(document.querySelector('.ln-card .sx-res') || {}).textContent, q:LEARN.q.length})")
        ok('two wrong words: the answer is shown, the gap comes back at the end', st['rev'] and 'ekonomiczne' in st['res'] and st['q'] == 8, st)
        await page.click('[data-act=lnnext]'); await page.wait_for_timeout(400)
        await page.click('[data-act=lnok]'); await page.wait_for_timeout(1100)   # Godność

        # pairs
        ok('pairs card', await page.evaluate("document.querySelectorAll('.mx-q').length === 3 && document.querySelectorAll('.mx-a').length === 3"))
        await page.click('.mx-q[data-i="0"]'); await page.click('.mx-a[data-i="1"]'); await page.wait_for_timeout(200)
        ok('wrong pair: marked, says so', await page.evaluate("document.querySelector('.mx-q[data-i=\"0\"]').classList.contains('bad') && document.querySelector('.ln-note').textContent.includes('nie ta para')"))
        for k in range(3):
            await page.click('.mx-q[data-i="%d"]' % k); await page.click('.mx-a[data-i="%d"]' % k); await page.wait_for_timeout(150)
        ok('all pairs: "Dalej"', await page.evaluate("document.querySelectorAll('.mx-q.ok').length === 3 && !!document.querySelector('[data-act=lnnext]')"))
        await page.click('[data-act=lnnext]'); await page.wait_for_timeout(400)

        # the card that was not understood comes back, explained more simply
        st = await page.evaluate("({h:document.querySelector('.ln-wrap .mini-h').textContent, alt:[...document.querySelectorAll('.ln-card .ln-lab')].map(x => x.textContent)[0], t:document.querySelector('.ln-title').textContent})")
        ok('the not-understood card back: "Jeszcze raz, prościej" with the simpler explanation first', st['h'] == 'Jeszcze raz, prościej' and st['alt'] == 'Inaczej' and st['t'] == 'Trzy generacje praw', st)
        await page.click('[data-act=lnok]'); await page.wait_for_timeout(1100)
        await page.click('.ln-bank [data-w="ekonomiczne"]'); await page.wait_for_timeout(200); await page.click('[data-act=lnnext]'); await page.wait_for_timeout(400)

        st = await page.evaluate("({fin:LEARN.fin, h:(document.querySelector('.ln-fin h2') || {}).textContent, items:[...document.querySelectorAll('.ln-done li')].map(x => x.textContent), next:(document.querySelector('.ln-fin [data-act=lnopen]') || {}).textContent, done:LECT[0].learn.kits[0].lessons[0].done})")
        ok('end of the lesson: what was learnt, next lesson, lesson marked done', st['fin'] and st['h'] == 'Lekcja skończona' and len(st['items']) == 3 and st['next'].startswith('Następna lekcja') and st['done'], st)
        ok('end screen mentions the idea that needed a second look', await page.evaluate("document.querySelector('.ln-fin .help').textContent.includes('wracałeś')"))

        # check yourself: test flashcards from this lesson
        await page.click('[data-act=lncheck]'); await page.wait_for_timeout(2500)
        st = await page.evaluate("({view:VIEW.name, title:(document.querySelector('.page-title') || {}).textContent, n:LECT[0].quiz && LECT[0].quiz.items.length, sets:LECT[0].quiz && LECT[0].quiz.sets.length})")
        ok('"Sprawdź się": a set of checking flashcards from this lesson, opened', st['view'] == 'qset' and st['title'].startswith('Sprawdzian: Lekcja testowa 1') and st['n'] and st['sets'] == 1, st)
        ok('…made from this lesson\'s material only', 'Prawa człowieka' in CALLS[-1][1] and 'Historia praw' not in CALLS[-1][1], CALLS[-1][1][:100])

        # the archive on the Powtórka screen
        await page.evaluate("go('quiz', {kind:'lecture', id:'Ll1'})"); await page.wait_for_timeout(300)
        st = await page.evaluate("({h:[...document.querySelectorAll('.set-head h2')].map(x => x.textContent), kit:(document.querySelector('[data-act=learn] b') || {}).textContent, meta:(document.querySelector('[data-act=learn] small') || {}).textContent})")
        ok('archive: "Lekcje do nauki" above the sets, with progress', st['h'][:2] == ['Lekcje do nauki', 'Zestawy fiszek'] and st['kit'] == 'Nauka 1' and 'ukończone 1' in st['meta'], st)
        await page.click('[data-act=learn]'); await page.wait_for_timeout(300)
        st = await page.evaluate("({rows:[...document.querySelectorAll('.ln-row')].map(r => r.querySelector('.ln-state').textContent), start:document.querySelector('.set-start .btn').textContent})")
        ok('kit screen: done / ready / later, "Dalej: lekcja 2"', st['rows'][0].endswith('ukończona') and 'pojęci' in st['rows'][1] and 'po otwarciu' in st['rows'][-1] and st['start'] == 'Dalej: lekcja 2', st)

        # a lesson not made yet is made when opened; an unreadable reply is asked once more
        state['bad'] = 1
        last = await page.evaluate("LECT[0].learn.kits[0].lessons.length - 1")
        await page.click('.ln-row >> nth=%d' % last); await page.wait_for_timeout(250)
        ok('opening a lesson not made yet: says it is being prepared', 'Przygotowuję lekcję' in await page.evaluate("document.getElementById('lnmsg').textContent"))
        await page.wait_for_timeout(1500)
        ok('…then it starts (an unreadable reply was asked again)', await page.evaluate("LEARN.key !== '' && !!document.querySelector('.ln-card')"))
        await page.click('[data-act=lnstop]'); await page.wait_for_timeout(300)
        ok('"Przerwij": back to the list', await page.evaluate("!LEARN.key && document.querySelectorAll('.ln-row').length > 1"))

        # archive copy keeps the lessons; reload keeps them
        rt = await page.evaluate("""(() => { const L = LECT.find(l => l.id === 'Ll1'), c = cleanLecture(JSON.parse(JSON.stringify(L)));
          return {same:JSON.stringify(c.learn) === JSON.stringify(JSON.parse(JSON.stringify(L.learn))), kits:c.learn && c.learn.kits.length}; })()""")
        ok('archive copy keeps the lessons as they are', rt['same'] and rt['kits'] == 1, rt)
        bad = await page.evaluate("""(() => { const c = cleanLearn({kits:[{id:'k1', title:'X', lessons:[{id:'l1', title:'A', src:'tekst', map:{'@1':['Ll1', 0], '__proto__':['x', 1], 'zly':1}, cards:[{t:'learn', title:'T', plain:'P', keys:[1, 'ok']}, {t:'gap', text:'bez luki', ans:'a', opts:['b']}, {t:'pairs', items:[['a', 'b']]}, {t:'evil'}]}]}, {id:'__proto__', title:'Y', lessons:[]}]});
          return {kits:c.kits.length, map:Object.keys(c.kits[0].lessons[0].map), cards:c.kits[0].lessons[0].cards.map(x => x.t), keys:c.kits[0].lessons[0].cards[0].keys}; })()""")
        ok('archive copy: bad cards, keys and markers dropped', bad == {'kits': 1, 'map': ['@1'], 'cards': ['learn'], 'keys': ['ok']}, bad)
        await page.reload(); await page.wait_for_function("!!DB.db"); await page.evaluate("go('quiz', {kind:'lecture', id:'Ll1'})"); await page.wait_for_timeout(400)
        ok('after a restart the lessons are there', await page.evaluate("!!document.querySelector('[data-act=learn]') && LECT[0].learn.kits[0].lessons[0].done === true"))

        # course: lecture kits are listed there too; delete
        await page.evaluate("go('quiz', {kind:'course', course:'Ochrona praw człowieka'})"); await page.wait_for_timeout(300)
        ok('subject screen lists the lecture\'s lessons', await page.evaluate("[...document.querySelectorAll('[data-act=learn] .set-sub')].some(x => x.textContent === 'Ochrona PC 1')"))
        await page.click('[data-act=learn]'); await page.wait_for_timeout(300)
        page.once('dialog', lambda d: asyncio.ensure_future(d.accept()))
        await page.click('[data-act=lndel]'); await page.wait_for_timeout(500)
        ok('delete lessons: gone, back on the subject screen', await page.evaluate("VIEW.name === 'quiz' && VIEW.arg.kind === 'course' && !LECT[0].learn && !document.querySelector('[data-act=learn]')"))

        # reduced motion: buttons still work without the animation
        ok('no page errors', not errs, errs)
        await b.close()
    print('%d/%d passed' % (sum(RES), len(RES)))
if __name__ == '__main__':
    asyncio.run(main())
