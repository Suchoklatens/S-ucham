"""Generates the PDF fixtures used by t22.py (Polish text, real text layer).

slides.pdf  - 12 landscape slides: title slide, 9 content slides (two share a title with "(cd.)"), closing slide
book.pdf    - ~40 pages "textbook" with a running header/footer and words hyphenated at line ends
law.pdf     - statute with articles (Art. 1 ... Art. 47), art. 46 with the alcohol thresholds
scan.pdf    - image only, no text layer (must be rejected)
"""
import asyncio, os, sys
from playwright.async_api import async_playwright
from PIL import Image, ImageDraw

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fixtures')

SLIDES = [
    ('Reglamentacja działalności gospodarczej', 'Prawo administracyjne – wykład 7<br>dr Jan Kowalski'),
    ('Funkcja policyjna administracji', '<ul><li>ochrona porządku i bezpieczeństwa publicznego</li><li>dobra policyjne: życie, zdrowie, mienie</li><li>policja administracyjna</li></ul>'),
    ('Poziomy reglamentacji', '<ul><li>poziom zerowy – brak reglamentacji</li><li>zgłoszenie: rejestracja albo ewidencja</li><li>przyzwolenie organu</li></ul>'),
    ('Poziomy reglamentacji (cd.)', '<ul><li>rejestracja – kontrola organu</li><li>ewidencja – bez oceny merytorycznej</li></ul>'),
    ('Koncesja, zezwolenie, licencja', '<ul><li>koncesja – działalność o szczególnym znaczeniu</li><li>zezwolenie</li><li>licencja, np. przewóz osób taksówką</li></ul>'),
    ('Wywłaszczenie nieruchomości', '<ul><li>art. 21 ust. 2 Konstytucji</li><li>cel publiczny</li><li>słuszne odszkodowanie</li></ul>'),
    ('Zasada proporcjonalności', '<ul><li>art. 31 ust. 3 Konstytucji</li><li>ograniczenia tylko w ustawie</li><li>konieczność w demokratycznym państwie</li></ul>'),
    ('Stan po użyciu alkoholu', '<ul><li>art. 46 ustawy o wychowaniu w trzeźwości</li><li>od 0,2‰ do 0,5‰ we krwi</li><li>od 0,1 mg do 0,25 mg w 1 dm³ powietrza</li></ul>'),
    ('Stan nietrzeźwości', '<ul><li>powyżej 0,5‰ we krwi</li><li>powyżej 0,25 mg w 1 dm³</li><li>art. 115 § 16 k.k.</li></ul>'),
    ('Reklama i promocja napojów alkoholowych', '<ul><li>zakaz reklamy, wyjątek: piwo</li><li>promocja: publiczna degustacja, rozdawanie rzeczy</li></ul>'),
    ('Ochrona danych osobowych w administracji', '<ul><li>RODO a postępowanie administracyjne</li><li>inspektor ochrony danych</li></ul>'),
    ('Dziękuję za uwagę', 'Pytania?'),
]

BOOK_TOPICS = [
    ('Funkcja policyjna', 'Funkcja policyjna administracji publicznej polega na ochronie porządku publicznego, bezpieczeństwa publicznego i spokoju. Do dóbr policyjnych zalicza się życie, zdrowie, mienie oraz środowisko. Policja administracyjna działa przez nakazy i zakazy skierowane do jednostek. '),
    ('Reglamentacja', 'Reglamentacja oznacza ograniczanie swobody podejmowania działalności przez wymóg uzyskania zgody organu albo dokonania zgłoszenia. Wyróżnia się poziom zerowy, poziom zgłoszenia (rejestracja i ewidencja) oraz poziom przyzwolenia. Przy ewidencji organ nie dokonuje oceny merytorycznej, przy rejestracji sprawdza spełnienie warunków ustawowych. '),
    ('Koncesja', 'Koncesja jest najsilniejszą formą reglamentacji. Udziela się jej na działalność o szczególnym znaczeniu dla bezpieczeństwa państwa lub obywateli. Zezwolenie i licencja są formami słabszymi; licencja dotyczy na przykład krajowego transportu drogowego, w tym przewozu osób taksówką. '),
    ('Wywłaszczenie', 'Wywłaszczenie jest dopuszczalne wyłącznie wtedy, gdy jest dokonywane na cele publiczne i za słusznym odszkodowaniem, co wynika z art. 21 ust. 2 Konstytucji. Wywłaszczenie następuje w drodze decyzji starosty. '),
    ('Proporcjonalność', 'Ograniczenia w zakresie korzystania z konstytucyjnych wolności i praw mogą być ustanawiane tylko w ustawie i tylko wtedy, gdy są konieczne w demokratycznym państwie, zgodnie z art. 31 ust. 3 Konstytucji. Ograniczenia te nie mogą naruszać istoty wolności i praw. '),
]

HYPH = ['reglamen-<br>tacja', 'admini-<br>stracja', 'przyzwo-<br>lenie', 'odszkodo-<br>wanie']

LAW = [
    ('1', '1. Organy administracji rządowej i jednostek samorządu terytorialnego są obowiązane do podejmowania działań zmierzających do ograniczania spożycia napojów alkoholowych.'),
    ('2<sup style="font-size:7px">1</sup>', '1. Gminy realizują zadania własne w zakresie profilaktyki.'),
    ('2', '1. Zadania w zakresie przeciwdziałania alkoholizmowi wykonuje się przez odpowiednie kształtowanie polityki społecznej.'),
    ('13', '1. Zabrania się reklamy i promocji napojów alkoholowych, z wyjątkiem piwa.'),
    ('45', 'Kto wbrew przepisom ustawy prowadzi reklamę napojów alkoholowych, podlega grzywnie od 10 000 do 500 000 zł.'),
    ('46', '1. Napojem alkoholowym w rozumieniu ustawy jest produkt przeznaczony do spożycia zawierający alkohol etylowy w stężeniu przekraczającym 0,5%. 2. Stan po użyciu alkoholu zachodzi, gdy zawartość alkoholu w organizmie wynosi lub prowadzi do stężenia we krwi od 0,2‰ do 0,5‰ alkoholu albo obecności w wydychanym powietrzu od 0,1 mg do 0,25 mg alkoholu w 1 dm³. 3. Stan nietrzeźwości zachodzi, gdy zawartość alkoholu w organizmie wynosi lub prowadzi do stężenia we krwi powyżej 0,5‰ alkoholu albo obecności w wydychanym powietrzu powyżej 0,25 mg alkoholu w 1 dm³.'),
    ('47', '1. Jeżeli zachodzi podejrzenie, że przestępstwo lub wykroczenie zostało popełnione po spożyciu alkoholu, osoba podejrzana może być poddana badaniu.'),
]

async def main():
    os.makedirs(OUT, exist_ok=True)
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        page = await b.new_page()
        # slides
        html = '<style>body{margin:0;font-family:DejaVu Sans,sans-serif}.s{width:100vw;height:100vh;box-sizing:border-box;padding:60px 80px;page-break-after:always}h1{font-size:44px;margin:0 0 30px}li,p{font-size:26px;line-height:1.5}</style>'
        html += ''.join('<div class="s"><h1>%s</h1><div>%s</div></div>' % (t, c) for t, c in SLIDES)
        await page.set_content(html); await page.pdf(path=os.path.join(OUT, 'slides.pdf'), width='1280px', height='720px', print_background=True)
        # book
        paras = []
        for i in range(56):
            t, txt = BOOK_TOPICS[i % len(BOOK_TOPICS)]
            if i % len(BOOK_TOPICS) == 0 and i: paras.append('<h2>Rozdział %d</h2>' % (i // len(BOOK_TOPICS) + 1))
            extra = 'W literaturze podkreśla się, że %s wymaga stałej kontroli sądowej. ' % HYPH[i % len(HYPH)]
            paras.append('<h3>%s</h3><p>%s%s%s</p><p>%s</p>' % (t, txt, extra, txt, txt * 2))
        html = '<style>body{font-family:DejaVu Serif,serif;font-size:13px;line-height:1.55;margin:0}h2{font-size:20px}h3{font-size:15px}</style>' + ''.join(paras)
        await page.set_content(html)
        await page.pdf(path=os.path.join(OUT, 'book.pdf'), format='A5', margin={'top': '60px', 'bottom': '60px', 'left': '50px', 'right': '50px'}, display_header_footer=True,
                       header_template='<div style="font-size:8px;width:100%;text-align:center;font-family:DejaVu Sans">Podręcznik prawa administracyjnego – wydanie 5</div>',
                       footer_template='<div style="font-size:8px;width:100%;text-align:center;font-family:DejaVu Sans"><span class="pageNumber"></span></div>')
        # law
        html = '<style>body{font-family:DejaVu Serif,serif;font-size:12px;line-height:1.5}p{margin:0 0 10px}</style><p><b>USTAWA z dnia 26 października 1982 r. o wychowaniu w trzeźwości i przeciwdziałaniu alkoholizmowi</b></p><p>Uznając życie obywateli w trzeźwości za niezbędny warunek moralnego i materialnego dobra Narodu, stanowi się, co następuje:</p>'
        html += ''.join('<p><b>Art. %s.</b> %s</p>' % (n, t) for n, t in LAW)
        await page.set_content(html); await page.pdf(path=os.path.join(OUT, 'law.pdf'), format='A4')
        await b.close()
    # scan: image only
    im = Image.new('RGB', (1240, 1754), 'white'); d = ImageDraw.Draw(im)
    for i in range(30): d.line([100, 120 + i * 50, 1100, 120 + i * 50], fill=(60, 60, 60), width=6)
    im.save(os.path.join(OUT, 'scan.pdf'), 'PDF', resolution=150)
    print('fixtures in', OUT)

asyncio.run(main())
