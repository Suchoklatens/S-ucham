# v.55: recordings from other devices – an audio file becomes a lecture like one recorded in the app.
import asyncio, json, os, re, struct, wave, math, tempfile
from playwright.async_api import async_playwright
import cspwait  # noqa: F401

URL = os.environ.get('T55_URL', 'http://localhost:8766/index.html')
HERE = os.path.dirname(os.path.abspath(__file__))
RES = []
def ok(n, c, e=''):
    print(('PASS ' if c else 'FAIL ') + n + (' | ' + str(e)[:300] if e != '' else '')); RES.append(bool(c))

def make_wav(path, sec, rate=16000):
    with wave.open(path, 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(rate)
        w.writeframes(b''.join(struct.pack('<h', int(8000 * math.sin(2 * math.pi * 300 * i / rate))) for i in range(int(sec * rate))))

CFG = "localStorage.clear(); localStorage.setItem('slucham_cfg', JSON.stringify({sttKey:'gsk_FAKE', keyOk:true, courses:{}})); localStorage.setItem('slucham_debug', JSON.stringify(%s))"
WAIT_DONE = "(id => { const L = LECT.find(l => l.id === id); return L && L.status === 'done' && !L.imp; })"

async def main():
    tmp = tempfile.mkdtemp(); short = os.path.join(tmp, 'Dyktafon 0012.wav'); make_wav(short, 40)
    px = os.environ.get('HTTPS_PROXY') if URL.startswith('https') else None
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--autoplay-policy=no-user-gesture-required'], proxy={'server': px} if px else None)
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, service_workers='block', ignore_https_errors=bool(px))
        page = await ctx.new_page(); errs = []; csp = []
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.on('console', lambda m: csp.append(m.text) if 'Content Security Policy' in m.text else None)
        S = {'stt': [], 'fail_at': None, 'chat': 0}
        async def groq(route):
            u = route.request.url
            if u.endswith('/audio/transcriptions'):
                body = route.request.post_data_buffer or b''
                n = len(S['stt']); S['stt'].append({'size': len(body), 'wav': b'RIFF' in body[:2000] and b'WAVE' in body[:2000], 'mp3sync': None})
                m = re.search(rb'filename="fragment\.(\w+)"\r\nContent-Type: [^\r]*\r\n\r\n', body)
                if m:
                    S['stt'][-1]['ext'] = m.group(1).decode(); d = body[m.end():m.end() + 4]
                    S['stt'][-1]['mp3sync'] = len(d) > 1 and d[0] == 0xFF and (d[1] & 0xE0) == 0xE0
                if S['fail_at'] is not None and n == S['fail_at']:
                    return await route.fulfill(status=401, json={'error': {'message': 'Invalid API Key'}})
                est = 40
                if m:
                    audio = body[m.end():]; cut = audio.find(b'\r\n--'); audio = audio[:cut] if cut > 0 else audio
                    est = (len(audio) - 44) / 32000 if S['stt'][-1].get('ext') == 'wav' else len(audio) / 3000 if S['stt'][-1].get('ext') == 'mp3' else 40
                segs = [{'start': s, 'end': s + 9, 'text': 'Zdanie numer %d z części %d o umowie o pracę.' % (s, n), 'no_speech_prob': 0.01, 'avg_logprob': -0.2} for s in range(0, max(1, int(math.ceil(est - 0.5))), 10)]
                return await route.fulfill(json={'text': ' '.join(x['text'] for x in segs), 'segments': segs, 'duration': 40})
            S['chat'] += 1
            j = json.loads(route.request.post_data or '{}'); sysm = j['messages'][0]['content']
            out = 'TEMAT: Umowa o pracę\n## Podsumowanie\n- Najważniejsze o umowie' if 'Dostajesz notatki' in sysm else '## Umowa o pracę\n- definicja umowy o pracę: pracownik zobowiązuje się do wykonywania pracy określonego rodzaju na rzecz pracodawcy\n- strony umowy: pracownik i pracodawca\n- elementy konieczne: rodzaj pracy, miejsce, wynagrodzenie, wymiar czasu pracy, termin rozpoczęcia'
            await route.fulfill(json={'choices': [{'message': {'content': out}}], 'usage': {'total_tokens': 50}})
        await ctx.route('https://api.groq.com/**', groq)

        # ---------- A. a short WAV, whole in one request ----------
        await page.goto(URL); await page.evaluate(CFG % '{}')
        await page.reload(); await page.wait_for_function('!!DB.db')
        ok('home: "Wczytaj nagranie z dyktafonu" under the record button', await page.locator('[data-act=audpick]').count() == 1)
        await page.set_input_files('#audf', short); await page.wait_for_selector('#audpanel')
        t = await page.inner_text('#audpanel')
        ok('form: file name, size and length', 'Dyktafon 0012.wav' in t and '0:40' in t and 'MB' in t, t)
        await page.fill('#audcourse', 'Prawo pracy'); await page.fill('#auddate', '2026-11-30'); await page.fill('#audtime', '10:15')
        await page.click('[data-act=audgo]')
        await page.wait_for_function("VIEW.name === 'lecture'", timeout=10000)
        lid = await page.evaluate("VIEW.arg")
        await page.wait_for_function(WAIT_DONE + "('" + lid + "')", timeout=30000)
        L = await page.evaluate("(id => { const L = LECT.find(l => l.id === id); return {course:L.course, start:new Date(L.startedAt).toISOString(), dur:L.durationSec, tr:L.transcript, notes:L.notes, topic:L.topic, src:L.source, fn:L.fileName, status:L.status}; })('" + lid + "')")
        ok('one Whisper request for a file under the limit', len(S['stt']) == 1, S['stt'])
        ok('lecture: subject, date and length from the form and the file', L['course'] == 'Prawo pracy' and L['dur'] == 40 and await page.evaluate("(id => { const d = new Date(LECT.find(l => l.id === id).startedAt); return d.getDate() === 30 && d.getHours() === 10 && d.getMinutes() === 15; })('" + lid + "')"), L)
        ok('transcript rows point into the stored file with their times', len(L['tr']) == 2 and all(r['a'] == lid + ':file' for r in L['tr']) and [r['o'] for r in L['tr']] == [0, 30] and [r['t'] for r in L['tr']] == [0, 30], L['tr'])
        ok('notes and summary written like after a recording', 'Umowa o pracę' in (L['notes'] or '') and L['topic'] == 'Umowa o pracę' and L['status'] == 'done', [L['notes'], L['topic']])
        ok('source kept: file name', L['src'] == 'file' and L['fn'] == 'Dyktafon 0012.wav')
        rec = await page.evaluate("(async id => { const r = await DB.get('audio', id + ':file'); return r ? {size:r.data.byteLength, file:r.file, type:r.type} : null; })('" + lid + "')")
        ok('original file kept on the device for playback', rec and rec['size'] == os.path.getsize(short) and rec['file'] is True, rec)
        ok('lecture screen: transcript and audio like a recorded one', await page.evaluate("lectureHasAudio(LECT.find(l => l.id === '" + lid + "'))") and await page.locator('.paper').count() == 1)
        await page.evaluate("playEntry('" + lid + "', 1, true)"); await page.wait_for_timeout(1200)
        pl = await page.evaluate("({key:PLAYER.key, t:PLAYER.el && PLAYER.el.currentTime, i:PLAYER.i})")
        ok('playback of row 2 starts at 0:30 in the file', pl['key'] == lid + ':file' and pl['i'] == 1 and 29.5 <= (pl['t'] or 0) <= 32, pl)
        await page.evaluate("stopPlayer()")
        rt = await page.evaluate("(id => { const L = cleanLecture(JSON.parse(JSON.stringify(Object.assign({}, LECT.find(l => l.id === id), {imp:{done:1, total:3}})))); return {src:L.source, fn:L.fileName, imp:L.imp, o:L.transcript[1].o}; })('" + lid + "')")
        ok('backup keeps source, file name, unfinished import and offsets', rt == {'src': 'file', 'fn': 'Dyktafon 0012.wav', 'imp': {'done': 1, 'total': 3}, 'o': 30}, rt)

        async def import_file(path, course, dbgs):
            S['stt'].clear()
            await page.evaluate("localStorage.setItem('slucham_debug', JSON.stringify(%s))" % json.dumps(dbgs))
            await page.evaluate("go('home')"); await page.wait_for_selector('[data-act=audpick]')
            await page.set_input_files('#audf', path); await page.wait_for_selector('#audpanel')
            await page.fill('#audcourse', course); await page.click('[data-act=audgo]')
            await page.wait_for_function("VIEW.name === 'lecture'", timeout=10000)
            return await page.evaluate("VIEW.arg")

        # ---------- B. a big WAV: cut in its samples, each part with its time ----------
        lid = await import_file(short, 'Prawo pracy', {'audLim': 300000, 'audPart': 320000})
        await page.wait_for_function(WAIT_DONE + "('" + lid + "')", timeout=30000)
        tr = await page.evaluate("LECT.find(l => l.id === '" + lid + "').transcript.map(r => r.o)")
        ok('big WAV: 4 parts, each a valid WAV', len(S['stt']) == 4 and all(x['wav'] for x in S['stt']), S['stt'])
        ok('…rows carry the part\'s start (10 s a part)', tr[:3] == [0, 10, 20] and tr[-1] >= 30, tr)

        # ---------- C. a big MP3: cut at frame boundaries ----------
        lid = await import_file(os.path.join(HERE, 'fixtures', 'rec.mp3'), 'Prawo pracy', {'audLim': 40000, 'audPart': 30000})
        await page.wait_for_function(WAIT_DONE + "('" + lid + "')", timeout=30000)
        ok('big MP3: 3 parts, the later ones starting on a frame header', len(S['stt']) == 3 and all(x.get('mp3sync') for x in S['stt'][1:]) and all(x.get('ext') == 'mp3' for x in S['stt']), S['stt'])
        o = await page.evaluate("LECT.find(l => l.id === '" + lid + "').transcript.map(r => r.o)")
        ok('…later parts start later in the file', len(o) >= 3 and o == sorted(o) and o[-1] > 10, o)

        # ---------- D. a big M4A: decoded here, sent as WAV parts ----------
        lid = await import_file(os.path.join(HERE, 'fixtures', 'rec.m4a'), 'Prawo pracy', {'audLim': 40000, 'audWavSec': 10})
        await page.wait_for_function(WAIT_DONE + "('" + lid + "')", timeout=30000)
        o = await page.evaluate("LECT.find(l => l.id === '" + lid + "').transcript.map(r => r.o)")
        ok('big M4A: decoded and sent as 10 s WAV parts', len(S['stt']) == 3 and all(x['wav'] for x in S['stt']) and o[:3] == [0, 10, 20], [S['stt'], o])
        rec = await page.evaluate("(async id => { const r = await DB.get('audio', id + ':file'); return r ? r.data.byteLength : 0; })('" + lid + "')")
        ok('…but the original M4A is what is kept for playback', rec == os.path.getsize(os.path.join(HERE, 'fixtures', 'rec.m4a')), rec)

        # ---------- E. stopped halfway, continued later ----------
        S['fail_at'] = 1
        lid = await import_file(short, 'Prawo pracy', {'audLim': 300000, 'audPart': 320000})
        await page.wait_for_selector('[data-act=audresume]', timeout=20000)
        st = await page.evaluate("(id => { const L = LECT.find(l => l.id === id); return {imp:L.imp, n:L.transcript.length, status:L.status}; })('" + lid + "')")
        ok('error in part 2: progress kept, "Dokończ wczytywanie" shown', st['imp'] == {'done': 1, 'total': 4} and st['n'] == 1 and 'Wczytywanie przerwane' in await page.inner_text('.view'), st)
        ok('…no "Notatki są niepełne" while the file is not read to the end', 'Notatki są niepełne' not in await page.inner_text('.view'))
        S['fail_at'] = None; S['stt'].clear()
        await page.reload(); await page.wait_for_function('!!DB.db'); await page.evaluate("go('lecture', '" + lid + "')")
        await page.click('[data-act=audresume]')
        await page.wait_for_function(WAIT_DONE + "('" + lid + "')", timeout=30000)
        tr = await page.evaluate("LECT.find(l => l.id === '" + lid + "').transcript.map(r => r.o)")
        ok('after a restart: continues from part 2 with the stored file', len(S['stt']) == 3 and tr[:2] == [0, 10] and len(tr) >= 4, [S['stt'], tr])

        # ---------- F. a conversation: Gladia like after recording one ----------
        S['stt'].clear()
        await page.evaluate("localStorage.setItem('slucham_debug', '{}'); go('home')")
        await page.click('[data-act=mode][data-m=talk]'); await page.wait_for_selector('[data-act=audpick]')
        ok('conversation mode: "Wczytaj nagranie z pliku"', 'z pliku' in await page.inner_text('[data-act=audpick]'))
        await page.set_input_files('#audf', short); await page.wait_for_selector('#audpanel')
        ok('…form asks for a title', 'Tytuł rozmowy' in await page.inner_text('#audpanel'))
        await page.fill('#audcourse', 'Konsultacje'); await page.click('[data-act=audgo]')
        await page.wait_for_function("VIEW.name === 'lecture'", timeout=10000); await page.wait_for_timeout(500)
        lid = await page.evaluate("VIEW.arg")
        tk = await page.evaluate("(async id => { const L = LECT.find(l => l.id === id), r = await DB.get('audio', id + ':talk:0'); return {kind:L.kind, topic:L.topic, state:L.talkState && L.talkState.state, parts:L.parts, rec:!!r && r.talkPart === 0}; })('" + lid + "')")
        ok('conversation: stored as the recording for speaker recognition, no Whisper', tk['kind'] == 'talk' and tk['topic'] == 'Konsultacje' and tk['state'] == 'nokey' and tk['rec'] and len(tk['parts']) == 1 and not S['stt'], tk)

        # ---------- G. wrong file ----------
        bad = os.path.join(tmp, 'notatki.txt'); open(bad, 'w').write('x')
        await page.evaluate("go('home')"); await page.wait_for_selector('[data-act=audpick]')
        await page.set_input_files('#audf', bad); await page.wait_for_timeout(400)
        ok('not an audio file: a note, no form', await page.locator('#audpanel').count() == 0 and 'dźwiękowy' in await page.inner_text('#toast'))
        await page.set_input_files('#audf', short); await page.wait_for_selector('#audpanel')
        await page.click('[data-act=audcancel]'); await page.wait_for_timeout(200)
        ok('"Anuluj" brings the record panel back', await page.locator('#audpanel').count() == 0 and await page.locator('[data-act=start]').count() == 1)
        if os.environ.get('T55_SHOTS'):
            await page.click('[data-act=mode][data-m=lecture]'); await page.wait_for_timeout(300)
            await page.screenshot(path='/tmp/t55_home.png')
            await page.set_input_files('#audf', short); await page.wait_for_selector('#audpanel'); await page.wait_for_timeout(700)
            await page.locator('#audpanel').screenshot(path='/tmp/t55_form.png')

        ok('no page errors', not errs, errs)
        ok('no CSP violations', not csp, csp)
        await b.close()
    print('%d/%d passed' % (sum(RES), len(RES)))

if __name__ == '__main__':
    asyncio.run(main())
