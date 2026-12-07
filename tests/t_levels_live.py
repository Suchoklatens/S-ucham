# Manual check of the question levels on the real Groq model (v.57). Mocks only test the mechanics; this tells whether
# easy, medium and hard questions really differ. Needs GROQ_API_KEY and the test server on :8766.
# With CLAUDE_API_KEY set as well, the questions (and the blind classification) go through Claude Sonnet 5.5.
#   GROQ_API_KEY=gsk_... python3 tests/t_levels_live.py [per_level]
# Material: Kodeks cywilny art. 82-88 (wady oświadczenia woli) and 117-120 (przedawnienie), tests/fixtures/kc-wybrane.txt.
# Prints per level: questions kept, rejected (and why), median length; then a blind classification: a separate request
# gets the questions without labels and assigns a level by the definitions. Pass: agreement >= 80% and no hard one
# classified as easy. Writes everything to /tmp/levels_live.json.
import asyncio, json, os, sys, random, statistics
from playwright.async_api import async_playwright
import cspwait  # noqa: F401

KEY = os.environ.get('GROQ_API_KEY') or ''
CKEY = os.environ.get('CLAUDE_API_KEY') or ''
if not KEY and not CKEY: sys.exit('GROQ_API_KEY or CLAUDE_API_KEY not set')
PER = int(sys.argv[1]) if len(sys.argv) > 1 else 10
URL = os.environ.get('LV_URL', 'http://localhost:8766/index.html')
ONLY = [int(x) for x in os.environ.get('LV_ONLY', '1,2,3').split(',')]   # e.g. LV_ONLY=3 for the hard ones alone (no classification then)
HERE = os.path.dirname(os.path.abspath(__file__))
ARTS = open(os.path.join(HERE, 'fixtures', 'kc-wybrane.txt'), encoding='utf-8').read().strip().split('\n\n')

CLASSIFY = """Jesteś egzaminatorem z prawa. Dostajesz wymieszane pytania z odpowiedziami. Każdemu przypisz poziom trudności według tych definicji:
1 – łatwe: odtworzenie jednego faktu albo definicji; odpowiedź to jedno zdanie, które da się wskazać w przepisie.
2 – średnie: wymaga zestawienia co najmniej dwóch elementów (komplet przesłanek, porównanie dwóch instytucji, zasada z wyjątkiem, warunek ze skutkiem), ale bez stosowania prawa do stanu faktycznego.
3 – trudne: zastosowanie prawa do nowego stanu faktycznego (kazus), połączenie kilku przepisów albo pułapka, przy której zasada ogólna daje złą odpowiedź; samo przytoczenie przepisu nie wystarcza.
Zwróć wyłącznie JSON: {"items":[{"i":1,"lv":2}]}."""

async def main():
    px = os.environ.get('HTTPS_PROXY')
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'],
                                    proxy={'server': px, 'bypass': 'localhost,127.0.0.1'} if px else None)
        ctx = await b.new_context(service_workers='block', ignore_https_errors=bool(px))
        page = await ctx.new_page(); errs = []
        page.on('pageerror', lambda e: errs.append(str(e)))
        await page.goto(URL)
        await page.evaluate("k => { localStorage.clear(); localStorage.setItem('slucham_cfg', JSON.stringify({sttKey:k[0], claudeKey:k[1], keyOk:true, courses:{}})); }", [KEY, CKEY])
        await page.reload(); await page.wait_for_function('!!DB.db')
        res = await page.evaluate("""async ([arts, per, only]) => {
          const map = Object.create(null), parts = [];
          arts.forEach((t, i) => { const lab = (t.match(/^Art\\. ([\\d¹²³⁴⁵⁶⁷⁸⁹]+)/) || [])[1] || String(i + 1), key = '@0.' + (i + 1);
            map[key] = {own:{kind:'law', name:'Kodeks cywilny', label:'art. ' + lab, x:t.slice(0, 500)}}; parts.push('### art. ' + lab + ' {' + key + '}\\n' + t); });
          const Q = {src:'## Ustawa „Kodeks cywilny”\\n' + parts.join('\\n\\n'), map, from:'mix'};
          const out = {}, t0 = Date.now(), real = chat; window.__tok = 0;
          chat = async (...a) => { const r = await real(...a); window.__tok += LAST_TOKENS || 0; return r; };
          for (const lv of only){
            const rej = [], kept = [], ts = Date.now(), tok0 = window.__tok;
            let calls = 0;
            for (let tries = 0; kept.length < per && tries < Math.ceil(per / LV_BATCH[lv]) + 2; tries++){
              const avoid = kept.length ? '\\n\\nTe pytania już są, ułóż inne:\\n' + kept.slice(lv === 3 ? -15 : -40).map(it => '- ' + it.q.slice(0, lv === 3 ? 90 : 140)).join('\\n') : '';
              try { const got = await levelBatch(lv, Math.min(LV_BATCH[lv], per - kept.length), Q, avoid, null, rej); calls++; kept.push(...got.slice(0, per - kept.length)); }
              catch (e){ rej.push({lv, why:'błąd: ' + e.message}); if (!e.retry) break; }
            }
            out[lv] = {kept, rej, sec:Math.round((Date.now() - ts) / 1000), calls, tok:window.__tok - tok0};
          }
          out.total = Math.round((Date.now() - t0) / 1000);
          return out;
        }""", [ARTS, PER, ONLY])
        if ONLY != [1, 2, 3]:
            json.dump(res, open('/tmp/levels_live.json', 'w'), ensure_ascii=False, indent=1)
            for lv in ONLY: print(lv, len(res[str(lv)]['kept']), 'kept', [x['why'][:60] for x in res[str(lv)]['rej']], res[str(lv)]['tok'], 'tok', res[str(lv)]['sec'], 's')
            await b.close(); return
        # blind classification
        pool = [(lv, it) for lv in ('1', '2', '3') for it in res[lv]['kept']]
        random.Random(7).shuffle(pool)
        user = '\n\n'.join('%d. Pytanie: %s\nOdpowiedź: %s' % (i + 1, it['q'], it['a']) for i, (_, it) in enumerate(pool))
        out = await page.evaluate("async ([s, u]) => await chat(s, u)", [CLASSIFY, user])
        a, z = out.find('{'), out.rfind('}')
        got = {int(x['i']): int(x['lv']) for x in json.loads(out[a:z + 1])['items'] if 'i' in x and 'lv' in x}
        rows = [(int(lv), got.get(i + 1)) for i, (lv, _) in enumerate(pool)]
        agree = sum(1 for t, g in rows if t == g) / max(1, len(rows))
        hard_easy = sum(1 for t, g in rows if t == 3 and g == 1)
        conf = {t: {g: sum(1 for x, y in rows if x == t and y == g) for g in (1, 2, 3)} for t in (1, 2, 3)}
        for lv in ('1', '2', '3'):
            k, r = res[lv]['kept'], res[lv]['rej']
            mq = statistics.median([len(it['q'].split()) for it in k]) if k else 0
            ma = statistics.median([len(it['a'].split()) for it in k]) if k else 0
            print('Poziom %s: zostało %d, odrzucone %d (%.0f%%), mediana słów: pytanie %s, odpowiedź %s, %d s, %d serii, %d tokenów' % (lv, len(k), len(r), 100 * len(r) / max(1, len(k) + len(r)), mq, ma, res[lv]['sec'], res[lv]['calls'], res[lv]['tok']))
            whys = {}
            for x in r: whys[x['why'].split(' (')[0]] = whys.get(x['why'].split(' (')[0], 0) + 1
            if whys: print('   odrzucone:', whys)
        print('Ślepa klasyfikacja: zgodność %.0f%%, trudne uznane za łatwe: %d' % (100 * agree, hard_easy))
        print('Macierz (wiersz = zamierzony, kolumna = oceniony):', conf)
        mq1 = statistics.median([len(it['q'].split()) for it in res['1']['kept']] or [0])
        mq3 = statistics.median([len(it['q'].split()) for it in res['3']['kept']] or [0])
        checks = [('mediana pytania łatwe <= 15 słów', mq1 <= 15), ('mediana pytania trudne >= 45 słów', mq3 >= 45), ('zgodność >= 80%', agree >= .8), ('żadne trudne jako łatwe', hard_easy == 0)]
        for n, c in checks: print(('PASS ' if c else 'FAIL ') + n)
        json.dump({'res': res, 'rows': rows, 'agree': agree, 'conf': conf, 'checks': checks}, open('/tmp/levels_live.json', 'w'), ensure_ascii=False, indent=1)
        if errs: print('page errors:', errs)
        await b.close()

asyncio.run(main())
