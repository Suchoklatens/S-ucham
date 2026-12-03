# v.23: a backup file from someone else cannot run code, the API address must be https, and the import loses nothing the app writes.
import asyncio, json, os
from playwright.async_api import async_playwright
from rt import roundtrip
RES = []
def ok(n, c, e=''):
    print(('PASS ' if c else 'FAIL ') + n + (' | ' + str(e) if e != '' else '')); RES.append(bool(c))
HERE = os.path.dirname(os.path.abspath(__file__))
PWN = '<img src=x onerror="window.__pwn=(window.__pwn||0)+1">'
BASE = {'course': 'Prawo pracy', 'topic': 'Wykład 3', 'startedAt': 1796000000000, 'status': 'done', 'notes': '- punkt', 'transcript': [{'t': 0, 'text': 'tekst'}]}
def lect(id, **kw): return {**BASE, 'id': id, **kw}
def payload(obj): return {'name': 'kopia.json', 'mimeType': 'application/json', 'buffer': json.dumps(obj, ensure_ascii=False).encode('utf-8')}

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, service_workers='block')
        page = await ctx.new_page(); errs = []; net = []
        page.on('pageerror', lambda e: errs.append(str(e)))
        async def anyapi(route): net.append(route.request.url); await route.fulfill(json={'data': [{'id': 'whisper-large-v3'}, {'id': 'openai/gpt-oss-120b'}]})
        await ctx.route('https://api.groq.com/**', anyapi); await ctx.route('http://evil.test/**', anyapi); await ctx.route('http://example.com/**', anyapi)
        await page.goto('http://localhost:8766/index.html')
        await page.evaluate("localStorage.setItem('slucham_cfg', JSON.stringify({sttKey:'gsk_FAKE', keyOk:true}))"); await page.reload()
        pwn = lambda: page.evaluate('window.__pwn || 0')

        async def imp(obj):
            await page.evaluate("go('settings')"); await page.set_input_files('#impf', payload(obj)); await page.wait_for_timeout(400)
            return await page.inner_text('#toast')

        # 1. the reported payload: marks
        t = await imp({'lectures': [lect('evil1', marks=PWN)]})
        await page.evaluate("go('lecture','evil1')"); await page.wait_for_timeout(300)
        ok('marks payload does not run (import)', await pwn() == 0 and await page.locator('.doc-meta img').count() == 0, t)
        ok('bad marks dropped on import', await page.evaluate("LECT.find(l=>l.id==='evil1').marks") is None)
        # the same data put straight into the app (display layer alone)
        await page.evaluate("LECT.push(%s); go('lecture','raw1')" % json.dumps(lect('raw1', marks=PWN)))
        await page.wait_for_timeout(300)
        ok('marks payload does not run (display)', await pwn() == 0 and await page.locator('.doc-meta img').count() == 0)

        # 2. quiz.items.length, in a lecture and in a subject
        q = {'items': {'length': PWN}}
        t = await imp({'lectures': [lect('evil2', quiz=q)], 'courses': {'Zły przedmiot': {'quiz': q}}})
        await page.evaluate("go('lecture','evil2')"); await page.wait_for_timeout(300)
        await page.evaluate("go('course','Zły przedmiot')"); await page.wait_for_timeout(300)
        ok('quiz payload does not run (import)', await pwn() == 0, t)
        await page.evaluate("LECT.push(%s); CFG.courses['Surowy']={quiz:%s}; go('lecture','raw2')" % (json.dumps(lect('raw2', quiz=q)), json.dumps(q)))
        await page.wait_for_timeout(300)
        await page.evaluate("go('course','Surowy')"); await page.wait_for_timeout(300)
        await page.evaluate("go('quiz',{kind:'course',course:'Surowy'})"); await page.wait_for_timeout(300)
        ok('quiz payload does not run (display)', await pwn() == 0 and await page.locator('img[src=x]').count() == 0)

        # 3. other places: source kind, speaker names and keys, talk message, event text
        study = {'v': 1, 'state': 'done', 'topics': [{'title': 'T', 'slides': [], 'win': None, 'ck': [], 'done': True, 'md': '## T\n- definicja {@0}'}],
                 'refs': [{'mid': 'M1', 'key': 'M1:00000', 'kind': '"><img src=x onerror="window.__pwn=1">', 'name': 'n', 'label': 'l', 'x': 'x'}]}
        talk = lect('evil3', kind='talk', speakers={'0" autofocus onfocus="window.__pwn=1': 'A', '1': PWN},
                    talkState={'state': 'error', 'msg': PWN}, transcript=[{'t': 0, 'text': 'x', 'sp': 1}],
                    events=[{'id': 'e1', 'date': '2027-01-12', 'text': PWN}])
        t = await imp({'lectures': [lect('evil4', study=study), talk]})
        for i in ('evil4', 'evil3'):
            await page.evaluate("go('lecture','%s')" % i); await page.wait_for_timeout(300)
        await page.evaluate("go('cal')"); await page.wait_for_timeout(200)
        ok('other payloads do not run (import)', await pwn() == 0 and not errs, errs)
        ok('bad source kind and speaker key dropped', await page.evaluate("[LECT.find(l=>l.id==='evil4').study.refs.length, Object.keys(LECT.find(l=>l.id==='evil3').speakers).join()]") == [0, '1'])
        await page.evaluate("const a=%s, b=%s; a.id='raw4'; b.id='raw3'; LECT.push(a, b)" % (json.dumps(lect('evil4', study=study)), json.dumps(talk)))
        for i in ('raw4', 'raw3'):
            await page.evaluate("go('lecture','%s')" % i); await page.wait_for_timeout(300)
        await page.evaluate("const s=document.querySelector('#studymd .src-chip'); if (s) s.click()"); await page.wait_for_timeout(200)
        ok('other payloads do not run (display)', await pwn() == 0 and not errs, errs)
        await page.evaluate("LECT=LECT.filter(l=>!/^raw/.test(l.id)); delete CFG.courses['Surowy']")

        # 4. calendar file
        ics = await page.evaluate(r"""icsFile({id:'a\r\nATTACH:http://x', date:'2026-12-15\r\nATTACH:http://x', time:'10:00\r\nATTACH:http://y', text:'Kolokwium\r\nATTACH:http://z', course:'P\rATTACH:http://w'}, null).text()""")
        lines = ics.split('\r\n')
        ok('ics: one event, no injected lines', ics.count('BEGIN:VEVENT') == 1 and not any(l.startswith('ATTACH') for l in lines) and all('\r' not in l and '\n' not in l for l in lines), [l for l in lines if 'ATTACH' in l])
        t = await imp({'events': [{'id': 'x\r\ny', 'date': '2027-01-01\r\nATTACH:x', 'text': 'Termin'}]})
        ev = await page.evaluate("CFG.events.find(e=>e.text==='Termin')")
        ok('ics: imported event cleaned', ev and ev['date'] == '' and '\r' not in ev['id'] and '\n' not in ev['id'], ev)

        # 5. prototype keys in subjects
        raw = '{"courses":{"__proto__":{"hints":"x","polluted":1},"constructor":{"hints":"y"}}}'
        await page.evaluate("go('settings')")
        await page.set_input_files('#impf', {'name': 'k.json', 'mimeType': 'application/json', 'buffer': raw.encode()}); await page.wait_for_timeout(300)
        ok('no prototype tampering', await page.evaluate("Object.getPrototypeOf(CFG.courses)===null && ({}).polluted===undefined && ({}).hints===undefined && CFG.courses.polluted===undefined && !Object.hasOwn(CFG.courses,'constructor')"))

        # 6. broken records are skipped and counted
        t = await imp({'lectures': [{'course': 'bez id'}, lect('a b'), 5, 'x', None, lect('good6')]})
        ok('broken records skipped and counted', 'pominięto uszkodzonych: 5' in t and await page.evaluate("LECT.some(l=>l.id==='good6') && !LECT.some(l=>l.id==='a b')"), t)
        t = await imp([1, 2])
        ok('not an archive', 'To nie jest plik kopii archiwum' in t, t)

        # 7. full round trip: every field the app writes survives
        await page.evaluate("(async()=>{ for (const l of LECT) await DB.del(l.id); LECT=[]; CFG.courses={}; CFG.events=[]; saveCfg(); })()")
        full = json.load(open(os.path.join(HERE, 'fixtures', 'archive-full.json'), encoding='utf-8'))
        t = await imp(full)
        got = await page.evaluate("(()=>{const raw=o=>JSON.parse(JSON.stringify(o)); return {lectures:raw(LECT).sort((a,b)=>a.id<b.id?-1:1), courses:raw(CFG.courses), events:raw(CFG.events)}})()")
        def canon(o): return json.dumps(o, sort_keys=True, ensure_ascii=False)
        want = {'lectures': sorted(full['lectures'], key=lambda l: l['id']), 'courses': full['courses'], 'events': full['events']}
        diff = [k for k in want if canon(want[k]) != canon(got[k])]
        if diff:
            for k in diff:
                for a, w in zip(got[k] if isinstance(got[k], list) else [got[k]], want[k] if isinstance(want[k], list) else [want[k]]):
                    print('  ', k, [x for x in set(a) | set(w) if canon(a.get(x)) != canon(w.get(x))])
        ok('full archive round trip without loss', not diff and 'pominięto' not in t, t)
        ok('reloaded from the phone storage the same', await page.evaluate("(async()=>{ const a=(await DB.all()).length; return a })()") == 2)
        rt = await roundtrip(page)
        ok('clean functions keep the app data unchanged', not rt, rt)
        await page.evaluate("go('lecture','Lfx1lect')"); await page.wait_for_timeout(300)
        ok('imported study notes still show sources', await page.locator('#studymd .src-chip').count() == 2)
        await page.evaluate("go('lecture','Lfx2talk')"); await page.wait_for_timeout(300)
        ok('Gladia note shown for a kept recording', await page.locator('.gladia-kept').count() == 1)

        # 8. API address: https only
        await page.evaluate("go('settings')"); await page.fill('#sttBase', 'http://example.com/v1'); await page.click('[data-act=savecfg]'); await page.wait_for_timeout(200)
        ok('http address not saved, with a message', await page.evaluate('CFG.sttBase') == 'https://api.groq.com/openai/v1' and 'https://' in await page.inner_text('#testmsg'))
        n0 = len(net)
        await page.fill('#sttBase', 'http://example.com/v1'); await page.click('[data-act=test]') if await page.locator('[data-act=test]').count() else None
        await page.wait_for_timeout(300)
        r = await page.evaluate("api('http://evil.test/v1','k','/models').then(()=>'sent', e=>e.config ? 'refused' : 'other: '+e.message)")
        r2 = await page.evaluate("api('https://u:p@api.groq.com/openai/v1','k','/models').then(()=>'sent', e=>e.config ? 'refused' : 'other')")
        ok('api() refuses http and logins before any request', r == 'refused' and r2 == 'refused' and len(net) == n0, [r, r2, net[n0:]])
        ok('localhost allowed', await page.evaluate("[baseOk('http://localhost:1234/v1'), baseOk('http://127.0.0.1:8080'), baseOk('http://[::1]:8080'), baseOk('http://localhost.evil.test'), baseOk('javascript:alert(1)'), baseOk('')]") == [True, True, True, False, False, False])
        await page.fill('#sttBase', 'http://localhost:1234/v1'); await page.click('[data-act=savecfg]'); await page.wait_for_timeout(100)
        ok('localhost saved', await page.evaluate('CFG.sttBase') == 'http://localhost:1234/v1')
        await page.evaluate("CFG.sttBase='http://example.com/v1'; saveCfg(); go('home')"); await page.wait_for_timeout(200)
        ok('old http address blocks recording', await page.locator('[data-act=start]').count() == 0 and 'Popraw adres API' in await page.inner_text('#app'))
        await page.evaluate("CFG.sttBase='https://api.groq.com/openai/v1'; CFG.llmSame=false; CFG.llmBase=''; CFG.llmKey='k2'; saveCfg(); go('home')"); await page.wait_for_timeout(200)
        ok('empty second provider address blocks recording', await page.locator('[data-act=start]').count() == 0)
        await page.evaluate("CFG.llmSame=true; saveCfg(); go('home')"); await page.wait_for_timeout(200)
        ok('default address works', await page.locator('[data-act=start]').count() == 1)

        ok('no page errors', not errs, errs)
        await b.close()
    print('\n%d/%d passed' % (sum(RES), len(RES)))
asyncio.run(main())
