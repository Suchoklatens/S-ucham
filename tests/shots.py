# Pictures for the README, made from invented demo data, in the light and the dark theme:
#   docs/banner-light.png, docs/banner-dark.png        banner (rounded card)
#   docs/screens-1-*.png … docs/screens-4-*.png         four rows of three screens, transparent background
#   docs/social-preview.png                              1280x640, for Settings -> Social preview on GitHub
# The single screens go to docs/shots/<theme>/ (not kept in the repository); docs/src/*.html lays them out.
# Run from the repo root with the test server on :8766:  python3 tests/shots.py
# Smaller files when the imagequant package is installed (pip install imagequant).
import asyncio, io, json, datetime as dt, os
from playwright.async_api import async_playwright
import cspwait  # noqa: F401 (wait_for_function under the CSP)

OUT = 'docs/shots'
FONTS = """:root:root{--sans:Inter,-apple-system,system-ui,sans-serif;--serif:"TeX Gyre Pagella","Palatino Linotype",Palatino,serif}"""
TODAY = dt.date.today()
def day(n): return (TODAY + dt.timedelta(days=n)).isoformat()
def ms(d, h, m): return int(dt.datetime(d.year, d.month, d.day, h, m).timestamp() * 1000)

TR = [
  'Dobrze, to tyle o błędzie. Przechodzimy do kolejnej wady oświadczenia woli, czyli podstępu.',
  'Podstęp, artykuł osiemdziesiąty szósty kodeksu cywilnego. Ktoś umyślnie wprowadza nas w błąd albo utwierdza w nim, żebyśmy złożyli oświadczenie.',
  'I tu uwaga, bo to państwo mylą na egzaminie: przy podstępie błąd nie musi być istotny ani dotyczyć treści czynności prawnej.',
  'Przykład: sprzedawca zapewnia, że obraz jest oryginałem, choć wie, że to kopia. Kupujący działa pod wpływem podstępu.',
  'A osoba trzecia? Jej podstęp liczy się jak podstęp strony, jeżeli strona o nim wiedziała i nie zawiadomiła drugiej strony, albo gdy czynność była nieodpłatna.',
  'Termin na uchylenie się jest ten sam co przy błędzie: rok od wykrycia, artykuł osiemdziesiąty ósmy.',
  'Na kolokwium piętnastego grudnia będzie kazus z podstępem, proszę to przećwiczyć.',
]
LIVE_NOTES = ('## Podstęp (art. 86 k.c.)\n> [!DEF] **Podstęp** – umyślne wprowadzenie w błąd albo utwierdzenie w nim, żeby skłonić do złożenia oświadczenia woli\n\n'
  '> [!EGZ] Przy podstępie błąd nie musi być istotny ani dotyczyć treści czynności – często mylone na egzaminie\n\n'
  '> [!EX] Sprzedawca zapewnia, że obraz jest oryginałem, choć wie, że to kopia\n\n- Podstęp osoby trzeciej liczy się, gdy strona o nim wiedziała albo czynność była nieodpłatna')

STUDY = ('## Podstęp\n⟦t:1-5⟧\n'
  '> [!DEF] **Podstęp** – umyślne wprowadzenie w błąd albo utwierdzenie w nim, w celu skłonienia do złożenia oświadczenia woli {@0}\n\n'
  '- **Art. 86 § 1 k.c.** – gdy błąd wywołała druga strona podstępnie, można uchylić się od skutków oświadczenia także wtedy, gdy błąd nie był istotny ani nie dotyczył treści czynności prawnej {@1}\n\n'
  '> [!PRZ] Przesłanki\n> 1. działanie umyślne {@0}\n> 2. wywołanie błędu albo utwierdzenie w nim {@0}\n> 3. błąd wpłynął na złożenie oświadczenia {@0}{@3}\n\n'
  '> [!EX] Sprzedawca zapewnia, że obraz jest oryginałem, choć wie, że to kopia {W}\n\n'
  '> [!WYK] Przy podstępie istotność błędu nie jest wymagana – „to państwo mylą na egzaminie” {W}\n\n'
  '| Cecha | Błąd (art. 84) | Podstęp (art. 86) |\n|---|---|---|\n| Istotność | wymagana | niewymagana |\n| Osoba trzecia | – | gdy strona wiedziała albo czynność nieodpłatna |\n| Termin | rok od wykrycia | rok od wykrycia |\n{@1}{@2}\n\n'
  '?? Czy przy podstępie błąd musi być istotny? || Nie. Art. 86 § 1 k.c. pozwala uchylić się od skutków oświadczenia także przy błędzie nieistotnym.\n'
  '?? Kiedy podstęp osoby trzeciej działa jak podstęp strony? || Gdy strona o nim wiedziała i nie zawiadomiła drugiej strony albo gdy czynność była nieodpłatna (art. 86 § 2 k.c.).')
REFS = [
  {'kind':'book', 'mid':'MB', 'name':'Prawo cywilne – część ogólna', 'label':'s. 214–215', 'x':'Podstęp jest kwalifikowaną postacią błędu. Polega na umyślnym wprowadzeniu w błąd albo utwierdzeniu w nim, w celu skłonienia do złożenia oświadczenia woli określonej treści. Działanie podstępne może polegać także na przemilczeniu okoliczności, o których należało poinformować.'},
  {'kind':'law', 'mid':'MU', 'name':'Kodeks cywilny', 'label':'art. 86', 'x':'Art. 86. § 1. Jeżeli błąd wywołała druga strona podstępnie, uchylenie się od skutków prawnych oświadczenia woli złożonego pod wpływem błędu może nastąpić także wtedy, gdy błąd nie był istotny, jak również wtedy, gdy nie dotyczył treści czynności prawnej.\n§ 2. Podstęp osoby trzeciej jest jednoznaczny z podstępem strony, jeżeli ta o podstępie wiedziała i nie zawiadomiła o nim drugiej strony albo jeżeli czynność prawna była nieodpłatna.'},
  {'kind':'law', 'mid':'MU', 'name':'Kodeks cywilny', 'label':'art. 88', 'x':'Art. 88. § 1. Uchylenie się od skutków prawnych oświadczenia woli, które zostało złożone innej osobie pod wpływem błędu lub groźby, następuje przez oświadczenie tej osobie złożone na piśmie.\n§ 2. Uprawnienie do uchylenia się wygasa: w razie błędu – z upływem roku od jego wykrycia, a w razie groźby – z upływem roku od chwili, kiedy stan obawy ustał.'},
  {'kind':'slides', 'mid':'MP', 'name':'Wady oświadczenia woli', 'label':'slajd 7', 'x':'Podstęp – przesłanki\n• umyślność\n• wywołanie błędu / utwierdzenie w błędzie\n• wpływ na treść oświadczenia'},
]
SUMMARY = 'TEMAT: Wady oświadczenia woli: błąd i podstęp\n## Najważniejsze\n- Podstęp to umyślne wywołanie błędu\n- Istotność błędu nie jest wymagana\n- Podstęp osoby trzeciej – gdy strona wiedziała albo czynność nieodpłatna\n- Rok na uchylenie się od wykrycia błędu'

def lect(i, course, topic, d, h, m, dur, extra=None):
    L = {'id':'L%d' % i, 'course':course, 'topic':topic, 'startedAt':ms(d, h, m), 'endedAt':ms(d, h, m) + dur * 1000, 'durationSec':dur,
         'transcript':[{'t':j * 40, 'text':t} for j, t in enumerate(TR)], 'notes':'⟦t:0-6⟧\n' + LIVE_NOTES, 'summary':SUMMARY.split('\n', 1)[1], 'notedChars':10**9, 'status':'done'}
    if extra: L.update(extra)
    return L

NOW = int(dt.datetime.now().timestamp() * 1000); DAY = 86400000
QUIZ1 = {'at':NOW - 4 * DAY, 'from':'study', 'items':[
  {'q':'Czy przy podstępie błąd musi być istotny?', 'a':'Nie. Art. 86 § 1 k.c. pozwala uchylić się od skutków oświadczenia także wtedy, gdy błąd nie był istotny ani nie dotyczył treści czynności prawnej.', 'r':[['L1', 1]],
   'x':{'k':'nie musi być istotny', 'w':['musi być istotny', 'musi dotyczyć treści czynności', 'musi być wywołany przez stronę'], 't':'Przy podstępie błąd nie musi być istotny.', 'f':'Przy podstępie błąd musi być istotny.'},
   'due':NOW - 3600000, 'f':{'due':NOW - 3600000, 's':1.4, 'd':6.2, 'sd':1, 'r':2, 'l':0, 'ls':0, 'st':2, 'lr':NOW - DAY - 3600000}, 'lv':1, 'ty':'fakt'},
  {'q':'Kiedy podstęp osoby trzeciej działa jak podstęp strony?', 'a':'Gdy strona o nim wiedziała i nie zawiadomiła drugiej strony albo gdy czynność była nieodpłatna.', 'r':[['L1', 1]], 'lv':2, 'ty':'prz'},
  {'q':'Jakie są przesłanki podstępu?', 'a':'Działanie umyślne, wywołanie błędu albo utwierdzenie w nim oraz wpływ błędu na złożenie oświadczenia.', 'r':[['L1', 0], ['L1', 3]], 'lv':2, 'ty':'prz'},
  {'q':'W jakim terminie można uchylić się od skutków oświadczenia?', 'a':'W ciągu roku od wykrycia błędu.', 'r':[['L1', 2]], 'lv':1, 'ty':'fakt'},
  {'q':'Anna kupiła od Marka obraz. Do zakupu przekonał ją Piotr, znajomy Marka, który zapewniał, że to oryginał, choć wiedział, że to kopia. Marek słyszał te zapewnienia i nie zaprzeczył. Po 14 miesiącach od zakupu Anna dowiedziała się od rzeczoznawcy, że obraz jest kopią, i miesiąc później wysłała Markowi pismo o uchyleniu się od skutków umowy. Czy uchyliła się skutecznie?',
   'a':'Tak. Podstęp osoby trzeciej jest jednoznaczny z podstępem strony, bo Marek o nim wiedział i nie zawiadomił Anny (art. 86 § 2). Roczny termin biegnie od wykrycia błędu, a nie od zawarcia umowy (art. 88 § 2), więc pismo wysłane miesiąc po opinii rzeczoznawcy jest w terminie, a forma pisemna jest zachowana.',
   'r':[['L1', 1], ['L1', 2]], 'lv':3, 'ty':'kaz', 'x':{'k':'tak, skutecznie', 'w':['nie, termin minął rok po zakupie', 'nie, podstęp Piotra nie obciąża Marka', 'tak, ale tylko gdy błąd był istotny'], 't':'Anna uchyliła się skutecznie.', 'f':'Anna nie mogła się uchylić, bo od zakupu minął ponad rok.'}, 'b':'Liczenie roku od dnia zakupu albo uznanie, że podstęp Piotra nie obciąża Marka, bo to nie on wprowadził Annę w błąd.'},
  {'q':'Czy kupujący może uchylić się od skutków odpłatnej umowy z powodu nieistotnego błędu, który podstępnie wywołała osoba trzecia bez wiedzy sprzedawcy?',
   'a':'Nie. Podstęp osoby trzeciej obciąża stronę tylko wtedy, gdy ta o nim wiedziała i nie zawiadomiła drugiej strony albo gdy czynność była nieodpłatna (art. 86 § 2). Zostaje więc zwykły błąd, a ten musi być istotny.',
   'r':[['L1', 1]], 'lv':3, 'ty':'pul', 'x':{'k':'nie', 'w':['tak, zawsze', 'tak, gdy był podstęp', 'tylko w ciągu roku'], 't':'Bez wiedzy strony podstęp osoby trzeciej przy umowie odpłatnej jej nie obciąża.', 'f':'Każdy podstęp zwalnia z wymogu istotności błędu.'}, 'b':'Uznanie, że każdy podstęp zwalnia z wymogu istotności błędu – dotyczy to tylko podstępu strony albo przypisanego jej podstępu osoby trzeciej.'},
], 'lv':'mix'}
QUIZ5 = {'at':NOW - 9 * DAY, 'from':'notes', 'items':[
  {'q':'Czym różni się forma pisemna od dokumentowej?', 'a':'Forma pisemna wymaga własnoręcznego podpisu, dokumentowa tylko oświadczenia w postaci dokumentu.'},
  {'q':'Jaki jest skutek niezachowania formy ad probationem?', 'a':'Ograniczenia dowodowe, a nie nieważność czynności.'},
  {'q':'Kiedy forma aktu notarialnego jest wymagana?', 'a':'Między innymi przy przeniesieniu własności nieruchomości.', 'due':NOW + 6 * DAY, 'box':3},
]}
LECTS = [
  lect(1, 'Prawo cywilne', 'Wady oświadczenia woli: błąd i podstęp', TODAY, 9, 50, 5320,
       {'study':{'v':1, 'state':'done', 'topics':[{'title':'Podstęp', 'slides':[7], 'win':{'a':1, 'b':5}, 'ck':[], 'done':True, 'md':STUDY}], 'refs':REFS, 'startedAt':0}, 'quiz':QUIZ1}),
  lect(2, 'Prawo administracyjne', 'Decyzja administracyjna i jej elementy', TODAY - dt.timedelta(days=1), 11, 30, 5410),
  lect(3, 'Legal English', 'Contract formation: offer and acceptance', TODAY - dt.timedelta(days=2), 8, 0, 4870),
  lect(4, 'Prawo pracy', 'Rozwiązanie umowy o pracę bez wypowiedzenia', TODAY - dt.timedelta(days=6), 13, 15, 5180),
  lect(5, 'Prawo cywilne', 'Czynności prawne i ich forma', TODAY - dt.timedelta(days=7), 9, 50, 5290, {'quiz':QUIZ5}),
]
EVENTS = [
  {'id':'e1', 'date':day(4), 'time':'', 'text':'Oddanie eseju: contract law', 'course':'Legal English', 'src':'manual', 'created':1},
  {'id':'e2', 'date':day(12), 'time':'10:00', 'text':'Kolokwium – wady oświadczenia woli', 'course':'Prawo cywilne', 'src':'auto', 'lid':'L1'},
  {'id':'e3', 'date':day(15), 'time':'12:30', 'text':'Konsultacje w sprawie pracy semestralnej', 'course':'Prawo administracyjne', 'src':'manual', 'created':1},
  {'id':'e4', 'date':day(19), 'time':'9:00', 'text':'Egzamin z prawa pracy', 'course':'Prawo pracy', 'src':'manual', 'created':1},
]
MATS = [
  {'id':'MB', 'kind':'book', 'course':'Prawo cywilne', 'lid':'', 'name':'Prawo cywilne – część ogólna', 'pages':612, 'chars':1480000, 'chunks':980, 'added':1},
  {'id':'MU', 'kind':'law', 'course':'Prawo cywilne', 'lid':'', 'name':'Kodeks cywilny', 'pages':402, 'chars':910000, 'chunks':1210, 'arts':1088, 'added':2},
  {'id':'MP', 'kind':'slides', 'course':'Prawo cywilne', 'lid':'L1', 'name':'Wady oświadczenia woli', 'pages':24, 'chars':9100, 'chunks':24, 'added':3},
]
ACH_DAYS = {(TODAY - dt.timedelta(days=i)).isoformat(): {'n': 12 + (i * 7) % 19} for i in range(0, 41) if i not in (9, 23)}
CFG = {'sttKey':'demo', 'lastCourse':'Prawo cywilne', 'events':EVENTS, 'lastBackupAt':int(dt.datetime.now().timestamp() * 1000),
       'ach':{'days':ACH_DAYS, 'ev':{'pp5':1, 'modes':{'flip':40, 'tf':14, 'mc':11, 'type':8, 'match':6}}},
       'courses':{c:{} for c in ['Prawo cywilne', 'Prawo administracyjne', 'Legal English', 'Prawo pracy']}}

IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
BASE = 'http://localhost:8766/'

async def screens(b, theme):
    """The single screens of one theme -> docs/shots/<theme>/*.png"""
    out = OUT + '/' + theme; os.makedirs(out, exist_ok=True)
    ctx = await b.new_context(viewport={'width':390, 'height':844}, device_scale_factor=3, service_workers='block', color_scheme=theme, user_agent=IPHONE)
    await ctx.add_init_script("document.addEventListener('DOMContentLoaded',()=>{const s=document.createElement('style');s.textContent=%s;document.head.appendChild(s)})" % json.dumps(FONTS))
    page = await ctx.new_page(); n = {'s':0}; errs = []
    page.on('pageerror', lambda e: errs.append(str(e)))
    async def h(route):
        u = route.request.url
        if 'transcriptions' in u:
            i = n['s']; n['s'] += 1; return await route.fulfill(json={'text':TR[i % len(TR)]})
        sm = json.loads(route.request.post_data)['messages'][0]['content']
        await route.fulfill(json={'choices':[{'message':{'content':SUMMARY if 'TEMAT:' in sm else LIVE_NOTES}}]})
    await page.route('https://api.groq.com/**', h)
    await page.goto(BASE + 'index.html')
    await page.evaluate("cfg => { localStorage.clear(); localStorage.setItem('slucham_cfg', JSON.stringify(cfg)); localStorage.setItem('slucham_debug', JSON.stringify({minSeg:2,maxSeg:3,notesEverySec:7,noSkip:true,tpm:100000})); }", CFG)
    await page.reload(); await page.wait_for_function('!!DB.db')  # the app opens its storage after the page has loaded
    await page.evaluate("async ([ls, ms]) => { for (const l of ls) await DB.put(l); for (const m of ms) await DB.putIn('materials', m); }", [LECTS, MATS])
    await page.reload(); await page.wait_for_function('!!DB.db && LECT.length > 0'); await page.wait_for_timeout(600)
    async def quiet():   # the summary banner of the first start is not part of the pictures
        await page.wait_for_timeout(900); await page.evaluate("ACH_Q.length = 0; const b = document.querySelector('#achpops'); if (b) b.remove();")
    await quiet()
    async def shot(name): await page.wait_for_timeout(700); await page.screenshot(path=out + '/' + name + '.png')

    # home: subject typed in, review of the day, upcoming dates
    await page.fill('#course', 'Prawo cywilne'); await page.evaluate("document.activeElement.blur()"); await shot('home')
    # lecture: the tools and the start of the study notes
    await page.evaluate("go('lecture','L1')"); await shot('lecture')
    # the study notes, and a source opened from them
    await page.evaluate("document.querySelector('.study-tabs').scrollIntoView({block:'start'}); window.scrollBy(0,-12)"); await shot('study')
    await page.click('.src-chip.k-law'); await shot('source'); await page.click('[data-act=srcclose]')
    # review of the day: the flashcard turned over, with its source and the two answers
    await page.evaluate("go('home')"); await page.click('.review-btn'); await page.wait_for_selector('.fc-front .fc-text')
    await page.wait_for_timeout(450); await shot('review-front')
    await page.click('[data-act=flip]'); await page.wait_for_timeout(300); await shot('review-turning')
    await page.wait_for_selector('.fc-grade.on'); await page.wait_for_timeout(700); await shot('review')
    await page.evaluate("confetti(document.querySelector('[data-g=\"3\"]'))"); await page.wait_for_timeout(450); await shot('review-confetti')
    await page.wait_for_timeout(2300)
    # a kind of flashcard: pick the answer, answered
    await page.evaluate("CFG.studyMode = 'mc'; saveCfg(); STUDY.view = STUDY.ans = null; render()"); await page.wait_for_selector('.sx-list')
    await page.evaluate("(() => { const r = curRef(), v = viewFor(r); const j = v.order.indexOf(0); document.querySelector('.sx-list [data-v=\"' + j + '\"]').click(); })()")
    await page.wait_for_timeout(300); await shot('modes')
    await page.evaluate("CFG.studyMode = 'flip'; saveCfg(); STUDY.view = STUDY.ans = null")
    # levels: the flashcards of a lecture with the level filter and the case opened
    A = "{kind:'lecture', id:'L1'}"
    await page.evaluate("STUDY.on = false; go('quiz', %s)" % A); await page.wait_for_selector('.lv-filter')
    await page.evaluate("(() => { const d = [...document.querySelectorAll('.qcard')].find(x => x.textContent.includes('Anna')); if (d) d.open = true; document.querySelector('.lv-filter').scrollIntoView({block:'start'}); window.scrollBy(0, -34); })()")
    await shot('quizlist')
    # a hard question turned over: the answer, its sources and the trap
    await page.evaluate("QFILTER[qKey(%s)] = 3; STUDY.on = true; STUDY.view = STUDY.ans = null; render()" % A); await page.wait_for_selector('.fc-front .fc-text')
    if not await page.evaluate("document.querySelector('.fc').classList.contains('flipped')"): await page.click('[data-act=flip]')
    await page.wait_for_selector('.fc.flipped'); await page.wait_for_selector('.fc-grade.on'); await page.wait_for_timeout(500)
    await page.evaluate("window.scrollTo(0, 0); const c = document.querySelector('.fc-wrap'); if (c) { c.scrollIntoView({block:'start'}); window.scrollBy(0, -40); }")
    await shot('hard')
    # the new-questions panel: the sources and the level
    await page.evaluate("delete QFILTER[qKey(%s)]; STUDY.on = false; STUDY.view = STUDY.ans = null; QPICK_OPEN[qKey(%s)] = true; QPICK_LV[qKey(%s)] = 3; render()" % (A, A, A)); await page.wait_for_selector('#qpick')
    await page.evaluate("(() => { const f = document.querySelector('#qpick .qp-foot') || document.querySelector('#qpick'); f.scrollIntoView({block:'end'}); window.scrollBy(0, 24); })()")
    await shot('levels')
    await page.evaluate("delete QPICK_OPEN[qKey(%s)]; delete QPICK_LV[qKey(%s)]" % (A, A))
    # achievements: the streak and the badges
    await page.evaluate("go('ach')"); await quiet(); await shot('achievements')
    # a recording from another device: the form
    await page.evaluate("go('home')"); await page.wait_for_timeout(300)
    await page.evaluate("(() => { const g = new Date(); g.setHours(9, 50, 0, 0); g.setDate(g.getDate() - 2); AUD = {file:new File([new Uint8Array(16)], 'Dyktafon 2026-12-04 prawo pracy.m4a', {type:'audio/mp4'}), name:'Dyktafon 2026-12-04 prawo pracy.m4a', size:44.6 * 1048576, dur:5280, guess:+g, date:ymd(g), time:'09:50', course:'Prawo pracy'}; render(); })()")
    await page.evaluate("document.querySelector('#audpanel').scrollIntoView({block:'start'}); window.scrollBy(0, -70)"); await shot('import')
    await page.evaluate("AUD = null")
    # calendar
    await page.evaluate("go('cal')"); await shot('calendar')
    # live recording (last: it adds a lecture)
    await page.evaluate("go('home')"); await page.fill('#course', 'Prawo cywilne'); await page.click('[data-act=start]'); await page.wait_for_selector('#timer')
    await page.evaluate("""(() => { clearInterval(R.rec.timer); let t = 0; R.rec.timer = setInterval(() => { t++; R.rec.rotate && t % 25 === 0 && R.rec.rotate(false);
      const word = Math.sin(t / 2.3) > -0.2, pause = (t % 37) > 31; pushLevel(pause ? 0.0015 + Math.random() * 0.001 : word ? 0.006 + Math.random() * 0.03 : 0.002 + Math.random() * 0.004); }, 100); })()""")
    await page.wait_for_function("document.querySelector('#app').innerText.includes('Podstęp')", timeout=40000)
    await page.wait_for_timeout(2500); await page.screenshot(path=out + '/recording.png')
    await page.evaluate("stopRecording()"); await page.wait_for_function('!R', timeout=30000)
    if errs: print(theme, 'page errors:', errs)
    await ctx.close()

def save_png(data, path, colours=256):
    """Writes the PNG with a 256-colour palette when imagequant is there (about a third of the size, no visible change)."""
    try:
        import imagequant; from PIL import Image
        imagequant.quantize_pil_image(Image.open(io.BytesIO(data)).convert('RGBA'), dithering_level=1.0, max_colors=colours).save(path, optimize=True)
    except ImportError:
        open(path, 'wb').write(data)

async def layouts(b):
    jobs = [('banner.html?theme=%s' % t, 'docs/banner-%s.png' % t, 1280, 640, True) for t in ('light', 'dark')]
    jobs += [('screens.html?theme=%s&row=%d' % (t, r), 'docs/screens-%d-%s.png' % (r, t), 1200, 0, True) for t in ('light', 'dark') for r in (1, 2, 3, 4)]
    jobs += [('banner.html?theme=light&social=1', 'docs/social-preview.png', 1280, 640, False)]
    for url, path, w, hgt, clear in jobs:
        c = await b.new_context(viewport={'width':w, 'height':hgt or 900}, device_scale_factor=2)
        pg = await c.new_page(); await pg.goto(BASE + 'docs/src/' + url); await pg.wait_for_timeout(700)
        save_png(await pg.screenshot(full_page=not hgt, omit_background=clear), path); await c.close()
        print(path, os.path.getsize(path) // 1024, 'kB')

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--no-sandbox'])
        for theme in ('light', 'dark'): await screens(b, theme)
        await layouts(b)
        await b.close()

asyncio.run(main())
