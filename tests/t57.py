# v.57: levels of the questions – each level asked for separately, checked here, hard ones by an examiner too.
import asyncio, json, os, re
from playwright.async_api import async_playwright
import cspwait  # noqa: F401

URL = os.environ.get('T57_URL', 'http://localhost:8766/index.html')
SHOTS = os.environ.get('T57_SHOTS')
RES = []
def ok(n, c, e=''):
    print(('PASS ' if c else 'FAIL ') + n + (' | ' + str(e)[:400] if e != '' else '')); RES.append(bool(c))

REFS = [{'kind': 'law', 'mid': 'MU', 'name': 'Kodeks cywilny', 'label': 'art. 84', 'x': 'Art. 84. § 1. W razie błędu co do treści czynności prawnej można uchylić się od skutków prawnych swego oświadczenia woli. § 2. Można powoływać się tylko na błąd istotny.'},
        {'kind': 'law', 'mid': 'MU', 'name': 'Kodeks cywilny', 'label': 'art. 86', 'x': 'Art. 86. § 1. Jeżeli błąd wywołała druga strona podstępnie, uchylenie się może nastąpić także wtedy, gdy błąd nie był istotny. § 2. Podstęp osoby trzeciej jest jednoznaczny z podstępem strony, jeżeli ta o podstępie wiedziała i nie zawiadomiła o nim drugiej strony.'},
        {'kind': 'law', 'mid': 'MU', 'name': 'Kodeks cywilny', 'label': 'art. 88', 'x': 'Art. 88. § 1. Uchylenie się następuje przez oświadczenie złożone tej osobie na piśmie. § 2. Uprawnienie wygasa w razie błędu z upływem roku od jego wykrycia.'}]
MD = ('## Wady oświadczenia woli\n- Przy błędzie co do treści czynności można uchylić się od skutków oświadczenia; błąd musi być istotny {@0}\n'
      '- Przy podstępie drugiej strony istotność nie jest wymagana; podstęp osoby trzeciej liczy się, gdy strona o nim wiedziała {@1}\n'
      '- Uchylenie się na piśmie, w ciągu roku od wykrycia błędu {@2}')
LONG = 'Ewa kupiła od Tomasza używany samochód za czterdzieści tysięcy złotych, a do zakupu przekonał ją Karol, kolega Tomasza, który wiedział, że licznik był cofnięty. Tomasz słyszał zapewnienia Karola i nic nie powiedział. Po czternastu miesiącach od zakupu mechanik ustalił prawdziwy przebieg, a Ewa po tygodniu wysłała Tomaszowi pismo. Czy uchyliła się skutecznie od skutków umowy?'
ANS3 = 'Tak. Podstęp osoby trzeciej obciąża Tomasza, bo o nim wiedział i milczał, art. 86. Termin z art. 88 biegnie od wykrycia błędu. Pismo wysłane tydzień po ustaleniu mechanika jest w terminie.'

CNT = [0]
def items_for(lv, ask, variant):
    n = int(ask); CNT[0] += 1; v = CNT[0]
    if lv == 1:
        good = [{'q': 'Ile czasu jest na uchylenie się przy błędzie %d-%d?' % (v, i), 'a': 'Rok od wykrycia błędu.', 'ty': 'fakt', 'src': ['@2']} for i in range(n)]
        bad = [{'q': 'Długa odpowiedź?', 'a': ' '.join(['słowo'] * 40) + '.', 'ty': 'def'}, {'q': 'Typ z innego poziomu?', 'a': 'Krótko.', 'ty': 'kaz'}]
        return good + bad
    if lv == 2:
        good = [{'q': 'Czym różni się uchylenie się przy błędzie i przy podstępie %d-%d?' % (v, i), 'a': 'Przy błędzie musi on być istotny i dotyczyć treści czynności. Przy podstępie drugiej strony istotność nie jest wymagana.', 'ty': 'por', 'src': ['@0', '@1']} for i in range(n)]
        bad = [{'q': 'Co to jest podstęp?', 'a': 'To umyślne wprowadzenie w błąd. Tak mówi przepis.', 'ty': 'prz'}, {'q': 'Jaki jest skutek podstępu w umowie?', 'a': 'Można się uchylić', 'ty': 'sku'}]
        return good + bad
    good = [{'q': LONG.replace('samochód', 'samochód nr %d-%d' % (v, i)), 'a': ANS3, 'ty': 'kaz', 'b': 'Liczenie roku od zakupu – termin biegnie od wykrycia błędu.', 'src': ['@1', '@2']} for i in range(n)]
    bad = [{'q': 'Jan podpisał umowę pod wpływem błędu. Czy może się uchylić?', 'a': ANS3, 'ty': 'kaz', 'b': 'Pułapka opisana dokładnie.', 'src': ['@0']},
           {'q': 'Jak połączyć przepisy o formie i terminie przy uchyleniu się od skutków oświadczenia złożonego pod wpływem błędu wywołanego przez drugą stronę?', 'a': 'Trzeba złożyć pismo. W ciągu roku. Od wykrycia.', 'ty': 'lacz', 'b': 'Pułapka opisana dokładnie.', 'src': ['@2']},
           {'q': LONG.replace('samochód', 'motocykl'), 'a': ANS3, 'ty': 'kaz', 'src': ['@1']},
           {'q': LONG.replace('samochód', 'skuter'), 'a': 'Tak. Zgodnie z art. 99 termin wynosi dwa lata. Pismo zdążyło. Uchylenie skuteczne.', 'ty': 'kaz', 'b': 'Pułapka opisana dokładnie.', 'src': ['@2']}]
    return good + bad

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, service_workers='block')
        page = await ctx.new_page(); errs = []; csp = []
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.on('console', lambda m: csp.append(m.text) if 'Content Security Policy' in m.text else None)
        G = {'reqs': [], 'exam': {}, 'exam429': False, 'garbage': 0, 'cut': False, 'plus': []}
        async def groq(route):
            j = json.loads(route.request.post_data or '{}'); sysm = j['messages'][0]['content']; u = j['messages'][1]['content']
            rec = {'sys': sysm, 'eff': j.get('reasoning_effort'), 'max': j.get('max_completion_tokens'), 'model': j.get('model')}
            if 'surowym egzaminatorem' in sysm:
                rec['kind'] = 'exam'; G['reqs'].append(rec)
                if G['exam429']: return await route.fulfill(status=429, json={'error': {'message': 'Rate limit reached for model on tokens per day (TPD): Limit 200000, Used 199999. Please try again in 7m.'}})
                n = len(re.findall(r'^\d+\. Pytanie:', u, re.M))
                out = [dict({'i': i + 1, 'res': 'tak', 'sup': True, 'one': False, 'amb': False, 'leak': False, 'why': 'ok'}, **G['exam'].get(i + 1, {})) for i in range(n)]
                G['exam'] = {}                                  # only the first check drops some
                return await route.fulfill(json={'choices': [{'message': {'content': json.dumps({'items': out})}}], 'usage': {'total_tokens': 900}})
            if sysm.startswith('Dostajesz pytania z odpowiedziami'):
                G['plus'].append(u); out = []
                for m in re.finditer(r'^(\d+)\. Poziom: \S+\nPytanie: ', u, re.M):
                    out.append({'i': int(m.group(1)), 'k': 'tak, skutecznie', 'w': ['nie, po terminie', 'nie, brak podstępu', 'tak, ale ustnie'], 't': 'Zdanie prawdziwe.', 'f': 'Zdanie fałszywe.'})
                return await route.fulfill(json={'choices': [{'message': {'content': json.dumps({'items': out})}}], 'usage': {'total_tokens': 500}})
            m = re.search(r'POZIOM: (ŁATWE|ŚREDNIE|TRUDNE)', sysm); lv = {'ŁATWE': 1, 'ŚREDNIE': 2, 'TRUDNE': 3}[m.group(1)] if m else 0
            ask = re.search(r'Liczba pytań: (\d+)', u).group(1)
            rec.update(kind='gen', lv=lv, ask=int(ask), rules=[x for x in ('POZIOM: ŁATWE', 'POZIOM: ŚREDNIE', 'POZIOM: TRUDNE') if x in sysm]); G['reqs'].append(rec)
            if G['garbage'] > 0: G['garbage'] -= 1; return await route.fulfill(json={'choices': [{'message': {'content': ''}}], 'usage': {'total_tokens': 100}})
            body = json.dumps({'items': items_for(lv, ask, 0)}, ensure_ascii=False)
            if G['cut']: body = body[:body.find('"q": "Ile czasu jest na uchylenie się przy błędzie %d-2' % CNT[0]) + 30]
            await route.fulfill(json={'choices': [{'message': {'content': body}, 'finish_reason': 'length' if G['cut'] else 'stop'}], 'usage': {'total_tokens': 1200}})
        await ctx.route('https://api.groq.com/**', groq)
        await page.goto(URL)
        await page.evaluate("localStorage.clear(); localStorage.setItem('slucham_cfg', JSON.stringify({sttKey:'gsk_FAKE', keyOk:true, courses:{'Prawo cywilne':{}}})); localStorage.setItem('slucham_debug', JSON.stringify({tpm:1000000}))")
        await page.reload(); await page.wait_for_function('!!DB.db')
        L = {'id': 'Lw', 'course': 'Prawo cywilne', 'startedAt': 1765000000000, 'status': 'done', 'notes': '## N\n- x', 'topic': 'Wady oświadczenia woli', 'transcript': [{'t': 0, 'text': 'x'}],
             'study': {'v': 1, 'state': 'done', 'topics': [{'title': 'Wady', 'slides': [], 'win': None, 'ck': [], 'done': True, 'md': MD}], 'refs': REFS}}
        await page.evaluate("async L => { LECT.push(L); await DB.put(L); sortLect(); }", L)
        arg = "{kind:'lecture', id:'Lw'}"
        async def gen(lv, n):
            G['reqs'].clear()
            await page.evaluate("([lv, n]) => { const a = %s; QPICK_LV[qKey(a)] = lv; QPICK_N[qKey(a)] = n; const T = quizTarget(a); delete T.store.quiz; }" % arg, [lv, n])
            await page.evaluate("go('quiz', %s)" % arg); await page.wait_for_selector('[data-act=quizgen]')
            await page.evaluate("makeQuiz(%s)" % arg)
            await page.wait_for_function("!document.querySelector('#msg') || !/Układam/.test(document.querySelector('#msg').textContent)", timeout=20000)
            await page.wait_for_timeout(200)
            return await page.evaluate("(() => { const q = LECT.find(l => l.id === 'Lw').quiz; return {q:q ? JSON.parse(JSON.stringify(q)) : null, rej:LV_LAST.rej.map(x => x.why)}; })()")

        # ---- the picker
        await page.evaluate("go('quiz', %s)" % arg); await page.wait_for_selector('.lv-seg')
        labs = await page.locator('.lv-seg button b').all_inner_texts()
        ok('picker: four levels, "Mieszane" by default', labs == ['Łatwe', 'Średnie', 'Trudne', 'Mieszane'] and 'Mieszane' in await page.inner_text('.lv-seg button.on'), labs)
        ok('mixed: a note about the hard ones (time and tokens)', 'tys. tokenów' in await page.inner_text('#qplvnote'))
        await page.click('[data-act=qplv][data-v="1"]'); await page.wait_for_timeout(100)
        ok('easy: no note, the choice follows', await page.inner_text('#qplvnote') == '' and 'Łatwe' in await page.inner_text('.lv-seg button.on'))
        await page.click('[data-act=qplv][data-v="3"]'); await page.wait_for_timeout(100)
        ok('no horizontal scroll at 390 px', await page.evaluate("document.documentElement.scrollWidth") <= 390)
        if SHOTS: await page.locator('.qp-foot').screenshot(path='/tmp/t57_picker.png')

        # ---- easy: own rules, checks
        r = await gen(1, 5)
        g = [x for x in G['reqs'] if x['kind'] == 'gen']
        ok('easy: one request with the easy rules only, little reasoning, no output cap', len(g) == 1 and g[0]['rules'] == ['POZIOM: ŁATWE'] and g[0]['eff'] == 'low' and g[0]['max'] is None, [(x['rules'], x['eff'], x['max']) for x in g])
        ok('easy: the good ones kept with level 1', r['q'] and len(r['q']['items']) == 5 and all(it['lv'] == 1 and it.get('ty') == 'fakt' for it in r['q']['items']), r['q'] and r['q']['items'][:1])
        ok('easy: too long and a type of another level dropped', 'odpowiedź za długa' in r['rej'] and 'typ z innego poziomu' in r['rej'], r['rej'])
        ok('deck remembers the level', r['q']['lv'] == 1)

        # ---- medium
        r = await gen(2, 4)
        ok('medium: "Co to jest" and a one-element answer dropped', 'pytanie o samą definicję' in r['rej'] and 'odpowiedź z jednym elementem' in r['rej'] and len(r['q']['items']) == 4, r['rej'])

        # ---- hard: batches of 4, reasoning, checks, examiner
        G['exam'] = {1: {'one': True}, 2: {'amb': True}, 3: {'sup': False}}
        r = await gen(3, 6)
        g = [x for x in G['reqs'] if x['kind'] == 'gen']; ex = [x for x in G['reqs'] if x['kind'] == 'exam']
        ok('hard: at most 4 a request, reasoning on and an output cap, for the examiner too', all(x['ask'] <= 4 for x in g) and all(x['eff'] == 'medium' and x['max'] >= 2500 for x in g + ex) and len(ex) >= 1, [(x['kind'], x.get('ask'), x['eff'], x['max']) for x in G['reqs']])
        ok('hard: short case, one-source link, no trap, article outside the material dropped', all(w in ' '.join(r['rej']) for w in ['kazus za krótki', 'łączenie z jednym źródłem', 'brak pułapki', 'spoza materiału: art. 99']), r['rej'])
        ok('examiner: "one sentence", ambiguous and unsupported dropped', all(w in ' '.join(r['rej']) for w in ['jedno zdanie wystarcza', 'niejednoznaczne', 'niepoparte źródłami']), r['rej'])
        ok('…one extra batch for the dropped ones, 6 hard kept with trap and type', len(g) >= 2 and r['q'] and len(r['q']['items']) == 6 and all(it['lv'] == 3 and it['ty'] == 'kaz' and it['b'] for it in r['q']['items']), [len(g), r['q'] and len(r['q']['items'])])
        G['exam'] = {}

        # ---- mixed: three runs in order, 3 / 4 / 3
        r = await gen('mix', 10)
        g = [x for x in G['reqs'] if x['kind'] == 'gen']
        ok('mixed 10: easy 3, medium 4, hard 3 – separate requests in this order', [(x['lv'], x['ask']) for x in g][:3] == [(1, 3), (2, 4), (3, 3)], [(x['lv'], x['ask']) for x in g])
        lvs = [it['lv'] for it in r['q']['items']]
        ok('…saved 3 / 4 / 3', lvs.count(1) == 3 and lvs.count(2) == 4 and lvs.count(3) == 3 and r['q']['lv'] == 'mix', lvs)

        # ---- examiner over the daily limit: no unchecked hard ones saved
        G['exam429'] = True
        r = await gen('mix', 10)
        lvs = [it['lv'] for it in (r['q'] or {'items': []})['items']]
        toast = await page.evaluate("(document.querySelector('#toast') || {}).textContent || ''")
        ok('examiner on the daily limit: easy and medium saved, no hard ones, the stop explained', lvs.count(3) == 0 and lvs.count(1) == 3 and lvs.count(2) == 4 and 'Przerwane' in toast, [lvs, toast[:160]])
        G['exam429'] = False
        await page.evaluate("CFG.exhausted = {}; saveCfg()")

        # ---- an unreadable reply is asked again; a cut reply keeps its complete items
        G['garbage'] = 1
        r = await gen(1, 3)
        ok('empty reply: asked again, questions made', len([x for x in G['reqs'] if x['kind'] == 'gen']) == 2 and r['q'] and len(r['q']['items']) == 3, [len(G['reqs']), r['rej']])
        G['cut'] = True
        r = await gen(1, 5)
        G['cut'] = False
        ok('reply cut off: the complete questions before the cut kept', r['q'] and len(r['q']['items']) >= 2, r['q'] and len(r['q']['items']))

        # ---- deck with all levels: filter, labels, trap
        r = await gen('mix', 10)
        await page.evaluate("render()"); await page.wait_for_selector('.lv-filter')
        chips = await page.locator('.lv-filter button').all_inner_texts()
        ok('filter: all and per level with counts', chips == ['Wszystkie 10', 'Łatwe 3', 'Średnie 4', 'Trudne 3'], chips)
        await page.click('[data-act=qflt][data-v="3"]'); await page.wait_for_timeout(150)
        ok('filter "Trudne": "Ucz się – trudne" (v.67: the list is in the set)', await page.locator('.set-card').count() >= 1 and 'trudne' in await page.inner_text('[data-act=studyon]'), await page.inner_text('[data-act=studyon]'))
        ok('labels in the set list: three bars for hard', await page.evaluate("(() => { const q = LECT.find(l => l.id === 'Lw').quiz; return (vSet({kind:'lecture', id:'Lw', set:q.sets[q.sets.length - 1].id}).match(/lv-bars l3/g) || []).length; })()") == 3)
        await page.evaluate("CFG.studyMode = 'flip'; saveCfg()")
        await page.click('[data-act=studyon]'); await page.wait_for_selector('.fc')
        ok('learning the filtered deck: "tylko trudne", level label on the card', 'tylko trudne' in await page.inner_text('.mini-h') and await page.locator('.fc-front .lv-bars.l3').count() == 1, await page.inner_text('.mini-h'))
        await page.click('.fc'); await page.wait_for_timeout(400)
        ok('back of a hard card: "Pułapka"', 'Pułapka' in await page.inner_text('.fc-back') and 'Liczenie roku od zakupu' in await page.inner_text('.fc-back'))
        if SHOTS: await page.screenshot(path='/tmp/t57_back.png')

        # ---- other kinds of cards for hard questions
        await page.evaluate("CFG.studyMode = 'mc'; saveCfg(); STUDY.view = STUDY.ans = null; render()")
        await page.wait_for_selector('.sx-list', timeout=15000)
        ok('extras get the level and the trap', G['plus'] and 'Poziom: trudne' in G['plus'][-1] and 'Pułapka: ' in G['plus'][-1], G['plus'][-1][:200] if G['plus'] else '')
        await page.evaluate("CFG.studyMode = 'match'; saveCfg(); STUDY.view = STUDY.ans = null; STUDY.set = null; render()"); await page.wait_for_timeout(300)
        ok('pairs: a case is shown as "Wybór" instead', await page.locator('.mx').count() == 0 and 'Wybierz odpowiedź' in await page.inner_text('.sx-card'))
        if SHOTS: await page.screenshot(path='/tmp/t57_mc.png')
        await page.evaluate("CFG.studyMode = 'type'; saveCfg(); STUDY.view = STUDY.ans = null; render()"); await page.wait_for_selector('#sxin')
        ok('typing a hard one: asks for the outcome', 'rozstrzygnięcie' in (await page.get_attribute('#sxin', 'placeholder')))
        await page.click('[data-act=studyoff]'); await page.click('[data-act=qflt][data-v="0"]'); await page.wait_for_timeout(100)

        # ---- old questions without a level still work
        await page.evaluate("(async () => { const L = LECT.find(l => l.id === 'Lw'); L.quiz.items.push({q:'Stare pytanie?', a:'Stara odpowiedź.'}); await DB.put(L); render(); })()")
        await page.wait_for_timeout(150)
        ok('old question: counted under "Wszystkie", gets a set of its own', await page.locator('.set-card').count() == 2 and '11' in (await page.locator('.lv-filter button').first.inner_text()))

        # ---- backup and exports
        r = await page.evaluate("""(() => { const q = cleanQuiz({lv:'mix', items:[{q:'a', a:'b', lv:3, ty:'kaz', b:'pułapka'}, {q:'c', a:'d', lv:1, ty:'kaz', b:'x'}, {q:'e', a:'f', lv:7, ty:'def'}]});
          return q; })()""")
        ok('cleanQuiz: level, type and trap kept; a type of another level and a wrong level dropped', r == {'lv': 'mix', 'items': [{'q': 'a', 'a': 'b', 'lv': 3, 'ty': 'kaz', 'b': 'pułapka'}, {'q': 'c', 'a': 'd', 'lv': 1}, {'q': 'e', 'a': 'f'}]}, r)
        anki = await page.evaluate("ankiTxt(%s)" % arg)
        ok('Anki: level tag and the trap on the back', 'poziom_trudne' in anki and 'Pułapka:' in anki)
        md = await page.evaluate("quizMd(%s)" % arg)
        ok('Word: level and trap', '*(trudne)*' in md and '**Pułapka:**' in md)
        rt = await page.evaluate("(() => { const L = LECT.find(l => l.id === 'Lw'); return JSON.stringify(cleanLecture(JSON.parse(JSON.stringify(L))).quiz) === JSON.stringify(cleanQuiz(L.quiz)); })()")
        ok('lecture round trip keeps the levels', rt)

        ok('no page errors', not errs, errs)
        ok('no CSP violations', not csp, csp)
        await b.close()
    print('%d/%d passed' % (sum(RES), len(RES)))

if __name__ == '__main__':
    asyncio.run(main())
