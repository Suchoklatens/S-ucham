# słuch'am

Dyktafon AI na wykłady, działający w przeglądarce na iPhonie. Po kliknięciu „Zacznij słuchać” aplikacja wysyła dźwięk kawałkami do transkrypcji, co kilka minut dopisuje uporządkowane notatki, a po zakończeniu zapisuje wykład w archiwum z podsumowaniem. Notatki można pobrać jako plik Word, udostępnić albo skopiować.

## Jak to działa

- Jeden plik `index.html`, bez serwera. `sw.js` zapisuje pliki aplikacji w telefonie, więc otwiera się ona także bez internetu i sama pobiera nowe wersje (nigdy w trakcie nagrywania).
- Transkrypcja i notatki przez API zgodne z OpenAI. Domyślnie Groq: `whisper-large-v3` i `openai/gpt-oss-120b`.
- Klucz API wpisuje się w ustawieniach aplikacji. Zostaje tylko w przeglądarce na telefonie i nie trafia do tego repozytorium.
- Archiwum wykładów leży w pamięci przeglądarki (IndexedDB). Ważne notatki warto pobierać od razu, a w ustawieniach co jakiś czas robić kopię archiwum.

## Funkcje

- Pauza i wznowienie nagrania w tym samym wykładzie.
- Przycisk „Oznacz jako ważne”: ostatnie ok. 30 sekund trafia do notatek jako punkt **Ważne:**.
- Niewysłane fragmenty nagrania są zapisywane w telefonie i wysyłane po ponownym otwarciu aplikacji (brak sieci, zamknięta karta).
- Trzy modele notatek na darmowym planie Groq: po wyczerpaniu dziennego limitu jednego notatki pisze następny.
- Ręczna edycja tematu, podsumowania i notatek.
- Wyszukiwarka w całym archiwum i filtr po przedmiocie.
- Pytania do powtórki z jednego wykładu albo z całego przedmiotu, z eksportem do Word.
- Przypomnienie o kopii archiwum po tygodniu.
- Odsłuch: nagranie zostaje w telefonie, a stuknięcie zdania w transkrypcji odtwarza ten fragment i dalsze po kolei. W ustawieniach można usunąć nagrania starsze niż 30 dni.
- Zdjęcie slajdu albo tablicy w trakcie nagrywania. Zdjęcia są w galerii wykładu, przy transkrypcji w miejscu, w którym je zrobiono, i w pliku Word.
- Lista przepisów przywołanych w notatkach (np. art. 9 § 1 k.k.) w wykładzie i dla całego przedmiotu.
- Ekran przedmiotu: skrypt z wszystkich wykładów w jednym pliku Word (spis treści, słownik pojęć, przepisy), słownik pojęć, terminy, powtórka i lista wykładów.
- Fiszki z powtarzaniem: „Umiem” odsuwa pytanie o 1, 3, 7, 14 i 30 dni, „Jeszcze nie” zostawia je na dziś.
- Pytanie do notatek wykładu albo całego przedmiotu; odpowiedź tylko z notatek, ze wskazaniem, skąd pochodzi.
- Tryb nauki (domyślny styl notatek): ramki z definicjami, przesłankami, przykładami z wykładu i uwagami na egzamin, tabele porównawcze z krawędziami i pytania kontrolne pod każdą częścią; numerowane „Najważniejsze”. To samo w pliku Word. Styl można zmienić w ustawieniach albo dla jednego przedmiotu.
- Opracuj do nauki: do przedmiotu dodajesz podręcznik i ustawę w PDF, do wykładu prezentację. Po zajęciach aplikacja układa tematy ze slajdów (albo z notatek z zajęć), dobiera do każdego fragmenty podręcznika, artykuły ustawy i właściwy kawałek nagrania, a AI pisze notatkę: definicje i liczby tylko ze źródeł pisanych, z wykładu to, co wykładowca podkreślił. Przy każdym elemencie jest źródło (strona, artykuł, slajd, czas nagrania); liczby, których nie ma w źródłach, są oznaczone „do sprawdzenia”, a rozbieżności z nagraniem opisane. Wersja „Do nauki” trafia do Worda i skryptu przedmiotu. Telefon trzyma tylko tekst wyciągnięty z PDF-ów; skany bez tekstu nie są obsługiwane.
- Przejście z notatek do transkrypcji: przy każdym punkcie znacznik z godziną; stuknięcie przewija do zdania, z którego powstał punkt, podświetla je i odtwarza nagranie od tego miejsca. Działa w telefonie, bez AI.
- Tryb „Rozmowa”, oddzielny od wykładów: nagrywa całą rozmowę jednym plikiem, po zakończeniu rozpoznaje osoby po głosie (Gladia, darmowe 10 h miesięcznie, klucz w ustawieniach), pokazuje transkrypcję z podziałem na osoby, pozwala nadać im nazwy i robi notatki: kto co powiedział, ustalenia, zadania, terminy.
- Kalendarz w aplikacji (ikona na ekranie głównym). Wydarzenia zapowiedziane na wykładzie (kolokwia, egzaminy, oddanie prac, przeniesione zajęcia, konsultacje) dopisują się same w trakcie nagrywania, z datą liczoną od dnia wykładu i godziną, jeśli padła. Własne wydarzenia dodaje się ręcznie na wybrany dzień i godzinę, z przedmiotem i notatką. Każde wydarzenie można poprawić, usunąć albo jednym stuknięciem dodać do kalendarza iPhone'a; najbliższe są na ekranie głównym.
- Wczytywanie terminów ze zrzutu ekranu (np. z Notatek) albo z wklejonego tekstu: aplikacja wypisuje wydarzenia z przedmiotem, datą i szczegółami, oznacza daty z przeszłości, odhaczone pozycje i duplikaty, a ty poprawiasz i zaznaczasz, co dodać. Zrzuty czyta model `qwen/qwen3.8-27b` na Groq.

## Pierwsze uruchomienie

1. Załóż klucz na https://console.groq.com/keys.
2. Otwórz stronę aplikacji w Safari, wejdź w ustawienia (⚙︎), wklej klucz i kliknij „Zapisz i sprawdź”.
3. Zainstaluj jak aplikację: w Safari Udostępnij → „Do ekranu początkowego” → Dodaj. Na ekranie pojawi się ikona „słuch'am”, a aplikacja otwiera się na pełnym ekranie, bez paska Safari.
4. Zrób najpierw pięciominutową próbę.

## Ograniczenia na iPhonie

- W aplikacji dodanej do ekranu początkowego iPhone wycisza mikrofon po zablokowaniu ekranu. Aplikacja po odblokowaniu sama wznawia nagrywanie tego samego wykładu i zaznacza przerwę, ale tego fragmentu nie ma. Dlatego nie blokuj ekranu; przycisk z księżycem zaciemnia go do czerni.
- W zwykłej karcie Safari nagrywanie zwykle trwa też przy zablokowanym ekranie (według zgłoszeń w WebKit); warto to sprawdzić krótką próbą.
- Telefon potrzebuje internetu przez cały wykład. Fragmenty, których nie udało się wysłać, czekają w kolejce i są ponawiane.


## Testy

`tests/run.sh` uruchamia testy przeglądarkowe (Playwright w Pythonie, Chrome w `/usr/bin/google-chrome`). `tests/make_pdfs.py` tworzy testowe PDF-y. Odpowiedzi Groq i Gladii są w testach podstawione.

Czytnik PDF: pdf.js (Mozilla, licencja Apache 2.0) w `vendor/pdfjs/`.
