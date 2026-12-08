# v.59: Claude (Sonnet 5.5) writes notes and flashcards when a Claude key is set; Groq keeps transcription and takes over when Claude fails.
import asyncio, json, os, re
from playwright.async_api import async_playwright
import cspwait  # noqa: F401

URL = os.environ.get('T59_URL', 'http://localhost:8766/index.html')
SHOTS = os.environ.get('T59_SHOTS')
RES = []
MD = ('## Wady oświadczenia woli\n- Przy błędzie co do treści czynności można uchylić się od skutków oświadczenia; błąd musi być istotny {@0}\n'
      '- Przy podstępie drugiej strony istotność nie jest wymagana; podstęp osoby trzeciej liczy się, gdy strona o nim wiedziała {@1}\n'
      '- Uchylenie się na piśmie, w ciągu roku od wykrycia błędu {@2}')
REFS = [{'kind': 'law', 'mid': 'MU', 'name': 'Kodeks cywilny', 'label': 'art. %d' % n, 'x': 'Art. %d. Tekst przepisu.' % n} for n in (84, 86, 88)]
LONG = 'Ewa kupiła od Tomasza używany samochód za czterdzieści tysięcy złotych, a do zakupu przekonał ją Karol, kolega Tomasza, który wiedział, że licznik był cofnięty. Tomasz słyszał zapewnienia Karola i nic nie powiedział. Po czternastu miesiącach od zakupu mechanik ustalił prawdziwy przebieg, a Ewa po tygodniu wysłała Tomaszowi pismo. Czy uchyliła się skutecznie od skutków umowy?'
ANS3 = 'Tak. Podstęp osoby trzeciej obciąża Tomasza, bo o nim wiedział i milczał, art. 86. Termin z art. 88 biegnie od wykrycia błędu. Pismo wysłane tydzień po ustaleniu mechanika jest w terminie.'
def ok(n, c, e=''):
    print(('PASS ' if c else 'FAIL ') + n + (' | ' + str(e)[:300] if e != '' else '')); RES.append(bool(c))

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, service_workers='block')
        page = await ctx.new_page(); errs = []; csp = []
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.on('console', lambda m: csp.append(m.text) if 'Content Security Policy' in m.text else None)
        groq = []; claude = []; mode = {'msg': 'ok', 'models': ['claude-sonnet-5-5', 'claude-haiku-5-5']}

        async def on_groq(r):
            groq.append(json.loads(r.request.post_data or '{}'))
            await r.fulfill(json={'choices': [{'message': {'content': 'z Groq'}, 'finish_reason': 'stop'}], 'usage': {'total_tokens': 10}})
        async def on_claude(r):
            req = r.request
            if req.method == 'OPTIONS':
                await r.fulfill(status=204, headers={'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'}); return
            hdr = {'access-control-allow-origin': '*'}
            if '/v1/models' in req.url:
                if mode['msg'] == '401': await r.fulfill(status=401, headers=hdr, json={'type': 'error', 'error': {'type': 'authentication_error', 'message': 'invalid x-api-key'}}); return
                await r.fulfill(headers=hdr, json={'data': [{'id': i} for i in mode['models']]}); return
            body = json.loads(req.post_data or '{}'); claude.append({'body': body, 'h': req.headers})
            m = mode['msg']
            if m == '401': await r.fulfill(status=401, headers=hdr, json={'type': 'error', 'error': {'type': 'authentication_error', 'message': 'invalid x-api-key'}}); return
            if m == 'credit': await r.fulfill(status=400, headers=hdr, json={'type': 'error', 'error': {'type': 'invalid_request_error', 'message': 'Your credit balance is too low to access the Anthropic API.'}}); return
            if m == 'bad400' and 'thinking' in body: await r.fulfill(status=400, headers=hdr, json={'type': 'error', 'error': {'type': 'invalid_request_error', 'message': 'thinking: unsupported'}}); return
            if m == '429once':
                mode['msg'] = 'ok'; await r.fulfill(status=429, headers={**hdr, 'retry-after': '0'}, json={'type': 'error', 'error': {'type': 'rate_limit_error', 'message': 'slow down'}}); return
            sysm = body.get('system', ''); u = body['messages'][0]['content'] if isinstance(body['messages'][0]['content'], str) else ''
            if 'surowym egzaminatorem' in sysm:
                n = len(re.findall(r'^\d+\. Pytanie:', u, re.M))
                out = [{'i': i + 1, 'res': 'tak', 'sup': i != 0, 'one': False, 'amb': False, 'leak': False, 'why': 'ok' if i else 'zły przepis'} for i in range(n)]
                await r.fulfill(headers=hdr, json={'content': [{'type': 'text', 'text': json.dumps({'items': out})}], 'stop_reason': 'end_turn', 'usage': {'input_tokens': 1, 'output_tokens': 1}}); return
            if 'POZIOM: TRUDNE' in sysm:
                n = int(re.search(r'Liczba pytań: (\d+)', u).group(1))
                good = [{'q': LONG.replace('samochód', 'samochód nr %d' % i), 'a': ANS3, 'ty': 'kaz', 'b': 'Liczenie roku od zakupu – termin biegnie od wykrycia błędu.', 'src': ['@1', '@2']} for i in range(n - 2)]
                bad = [{'q': 'Jan podpisał umowę pod wpływem błędu. Czy może się uchylić?', 'a': ANS3, 'ty': 'kaz', 'b': 'Pułapka opisana dokładnie.', 'src': ['@0']},
                       {'q': LONG.replace('samochód', 'skuter'), 'a': 'Tak. Zgodnie z art. 99 termin wynosi dwa lata. Pismo zdążyło. Uchylenie skuteczne.', 'ty': 'kaz', 'b': 'Pułapka opisana dokładnie.', 'src': ['@2']}]
                await r.fulfill(headers=hdr, json={'content': [{'type': 'text', 'text': json.dumps({'items': good + bad}, ensure_ascii=False)}], 'stop_reason': 'end_turn', 'usage': {'input_tokens': 1, 'output_tokens': 1}}); return
            await r.fulfill(headers=hdr, json={'content': [{'type': 'thinking', 'thinking': 'myślę…'}, {'type': 'text', 'text': 'z Claude'}, {'type': 'text', 'text': ' – dalej'}], 'stop_reason': 'end_turn', 'usage': {'input_tokens': 100, 'output_tokens': 20}})
        await ctx.route('https://api.groq.com/**', on_groq)
        await ctx.route('https://api.anthropic.com/**', on_claude)

        await page.goto(URL)
        await page.evaluate("c => { localStorage.clear(); localStorage.setItem('slucham_cfg', JSON.stringify(c)); }", {'sttKey': 'gsk_FAKE', 'keyOk': True})
        await page.reload(); await page.wait_for_function('!!DB.db')

        # ---- without a Claude key nothing changes
        t = await page.evaluate("chat('sys', 'tekst')")
        ok('no Claude key: Groq writes, Claude untouched', t == 'z Groq' and len(groq) == 1 and not claude)

        # ---- settings
        await page.evaluate("go('settings')"); await page.wait_for_selector('#claudeKey')
        ok('settings: Claude panel with key and study-notes choice (medium by default)', await page.locator('.panel-title', has_text='Claude do notatek i fiszek').count() == 1 and await page.input_value('#seff') == 'medium')
        await page.fill('#claudeKey', 'sk-ant-FAKE'); await page.click('[data-act=testclaude]'); await page.wait_for_selector('#claudemsg.okc')
        ok('"Zapisz i sprawdź": key saved, model found', 'Sonnet 5.5' in await page.inner_text('#claudemsg') and await page.evaluate("CFG.claudeKey") == 'sk-ant-FAKE')
        ok("settings fit the phone width, also during the slide-in", await page.evaluate("document.documentElement.scrollWidth") <= 390)
        if SHOTS: await page.locator('.panel', has_text='Claude do notatek').screenshot(path='/tmp/t59_settings.png')
        mode['models'] = ['claude-haiku-5-5']; await page.click('[data-act=testclaude]'); await page.wait_for_selector('#claudemsg.err')
        ok('…a key without Sonnet 5.5 says so', 'nie jest dostępny' in await page.inner_text('#claudemsg'))
        mode['models'] = ['claude-sonnet-5-5']; mode['msg'] = '401'; await page.click('[data-act=testclaude]'); await page.wait_for_function("document.querySelector('#claudemsg').textContent.includes('nieprawidłowy')")
        ok('…a wrong key: "nieprawidłowy"', True); mode['msg'] = 'ok'

        # ---- routing and effort
        g0 = len(groq)
        t = await page.evaluate("chat('SYSTEM', 'tekst', null, {effort:'low'})")
        c = claude[-1]; bd = c['body']; h = c['h']
        ok('Claude writes; thinking blocks dropped, text joined', t == 'z Claude – dalej' and len(groq) == g0, t)
        ok('request: Sonnet 5.5, system apart, adaptive thinking, effort low', bd.get('model') == 'claude-sonnet-5-5' and bd.get('system') == 'SYSTEM' and bd['messages'] == [{'role': 'user', 'content': 'tekst'}] and bd.get('thinking') == {'type': 'adaptive'} and bd.get('output_config') == {'effort': 'low'} and 'temperature' not in bd, bd)
        ok('headers: key, version, browser access; no Groq key sent', h.get('x-api-key') == 'sk-ant-FAKE' and h.get('anthropic-version') == '2023-06-01' and h.get('anthropic-dangerous-direct-browser-access') == 'true' and 'authorization' not in h, h)
        await page.evaluate("chat('s', 'u')"); d1 = claude[-1]['body']
        await page.evaluate("chat('s', 'u', null, {think:true, out:4500})"); d2 = claude[-1]['body']
        ok('default medium; hard questions and their check high, with room to think', d1['output_config']['effort'] == 'medium' and d1['max_tokens'] == 8000 and d2['output_config']['effort'] == 'high' and d2['max_tokens'] == 16000, (d1['output_config'], d2['output_config']))
        ok('study notes follow the setting', await page.evaluate("studyEffort()") == 'medium' and await page.evaluate("(CFG.studyEffort = 'high', studyEffort())") == 'high')
        await page.evaluate("CFG.studyEffort = 'medium'")
        await page.evaluate("chat('s', 'Slajd 1.', null, {images:['data:image/jpeg;base64,QUJD'], model:'qwen/x', effort:'low'})"); d3 = claude[-1]['body']
        ok('images go to Claude as base64 blocks', d3['messages'][0]['content'][0] == {'type': 'image', 'source': {'type': 'base64', 'media_type': 'image/jpeg', 'data': 'QUJD'}} and d3['messages'][0]['content'][1]['type'] == 'text', d3['messages'][0]['content'][:1])
        src = open(os.path.join(os.path.dirname(__file__), '..', 'app.js'), encoding='utf-8').read()
        ok('live notes and their rewrite ask for low effort, study notes for the setting', src.count("chat(notesSys(L), user, null, {effort:'low'})") == 1 and "{effort:'low'}));" in src and '{effort:studyEffort(), small:req.small}' in src)
        ok('hard-level note: no Groq daily limit with Claude', 'dziennego limitu' not in await page.evaluate("lvNote(3, 8)") and 'dziennego limitu' in await page.evaluate("(() => { const k = CFG.claudeKey; CFG.claudeKey = ''; const r = lvNote(3, 8); CFG.claudeKey = k; return r; })()"))

        # ---- trouble
        n = len(claude); mode['msg'] = 'bad400'
        t = await page.evaluate("chat('s', 'u')")
        ok('a 400 about settings: once more without them, still Claude', t == 'z Claude – dalej' and len(claude) == n + 2 and 'thinking' not in claude[-1]['body'] and 'output_config' not in claude[-1]['body'])
        mode['msg'] = '429once'; n = len(claude); waits = await page.evaluate("(async () => { const w = []; const t = await chat('s', 'u', s => w.push(s)); return {t, w}; })()")
        ok('rate limit: waits and retries on Claude', waits['t'] == 'z Claude – dalej' and len(claude) == n + 2 and waits['w'], waits)
        mode['msg'] = 'credit'; g0 = len(groq)
        t = await page.evaluate("chat('s', 'u')")
        ok('no credit: Groq takes over this time, with a reason', t == 'z Groq' and len(groq) == g0 + 1 and 'środki' in await page.inner_text('#toast'))
        n = len(claude); await page.evaluate("chat('s', 'u')")
        ok('…and for the next half hour straight to Groq', len(claude) == n and await page.evaluate("CFG.claudeDown > Date.now()") and await page.evaluate("limName()") == 'Groq')
        await page.evaluate("go('settings')"); await page.wait_for_selector('#claudemsg.err')
        ok('settings tell that Groq writes for now', 'pisze Groq' in await page.inner_text('#claudemsg'))
        mode['msg'] = 'ok'; await page.click('[data-act=testclaude]'); await page.wait_for_selector('#claudemsg.okc')
        ok('"Zapisz i sprawdź" brings Claude back at once', await page.evaluate("useClaude()") and await page.evaluate("!CFG.claudeDown"))
        mode['msg'] = '401'; g0 = len(groq)
        t = await page.evaluate("chat('s', 'u')")
        ok('a key that stopped working: Groq takes over, says why', t == 'z Groq' and 'Klucz Claude nie działa' in await page.inner_text('#toast') and len(groq) == g0 + 1)
        await page.evaluate("CFG.claudeDown = 0; CFG.sttKey = ''")
        e = await page.evaluate("chat('s', 'u').then(() => '', e => e.message)")
        ok('no Groq key to fall back on: the Claude error is shown', 'Claude API 401' in e, e)
        await page.evaluate("CFG.sttKey = 'gsk_FAKE'; CFG.claudeDown = 0"); mode['msg'] = 'ok'

        # ---- a whole quiz batch through Claude (hard level asks for high)
        n = len(claude)
        await page.evaluate("chat(quizSys('notes', 3, false), 'Liczba pytań: 2', null, {think:true, out:4500})")
        ok('a hard batch goes to Claude with high effort', len(claude) == n + 1 and claude[-1]['body']['output_config']['effort'] == 'high')

        # ---- v.60: 11 hard ones through Claude = one batch of 16 (medium) + one check (high); what was dropped can be seen
        L = {'id': 'Lw', 'course': 'Prawo cywilne', 'startedAt': 1765000000000, 'status': 'done', 'notes': '## N\n- x', 'topic': 'Wady', 'transcript': [{'t': 0, 'text': 'x'}],
             'study': {'v': 1, 'state': 'done', 'topics': [{'title': 'Wady', 'slides': [], 'win': None, 'ck': [], 'done': True, 'md': MD}], 'refs': REFS}}
        await page.evaluate("async L => { CFG.courses = {'Prawo cywilne':{}}; LECT.push(L); await DB.put(L); sortLect(); }", L)
        n0 = len(claude)
        await page.evaluate("(() => { const a = {kind:'lecture', id:'Lw'}; QPICK_LV[qKey(a)] = 3; QPICK_N[qKey(a)] = 11; go('quiz', a); })()")
        await page.wait_for_selector('[data-act=quizgen]')
        ok('hard-level note on Claude: time for 11, no daily limit', 'dziennego' not in await page.evaluate("lvNote(3, 11)") and '3–5 min na 11 pytań' in await page.evaluate("lvNote(3, 11)"), await page.evaluate("lvNote(3, 11)"))
        mins = await page.evaluate("[3, 5, 8, 10, 12, 16, 20, 30].map(n => lvMinutes(n))")
        ok('…and the time grows with the number asked', all(b2[0] >= a2[0] and b2[1] >= a2[1] for a2, b2 in zip(mins, mins[1:])) and mins[-1][1] > mins[3][1] > mins[0][1], mins)
        await page.evaluate("makeQuiz({kind:'lecture', id:'Lw'})")
        await page.wait_for_function("!document.querySelector('#msg') || !/Układam/.test(document.querySelector('#msg').textContent)", timeout=20000); await page.wait_for_timeout(200)
        calls = claude[n0:]; gens = [c['body'] for c in calls if 'POZIOM: TRUDNE' in c['body'].get('system', '')]; exams = [c['body'] for c in calls if 'surowym egzaminatorem' in c['body'].get('system', '')]
        asks = [int(re.search(r'Liczba pytań: (\d+)', g['messages'][0]['content']).group(1)) for g in gens]
        ok('one batch asking 16 (with margin), written at medium', asks == [16] and gens[0]['output_config']['effort'] == 'medium' and gens[0]['max_tokens'] == 16000, (asks, [g.get('output_config') for g in gens]))
        ok('one check for the whole batch, at high', len(exams) == 1 and exams[0]['output_config']['effort'] == 'high', len(exams))
        got = await page.evaluate("LECT.find(l => l.id === 'Lw').quiz.items.length")
        ok('11 asked: 11 kept (13 passed the rules, 1 dropped by the examiner)', got == 11, got)
        ok('rules ask for the provision in words when the material has no number', 'gdy materiał nie podaje numeru' in await page.evaluate("quizSys('notes', 3, false)"))
        await page.wait_for_selector('[data-act=rejopen]')
        ok('"Odrzucone przy sprawdzaniu: 3" button', 'Odrzucone przy sprawdzaniu: 3' in await page.inner_text('[data-act=rejopen]'))
        await page.click('[data-act=rejopen]'); await page.wait_for_selector('.rej-list li')
        t = await page.inner_text('.rej')
        ok('…a tap lists each with its reason and the most common ones', 'kazus za krótki' in t and 'liczba albo przepis spoza materiału' in t and 'niepoparte źródłami' in t and 'Najczęściej:' in t and await page.locator('.rej-list li').count() == 3, t[:300])
        if SHOTS: await page.locator('.rej').screenshot(path='/tmp/t59_rej.png')
        await page.click('.set-card >> nth=0'); await page.wait_for_selector('.qcard')      # v.67: the questions are in the set
        ok('cases are justified in the list', await page.evaluate("[...document.querySelectorAll('.qcard summary span.kz')].length") == 11 and await page.evaluate("getComputedStyle(document.querySelector('.qcard summary span.kz')).textAlign") == 'justify')
        ok('…and on the flashcard and in the other kinds', await page.evaluate("kzCls({ty:'kaz', q:'x'}, 'x')") == ' kz' and await page.evaluate("kzCls({lv:1, q:'krótkie'}, 'x')") == '')
        ok('rejected list fits the phone width', await page.evaluate("document.documentElement.scrollWidth") <= 390)
        await page.evaluate("CFG.claudeKey = ''")
        ok('on Groq the hard ones stay in batches of 4', await page.evaluate("[lvBatch(3), lvAsk(3, 11)]") == [4, 4])
        g = await page.evaluate("lvNote(3, 10)")
        ok('Groq note: time and tokens for 10 (3–5 min, ~38 thousand)', '3–5 min na 10 pytań' in g and '38 tys. tokenów' in g, g)

        ok('no page errors, no CSP blocks', not errs and not csp, errs + csp)
        print('%d/%d passed' % (sum(RES), len(RES)))
        await b.close()

asyncio.run(main())
