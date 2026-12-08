<!-- Robisz własną kopię (fork)? Podmień adres suchoklatens.github.io w tym pliku na adres swojej wersji. Szczegóły w sekcji „Bezpieczeństwo dla użytkowników” → „Najbezpieczniej: własna kopia”. -->
<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/banner-dark.png">
    <img src="docs/banner-light.png" alt="słuch'am – dyktafon AI na wykłady: nagrywa wykład i robi z niego notatki gotowe do nauki, ze źródłami z podręcznika, ustawy i prezentacji" width="100%">
  </picture>
</p>

<p align="center">
  <a href="https://suchoklatens.github.io/S-ucham/"><img src="docs/open-app.svg" alt="Otwórz aplikację" height="44"></a>
</p>

<p align="center">
  <a href="#co-potrafi">Co potrafi</a> ·
  <a href="#pierwsze-uruchomienie">Pierwsze uruchomienie</a> ·
  <a href="#ile-to-kosztuje">Ile to kosztuje</a> ·
  <a href="#jak-to-działa">Jak to działa</a> ·
  <a href="#prywatność">Prywatność</a> ·
  <a href="#bezpieczeństwo-dla-użytkowników">Bezpieczeństwo</a>
</p>

<p align="center">
  <a href="https://suchoklatens.github.io/S-ucham/"><img src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fsuchoklatens.github.io%2FS-ucham%2Fversion.json&query=%24.version&label=wersja&color=5e554a" alt="Aktualna wersja aplikacji"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/licencja-MIT-5e554a" alt="Licencja MIT"></a>
  <img src="https://img.shields.io/badge/serwer-brak-5e554a" alt="Bez serwera">
  <img src="https://img.shields.io/badge/koszt-0_z%C5%82-5e554a" alt="Za darmo">
</p>

**słuch'am** to darmowy dyktafon AI na wykłady, działający w przeglądarce na telefonie i komputerze. Telefon albo laptop leży na ławce, a aplikacja na bieżąco zamienia mowę na tekst i co kilka minut dopisuje uporządkowane notatki. Po zajęciach łączy nagranie z podręcznikiem, ustawą i prezentacją w PDF i pisze z tego notatki do nauki, w których przy każdej definicji widać, skąd pochodzi.

Nie ma tu serwera ani subskrypcji. Aplikacja to jedna strona internetowa, którą można zainstalować jak zwykłą aplikację, a transkrypcję i notatki robi darmowe API Groq na kluczu użytkownika.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screens-1-dark.png">
    <img src="docs/screens-1-light.png" alt="Trzy ekrany aplikacji: ekran startowy z przyciskiem „Zacznij słuchać”, wczytywaniem nagrania z dyktafonu, powtórką na dziś i serią dni; nagrywanie z dużą falą dźwięku i notatkami dopisywanymi na żywo; wykład po zajęciach z paskiem narzędzi i notatką do nauki ze źródłami" width="100%">
  </picture>
</p>

## Co potrafi

**Na wykładzie**
- Transkrypcja na żywo i notatki dopisywane co kilka minut, z pauzą i wznowieniem w tym samym wykładzie.
- Duża fala dźwięku, jak w dyktafonie iPhone'a, od razu pokazuje, czy mikrofon dobrze łapie wykładowcę: przy mowie wysokie paski, w ciszy kropki. Wysokość dopasowuje się do głośności, więc głos z drugiego końca sali też ją wypełnia.
- „Oznacz jako ważne” wrzuca ostatnie ok. 30 sekund do notatek, a „Zdjęcie” dołącza slajd albo tablicę w miejscu, w którym padły.
- Bez zasięgu nic nie ginie: niewysłane fragmenty czekają na urządzeniu i wysyłają się później.
- Pojęcia z prezentacji i podręcznika przedmiotu trafiają do rozpoznawania mowy jako podpowiedź, więc fachowe słowa rzadziej są przekręcane. Prezentację wystarczy dodać przed zajęciami.
- Nagranie z innego dyktafonu (mp3, m4a, wav i inne) wczytuje się przyciskiem „Wczytaj nagranie z dyktafonu”: podajesz przedmiot, a datę i godzinę aplikacja bierze z pliku. Potem traktuje je jak własne nagranie: transkrypcja, notatki, podsumowanie, odsłuch od klikniętego miejsca, przejście z notatek do transkrypcji i „Opracuj do nauki”. Duże pliki dzieli na części poniżej limitu Groq, a wczytywanie przerwane np. dziennym limitem kończy się później jednym przyciskiem. W trybie „Rozmowa” plik idzie do rozpoznawania osób.

**Po wykładzie: notatki do nauki**
- Do przedmiotu dodajesz podręcznik i ustawę w PDF, do wykładu prezentację. Ustawę można też pobrać prosto z ISAP: wpisujesz nazwę, a aplikacja bierze aktualny tekst ujednolicony (albo najnowszy jednolity) i potem sprawdza, czy nie ma nowszego. Aplikacja układa tematy ze slajdów i do każdego dobiera strony podręcznika, artykuły ustawy oraz właściwy kawałek nagrania.
- Poziom pytań do wyboru przy układaniu: **łatwe** (definicje i pojedyncze fakty), **średnie** (komplet przesłanek, porównania instytucji, zasada i wyjątek), **trudne** (kazusy z mylącym szczegółem, pytania łączące kilka przepisów, pułapki) albo **mieszane**. Każdy poziom ma własne reguły, a aplikacja sprawdza pytania przed zapisaniem: zbyt krótkie kazusy, odpowiedzi z przepisami spoza materiału czy kopie przykładu odpadają. Trudne pytania sprawdza jeszcze drugi model jako egzaminator: sam rozwiązuje kazus i odrzuca pytania, na które wystarczy przepisać jedno zdanie, niejednoznaczne albo z błędem. Przy trudnych na odwrocie karty jest „Pułapka” – najczęstsza błędna odpowiedź. Trudne układają się dłużej i zużywają więcej tokenów (na Groq – dziennego limitu); aplikacja pokazuje szacunek przed startem. Na ekranie fiszek filtr poziomów pozwala uczyć się np. samych trudnych.
- Sześć rodzajów fiszek do wyboru w trakcie nauki: fiszka do odwrócenia, prawda/fałsz, wybór jednej z czterech odpowiedzi, wpisywanie odpowiedzi (literówki wybaczane, a własną odpowiedź uznaną za złą można zaliczyć przyciskiem „Miałem rację – zalicz”) łączenie w pary i „Mieszane”, w którym każda karta losuje rodzaj. Dobra odpowiedź liczy się jak „Potrafię”, zła jak „Do powtórki”. Długość odpowiedzi na karcie do wyboru: krótka (reszta po stuknięciu), pełna albo pełna z fragmentem źródła pod spodem. Materiał do nowych rodzajów (krótka odpowiedź, błędne odpowiedzi, zdanie prawdziwe i fałszywe) model przygotowuje raz i zapisuje przy pytaniu.
- Fiszki z wybranych źródeł: przed ułożeniem pytań zaznaczasz, z czego mają powstać – notatki z wybranych wykładów, konkretne prezentacje, podręcznik, ustawa, w dowolnym połączeniu. Przy każdej odpowiedzi jest źródło (slajd, strona, artykuł). Z dużej książki każde kolejne „Nowe pytania” biorą dalsze fragmenty, a razem z notatkami – fragmenty pasujące do wykładu. Nowe pytania dokładają się do istniejących (do 60).
- Kilka prezentacji można wrzucić do przedmiotu naraz, a aplikacja sama dopasuje każdą do właściwego wykładu po tym, co na nim padło. Działa to też w trakcie nagrywania, po kilku minutach wykładu, i dla prezentacji dodanej już po zajęciach. Dołącza tylko wtedy, gdy wybór jest wyraźny. Prezentację dobraną źle można odłączyć i wtedy nie wróci sama do tego wykładu. Zanim wiadomo, która to prezentacja, podpowiedzi słów do rozpoznawania mowy pochodzą ze wszystkich nieprzypiętych prezentacji przedmiotu.
- Same prezentacje, bez nagrania: przycisk „Notatki z prezentacji, bez nagrania” na ekranie głównym przyjmuje kilka PDF-ów naraz. Każda prezentacja trafia do archiwum jako osobny wpis w wybranym przedmiocie, a „Opracuj do nauki” robi z niej notatki: tematy ze slajdów zapisane pełnymi zdaniami, definicje i przesłanki z podręcznika i ustawy przedmiotu, jeśli są, i źródło przy każdym punkcie. Bez nagrania nie ma w nich części „z wykładu”, uwag o egzaminie ani terminów. Z takich notatek, albo prosto ze slajdów, robisz fiszki jak z każdego wykładu. Prezentację, która już leży w materiałach przedmiotu bez wykładu, zamienia we wpis przycisk „Opracuj” przy niej.
- Gotowe notatki z pliku, bez AI: na ekranie przedmiotu „Wczytaj gotowe notatki (bez AI)” przyjmuje plik .md w formacie „Do nauki” albo PDF z notatkami, do którego taki plik jest dołączony jako załącznik (np. notatki napisane przez Claude w czacie). Zwykłego PDF-a bez załącznika aplikacja nie czyta jako notatek, bo zgubiłaby ramki, tabele i odwołania do slajdów. Każda część „# …” trafia do swojej prezentacji – aplikacja dobiera ją po numerze w nazwie („konwersatorium 3”), a potem po słowach – i staje się jej opracowaniem, tak jakby aplikacja napisała je sama: znacznik {P7} albo {slajd 7} zamienia się w przycisk „slajd 7”, który otwiera 7. slajd tej prezentacji, działają fiszki ze źródłami, „Zapytaj”, Word i skrypt. Notatki nie idą do żadnego modelu; aplikacja sprawdza tylko, czy liczby i numery artykułów są na wskazanych slajdach, i oznacza inne jako „do sprawdzenia”. Plik z kilkoma częściami staje się domyślnie jednym wpisem („Jedne notatki”, np. na kolokwium): z nagłówkiem każdej części i źródłami z nazwą prezentacji („konw. 3, slajd 5”); osobne wpisy „do opracowania” tych prezentacji znikają (prezentacje zostają w przedmiocie), tak samo jak PDF z notatkami dodany przez pomyłkę jako prezentacja. „Osobno do prezentacji” zapisuje każdą część we wpisie jej prezentacji. PDF z notatkami wybrany razem z prezentacjami na ekranie głównym aplikacja rozpoznaje i od razu otwiera ten sam panel.
- Prezentacje złożone z obrazów (slajdy wklejone jako zdjęcia) też się nadają: tekst slajdów jest odczytywany raz, przy dodawaniu, przez model Groq z obsługą obrazów. Przed startem aplikacja pokazuje, ile to potrwa i jaką część dziennego darmowego limitu zajmie. Przy dużej prezentacji ostrzega, że odczyt rozłoży się na kilka dni, sama wstrzymuje się na limicie i na czas nagrywania, a potem kończy jednym przyciskiem „Dokończ”. Zwykłe PDF-y z tekstem, nawet bardzo duże, czytane są na urządzeniu i nie zużywają limitów.
- Definicje, przesłanki i liczby pochodzą tylko ze źródeł pisanych, a z wykładu to, co prowadzący podkreślił. Przy każdym punkcie jest źródło: strona, artykuł, slajd albo czas nagrania.
- Liczby, których nie ma w materiałach, są oznaczone „do sprawdzenia”, a rozbieżności między nagraniem a ustawą opisane.
- Stuknięcie w czas przy punkcie przewija do zdania w transkrypcji i odtwarza nagranie od tego miejsca.

**Nauka**
- Czytnik jak w Apple Książkach: przycisk „Czytaj” na wykładzie otwiera notatki („Do nauki” albo „Z zajęć”) na cały ekran, stronami, szeryfową czcionką. Kartka zagina się za palcem, a stuknięcie w prawą albo lewą krawędź przewraca ją do przodu albo do tyłu. Stuknięcie w środek pokazuje paski: zamknij, spis treści z numerami stron, „Aa” (wielkość liter, tło: jak aplikacja, sepia, ciemne) oraz suwak i pole „Strona [4] z 23” – wpisany numer od razu otwiera tę stronę. Długie tabele, ramki i akapity dzielą się między strony, a nagłówek nigdy nie zostaje sam na dole. Czytnik pamięta stronę jak zakładka, także po zamknięciu aplikacji („Czytaj dalej”). Zwykłe notatki na ekranie wykładu przewija się jak dotąd.
- Fiszki do nauki: przy „Nowy zestaw fiszek” wybierasz „Sprawdzające” (pytania o to, co już umiesz) albo „Do nauki”. „Do nauki” dzieli wybrane notatki na krótkie lekcje po kilka pojęć. Karta „Poznaj” tłumaczy pojęcie prostymi słowami, podaje definicję z notatek, hasła do zapamiętania, przykład, „dlaczego tak” i skojarzenie. Po kilku kartach przychodzą łatwe ćwiczenia z podpowiedzią: luka do uzupełnienia i pary. „Rozumiem” idzie dalej, „Nie rozumiem” odkłada kartę na koniec lekcji, gdzie wraca wyjaśniona prościej. Nic nie jest oceniane. Na końcu lekcji „Sprawdź się” robi z niej zestaw fiszek sprawdzających.
- Ramki z definicjami, przesłankami, przykładami i uwagami na egzamin, tabele porównawcze i pytania kontrolne.
- Plik Word z wykładu albo skrypt z całego przedmiotu, ze spisem treści, słownikiem pojęć i listą przepisów.
- Pytania do powtórki z opracowania do nauki, ze źródłem przy każdej odpowiedzi (strona, artykuł, slajd).
- Powtórki układa algorytm FSRS. Na fiszce są dwie odpowiedzi: „Do powtórki” (pytanie wraca raz jeszcze na końcu nauki i następnego dnia) albo „Potrafię” (wraca po kilku dniach, potem coraz rzadziej, zanim zaczniesz je zapominać). Przed kolokwium albo egzaminem z kalendarza każde pytanie wraca najpóźniej dzień wcześniej.
- „Powtórka na dziś” na ekranie głównym: jedna sesja z pytaniami ze wszystkich wykładów i przedmiotów, którym przyszedł termin. „Nowe pytania” dopisują się do tych, które już powtarzasz, bez utraty postępu.
- Zestawy fiszek: każde „Ułóż pytania” albo „Nowy zestaw fiszek” zapisuje się na ekranie „Powtórka” jako osobny zestaw („Zestaw fiszek 2 · 30 pytań”), do którego zawsze można wrócić; pytania sprzed v.67 tworzą „Zestaw fiszek 1”. W zestawie: jego pytania, „Uruchom fiszki” (każde pytanie raz, na końcu wynik i „Powtórz błędne”), „Tylko te, które ostatnio były źle”, statystyki (liczba rozwiązań, ostatni i najlepszy wynik, historia podejść, a przy każdym pytaniu liczba odpowiedzi, odsetek dobrych i ostatnie 10 jako kropki, z sortowaniem „Najsłabsze”), zmiana nazwy, Word i Anki zestawu, usuwanie. „Powtórka” przedmiotu pokazuje też zestawy z jego wykładów. Nowe pytania nie wypychają już starych; limit to 150 pytań na wykład albo przedmiot.
- Pytania do notatek: odpowiedź pochodzi tylko z notatek, a gdy jest opracowanie do nauki – z niego, ze źródłem przy każdym zdaniu.
- Opracowanie do nauki i notatki z zajęć można poprawiać ręcznie; źródła i powiązania z nagraniem zostają.
- Eksport pytań do Anki (plik tekstowy z talią, tagami i źródłami).

**Osiągnięcia**
- Seria dni nauki: dzień liczy się po 10 fiszkach, po zrobieniu wszystkich fiszek na dziś albo po nagraniu wykładu (10+ min). Jeden opuszczony dzień w tygodniu nie przerywa serii. Zaliczone dni widać w kalendarzu miesiąca, a pasek serii jest na ekranie głównym.
- Odznaki z trzema poziomami – brąz, srebro i złoto, każdy z inną ramką – za nagrane wykłady, godziny nagrań, opracowane tematy, opanowane fiszki (także te z przepisów), serię dni i naukę każdym rodzajem fiszek. Po złocie odznaka liczy dalej, ile zrobiłeś ponad limit. Stuknięcie w odznakę pokazuje, co się liczy i jakie są progi.
- Odznaki ukryte: do zdobycia widać tylko „???”.
- Odznaki liczą się z tego, co już jest w aplikacji, więc wcześniejsza nauka też się wlicza, a nowy poziom pokazuje się jako baner u góry ekranu. Postęp jest w kopii archiwum.

**Kalendarz**
- Kolokwia, egzaminy i terminy oddania prac zapowiedziane na zajęciach dopisują się same, z datą liczoną od dnia wykładu.
- Własne wydarzenia dodaje się ręcznie albo wczytuje ze zrzutu ekranu, a każde można dodać do kalendarza w telefonie albo komputerze (plik .ics).

**Wygląd**
- Tryb jasny i ciemny: automatycznie jak w telefonie albo komputerze, albo na stałe – przyciskiem na ekranie głównym lub w ustawieniach.

**Rozmowy**
- Osobny tryb na konsultacje i spotkania: rozpoznaje osoby po głosie (Gladia) i robi notatki z ustaleniami, zadaniami i terminami.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screens-2-dark.png">
    <img src="docs/screens-2-light.png" alt="Trzy ekrany aplikacji: podgląd artykułu ustawy jako źródła punktu notatki; odwrócona fiszka z odpowiedzią, źródłem i przyciskami „Do powtórki” i „Potrafię”; fiszka „Wybór” z zaznaczoną dobrą odpowiedzią" width="100%">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screens-4-dark.png">
    <img src="docs/screens-4-light.png" alt="Trzy ekrany aplikacji: panel „Nowe pytania” z wyborem źródeł i poziomu (łatwe, średnie, trudne, mieszane); lista fiszek z filtrem poziomów i rozwiniętym kazusem; odwrócona trudna fiszka z odpowiedzią, artykułami jako źródłem i blokiem „Pułapka”" width="100%">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screens-3-dark.png">
    <img src="docs/screens-3-light.png" alt="Trzy ekrany aplikacji: formularz wczytywania nagrania z dyktafonu z przedmiotem, datą i godziną; osiągnięcia z serią dni, kalendarzem miesiąca i złotą odznaką; kalendarz z terminami kolokwiów i egzaminów" width="100%">
  </picture>
</p>

## Czego potrzebujesz

| | Do czego | Czy trzeba |
|---|---|---|
| Przeglądarka: Safari na iPhonie albo Chrome lub Edge na komputerze czy Androidzie | uruchomienie aplikacji i nagrywanie z mikrofonu | tak |
| Internet przez cały wykład | wysyłanie dźwięku do transkrypcji i pisanie notatek | tak (przy nagrywaniu w aplikacji) |
| Nagranie z innego dyktafonu (mp3, m4a, wav…) | wczytanie gotowego nagrania zamiast nagrywania w aplikacji | nie |
| Klucz API Groq (darmowy) | transkrypcja, notatki, opracowanie do nauki, pytania, odczyt terminów ze zrzutów | tak |
| Klucz API Claude (płatny za zużycie) | notatki, opracowanie do nauki i pytania pisze Claude Sonnet 5.5 zamiast modelu z Groq; transkrypcja zostaje na Groq | nie |
| Klucz API Gladia (darmowy, 10 h miesięcznie) | rozpoznawanie osób po głosie w trybie „Rozmowa” | nie, tylko do rozmów |
| PDF-y: podręcznik i ustawa z warstwą tekstu, prezentacja także z samych obrazów | notatki do nauki ze źródłami | nie, tylko do „Opracuj do nauki” |

Najlepiej sprawdzona jest na iPhonie w Safari i w Chrome na komputerze. Na Androidzie w Chrome powinna działać tak samo, ale nie była jeszcze testowana na prawdziwym telefonie. Konto ani instalacja czegokolwiek poza samą aplikacją nie są potrzebne.

## Pierwsze uruchomienie

**1. Klucz Groq (wymagany)**
1. Załóż darmowe konto na [console.groq.com](https://console.groq.com) i wejdź w [API Keys](https://console.groq.com/keys) → „Create API Key”.
2. Skopiuj klucz (zaczyna się od `gsk_`). Groq pokazuje go tylko raz.
3. Otwórz [aplikację](https://suchoklatens.github.io/S-ucham/), wejdź w ustawienia (⚙︎), wklej klucz w pole „Klucz” i stuknij „Zapisz i sprawdź”. Adres API i modele zostaw domyślne.

**2. Klucz Claude (opcjonalny, lepsze notatki i pytania)**
1. Załóż konto na [console.anthropic.com](https://console.anthropic.com), doładuj je (płaci się za zużycie) i najlepiej ustaw miesięczny limit wydatków.
2. Utwórz klucz API (zaczyna się od `sk-ant-`) i wklej go w ustawieniach aplikacji w panelu „Claude do notatek i fiszek”, potem „Zapisz i sprawdź”.
3. Od tej chwili notatki, opracowania i fiszki pisze Claude Sonnet 5.5, a transkrypcja dalej idzie przez Groq. Claude dostaje też dużo więcej materiału naraz niż darmowy Groq: całe notatki z wykładu zamiast skrótu, dłuższe fragmenty podręcznika i ustawy przy opracowaniu i fiszkach, więcej transkrypcji do każdego tematu. Gdy klucz przestanie działać albo skończą się środki, aplikacja sama przełącza się na Groq (z materiałem przyciętym do jego limitu) i mówi dlaczego.

**3. Klucz Gladia (opcjonalny, do rozmów)**
1. Załóż darmowe konto na [app.gladia.io](https://app.gladia.io) i skopiuj klucz API z panelu.
2. Wklej go w ustawieniach aplikacji w polu „Klucz Gladia”.

**4. Instalacja jak aplikacja**
- iPhone: w Safari Udostępnij → „Do ekranu początkowego” → Dodaj.
- Android: w Chrome menu ⋮ → „Dodaj do ekranu głównego” albo „Zainstaluj aplikację”.
- Komputer: w Chrome lub Edge ikona instalacji na końcu paska adresu. Można też po prostu używać karty przeglądarki.

**5. Próba.** Zrób najpierw pięciominutowe nagranie i sprawdź notatki.

Aplikacja może też korzystać z innego API zgodnego z OpenAI: adres i nazwy modeli zmienia się w ustawieniach.

## Ile to kosztuje

Nic, dopóki wystarczają dzienne limity darmowego planu Groq:

| Usługa | Model | Limit na dzień |
|---|---|---|
| Transkrypcja | `whisper-large-v3` | 8 godzin nagrania |
| Notatki | `openai/gpt-oss-120b` | 200 tys. tokenów |
| Zapas, gdy limit się skończy | `openai/gpt-oss-20b`, `qwen/qwen3.8-27b` | po 200 tys. tokenów |

Gdy jeden model wyczerpie limit, notatki pisze następny. Z kluczem Claude notatki i pytania pisze Claude Sonnet 5.5, płatny za zużycie (2 USD za milion tokenów wejścia i 10 USD za milion wyjścia): orientacyjnie kilkadziesiąt groszy za wykład z notatkami i opracowaniem; więcej materiału w zapytaniu to lepsze odpowiedzi, ale też trochę wyższy koszt. Claude pracuje z różną starannością zależnie od zadania: notatki na żywo szybko, opracowanie do nauki starannie (w ustawieniach można wybrać „Najstaranniejsze”, ok. 2× droższe), trudne pytania i ich sprawdzanie najstaranniej. Nagrania wczytane z plików zużywają ten sam limit transkrypcji co nagrania z aplikacji. Rozpoznawanie osób w trybie rozmowy korzysta z Gladii, która daje 10 godzin miesięcznie za darmo. Limity ustala Groq i mogą się zmienić; aktualne są w [dokumentacji Groq](https://console.groq.com/docs/rate-limits).

## Jak to działa

Aplikacja nie ma serwera. Wszystko, co da się zrobić na urządzeniu, dzieje się na urządzeniu: nagrywanie, czytanie PDF-ów, wyszukiwanie źródeł, sprawdzanie notatek i tworzenie plików Word. Do AI (Groq) idzie tylko to, czego nie da się zrobić lokalnie: rozpoznanie mowy i pisanie tekstu.

### Na wykładzie

```mermaid
flowchart TD
  subgraph U["Na urządzeniu"]
    M["Mikrofon"] --> S["Fragment<br>22–38 s,<br>cięty w ciszy"]
    S -->|"sama cisza"| X["Pominięty"]
    S --> Q["Kolejka<br>w pamięci"]
    T["Transkrypcja"]
    Z["Notatki<br>z zajęć"]
    K["Kalendarz"]
  end
  subgraph G["Groq"]
    W["Whisper<br>rozpoznaje mowę"]
    N["Model AI<br>pisze notatki"]
  end
  Q -->|"HTTPS"| W
  W --> T
  T -->|"co 5 minut<br>nowy tekst"| N
  N --> Z
  N -->|"zapowiedziane<br>terminy"| K
```

<details>
<summary><b>Krok po kroku</b></summary>

1. Mikrofon nagrywa bez przerwy. Co 22–38 sekund aplikacja odcina fragment w chwili ciszy, żeby nie przeciąć słowa. Fragmenty, w których nic nie słychać, są pomijane i nie zużywają limitu.
2. Każdy fragment najpierw trafia do kolejki w pamięci telefonu, a dopiero potem jest wysyłany do Whispera na Groq. Gdy brakuje internetu albo Groq odmawia, fragment czeka w kolejce i wysyła się później. Z transkrypcji nic nie ginie, nawet jeśli aplikacja zostanie zamknięta.
3. Do Whispera razem z dźwiękiem idą nazwa przedmiotu, ważne pojęcia z przedmiotu i końcówka dotychczasowej transkrypcji. Dzięki temu lepiej rozpoznaje nazwiska i terminy, a zdania na granicy fragmentów się nie rwą.
4. Co 5 minut (do ustawienia od 2 do 5) nowy fragment transkrypcji trafia do modelu, który dopisuje notatki. Model dostaje tylko tekst, który jeszcze nie został opracowany. Gdy skończy się dzienny limit głównego modelu, notatki pisze następny z listy zapasowej.
5. Notatki zawierają znaczniki czasu, które łączą każdy punkt z miejscem w transkrypcji i w nagraniu. Terminy zapowiedziane na zajęciach (kolokwium, oddanie pracy) model oznacza osobno, a aplikacja wpisuje je do kalendarza z datą liczoną od dnia wykładu.
6. Ekran nie gaśnie w trakcie nagrywania, a nagranie w całości zostaje na urządzeniu do odsłuchu.

</details>

### Nagranie z innego dyktafonu

<details>
<summary><b>Krok po kroku</b></summary>

1. Plik zostaje zapisany na urządzeniu w całości, tak jak nagranie z aplikacji, i służy potem do odsłuchu.
2. Plik do 24 MB idzie do Whispera w całości. Większy jest dzielony na urządzeniu: MP3 na granicach ramek, WAV w próbkach, a inne formaty (np. m4a z Dyktafonu iPhone'a) są dekodowane w przeglądarce i wysyłane jako części WAV po 10 minut.
3. Whisper zwraca tekst z czasami, więc każdy wiersz transkrypcji wie, w którym miejscu pliku padł. Stuknięcie odtwarza nagranie od tego miejsca.
4. Gdy Groq każe czekać, aplikacja czeka i ponawia. Przy dziennym limicie albo błędzie zapisuje, ile części jest gotowych, a „Dokończ wczytywanie” rusza od przerwanej, także po ponownym uruchomieniu.
5. Na koniec notatki i podsumowanie powstają tak jak po nagraniu, a terminy zapowiedziane na zajęciach trafiają do kalendarza z datą liczoną od daty nagrania.

</details>

### Notatki z samych prezentacji

<details>
<summary><b>Krok po kroku</b></summary>

1. Na ekranie głównym „Notatki z prezentacji, bez nagrania”: wybierasz jeden albo kilka PDF-ów (do 30 naraz) i przedmiot.
2. Aplikacja czyta tekst slajdów na urządzeniu. Jeśli któraś prezentacja to same obrazy, pyta raz o wszystkie, z szacunkiem czasu i limitu; prezentacje z obrazów są odczytywane po kolei, w tle („Dodaj bez nich” pomija je).
3. Każda prezentacja staje się wpisem w archiwum (oznaczonym „prezentacja”, a do czasu opracowania „do opracowania”) z przypiętymi slajdami. Wpis nie ma transkrypcji ani nagrania.
4. „Opracuj do nauki” na wpisie układa tematy ze slajdów i dobiera do nich podręcznik i ustawę przedmiotu, tak jak przy nagranym wykładzie. Model dostaje osobną instrukcję: slajdy zapisać pełnymi zdaniami, rozwinięcia brać z podręcznika i ustawy, przy rozbieżności slajdu z ustawą podać wersję z ustawy, nic od siebie.
5. Gotowe notatki działają jak każde opracowanie: fiszki ze źródłami, „Zapytaj”, Word i skrypt przedmiotu.

</details>

### Gotowe notatki z pliku

<details>
<summary><b>Format pliku</b></summary>

```
# Konwersatorium 1: tytuł        ← osobna część dla każdej prezentacji
## Temat
- punkt notatki {P4}            ← slajd 4 tej prezentacji ({slajd 4} też działa)
> [!DEF] **pojęcie** – definicja {P5}
> [!PRZ] Przesłanki {P6}
> 1. …
| tabela | … |
{P7, P9}
?? pytanie || odpowiedź {P4}
```

Ramki: DEF, PRZ, EX, SPR, EGZ, WYK. Ten sam tekst może być dołączony do PDF-a z notatkami jako plik `notatki-slucham.md` (np. `pypdf`: `writer.add_attachment('notatki-slucham.md', dane)`) – wtedy wczytuje się sam PDF. Najpierw dodaj prezentacje (PDF) do przedmiotu, potem wczytaj plik. Przed zapisem aplikacja pokazuje, która część trafi do której prezentacji, ostrzega o odwołaniach do slajdów, których prezentacja nie ma, i o zastąpieniu istniejącego opracowania. Z ekranu wpisu („Więcej” → „Wczytaj gotowe notatki”) plik z jedną częścią trafia od razu do jego prezentacji.

</details>

### Opracuj do nauki

```mermaid
flowchart TD
  subgraph U["Na urządzeniu"]
    P["PDF: podręcznik,<br>ustawa, slajdy"] --> J["pdf.js<br>czyta tekst"]
    J --> C["Usunięcie nagłówków,<br>stopek i numerów"]
    C --> F["Fragmenty:<br>strony, artykuły,<br>slajdy"]
    F --> DB[("Pamięć<br>przeglądarki")]
    SL["Slajdy<br>wykładu"] --> TM["Lista<br>tematów"]
    TM --> R["3 najlepsze<br>fragmenty<br>na temat"]
    DB --> R
    TR["Transkrypcja"] --> AL["Pasujący<br>kawałek<br>nagrania"]
    TM --> AL
    V["Sprawdzenie<br>źródeł i liczb"]
    OUT["Notatki<br>do nauki"]
  end
  subgraph G["Groq"]
    AI["Model AI<br>pisze temat"]
  end
  R --> AI
  AL --> AI
  AI --> V
  V --> OUT
```

<details>
<summary><b>Krok po kroku</b></summary>

1. **Import PDF.** pdf.js czyta plik na urządzeniu. Aplikacja usuwa powtarzające się nagłówki, stopki i numery stron, skleja wyrazy przeniesione do następnej linii i zachowuje indeksy górne, żeby art. 2¹ nie zamienił się w art. 21.
2. **Podział na fragmenty.** Podręcznik dzieli się na kawałki po 1200–1800 znaków z numerami stron, ustawa na artykuły, prezentacja na slajdy. W pamięci zostaje tylko tekst, sam plik PDF nie jest przechowywany (wyjątek: prezentacja z obrazów leży w pamięci tylko do końca odczytu, żeby dało się go dokończyć po przerwie). Slajdy bez tekstu są odczytywane przez model z obsługą obrazów, każdy raz; skany książek na razie są odrzucane.
3. **Tematy.** Aplikacja układa tematy z tytułów slajdów: łączy slajdy o tym samym tytule i pomija stronę tytułową, plan i bibliografię. Bez prezentacji tematy powstają z działów notatek z zajęć.
4. **Dobór źródeł.** Do każdego tematu aplikacja wybiera na urządzeniu 3 najlepiej pasujące fragmenty ze wszystkich podręczników i ustaw przedmiotu. Numer artykułu w temacie ma pierwszeństwo przed podobieństwem słów. Do AI trafiają tylko te fragmenty, nie cała książka.
5. **Fragment wykładu.** Aplikacja szuka w transkrypcji miejsca, w którym omawiano dany temat, i dołącza je, żeby notatka zawierała to, co prowadzący podkreślił.
6. **Pisanie.** Model dostaje slajd, fragmenty źródeł i kawałek wykładu, z zasadą: definicje, przesłanki i liczby tylko ze źródeł pisanych. Każdy temat to jedno zapytanie, mieszczące się w limicie tokenów na minutę.
7. **Sprawdzenie.** Na urządzeniu aplikacja przypina do każdego punktu jego źródło (strona, artykuł, slajd, czas nagrania), usuwa odwołania do źródeł, których model nie dostał, i oznacza „do sprawdzenia” liczby, których nie ma w materiałach.
8. **Postęp.** Każdy gotowy temat zapisuje się od razu. Gdy skończy się dzienny limit albo zamkniesz aplikację, opracowanie wznowi się od następnego tematu.

</details>

### Dokąd trafiają dane

| Co | Gdzie |
|---|---|
| Nagranie dźwięku, zdjęcia, pliki PDF, postęp osiągnięć | tylko na urządzeniu |
| Fragmenty dźwięku (co 22–38 s) | Groq, do transkrypcji |
| Plik nagrania z innego dyktafonu | Groq, do transkrypcji, w całości albo w częściach do 24 MB; oryginał zostaje na urządzeniu |
| Tekst transkrypcji i notatek | Groq albo Claude (z kluczem Claude), do notatek, quizu i pytań do notatek |
| Wybrane fragmenty podręcznika, ustawy i slajdów | Groq albo Claude, do opracowania tematu |
| Zrzut ekranu z terminami | Groq, do odczytania dat |
| Nazwa szukanej ustawy | ISAP (api.sejm.gov.pl), bez kluczy i danych o Tobie |
| Całe nagranie rozmowy (tryb „Rozmowa”) | Gladia, do rozpoznania osób; po zakończeniu aplikacja usuwa je z serwerów Gladii |
| Klucze API | tylko do własnego dostawcy, zob. [Klucze API](#klucze-api) |

### Budowa

- Cała aplikacja to kilka plików: `index.html` (wygląd), `app.js` (działanie), `theme.js` (motyw jasny lub ciemny, ustawiany przed narysowaniem strony) i `sw.js` (service worker). Nie ma kroku budowania ani zależności pobieranych z internetu; dwie biblioteki (pdf.js i ts-fsrs) leżą w `vendor/`.
- Service worker trzyma aplikację na urządzeniu, więc otwiera się bez internetu. Nowe wersje pobiera sam, ale nigdy w trakcie nagrywania. Biblioteki z `vendor/` mają osobną pamięć, której aktualizacje aplikacji nie kasują.
- Dane leżą w IndexedDB, czyli bazie wbudowanej w przeglądarkę: wykłady, kolejka fragmentów, nagrania (także wczytane pliki), zdjęcia, materiały i ich fragmenty. Ustawienia, kalendarz i postęp osiągnięć są w pamięci przeglądarki (`localStorage`).
- Pliki Word, skrypty przedmiotu i pliki kalendarza (.ics) powstają w całości na urządzeniu.
- Polityka bezpieczeństwa treści (CSP) pozwala uruchamiać tylko skrypty samej aplikacji i ładować obrazy oraz style tylko z jej plików. Połączenia sieciowe są możliwe tylko szyfrowane (HTTPS), poza lokalnym serwerem na tym samym komputerze.

## Prywatność

- Klucze API zostają w przeglądarce na tym urządzeniu i trafiają tylko do Groq, Claude (Anthropic) i Gladii. Szczegóły w sekcji [Klucze API](#klucze-api).
- Nagrania i notatki są tylko na urządzeniu, na którym nagrywasz. Do Groq trafiają fragmenty dźwięku do transkrypcji i tekst do notatek, a w trybie rozmowy całe nagranie trafia do Gladii.
- Kopię archiwum robi się w ustawieniach. To jeden plik ZIP z notatkami, transkrypcjami, kalendarzem, pytaniami z postępem powtórek, osiągnięciami, zdjęciami i tekstem materiałów (bez nagrań dźwięku). Safari może wyczyścić dane aplikacji, której długo nie otwierasz, więc aplikacja przypomina o kopii co tydzień. Gdy w pamięci urządzenia kończy się miejsce, aplikacja o tym mówi, zamiast po cichu gubić zapis.

## Klucze API

Aplikacja nie ma własnego serwera, więc klucz nie przechodzi przez nic, co należy do autora aplikacji. Poniżej dokładnie, co się z nim dzieje.

**Gdzie jest zapisany**
- W pamięci przeglądarki (`localStorage`), we wpisie `slucham_cfg`, razem z innymi ustawieniami. Pola to `sttKey` (Groq), `claudeKey` (Claude), `gladiaKey` (Gladia) i `llmKey` (tylko gdy notatki pisze inny dostawca niż transkrypcję).
- Zapis następuje po stuknięciu „Zapisz i sprawdź” albo „Zapisz” w ustawieniach.
- Klucz jest zapisany zwykłym tekstem, bez dodatkowego szyfrowania przez aplikację. Chroni go przeglądarka, która oddziela dane jednej strony od innych, oraz blokada urządzenia.
- Pamięć jest przypisana do adresu `https://suchoklatens.github.io` i do jednej przeglądarki na jednym urządzeniu. Aplikacja nie przenosi go na inne urządzenia; na nowym urządzeniu klucz wpisuje się od nowa.
- W ustawieniach pole klucza jest zamaskowane.

**Dokąd jest wysyłany**
- Klucz Groq trafia tylko w nagłówku `Authorization: Bearer …` zapytań pod adres API z ustawień (domyślnie `https://api.groq.com/openai/v1`). Są trzy rodzaje zapytań: transkrypcja (`/audio/transcriptions`), notatki i pozostałe funkcje AI (`/chat/completions`) oraz sprawdzenie klucza (`/models`).
- Klucz Claude trafia tylko w nagłówku `x-api-key` zapytań do `https://api.anthropic.com/v1`: notatki i pozostałe funkcje AI (`/messages`) oraz sprawdzenie klucza (`/models`).
- Klucz Gladii trafia tylko w nagłówku `x-gladia-key` zapytań do `https://api.gladia.io/v2` i tylko w trybie „Rozmowa”.
- Zapytania idą prosto z przeglądarki do dostawcy, szyfrowanym połączeniem (HTTPS). GitHub Pages, z którego ładuje się aplikacja, ich nie widzi.
- Jeśli zmienisz w ustawieniach adres API, klucz pójdzie pod nowy adres. Wpisuj tam tylko adresy dostawców, którym ufasz. Aplikacja przyjmuje tylko adresy `https://` (i `http://localhost` dla lokalnego serwera), więc klucz nigdy nie idzie niezaszyfrowanym połączeniem.
- Klucz nigdy nie trafia do adresu URL, do logów w konsoli ani do komunikatów o błędach. Aplikacja nie ma analityki ani skryptów z cudzych serwerów; czytnik PDF jest w repozytorium.
- Strona ma politykę bezpieczeństwa treści (Content-Security-Policy): przeglądarka uruchamia tylko skrypty z plików aplikacji, a kod wstrzyknięty do strony (np. przez błąd w wyświetlaniu danych) się nie wykona.
- Service worker obsługuje tylko pliki aplikacji z jej własnego adresu. Zapytań do API nie przechwytuje ani nie zapisuje.

**Gdzie klucza nie ma**
- W tym repozytorium i na GitHub Pages.
- W kopii archiwum (plik `.zip` albo mniejszy `.json` z ustawień): zawiera wykłady, przedmioty i kalendarz, a ZIP także zdjęcia i tekst materiałów. Wczytywana kopia jest sprawdzana pole po polu: aplikacja przyjmuje tylko znane pola o właściwym typie, więc cudzy plik nie uruchomi żadnego kodu. Nazwy przedmiotów i identyfikatory z kopii (np. `__proto__`) nie mogą też zmienić wewnętrznych obiektów aplikacji.
- W plikach Word, w skopiowanych i udostępnionych notatkach.

**Jak zmienić albo usunąć klucz**
- Wklej nowy klucz albo wyczyść pole i zapisz ustawienia. Stary klucz zostaje nadpisany w pamięci przeglądarki.
- Wyczyszczenie danych strony w przeglądarce albo usunięcie aplikacji z ekranu początkowego kasuje klucz razem z archiwum, więc najpierw zrób kopię archiwum.
- Klucz, który mógł wyciec, unieważnij u dostawcy: na [console.groq.com/keys](https://console.groq.com/keys), [console.anthropic.com](https://console.anthropic.com) albo w panelu Gladii. Potem utwórz nowy i wklej go w aplikacji.

**Co może zagrozić kluczowi**
- **Kod uruchomiony pod tym samym adresem.** Wpis w `localStorage` może odczytać każdy skrypt działający na `https://suchoklatens.github.io`. Dotyczy to zmienionej wersji samej aplikacji (dlatego konto GitHub autora powinno mieć weryfikację dwuetapową, a prawo zapisu do repo nikt inny) oraz innych stron GitHub Pages z tego samego konta, które dzielą ten adres.
- **Dostęp do odblokowanego urządzenia.** Ktoś może wejść w ustawienia aplikacji albo w narzędzia deweloperskie przeglądarki.
- **Rozszerzenia przeglądarki na komputerze.** Mogą czytać otwierane strony, także tę.

Skutki wycieku są ograniczone. Na darmowym planie Groq bez podpiętej karty nikt nie obciąży Cię kosztami; może najwyżej zużywać Twój dzienny limit, dopóki nie unieważnisz klucza. Na płatnym planie ustaw u dostawcy limit wydatków.

## Bezpieczeństwo dla użytkowników

Jeśli chcesz używać słuch'am u siebie, kilka rzeczy nie jest oczywistych. Ta sekcja opisuje, komu i w czym trzeba zaufać.

**Czego autor nie widzi**
- Aplikacja nie ma serwera ani konta użytkownika. Twój klucz, nagrania, notatki i kalendarz zostają w Twojej przeglądarce na Twoim urządzeniu. Autor nie ma do nich dostępu i niczego nie zbiera.
- Link do aplikacji prowadzi tylko do jej plików. Ktoś, kto otworzy go na swoim urządzeniu, dostaje osobną, pustą kopię i nie widzi Twoich danych, tak jak Ty nie widzisz jego.

**Komu ufasz, korzystając z linku autora**
- Otwierając `https://suchoklatens.github.io/S-ucham/`, uruchamiasz kod z tego repozytorium. Aplikacja sama pobiera nowe wersje, gdy autor je opublikuje.
- Działa to jak każda aplikacja internetowa: zmieniona wersja, opublikowana przez autora albo przez kogoś, kto przejąłby jego konto GitHub, mogłaby odczytać zapisany w przeglądarce klucz. Nie ma tu sklepu ani firmy, które sprawdzają aktualizacje.
- Pod adresem `suchoklatens.github.io` mogą działać też inne strony autora i dzielą one z aplikacją pamięć przeglądarki. Więcej o tym w sekcji [Klucze API](#klucze-api).

**Najbezpieczniej: własna kopia**

Jeśli nie chcesz polegać na aktualizacjach autora, uruchom własną kopię. Wtedy działa tylko kod, który masz u siebie, pod Twoim adresem.
1. Zrób fork repozytorium na swoim koncie GitHub (przycisk „Fork”).
2. W forku wejdź w Settings → Pages, w „Source” wybierz „Deploy from a branch”, gałąź `main`, folder `/ (root)`, i zapisz.
3. Po minucie aplikacja działa pod `https://<twój-login>.github.io/S-ucham/`.
4. Podmień w README wszystkie wystąpienia `suchoklatens.github.io` na adres swojej kopii, a w ustawieniach forka (koło zębate przy „About” → Website) wpisz swój link. Inaczej osoby, które trafią na Twoje repo, przycisk „Otwórz aplikację” zaprowadzi do wersji autora, a nie do Twojej.
5. Jeśli zmieniasz działanie aplikacji, napisz to na początku README, np. „Zmieniona wersja słuch'am”. Wtedy nikt nie pomyli Twojej wersji z oryginałem ani nie będzie zgłaszał autorowi błędów z Twojej kopii. Plik `LICENSE` z nazwiskiem autora musi zostać, tego wymaga licencja MIT.

Nowe wersje nie przyjdą same. Pobierasz je przyciskiem „Sync fork”, kiedy chcesz, i możesz wcześniej zobaczyć, co się zmieniło. Kod łatwo przejrzeć: aplikacja to w zasadzie dwa pliki, `index.html` i `app.js`, bez zależności z internetu, plus pdf.js w oryginalnej wersji Mozilli w `vendor/pdfjs/` i ts-fsrs w oryginalnej wersji w `vendor/ts-fsrs/`.

Zamiast GitHub Pages możesz użyć dowolnego hostingu plików z HTTPS. Na komputerze wystarczy też lokalny serwer, np. `python3 -m http.server`, i adres `http://localhost:8000`. Telefon połączony z takim serwerem przez sieć domową nie dostanie jednak dostępu do mikrofonu, bo przeglądarki pozwalają na to tylko przez HTTPS albo na `localhost`.

**Twoje konta u dostawców AI**
- Klucze Groq i Gladii zakładasz na własne konta i to Ty akceptujesz ich regulaminy.
- [Umowa Groq](https://console.groq.com/docs/legal/services-agreement) zastrzega, że usługi nie są przeznaczone do użytku konsumenckiego, i wymaga ukończonych 18 lat.
- Gladia na darmowym planie [może używać przesłanych nagrań do trenowania swoich modeli](https://gladia.io/security). Po rozpoznaniu osób aplikacja prosi Gladię o usunięcie nagrania i transkrypcji z jej serwerów; do tej chwili obowiązują zasady darmowego planu. Jeśli Gladia nie potwierdzi usunięcia, aplikacja to pokaże. Rozmów z poufnymi treściami lepiej nie nagrywać w trybie „Rozmowa” na darmowym koncie.
- Fragmenty dźwięku i tekst notatek trafiają na serwery tych firm, poza Twoim urządzeniem.

**Nagrywanie innych osób**
- Za nagrywanie odpowiadasz Ty. Sprawdź, czy prowadzący zgadza się na nagrywanie i co mówi o tym regulamin uczelni. W trybie „Rozmowa” uprzedź rozmówców.
- Wykład może być chroniony prawem autorskim, więc nagrań i notatek używaj do własnej nauki, a nie do publikowania.

**Twoje dane i kopia**
- Nie ma chmury, z której dałoby się odzyskać dane. Safari może wyczyścić pamięć strony, której długo nie otwierasz, a usunięcie danych przeglądarki kasuje archiwum. Rób kopię w ustawieniach aplikacji.
- Aplikacja jest udostępniona na licencji MIT, „tak jak jest”, bez gwarancji. Ważne notatki sprawdzaj ze źródłami, bo AI i rozpoznawanie mowy popełniają błędy.

## Ograniczenia na iPhonie

- W aplikacji z ekranu początkowego iPhone wycisza mikrofon po zablokowaniu ekranu. Po odblokowaniu nagrywanie wznawia się samo i zaznacza przerwę, ale tego fragmentu nie ma, dlatego ekranu się nie blokuje; przycisk z księżycem zaciemnia go do czerni.
- W zwykłej karcie Safari nagrywanie zwykle trwa też przy zablokowanym ekranie. Warto to sprawdzić krótką próbą.
- Skany książek i ustaw bez warstwy tekstu nie są obsługiwane (prezentacje złożone z obrazów tak).
- Nagrania m4a większe niż 24 MB (np. długie z Dyktafonu iPhone'a) aplikacja dekoduje w przeglądarce, co przy bardzo długim pliku wymaga dużo pamięci. Jeśli to się nie uda, pomoże zapis jako MP3 albo podział na krótsze części. Pliki wybiera się z aplikacji Pliki.

## Dla programistów

- Bez kroku budowania: wystarczy dowolny serwer plików, np. `python3 -m http.server 8766`.
- Przy każdym wydaniu numer wersji zmienia się w czterech miejscach: `APP_VERSION` w `app.js`, `?v=` przy `app.js` w `index.html`, `VERSION` w `sw.js` i `version.json`.
- W `index.html` nie ma skryptów ani atrybutów `on…=`: polityka CSP by je zablokowała. Nowy kod idzie do `app.js`.
- `tests/run.sh` uruchamia testy przeglądarkowe (Playwright w Pythonie, Chrome w `/usr/bin/google-chrome`); odpowiedzi Groq i Gladii są w nich podstawione. `tests/make_pdfs.py` tworzy testowe PDF-y, a krótkie nagrania do testów wczytywania plików są w `tests/fixtures/` (`rec.mp3`, `rec.m4a`).
- `tests/shots.py` robi obrazki do tego pliku z wymyślonych danych, w jasnym i ciemnym motywie: baner, trzy rzędy ekranów (układ w `docs/src/`) i `docs/social-preview.png` do podglądu linku w ustawieniach repozytorium.
- Czytnik PDF: [pdf.js](https://github.com/mozilla/pdf.js) (Mozilla, Apache 2.0) w `vendor/pdfjs/`. Pliki są identyczne z oficjalnym pakietem `pdfjs-dist` 6.5.438 (`legacy/build` i `cmaps`); sumy kontrolne w `tests/vendor.sha256` sprawdza `tests/run.sh`.
- Powtórki: [ts-fsrs](https://github.com/open-spaced-repetition/ts-fsrs) (Open Spaced Repetition, MIT) w `vendor/ts-fsrs/`, plik `dist/index.umd.js` z pakietu `ts-fsrs` 6.0.1, też w sumach kontrolnych.
- Ustawy: publiczne [API ELI Sejmu](https://api.sejm.gov.pl/eli.html), które pozwala na zapytania z przeglądarki. `tests/t26live.py` sprawdza je na prawdziwym serwerze.

## Licencja

[MIT](LICENSE) © 2026 Damian Bronowicki. Kod można swobodnie używać, zmieniać i rozpowszechniać, także komercyjnie, pod warunkiem zachowania informacji o autorze i treści licencji we wszystkich kopiach. pdf.js w `vendor/pdfjs/` ma własną licencję Apache 2.0, a ts-fsrs w `vendor/ts-fsrs/` licencję MIT.
