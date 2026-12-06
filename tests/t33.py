# v.33: presentations matched to lectures by what was said.
# Several decks added to a subject at once, lectures recorded before or after: each lecture gets its deck,
# a lecture with no matching deck gets none, unclear cases stay manual, a deck detached by hand is not paired again.
import asyncio, json, os, re
from playwright.async_api import async_playwright
import cspwait  # noqa: F401
from rt import roundtrip

URL = os.environ.get('T33_URL', 'http://localhost:8766/index.html')
RES = []
def ok(n, c, e=''):
    print(('PASS ' if c else 'FAIL ') + n + (' | ' + str(e)[:300] if e != '' else '')); RES.append(bool(c))

def deck_html(slides):
    css = "<style>@page{size:1280px 720px;margin:0}body{margin:0}section{width:1280px;height:720px;page-break-after:always;font-family:sans-serif;box-sizing:border-box;padding:60px}h1{font-size:50px;margin:0 0 30px}li{font-size:30px}</style>"
    return '<html><head><meta charset="utf-8">' + css + '</head><body>' + ''.join('<section><h1>%s</h1><ul>%s</ul></section>' % (t, ''.join('<li>%s</li>' % x for x in b)) for t, b in slides) + '</body></html>'

TITLE = lambda t: [(t, ['Prawo cywilne – część ogólna', 'dr hab. Jan Kowalski'])]
END = [('Literatura', ['Radwański, Olejniczak, Prawo cywilne – część ogólna']), ('Dziękuję za uwagę', ['pytania?'])]
WADY = TITLE('Wady oświadczenia woli') + [
    ('Wady oświadczenia woli – katalog', ['brak świadomości lub swobody (art. 82 k.c.)', 'pozorność (art. 83 k.c.)', 'błąd (art. 84 k.c.)', 'podstęp (art. 86 k.c.)', 'groźba (art. 87 k.c.)']),
    ('Brak świadomości lub swobody', ['choroba psychiczna, niedorozwój umysłowy', 'przemijające zaburzenie czynności psychicznych', 'skutek: nieważność bezwzględna']),
    ('Pozorność', ['oświadczenie złożone drugiej stronie dla pozoru', 'za jej zgodą', 'czynność ukryta oceniana według jej właściwości']),
    ('Błąd', ['mylne wyobrażenie o rzeczywistości', 'błąd istotny i dotyczący treści czynności', 'przy czynności odpłatnej: wywołany przez drugą stronę']),
    ('Podstęp', ['umyślne wprowadzenie w błąd', 'błąd nie musi być istotny', 'podstęp osoby trzeciej – gdy strona wiedziała']),
    ('Groźba', ['bezprawna i poważna', 'obawa niebezpieczeństwa osobistego lub majątkowego']),
    ('Uchylenie się od skutków', ['oświadczenie na piśmie', 'termin roczny (art. 88 k.c.)', 'od wykrycia błędu albo ustania stanu obawy'])] + END
PRZED = TITLE('Przedawnienie roszczeń') + [
    ('Przedawnienie – istota', ['roszczenia majątkowe ulegają przedawnieniu', 'po upływie terminu można uchylić się od zaspokojenia', 'roszczenie przekształca się w zobowiązanie naturalne']),
    ('Terminy przedawnienia', ['sześć lat – termin ogólny (art. 118 k.c.)', 'trzy lata – świadczenia okresowe i działalność gospodarcza', 'koniec terminu: ostatni dzień roku kalendarzowego']),
    ('Bieg przedawnienia', ['od dnia wymagalności roszczenia', 'zaniechanie – od dnia, w którym zobowiązany nie zastosował się']),
    ('Zawieszenie biegu', ['art. 121 k.c.', 'między rodzicami a dziećmi', 'siła wyższa']),
    ('Przerwanie biegu', ['art. 123 k.c.', 'uznanie roszczenia', 'czynność przed sądem lub mediacja', 'po przerwaniu biegnie na nowo']),
    ('Przedawnienie a konsument', ['sąd uwzględnia z urzędu', 'względy słuszności – art. 117¹ k.c.'])] + END
ZASTAW = TITLE('Zastaw i hipoteka') + [
    ('Zastaw – pojęcie', ['ograniczone prawo rzeczowe', 'zabezpieczenie wierzytelności na rzeczy ruchomej', 'umowa i wydanie rzeczy']),
    ('Akcesoryjność zastawu', ['zastaw wygasa z wierzytelnością', 'nie można przenieść wierzytelności bez zastawu']),
    ('Zastaw rejestrowy', ['wpis do rejestru zastawów', 'rzecz zostaje u zastawcy']),
    ('Hipoteka', ['obciążenie nieruchomości', 'wpis do księgi wieczystej – konstytutywny', 'pierwszeństwo przed wierzycielami osobistymi']),
    ('Hipoteka – kwota i odsetki', ['suma pieniężna w walucie wierzytelności', 'roszczenia o odsetki i koszty postępowania']),
    ('Wygaśnięcie hipoteki', ['wygaśnięcie wierzytelności', 'wykreślenie z księgi wieczystej'])] + END
SPRZED = TITLE('Umowa sprzedaży') + [
    ('Umowa sprzedaży – elementy', ['przeniesienie własności rzeczy', 'zapłata ceny', 'umowa konsensualna i odpłatna']),
    ('Rękojmia za wady fizyczne', ['niezgodność rzeczy sprzedanej z umową', 'cechy, które rzecz powinna mieć']),
    ('Uprawnienia kupującego', ['obniżenie ceny', 'odstąpienie od umowy – wada istotna', 'wymiana lub naprawa']),
    ('Terminy rękojmi', ['dwa lata od wydania rzeczy', 'nieruchomość – pięć lat']),
    ('Wada prawna', ['rzecz stanowi własność osoby trzeciej', 'obciążenie prawem osoby trzeciej'])] + END

def speech(*parts):
    filler = ' Proszę państwa, to jest ważne na egzaminie, zapiszcie sobie. Pamiętajcie, że kodeks cywilny trzeba czytać razem z orzecznictwem. Jeśli są pytania, proszę śmiało. '
    return filler.join(parts) * 2
S_WADY = speech('Dzisiaj zajmiemy się wadami oświadczenia woli. Kodeks wymienia brak świadomości albo swobody, pozorność, błąd, podstęp i groźbę.',
    'Zacznijmy od braku świadomości. Choroba psychiczna albo przemijające zaburzenie czynności psychicznych powodują, że oświadczenie jest nieważne bezwzględnie.',
    'Pozorność to sytuacja, gdy oświadczenie składa się drugiej stronie dla pozoru, za jej zgodą. Jeżeli pod nim ukryto inną czynność, oceniamy czynność ukrytą.',
    'Błąd to mylne wyobrażenie o rzeczywistości. Musi być istotny i dotyczyć treści czynności, a przy czynności odpłatnej musi go wywołać druga strona.',
    'Podstęp to umyślne wprowadzenie w błąd. Tu błąd nie musi być istotny. Podstęp osoby trzeciej liczy się, gdy druga strona o nim wiedziała.',
    'Groźba musi być bezprawna i poważna, tak że składający obawia się niebezpieczeństwa osobistego albo majątkowego.',
    'Od skutków uchylamy się oświadczeniem na piśmie, w terminie roku od wykrycia błędu albo od ustania stanu obawy.')
S_PRZED = speech('Tematem dzisiejszego wykładu jest przedawnienie roszczeń. Roszczenia majątkowe ulegają przedawnieniu, a po upływie terminu dłużnik może uchylić się od zaspokojenia.',
    'Mówimy wtedy, że roszczenie staje się zobowiązaniem naturalnym. Można zapłacić, ale nie da się tego wyegzekwować.',
    'Ogólny termin przedawnienia wynosi sześć lat, a dla świadczeń okresowych i roszczeń związanych z działalnością gospodarczą trzy lata. Koniec terminu przypada na ostatni dzień roku kalendarzowego.',
    'Bieg przedawnienia rozpoczyna się od dnia wymagalności roszczenia. Przy zaniechaniu od dnia, w którym zobowiązany nie zastosował się do obowiązku.',
    'Zawieszenie biegu przedawnienia, artykuł sto dwadzieścia jeden, na przykład między rodzicami a dziećmi albo z powodu siły wyższej.',
    'Przerwanie biegu następuje przez uznanie roszczenia albo czynność przed sądem, także przez wszczęcie mediacji. Po przerwaniu przedawnienie biegnie na nowo.',
    'Wobec konsumenta sąd uwzględnia przedawnienie z urzędu, ale może kierować się względami słuszności.')
S_SPADEK = speech('Dzisiaj prawo spadkowe. Spadkobiercami ustawowymi są w pierwszej kolejności dzieci i małżonek spadkodawcy, którzy dziedziczą w częściach równych.',
    'Testament własnoręczny spadkodawca musi napisać w całości pismem ręcznym, podpisać i opatrzyć datą. Testament notarialny sporządza notariusz.',
    'Zachowek przysługuje zstępnym, małżonkowi i rodzicom, którzy byliby powołani do spadku z ustawy. Wynosi połowę udziału, a dla małoletnich dwie trzecie.',
    'Spadek przyjmuje się wprost albo z dobrodziejstwem inwentarza. Na złożenie oświadczenia jest sześć miesięcy od dnia, w którym spadkobierca dowiedział się o tytule powołania.',
    'Wydziedziczenie wymaga wskazania przyczyny w testamencie, na przykład uporczywego postępowania wbrew woli spadkodawcy.')
S_HIPO = ['Dzisiaj o zabezpieczeniach rzeczowych. Zastaw jest ograniczonym prawem rzeczowym, które zabezpiecza wierzytelność na rzeczy ruchomej.',
    'Do ustanowienia zastawu zwykłego potrzebna jest umowa i wydanie rzeczy wierzycielowi albo osobie trzeciej.',
    'Zastaw jest akcesoryjny. Wygasa razem z wierzytelnością i nie można przenieść wierzytelności bez zastawu.',
    'Przy zastawie rejestrowym rzecz zostaje u zastawcy, a zastaw powstaje z chwilą wpisu do rejestru zastawów.',
    'Hipoteka obciąża nieruchomość. Wpis do księgi wieczystej ma charakter konstytutywny, bez wpisu hipoteki nie ma.',
    'Wierzyciel hipoteczny ma pierwszeństwo przed wierzycielami osobistymi właściciela nieruchomości, nawet gdy nieruchomość zmieni właściciela.',
    'Hipoteka zabezpiecza też roszczenia o odsetki i koszty postępowania, w granicach sumy hipoteki.',
    'Hipoteka wygasa z wygaśnięciem wierzytelności, a w księdze wieczystej trzeba ją wykreślić.'] * 3

GEN = ('Proszę państwa, w tym miejscu warto przypomnieć, że sąd ocenia każdą sprawę indywidualnie, a strony mogą w umowie ułożyć stosunek prawny według swego uznania, byle jego treść nie sprzeciwiała się ustawie ani zasadom współżycia społecznego. '
       'Orzecznictwo Sądu Najwyższego wielokrotnie podkreślało, że przepisy trzeba interpretować systemowo. Na egzaminie często pada pytanie o termin, o formę czynności i o skutki naruszenia przepisów. '
       'Wierzyciel może żądać od dłużnika świadczenia, a dłużnik powinien wykonać zobowiązanie zgodnie z jego treścią. Jeżeli roszczenie jest sporne, rozstrzyga sąd. Nieruchomość, rzecz ruchoma, własność, posiadanie, umowa, cena, odsetki – to pojęcia, które przewijają się przez cały kurs. ')

def lecture(lid, text, days):
    words, tr, t = text.split(' '), [], 0
    for i in range(0, len(words), 40):
        tr.append({'t': t, 'text': ' '.join(words[i:i + 40])}); t += 15
    return {'id': lid, 'course': 'Prawo cywilne', 'topic': '', 'startedAt': 1765000000000 - days * 86400000, 'status': 'done', 'notes': '', 'summary': '', 'transcript': tr, 'durationSec': t}

async def main():
    px = os.environ.get('HTTPS_PROXY') if URL.startswith('https') else None
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--no-sandbox'], proxy={'server': px} if px else None)
        mk = await b.new_page(); pdfs = {}
        for k, d in [('wady', WADY), ('przed', PRZED), ('zastaw', ZASTAW), ('sprzed', SPRZED), ('wady2', WADY[:1] + [(t + ' (powtórzenie)', bb) for t, bb in WADY[1:]])]:
            await mk.set_content(deck_html(d)); pdfs[k] = await mk.pdf(width='1280px', height='720px', print_background=True)
        await mk.close()
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, service_workers='block', ignore_https_errors=bool(px))
        page = await ctx.new_page(); errs = []; csp = []; toasts = []
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.on('console', lambda m: csp.append(m.text) if 'Content Security Policy' in m.text else None)
        page.on('dialog', lambda d: asyncio.ensure_future(d.accept()))
        G = {'stt': 0, 'prompts': []}
        async def g(route):
            if '/audio/' in route.request.url:
                body = route.request.post_data_buffer or b''
                m = re.search(rb'name="prompt"\r\n\r\n(.*?)\r\n--', body, re.S)
                G['prompts'].append(m.group(1).decode('utf-8', 'replace') if m else '')
                text = S_HIPO[G['stt'] % len(S_HIPO)]; G['stt'] += 1
                return await route.fulfill(json={'text': text, 'segments': [{'start': 0, 'end': 2, 'text': text}]})
            return await route.fulfill(json={'choices': [{'message': {'content': 'BRAK'}}], 'usage': {'total_tokens': 100}})
        await ctx.route('https://api.groq.com/**', g)
        await page.goto(URL)
        await page.evaluate("localStorage.clear(); localStorage.setItem('slucham_cfg', JSON.stringify({sttKey:'gsk_FAKE', keyOk:true, courses:{'Prawo cywilne':{}}})); localStorage.setItem('slucham_debug', JSON.stringify({tpm:100000, minSeg:2, maxSeg:3, noSkip:true, notesEverySec:600, deckChars:400}))")
        await page.reload(); await page.wait_for_function('!!DB.db')
        await page.evaluate("""async ls => { for (const L of ls){ LECT.push(L); await DB.put(L); } }""", [lecture('L5', S_WADY, 14), lecture('L6', S_PRZED, 7), lecture('L7', S_SPADEK, 3)])
        await page.evaluate("window.__toasts = []; const _t = toast; toast = (m, ms) => { __toasts.push(String(m)); return _t(m, ms); }")

        async def add(key, name):
            await page.evaluate("go('course','Prawo cywilne')"); await page.click('#matpanel [data-act=matadd]')
            await page.set_input_files('#matf', {'name': name, 'mimeType': 'application/pdf', 'buffer': pdfs[key]})
            await page.click('[data-act=matkind][data-k=slides]'); await page.click('[data-act=matgo]')
            await page.wait_for_function("MATS.some(m => m.name === %s)" % json.dumps(name.replace('.pdf', '')), timeout=30000)
            await page.wait_for_timeout(600)
        owner = "JSON.stringify(Object.fromEntries(MATS.map(m => [m.name, (m.lid || '-') + (m.auto ? '*' : '')])))"

        # ---- four decks added at once to the subject, three lectures already recorded without slides
        for k, n in [('zastaw', 'W3 zastaw.pdf'), ('wady', 'W5 wady.pdf'), ('sprzed', 'W4 sprzedaz.pdf'), ('przed', 'W6 przedawnienie.pdf')]:
            await add(k, n)
        o = json.loads(await page.evaluate(owner))
        ok('each lecture gets its own deck', o.get('W5 wady') == 'L5*' and o.get('W6 przedawnienie') == 'L6*', o)
        ok('the lecture with no matching deck gets none', not any(v.startswith('L7') for v in o.values()), o)
        ok('decks with no lecture yet stay free', o.get('W3 zastaw') == '-' and o.get('W4 sprzedaz') == '-', o)
        sc = await page.evaluate("""(async () => { const S = await deckScores('Prawo cywilne', LECT.filter(l => l.id === 'L7')); return S ? S.rows[0].map(v => +v.toFixed(3)) : null; })()""")
        ok('lecture on another topic covers free decks only a little', sc is not None and max(sc) < 0.18, sc)
        fits = await page.evaluate("async L => { const S = await deckScores('Prawo cywilne', [L]); return S.decks.filter((m, i) => !m.lid && deckFits(S.rows[0], i, S.decks, new Set())).map(m => m.name); }", lecture('X1', (S_SPADEK + GEN) * 8, 1))
        ok('a long lecture on another topic, full of general legal words, gets no deck', fits == [], fits)
        tl = await page.evaluate("__toasts.filter(t => t.includes('pasuje do wykładu'))")
        ok('a short message says what was attached and how to undo it', len(tl) >= 2 and 'można odłączyć' in tl[0], tl)

        # ---- shown on the lecture screen, used for "Do nauki"
        await page.evaluate("go('lecture','L6')"); await page.click('[data-act=ltool][data-t=slides]')
        panel = await page.inner_text('#matpanel')
        ok('slides panel says it was matched automatically', 'W6 przedawnienie' in panel and 'Dobrana sama' in panel, panel)
        topics = await page.evaluate("(async () => (await planStudy(LECT.find(l => l.id === 'L6'))).map(t => t.title))()")
        ok('"Do nauki" builds topics from the matched slides', any('Przerwanie' in t for t in topics) and any('Zawieszenie' in t for t in topics), topics)

        # ---- detached by hand: not paired with that lecture again
        await page.click('#matpanel [data-act=slideoff]'); await page.wait_for_timeout(300)
        again = await page.evaluate("(async () => { await autoDecks('Prawo cywilne'); return [MATS.find(m => m.name === 'W6 przedawnienie').lid, LECT.find(l => l.id === 'L6').deckOff]; })()")
        ok('a deck detached by hand is not attached to that lecture again', again[0] == '' and again[1] and len(again[1]) == 1, again)
        await page.evaluate("go('lecture','L6')"); await page.click('[data-act=ltool][data-t=slides]')
        await page.click('#matpanel [data-act=slideon][data-mid="%s"]' % await page.evaluate("MATS.find(m => m.name === 'W6 przedawnienie').id")); await page.wait_for_timeout(300)
        o = json.loads(await page.evaluate(owner))
        ok('chosen by hand again: attached, not marked automatic, no longer refused', o.get('W6 przedawnienie') == 'L6' and await page.evaluate("!(LECT.find(l => l.id === 'L6').deckOff || []).length"), o)

        # ---- two nearly identical decks: unclear, stays manual
        await page.evaluate("(async () => { const m = MATS.find(m => m.name === 'W5 wady'); m.lid = ''; delete m.auto; await DB.putIn('materials', m); })()")
        await add('wady2', 'W5 wady kopia.pdf')
        o = json.loads(await page.evaluate(owner))
        ok('two decks fitting equally well: nothing attached, user picks', o.get('W5 wady') == '-' and o.get('W5 wady kopia') == '-', o)
        await page.evaluate("(async () => { for (const m of MATS.filter(m => m.name === 'W5 wady kopia')) await deleteMaterial(m.id); await autoDecks('Prawo cywilne'); })()")
        o = json.loads(await page.evaluate(owner))
        ok('after removing the copy the deck finds its lecture again', o.get('W5 wady') == 'L5*', o)

        # ---- before a new lecture: speech hints from all free decks
        await page.evaluate("go('home')"); await page.fill('#course', 'Prawo cywilne'); await page.dispatch_event('#course', 'input'); await page.wait_for_timeout(800)
        hint = await page.inner_text('#autoterms')
        terms = await page.evaluate("sttTerms('Prawo cywilne', null)")
        ok('hints before recording come from every free deck', any(re.search(r'hipotek|zastaw', t, re.I) for t in terms) and any(re.search(r'rękojm|sprzeda', t, re.I) for t in terms), [hint[:200], terms[:20]])

        # ---- recording lecture 8: the right deck is found while it is still going
        await page.click('[data-act=start]'); await page.wait_for_selector('#timer')
        await page.wait_for_function("MATS.some(m => m.name === 'W3 zastaw' && m.lid === R.lecture.id)", timeout=60000)
        lid = await page.evaluate("R.lecture.id")
        ok('during the lecture the matching deck is attached', True, lid)
        await page.wait_for_timeout(3500)
        last = G['prompts'][-1] if G['prompts'] else ''
        ok('then speech hints come only from that deck', re.search(r'hipotek|zastaw', last, re.I) and not re.search(r'rękojm', last, re.I), last[:300])
        n_stt = G['stt']
        await page.evaluate("stopRecording()"); await page.wait_for_function('!R', timeout=30000)
        o = json.loads(await page.evaluate(owner))
        ok('the other free deck stays free', o.get('W4 sprzedaz') == '-' and o.get('W3 zastaw') == lid + '*', [o, n_stt])

        # ---- a deck added after the lecture finds it too
        await page.evaluate("(async () => { const m = MATS.find(m => m.name === 'W3 zastaw'); await deleteMaterial(m.id); })()")
        await add('zastaw', 'W8 zastaw.pdf')
        o = json.loads(await page.evaluate(owner))
        ok('deck added after the recording is attached to it', o.get('W8 zastaw') == lid + '*', o)

        # ---- backups keep the choice
        rt = await roundtrip(page); ok('archive import keeps every field the app writes (materials too)', rt == [], rt)
        full = await page.evaluate("(async () => { const z = await buildFullBackup(); return z.mats === MATS.length && z.blob.size; })()")
        ok('full backup holds every presentation', full and full > 1000, full)

        ok('no page errors', not errs, errs)
        ok('no CSP violations', not csp, csp)
        await b.close()
    print('%d/%d passed' % (sum(RES), len(RES)))
if __name__ == '__main__':
    asyncio.run(main())
