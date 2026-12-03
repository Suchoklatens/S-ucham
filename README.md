<p align="center">
  <img src="docs/banner.png" alt="słuch'am – dyktafon AI na wykłady: nagrywa wykład i robi z niego notatki gotowe do nauki, ze źródłami z podręcznika, ustawy i prezentacji" width="100%">
</p>

<p align="center">
  <a href="https://suchoklatens.github.io/S-ucham/"><b>Otwórz aplikację</b></a> ·
  <a href="#czego-potrzebujesz">Czego potrzebujesz</a> ·
  <a href="#co-potrafi">Co potrafi</a> ·
  <a href="#ile-to-kosztuje">Ile to kosztuje</a>
</p>

**słuch'am** to darmowy dyktafon AI na wykłady, działający w przeglądarce na telefonie i komputerze. Telefon albo laptop leży na ławce, a aplikacja na bieżąco zamienia mowę na tekst i co kilka minut dopisuje uporządkowane notatki. Po zajęciach łączy nagranie z podręcznikiem, ustawą i prezentacją w PDF i pisze z tego notatki do nauki, w których przy każdej definicji widać, skąd pochodzi.

Nie ma tu serwera ani subskrypcji. Aplikacja to jedna strona internetowa, którą można zainstalować jak zwykłą aplikację, a transkrypcję i notatki robi darmowe API Groq na kluczu użytkownika.

<p align="center">
  <img src="docs/screens.png" alt="Cztery ekrany aplikacji: nagrywanie z notatkami na żywo, notatka do nauki ze źródłami przy każdym punkcie, podgląd artykułu ustawy i kalendarz terminów" width="100%">
</p>

## Co potrafi

**Na wykładzie**
- Transkrypcja na żywo i notatki dopisywane co kilka minut, z pauzą i wznowieniem w tym samym wykładzie.
- „Oznacz jako ważne” wrzuca ostatnie ok. 30 sekund do notatek, a „Zdjęcie” dołącza slajd albo tablicę w miejscu, w którym padły.
- Bez zasięgu nic nie ginie: niewysłane fragmenty czekają na urządzeniu i wysyłają się później.

**Po wykładzie: notatki do nauki**
- Do przedmiotu dodajesz podręcznik i ustawę w PDF, do wykładu prezentację. Aplikacja układa tematy ze slajdów i do każdego dobiera strony podręcznika, artykuły ustawy oraz właściwy kawałek nagrania.
- Definicje, przesłanki i liczby pochodzą tylko ze źródeł pisanych, a z wykładu to, co prowadzący podkreślił. Przy każdym punkcie jest źródło: strona, artykuł, slajd albo czas nagrania.
- Liczby, których nie ma w materiałach, są oznaczone „do sprawdzenia”, a rozbieżności między nagraniem a ustawą opisane.
- Stuknięcie w czas przy punkcie przewija do zdania w transkrypcji i odtwarza nagranie od tego miejsca.

**Nauka**
- Ramki z definicjami, przesłankami, przykładami i uwagami na egzamin, tabele porównawcze i pytania kontrolne.
- Plik Word z wykładu albo skrypt z całego przedmiotu, ze spisem treści, słownikiem pojęć i listą przepisów.
- Fiszki z powtarzaniem (1, 3, 7, 14 i 30 dni) oraz pytania do notatek, na które odpowiedź pochodzi tylko z notatek.

**Kalendarz**
- Kolokwia, egzaminy i terminy oddania prac zapowiedziane na zajęciach dopisują się same, z datą liczoną od dnia wykładu.
- Własne wydarzenia dodaje się ręcznie albo wczytuje ze zrzutu ekranu, a każde można dodać do kalendarza w telefonie albo komputerze (plik .ics).

**Rozmowy**
- Osobny tryb na konsultacje i spotkania: rozpoznaje osoby po głosie (Gladia) i robi notatki z ustaleniami, zadaniami i terminami.

## Jak to działa

```mermaid
flowchart TD
  A["Mikrofon telefonu lub laptopa"] -->|fragmenty co ok. 30 s| B["Whisper na Groq"]
  B --> C["Transkrypcja"]
  C -->|co kilka minut| D["Notatki z zajęć"]
  P["PDF: podręcznik, ustawa, slajdy"] --> E["Tekst z PDF-ów na urządzeniu"]
  C --> F["Opracuj do nauki"]
  E --> F
  F --> G["Notatki do nauki ze źródłami"]
  G --> H["Word, skrypt, fiszki"]
```

- Cała aplikacja to `index.html` i `sw.js`. Service worker trzyma ją na urządzeniu, więc otwiera się bez internetu i sama pobiera nowe wersje (nigdy w trakcie nagrywania).
- Wykłady, nagrania i tekst z PDF-ów leżą w pamięci przeglądarki (IndexedDB). Same pliki PDF nie są przechowywane, tylko wyciągnięty z nich tekst.
- PDF-y czyta pdf.js bezpośrednio na urządzeniu. Do AI trafiają tylko fragmenty potrzebne do danego tematu.

## Ile to kosztuje

Nic, dopóki wystarczają dzienne limity darmowego planu Groq:

| Usługa | Model | Limit na dzień |
|---|---|---|
| Transkrypcja | `whisper-large-v3` | 8 godzin nagrania |
| Notatki | `openai/gpt-oss-120b` | 200 tys. tokenów |
| Zapas, gdy limit się skończy | `openai/gpt-oss-20b`, `qwen/qwen3.8-27b` | po 200 tys. tokenów |

Gdy jeden model wyczerpie limit, notatki pisze następny. Rozpoznawanie osób w trybie rozmowy korzysta z Gladii, która daje 10 godzin miesięcznie za darmo. Limity ustala Groq i mogą się zmienić; aktualne są w [dokumentacji Groq](https://console.groq.com/docs/rate-limits).

## Czego potrzebujesz

| | Do czego | Czy trzeba |
|---|---|---|
| Przeglądarka: Safari na iPhonie albo Chrome lub Edge na komputerze czy Androidzie | uruchomienie aplikacji i nagrywanie z mikrofonu | tak |
| Internet przez cały wykład | wysyłanie dźwięku do transkrypcji i pisanie notatek | tak |
| Klucz API Groq (darmowy) | transkrypcja, notatki, opracowanie do nauki, pytania, odczyt terminów ze zrzutów | tak |
| Klucz API Gladia (darmowy, 10 h miesięcznie) | rozpoznawanie osób po głosie w trybie „Rozmowa” | nie, tylko do rozmów |
| PDF-y z warstwą tekstu: podręcznik, ustawa, prezentacja | notatki do nauki ze źródłami | nie, tylko do „Opracuj do nauki” |

Najlepiej sprawdzona jest na iPhonie w Safari i w Chrome na komputerze. Na Androidzie w Chrome powinna działać tak samo, ale nie była jeszcze testowana na prawdziwym telefonie. Konto ani instalacja czegokolwiek poza samą aplikacją nie są potrzebne.

## Pierwsze uruchomienie

**1. Klucz Groq (wymagany)**
1. Załóż darmowe konto na [console.groq.com](https://console.groq.com) i wejdź w [API Keys](https://console.groq.com/keys) → „Create API Key”.
2. Skopiuj klucz (zaczyna się od `gsk_`). Groq pokazuje go tylko raz.
3. Otwórz [aplikację](https://suchoklatens.github.io/S-ucham/), wejdź w ustawienia (⚙︎), wklej klucz w pole „Klucz” i stuknij „Zapisz i sprawdź”. Adres API i modele zostaw domyślne.

**2. Klucz Gladia (opcjonalny, do rozmów)**
1. Załóż darmowe konto na [app.gladia.io](https://app.gladia.io) i skopiuj klucz API z panelu.
2. Wklej go w ustawieniach aplikacji w polu „Klucz Gladia”.

**3. Instalacja jak aplikacja**
- iPhone: w Safari Udostępnij → „Do ekranu początkowego” → Dodaj.
- Android: w Chrome menu ⋮ → „Dodaj do ekranu głównego” albo „Zainstaluj aplikację”.
- Komputer: w Chrome lub Edge ikona instalacji na końcu paska adresu. Można też po prostu używać karty przeglądarki.

**4. Próba.** Zrób najpierw pięciominutowe nagranie i sprawdź notatki.

Aplikacja może też korzystać z innego API zgodnego z OpenAI: adres i nazwy modeli zmienia się w ustawieniach.

## Prywatność

- Klucze API wpisuje się w ustawieniach. Zostają w przeglądarce na tym urządzeniu i nie trafiają do tego repozytorium ani nigdzie indziej poza Groq i Gladią.
- Nagrania i notatki są tylko na urządzeniu, na którym nagrywasz. Do Groq trafiają fragmenty dźwięku do transkrypcji i tekst do notatek, a w trybie rozmowy całe nagranie trafia do Gladii.
- Kopię archiwum robi się w ustawieniach. Safari może wyczyścić dane aplikacji, której długo nie otwierasz, więc aplikacja przypomina o kopii co tydzień.

## Ograniczenia na iPhonie

- W aplikacji z ekranu początkowego iPhone wycisza mikrofon po zablokowaniu ekranu. Po odblokowaniu nagrywanie wznawia się samo i zaznacza przerwę, ale tego fragmentu nie ma, dlatego ekranu się nie blokuje; przycisk z księżycem zaciemnia go do czerni.
- W zwykłej karcie Safari nagrywanie zwykle trwa też przy zablokowanym ekranie. Warto to sprawdzić krótką próbą.
- Skany PDF bez warstwy tekstu nie są obsługiwane.

## Dla programistów

- Bez kroku budowania: wystarczy dowolny serwer plików, np. `python3 -m http.server 8766`.
- `tests/run.sh` uruchamia testy przeglądarkowe (Playwright w Pythonie, Chrome w `/usr/bin/google-chrome`); odpowiedzi Groq i Gladii są w nich podstawione. `tests/make_pdfs.py` tworzy testowe PDF-y.
- `tests/shots.py` robi zrzuty do tego pliku z wymyślonych danych, a z `docs/src/` powstają `docs/banner.png` i `docs/screens.png`.
- Czytnik PDF: [pdf.js](https://github.com/mozilla/pdf.js) (Mozilla, Apache 2.0) w `vendor/pdfjs/`.

## Licencja

[MIT](LICENSE) © 2026 Damian Bronowicki. Kod można swobodnie używać, zmieniać i rozpowszechniać, także komercyjnie, pod warunkiem zachowania informacji o autorze i treści licencji we wszystkich kopiach. pdf.js w `vendor/pdfjs/` ma własną licencję Apache 2.0.
