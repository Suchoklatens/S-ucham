# v.25: names from data cannot reach Object.prototype, photo addresses cannot inject markup, vendor/pdfjs is the official build.
import asyncio, json, os, hashlib
from playwright.async_api import async_playwright
RES = []
def ok(n, c, e=''):
    print(('PASS ' if c else 'FAIL ') + n + (' | ' + str(e) if e != '' else '')); RES.append(bool(c))
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
BASE = {'startedAt': 1796000000000, 'status': 'done', 'notes': '- punkt', 'transcript': [{'t': 0, 'text': 'tekst'}]}
def lect(id, course, **kw): return {**BASE, 'id': id, 'course': course, **kw}
CLEAN = "({}).style===undefined && ({}).quiz===undefined && ({}).hints===undefined && ({}).polluted===undefined && Object.keys(Object.prototype).length===0"

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, service_workers='block')
        page = await ctx.new_page(); errs = []
        page.on('pageerror', lambda e: errs.append(str(e)))
        await ctx.route('https://api.groq.com/**', lambda r: r.fulfill(json={'text': '', 'choices': [{'message': {'content': ''}}], 'data': []}))
        await page.goto('http://localhost:8766/index.html')
        await page.evaluate("localStorage.setItem('slucham_cfg', JSON.stringify({sttKey:'gsk_FAKE', keyOk:true}))"); await page.reload(); await page.wait_for_timeout(500)

        async def imp(obj):
            await page.evaluate("go('settings')")
            await page.set_input_files('#impf', {'name': 'k.json', 'mimeType': 'application/json', 'buffer': json.dumps(obj).encode()}); await page.wait_for_timeout(400)
            return await page.inner_text('#toast')

        # 1. the attack found in the audit: a backup with a subject named "__proto__"
        t = await imp({'lectures': [lect('px1', '__proto__'), lect('__proto__', 'Prawo'), lect('constructor', 'Prawo'),
                                    lect('px2', 'Prawo', transcript=[{'t': 0, 'text': 'z kluczem', 'a': '__proto__'}])]})
        ok('ids __proto__ / constructor rejected', await page.evaluate("!LECT.some(l=>l.id==='__proto__'||l.id==='constructor')") and 'pominięto uszkodzonych: 2' in t, t)
        ok('storage key __proto__ dropped', await page.evaluate("LECT.find(l=>l.id==='px2').transcript[0].a===undefined"))
        await page.evaluate("go('course','__proto__')"); await page.wait_for_timeout(300)
        await page.evaluate("(()=>{const s=document.getElementById('c-style'); s.value='zwykle'; s.dispatchEvent(new Event('change',{bubbles:true}));})()")
        await page.evaluate("quizTarget({kind:'course',course:'__proto__'}).store.quiz={at:1,items:[{q:'Q',a:'A'}]}; saveCfg()")
        ok('subject "__proto__": Object.prototype untouched', await page.evaluate(CLEAN), await page.evaluate("Object.keys(Object.prototype)"))
        ok('subject "__proto__" works as an ordinary subject', await page.evaluate("Object.hasOwn(CFG.courses,'__proto__') && CFG.courses['__proto__'].style==='zwykle' && CFG.courses['__proto__'].quiz.items.length===1"))
        ok('other subjects do not inherit it', await page.evaluate("CFG.courses['Prawo']===undefined && !LECT.find(l=>l.id==='px2').quiz"))
        await page.reload(); await page.wait_for_timeout(500)
        ok('after reload: kept, still no prototype', await page.evaluate("Object.getPrototypeOf(CFG.courses)===null && CFG.courses['__proto__'].style==='zwykle' && " + CLEAN))

        # 2. starting a lecture with such a subject name
        await page.evaluate("go('home')"); await page.wait_for_timeout(200)
        await page.evaluate("startRecording('constructor', 'wskazówka')"); await page.wait_for_timeout(1500)
        ok('recording with subject "constructor": no pollution', await page.evaluate("CFG.courses['constructor'].hints==='wskazówka' && " + CLEAN))
        await page.evaluate("R && (R.finishing=true); R=null; go('home')"); await page.wait_for_timeout(300)

        # 3. photo addresses: only blob: and always escaped
        for bad in ['"><img src=x onerror="window.__pwn=1">', 'javascript:window.__pwn=1', 'https://evil.test/x.png']:
            h = await page.evaluate("photoRow(%s)" % json.dumps({'key': 'k1', 't': 3, 'url': bad}))
            ok('photoRow drops %s' % bad[:18], 'src=""' in h and 'onerror' not in h.split('alt=')[0] and 'evil' not in h, h)
        await page.evaluate("document.getElementById('app').insertAdjacentHTML('beforeend', photoRow({key:'k2',t:1,url:'\"><img src=x onerror=\"window.__pwn=1\">'}))"); await page.wait_for_timeout(200)
        ok('payload in photo url inert in the page', await page.evaluate("!window.__pwn && !document.querySelector('img[src=x]')"))

        # 4. a real photo still shows
        jpg = list(open(os.path.join(HERE, 'slide.jpg'), 'rb').read())
        await page.evaluate("async b => { await DB.putIn('photos', {key:'px1:p:1', lid:'px1', t:5, w:10, h:10, type:'image/jpeg', data:new Uint8Array(b).buffer}); go('lecture','px1'); await loadPhotos('px1'); }", jpg)
        await page.wait_for_timeout(600)
        im = await page.evaluate("(()=>{const i=document.querySelector('.photo-strip img'); return i ? [i.getAttribute('src').slice(0,5), i.naturalWidth>0] : null})()")
        ok('real photo still displayed from blob:', im == ['blob:', True], im)
        await page.click('.photo-strip .tphoto'); await page.wait_for_timeout(300)
        ok('viewer opens the photo', await page.evaluate("!document.getElementById('viewer').hidden && document.querySelector('#viewer img').src.startsWith('blob:')"))

        # 5. vendor/pdfjs is the official pdfjs-dist 6.5.438 build (hashes recorded from the npm package)
        bad = []
        for line in open(os.path.join(HERE, 'vendor.sha256')):
            h, f = line.split(None, 1); f = f.strip()
            if hashlib.sha256(open(os.path.join(ROOT, f), 'rb').read()).hexdigest() != h: bad.append(f)
        ok('vendor/pdfjs checksums', not bad and sum(1 for _ in open(os.path.join(HERE, 'vendor.sha256'))) >= 170, bad)

        ok('errors []', errs == [], errs)
        await b.close()
    print('%d/%d passed' % (sum(RES), len(RES)))
asyncio.run(main())
