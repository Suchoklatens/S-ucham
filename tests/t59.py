# v.59: Claude (Sonnet 5.5) writes notes and flashcards when a Claude key is set; Groq keeps transcription and takes over when Claude fails.
import asyncio, json, os
from playwright.async_api import async_playwright
import cspwait  # noqa: F401

URL = os.environ.get('T59_URL', 'http://localhost:8766/index.html')
SHOTS = os.environ.get('T59_SHOTS')
RES = []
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
        ok("settings fit the phone width (panels already stick out ~1 px)", await page.evaluate("document.documentElement.scrollWidth") <= 392)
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
        ok('live notes and their rewrite ask for low effort, study notes for the setting', src.count("chat(notesSys(L), user, null, {effort:'low'})") == 1 and "{effort:'low'}));" in src and '{effort:studyEffort()}' in src)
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

        ok('no page errors, no CSP blocks', not errs and not csp, errs + csp)
        print('%d/%d passed' % (sum(RES), len(RES)))
        await b.close()

asyncio.run(main())
