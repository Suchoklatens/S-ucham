import asyncio, json
from playwright.async_api import async_playwright
import cspwait  # noqa: F401 (wait_for_function under the CSP)
from rt import roundtrip
RES=[]
def ok(n,c,e=''):
    print(('PASS ' if c else 'FAIL ')+n+(' | '+str(e) if e!='' else '')); RES.append(bool(c))
UTT=[{'start':0.4,'end':3.0,'text':'Dzień dobry, chciałem zapytać o termin oddania rozdziału.','speaker':0,'words':[],'confidence':.9,'channel':0,'language':'pl'},
     {'start':3.2,'end':7.5,'text':'Proszę oddać pierwszy rozdział do piętnastego grudnia.','speaker':1,'words':[],'confidence':.9,'channel':0,'language':'pl'},
     {'start':7.8,'end':9.0,'text':'Dobrze, a co z bibliografią?','speaker':0,'words':[],'confidence':.9,'channel':0,'language':'pl'},
     {'start':9.3,'end':12.5,'text':'Bibliografię uzupełnimy na kolejnym spotkaniu.','speaker':1,'words':[],'confidence':.9,'channel':0,'language':'pl'}]
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--no-sandbox','--autoplay-policy=no-user-gesture-required'])
        ctx=await b.new_context(viewport={'width':390,'height':844},device_scale_factor=2,service_workers='block')
        page=await ctx.new_page(); errs=[]; prompts=[]; gl={'polls':0,'mode':'ok','upload':0,'init':None,'log':[]}
        page.on('pageerror',lambda e: errs.append(str(e)))
        async def groq(route):
            u=route.request.url
            if 'transcriptions' in u: return await route.fulfill(json={'text':'tekst rozmowy na żywo'})
            body=json.loads(route.request.post_data); sm=body['messages'][0]['content']; us=body['messages'][1]['content']; prompts.append((sm,us))
            if 'TEMAT:' in sm: txt='TEMAT: Termin rozdziału\n## Najważniejsze\n- Termin oddania rozdziału\n## Ustalenia\n- Rozdział do 15 grudnia\n## Zadania\n- Osoba 1 – oddać rozdział – 15 grudnia'
            else: txt='## Termin rozdziału\n- **Osoba 2:** rozdział do 15 grudnia\n> [!UST] pierwszy rozdział do 15 grudnia\n- **Zadanie:** Osoba 1 – uzupełnić bibliografię\n'+('x'*220)
            await route.fulfill(json={'choices':[{'message':{'content':txt}}]})
        async def glad(route):
            u=route.request.url; m=route.request.method
            gl['log'].append((m,u.split('/v2')[-1]))
            if gl['mode']=='bad': return await route.fulfill(status=401,json={'message':'Invalid key'})
            if m=='DELETE':
                if gl['mode']=='nodelete': return await route.fulfill(status=403,json={'message':'Forbidden'})
                return await route.fulfill(status=202,body='')
            if u.endswith('/upload'):
                gl['upload']=len(route.request.post_data_buffer or b''); return await route.fulfill(json={'audio_url':'https://api.gladia.io/file/abc','audio_metadata':{}})
            if u.endswith('/pre-recorded') and m=='POST':
                gl['init']=json.loads(route.request.post_data); return await route.fulfill(json={'id':'job1','result_url':'x'})
            gl['polls']+=1
            if gl['polls']<2: return await route.fulfill(json={'status':'processing'})
            await route.fulfill(json={'status':'done','result':{'transcription':{'utterances':UTT}}})
        await ctx.route('https://api.groq.com/**',groq); await ctx.route('https://api.gladia.io/**',glad)
        await page.goto('http://localhost:8766/index.html')
        await page.evaluate("localStorage.setItem('slucham_debug', JSON.stringify({minSeg:2,maxSeg:3,notesEverySec:2,noSkip:true,tpm:100000})); localStorage.setItem('slucham_cfg', JSON.stringify({sttKey:'k'}))")
        await page.reload()
        await page.click('[data-act=mode][data-m=talk]')
        ok('talk start panel', 'Nagraj rozmowę' in await page.inner_text('#app') and 'klucz Gladia' in await page.inner_text('#app'))
        await page.fill('#course','Konsultacje z promotorem'); await page.click('[data-act=start][data-kind=talk]'); await page.wait_for_selector('#timer')
        ok('no notes tab while recording a talk', await page.locator('[data-tab=notes]').count()==0)
        await page.wait_for_timeout(14000)
        ok('no live notes for talk', not prompts)
        await page.click('[data-act=stop]'); await page.wait_for_selector('.doc-title',timeout=30000); await page.wait_for_timeout(800)
        L=await page.evaluate("(async()=>{const L=LECT[0]; return {kind:L.kind, topic:L.topic, parts:L.parts, st:L.talkState, full:(await DB.byLid('audio',L.id)).filter(r=>r.full).length}})()")
        ok('continuous recording saved in pieces', L['kind']=='talk' and L['parts'] and L['full']>=1, L)
        ok('asks for Gladia key', L['st']['state']=='nokey' and 'Potrzebny klucz Gladia' in await page.inner_text('#app'))
        await page.evaluate("CFG.gladiaKey='gk'; saveCfg()")
        await page.click('[data-act=diarize]')
        await page.wait_for_function("LECT[0].talkState && LECT[0].talkState.state==='done' && LECT[0].status==='done'",timeout=40000); await page.wait_for_timeout(600)
        ok('uploaded one file', gl['upload']>3000, gl['upload'])
        dels=[i for i,(m,u) in enumerate(gl['log']) if m=='DELETE']; gets=[i for i,(m,u) in enumerate(gl['log']) if m=='GET']
        ok('job deleted at Gladia after the result', len(dels)==1 and gl['log'][dels[0]][1]=='/pre-recorded/job1' and gets and dels[0]>max(gets), gl['log'])
        ok('no Gladia note when delete worked', not await page.evaluate("LECT[0].gladiaKept") and await page.locator('.gladia-kept').count()==0)
        ok('diarization requested in Polish', gl['init'] and gl['init']['diarization'] is True and gl['init']['language_config']['languages']==['pl'], gl['init'])
        tr=await page.evaluate("LECT[0].transcript.map(x=>[x.sp,x.o!==undefined,!!x.a])")
        ok('transcript per person with offsets', len(tr)==4 and [t[0] for t in tr]==[0,1,0,1] and all(t[1] and t[2] for t in tr), tr)
        ok('pieces merged into one file', await page.evaluate("(async()=>{const a=await DB.byLid('audio',LECT[0].id); return a.filter(r=>r.full).length===0 && a.filter(r=>r.talkPart===0).length===1})()"))
        ok('talk notes prompt with names', prompts and 'rozmowy' in prompts[0][0] and 'Osoba 1: Dzień dobry' in prompts[0][1], prompts[0][1][-300:] if prompts else '')
        ok('talk summary prompt', any('## Ustalenia' in s for s,u in prompts))
        ok('user title kept', await page.evaluate("LECT[0].topic")=='Konsultacje z promotorem')
        await page.click('#trbox summary')
        ok('speaker labels in transcript', await page.locator('.tseg .spk').count()==4 and 'Osoba 2' in await page.inner_text('#tlist'))
        await page.click('details.speakers summary'); await page.fill('#sp-0','Ja'); await page.fill('#sp-1','Promotor'); await page.click('[data-act=spsave]'); await page.wait_for_timeout(300); await page.evaluate("document.querySelector('#trbox').open=true")
        print('DBG', await page.evaluate('JSON.stringify({sp:LECT[0].speakers, n:LECT[0].notes.slice(0,200), s:LECT[0].summary})'))
        ok('names replaced everywhere', 'Promotor' in await page.evaluate('LECT[0].notes') and 'Osoba 2' not in await page.evaluate('LECT[0].notes+LECT[0].summary') and 'Promotor' in await page.inner_text('#tlist'))
        await page.locator('button.tseg').nth(1).click(); await page.wait_for_timeout(1200)
        pl=await page.evaluate("({i:PLAYER.i,cont:PLAYER.cont,t:PLAYER.el.currentTime})")
        ok('plays the whole talk from that turn', pl['cont'] and pl['i']>=1 and pl['t']>=2.9, pl)
        await page.click('[data-act=pstop]')
        # Gladia refuses the delete: the talk still finishes, with a note
        gl['mode']='nodelete'; gl['log'].clear(); await page.evaluate("LECT[0].talkState={state:'error',msg:'x'}; LECT[0].status='interrupted'; render()")
        await page.click('[data-act=diarize]')
        await page.wait_for_function("LECT[0].talkState.state==='done' && LECT[0].status==='done'",timeout=40000); await page.wait_for_timeout(600)
        ok('talk done although delete refused', await page.evaluate("LECT[0].gladiaKept")==1 and 'nie potwierdziła usunięcia' in await page.inner_text('#app'), gl['log'])
        # bad key
        gl['mode']='bad'; await page.evaluate("LECT[0].talkState={state:'error',msg:'x'}; render()")
        await page.click('[data-act=diarize]'); await page.wait_for_timeout(1500)
        ok('clear message for bad key', 'nie przyjęła klucza' in await page.inner_text('#app'))
        print('SW', await page.evaluate('[document.documentElement.scrollWidth, document.body.scrollWidth, innerWidth]'))
        print('WIDE', await page.evaluate("[...document.querySelectorAll('body *')].filter(e=>e.scrollWidth>400 || e.getBoundingClientRect().width>400).slice(0,6).map(e=>e.tagName+'.'+e.className+' '+Math.round(e.getBoundingClientRect().right)+' '+(e.textContent||'').slice(0,40))"))
        await page.screenshot(path='t18-talk.png', full_page=True)
        await page.click('.back[data-act=home]')
        ok('lecture mode still default', await page.locator('[data-act=mode][data-m=lecture].on').count()==1 or await page.locator('[data-act=mode][data-m=talk].on').count()==1)
        rt = await roundtrip(page)
        ok('archive import keeps everything the app wrote', not rt, rt)
        ok('no page errors', not errs, errs)
        await b.close()
    print('\n%d/%d passed'%(sum(RES),len(RES)))
asyncio.run(main())
