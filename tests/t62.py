# v.62: with a Claude key the requests carry much more material (Groq's sizes were set by its free per-minute limit);
# when Claude fails and Groq stands in, the same request goes out at the old Groq size.
import asyncio, json, os
from playwright.async_api import async_playwright
import cspwait  # noqa: F401

URL = os.environ.get('T62_URL', 'http://localhost:8766/index.html')
RES = []
def ok(n, c, e=''):
    print(('PASS ' if c else 'FAIL ') + n + (' | ' + str(e)[:300] if e != '' else '')); RES.append(bool(c))

# long lecture notes: 30 sections, ~60 thousand characters
NOTES = '\n\n'.join('## Temat %d\n' % i + '\n'.join('- Zdanie %d.%d o przesłankach i skutkach w prawie pracy, z wyjątkami i terminami do zapamiętania.' % (i, j) for j in range(22)) for i in range(30))
TR = [{'t': i * 20, 'text': 'Wykładowca mówi o temacie numer %d i podaje przykład z orzecznictwa oraz wyjątki od zasady ogólnej.' % i} for i in range(700)]

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, service_workers='block')
        page = await ctx.new_page(); errs = []; csp = []
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.on('console', lambda m: csp.append(m.text) if 'Content Security Policy' in m.text else None)
        groq = []; claude = []; mode = {'claude': 'ok'}

        async def on_groq(r):
            groq.append(json.loads(r.request.post_data or '{}'))
            await r.fulfill(json={'choices': [{'message': {'content': 'z Groq'}, 'finish_reason': 'stop'}], 'usage': {'total_tokens': 10}})
        async def on_claude(r):
            req = r.request; hdr = {'access-control-allow-origin': '*'}
            if req.method == 'OPTIONS':
                await r.fulfill(status=204, headers={**hdr, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'}); return
            claude.append(json.loads(req.post_data or '{}'))
            if mode['claude'] == '401':
                await r.fulfill(status=401, headers=hdr, json={'type': 'error', 'error': {'type': 'authentication_error', 'message': 'invalid x-api-key'}}); return
            await r.fulfill(headers=hdr, json={'content': [{'type': 'text', 'text': 'TEMAT: Prawo pracy\n\n## Podsumowanie\n- z Claude'}], 'stop_reason': 'end_turn', 'usage': {'input_tokens': 1, 'output_tokens': 1}})
        await ctx.route('https://api.groq.com/**', on_groq)
        await ctx.route('https://api.anthropic.com/**', on_claude)

        async def setup(cfg):
            await page.goto(URL)
            await page.evaluate("c => { localStorage.clear(); localStorage.setItem('slucham_cfg', JSON.stringify(c)); }", cfg)
            await page.reload(); await page.wait_for_function('!!DB.db')
            await page.evaluate("""([notes, tr]) => { const L = {id:'L62', course:'Prawo pracy', startedAt:Date.now() - 7200000, status:'done', notes, transcript:tr, quiz:{items:[]}}; LECT.push(L); }""", [NOTES, TR])
        def material(u):   # the text between the delimiters of the last message sent
            for a, z in (('"""\n', '\n"""'), ('<<<\n', '\n>>>')):
                if a in u: return u.split(a, 1)[1].rsplit(z, 1)[0]
            return u
        def last_user(lst, claude_side):
            m = lst[-1]['messages'][0 if claude_side else 1]['content']
            return m if isinstance(m, str) else ''

        # ---- without a Claude key: the Groq sizes, as before
        await setup({'sttKey': 'gsk_FAKE', 'keyOk': True})
        ok('no key: room() gives the Groq size', await page.evaluate('room(10000, 40000)') == 10000)
        await page.evaluate("askNotes('lecture', 'L62', 'Jakie są przesłanki?')"); await page.wait_for_timeout(300)
        g = material(last_user(groq, False))
        ok('no key: "Zapytaj" sends at most 10 thousand characters of notes', 0 < len(g) <= 10000 and not claude, len(g))
        await page.evaluate("summarize(LECT.find(l => l.id === 'L62'))")
        g = material(last_user(groq, False))
        ok('no key: the summary gets at most 11 thousand characters', 0 < len(g) <= 11000, len(g))
        st = await page.evaluate("topicRequest(LECT.find(l => l.id === 'L62'), {title:'Temat', slides:[], win:{a:0, b:699}, ck:[]}).then(r => estTokens(SYS_STUDY + r.user))")
        ok('no key: a study topic fits the Groq budget', st <= 5400, st)

        # ---- with a Claude key: much more material
        await setup({'sttKey': 'gsk_FAKE', 'keyOk': True, 'claudeKey': 'sk-ant-FAKE'})
        ok('Claude: room() gives the Claude size', await page.evaluate('room(10000, 40000)') == 40000)
        await page.evaluate("askNotes('lecture', 'L62', 'Jakie są przesłanki?')"); await page.wait_for_timeout(300)
        c = material(last_user(claude, True))
        ok('Claude: "Zapytaj" sends up to 40 thousand characters of notes', 30000 < len(c) <= 40000, len(c))
        await page.evaluate("summarize(LECT.find(l => l.id === 'L62'))")
        c = material(last_user(claude, True))
        ok('Claude: the summary gets up to 40 thousand characters', 30000 < len(c) <= 40000, len(c))
        req = await page.evaluate("topicRequest(LECT.find(l => l.id === 'L62'), {title:'Temat', slides:[], win:{a:0, b:699}, ck:[]}).then(r => ({big:estTokens(SYS_STUDY + r.user), small:estTokens(SYS_STUDY + r.small())}))")
        ok('Claude: a study topic carries more of the lecture (budget 16 thousand)', 5400 < req['big'] <= 16000, req)
        ok('Claude: the same topic cut for Groq fits the Groq budget', req['small'] <= 5400, req)
        ok('Claude: the study estimate speaks of Claude tokens, not the daily Groq limit', await page.evaluate("MATS.push({id:'M62', course:'Prawo pracy', kind:'book', name:'Podręcznik'}); PLANS.L62 = {topics:[{title:'A', slides:[], win:{a:0,b:1}, ck:[]}]}; const h = studyPanel(LECT.find(l => l.id === 'L62')); MATS.pop(); delete PLANS.L62; h.includes('tokenów Claude') && !h.includes('dziennego limitu')"))
        ex = await page.evaluate("""() => { const src = Array.from({length:400}, (_, i) => '- zdanie ' + i + ' o przesłankach i skutkach w prawie pracy').join('\\n');
            return examine([{q:'Pytanie?', a:'Odpowiedź.', b:'Pułapka.', keys:[]}], {src, map:{}, from:'notes'}, null, []).then(() => 1, e => String(e)); }""")
        c = material(last_user(claude, True))
        ok('Claude: the examiner gets the whole material up to 30 thousand characters', 15000 < len(c) <= 30000, len(c))

        # ---- Claude fails: Groq stands in with the Groq size
        mode['claude'] = '401'; n0 = len(groq)
        await page.evaluate("askNotes('lecture', 'L62', 'Jakie są przesłanki?')"); await page.wait_for_timeout(300)
        g = material(last_user(groq, False))
        ok('Claude 401: Groq answers "Zapytaj" with at most 10 thousand characters', len(groq) == n0 + 1 and 0 < len(g) <= 10000, len(g))
        await page.evaluate("CFG.claudeDown = 0")
        ex = await page.evaluate("""() => { const src = Array.from({length:400}, (_, i) => '- zdanie ' + i + ' o przesłankach i skutkach w prawie pracy').join('\\n');
            return examine([{q:'Pytanie?', a:'Odpowiedź.', b:'Pułapka.', keys:[]}], {src, map:{}, from:'notes'}, null, []).then(() => 1, e => String(e)); }""")
        g = material(last_user(groq, False))
        ok('Claude 401: the examiner on Groq gets the old size (at most 6.5 thousand characters)', 0 < len(g) <= 6500, len(g))

        ok('no page errors', not errs, errs)
        ok('no CSP violations', not csp, csp)
        await b.close()
    print('%d/%d passed' % (sum(RES), len(RES)))

asyncio.run(main())
