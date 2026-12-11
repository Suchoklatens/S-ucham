'use strict';
/* ================= helpers ================= */
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const pad = n => String(n).padStart(2, '0');
const fmtDur = s => { s = Math.max(0, Math.round(s)); const h = Math.floor(s/3600), m = Math.floor(s%3600/60), x = s%60; return (h ? h+':'+pad(m) : pad(m)) + ':' + pad(x); };
const fmtDate = t => new Date(t).toLocaleDateString('pl-PL', {weekday:'short', day:'numeric', month:'long', year:'numeric'});
const fmtTime = t => new Date(t).toLocaleTimeString('pl-PL', {hour:'2-digit', minute:'2-digit'});
let toastT; function toast(msg, ms = 2600){ const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), ms); }
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isPhone = isIOS || /Android|Mobile/i.test(navigator.userAgent);   // wording only: "telefon" on phones, "urządzenie" elsewhere
function dbg(){ try { return JSON.parse(localStorage.getItem('slucham_debug') || '{}'); } catch { return {}; } }

/* ================= settings ================= */
const DEF = {
  sttBase:'https://api.groq.com/openai/v1', sttKey:'', sttModel:'whisper-large-v3',
  llmSame:true, llmBase:'', llmKey:'', llmModel:'openai/gpt-oss-120b',
  lang:'pl', notesEveryMin:5, audioMode:'auto', courses:{}, lastCourse:'', keyOk:false
};
let CFG = (() => { try { return Object.assign({}, DEF, JSON.parse(localStorage.getItem('slucham_cfg') || '{}')); } catch { return Object.assign({}, DEF); } })();
// Maps keyed by names that come from data (subjects, lecture ids) have no prototype:
// a subject called "__proto__" is then an ordinary key and cannot change Object.prototype.
const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const dict = src => Object.assign(Object.create(null), src && typeof src === 'object' && !Array.isArray(src) ? src : {});
CFG.courses = dict(CFG.courses);
if (!CFG.migr5){ if (CFG.notesEveryMin === 3) CFG.notesEveryMin = 5; CFG.migr5 = true; try { localStorage.setItem('slucham_cfg', JSON.stringify(CFG)); } catch {} }
function saveCfg(){ try { localStorage.setItem('slucham_cfg', JSON.stringify(CFG)); } catch {} }

/* ================= storage (IndexedDB, memory fallback) ================= */
const DB = {
  db:null, mem:new Map(),
  open(){ return new Promise(res => { try { const rq = indexedDB.open('slucham', 5);
    rq.onupgradeneeded = () => { const d = rq.result;
      if (!d.objectStoreNames.contains('lectures')) d.createObjectStore('lectures', {keyPath:'id'});
      if (!d.objectStoreNames.contains('segments')) d.createObjectStore('segments', {keyPath:'key'});
      if (!d.objectStoreNames.contains('audio')) d.createObjectStore('audio', {keyPath:'key'}).createIndex('lid', 'lid');
      if (!d.objectStoreNames.contains('photos')) d.createObjectStore('photos', {keyPath:'key'}).createIndex('lid', 'lid');
      if (!d.objectStoreNames.contains('materials')){ const m = d.createObjectStore('materials', {keyPath:'id'}); m.createIndex('course', 'course'); m.createIndex('lid', 'lid'); }
      if (!d.objectStoreNames.contains('mchunks')) d.createObjectStore('mchunks', {keyPath:'key'}).createIndex('mid', 'mid');
      if (!d.objectStoreNames.contains('mfiles')) d.createObjectStore('mfiles', {keyPath:'mid'});
    };
    rq.onsuccess = () => { this.db = rq.result; res(); }; rq.onerror = () => res(); } catch { res(); } }); },
  all(){ if (!this.db) return Promise.resolve([...this.mem.values()]);
    return new Promise(res => { try { const rq = this.db.transaction('lectures').objectStore('lectures').getAll(); rq.onsuccess = () => res(rq.result || []); rq.onerror = () => res([]); } catch { res([]); } }); },
  put(l){ this.mem.set(l.id, l); if (!this.db) return Promise.resolve();
    return new Promise(res => { const bad = () => { storeFail('notes'); res(); }; try { const tx = this.db.transaction('lectures', 'readwrite'); tx.objectStore('lectures').put(JSON.parse(JSON.stringify(l))); tx.oncomplete = () => { if (STORE.failAt && STORE.kind !== 'audio') STORE.failAt = 0; res(); }; tx.onerror = bad; tx.onabort = bad; } catch { bad(); } }); },
  del(id){ this.mem.delete(id); if (!this.db) return Promise.resolve();
    return new Promise(res => { try { const tx = this.db.transaction('lectures', 'readwrite'); tx.objectStore('lectures').delete(id); tx.oncomplete = () => res(); tx.onerror = () => res(); } catch { res(); } }); },
  // audio fragments not yet transcribed: kept on the phone until Groq has them
  segPut(r){ if (!this.db) return Promise.resolve();
    return new Promise(res => { const bad = () => { storeFail('audio'); res(); }; try { const tx = this.db.transaction('segments', 'readwrite'); tx.objectStore('segments').put(r); tx.oncomplete = () => res(); tx.onerror = bad; tx.onabort = bad; } catch { bad(); } }); },
  segDel(key){ if (!this.db || !key) return Promise.resolve();
    return new Promise(res => { try { const tx = this.db.transaction('segments', 'readwrite'); tx.objectStore('segments').delete(key); tx.oncomplete = () => res(); tx.onerror = () => res(); } catch { res(); } }); },
  get(store, key){ if (!this.db) return Promise.resolve(null);
    return new Promise(res => { try { const rq = this.db.transaction(store).objectStore(store).get(key); rq.onsuccess = () => res(rq.result || null); rq.onerror = () => res(null); } catch { res(null); } }); },
  putIn(store, r){ if (!this.db) return Promise.resolve();
    return new Promise(res => { const bad = () => { storeFail(store === 'photos' ? 'photo' : 'notes'); res(); }; try { const tx = this.db.transaction(store, 'readwrite'); tx.objectStore(store).put(r); tx.oncomplete = () => res(); tx.onerror = bad; tx.onabort = bad; } catch { bad(); } }); },
  byLid(store, lid){ if (!this.db) return Promise.resolve([]);
    return new Promise(res => { try { const rq = this.db.transaction(store).objectStore(store).index('lid').getAll(lid); rq.onsuccess = () => res(rq.result || []); rq.onerror = () => res([]); } catch { res([]); } }); },
  delKeys(store, keys){ if (!this.db || !keys.length) return Promise.resolve();
    return new Promise(res => { try { const tx = this.db.transaction(store, 'readwrite'); const os = tx.objectStore(store); keys.forEach(k => os.delete(k)); tx.oncomplete = () => res(); tx.onerror = () => res(); } catch { res(); } }); },
  allIn(store){ if (!this.db) return Promise.resolve([]);
    return new Promise(res => { try { const rq = this.db.transaction(store).objectStore(store).getAll(); rq.onsuccess = () => res(rq.result || []); rq.onerror = () => res([]); } catch { res([]); } }); },
  byIndex(store, index, v){ if (!this.db) return Promise.resolve([]);
    return new Promise(res => { try { const rq = this.db.transaction(store).objectStore(store).index(index).getAll(v); rq.onsuccess = () => res(rq.result || []); rq.onerror = () => res([]); } catch { res([]); } }); },
  async putMany(store, recs){ if (!this.db) throw new Error('Brak dostępu do pamięci urządzenia.');
    for (let i = 0; i < recs.length; i += 400){
      const part = recs.slice(i, i + 400);
      await new Promise((res, rej) => { try { const tx = this.db.transaction(store, 'readwrite'); const os = tx.objectStore(store); part.forEach(r => os.put(r)); tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error || new Error('Zapis nie powiódł się')); tx.onabort = () => rej(tx.error || new Error('Za mało miejsca w pamięci urządzenia')); } catch (e){ rej(e); } });
    } },
  delIn(store, key){ if (!this.db) return Promise.resolve();
    return new Promise(res => { try { const tx = this.db.transaction(store, 'readwrite'); tx.objectStore(store).delete(key); tx.oncomplete = () => res(); tx.onerror = () => res(); } catch { res(); } }); },
  delByIndex(store, index, v){ if (!this.db) return Promise.resolve();
    return new Promise(res => { try { const tx = this.db.transaction(store, 'readwrite'); const rq = tx.objectStore(store).index(index).getAllKeys(v); rq.onsuccess = () => { const os = tx.objectStore(store); (rq.result || []).forEach(k => os.delete(k)); }; tx.oncomplete = () => res(); tx.onerror = () => res(); } catch { res(); } }); },
  keysByLid(store, lid){ if (!this.db) return Promise.resolve([]);
    return new Promise(res => { try { const rq = this.db.transaction(store).objectStore(store).index('lid').getAllKeys(lid); rq.onsuccess = () => res(rq.result || []); rq.onerror = () => res([]); } catch { res([]); } }); },
  async delByLid(store, lid){ const keys = await this.keysByLid(store, lid); if (!this.db || !keys.length) return 0;
    return new Promise(res => { try { const tx = this.db.transaction(store, 'readwrite'); const os = tx.objectStore(store); keys.forEach(k => os.delete(k)); tx.oncomplete = () => res(keys.length); tx.onerror = () => res(0); } catch { res(0); } }); },
  // a transcribed fragment moves from the send queue to the lecture's recording
  segToAudio(key){ if (!this.db || !key) return Promise.resolve();
    return new Promise(res => { try { const tx = this.db.transaction(['segments', 'audio'], 'readwrite'); const sg = tx.objectStore('segments');
      const rq = sg.get(key); rq.onsuccess = () => { const r = rq.result; if (r){ tx.objectStore('audio').put({key:r.key, lid:r.lid, idx:r.idx, t0:r.t0, t1:r.t1, type:r.type, data:r.data}); sg.delete(key); } };
      tx.oncomplete = () => res(); tx.onerror = () => res(); tx.onabort = () => res(); } catch { res(); } }); },
  segAll(){ if (!this.db) return Promise.resolve([]);
    return new Promise(res => { try { const rq = this.db.transaction('segments').objectStore('segments').getAll(); rq.onsuccess = () => res(rq.result || []); rq.onerror = () => res([]); } catch { res([]); } }); }
};
let LECT = [];
// A write that did not go through almost always means the browser's storage is full. Say it once a minute and keep a notice on the home screen.
const STORE = {failAt:0, kind:'', toastAt:0};
function storeFail(kind){
  STORE.failAt = Date.now(); if (kind !== 'audio' || !STORE.kind) STORE.kind = kind;
  if (Date.now() - STORE.toastAt < 60000) return; STORE.toastAt = Date.now();
  try { toast(kind === 'audio' ? 'Brak miejsca w pamięci: ten fragment nagrania nie zapisał się do odsłuchu. Transkrypcja i notatki działają dalej' : 'Nie udało się zapisać w pamięci urządzenia – najpewniej brakuje miejsca. Pobierz kopię i zwolnij miejsce w ustawieniach', 8000); } catch {}
  try { if (VIEW.name === 'home' && !R) render(); } catch {}
}
async function freeSpaceMb(){
  try { const e = await navigator.storage.estimate(); if (!e || !e.quota) return null; return (e.quota - (e.usage || 0)) / 1048576; } catch { return null; }
}
const sortLect = () => LECT.sort((a, b) => b.startedAt - a.startedAt);
const transcriptText = L => (L.transcript || []).map(s => entryText(L, s)).join(' ');

/* ================= API ================= */
function waitFromMsg(msg){
  const m = String(msg || '').match(/try again in\s*((?:\d+(?:\.\d+)?h)?(?:\d+(?:\.\d+)?m(?!s))?(?:\d+(?:\.\d+)?s)?(?:\d+(?:\.\d+)?ms)?)/i);
  if (!m || !m[1]) return 0;
  let t = 0; const g = (re, k) => { const x = m[1].match(re); if (x) t += parseFloat(x[1]) * k; };
  g(/(\d+(?:\.\d+)?)h/, 3600); g(/(\d+(?:\.\d+)?)m(?!s)/, 60); g(/(\d+(?:\.\d+)?)s/, 1); g(/(\d+(?:\.\d+)?)ms/, 0.001);
  return t;
}
// the key goes only to https addresses (plain http only to this computer, for a local server)
function baseOk(u){
  try { const x = new URL(String(u || '')); if (x.username || x.password) return false;
    return x.protocol === 'https:' || (x.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(x.hostname)); } catch { return false; }
}
const BASE_MSG = 'Adres API musi zaczynać się od https://';
async function api(base, key, path, opts = {}){
  let r;
  if (!baseOk(base)){ const e = new Error(BASE_MSG + ' – popraw go w ustawieniach.'); e.config = true; throw e; }
  try { r = await fetch(String(base).replace(/\/+$/, '') + path, {...opts, headers:{Authorization:'Bearer ' + key, ...(opts.headers || {})}}); }
  catch { const e = new Error('Brak połączenia z API (sieć albo blokada w przeglądarce).'); e.net = true; throw e; }
  if (!r.ok){
    let msg = ''; try { const j = await r.json(); msg = (j.error && (j.error.message || j.error)) || JSON.stringify(j).slice(0, 200); } catch {}
    const e = new Error('Błąd API ' + r.status + (msg ? ': ' + String(msg).slice(0, 220) : '')); e.status = r.status; e.retryAfter = parseFloat(r.headers.get('retry-after')) || waitFromMsg(msg); e.daily = /per day|\(TPD\)|\(RPD\)|\(ASD\)/i.test(String(msg)); throw e;
  }
  return r.json();
}
const llmConf = () => CFG.llmSame ? {base:CFG.sttBase, key:CFG.sttKey, model:CFG.llmModel} : {base:CFG.llmBase, key:CFG.llmKey, model:CFG.llmModel};
const TOK_WINDOW = [];
const estTokens = s => Math.ceil(s.length / 2.5) + 700;
async function paceTokens(need, onWait){
  const budget = (dbg().tpm || 7000);
  for (;;){
    const now = Date.now(); while (TOK_WINDOW.length && now - TOK_WINDOW[0].t > 60000) TOK_WINDOW.shift();
    const used = TOK_WINDOW.reduce((a, x) => a + x.n, 0);
    if (!TOK_WINDOW.length || used + need <= budget) return;
    const waitMs = 60000 - (now - TOK_WINDOW[0].t) + 250;
    onWait && onWait(Math.ceil(waitMs / 1000));
    await sleep(Math.min(waitMs, 5000));
  }
}
const NOTE_CHAIN = {'openai/gpt-oss-120b':['openai/gpt-oss-20b', 'qwen/qwen3.8-27b']};
const chainFor = primary => [primary, ...(NOTE_CHAIN[primary] || [])];
function activeModel(primary){
  const ex = CFG.exhausted || {};
  return chainFor(primary).find(m => !(ex[m] && Date.now() < ex[m])) || primary;
}
// how much the model reasons before answering: little by default (notes, fast), more for hard questions and their check
function tuneBody(body, think){
  delete body.reasoning_effort;
  if (/gpt-oss/i.test(body.model)) body.reasoning_effort = think === 'high' ? 'high' : think ? 'medium' : 'low';
  else if (/qwen3/i.test(body.model)) body.reasoning_effort = think ? 'default' : 'none';
}
let WORKING = 0;
async function chat(system, user, onWait, opts){
  WORKING++;
  try { return await chatInner(system, user, onWait, opts); } finally { WORKING--; }
}
/* ---- Claude (Anthropic): notes and flashcards when a Claude key is set; transcription stays on Groq ---- */
const CLAUDE_BASE = 'https://api.anthropic.com/v1';
const CLAUDE_MODEL = 'claude-sonnet-5-5';
const EFFORTS = ['low', 'medium', 'high'];
const useClaude = () => !!(CFG.claudeKey && !(CFG.claudeDown && Date.now() < CFG.claudeDown));
const claudeModel = () => CFG.claudeModel || CLAUDE_MODEL;
// how much material goes into one request: Groq's free plan takes ~8 thousand tokens a minute, Claude far more.
// A request built with the Claude size passes opts.small (the same request at the Groq size) for when Groq has to stand in.
const room = (groq, claude) => useClaude() ? claude : groq;
// how much Claude works on an answer: live notes low (fast), study notes as set (medium by default), hard questions and their check high
const studyEffort = () => CFG.studyEffort === 'high' ? 'high' : 'medium';
const limName = () => useClaude() ? 'Claude' : 'Groq';
const effortFor = opts => { const e = opts && opts.effort; if (EFFORTS.includes(e)) return e; return opts && opts.think ? 'high' : 'medium'; };
async function claudeApi(path, body){
  let r;
  try { r = await fetch(CLAUDE_BASE + path, {method:body ? 'POST' : 'GET', headers:{'x-api-key':CFG.claudeKey, 'anthropic-version':'2023-06-01', 'anthropic-dangerous-direct-browser-access':'true', ...(body ? {'Content-Type':'application/json'} : {})}, body:body ? JSON.stringify(body) : undefined}); }
  catch { const e = new Error('Brak połączenia z Claude API (sieć albo blokada w przeglądarce).'); e.net = true; throw e; }
  if (!r.ok){
    let msg = ''; try { const j = await r.json(); msg = (j.error && (j.error.message || j.error.type)) || ''; } catch {}
    const e = new Error('Błąd Claude API ' + r.status + (msg ? ': ' + String(msg).slice(0, 220) : '')); e.status = r.status; e.retryAfter = parseFloat(r.headers.get('retry-after')) || 0;
    e.credit = /credit balance|billing|spend limit|usage limit/i.test(msg); throw e;
  }
  return r.json();
}
function claudeImg(u){
  const m = String(u).match(/^data:(image\/(?:jpeg|png|gif|webp));base64,(.+)$/);
  return m ? {type:'image', source:{type:'base64', media_type:m[1], data:m[2]}} : {type:'image', source:{type:'url', url:String(u)}};
}
async function chatClaude(system, user, onWait, opts){
  const imgs = (opts && opts.images) || [], effort = effortFor(opts);
  const content = imgs.length ? [...imgs.map(claudeImg), {type:'text', text:user}] : user;
  const body = {model:claudeModel(), max_tokens:effort === 'high' || (opts && opts.out) ? 16000 : 8000, system, messages:[{role:'user', content}], thinking:{type:'adaptive'}, output_config:{effort}};
  let tries = 0, j;
  for (;;){
    try { j = await claudeApi('/messages', body); break; }
    catch (e){
      if ((e.status === 429 || e.status === 529 || e.status >= 500) && ++tries <= 4){
        const w = Math.max(e.retryAfter || 0, 4 * tries) + 1; onWait && onWait(Math.ceil(w)); await sleep(w * 1000); continue;
      }
      // a model that does not take these settings answers 400: once more, plainly
      if (e.status === 400 && !e.credit && (body.thinking || body.output_config)){ delete body.thinking; delete body.output_config; continue; }
      throw e;
    }
  }
  LAST_MODEL = body.model; LAST_TOKENS = j.usage ? (j.usage.input_tokens || 0) + (j.usage.output_tokens || 0) : 0;
  LAST_FINISH = j.stop_reason === 'max_tokens' ? 'length' : (j.stop_reason || '');
  const t = (j.content || []).filter(b => b.type === 'text').map(b => b.text || '').join('').trim();
  return /^```[\w-]*\n[\s\S]*\n```$/.test(t) ? t.replace(/^```[\w-]*\n/, '').replace(/\n```$/, '').trim() : t;   // an answer wrapped whole in a code fence
}
async function chatInner(system, user, onWait, opts){
  if (useClaude()){
    try { return await chatClaude(system, user, onWait, opts); }
    catch (e){
      // a wrong key, an empty account or a long outage: Groq takes over (if there is a key), and the reason is said once
      const hard = e.status === 401 || e.status === 403 || e.credit;
      if (!CFG.sttKey || !(hard || e.net || e.status === 429 || e.status === 529 || e.status >= 500)) throw e;
      if (hard){ CFG.claudeDown = Date.now() + 30 * 60000; saveCfg(); }
      toast((e.status === 401 || e.status === 403 ? 'Klucz Claude nie działa' : e.credit ? 'Na koncie Claude skończyły się środki' : 'Claude chwilowo nie odpowiada') + '. Tym razem pisze model z Groq', 6000);
      if (opts && typeof opts.small === 'function') user = opts.small();     // the material cut to what Groq takes
    }
  }
  const c = llmConf(), imgs = (opts && opts.images) || [], think = (opts && opts.think) || false;
  const content = imgs.length ? [{type:'text', text:user}, ...imgs.map(u => ({type:'image_url', image_url:{url:u}}))] : user;
  const body = {model:imgs.length ? opts.model : activeModel(c.model), messages:[{role:'system', content:system}, {role:'user', content}], temperature:0.2};
  tuneBody(body, think);
  if (opts && opts.out) body.max_completion_tokens = Math.max(2500, Math.min(opts.out, 7800 - estTokens(system + user)));
  const need = estTokens(system + user) + imgs.length * ((opts && opts.imgTok) || 2100) + ((opts && opts.out) || 0);    // out: room kept for a long answer with reasoning
  let tries = 0, j;
  for (;;){
    await paceTokens(need, onWait);
    const slot = {t:Date.now(), n:need}; TOK_WINDOW.push(slot);
    try {
      j = await api(c.base, c.key, '/chat/completions', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)});
      LAST_TOKENS = j.usage && j.usage.total_tokens || 0; if (LAST_TOKENS) slot.n = LAST_TOKENS;
      break;
    } catch (e){
      const i = TOK_WINDOW.indexOf(slot); if (i >= 0) TOK_WINDOW.splice(i, 1);
      // a model Groq has switched off (404, or 400 "decommissioned"): the next one from the chain takes over, also for the main model
      const gone = !imgs.length && (e.status === 404 || (e.status === 400 && /decommission|no longer supported|does not exist|model_not_found/i.test(e.message)));
      if (gone){
        CFG.exhausted = CFG.exhausted || {}; CFG.exhausted[body.model] = Date.now() + 24 * 3600000; saveCfg();
        const next = activeModel(c.model);
        if (next !== body.model && !(CFG.exhausted[next] > Date.now())){
          if (body.model === c.model) toast('Model ' + c.model.split('/').pop() + ' nie jest już dostępny. Notatki pisze model zapasowy (' + next.split('/').pop() + ') – zmień model w ustawieniach', 6000);
          body.model = next; tuneBody(body, think); continue;
        }
        e.message = 'Model notatek „' + c.model + '” nie jest już dostępny u dostawcy. Wybierz inny w ustawieniach („Zapisz i sprawdź” pokaże listę).'; throw e;
      }
      if (e.status === 400 && (body.temperature !== undefined || body.reasoning_effort)){ delete body.temperature; delete body.reasoning_effort; continue; }
      if (imgs.length && (e.status === 400 || e.status === 404)){ e.message = 'Model ' + body.model + ' nie przyjął zrzutu ekranu (' + e.message + '). Wklej tekst zamiast zrzutu.'; throw e; }
      if (e.status === 429 && !e.daily && ++tries <= 8){
        const w = Math.max(e.retryAfter || 0, 5) + 1;
        onWait && onWait(Math.ceil(w)); await sleep(w * 1000); continue;
      }
      if (e.status === 429 && e.daily && imgs.length){ e.message = 'Wyczerpany dzienny limit modelu, który czyta zrzuty. Wklej tekst zamiast zrzutu albo spróbuj jutro.'; throw e; }
      if (e.status === 429 && e.daily){
        CFG.exhausted = CFG.exhausted || {}; CFG.exhausted[body.model] = Date.now() + Math.max(waitFromMsg(e.message) * 1000, 15 * 60000); saveCfg();
        const next = activeModel(c.model);
        if (next !== body.model && !(CFG.exhausted[next] > Date.now())){
          body.model = next; tuneBody(body, think); tries = 0;
          toast('Model notatek wyczerpał dzienny limit. Notatki pisze teraz model zapasowy (' + next.split('/').pop() + ')', 4000);
          continue;
        }
        e.message = (chainFor(c.model).length > 1 ? 'Wyczerpany dzienny limit wszystkich modeli notatek w Groq.' : 'Wyczerpany dzienny limit notatek w Groq.') + ' Transkrypcja jest zapisana, notatki dokończysz po odnowieniu limitu albo z innym modelem w ustawieniach.';
      }
      throw e;
    }
  }
  let t = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content || '';
  if (Array.isArray(t)) t = t.map(p => p.text || '').join('');
  LAST_MODEL = body.model; LAST_FINISH = j.choices && j.choices[0] && j.choices[0].finish_reason || '';
  return String(t).replace(/<think>[\s\S]*?<\/think>/g, '').replace(/^[\s\S]*<\/think>/, '').trim();
}
let LAST_MODEL = '', LAST_TOKENS = 0, LAST_FINISH = '';

/* ================= transcription ================= */
const HALLU = [
  /napisy (stworzone|wykonane|przygotowane) przez[^.!?\n]{0,60}[.!?]?/gi, /amara\.org/gi,
  /dzi[eę]kuj[eę](my)? za (ogl[aą]danie|uwag[eę] i do zobaczenia)[.!]?/gi, /zapraszam(y)? do subskry\w+[^.!?\n]{0,40}[.!?]?/gi,
  /do zobaczenia w (kolejnym|nast[eę]pnym) (odcinku|filmie)[.!]?/gi, /zdj[eę]cia i monta[zż][^.!?\n]{0,40}[.!?]?/gi
];
function cleanText(t, prompt){
  t = String(t || '').replace(/\s+/g, ' ').trim();
  for (const re of HALLU) t = t.replace(re, ' ');
  t = t.replace(/((?:[\p{L}\d][\p{L}\d ,'-]{2,50}?[.!?,]?\s))\1{4,}/gu, '$1');
  t = t.replace(/\s+/g, ' ').trim();
  if (prompt && t && prompt.includes(t) && t.length > 20) return '';
  if (/^[\s.,!?…-]*$/.test(t)) return '';
  if (/^(dzi[eę]kuj[eę]\.?|tak\.?|no\.?|mhm\.?)$/i.test(t)) return '';
  return t;
}
function encodeWav(int16, rate){
  const buf = new ArrayBuffer(44 + int16.length * 2), v = new DataView(buf);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + int16.length * 2, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, int16.length * 2, true);
  new Int16Array(buf, 44).set(int16);
  return new Blob([buf], {type:'audio/wav'});
}
function downTo16k(f32, inRate, st){
  const ratio = inRate / 16000, out = [];
  for (let i = 0; i < f32.length; i++){
    st.acc += f32[i]; st.cnt++; st.pos += 1;
    if (st.pos >= ratio){ const s = Math.max(-1, Math.min(1, st.acc / st.cnt)); out.push(s < 0 ? s * 0x8000 : s * 0x7FFF); st.acc = 0; st.cnt = 0; st.pos -= ratio; }
  }
  return Int16Array.from(out);
}
async function blobToWav(blob, ctx){
  const own = !ctx; const AC = window.AudioContext || window.webkitAudioContext; ctx = ctx || new AC();
  try {
    const ab = await blob.arrayBuffer();
    const audio = await new Promise((res, rej) => { const p = ctx.decodeAudioData(ab, res, rej); if (p && p.catch) p.catch(rej); });
    return encodeWav(downTo16k(audio.getChannelData(0), audio.sampleRate, {acc:0, cnt:0, pos:0}), 16000);
  } finally { if (own) try { ctx.close(); } catch {} }
}

/* ================= recorder ================= */
class Rec {
  constructor(onSegment, onLevel, opts){ this.opts = opts || {}; this.fullPart = 0; this.onSegment = onSegment; this.onLevel = onLevel; this.n = 0; this.pcm = []; this.ds = {acc:0, cnt:0, pos:0}; this.hist = []; }
  pickMime(){
    const c = isIOS ? ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'] : ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
    if (typeof MediaRecorder === 'undefined') return '';
    return c.find(m => { try { return MediaRecorder.isTypeSupported(m); } catch { return false; } }) || '';
  }
  async start(){
    this.stream = await navigator.mediaDevices.getUserMedia({audio:{channelCount:1, echoCancellation:false, noiseSuppression:false, autoGainControl:true}});
    const AC = window.AudioContext || window.webkitAudioContext; this.ctx = new AC(); try { await this.ctx.resume(); } catch {}
    this.src = this.ctx.createMediaStreamSource(this.stream);
    this.an = this.ctx.createAnalyser(); this.an.fftSize = 2048; this.src.connect(this.an); this.buf = new Float32Array(this.an.fftSize);
    this.mime = this.pickMime();
    const want = CFG.audioMode === 'auto' ? (CFG.autoWav ? 'wav' : 'mr') : CFG.audioMode;
    this.mode = (want === 'mr' && this.mime) ? 'mr' : 'wav';
    const d = dbg(); this.minSeg = (d.minSeg || 22) * 1000; this.maxSeg = (d.maxSeg || 38) * 1000;
    this.segT0 = Date.now(); this.segPeak = 0; this.quietMs = 0;
    if (this.mode === 'mr') this.newMR(); else this.startPcm();
    if (this.opts.full) this.startFull();
    this.timer = setInterval(() => this.tick(), 100);
  }
  // conversations: one continuous file (in 10 s pieces saved as they come) so voices can be told apart later
  startFull(){
    const mime = this.mime || this.pickMime(); if (!mime){ this.opts.full({part:this.fullPart, failed:true}); return; }
    try {
      const fr = new MediaRecorder(this.stream, {mimeType:mime, audioBitsPerSecond:32000}), part = this.fullPart; let n = 0;
      this.opts.full({part, start:true, t0:Date.now(), mime});
      fr.ondataavailable = e => { if (e.data && e.data.size) this.opts.full({part, n:n++, blob:e.data, mime}); };
      fr.start(10000); this.fr = fr;
    } catch { this.fr = null; this.opts.full({part:this.fullPart, failed:true}); }
  }
  stopFull(){
    return new Promise(res => { const fr = this.fr; this.fr = null; if (!fr || fr.state === 'inactive') return res(); fr.onstop = () => setTimeout(res, 50); try { fr.stop(); } catch { res(); } setTimeout(res, 2500); });
  }
  newMR(){
    const mr = new MediaRecorder(this.stream, {mimeType:this.mime, audioBitsPerSecond:32000}); const chunks = [];
    mr.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
    mr.start(); this.mr = mr; this.chunks = chunks;
  }
  startPcm(){
    if (this.sp) return;
    this.sp = this.ctx.createScriptProcessor(4096, 1, 1); this.src.connect(this.sp);
    const g = this.ctx.createGain(); g.gain.value = 0; this.sp.connect(g); g.connect(this.ctx.destination);
    this.sp.onaudioprocess = e => { if (this.mode !== 'wav' || this.stopped || this.paused) return; this.pcm.push(downTo16k(e.inputBuffer.getChannelData(0), this.ctx.sampleRate, this.ds)); };
  }
  tick(){
    if (this.stopped) return;
    if (this.paused){ this.onLevel && this.onLevel(0); return; }
    let rms = 0;
    try { this.an.getFloatTimeDomainData(this.buf); let s = 0; for (let i = 0; i < this.buf.length; i++) s += this.buf[i] * this.buf[i]; rms = Math.sqrt(s / this.buf.length); } catch {}
    this.hist.push(rms); if (this.hist.length > 120) this.hist.shift();
    if (rms > this.segPeak) this.segPeak = rms;
    const sorted = [...this.hist].sort((a, b) => a - b), floor = sorted[Math.floor(sorted.length * 0.1)] || 0, top = sorted[Math.floor(sorted.length * 0.9)] || 0;
    const quiet = rms < floor + 0.25 * (top - floor) + 1e-5;
    this.quietMs = quiet ? this.quietMs + 100 : 0;
    this.onLevel && this.onLevel(rms);
    const el = Date.now() - this.segT0;
    if (el >= this.maxSeg || (el >= this.minSeg && this.quietMs >= 300)) this.rotate(false);
  }
  rotate(final){
    const t1 = Date.now(), seg = {idx:this.n++, t0:this.segT0, t1, peak:this.segPeak, important:!!this.important};
    this.segT0 = t1; this.segPeak = 0; this.quietMs = 0; this.important = false;
    return new Promise(resolve => {
      if (this.mode === 'mr'){
        const old = this.mr, chunks = this.chunks, mime = this.mime; let late = false;
        if (!final && !this.toWav){ try { this.newMR(); } catch { late = true; } }
        old.onstop = () => {
          if (late && !this.stopped){ try { this.newMR(); } catch {} }
          const blob = new Blob(chunks, {type:mime.split(';')[0]});
          if (!final && !this.stopped && blob.size < 2000 && (seg.t1 - seg.t0) > 10000) this.switchToWav();
          this.onSegment({...seg, blob, ext: mime.includes('mp4') ? 'mp4' : mime.includes('ogg') ? 'ogg' : 'webm'}); resolve();
        };
        try { old.stop(); } catch { resolve(); }
        if (this.toWav && !final){ this.mode = 'wav'; this.toWav = false; this.startPcm(); }
      } else {
        const parts = this.pcm; this.pcm = []; let len = 0; for (const p of parts) len += p.length;
        const all = new Int16Array(len); let o = 0; for (const p of parts){ all.set(p, o); o += p.length; }
        if (len > 1600) this.onSegment({...seg, blob:encodeWav(all, 16000), ext:'wav'}); resolve();
      }
    });
  }
  switchToWav(){ if (this.mode === 'wav' || this.stopped) return; this.toWav = true; this.rotate(false); }
  async pause(){
    if (this.paused || this.stopped) return;
    this.paused = true; if (this.fr && this.fr.state === 'recording'){ try { this.fr.pause(); } catch {} } await this.rotate(true);
  }
  resume(){
    if (!this.paused || this.stopped) return;
    this.paused = false; this.segT0 = Date.now(); this.segPeak = 0; this.quietMs = 0; this.pcm = [];
    if (this.fr && this.fr.state === 'paused'){ try { this.fr.resume(); } catch {} }
    if (this.mode === 'mr'){ try { this.newMR(); } catch { this.mode = 'wav'; this.startPcm(); } }
  }
  // the fragment being recorded right now (up to the tap) is marked as important
  markImportant(){
    this.important = true;
    if (!this.paused && Date.now() - this.segT0 > 4000) this.rotate(false);
  }
  // iOS cuts the microphone of home-screen apps when the screen locks: take it again and carry on
  async restart(){
    clearInterval(this.timer);
    const wasMr = this.mode === 'mr';
    if (!this.paused){ try { await Promise.race([this.rotate(true), sleep(1500)]); } catch {} }
    if (this.opts.full){ await this.stopFull(); this.fullPart++; }
    try { this.stream.getTracks().forEach(t => t.stop()); } catch {}
    try { if (this.sp) this.sp.disconnect(); this.ctx.close(); } catch {}
    this.sp = null; this.pcm = []; this.paused = false; this.stopped = false; this.mr = null;
    await this.start();
    if (!wasMr && this.mode === 'mr'){ this.mode = 'mr'; }
  }
  async resumeIfNeeded(){
    if (this.stopped) return true;
    try { if (this.ctx.state !== 'running') await this.ctx.resume(); } catch {}
    const tr = this.stream.getAudioTracks()[0];
    if (!tr || tr.readyState === 'ended'){ return false; }
    if (this.mode === 'mr' && this.mr && this.mr.state === 'paused'){ try { this.mr.resume(); } catch {} }
    return true;
  }
  async stop(){
    clearInterval(this.timer); await this.rotate(true); this.stopped = true;
    if (this.opts.full) await this.stopFull();
    try { this.stream.getTracks().forEach(t => t.stop()); } catch {}
    try { if (this.sp) this.sp.disconnect(); this.ctx.close(); } catch {}
  }
}

/* ================= session ================= */
let R = null; // active recording session
let wake = null;
async function wakeOn(){ try { if ('wakeLock' in navigator){ wake = await navigator.wakeLock.request('screen'); } } catch {} }
function wakeOff(){ try { wake && wake.release(); } catch {} wake = null; }

const SYS_NOTES = `Robisz notatki z wykładu akademickiego na żywo. Dostajesz kolejny fragment automatycznej transkrypcji, listę nagłówków, które już są w notatkach, i końcówkę dotychczasowych notatek. Transkrypcja zawiera błędy rozpoznawania mowy, urwane zdania i głosy z sali.

Najważniejsza zasada: zapisuj wyłącznie to, co wykładowca powiedział w tym fragmencie. Nie dopisuj pojęć, definicji, przepisów, przykładów, nazwisk ani wniosków, których w nim nie ma, nawet jeśli pasują do tematu i wydają się oczywiste. Gdy wykładowca tylko zapowiada temat albo mówi ogólnie, zapisz to ogólnie, a nie rozwinięcie z własnej wiedzy. Nie dopowiadaj też okoliczności, których nie wypowiedział wprost.

Forma:
- Markdown po polsku. Każdy nowy temat zaczynaj nagłówkiem "## ". Gdy wykładowca przechodzi do czegoś innego, na przykład z przykładu do spraw organizacyjnych albo do nowego zagadnienia, daj nowy nagłówek. Nie rób nagłówków w postaci punktu zakończonego dwukropkiem.
- Pod nagłówkiem zwięzłe punkty "- ", podpunkty z wcięciem dwóch spacji. Termin, który wykładowca definiuje, pogrub **tak**.
- Zapisuj tezy, definicje, podziały i wyliczenia, przykłady, przepisy, daty, nazwiska oraz wskazówki co do egzaminu, zaliczenia i literatury.
- Pomijaj rozmowy z sali, żarty bez znaczenia, sprawy techniczne i powtórzenia.
- Popraw błąd transkrypcji tylko wtedy, gdy z kontekstu jasno wynika, jakie słowo padło. Gdy nie wiadomo, zostaw słowo w brzmieniu z transkrypcji i dopisz "(?)". Nie zgaduj.
- Gdy zdanie w transkrypcji jest tak zniekształcone, że jego sens jest niepewny, nie odtwarzaj go po swojemu. Zapisz krótko, czego dotyczyło, i dopisz "(niewyraźne w nagraniu)".
- Jednostki i liczby zapisuj dokładnie tak, jak padły. Nie zamieniaj promili (‰) na procenty (%) ani odwrotnie.
- Przeczenia i wyjątki („nie dotyczy”, „wyłącznie dla”, „chyba że”, „oprócz”) zapisuj dokładnie tak, jak padły. Nie odwracaj ich sensu.
- Nie uzupełniaj wyliczeń. Jeśli wykładowca zapowiada na przykład trzy elementy, a w tym fragmencie padły dwa, zapisz dwa. Jeśli fragment kontynuuje wyliczenie z końcówki notatek, kontynuuj je zamiast zaczynać nowe.
- Nie powtarzaj tego, co już jest w notatkach. Jeśli fragment ciągnie ostatni temat, dopisz same punkty bez nagłówka. Jeśli wykładowca wraca do tematu, który ma już nagłówek na liście, użyj dokładnie tego samego nagłówka (aplikacja połączy te części) i zapisz tylko nowe informacje.
- Tekst między ⟦WAŻNE⟧ a ⟦/WAŻNE⟧ użytkownik oznaczył w trakcie wykładu jako ważny. Zapisz z niego wszystkie konkretne informacje i zacznij każdy taki punkt od **Ważne:**. Samych znaczników nie przepisuj.
- Jeśli w tym fragmencie wykładowca zapowiada konkretne wydarzenie (kolokwium, egzamin, test, kartkówka, termin oddania pracy, odwołane albo przeniesione zajęcia, konsultacje, dodatkowe zajęcia poza planem), zapisz je normalnie w notatkach, a dodatkowo na samym końcu odpowiedzi dopisz osobną linię: @termin RRRR-MM-DD GG:MM | krótki opis. Datę ustal na podstawie daty wykładu, także gdy padło na przykład „za tydzień” albo „w przyszły czwartek”. Godzinę pomiń, jeśli nie padła. Gdy dzień nie padł, napisz „@termin bez daty | opis”. Nie twórz takich linii dla wydarzeń, które już minęły, dla przykładów z wykładu ani dla kolejnych zwykłych zajęć z tego przedmiotu w ich stałym terminie („widzimy się za tydzień”, „na następnym wykładzie”) – student zna plan zajęć.
- Zwróć wyłącznie ciąg dalszy notatek, bez wstępów i komentarzy. Jeśli fragment nie zawiera treści merytorycznej ani terminów, albo wszystko już jest w notatkach, zwróć dokładnie: BRAK`;
const STYLE_NAUKA = `

Styl notatek: tryb nauki. Oprócz zwykłych punktów używaj poniższych bloków tam, gdzie treść wykładu na to pozwala. Każda linia bloku zaczyna się od "> ", a bloki oddzielaj pustą linią.
- Definicja podana przez wykładowcę: "> [!DEF] **pojęcie** – definicja (przepis, jeśli padł)". Jedna definicja w jednym bloku.
- Przesłanki, elementy, warunki albo etapy wymienione przez wykładowcę: pierwsza linia "> [!PRZ] Przesłanki" (albo „Elementy”, „Warunki”, „Etapy” – tak jak u wykładowcy), potem "> 1. …", "> 2. …". Tylko te, które padły.
- Przykład podany przez wykładowcę: "> [!EX] treść przykładu". Nigdy nie wymyślaj przykładów.
- Wskazówka co do egzaminu lub kolokwium albo coś, co wykładowca wyraźnie podkreślił jako ważne lub często mylone: "> [!EGZ] treść".
- Gdy wykładowca porównuje dwa albo więcej pojęć według tych samych cech, dodaj tabelę Markdown: wiersz nagłówka, wiersz "|---|---|", potem wiersze z cechami. Tylko cechy, które padły; najwyżej 4 kolumny.
- Na końcu tego, co zapisałeś z fragmentu, dodaj 1–3 pytania kontrolne, każde w osobnej linii: "?? pytanie || krótka odpowiedź". Pytania i odpowiedzi tylko z treści tego fragmentu. Gdy fragment jest za krótki na sensowne pytanie, pomiń je.
- Każda informacja o egzaminie, kolokwium, zakresie materiału albo warunkach zaliczenia idzie do bloku [!EGZ]. Blok [!EGZ] tylko wtedy, gdy wykładowca sam o tym powiedział (np. „to będzie na egzaminie”, „proszę to zapamiętać”). Nigdy nie zgaduj, co może być na egzaminie, i nie pisz zdań typu „Na egzaminie może pojawić się…”. Zapowiedzi spotkań i spraw organizacyjnych nie są blokiem [!EGZ].
- Gdy wykładowca zestawia dwa albo więcej stanowisk, nurtów, funkcji czy pojęć i mówi, czym się różnią, zrób z tego tabelę zamiast osobnych akapitów.
- Treść zapisana w bloku albo tabeli nie powtarza się w zwykłych punktach. Nie zapowiadaj bloku punktem typu „Funkcje kary:” – od razu daj blok.
- Pytania kontrolne mają sprawdzać rozumienie treści merytorycznej: pojęcia, przesłanki, funkcje, różnice, uzasadnienia („czym różni się…”, „dlaczego…”, „jakie są przesłanki…”). Nie zadawaj pytań o sprawy organizacyjne, źródła materiałów, strony internetowe, tytuły filmów ani szczegóły anegdot. Nie pytaj o liczby, daty i procenty z przykładów, statystyk czy ćwiczeń (np. „jaką datę podano w przykładzie”), chyba że wykładowca kazał je zapamiętać – jak progi i terminy z przepisów. Najwyżej 2 pytania na fragment. Gdy w fragmencie nie ma treści merytorycznej, nie dodawaj pytań.
- Nie zamieniaj wszystkiego w bloki: blok tylko tam, gdzie pasuje, a resztę zapisuj zwykłymi punktami "- ".`;
const noteStyle = L => ((CFG.courses[L.course] || {}).style) || CFG.noteStyle || 'nauka';
const notesSys = L => isTalk(L) ? SYS_TALK : SYS_NOTES + (noteStyle(L) === 'nauka' ? STYLE_NAUKA : '');
function trIndexAt(L, off){ const t = L.transcript || []; let c = 0; for (let i = 0; i < t.length; i++){ c += entryText(L, t[i]).length + (i ? 1 : 0); if (c > off) return i; } return Math.max(0, t.length - 1); }
const trMark = (L, from, len) => '⟦t:' + trIndexAt(L, from) + '-' + trIndexAt(L, from + Math.max(0, len - 1)) + '⟧';
const SYS_SUM = `Dostajesz notatki z jednego wykładu. Korzystaj wyłącznie z nich: nie dodawaj definicji, pojęć ani faktów, których w notatkach nie ma. Odpowiedz po polsku dokładnie w tym układzie, bez pogrubień w pierwszej linii:
TEMAT: <temat wykładu w maksymalnie 8 słowach>
## Najważniejsze
- 5 do 8 punktów z najważniejszymi tezami wykładu
## Do zapamiętania
- najwyżej 8 punktów: definicje i terminy, które padły w notatkach, zapowiedzi egzaminu i kolokwiów oraz zalecana literatura; treść każdego punktu notatek zaczynającego się od **Ważne:** musi się tu znaleźć, ale bez przedrostka „Ważne:”; nie powtarzaj punktów z sekcji Najważniejsze; jeśli nic takiego nie ma, pomiń całą tę sekcję
## Terminy
- RRRR-MM-DD GG:MM | opis (godzinę pomiń, jeśli nie padła): tylko zapowiedziane w notatkach kolokwia, egzaminy, testy, terminy oddania prac oraz odwołane, przeniesione albo dodatkowe zajęcia, z datą; bez kolejnych zwykłych zajęć w stałym terminie; datę ustal na podstawie daty wykładu, a jeśli dzień nie padł, napisz „bez daty | opis”; jeśli żadnych terminów nie było, pomiń całą tę sekcję`;
function notesUser(L, take){
  const heads = [...String(L.notes || '').matchAll(/^#{1,3}\s+(.+)$/gm)].map(m => '- ' + m[1].trim());
  const ld = new Date(L.startedAt);
  return 'Przedmiot: ' + L.course + '\nData wykładu: ' + ymd(ld) + ' (' + ld.toLocaleDateString('pl-PL', {weekday:'long'}) + ')' +
    '\n\nNagłówki już w notatkach:\n' + (heads.length ? heads.join('\n') : '(jeszcze brak)') +
    '\n\nKońcówka dotychczasowych notatek (tylko dla ciągłości):\n"""\n' + (L.notes ? stripMarks(L.notes).slice(-1200) : '(jeszcze brak)') + '\n"""' +
    '\n\nNowy fragment transkrypcji:\n"""\n' + take.trim() + '\n"""';
}

/* ---------- words for speech recognition, taken from the subject's slides and textbook ---------- */
// Whisper spells unusual words better when they are in the prompt, so the terms from the slides go there before the lecture starts.
const STT_TERMS = Object.create(null);
const TERM_STOP = new Set(('ktorych ktorym ktorego ktorej poniewaz miedzy przypadku przypadkach rowniez zgodnie natomiast dlatego wszystkie wszystkich wszystko innych innego inne swoje swoich zawsze sposob sposobu podstawie wzgledu zakresie dotyczy dotyczace dotyczacych wykladu wyklad wyklady slajd slajdy prezentacja literatura pytania pytanie dziekuje dziekujemy uwage uwagi przyklad przyklady przykladowo zobacz strona strony takze bardziej mniej wiecej pomiedzy jednak jezeli jesli kiedy ktory ktora ktore ktorzy ktora takich takiej takiego tego temu tymi tych oraz albo lub czyli ponadto zatem wobec sobie siebie jakie jaki jaka jakich mozna moze musi musza powinien powinna bedzie beda byly bylo zostac zostal zostala zostaly ustawa ustawy ustawie rozdzial rozdzialu zasada zasady zasadzie ochrona ochrony ochronie powyzej ponizej uzyciu poziom poziomy poziomu sprawie sprawy organu organow organy prawie prawem prawny prawna prawne prawnych wynosi wynika wyniku dotyczacej podmiot podmioty podmiotu podmiotow przepis przepisy przepisow przepisu przepisie przypadek przykladu rodzaje rodzaj rodzajow definicja definicje pojecie pojecia elementy element warunki warunek skutki skutek charakter funkcje funkcja').split(' '));
// The lecture's own deck; before it is known, all the subject's unattached decks (newest six), so the right one is among them.
function termSources(course, L){
  const own = L && slidesFor(L);
  const sl = own ? [own] : freeSlides(course).sort((a, b) => b.added - a.added).slice(0, 6);
  return {sl, bk:MATS.filter(m => m.course === course && m.kind === 'book')};
}
async function sttTerms(course, L){
  const {sl, bk} = termSources(course, L);
  if (!sl.length && !bk.length) return [];
  const key = course + '|' + sl.map(m => m.id).join(',') + '|' + bk.map(m => m.id).join(',');
  if (Object.hasOwn(STT_TERMS, key)) return STT_TERMS[key];
  let out = [];
  try { out = buildTerms(sl.length ? await matChunks(sl.map(m => m.id)) : [], bk.length ? await matChunks(bk.map(m => m.id)) : []); } catch {}
  return (STT_TERMS[key] = out);
}
const termKey = w => fold(w).slice(0, 7);
function buildTerms(slides, book){
  const WORD = /[\p{Lu}\p{Ll}][\p{Lu}\p{Ll}-]*[\p{Lu}\p{Ll}]|(?:[a-ząćęłńóśźż]{1,4}\.){2,4}/gu;
  const words = t => String(t || '').match(WORD) || [];
  const ok = w => {
    if (/\./.test(w)) return w.length >= 4;                       // k.p.a., k.c.
    if (/^\p{Lu}{2,6}$/u.test(w)) return true;                    // WSA, KRS, TSUE
    const f = fold(w); return f.length >= 6 && !STOP.has(f) && !TERM_STOP.has(f);
  };
  const df = new Map();                                           // in how many textbook passages a word appears
  for (const c of book){ const seen = new Set(words((c.head || '') + ' ' + c.text).map(termKey)); seen.forEach(k => df.set(k, (df.get(k) || 0) + 1)); }
  const N = book.length, C = new Map();
  const rare = k => { const d = df.get(k) || 0; return N >= 20 && d / N > 0.45 ? 0 : d ? 1 + Math.log(N / d) / 4 : 1; };   // words in almost every passage are ordinary words
  const add = (k, surf, wt, n) => {
    const e = C.get(k) || {k, s:0, n:0, forms:new Map(), parts:null};
    e.s += wt; e.n += n; e.forms.set(surf, (e.forms.get(surf) || 0) + 1); C.set(k, e); return e;
  };
  // words, and two-word terms ("decyzja administracyjna", "danych osobowych") from each line
  const line = (text, wt) => {
    const ms = [...String(text || '').matchAll(WORD)], ws = ms.map(m => m[0]);
    // a pair only from words standing right next to each other: "Koncesja, zezwolenie" or "danych … w administracji" are not terms
    const next = i => ms[i + 1] && /^\s+$/.test(text.slice(ms[i].index + ms[i][0].length, ms[i + 1].index)) ? ws[i + 1] : null;
    ws.forEach((w, i) => {
      if (!ok(w)) return;
      const k = termKey(w), r = rare(k) || (wt >= 3 ? 1 : 0); if (!r) return;      // a word from a slide title stays even when the book is full of it
      // a capital letter only at the start of a line says nothing; keep capitals of names and abbreviations
      const surf = i === 0 && /^\p{Lu}\p{Ll}/u.test(w) ? w.toLowerCase() : w;
      add(k, surf, wt * r * (i && /^\p{Lu}/u.test(w) ? 1.3 : 1), 1);
      const v = next(i);
      if (v && ok(v) && !/\./.test(w + v)){
        const k2 = termKey(v), r2 = rare(k2) || (wt >= 3 ? 1 : 0); if (!r2) return;
        const e = add(k + ' ' + k2, (i === 0 && /^\p{Lu}\p{Ll}/u.test(w) ? w.toLowerCase() : w) + ' ' + v, wt * (r + r2) / 2 * 1.2, 1); e.parts = [k, k2]; if (wt >= 3) e.title = true;
      }
    });
  };
  if (slides.length){
    for (const c of slides){
      if (SKIP_SLIDE.test(fold(c.title || ''))) continue;
      line(c.title, 3);
      String(c.text || '').split('\n').slice(c.title ? 1 : 0).forEach(t => line(t, 1));
    }
  } else [...new Set(book.map(c => c.head).filter(Boolean))].forEach(h => line(h, 1));
  const form = e => {
    const fs = [...e.forms.entries()].sort((a, b) => b[1] - a[1]).map(x => x[0]);
    const f = fs.find(x => x === x.toLowerCase()) || fs[0];
    return f.length > 6 && f === f.toUpperCase() ? f.toLowerCase() : f;
  };
  const min = slides.length ? 2 : 1;
  // a two-word term counts when it repeats or is a slide title; then its single words are not listed again
  const pairs = [...C.values()].filter(e => e.parts && (e.n >= 2 || e.title) && e.s >= min);
  const used = new Set(pairs.flatMap(e => e.parts));
  const singles = [...C.values()].filter(e => !e.parts && e.s >= min && !used.has(e.k));
  return [...pairs, ...singles].sort((a, b) => b.s - a.s).slice(0, 40).map(form);
}
function termPrompt(L, hints, auto){
  const have = fold(hints);
  const list = [hints, ...auto.filter(t => !have.includes(fold(t)))].filter(Boolean).join(', ');
  if (!list) return '';
  let head = 'Wykład: ' + L.course + '. Terminy: ' + list;
  if (head.length > 280){ const cut = head.lastIndexOf(',', 280); head = head.slice(0, cut > 60 ? cut : 280); }
  return head + '.';
}
async function fillAutoTerms(){
  const el = $('#autoterms'), c = (($('#course') || {}).value || '').trim(); if (!el) return;
  const t = c ? await sttTerms(c, null) : [];
  if (!$('#autoterms') || (($('#course') || {}).value || '').trim() !== c) return;
  el.hidden = !t.length;
  el.textContent = t.length ? 'Z materiałów przedmiotu dopiszę też: ' + t.slice(0, 14).join(', ') + (t.length > 14 ? ' i ' + (t.length - 14) + ' innych' : '') + '.' : '';
}
async function transcribeSeg(seg, L, ctx){
  L = L || R.lecture; ctx = ctx || R || {};
  const hints = ((CFG.courses[L.course] || {}).hints || '').trim();
  // Groq accepts at most 224 prompt tokens: keywords first (they matter most), then a short tail of the transcript.
  // Keywords: the ones typed for the subject, then terms from the slides and the textbook.
  if (R && R.lecture === L && !R.virtual) autoDecksLive(L);
  const head = termPrompt(L, hints, isTalk(L) ? [] : await sttTerms(L.course, L));
  const tail = transcriptText(L).slice(-Math.max(0, 380 - head.length)).replace(/^\S*\s/, '');
  const prompt = [head, tail].filter(Boolean).join(' ').trim();
  const send = (blob, ext, usePrompt = true) => {
    const fd = new FormData(); fd.append('file', new File([blob], 'fragment.' + ext, {type:blob.type || 'application/octet-stream'}));
    fd.append('model', CFG.sttModel); if (CFG.lang) fd.append('language', CFG.lang);
    const whisper = /whisper/i.test(CFG.sttModel); fd.append('response_format', whisper ? 'verbose_json' : 'json'); if (whisper) fd.append('temperature', '0');
    if (prompt && usePrompt) fd.append('prompt', prompt);
    return api(CFG.sttBase, CFG.sttKey, '/audio/transcriptions', {method:'POST', body:fd});
  };
  if (ctx.forceWav && seg.ext !== 'wav'){ try { seg.blob = await blobToWav(seg.blob, ctx.rec && !ctx.rec.stopped ? ctx.rec.ctx : null); seg.ext = 'wav'; } catch {} }
  let j;
  try { j = await send(seg.blob, seg.ext); }
  catch (e){
    if (e.status !== 400) throw e;
    // first suspect the prompt, only then the audio format
    try { j = await send(seg.blob, seg.ext, false); }
    catch (e2){
      if (e2.status !== 400 || seg.ext === 'wav') throw e2;
      const wav = await blobToWav(seg.blob, ctx.rec && !ctx.rec.stopped ? ctx.rec.ctx : null);
      j = await send(wav, 'wav', false);
      if (ctx.rec){ ctx.forceWav = true; CFG.autoWav = true; saveCfg(); ctx.rec.switchToWav(); }
    }
  }
  if (seg.wantSegs){ seg.segs = Array.isArray(j.segments) ? j.segments : null; seg.dur = +j.duration || 0; }      // files: rows keep their times
  let text = '';
  if (Array.isArray(j.segments) && j.segments.length) text = j.segments.filter(s => !(s.no_speech_prob > 0.7 && s.avg_logprob < -1)).map(s => s.text).join(' ');
  else text = j.text || '';
  text = cleanText(text, prompt);
  return text && seg.important ? IMP_OPEN + ' ' + text + ' ' + IMP_CLOSE : text;
}
const IMP_OPEN = '⟦WAŻNE⟧', IMP_CLOSE = '⟦/WAŻNE⟧';
async function persistSeg(seg, L){
  try {
    const data = await seg.blob.arrayBuffer();
    seg.key = L.id + ':' + seg.t0 + ':' + seg.idx;
    await DB.segPut({key:seg.key, lid:L.id, idx:seg.idx, t0:seg.t0, t1:seg.t1, peak:seg.peak, important:!!seg.important, ext:seg.ext, type:seg.blob.type, data});
  } catch {}
}
async function pump(){
  if (!R || R.pumping) return; R.pumping = true;
  while (R && R.queue.length && !R.dropQueue){
    const seg = R.queue[0];
    if (seg.peak < 0.0006 && !seg.important && !dbg().noSkip){ R.queue.shift(); R.skipped++; DB.segDel(seg.key); continue; }
    try {
      const text = await transcribeSeg(seg, R.lecture, R);
      R.queue.shift(); R.done++; R.netErr = '';
      if (text){ await DB.segToAudio(seg.key); R.lecture.transcript.push({t:Math.round((seg.t0 - R.lecture.startedAt) / 1000), text, a:seg.key}); DB.put(R.lecture); uiTranscript(); }
      else DB.segDel(seg.key);
      uiStatus(); maybeNotes(false);
    } catch (e){
      seg.tries = (seg.tries || 0) + 1; R.netErr = e.message; uiStatus();
      if ((e.status === 400 || e.status === 413 || e.status === 422) && seg.tries >= 2){ R.queue.shift(); R.failed++; DB.segDel(seg.key); continue; }
      await sleep(Math.min(30000, Math.max(e.retryAfter * 1000, 1500 * seg.tries)));
    }
  }
  // "finish without waiting": the fragments stay on the phone and are sent the next time the app opens
  if (R){ R.pumping = false; if (R.dropQueue){ R.left = R.queue.length; R.queue = []; } }
}
async function maybeNotes(force){
  if (!R || R.notesBusy) return; if (!force && R.notesHold && Date.now() < R.notesHold) return; const L = R.lecture; R.notesBusy = true;
  try {
    for (;;){
      const pending = transcriptText(L).slice(L.notedChars || 0);
      const d = dbg(), capChars = d.notesChars || 4200, everyMs = (d.notesEverySec || CFG.notesEveryMin * 60) * 1000;
      const due = pending.length >= capChars || (Date.now() - R.lastNotesAt >= everyMs && pending.length >= (d.notesMin || 500));
      if (!(force ? pending.trim().length >= 40 : due)) break;
      let take = pending;
      if (!force){ const cut = Math.max(pending.lastIndexOf('. '), pending.lastIndexOf('? '), pending.lastIndexOf('! ')); if (cut > pending.length * 0.5) take = pending.slice(0, cut + 1); }
      const user = notesUser(L, take);
      let add;
      try { add = await chat(notesSys(L), user, null, {effort:'low'}); R.notesErr = ''; }
      catch (e){ R.notesErr = e.message; uiStatus(); R.notesHold = Date.now() + (e.daily ? 3600000 : Math.max((e.retryAfter || 0) * 1000, 15000)); if (force && (R.notesTries = (R.notesTries || 0) + 1) < 4){ await sleep(Math.max((e.retryAfter || 0) * 1000, 2500)); continue; } break; }
      const mark = trMark(L, L.notedChars || 0, take.length);
      L.notedChars = (L.notedChars || 0) + take.length; R.lastNotesAt = Date.now();
      const sp = splitEvents(add); add = cleanStudy(sp.notes);
      const fresh = addAutoEvents(L, sp.events);
      if (fresh.length){ R.events = (R.events || 0) + fresh.length; const e = fresh[0]; toast('W kalendarzu: ' + (e.date ? evDate(e.date).toLocaleDateString('pl-PL', {day:'numeric', month:'short'}) + (e.time ? ' ' + e.time : '') : 'bez daty') + ' – ' + e.text + (fresh.length > 1 ? ' (+' + (fresh.length - 1) + ')' : ''), 4500); }
      if (add && !/^BRAK\.?$/i.test(add.trim())) L.notes = (L.notes ? L.notes + '\n\n' : '') + mark + '\n' + add.trim();
      await DB.put(L); uiNotes(); uiStatus();
    }
  } finally { if (R) R.notesBusy = false; }
}
function condenseNotes(md, max){
  if (md.length <= max) return md;
  const parts = md.split(/\n(?=#{1,4}\s)/), heads = parts.map(p => p.split('\n')[0]);
  const per = Math.max(200, Math.floor((max - heads.join('\n').length) / Math.max(1, parts.length)));
  return parts.map(p => {
    const lines = p.split('\n'), out = [lines[0]]; let used = 0;
    for (const l of lines.slice(1)){ if (used + l.length > per) break; out.push(l); used += l.length + 1; }
    return out.join('\n');
  }).join('\n').slice(0, max);
}
async function summarize(L){
  if (!L.notes || L.notes.length < 200) return;
  try {
    // one request must fit the free plan's per-minute token limit: condense long notes evenly, all sections kept
    const build = n => (isTalk(L) ? 'Rozmowa: ' + (L.topic || L.course) + '\nData rozmowy: ' : 'Przedmiot: ' + L.course + '\nData wykładu: ') + new Date(L.startedAt).toISOString().slice(0, 10) + ' (' + fmtDate(L.startedAt) + ')' + '\n\nNotatki' + (tidyNotes(L.notes).length > n ? ' (skrócone, każda sekcja zachowana)' : '') + ':\n"""\n' + condenseNotes(tidyNotes(L.notes), n) + '\n"""';
    const ask = n => chat(isTalk(L) ? SYS_TALK_SUM : SYS_SUM, build(n), null, {small:() => build(Math.min(n, 11000))});
    let out;
    try { out = await ask(room(11000, 40000)); }
    catch (e){ if (e.status === 413){ out = await ask(7000); } else throw e; }
    const TOPIC_RE = /^[\s#>*_-]*TEMAT[*_]*\s*[:：–-]\s*[*_]*\s*(.+)$/mi;
    const m = out.match(TOPIC_RE);
    if (m && !L.topic) L.topic = m[1].replace(/[*_]+/g, '').trim().replace(/[.]+$/, '').slice(0, 90);
    let sum = out.replace(TOPIC_RE, '').trim();
    const tm = sum.match(/^#{1,3}\s*Terminy\s*$([\s\S]*?)(?=^#{1,3}\s|(?![\s\S]))/mi);
    if (tm){
      addAutoEvents(L, tm[1].split('\n').map(x => parseEvLine(x, false)).filter(Boolean).slice(0, 12));
      sum = sum.replace(tm[0], '').trim();
    }
    L.summary = sum;
  } catch (e){ L.summaryErr = e.message; }
}
async function startRecording(course, hints, kind){
  if (R) return;
  const talk = kind === 'talk', title = (course || '').trim();
  course = talk ? 'Rozmowy' : (title || 'Wykład');
  if (!talk){ CFG.courses[course] = Object.assign(CFG.courses[course] || {}, {hints:(hints || '').trim()}); CFG.lastCourse = course; HOME_COURSE = course; saveCfg(); }
  const L = {id:'L' + Date.now().toString(36), course, topic:talk ? title : '', startedAt:Date.now(), endedAt:0, durationSec:0, transcript:[], notes:'', summary:'', notedChars:0, status:'recording'};
  if (talk){ L.kind = 'talk'; L.parts = []; L.fixedTopic = !!title; }
  R = {lecture:L, queue:[], done:0, skipped:0, failed:0, netErr:'', notesErr:'', lastNotesAt:Date.now(), tab:talk ? 'tr' : 'notes', forceWav:false, paused:false, pausedMs:0, marks:0};
  WAVE.length = 0;
  const sess = R;
  R.rec = new Rec(async seg => {
    if (seg.blob && (seg.blob.size > 800 || seg.important)){
      sess.persisting = (sess.persisting || 0) + 1;
      try { await persistSeg(seg, L); } finally { sess.persisting--; }
      if (R === sess && !sess.dropQueue){ sess.queue.push(seg); pump(); }
    }
    uiStatus();
  }, pushLevel, talk ? {full:async c => {
    sess.persisting = (sess.persisting || 0) + 1;
    try {
      if (c.failed){ L.fullFailed = true; DB.put(L); return; }
      if (c.start){ L.parts[c.part] = {t0:Math.max(0, (c.t0 - L.startedAt) / 1000), mime:c.mime}; await DB.put(L); return; }
      await DB.putIn('audio', {key:L.id + ':full:' + c.part + ':' + String(c.n).padStart(5, '0'), lid:L.id, full:true, part:c.part, n:c.n, type:c.mime.split(';')[0], data:await c.blob.arrayBuffer()});
    } finally { sess.persisting--; }
  }} : null);
  try { await R.rec.start(); }
  catch (e){ R = null; toast(e && e.name === 'NotAllowedError' ? 'Brak zgody na mikrofon. Zezwól w ustawieniach Safari.' : 'Nie udało się uruchomić mikrofonu: ' + (e && e.message || e), 5000); return; }
  LECT.unshift(L); await DB.put(L); wakeOn();
  try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch {}
  freeSpaceMb().then(mb => { if (mb !== null && mb < (dbg().lowMb || 40)) toast('Mało wolnego miejsca w pamięci przeglądarki (ok. ' + Math.max(0, Math.round(mb)) + ' MB). Godzina nagrania to ok. 15 MB – po zajęciach usuń stare nagrania w ustawieniach', 8000); });
  R.clock = setInterval(() => { if (!R) return; const s = recSeconds(); const t = $('#timer'); if (t) t.textContent = fmtDur(s); $('#bo-t').textContent = fmtDur(s); uiStatus(); if (!R.notesBusy && !isTalk(R.lecture)) maybeNotes(false); }, 1000);
  go('rec');
}
function recSeconds(){
  if (!R) return 0;
  return Math.max(0, (Date.now() - R.lecture.startedAt - R.pausedMs - (R.paused ? Date.now() - R.pauseStart : 0)) / 1000);
}
async function pauseRecording(){
  if (!R || R.paused || R.finishing) return;
  R.paused = true; R.pauseStart = Date.now(); uiRecState();
  try { await R.rec.pause(); } catch {}
}
async function resumeRecording(){
  if (!R || !R.paused || R.finishing) return;
  R.pausedMs += Date.now() - R.pauseStart; R.paused = false;
  try { if (R.rec.needRestart){ R.rec.needRestart = false; await R.rec.restart(); } else R.rec.resume(); }
  catch (e){ toast('Nie udało się wznowić mikrofonu. Kończę i zapisuję to, co jest.', 5000); stopRecording(); return; }
  uiRecState();
}
function markImportant(){
  if (!R || R.finishing) return;
  R.marks++; R.lecture.marks = (R.lecture.marks || 0) + 1;
  R.rec.markImportant();
  toast(R.paused ? 'Oznaczone. Obejmie pierwsze zdania po wznowieniu' : 'Oznaczone jako ważne: ostatnie ok. 30 sekund');
  uiStatus();
}
async function stopRecording(){
  if (!R || R.finishing) return; R.finishing = true; const L = R.lecture;
  clearInterval(R.clock); $('#blackout').classList.remove('on');
  if (R.paused){ R.pausedMs += Date.now() - R.pauseStart; R.paused = false; }
  L.endedAt = Date.now(); L.durationSec = Math.round((L.endedAt - L.startedAt - R.pausedMs) / 1000);
  uiFinish('Kończę nagranie…');
  try { await R.rec.stop(); } catch {}
  wakeOff(); pump();
  const t0 = Date.now();
  while (R.queue.length || R.pumping || R.persisting){ uiFinish('Rozpoznaję ostatnie fragmenty (' + R.queue.length + ')…' + (R.netErr ? '\n' + R.netErr : ''), Date.now() - t0 > 12000); await sleep(400); }
  if (isTalk(L)){
    L.status = 'interrupted'; L.talkState = {state:CFG.gladiaKey ? 'busy' : 'nokey'}; await DB.put(L);
    const id = L.id; R = null; go('lecture', id);
    diarizeTalk(L); return;
  }
  uiFinish('Dopisuję notatki…');
  while (R.notesBusy) await sleep(300);
  await maybeNotes(true);
  uiFinish('Robię podsumowanie…');
  await summarize(L);
  const left = transcriptText(L).slice(L.notedChars || 0).trim().length, waiting = R.left || 0;
  L.status = left >= 40 || waiting ? 'interrupted' : 'done'; await DB.put(L);
  let made = []; try { made = await autoDecks(L.course, null, true); } catch {}
  const id = L.id; R = null; go('lecture', id);
  if (made.length) setTimeout(() => toast(deckMsg(made), 5000), 4200);
  toast(waiting ? 'Zapisane. ' + waiting + ' ' + plural(waiting, 'fragment czeka', 'fragmenty czekają', 'fragmentów czeka') + ' na urządzeniu i wyślę je przy następnym otwarciu' : left >= 40 ? 'Zapisane, ale notatki są niepełne' : 'Notatki zapisane w archiwum', 4500);
}
const isStandalone = () => navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
let HIDDEN_AT = 0;
let PICKING = false;
document.addEventListener('visibilitychange', async () => {
  if (!R || R.finishing) return;
  if (document.visibilityState === 'hidden'){ HIDDEN_AT = Date.now(); return; }
  wakeOn();
  const away = HIDDEN_AT ? Date.now() - HIDDEN_AT : 0; HIDDEN_AT = 0;
  const tr = R.rec.stream && R.rec.stream.getAudioTracks()[0];
  // home-screen apps lose the microphone while hidden; Safari tabs usually keep it
  const lost = !tr || tr.readyState === 'ended' || tr.muted || (isStandalone() && away > 3000);
  if (!lost){ await R.rec.resumeIfNeeded(); return; }
  if (R.paused){ R.rec.needRestart = true; return; }
  try { await R.rec.restart(); }
  catch (e){ toast('Nie udało się wznowić mikrofonu. Kończę i zapisuję to, co jest.', 5000); stopRecording(); return; }
  if (away > 3000){
    setTimeout(() => { PICKING = false; }, 1500);
    (R.lecture.gaps = R.lecture.gaps || []).push({t:Math.round((Date.now() - away - R.lecture.startedAt) / 1000), sec:Math.round(away / 1000)}); DB.put(R.lecture);
    if (PICKING) toast('Na czas robienia zdjęcia ' + (isIOS ? 'iPhone' : 'system') + ' wstrzymał mikrofon (' + fmtDur(away / 1000) + '). Nagrywanie trwa dalej', 5000);
    else toast('Ekran był wyłączony przez ' + fmtDur(away / 1000) + '. ' + (isIOS ? 'iPhone wycisza wtedy mikrofon w aplikacji z ekranu początkowego' : 'Mikrofon był wtedy wyciszony') + ', więc tego fragmentu nie ma. Nagrywanie trwa dalej', 7000);
  }
});
window.addEventListener('beforeunload', e => { if (R){ e.preventDefault(); e.returnValue = ''; } });

let RECOVERING = false;
async function recoverPending(){
  if (RECOVERING || R || !CFG.sttKey) return;
  const all = (await DB.segAll()).sort((a, b) => a.t0 - b.t0 || a.idx - b.idx); if (!all.length) return;
  RECOVERING = true; let ok = 0, failed = 0;
  try {
    toast('Wysyłam ' + all.length + ' ' + plural(all.length, 'zaległy fragment', 'zaległe fragmenty', 'zaległych fragmentów') + ' z przerwanego wykładu', 4000);
    for (const r of all){
      if (R) break;
      const L = LECT.find(l => l.id === r.lid); if (!L){ await DB.segDel(r.key); continue; }
      const seg = {key:r.key, idx:r.idx, t0:r.t0, t1:r.t1, peak:r.peak, important:r.important, ext:r.ext, blob:new Blob([r.data], {type:r.type || ''})};
      let text = null;
      for (let tries = 1; tries <= 2 && text === null; tries++){
        try { text = await transcribeSeg(seg, L, {}); }
        catch (e){ if (e.status === 400 || e.status === 413 || e.status === 422){ if (tries === 2){ text = ''; failed++; } } else { RECOVERING = false; return; } }
      }
      if (text){ L.transcript.push({t:Math.round((seg.t0 - L.startedAt) / 1000), text, a:r.key}); ok++; await DB.segToAudio(r.key); }
      else await DB.segDel(r.key);
      if (L.status !== 'recording') L.status = 'interrupted';
      await DB.put(L);
    }
    if (ok || failed){ toast('Dosłane fragmenty: ' + ok + (failed ? ', nieczytelne: ' + failed : '') + '. Otwórz wykład i dokończ notatki', 5000); if (VIEW.name !== 'rec') render(); }
  } finally { RECOVERING = false; }
}

/* ================= recordings from other devices: an audio file becomes a lecture like one recorded here ================= */
// The original file is kept for playback (one record, rows play from their offset), Whisper gets it whole when it
// fits under Groq's 25 MB limit, otherwise in parts: MP3 cut at frame boundaries, WAV cut in its samples, anything
// else decoded in the browser at 16 kHz and sent as WAV parts of 10 minutes. Each part's text lands in the
// transcript with its time, then notes and the summary are written as after a recording.
const AUD_LIM = 24 * 1048576, AUD_PART = 20 * 1048576, AUD_WAV_SEC = 600;
const audLim = () => dbg().audLim || AUD_LIM, audPart = () => dbg().audPart || AUD_PART, audWavSec = () => dbg().audWavSec || AUD_WAV_SEC;     // smaller in tests
const AUD_EXT = /\.(mp3|m4a|mp4|aac|wav|wave|ogg|oga|opus|flac|webm|amr|3gp|caf|wma|mpga|mpeg)$/i;
let AUD = null;           // the import form on the home screen: {file, name, size, dur, date, time, busy, msg, err}
let IMPORTING = '';       // id of the lecture whose file is being transcribed now
const audExt = (name, type) => { const m = String(name || '').match(/\.([a-z0-9]{2,5})$/i); if (m) return m[1].toLowerCase().replace('wave', 'wav').replace('mpga', 'mp3'); return /mpeg|mp3/.test(type) ? 'mp3' : /wav/.test(type) ? 'wav' : /ogg/.test(type) ? 'ogg' : /webm/.test(type) ? 'webm' : 'm4a'; };
const audType = (ext, type) => type || ({mp3:'audio/mpeg', wav:'audio/wav', ogg:'audio/ogg', opus:'audio/ogg', flac:'audio/flac', webm:'audio/webm', aac:'audio/aac', amr:'audio/amr'}[ext] || 'audio/mp4');
// the length of the recording, from the browser's player (0 when it cannot tell)
function audDuration(blob){
  return new Promise(res => {
    const a = document.createElement('audio'), url = URL.createObjectURL(blob); let done = false;
    const end = v => { if (done) return; done = true; URL.revokeObjectURL(url); res(isFinite(v) && v > 0 ? v : 0); };
    a.preload = 'metadata'; a.onloadedmetadata = () => end(a.duration); a.onerror = () => end(0); setTimeout(() => end(0), 8000); a.src = url;
  });
}
// a valid MPEG audio frame header at p (sync, version, layer, bitrate, sample rate)
function mp3Head(u, p){
  if (u[p] !== 0xFF || (u[p + 1] & 0xE0) !== 0xE0) return false;
  const ver = (u[p + 1] >> 3) & 3, lay = (u[p + 1] >> 1) & 3, br = u[p + 2] >> 4, sr = (u[p + 2] >> 2) & 3;
  return ver !== 1 && lay !== 0 && br !== 0 && br !== 15 && sr !== 3;
}
async function audParts(file, ext, dur, onMsg){
  const LIM = audLim(), PART = audPart();
  if (file.size <= LIM) return [{blob:file, ext, t0:0}];
  if (ext === 'mp3'){
    const cuts = [0];
    for (let at = PART; at < file.size - Math.min(1048576, PART / 4); at += PART){
      const u = new Uint8Array(await file.slice(at, at + 65536).arrayBuffer());
      let p = 0; while (p < u.length - 4 && !mp3Head(u, p)) p++;
      cuts.push(at + p);
    }
    cuts.push(file.size);
    return cuts.slice(0, -1).map((a, i) => ({blob:file.slice(a, cuts[i + 1], 'audio/mpeg'), ext:'mp3', t0:dur ? dur * a / file.size : 0, approx:true}));
  }
  if (ext === 'wav'){
    const head = new DataView(await file.slice(0, 65536).arrayBuffer());
    let p = 12, fmt = null, data = null;
    while (p + 8 <= head.byteLength){
      const id = String.fromCharCode(head.getUint8(p), head.getUint8(p + 1), head.getUint8(p + 2), head.getUint8(p + 3)), size = head.getUint32(p + 4, true);
      if (id === 'fmt ') fmt = {ch:head.getUint16(p + 10, true), rate:head.getUint32(p + 12, true), align:head.getUint16(p + 20, true), bits:head.getUint16(p + 22, true), tag:head.getUint16(p + 8, true)};
      if (id === 'data'){ data = {at:p + 8, size:Math.min(size, file.size - p - 8)}; break; }
      p += 8 + size + (size & 1);
    }
    if (fmt && data && fmt.align){
      const step = Math.floor(PART / fmt.align) * fmt.align, out = [];
      for (let a = 0; a < data.size; a += step){
        const len = Math.min(step, data.size - a), h = new DataView(new ArrayBuffer(44)), w = (o, s) => { for (let i = 0; i < 4; i++) h.setUint8(o + i, s.charCodeAt(i)); };
        w(0, 'RIFF'); h.setUint32(4, 36 + len, true); w(8, 'WAVE'); w(12, 'fmt '); h.setUint32(16, 16, true); h.setUint16(20, fmt.tag, true); h.setUint16(22, fmt.ch, true);
        h.setUint32(24, fmt.rate, true); h.setUint32(28, fmt.rate * fmt.align, true); h.setUint16(32, fmt.align, true); h.setUint16(34, fmt.bits, true); w(36, 'data'); h.setUint32(40, len, true);
        out.push({blob:new Blob([h.buffer, file.slice(data.at + a, data.at + a + len)], {type:'audio/wav'}), ext:'wav', t0:a / (fmt.rate * fmt.align)});
      }
      return out;
    }
  }
  // anything else (m4a from the iPhone's Voice Memos, aac, ogg…): decoded here at 16 kHz, then WAV parts
  onMsg && onMsg('Dekoduję nagranie w przeglądarce…');
  let buf;
  try { buf = await new OfflineAudioContext(1, 16000, 16000).decodeAudioData(await file.arrayBuffer()); }
  catch { throw new Error('Tego pliku nie da się podzielić w przeglądarce, a jest za duży, żeby wysłać go w całości (ponad 24 MB). Zapisz go jako MP3 albo podziel na krótsze części.'); }
  const n = buf.length, rate = buf.sampleRate, chans = [...Array(buf.numberOfChannels)].map((_, c) => buf.getChannelData(c)), per = audWavSec() * rate, out = [];
  for (let a = 0; a < n; a += per){
    const len = Math.min(per, n - a), pcm = new Int16Array(len);
    for (let i = 0; i < len; i++){ let s = 0; for (const ch of chans) s += ch[a + i]; s /= chans.length; pcm[i] = Math.max(-1, Math.min(1, s)) * 32767; }
    out.push({blob:encodeWav(pcm, rate), ext:'wav', t0:a / rate});
  }
  return out;
}
// Whisper's segments grouped into transcript rows of about half a minute, each pointing at its place in the file
function audRows(segs, text, t0, key){
  const rows = []; let cur = null;
  for (const s of segs || []){
    if (s.no_speech_prob > 0.7 && s.avg_logprob < -1) continue;
    const st = t0 + (+s.start || 0), tx = String(s.text || '').trim(); if (!tx) continue;
    if (!cur || st - cur.st >= 28){ cur = {st, parts:[]}; rows.push(cur); }
    cur.parts.push(tx);
  }
  if (!rows.length && text) rows.push({st:t0, parts:[text]});
  return rows.map(r => ({t:Math.round(r.st), text:cleanText(r.parts.join(' '), ''), a:key, o:Math.round(r.st * 10) / 10})).filter(r => r.text);
}
function audMsg(t, err){
  if (AUD){ AUD.msg = err ? '' : t; AUD.err = err ? t : ''; }
  const el = $('#audmsg'); if (el){ el.className = err ? 'err' : 'mute'; el.textContent = t; }
  const lm = IMPORTING && VIEW.name === 'lecture' && VIEW.arg === IMPORTING && $('#impmsg'); if (lm) lm.textContent = t;
}
async function audStart(){
  const A = AUD; if (!A || A.busy) return;
  if (R){ audMsg('Najpierw zakończ bieżące nagranie.', true); return; }
  if (IMPORTING){ audMsg('Trwa wczytywanie innego nagrania. Poczekaj, aż się skończy.', true); return; }
  const talk = START_MODE === 'talk', title = (($('#audcourse') || {}).value || '').trim();
  const date = ($('#auddate') || {}).value || '', time = ($('#audtime') || {}).value || '';
  const course = talk ? 'Rozmowy' : (title || 'Wykład');
  let startedAt = A.guess;
  if (YMD_RE.test(date)){ const d = new Date(date + 'T' + (HM_RE.test(time) ? time : '12:00') + ':00'); if (!isNaN(d)) startedAt = +d; }
  A.busy = true; render(); audMsg('Zapisuję plik na urządzeniu…');
  const ext = audExt(A.file.name, A.file.type), type = audType(ext, A.file.type);
  const L = {id:'L' + Date.now().toString(36), course, topic:talk ? title : '', startedAt, endedAt:startedAt + Math.round((A.dur || 0) * 1000), durationSec:Math.round(A.dur || 0), transcript:[], notes:'', summary:'', notedChars:0, status:'interrupted',
    source:'file', fileName:String(A.file.name || '').slice(0, 160), imp:{done:0, total:0}};
  if (talk){ L.kind = 'talk'; L.fixedTopic = !!title; L.parts = [{t0:0, mime:type}]; }
  else if (title){ CFG.courses[course] = CFG.courses[course] || {}; saveCfg(); }
  const key = talk ? L.id + ':talk:0' : L.id + ':file';
  try { await DB.putIn('audio', Object.assign({key, lid:L.id, type, data:await A.file.arrayBuffer()}, talk ? {talkPart:0} : {file:true})); }
  catch { A.busy = false; audMsg('Nie udało się zapisać pliku – za mało miejsca w pamięci przeglądarki.', true); render(); return; }
  if (talk){       // a conversation goes the way a recorded one does after „Zakończ”: Gladia recognises the speakers and writes the notes
    L.imp = null; L.talkState = {state:CFG.gladiaKey ? 'busy' : 'nokey'};
    LECT.push(L); sortLect(); await DB.put(L); AUD = null; go('lecture', L.id); diarizeTalk(L); return;
  }
  LECT.push(L); sortLect(); await DB.put(L);
  const file = A.file; AUD = null;
  toast('Nagranie zapisane. Przepisuję je na tekst…', 3500);
  go('lecture', L.id);
  audRun(L, file);
}
// transcribe the parts not done yet; can continue later from the stored file ("Dokończ wczytywanie")
async function audRun(L, file){
  if (IMPORTING) return;
  IMPORTING = L.id; WORKING++;
  try {
    if (!file){
      const rec = (await DB.byLid('audio', L.id)).find(r => r.file || r.talkPart === 0);
      if (!rec){ L.imp = null; await DB.put(L); render(); toast('Pliku tego nagrania nie ma już na urządzeniu'); return; }
      file = new File([rec.data], L.fileName || 'nagranie', {type:rec.type || ''});
    }
    const ext = audExt(L.fileName || file.name, file.type), key = isTalk(L) ? L.id + ':talk:0' : L.id + ':file';
    if (!L.durationSec){ const d = await audDuration(file); if (d){ L.durationSec = Math.round(d); L.endedAt = L.startedAt + L.durationSec * 1000; } }
    const parts = await audParts(file, ext, L.durationSec || 0, t => audMsg(t));
    L.imp = {done:Math.min(L.imp && L.imp.done || 0, parts.length), total:parts.length}; await DB.put(L); if (VIEW.name === 'lecture' && VIEW.arg === L.id) render();
    for (let i = L.imp.done; i < parts.length; i++){
      const p = parts[i], tag = parts.length > 1 ? ' (część ' + (i + 1) + ' z ' + parts.length + ')' : '';
      const seg = {blob:p.blob, ext:p.ext, wantSegs:true};
      let text = null;
      for (let tries = 1; text === null; tries++){
        audMsg('Przepisuję nagranie na tekst' + tag + '…');
        try { text = await transcribeSeg(seg, L, {}); }
        catch (e){
          if (e.daily || tries >= 6 || e.status === 400 || e.status === 413 || e.status === 422 || e.status === 401){ throw Object.assign(new Error(e.daily ? 'Wyczerpany dzienny limit Groq na transkrypcję. Dokończ wczytywanie jutro.' : e.status === 413 ? 'Ta część pliku jest za duża dla Groq.' : (e.message || String(e))), {stop:true}); }
          const wait = Math.min(60, Math.max(e.retryAfter || 0, 5 * tries));
          audMsg('Czekam ' + Math.round(wait) + ' s na limit Groq' + tag + '…'); await sleep(wait * 1000);
        }
      }
      const rows = audRows(seg.segs, text, p.t0, key);
      L.transcript.push(...rows); L.imp.done = i + 1;
      if (!L.durationSec && seg.dur) L.durationSec = Math.round(p.t0 + seg.dur);
      await DB.put(L); if (VIEW.name === 'lecture' && VIEW.arg === L.id){ RENDER_STILL = true; render(); }
    }
    if (!L.endedAt || L.endedAt <= L.startedAt){ L.endedAt = L.startedAt + (L.durationSec || ((L.transcript.slice(-1)[0] || {}).t || 0)) * 1000; }
    L.imp = null; await DB.put(L);
    IMPORTING = ''; WORKING--;
    if (!L.transcript.length){ toast('W nagraniu nie rozpoznano mowy', 4000); render(); return; }
    if (VIEW.name === 'lecture' && VIEW.arg === L.id) render();
    await finishLecture(L, false);
    return;
  } catch (e){
    toast(e.message || String(e), 6000);
    const lm = $('#impmsg'); if (lm){ lm.className = 'err'; lm.textContent = e.message || String(e); }
  } finally {
    if (IMPORTING === L.id){ IMPORTING = ''; WORKING--; }
    if (VIEW.name === 'lecture' && VIEW.arg === L.id){ RENDER_STILL = true; render(); }
  }
}
function audPick(){ const f = $('#audf'); if (f){ f.value = ''; f.click(); } }
async function audChosen(file){
  if (!file) return;
  if (!/^audio\//.test(file.type) && !AUD_EXT.test(file.name) && !/^video\/(mp4|quicktime|webm)/.test(file.type)){ toast('To nie wygląda na plik dźwiękowy (mp3, m4a, wav…)', 4000); return; }
  if (file.size > 600 * 1048576){ toast('Plik jest za duży (ponad 600 MB)', 4000); return; }
  const dur = await audDuration(file);
  const guess = Math.max(0, (file.lastModified || Date.now()) - Math.round(dur * 1000));
  const g = new Date(guess);
  AUD = {file, name:file.name, size:file.size, dur, guess, date:ymd(g), time:pad2(g.getHours()) + ':' + pad2(g.getMinutes()), course:HOME_COURSE};
  render(); const p = $('#audpanel'); if (p) p.scrollIntoView({block:'start', behavior:'smooth'});
}
function audPanel(){
  const A = AUD, talk = START_MODE === 'talk', courses = Object.keys(CFG.courses);
  const mb = (A.size / 1048576).toFixed(1).replace('.', ','), parts = A.size > audLim() ? Math.ceil(A.size / audPart()) : 1;
  return '<section class="panel" id="audpanel"><h2 class="panel-title">' + icon('upload') + (talk ? 'Nagranie rozmowy z pliku' : 'Nagranie wykładu z pliku') + '</h2>' +
    '<p class="aud-file"><b>' + esc(A.name) + '</b><span>' + mb + ' MB' + (A.dur ? ' · ' + fmtDur(A.dur) : '') + (parts > 1 ? ' · wyślę w ' + parts + ' częściach' : '') + '</span></p>' +
    (talk ? '<label class="lbl" for="audcourse">Tytuł rozmowy (opcjonalnie)</label><input id="audcourse" value="' + esc(A.course || '') + '" placeholder="np. Konsultacje z promotorem" autocomplete="off" autocapitalize="sentences"' + (A.busy ? ' disabled' : '') + '>'
      : '<label class="lbl" for="audcourse">Przedmiot</label><input id="audcourse" list="courses" value="' + esc(A.course || '') + '" placeholder="np. Prawo administracyjne" autocomplete="off" autocapitalize="sentences"' + (A.busy ? ' disabled' : '') + '><datalist id="courses">' + courses.map(c => '<option value="' + esc(c) + '">').join('') + '</datalist>') +
    '<div class="aud-when"><div><label class="lbl" for="auddate">Data nagrania</label><input id="auddate" type="date" value="' + esc(A.date) + '"' + (A.busy ? ' disabled' : '') + '></div><div><label class="lbl" for="audtime">Godzina</label><input id="audtime" type="time" value="' + esc(A.time) + '"' + (A.busy ? ' disabled' : '') + '></div></div>' +
    '<p class="help">Data z pliku – popraw, jeśli nagranie było kiedy indziej. Plik zostaje na urządzeniu do odsłuchu, tak jak nagranie z aplikacji.</p>' +
    '<div class="row-btns aud-go"><button class="btn pri" data-act="audgo"' + (A.busy ? ' disabled' : '') + '>' + icon('check') + 'Wczytaj i zrób notatki</button><button class="btn ghost" data-act="audcancel"' + (A.busy ? ' disabled' : '') + '>Anuluj</button></div>' +
    '<p id="audmsg" class="' + (A.err ? 'err' : 'mute') + '">' + esc(A.err || A.msg || '') + '</p></section>';
}
// on the lecture screen while the file is being transcribed, or when that stopped halfway
function impPanel(L){
  if (!L.imp) return '';
  const busy = IMPORTING === L.id, done = L.imp.done || 0, total = L.imp.total || 0;
  return '<section class="panel notice"><h2 class="panel-title">' + icon('upload') + (busy ? 'Przepisuję nagranie na tekst' : 'Wczytywanie przerwane') + '</h2>' +
    '<p>' + esc(L.fileName || 'Nagranie z pliku') + (total ? ' – gotowe części: ' + done + ' z ' + total : '') + '.' + (busy ? ' Możesz w tym czasie korzystać z aplikacji.' : ' Plik jest na urządzeniu, więc można dokończyć od miejsca, w którym przerwało.') + '</p>' +
    (busy ? '<p id="impmsg" class="mute"></p>' : '<div class="row-btns"><button class="btn pri" data-act="audresume" data-id="' + esc(L.id) + '">' + icon('redo') + 'Dokończ wczytywanie</button></div><p id="impmsg" class="mute"></p>') + '</section>';
}

/* ---------- presentations without a recording (v.62) ---------- */
// Each PDF becomes an archive entry of its own (source 'deck') with the presentation attached, so "Opracuj do nauki",
// the flashcards and the subject screen work on it as on a recorded lecture; only the lecture part is missing.
let DECK = null;          // the form on the home screen: {files:[{file, name, r, err}], course, busy, msg, err, ask}
const DECK_MAX = 30;
// Safari on the iPhone can save downloads with URL-encoded names ("Ochrona%20praw%20Cz%C5%82owieka")
const unpct = n => { n = String(n || ''); if (!/%[0-9a-f]{2}/i.test(n)) return n; try { return decodeURIComponent(n); } catch { return n.replace(/%20/g, ' '); } };
const deckName = n => unpct(n).replace(/\.pdf$/i, '').replace(/\.(pptx?|key|odp)$/i, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Prezentacja';
function deckPick(){ const f = $('#deckf'); if (f){ f.value = ''; f.click(); } }
function deckChosen(list){
  const pdf = list.filter(f => /pdf$/i.test(f.type || '') || /\.pdf$/i.test(f.name || ''));
  if (!pdf.length){ toast('Wybierz prezentację zapisaną jako PDF (w PowerPoincie: Plik → Eksportuj → PDF)', 5000); return; }
  if (pdf.length < list.length) toast('Pominąłem pliki, które nie są PDF-em', 3500);
  const typed = (($('#course') || {}).value || '').trim();
  const prev = DECK && !DECK.busy ? DECK.files : [];
  const files = [...prev, ...pdf.map(file => ({file, name:deckName(file.name)}))].slice(0, DECK_MAX);
  if (prev.length + pdf.length > DECK_MAX) toast('Naraz można dodać najwyżej ' + DECK_MAX + ' prezentacji', 4000);
  DECK = {files, course:(DECK && DECK.course) || typed || HOME_COURSE, busy:false, msg:'', err:'', ask:false};
  render(); const p = $('#deckpanel'); if (p) p.scrollIntoView({block:'start', behavior:'smooth'});
}
function deckMsg(t){ if (DECK) DECK.msg = t; const el = $('#deckmsg'); if (el){ el.className = 'mute'; el.textContent = t; } }
function deckPanel(){
  const D = DECK, courses = Object.keys(CFG.courses), dis = D.busy ? ' disabled' : '';
  const pics = D.files.filter(f => f.r && f.r.need.length), nPic = pics.reduce((a, f) => a + f.r.need.length, 0);
  const rows = D.files.map((f, i) => '<div class="mat"><span class="mat-ic">' + icon('slides') + '</span><div class="mat-main"><div class="mat-name">' + esc(f.name) + '</div><div class="mat-meta">' +
    esc(f.err ? 'Pominięta: ' + f.err : f.notes ? 'Notatki do tych prezentacji – wczytam je po dodaniu prezentacji' : f.r ? (f.r.pages.length + ' ' + plural(f.r.pages.length, 'slajd', 'slajdy', 'slajdów') + (f.r.need.length ? ' · ' + (f.r.scan ? 'same obrazy' : f.r.need.length + ' z obrazów') : '')) : (f.file.size < 1048576 ? Math.max(1, Math.round(f.file.size / 1024)) + ' kB' : (f.file.size / 1048576).toFixed(1).replace('.', ',') + ' MB')) +
    '</div></div>' + (D.busy ? '' : '<button class="icon-btn sm" data-act="deckdrop" data-i="' + i + '" aria-label="Usuń z listy">' + icon('x') + '</button>') + '</div>').join('');
  let ask = '';
  if (D.ask && pics.length){
    const e = ocrEstimate(nPic), big = e.days > 1 || e.pct >= 25 || e.min >= 15;
    ask = '<div class="ocr-est' + (big ? ' big' : '') + '" id="deckask">' + (big ? icon('alert') : icon('info')) + '<div><b>' + (pics.length === 1 ? 'Jedna prezentacja ma' : pics.length + ' ' + plural(pics.length, 'prezentacja ma', 'prezentacje mają', 'prezentacji ma')) + ' slajdy z samych obrazów (' + nPic + ' ' + plural(nPic, 'slajd', 'slajdy', 'slajdów') + ').</b> ' +
      'Tekst trzeba z nich odczytać – raz, w tle. Szacunek: ok. ' + fmtMin(e.min) + ' i ok. ' + Math.round(e.n * e.tok / 1000) + ' tys. tokenów' +
      (e.days > 1 ? '; to więcej niż dzienny darmowy limit modelu, który czyta obrazy, więc odczyt dokończysz kolejnego dnia jednym stuknięciem.' : ' (ok. ' + Math.max(1, e.pct) + '% dziennego darmowego limitu modelu, który czyta obrazy).') + '</div></div>' +
      '<div class="row-btns" style="margin-top:12px"><button class="btn pri" data-act="deckocr">' + icon('slides') + 'Odczytaj i dodaj</button><button class="btn sec" data-act="decknopic">Dodaj bez nich</button></div>';
  }
  return '<section class="panel" id="deckpanel"><h2 class="panel-title">' + icon('slides') + 'Notatki z prezentacji, bez nagrania</h2>' +
    '<p class="help" style="margin-top:0">Każda prezentacja trafi do archiwum jako osobny wpis. „Opracuj do nauki” zrobi z niej notatki ze źródłami przy każdym punkcie, a z notatek albo prosto ze slajdów zrobisz fiszki.</p>' +
    '<label class="lbl" for="deckcourse">Przedmiot</label><input id="deckcourse" list="deckcourses" value="' + esc(D.course || '') + '" placeholder="np. Prawo handlowe" autocomplete="off" autocapitalize="sentences"' + dis + '><datalist id="deckcourses">' + courses.map(c => '<option value="' + esc(c) + '">').join('') + '</datalist>' +
    '<div class="lbl">' + D.files.length + ' ' + plural(D.files.length, 'prezentacja', 'prezentacje', 'prezentacji') + ' (PDF)</div><div class="mat-list deck-list">' + rows + '</div>' +
    (D.busy ? '' : '<button class="btn ghost sm deck-more" data-act="deckpick">' + icon('plus') + 'Dodaj kolejne</button>') +
    ask +
    (D.ask ? '' : '<p class="help">Podręcznik i ustawę (także prosto z ISAP) dodasz potem na ekranie przedmiotu – z nimi notatki są pełniejsze, a fiszki mogą sprawdzać przepisy.</p>' +
      '<div class="row-btns aud-go"><button class="btn pri" data-act="deckgo"' + dis + '>' + icon('check') + 'Dodaj do archiwum</button><button class="btn ghost" data-act="deckcancel"' + dis + '>Anuluj</button></div>') +
    '<p id="deckmsg" class="' + (D.err ? 'err' : 'mute') + '">' + esc(D.err || D.msg || '') + '</p></section>';
}
// step 1: read every PDF here (the text layer costs nothing); picture slides wait for one question, because reading them uses a model
async function deckStart(){
  const D = DECK; if (!D || D.busy) return;
  const course = (($('#deckcourse') || {}).value || '').trim();
  D.course = course;
  if (!course){ D.err = 'Wpisz przedmiot – prezentacje trafią do niego.'; render(); const i = $('#deckcourse'); if (i) i.focus(); return; }
  if (!D.files.length){ DECK = null; render(); return; }
  D.busy = true; D.err = ''; render();
  for (const f of D.files){
    if (f.r || f.err || f.notes) continue;
    deckMsg('Czytam „' + f.name + '”…');
    try { const t = await notesFromPdf(f.file); if (t){ f.notes = t; continue; } } catch {}      // the notes for these presentations, not a presentation
    try { f.r = await readMaterial(f.file, 'slides', (n, tot) => deckMsg('Czytam „' + f.name + '”: slajd ' + n + ' z ' + tot + '…')); }
    catch (e){ f.err = (e && e.message) || String(e); }
  }
  if (!D.files.some(f => f.r || f.notes)){ D.busy = false; D.err = 'Żadnej z tych prezentacji nie udało się odczytać.'; render(); return; }
  if (D.files.some(f => f.r && f.r.need.length)){ D.busy = false; D.ask = true; D.msg = ''; render(); const a = $('#deckask'); if (a) a.scrollIntoView({block:'center', behavior:'smooth'}); return; }
  await deckCreate(D, false);
}
// step 2: an archive entry per presentation, with the slides attached to it
async function deckCreate(D, pics){
  D.busy = true; D.ask = false; render();
  const course = D.course, made = [], done = new Set(), skipped = D.files.filter(f => f.err || (f.r && f.r.need.length && !pics)).length;
  CFG.courses[course] = CFG.courses[course] || {}; saveCfg();
  const t0 = Date.now();
  try {
    for (let i = 0; i < D.files.length; i++){
      const f = D.files[i]; if (!f.r || (f.r.need.length && !pics)) continue;
      deckMsg('Zapisuję „' + f.name + '”…');
      let id = 'L' + (t0 + i).toString(36); while (LECT.some(l => l.id === id)) id += 'x';
      const at = t0 + i * 1000;     // the order the files were chosen in
      const L = {id, course, topic:f.name, startedAt:at, endedAt:at, durationSec:0, transcript:[], notes:'', summary:'', notedChars:0, status:'done', source:'deck', fileName:String(f.file.name || '').slice(0, 160)};
      LECT.push(L); await DB.put(L);
      if (f.r.need.length) await startOcr({file:f.file, name:f.name, course, lid:L.id, ocr:{need:f.r.need, total:f.r.pages.length, pages:f.r.pages, scan:!!f.r.scan}});
      else await saveMaterial(f.r.pages, 'slides', f.name, course, L.id);
      made.push(L); done.add(f);
    }
  } catch (e){
    sortLect(); D.busy = false; D.err = (e && e.message) || String(e);
    D.files = D.files.filter(f => !done.has(f));     // what is already in the archive is not added twice on the next try
    render(); return;
  }
  sortLect(); DECK = null;
  for (const k of Object.keys(STT_TERMS)) delete STT_TERMS[k];
  const nf = D.files.find(f => f.notes);
  if (nf){      // the notes go straight to the panel on the subject screen, as after "Wczytaj gotowe notatki"
    NOTESIMP = {course, lid:'', pending:true};
    await notesOpen(NOTESIMP, nf.notes, nf.file.name);
    go('course', course);
    toast((made.length ? 'Dodano ' + made.length + ' ' + plural(made.length, 'prezentację', 'prezentacje', 'prezentacji') + '. ' : '') + '„' + nf.name + '” to notatki – sprawdź, jak je dodać.', 6000);
    const el = $('#notespanel'); if (el) el.scrollIntoView({block:'start', behavior:'smooth'});
    return;
  }
  if (!made.length){ render(); toast('Nic nie dodałem', 3000); return; }
  const tail = skipped ? ' Pominięte: ' + skipped + '.' : '';
  if (made.length === 1){ go('lecture', made[0].id); toast('Dodano prezentację. Stuknij „Opracuj do nauki”, żeby zrobić z niej notatki.' + tail, 5000); }
  else { go('course', course); toast('Dodano ' + made.length + ' ' + plural(made.length, 'prezentację', 'prezentacje', 'prezentacji') + ' do przedmiotu „' + course + '”. Otwórz każdą i stuknij „Opracuj do nauki”.' + tail, 6000); }
}
// a presentation already in the subject's materials, not attached to any lecture: an entry of its own
async function deckFromMat(mid){
  const L = await deckEntry(mid); if (L) go('lecture', L.id);
}
// a presentation of the subject that is not attached anywhere becomes an archive entry of its own
async function deckEntry(mid){
  const m = MATS.find(x => x.id === mid); if (!m || m.kind !== 'slides' || m.lid || !matReady(m)) return null;
  let id = 'L' + Date.now().toString(36); while (LECT.some(l => l.id === id)) id += 'x';
  const L = {id, course:m.course, topic:m.name, startedAt:Date.now(), endedAt:Date.now(), durationSec:0, transcript:[], notes:'', summary:'', notedChars:0, status:'done', source:'deck'};
  LECT.push(L); sortLect(); await DB.put(L);
  m.lid = L.id; delete m.auto; await DB.putIn('materials', m);
  return L;
}

/* ---------- ready notes from a file (v.64) ---------- */
// Notes written elsewhere (e.g. by Claude in a chat) in the app's own "Do nauki" format are attached to the subject's presentations
// and become their study notes as if the app had written them: source chips open the right slide, flashcards, "Zapytaj", Word all work.
// Nothing is sent to any model. Format: "# " = one presentation, "## " = a topic, {P7} or {slajd 7} = slide 7 of that presentation.
let NOTESIMP = null;      // {course, name, sections:[{title, topics, slides, pick, n}], busy, err, lid}
const NOTES_MAX = 400000;
function notesPick(course, lid){ NOTESIMP = {course, lid:lid || '', pending:true}; const f = $('#notesf'); if (f){ f.value = ''; f.click(); } }
// "{slajd 7}", "{slajdy 7, 9}", "{s. 7}", "{P7, P9}" -> "{P7}{P9}"; other braces stay as they are
function notesRefs(md){
  return md.replace(/\{([^{}\n]{1,80})\}/g, (all, inner) => {
    const s = inner.trim();
    if (/^(slajd\w*|s\.|sl\.)\s*\d/i.test(s)) return (s.match(/\d+/g) || []).map(n => '{P' + (+n) + '}').join('');
    if (/^P\d+(\s*[,;]\s*P?\d+)*$/i.test(s)) return (s.match(/\d+/g) || []).map(n => '{P' + (+n) + '}').join('');
    return all;
  });
}
function parseNotes(text){
  const lines = String(text || '').replace(/\r\n?/g, '\n').replace(/^﻿/, '').split('\n');
  const sections = []; let sec = null, top = null, inCode = false;
  const newSec = title => { sec = {title:title.slice(0, 200), topics:[]}; sections.push(sec); top = null; };
  for (const line of lines){
    if (/^```/.test(line.trim())){ inCode = !inCode; continue; }
    if (inCode) continue;
    let m;
    if ((m = line.match(/^#\s+(.+?)\s*#*\s*$/))){ newSec(m[1].trim()); continue; }
    if ((m = line.match(/^##\s+(.+?)\s*#*\s*$/))){ if (!sec) newSec(''); top = {title:m[1].replace(/\*+/g, '').trim().slice(0, 200), lines:[line]}; sec.topics.push(top); continue; }
    if (top) top.lines.push(line);
  }
  return sections.map(s => {
    const topics = s.topics.map(t => ({title:t.title, md:notesRefs(t.lines.join('\n').trim())})).filter(t => t.md.split('\n').length > 1).slice(0, 60);
    const slides = new Set(); topics.forEach(t => (t.md.match(/\{P(\d+)\}/g) || []).forEach(x => slides.add(+x.slice(2, -1))));
    return {title:s.title, topics, slides:[...slides].sort((a, b) => a - b)};
  }).filter(s => s.topics.length);
}
const numIn = t => (fold(t).match(/(?:konwersatorium|wyklad|wykład|zajecia|cwiczenia|nr|cz\.?|czesc|lekcja|temat)\s*(?:nr\.?\s*)?(\d{1,3})\b/) || fold(t).match(/(?:^|[^\d.,])(\d{1,2})(?:[^\d.,]|$)/) || [])[1];
// the subject's presentations, without the notes file itself if it was added as a presentation by mistake (v.66)
const notesDecks = (c, P) => MATS.filter(m => m.kind === 'slides' && m.course === c && matReady(m) && !(P && P.junk === m.id)).sort((a, b) => a.added - b.added);
// names of one subject's decks often differ only at the end ("… konwersatorium 3"): the shared beginning is left out
function deckShorts(decks){
  let pre = decks.length > 1 ? decks.map(d => d.name).reduce((a, b) => { let i = 0; while (i < a.length && a[i] === b[i]) i++; return a.slice(0, i); }) : '';
  { const k = pre.trimEnd().lastIndexOf(' '); pre = pre.length >= 8 && k > 0 ? pre.slice(0, k + 1) : ''; }      // the last shared word stays: "…konwersatorium 3"
  const tail = d => pre && d.name.length > pre.length ? d.name.slice(pre.length) : d.name;
  return {short:d => tail(d) === d.name ? d.name : '…' + tail(d),
    // for a source chip in notes made of several presentations: "konw. 3, slajd 5"
    tag:d => {
      const m = d.name.match(/(\p{L}{3,})\.?\s*(?:nr\.?\s*)?(\d{1,3})\s*$/u);      // "… konwersatorium 3" -> "konw. 3"
      if (m) return (m[1].length >= 7 ? m[1].slice(0, 4).toLowerCase() + '.' : m[1]) + ' ' + m[2];
      const t = tail(d).trim(); return t.length <= 24 ? t : t.slice(0, 22) + '…';
    }};
}
// which presentation of the subject each part of the file is about: the number in the names first ("konwersatorium 3"),
// then the words of the notes against the words of the slides; each presentation once
async function notesMatch(course, sections, P){
  const decks = notesDecks(course, P), lid = P && P.lid;
  const info = [];
  for (const m of decks){ const ch = await matChunks([m.id]); info.push({m, n:numIn(m.name), keys:new Set(ch.flatMap(c => String(c.k || '').split(' ').filter(Boolean))), max:Math.max(0, ...ch.map(c => c.slide || 0))}); }
  const pairs = [];
  sections.forEach((s, si) => {
    const sn = numIn(s.title), words = [...wordKeys(s.topics.map(t => t.title + ' ' + t.md).join(' '))];
    info.forEach((d, di) => {
      const hit = words.filter(k => d.keys.has(k)).length / Math.max(1, words.length);
      const out = s.slides.filter(n => n > d.max).length;
      pairs.push({si, di, v:(sn && d.n && sn === d.n ? 10 : 0) + hit - (out ? 0.3 + out / Math.max(1, s.slides.length) : 0)});
    });
  });
  pairs.sort((a, b) => b.v - a.v);
  const usedS = new Set(), usedD = new Set();
  sections.forEach(s => { s.pick = ''; });
  const own = lid && LECT.find(l => l.id === lid);
  if (own && !own.multi && sections.length === 1){ const m = decks.find(x => x.lid === lid); if (m) sections[0].pick = m.id; return decks; }
  for (const p of pairs){
    if (usedS.has(p.si) || usedD.has(p.di) || p.v < 0.15) continue;
    usedS.add(p.si); usedD.add(p.di); sections[p.si].pick = info[p.di].m.id;
  }
  return decks;
}
// a notes PDF made for the app carries its source as an attached .md file (invisible in the PDF); that is what is read, so nothing is lost
const NOTES_PDF_MAX = 60 * 1048576;
async function notesFromPdf(file){
  const pdfjs = await loadPdfjs();
  const doc = await pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer()), cMapUrl:new URL('vendor/pdfjs/cmaps/', location.href).href, cMapPacked:true, isEvalSupported:false, disableFontFace:true}).promise;
  try {
    // pdf.js 6 gives a Map of names without the bytes (they come from getAttachmentContent); older versions an object with content
    const all = await doc.getAttachments(), list = all instanceof Map ? [...all.entries()] : Object.entries(all || {});
    const att = list.filter(([k, v]) => v && /\.(md|markdown|txt)$/i.test(v.filename || k));
    const hit = att.find(([k, v]) => /slucham|notatki/i.test(v.filename || k)) || att[0];
    if (!hit) return null;
    const bytes = hit[1].content || (doc.getAttachmentContent ? await doc.getAttachmentContent(hit[0]) : null);
    return bytes && bytes.length <= NOTES_MAX ? new TextDecoder('utf-8').decode(bytes) : null;
  } finally { try { await doc.destroy(); } catch {} }
}
// sets up the panel for a parsed notes file: one entry for everything (a file with several parts – notes for a colloquium) or one per presentation
async function notesOpen(P, text, fileName){
  const sections = text === null ? [] : parseNotes(text);
  const base = deckName(fileName);
  P.pending = false; P.name = unpct(fileName); P.sections = sections; P.err = '';
  const junk = MATS.find(m => m.kind === 'slides' && m.course === P.course && fold(m.name).replace(/\s+/g, ' ').trim() === fold(base).replace(/\s+/g, ' ').trim());
  P.junk = junk ? junk.id : '';
  const own = P.lid && LECT.find(l => l.id === P.lid);
  P.mode = own && own.multi ? 'one' : own ? 'each' : sections.length > 1 ? 'one' : 'each';
  P.target = own && own.multi ? own.id : '';
  P.title = own && own.multi ? own.topic : base;
  P.clean = true;
  if (text === null) P.err = 'Ten PDF nie ma w sobie notatek w formacie aplikacji. Wczytać da się PDF z notatkami przygotowany dla słuch\'am (z dołączonym źródłem) albo plik .md / .txt – wzór poniżej. Zwykłego PDF-a z tekstem nie odczytam jako notatek, bo zgubiłbym ramki, tabele i odwołania do slajdów.';
  else if (!sections.length) P.err = 'W tym pliku nie znalazłem tematów. Każdy temat zaczyna się od linii „## Tytuł”, a części dla kolejnych prezentacji od „# Tytuł”.';
  else await notesMatch(P.course, sections, P);
}
async function notesChosen(file){
  const P = NOTESIMP; if (!P) return;
  const pdf = /\.pdf$/i.test(file.name || '') || file.type === 'application/pdf';
  if (!pdf && !/\.(md|markdown|txt)$/i.test(file.name || '') && !/^text\//.test(file.type || '')){ NOTESIMP = null; toast('Wybierz PDF z notatkami albo plik .md / .txt', 4000); return; }
  if (file.size > (pdf ? NOTES_PDF_MAX : NOTES_MAX)){ NOTESIMP = null; toast('Ten plik jest za duży jak na notatki', 4000); return; }
  let text = null;
  if (pdf){
    toast('Czytam PDF z notatkami…', 2000);
    try { text = await notesFromPdf(file); } catch (e){ NOTESIMP = null; toast('Nie udało się otworzyć tego PDF-a (' + ((e && e.message) || e) + ')', 5000); return; }
  } else text = await file.text();
  await notesOpen(P, text, file.name);
  if (VIEW.name !== 'course' || VIEW.arg !== P.course) go('course', P.course); else render();
  const el = $('#notespanel'); if (el) el.scrollIntoView({block:'start', behavior:'smooth'});
}
const deckOwner = m => m && m.lid ? LECT.find(l => l.id === m.lid) : null;
// what was typed in the panel survives a re-render
function notesKeep(){ const P = NOTESIMP; if (!P) return; const t = $('#notestitle'), c = $('#notesclean'); if (t) P.title = t.value; if (c) P.clean = c.checked; }
// separate presentation entries without notes that the combined notes make unnecessary (their presentations stay in the subject)
function notesSpare(P){
  if (P.mode !== 'one') return [];
  const picked = new Set(P.sections.filter(s => s.pick).map(s => s.pick));
  return LECT.filter(L => isDeck(L) && !L.study && L.course === P.course && L.id !== P.target && MATS.some(m => m.lid === L.id && picked.has(m.id)));
}
function notesPanel(c){
  const P = NOTESIMP; if (!P || P.pending || P.course !== c) return '';
  const decks = notesDecks(c, P), {short} = deckShorts(decks), junk = P.junk && MATS.find(m => m.id === P.junk);
  const head = '<section class="panel" id="notespanel"><h2 class="panel-title">' + icon('cap') + 'Gotowe notatki z pliku</h2>';
  const close = '<div class="row-btns" style="margin-top:12px"><button class="btn sec" data-act="notescancel">Zamknij</button></div></section>';
  if (P.err) return head + '<p class="err">' + esc(P.err) + '</p>' + notesHelp() + close;
  if (!decks.length) return head + '<p>Najpierw dodaj do przedmiotu prezentacje, do których są te notatki („Dodaj PDF” wyżej albo „Notatki z prezentacji, bez nagrania” na ekranie głównym). Notatki odwołują się do ich slajdów.</p>' + close;
  const one = P.mode === 'one', tgt = P.target && LECT.find(l => l.id === P.target);
  const mode = P.sections.length > 1 || tgt ? '<div class="seg notes-mode" role="radiogroup">' +
    [['one', 'Jedne notatki'], ['each', 'Osobno do prezentacji']].map(([k, lab]) => '<button role="radio" data-act="notesmode" data-m="' + k + '" class="' + (P.mode === k ? 'on' : '') + '" aria-checked="' + (P.mode === k) + '">' + lab + '</button>').join('') + '</div>' +
    '<p class="help" style="margin:6px 0 0">' + (one ? 'Wszystkie części w jednym wpisie (np. notatki na kolokwium), z nagłówkami części; przy punktach źródło z nazwą prezentacji, np. „konw. 3, slajd 5”.' : 'Każda część trafia do wpisu swojej prezentacji.') + '</p>' : '';
  const title = one ? '<label class="lbl" for="notestitle">Tytuł notatek</label><input id="notestitle" value="' + esc(P.title || '') + '" autocomplete="off" autocapitalize="sentences">' +
    (tgt && tgt.study ? '<p class="help ocr-note">' + icon('alert') + 'Zastąpi obecne notatki „' + esc(tgt.topic) + '”.</p>' : '') : '';
  const rows = P.sections.map((s, i) => {
    const m = MATS.find(x => x.id === s.pick), L = deckOwner(m);
    const miss = m ? s.slides.filter(n => n > (m.pages || 0)).length : 0;
    const warn = !m ? '' : (miss ? '<p class="help ocr-note">' + icon('alert') + miss + ' ' + plural(miss, 'odwołanie', 'odwołania', 'odwołań') + ' do slajdów, których ta prezentacja nie ma (ma ' + (m.pages || 0) + ') – te punkty zostaną bez źródła. Sprawdź, czy to właściwa prezentacja.</p>' : '') +
      (!one && L && L.study ? '<p class="help ocr-note">' + icon('alert') + 'Zastąpi obecne opracowanie „' + esc(L.topic || L.course) + '”.</p>' : '') +
      (!one && L && !isDeck(L) ? '<p class="help ocr-note">' + icon('info') + 'Ta prezentacja jest przypięta do nagranego wykładu – notatki trafią do niego.</p>' : '');
    return '<div class="notes-sec"><div class="mat-name">' + esc(s.title || P.name) + '</div><div class="mat-meta">' + s.topics.length + ' ' + plural(s.topics.length, 'temat', 'tematy', 'tematów') + ' · ' + s.slides.length + ' ' + plural(s.slides.length, 'slajd', 'slajdy', 'slajdów') + ' w źródłach</div>' +
      '<label class="lbl" for="np' + i + '">' + (one ? 'Slajdy z prezentacji' : 'Prezentacja') + '</label><select id="np' + i + '" data-np="' + i + '"><option value="">– pomiń tę część –</option>' +
      decks.map(d => { const o = deckOwner(d); return '<option value="' + esc(d.id) + '"' + (d.id === s.pick ? ' selected' : '') + '>' + esc(short(d) + ' (' + (d.pages || 0) + ' sl.' + (o && !isDeck(o) ? ', wykład ' + fmtShort(o.startedAt) : '') + ')') + '</option>'; }).join('') + '</select>' +
      (m ? '<div class="mat-meta notes-to">' + icon('slides') + esc(m.name) + ' · ' + (m.pages || 0) + ' ' + plural(m.pages || 0, 'slajd', 'slajdy', 'slajdów') + '</div>' : '') + warn + '</div>';
  }).join('');
  const n = P.sections.filter(s => s.pick).length, dup = new Set(P.sections.filter(s => s.pick).map(s => s.pick)).size !== n;
  const spare = notesSpare(P), cleanN = spare.length + (junk ? 1 : 0);
  const clean = cleanN ? '<label class="notes-clean"><input type="checkbox" id="notesclean"' + (P.clean ? ' checked' : '') + '><span>' +
    (spare.length ? 'Usuń ' + spare.length + ' ' + plural(spare.length, 'osobny wpis', 'osobne wpisy', 'osobnych wpisów') + ' tych prezentacji bez notatek – prezentacje zostaną w przedmiocie i w źródłach.' : '') +
    (junk ? (spare.length ? ' ' : '') + 'Usuń „' + esc(junk.name) + '” z prezentacji przedmiotu – to ten plik z notatkami, dodany jako prezentacja.' : '') + '</span></label>' : '';
  return head + '<p class="help" style="margin-top:0">' + esc(P.name) + ': ' + P.sections.length + ' ' + plural(P.sections.length, 'część', 'części', 'części') + '. Notatki nie idą do AI – aplikacja tylko łączy źródła ze slajdami i zaznacza liczby, których na slajdach nie ma.</p>' +
    mode + title + rows + (dup ? '<p class="err">Dwie części wskazują tę samą prezentację – wybierz różne.</p>' : '') + clean +
    '<div class="row-btns" style="margin-top:14px"><button class="btn pri" data-act="notesgo"' + (n && !dup && !P.busy ? '' : ' disabled') + '>' + icon('check') + 'Dodaj notatki' + (!one && n > 1 ? ' (' + n + ')' : '') + '</button><button class="btn ghost" data-act="notescancel"' + (P.busy ? ' disabled' : '') + '>Anuluj</button></div>' +
    notesHelp() + '</section>';
}
function notesHelp(){
  return '<details class="notes-help"><summary>' + icon('next') + 'Jak ma wyglądać plik</summary><pre>' + esc('# Konwersatorium 1: tytuł     ← osobna część dla każdej prezentacji\n## Temat\n- punkt notatki {P4}        ← slajd 4 tej prezentacji\n> [!DEF] **pojęcie** – definicja {P5}\n> [!PRZ] Przesłanki {P6}\n> 1. …\n| tabela | … |\n{P7, P9}\n?? pytanie || odpowiedź {P4}') + '</pre><p class="help">Zamiast {P4} może być {slajd 4}. Ramki: DEF, PRZ, EX, SPR, EGZ, WYK. Plik .md albo .txt, albo PDF z notatkami, do którego taki plik jest dołączony.</p></details>';
}
// one part of the file -> study topics, the same way "Opracuj do nauki" finishes a model's answer (finishTopic), so they behave the same
async function notesTopics(s, m, refs, label, st){
  const bySlide = new Map((await matChunks([m.id])).map(c => [c.slide || c.page, c]));
  const topics = [];
  for (const t of s.topics){
    const src = {}, ns = [...new Set((t.md.match(/\{P(\d+)\}/g) || []).map(x => +x.slice(2, -1)))];
    for (const n of ns){ const c = bySlide.get(n); if (c) src['P' + n] = {mid:m.id, key:c.key, kind:'slides', name:m.name, label:label(c, n), x:c.text}; else st.lost++; }
    const req = {src, written:Object.values(src).map(r => r.x).join('\n'), deck:true};
    const tt = {title:t.title, slides:ns.filter(n => bySlide.has(n)), win:null, ck:[], done:true, md:''};
    tt.md = finishTopic(t.md, req, tt, refs);
    st.checks += (tt.md.match(/\{\?\}/g) || []).length;
    topics.push(tt);
  }
  return topics;
}
async function notesApply(){
  const P = NOTESIMP; if (!P || P.busy) return;
  const todo = P.sections.filter(s => s.pick); if (!todo.length) return;
  const one = P.mode === 'one', tgt = P.target && LECT.find(l => l.id === P.target);
  if (one){ const t = (($('#notestitle') || {}).value || '').trim(); if (t) P.title = t.slice(0, 200); }
  const clean = !!($('#notesclean') || {}).checked, spare = clean ? notesSpare(P) : [], junk = clean && P.junk && MATS.find(m => m.id === P.junk);
  const repl = one ? (tgt && tgt.study ? [tgt] : []) : todo.map(s => deckOwner(MATS.find(m => m.id === s.pick))).filter(L => L && L.study);
  if (repl.length && !confirm('Zastąpić obecne opracowanie ' + (repl.length === 1 ? '„' + (repl[0].topic || repl[0].course) + '”' : 'w ' + repl.length + ' wpisach') + ' notatkami z pliku?')) return;
  P.busy = true; render();
  const done = [], st = {lost:0, checks:0};
  try {
    if (one){
      const decks = notesDecks(P.course, P), {tag} = deckShorts(decks), refs = [], topics = [], picked = [];
      for (const s of todo){
        const m = MATS.find(x => x.id === s.pick); if (!m) continue;
        const tg = tag(m), part = await notesTopics(s, m, refs, (c, n) => tg + ', slajd ' + n, st);
        if (part.length && todo.length > 1) part[0].md = '# ' + (s.title || m.name) + '\n' + part[0].md;      // the part's heading above its first topic
        topics.push(...part); picked.push(m);
      }
      if (topics.length){
        // the separate entries go first, so their presentations can belong to the combined one
        for (const L of spare) await notesDrop(L);
        if (junk) await notesDropMat(junk);
        let L = tgt;
        if (!L){
          let id = 'L' + Date.now().toString(36); while (LECT.some(l => l.id === id)) id += 'x';
          L = {id, course:P.course, topic:P.title || P.name, startedAt:Date.now(), endedAt:Date.now(), durationSec:0, transcript:[], notes:'', summary:'', notedChars:0, status:'done', source:'deck', multi:true};
          LECT.push(L); sortLect();
        } else if (P.title) L.topic = P.title;
        L.decks = picked.map(m => m.id);
        L.study = {v:1, state:'done', topics, refs, startedAt:Date.now(), doneAt:Date.now()};
        STUDY_TAB[L.id] = 'study'; delete PLANS[L.id];
        await DB.put(L); done.push(L);
        for (const m of picked) if (!m.lid){ m.lid = L.id; delete m.auto; await DB.putIn('materials', m); }      // free presentations belong to these notes now
      }
    } else {
      if (junk) await notesDropMat(junk);
      for (const s of todo){
        const m = MATS.find(x => x.id === s.pick); if (!m) continue;
        let L = deckOwner(m);
        if (!L) L = await deckEntry(m.id);
        else if (L.multi){      // the presentation belongs to combined notes: a separate entry next to them
          let id = 'L' + Date.now().toString(36); while (LECT.some(l => l.id === id)) id += 'x';
          L = {id, course:m.course, topic:m.name, startedAt:Date.now(), endedAt:Date.now(), durationSec:0, transcript:[], notes:'', summary:'', notedChars:0, status:'done', source:'deck'};
          LECT.push(L); sortLect();
        }
        if (!L) continue;
        const refs = [], topics = await notesTopics(s, m, refs, (c, n) => c.label || 'slajd ' + n, st);
        if (!topics.length) continue;
        L.study = {v:1, state:'done', topics, refs, startedAt:Date.now(), doneAt:Date.now()};
        STUDY_TAB[L.id] = 'study'; delete PLANS[L.id];
        await DB.put(L); done.push(L);
      }
    }
  } catch (e){ P.busy = false; P.err = (e && e.message) || String(e); render(); return; }
  NOTESIMP = null;
  const tail = (lost => lost ? ' ' + lost + ' ' + plural(lost, 'odwołanie', 'odwołania', 'odwołań') + ' do nieistniejących slajdów pominięte.' : '')(st.lost) + (st.checks ? ' Do sprawdzenia: ' + st.checks + '.' : '') +
    (spare.length || junk ? ' Usunięte zbędne wpisy: ' + (spare.length + (junk ? 1 : 0)) + '.' : '');
  if (done.length === 1){ go('lecture', done[0].id); toast('Notatki dodane bez AI.' + tail, 5000); }
  else { render(); toast('Notatki dodane bez AI do ' + done.length + ' ' + plural(done.length, 'wpisu', 'wpisów', 'wpisów') + '.' + tail, 5000); }
}
// an entry without notes goes; its presentation stays in the subject (as after "Usuń z archiwum")
async function notesDrop(L){
  LECT = LECT.filter(l => l.id !== L.id); await DB.del(L.id);
  for (const m of MATS.filter(x => x.lid === L.id)){ m.lid = ''; delete m.auto; await DB.putIn('materials', m); }
}
// the notes file added as a presentation: its entry (if it has no notes) and the material go
async function notesDropMat(m){
  const L = deckOwner(m); if (L && isDeck(L) && !L.study) await notesDrop(L);
  await deleteMaterial(m.id);
}

/* ================= markdown ================= */
// "⟦t:3-9⟧" lines tie the notes that follow to transcript entries 3..9 (the fragment they were written from)
const MARK_RE = /^⟦t:(\d+)-(\d+)⟧$/;
const CALL_KINDS = {DEF:{lab:'Definicja', ic:'book', cls:'def', fill:'F3F2FB', col:'7F77DD'}, PRZ:{lab:'Przesłanki', ic:'list', cls:'prz', fill:'F4F3EF', col:'8A887F'}, EX:{lab:'Przykład z wykładu', ic:'bulb', cls:'ex', fill:'EEF7F2', col:'1D9E75'}, EGZ:{lab:'Na egzamin', ic:'alert', cls:'egz', fill:'FCEFEF', col:'D84A47'}, UST:{lab:'Ustalenie', ic:'check', cls:'ust', fill:'EAF6EF', col:'1D9E75'}, WYK:{lab:'Wykładowca podkreślił', ic:'mic', cls:'wyk', fill:'EAF1FB', col:'2F6FD1'}, SPR:{lab:'Sprawdzone ze źródłem', ic:'alert', cls:'spr', fill:'FBF3E4', col:'BA7517'}, NOW:{lab:'Nie omówiono na zajęciach', ic:'info', cls:'now', fill:'F2F1EE', col:'8A887F'}};
function mdLine(line){
  let m;
  if ((m = line.match(/^(\s*)[-*•–]\s+(.*)$/))) return {t:'li', lvl:Math.min(Math.floor(m[1].replace(/\t/g, '  ').length / 2), 2), text:m[2]};
  if ((m = line.match(/^(\s*)(\d+)[.)]\s+(.*)$/))) return {t:'ol', lvl:Math.min(Math.floor(m[1].length / 2), 2), n:m[2], text:m[3]};
  return {t:'p', text:line.trim()};
}
const splitRow = l => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());
function mdBlocks(md, keepMarks){
  const out = [], lines = String(md || '').split(/\r?\n/); let call = null, tab = null, rng = null;
  const close = () => { if (call){ out.push(call); call = null; } if (tab){ if (tab.head.length) out.push(tab); tab = null; } };
  for (const raw of lines){
    const line = raw.replace(/\s+$/, ''); let m;
    if ((m = line.trim().match(MARK_RE))){ close(); rng = {a:+m[1], b:+m[2]}; if (keepMarks) out.push({t:'mark', a:rng.a, b:rng.b}); continue; }
    // callout blocks: "> [!DEF] …" then "> …" lines
    if ((m = line.match(/^\s*>\s?(.*)$/))){
      const inner = m[1]; let k;
      if ((k = inner.match(/^\[!(DEF|PRZ|EX|EGZ|UST|WYK|SPR|NOW)\]\s*(.*)$/i))){
        close(); const kind = k[1].toUpperCase();
        call = {t:'call', kind, title:kind === 'PRZ' && k[2] && !/^\d+[.)]\s/.test(k[2]) ? k[2].replace(/[:：]\s*$/, '') : '', lines:[], rng};
        if (k[2] && !call.title) call.lines.push(mdLine(k[2]));
        continue;
      }
      if (call){ if (inner.trim()) call.lines.push(mdLine(inner)); continue; }
      if (inner.trim()){ close(); out.push({t:'p', text:inner.trim(), rng}); }
      continue;
    }
    if (call && !line.trim()) { close(); continue; }
    if (call) close();
    // tables
    if (/^\s*\|.*\|\s*$/.test(line)){
      if (/^\s*\|[\s:|-]+\|\s*$/.test(line) && line.includes('-')) continue;
      const cells = splitRow(line);
      if (!tab){ tab = {t:'table', head:cells, rows:[], rng}; } else tab.rows.push(cells);
      continue;
    }
    if (tab) close();
    if (!line.trim()) continue;
    if ((m = line.match(/^\s*\?\?\s*(.+?)\s*(?:\|\||\s\|\s|→)\s*(.+)$/))){ out.push({t:'q', q:m[1], a:m[2], rng}); continue; }
    if (line.trim() === '<<<PB>>>'){ out.push({t:'pb'}); continue; }
    if ((m = line.match(/^!\[([^\]]*)\]\(img:([^)]+)\)$/))){ out.push({t:'img', alt:m[1], key:m[2]}); continue; }
    if ((m = line.match(/^\s{0,3}(#{1,4})\s+(.*)$/))){ out.push({t:'h', lvl:Math.min(m[1].length, 3), text:m[2].replace(/\s*#+\s*$/, '')}); continue; }
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)){ out.push({t:'hr'}); continue; }
    out.push({...mdLine(line), rng});
  }
  close();
  return out;
}
const blockText = b => b.t === 'call' ? b.lines.map(l => l.text).join(' ') : b.t === 'q' ? b.q + ' ' + b.a : b.t === 'table' ? [b.head, ...b.rows].flat().join(' ') : (b.text || '');
function inlineRuns(text){
  const runs = [], re = /\*\*([^*]+)\*\*|__([^_]+)__|\*([^*\n]+)\*|`([^`]+)`|\s?⟪([^⟫]+)⟫/g; let last = 0, m;
  while ((m = re.exec(text))){
    if (m.index > last) runs.push({text:text.slice(last, m.index)});
    if (m[1] || m[2]) runs.push({text:m[1] || m[2], b:true}); else if (m[3]) runs.push({text:m[3], i:true}); else if (m[5]) runs.push({text:' (' + m[5] + ')', src:true}); else runs.push({text:m[4]});
    last = re.lastIndex;
  }
  if (last < text.length) runs.push({text:text.slice(last)});
  return runs;
}
const runsHtml = t => inlineRuns(t).map(r => r.b ? '<b>' + esc(r.text) + '</b>' : r.i ? '<i>' + esc(r.text) + '</i>' : r.src ? '<span class="srcnote">' + esc(r.text) + '</span>' : esc(r.text)).join('');
const lineHtml = l => l.t === 'ol' ? '<div class="cl-ol"><span class="n">' + esc(l.n) + '</span><span>' + runsHtml(l.text) + '</span></div>' : l.t === 'li' ? '<div class="li l' + l.lvl + '">' + runsHtml(l.text) + '</div>' : '<p>' + runsHtml(l.text) + '</p>';
// jump: optional function(block) -> chip html (lecture view links notes to the transcript)
function mdHtml(md, jump){
  const bl = mdBlocks(md).filter(b => b.t !== 'pb' && b.t !== 'img');
  const chip = b => jump ? jump(b) : '';
  let num = 0;
  return bl.map((b, i) => {
    if (b.t === 'h') num = 0; else if (b.t === 'li' && !b.lvl) num++;
    if (b.t === 'h') return '<h' + b.lvl + '>' + runsHtml(b.text) + '</h' + b.lvl + '>';
    if (b.t === 'hr') return '<hr>';
    if (b.t === 'li') return '<div class="li l' + b.lvl + (/^\*\*Ważne:?\*\*/i.test(b.text) ? ' imp' : '') + '"' + (b.lvl ? '' : ' data-n="' + num + '"') + '>' + runsHtml(b.text) + chip(b) + '</div>';
    if (b.t === 'ol') return '<div class="ol" style="margin-left:' + (b.lvl * 18) + 'px">' + esc(b.n) + '. ' + runsHtml(b.text) + chip(b) + '</div>';
    if (b.t === 'call'){ const k = CALL_KINDS[b.kind]; return '<div class="call ' + k.cls + '"><div class="call-lab">' + icon(k.ic) + esc(b.title || k.lab) + chip(b) + '</div>' + b.lines.map(lineHtml).join('') + '</div>'; }
    if (b.t === 'table'){ const n = Math.max(b.head.length, ...b.rows.map(r => r.length)); const cell = (c, tag) => '<' + tag + '>' + runsHtml(c || '') + '</' + tag + '>';
      return '<div class="ntab-w"><table class="ntab"><thead><tr>' + Array.from({length:n}, (_, j) => cell(b.head[j], 'th')).join('') + '</tr></thead><tbody>' + b.rows.map(r => '<tr>' + Array.from({length:n}, (_, j) => cell(r[j], 'td')).join('') + '</tr>').join('') + '</tbody></table></div>'; }
    if (b.t === 'q') return (i === 0 || bl[i - 1].t !== 'q' ? '<div class="q-head">' + icon('cap') + 'Sprawdź się</div>' : '') + '<details class="qk"><summary>' + runsHtml(b.q) + '</summary><div>' + runsHtml(b.a) + '</div></details>';
    return '<p>' + runsHtml(b.text) + chip(b) + '</p>';
  }).join('');
}
function tidyNotes(md, keepMarks){
  const lines = String(md || '').split(/\r?\n/), pre = {body:[]}, secs = [], byKey = new Map(); let cur = null, mark = '';
  const keyOf = t => t.toLowerCase().replace(/\*+/g, '').replace(/\((c\.\s*d\.|cd|ciąg dalszy)\)/g, '').replace(/[–—-]\s*ciąg dalszy/g, '').replace(/[\s.:;,–—-]+$/g, '').replace(/\s+/g, ' ').trim();
  for (const line of lines){
    if (MARK_RE.test(line.trim())){ mark = line.trim(); continue; }
    const m = line.match(/^\s{0,3}(#{1,4})\s+(.*)$/);
    if (m){
      const title = m[2].replace(/\s*#+\s*$/, '').replace(/\s*\((c\.\s*d\.|cd|ciąg dalszy)\)\s*$/i, '').trim(), key = keyOf(title), lvl = m[1].length;
      if (byKey.has(key)){ cur = byKey.get(key); cur.lvl = Math.min(cur.lvl, lvl); }
      else { cur = {title, lvl, body:[]}; byKey.set(key, cur); secs.push(cur); }
      continue;
    }
    const sec = cur || pre;
    // the range travels with the content when sections are merged
    if (keepMarks && mark && line.trim() && sec.mark !== mark){ sec.body.push('', mark); sec.mark = mark; }
    sec.body.push(line);
  }
  const clean = arr => arr.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return [clean(pre.body), ...secs.map(x => '#'.repeat(Math.max(2, x.lvl)) + ' ' + x.title + '\n' + clean(x.body))].filter(Boolean).join('\n\n');
}
const stripMarks = md => String(md || '').split('\n').filter(l => !MARK_RE.test(l.trim())).join('\n');
function mdPlain(md){
  md = String(md || '').replace(/\s?⟪([^⟫]+)⟫/g, ' ($1)');
  return mdBlocks(md).map(b => b.t === 'h' ? '\n' + b.text.toUpperCase() : b.t === 'hr' ? '' : b.t === 'li' ? '  '.repeat(b.lvl) + '• ' + b.text : b.t === 'ol' ? b.n + '. ' + b.text
    : b.t === 'call' ? (b.title || CALL_KINDS[b.kind].lab).toUpperCase() + ':\n' + b.lines.map(l => (l.t === 'ol' ? l.n + '. ' : '  ') + l.text).join('\n')
    : b.t === 'table' ? [b.head, ...b.rows].map(r => r.join(' | ')).join('\n')
    : b.t === 'q' ? 'Pytanie: ' + b.q + '\nOdpowiedź: ' + b.a : (b.text || '')).join('\n').replace(/\*\*([^*]+)\*\*/g, '$1').replace(/\*([^*\n]+)\*/g, '$1').trim();
}

/* ---------- notes ↔ transcript ---------- */
const STOP = new Set('jest oraz przez tylko jako tego albo ktory ktora ktore ktorzy moze musi bedzie jesli wiec takze czyli nawet tych tym sobie bardzo jednak wtedy kiedy gdzie ktos czego ktorym ktorej taki takie tutaj teraz panstwo prosze dobrze mamy jakis jakie sprawy sprawa wazne'.split(' '));
function wordKeys(text){
  const out = new Set();
  for (const w of fold(String(text).replace(/\*\*|[*_`]/g, '')).split(/[^a-z0-9]+/)){
    if (!w || STOP.has(w)) continue;
    if (/^\d+$/.test(w)){ if (w.length <= 4) out.add('#' + w); continue; }
    if (w.length < 4) continue;
    out.add(w.length > 6 ? w.slice(0, 6) : w);
  }
  return out;
}
function makeMatcher(L){
  const tr = L.transcript || [], keys = tr.map(x => wordKeys(showTr(x.text))), df = new Map();
  keys.forEach(s => s.forEach(k => df.set(k, (df.get(k) || 0) + 1)));
  const idf = k => Math.log(1 + tr.length / (df.get(k) || 1));
  return (text, rng) => {
    if (!tr.length) return null;
    const q = wordKeys(text); if (!q.size && !rng) return null;
    let a = 0, b = tr.length - 1;
    if (rng){ a = Math.max(0, rng.a - 1); b = Math.min(tr.length - 1, rng.b + 1); }
    let best = -1, score = 0;
    for (let i = a; i <= b; i++){ let s = 0; q.forEach(k => { if (keys[i].has(k)) s += idf(k); }); if (s > score + 1e-9){ score = s; best = i; } }
    if (best < 0 || (!rng && score < 2)) return rng ? {i:Math.min(tr.length - 1, rng.a), q} : null;
    return {i:best, q};
  };
}
// chip that jumps from a piece of the notes to the place in the transcript it came from
function jumpChips(L){
  const match = makeMatcher(L);
  return b => {
    if (b.t === 'h' || b.t === 'hr' || b.t === 'table' || b.t === 'q') return '';
    const r = match(blockText(b), b.rng); if (!r) return '';
    const x = L.transcript[r.i];
    return '<button class="jump" data-act="jump" data-id="' + esc(L.id) + '" data-i="' + r.i + '" data-k="' + esc([...r.q].join(' ')) + '" aria-label="Pokaż w transkrypcji, ' + fmtDur(x.t || 0) + '">' + (lectureHasAudio(L) && x.a ? playIcon : icon('next')) + fmtDur(x.t || 0) + '</button>';
  };
}
function highlightRow(L, i, keys){
  const row = document.querySelector('.tseg[data-i="' + Number(i) + '"]'); if (!row) return;
  document.querySelectorAll('.tseg.hit').forEach(r => { r.classList.remove('hit'); const t = r.querySelector('.tx'); if (t && t.dataset.raw) t.innerHTML = (t.dataset.spk || '') + esc(t.dataset.raw); });
  const tx = row.querySelector('.tx'), spk = tx.querySelector('.spk'); if (spk && !tx.dataset.spk) tx.dataset.spk = spk.outerHTML; if (!tx.dataset.raw){ const c = tx.cloneNode(true); const s2 = c.querySelector('.spk'); if (s2) s2.remove(); tx.dataset.raw = c.textContent; }
  const ks = new Set(String(keys || '').split(' ').filter(Boolean));
  tx.innerHTML = (tx.dataset.spk || '') + tx.dataset.raw.split(/(\s+)/).map(w => { const k = [...wordKeys(w)][0]; return k && ks.has(k) ? '<mark>' + esc(w) + '</mark>' : esc(w); }).join('');
  row.classList.add('hit');
}
// "back to the notes": remembers where in the notes the jump started
let BACK = null;
function showBack(chip){
  const src = chip.closest('.li, .ol, .call, p') || chip;
  BACK = {el:src, y:window.scrollY, armed:false};
  const b = $('#backnotes'); b.innerHTML = icon('back') + 'Wróć do notatek'; b.hidden = false;
  setTimeout(() => { if (BACK) BACK.armed = true; }, 1200);
}
function hideBack(){ BACK = null; const b = $('#backnotes'); if (b) b.hidden = true; }
function goBack(){
  const t = BACK; hideBack(); if (!t) return;
  if (t.el && document.body.contains(t.el)){
    const y = t.el.getBoundingClientRect().top + window.scrollY - Math.max(80, window.innerHeight * 0.3);
    window.scrollTo({top:Math.max(0, y), behavior:'smooth'});
    t.el.classList.remove('srcflash'); void t.el.offsetWidth; t.el.classList.add('srcflash');
  } else window.scrollTo({top:t.y, behavior:'smooth'});
}
// once the person scrolls back to that place by hand, the button is not needed
window.addEventListener('scroll', () => {
  if (!BACK || !BACK.armed || !BACK.el || !document.body.contains(BACK.el)) return;
  const r = BACK.el.getBoundingClientRect(); if (r.bottom > 0 && r.top < window.innerHeight * 0.8) hideBack();
}, {passive:true});
function jumpTo(lid, i, keys){
  const L = LECT.find(l => l.id === lid); if (!L) return;
  const box = $('#trbox'); if (box) box.open = true;
  highlightRow(L, i, keys);
  if (lectureHasAudio(L) && L.transcript[i] && L.transcript[i].a) playEntry(lid, i, false);
  // wait for the opened transcript to lay out before scrolling to the sentence
  requestAnimationFrame(() => setTimeout(() => {
    const row = document.querySelector('.tseg[data-i="' + Number(i) + '"]'); if (!row) return;
    const y = row.getBoundingClientRect().top + window.scrollY - Math.max(80, window.innerHeight * 0.3);
    window.scrollTo({top:Math.max(0, y), behavior:'smooth'});
    row.classList.remove('flash'); void row.offsetWidth; row.classList.add('flash');
  }, 60));
}

/* ---------- from a search result straight to the matching place in the lecture ---------- */
// marks the first match in each text node; returns the first mark, or the smallest element containing the phrase when it spans formatting
function markFind(roots, q){
  let first = null;
  for (const root of roots){
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), nodes = [];
    while (w.nextNode()) nodes.push(w.currentNode);
    for (const n of nodes){
      const t = n.nodeValue, f = fold(t), i = f.indexOf(q);
      if (i < 0 || f.length !== t.length) continue;
      const m = document.createElement('mark'); m.className = 'find';
      const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + q.length); r.surroundContents(m);
      if (!first) first = m;
    }
  }
  if (first) return first;
  for (const root of roots){
    const els = [...root.querySelectorAll('li, p, td, th, h2, h3, h4, blockquote, .tx, div')].filter(e => fold(e.textContent.replace(/\s+/g, ' ')).includes(q));
    const leaf = els.find(e => !els.some(o => o !== e && e.contains(o)));
    if (leaf){ leaf.classList.add('find-box'); return leaf; }
  }
  return null;
}
function findInLecture(L, q){
  if (!q) return;
  requestAnimationFrame(() => setTimeout(() => {
    if (!(VIEW.name === 'lecture' && VIEW.arg === L.id)) return;
    const notes = () => [...document.querySelectorAll('.paper .doc-title, .paper .summary, .paper .events, .paper .md')];
    let hit = markFind(notes(), q);
    if (!hit && studyReady(L)){   // the match is under the other tab ("Do nauki" / "Z zajęć")
      const was = STUDY_TAB[L.id] || 'study'; STUDY_TAB[L.id] = was === 'study' ? 'notes' : 'study'; render(); hit = markFind(notes(), q);
      if (!hit){ STUDY_TAB[L.id] = was; render(); }
    }
    if (!hit){
      const row = [...document.querySelectorAll('.tseg')].find(r => fold((r.querySelector('.tx') || r).textContent.replace(/\s+/g, ' ')).includes(q));
      if (row){ const box = $('#trbox'); if (box) box.open = true; hit = markFind([row.querySelector('.tx') || row], q) || row; row.classList.remove('flash'); void row.offsetWidth; row.classList.add('flash'); }
    }
    if (!hit) return;
    requestAnimationFrame(() => {
      const y = hit.getBoundingClientRect().top + window.scrollY - Math.max(80, window.innerHeight * 0.3);
      window.scrollTo({top:Math.max(0, y), behavior:'smooth'});
    });
  }, 60));
}

function lectureMd(L){
  const title = L.course + (L.topic ? ' — ' + L.topic : '');
  const meta = isDeck(L) ? fmtDate(L.startedAt) : fmtDate(L.startedAt) + ', ' + fmtTime(L.startedAt) + (L.durationSec ? ' · ' + fmtDur(L.durationSec) : '');
  if (studyReady(L)) return '# ' + title + '\n\n*' + meta + ' · notatki do nauki na podstawie ' + (isDeck(L) ? 'prezentacji i materiałów, bez nagrania wykładu' : 'materiałów i wykładu') + '*\n\n' + studyDocMd(L);
  return '# ' + title + '\n\n*' + meta + '*\n\n' + (L.summary ? L.summary + '\n\n---\n\n' : '') + (L.notes ? tidyNotes(L.notes) : '(brak notatek)');
}

/* ================= .docx (minimal, no dependencies) ================= */
const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++){ let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(u8){ let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC_T[(c ^ u8[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
function zipStore(files, type){
  const enc = new TextEncoder(), parts = [], central = []; let off = 0;
  for (const f of files){
    const name = enc.encode(f.name), data = typeof f.data === 'string' ? enc.encode(f.data) : f.data, crc = crc32(data);
    const lh = new DataView(new ArrayBuffer(30)); lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(12, 0x21, true);
    lh.setUint32(14, crc, true); lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true); lh.setUint16(26, name.length, true);
    parts.push(new Uint8Array(lh.buffer), name, data);
    const ch = new DataView(new ArrayBuffer(46)); ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(14, 0x21, true);
    ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true); ch.setUint16(28, name.length, true); ch.setUint32(42, off, true);
    central.push(new Uint8Array(ch.buffer), name); off += 30 + name.length + data.length;
  }
  const csize = central.reduce((a, b) => a + b.length, 0), e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, csize, true); e.setUint32(16, off, true);
  return new Blob([...parts, ...central, new Uint8Array(e.buffer)], {type:type || 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
}
function buildDocx(md, images){
  images = images || {}; const media = [];
  const x = s => String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const run = r => '<w:r>' + (r.src ? '<w:rPr><w:color w:val="808080"/><w:sz w:val="16"/></w:rPr>' : r.b || r.i ? '<w:rPr>' + (r.b ? '<w:b/>' : '') + (r.i ? '<w:i/>' : '') + '</w:rPr>' : '') + '<w:t xml:space="preserve">' + x(r.text) + '</w:t></w:r>';
  const runs = t => inlineRuns(t).map(run).join('');
  const body = mdBlocks(md).map(b => {
    if (b.t === 'h') return '<w:p><w:pPr><w:pStyle w:val="Heading' + b.lvl + '"/></w:pPr>' + runs(b.text) + '</w:p>';
    if (b.t === 'pb') return '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
    if (b.t === 'img'){
      const im = images[b.key]; if (!im) return '';
      const n = media.length + 1, maxW = 5486400, cx = Math.min(maxW, Math.round((im.w || 1600) * 9525 * 0.45)), cy = Math.round(cx * (im.h || 1200) / (im.w || 1600));
      media.push({n, data:im.data});
      return '<w:p><w:pPr><w:spacing w:after="60"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="' + cx + '" cy="' + cy + '"/><wp:docPr id="' + n + '" name="Zdjecie ' + n + '"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="' + n + '" name="img' + n + '.jpeg"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdImg' + n + '"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="' + cx + '" cy="' + cy + '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>' + (b.alt ? '<w:p><w:pPr><w:spacing w:after="200"/></w:pPr>' + run({text:b.alt, i:true}) + '</w:p>' : '');
    }
    if (b.t === 'hr') return '<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="BBBBBB"/></w:pBdr></w:pPr></w:p>';
    if (b.t === 'li') return '<w:p><w:pPr><w:numPr><w:ilvl w:val="' + b.lvl + '"/><w:numId w:val="1"/></w:numPr><w:spacing w:after="80"/></w:pPr>' + runs(b.text) + '</w:p>';
    if (b.t === 'call'){
      const k = CALL_KINDS[b.kind], pp = after => '<w:pPr><w:pBdr><w:left w:val="single" w:sz="24" w:space="8" w:color="' + k.col + '"/></w:pBdr><w:shd w:val="clear" w:color="auto" w:fill="' + k.fill + '"/><w:ind w:left="200" w:right="120"/><w:spacing w:before="0" w:after="' + after + '"/></w:pPr>';
      const lab = '<w:p>' + pp(20) + '<w:r><w:rPr><w:b/><w:color w:val="666666"/><w:sz w:val="18"/></w:rPr><w:t xml:space="preserve">' + x(b.title || k.lab) + '</w:t></w:r></w:p>';
      return lab + b.lines.map((l, i) => '<w:p>' + pp(i === b.lines.length - 1 ? 160 : 20) + (l.t === 'ol' ? run({text:l.n + '. '}) : l.t === 'li' ? run({text:'• '}) : '') + runs(l.text) + '</w:p>').join('');
    }
    if (b.t === 'table'){
      const n = Math.max(b.head.length, ...b.rows.map(r => r.length)), bd = 'w:val="single" w:sz="6" w:space="0" w:color="7A7A7A"';
      const cell = (t, h) => '<w:tc><w:tcPr><w:tcW w:w="' + Math.floor(5000 / n) + '" w:type="pct"/>' + (h ? '<w:shd w:val="clear" w:color="auto" w:fill="EDEBE5"/>' : '') + '</w:tcPr><w:p><w:pPr><w:spacing w:before="40" w:after="40"/></w:pPr>' + (h ? run({text:(t || '').replace(/\*\*/g, ''), b:true}) : runs(t || '')) + '</w:p></w:tc>';
      return '<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders><w:top ' + bd + '/><w:left ' + bd + '/><w:bottom ' + bd + '/><w:right ' + bd + '/><w:insideH ' + bd + '/><w:insideV ' + bd + '/></w:tblBorders><w:tblCellMar><w:left w:w="100" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr>' +
        '<w:tr><w:trPr><w:tblHeader/></w:trPr>' + Array.from({length:n}, (_, j) => cell(b.head[j], true)).join('') + '</w:tr>' + b.rows.map(r => '<w:tr>' + Array.from({length:n}, (_, j) => cell(r[j], false)).join('') + '</w:tr>').join('') + '</w:tbl><w:p><w:pPr><w:spacing w:after="60"/></w:pPr></w:p>';
    }
    if (b.t === 'q') return '<w:p><w:pPr><w:spacing w:after="0"/><w:ind w:left="200"/></w:pPr>' + run({text:'Pytanie: ', b:true}) + runs(b.q) + '</w:p><w:p><w:pPr><w:spacing w:after="100"/><w:ind w:left="200"/></w:pPr><w:r><w:rPr><w:color w:val="555555"/></w:rPr><w:t xml:space="preserve">Odpowiedź: </w:t></w:r>' + inlineRuns(b.a).map(r => run({...r, i:true})).join('') + '</w:p>';
    if (b.t === 'ol') return '<w:p><w:pPr><w:ind w:left="' + (360 + b.lvl * 360) + '" w:hanging="360"/><w:spacing w:after="40"/></w:pPr>' + run({text:b.n + '. '}) + runs(b.text) + '</w:p>';
    return '<w:p>' + runs(b.text) + '</w:p>';
  }).join('');
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"', head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const lvl = (i, ch) => '<w:lvl w:ilvl="' + i + '"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="' + ch + '"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="' + (360 + i * 360) + '" w:hanging="360"/></w:pPr></w:lvl>';
  const hs = (n, sz, before) => '<w:style w:type="paragraph" w:styleId="Heading' + n + '"><w:name w:val="heading ' + n + '"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="' + before + '" w:after="80"/><w:outlineLvl w:val="' + (n - 1) + '"/></w:pPr><w:rPr><w:b/><w:sz w:val="' + sz + '"/><w:szCs w:val="' + sz + '"/></w:rPr></w:style>';
  return zipStore([
    {name:'[Content_Types].xml', data:head + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpeg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/></Types>'},
    {name:'_rels/.rels', data:head + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'},
    {name:'word/_rels/document.xml.rels', data:head + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>' + media.map(m => '<Relationship Id="rIdImg' + m.n + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/img' + m.n + '.jpeg"/>').join('') + '</Relationships>'},
    {name:'word/styles.xml', data:head + '<w:styles ' + W + '><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="pl-PL"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' + hs(1, 36, 0) + hs(2, 28, 280) + hs(3, 24, 200) + '</w:styles>'},
    {name:'word/numbering.xml', data:head + '<w:numbering ' + W + '><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>' + lvl(0, '•') + lvl(1, '–') + lvl(2, '·') + '</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>'},
    ...media.map(m => ({name:'word/media/img' + m.n + '.jpeg', data:new Uint8Array(m.data)})),
    {name:'word/document.xml', data:head + '<w:document ' + W + ' xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>' + body + '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>'}
  ]);
}
const fileBase = L => (L.course + (L.topic ? ' - ' + L.topic : '') + ' ' + new Date(L.startedAt).toISOString().slice(0, 10)).replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90);
async function saveFile(blob, name){
  if (isIOS && navigator.canShare){
    const f = new File([blob], name, {type:blob.type});
    try { if (navigator.canShare({files:[f]})){ await navigator.share({files:[f]}); return true; } } catch (e){ if (e && e.name === 'AbortError') return false; }
  }
  saveBlob(blob, name); return true;
}
function saveBlob(blob, name){ const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000); }
async function shareLecture(L){
  const file = new File([lectureDocx(L)], fileBase(L) + '.docx', {type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
  try {
    if (navigator.canShare && navigator.canShare({files:[file]})) return await navigator.share({files:[file], title:fileBase(L)});
    if (navigator.share) return await navigator.share({title:fileBase(L), text:mdPlain(lectureMd(L))});
    saveBlob(file, file.name);
  } catch (e){ if (e && e.name !== 'AbortError') saveBlob(file, file.name); }
}

/* ================= UI ================= */
const ICONS = {
  settings:'<line x1="21" x2="14" y1="4" y2="4"/><line x1="10" x2="3" y1="4" y2="4"/><line x1="21" x2="12" y1="12" y2="12"/><line x1="8" x2="3" y1="12" y2="12"/><line x1="21" x2="16" y1="20" y2="20"/><line x1="12" x2="3" y1="20" y2="20"/><line x1="14" x2="14" y1="2" y2="6"/><line x1="8" x2="8" y1="10" y2="14"/><line x1="16" x2="16" y1="18" y2="22"/>',
  back:'<path d="m15 18-6-6 6-6"/>',
  next:'<path d="m9 18 6-6-6-6"/>',
  share:'<path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><polyline points="16 6 12 2 8 6"/><line x1="12" x2="12" y1="2" y2="15"/>',
  download:'<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/>',
  copy:'<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  moon:'<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
  contrast:'<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18Z" fill="currentColor"/>',
  redo:'<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
  trash:'<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2"/>',
  flag:'<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" x2="4" y1="22" y2="15"/>',
  edit:'<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/><path d="m15 5 4 4"/>',
  search:'<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  cap:'<path d="M21.42 10.922a1 1 0 0 0-.019-1.838L12.83 5.18a2 2 0 0 0-1.66 0L2.6 9.08a1 1 0 0 0 0 1.832l8.57 3.908a2 2 0 0 0 1.66 0z"/><path d="M22 10v6"/><path d="M6 12.5V16a6 3 0 0 0 12 0v-3.5"/>',
  x:'<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  list:'<line x1="10" x2="21" y1="6" y2="6"/><line x1="10" x2="21" y1="12" y2="12"/><line x1="10" x2="21" y1="18" y2="18"/><path d="M4 6h1v4"/><path d="M4 10h2"/><path d="M6 18H4c0-1 2-2 2-3s-1-1.5-2-1"/>',
  bulb:'<path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6"/><path d="M10 22h4"/>',
  alert:'<circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/>',
  check:'<path d="M20 6 9 17l-5-5"/>',
  link:'<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  users:'<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  scale:'<path d="m16 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/><path d="m2 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/><path d="M7 21h10"/><path d="M12 3v18"/><path d="M3 7h2c2 0 5-1 7-2 2 1 5 2 7 2h2"/>',
  slides:'<rect width="20" height="14" x="2" y="3" rx="2"/><line x1="8" x2="16" y1="21" y2="21"/><line x1="12" x2="12" y1="17" y2="21"/>',
  mic:'<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" x2="12" y1="19" y2="22"/>',
  info:'<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
  plus:'<path d="M5 12h14"/><path d="M12 5v14"/>',
  camera:'<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/>',
  calendar:'<rect width="18" height="18" x="3" y="4" rx="2" ry="2"/><line x1="16" x2="16" y1="2" y2="6"/><line x1="8" x2="8" y1="2" y2="6"/><line x1="3" x2="21" y1="10" y2="10"/>',
  book:'<path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/>',
  ask:'<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>',
  more:'<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
  flame:'<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>',
  clock:'<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  trophy:'<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/>',
  lock:'<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  brain:'<path d="M12 5a3 3 0 1 0-5.997.125 4 4 0 0 0-2.526 5.77 4 4 0 0 0 .556 6.588A4 4 0 1 0 12 18Z"/><path d="M12 5a3 3 0 1 1 5.997.125 4 4 0 0 1 2.526 5.77 4 4 0 0 1-.556 6.588A4 4 0 1 1 12 18Z"/><path d="M15 13a4.5 4.5 0 0 1-3-4 4.5 4.5 0 0 1-3 4"/>',
  shuffle:'<path d="m18 14 4 4-4 4"/><path d="m18 2 4 4-4 4"/><path d="M2 18h1.973a4 4 0 0 0 3.3-1.7l5.454-8.6a4 4 0 0 1 3.3-1.7H22"/><path d="M2 6h1.972a4 4 0 0 1 3.6 2.2"/><path d="M22 18h-6.041a4 4 0 0 1-3.3-1.8l-.359-.45"/>',
  layers:'<path d="M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65"/><path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"/>',
  upload:'<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5"/><path d="M12 3v12"/>',
  volume:'<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/>'
};
const icon = n => '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">' + ICONS[n] + '</svg>';
const stopIcon = '<svg class="ic fill" viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>';
const pauseIcon = '<svg class="ic fill" viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1.2"/><rect x="14" y="5" width="4" height="14" rx="1.2"/></svg>';
const playIcon = '<svg class="ic fill" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>';
const plural = (n, one, few, many) => n === 1 ? one : (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20)) ? few : many;
const fmtShort = t => new Date(t).toLocaleDateString('pl-PL', {day:'numeric', month:'short'}) + ', ' + fmtTime(t);
const fold = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/Ł/g, 'L').toLowerCase();
const showTr = t => String(t || '').split(IMP_OPEN).join('[ważne]').split(IMP_CLOSE).join('[/ważne]');

let VIEW = {name:'home', arg:null};
const FILTER = {q:'', course:''};
// how deep a screen is: going deeper slides the new one in from the right, going back from the left
const viewDepth = (name, arg) => name === 'home' ? 0 : name === 'quiz' ? (arg && arg.kind === 'lecture' ? 3 : 2) : name === 'qset' || name === 'learn' ? (arg && arg.kind === 'lecture' && !arg.from ? 4 : 3) : name === 'lecture' || name === 'evform' || name === 'evimport' ? 2 : name === 'edit' ? 3 : 1;
let NAV_ANIM = 'fade';     // set by go(): the next render plays the page entrance; plain re-renders do not
function go(name, arg){
  hideBack();
  if (RELOAD_PENDING && !R && !WORKING && !OCR_RUN && name === 'home'){ location.reload(); return; }
  if (name === 'lecture' && typeof arg === 'string') delete LTOOL[arg];   // a lecture opens with its tool panels closed
  NAV_ANIM = viewDepth(name, arg) >= viewDepth(VIEW.name, VIEW.arg) ? 'fwd' : 'back';
  VIEW = {name, arg}; render(); window.scrollTo(0, 0);
}
function render(){
  const a = $('#app'); let html; QSRC.length = 0;
  if (VIEW.name === 'rec' && R) html = vRec();
  else if (VIEW.name === 'lecture') html = vLecture(LECT.find(l => l.id === VIEW.arg));
  else if (VIEW.name === 'edit') html = vEdit(LECT.find(l => l.id === VIEW.arg));
  else if (VIEW.name === 'quiz') html = vQuiz(VIEW.arg);
  else if (VIEW.name === 'qset') html = vSet(VIEW.arg);
  else if (VIEW.name === 'learn') html = vLearn(VIEW.arg);
  else if (VIEW.name === 'review') html = vReview();
  else if (VIEW.name === 'course') html = vCourse(VIEW.arg);
  else if (VIEW.name === 'cal') html = vCal();
  else if (VIEW.name === 'evform') html = vEvForm(VIEW.arg);
  else if (VIEW.name === 'evimport') html = vImport();
  else if (VIEW.name === 'settings') html = vSettings();
  else if (VIEW.name === 'ach') html = vAch();
  else html = vHome();
  a.innerHTML = '<div class="view' + (RENDER_STILL ? ' still' : NAV_ANIM ? ' enter nav-' + NAV_ANIM : '') + '">' + html + '</div>'; RENDER_STILL = false; NAV_ANIM = '';
  if (VIEW.name === 'rec' && R){ uiNotes(); uiTranscript(); uiStatus(); uiRecState(); WAVE_COL = null; drawWave(); }
  if (VIEW.name === 'lecture') loadPhotos(VIEW.arg);
  if (VIEW.name === 'settings') fillStorage();
  if (VIEW.name === 'home') fillAutoTerms();
  if (VIEW.name === 'quiz' || VIEW.name === 'review' || VIEW.name === 'qset') loadFsrs().catch(() => {});
  if (VIEW.name !== 'rec') achSoon();     // new badges are checked after anything that changes the archive (the screen is drawn again then)
  uiPlayer();
}

/* ---------- light / dark theme (set by theme.js before the page is drawn) ---------- */
const THEMES = {auto:'Automatycznie', light:'Jasny', dark:'Ciemny'};
const themeNow = () => window.THEME ? THEME.get() : 'auto';
const themeShown = () => window.THEME ? THEME.effective() : (window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
const themeLabel = () => themeShown() === 'dark' ? 'Włącz tryb jasny' : 'Włącz tryb ciemny';
function themeSeg(){
  const t = themeNow();
  return '<div class="seg theme-seg" role="radiogroup" aria-label="Motyw">' + Object.keys(THEMES).map(k => '<button role="radio" data-act="theme" data-t="' + k + '" class="' + (t === k ? 'on' : '') + '" aria-checked="' + (t === k) + '">' + THEMES[k] + '</button>').join('') + '</div>';
}
// controls already on the screen follow the change without redrawing it (a half-filled settings form stays as it is)
function uiTheme(){
  const t = themeNow();
  document.querySelectorAll('[data-act=theme]').forEach(b => { b.classList.toggle('on', b.dataset.t === t); b.setAttribute('aria-checked', String(b.dataset.t === t)); });
  document.querySelectorAll('[data-act=themetoggle]').forEach(b => { b.setAttribute('aria-label', themeLabel()); b.title = themeLabel(); });
  WAVE_COL = null; drawWave();
}
window.addEventListener('themechange', uiTheme);

/* ---------- home ---------- */
function backupDue(){
  if (!LECT.length) return null;
  const last = CFG.lastBackupAt || 0, oldest = Math.min(...LECT.map(l => l.startedAt));
  const since = last || oldest, fresh = LECT.some(l => l.startedAt > last && l.status !== 'recording');
  if (!fresh || Date.now() - since < 7 * 86400000 || (CFG.backupSnooze && Date.now() < CFG.backupSnooze)) return null;
  return last ? 'Ostatnia kopia archiwum: ' + Math.floor((Date.now() - last) / 86400000) + ' dni temu.' : 'Nie masz jeszcze kopii archiwum.';
}
let HOME_COURSE = '';   // subject typed on the home screen in this session only
function vHome(){
  const courses = Object.keys(CFG.courses), cur = HOME_COURSE;   // empty after every start of the app; earlier subjects are in the list
  const basesOk = baseOk(CFG.sttBase) && (CFG.llmSame || baseOk(CFG.llmBase));
  const ready = CFG.sttKey && (CFG.llmSame || CFG.llmKey) && basesOk;
  const head = '<header class="top"><span class="brand"><span class="rec-dot" aria-hidden="true"></span>słuch&#39;am</span><span class="top-btns"><button class="icon-btn" data-act="ach" aria-label="Osiągnięcia" title="Osiągnięcia">' + icon('trophy') + '</button><button class="icon-btn" data-act="themetoggle" aria-label="' + themeLabel() + '" title="' + themeLabel() + '">' + icon('contrast') + '</button><button class="icon-btn" data-act="cal" aria-label="Kalendarz">' + icon('calendar') + '</button><button class="icon-btn" data-act="settings" aria-label="Ustawienia">' + icon('settings') + '</button></span></header>';
  const hint = !isPhone ? 'Ustaw mikrofon jak najbliżej wykładowcy i nie usypiaj komputera w trakcie nagrywania.'
    : isIOS && isStandalone() ? 'Połóż telefon ekranem do góry, jak najbliżej wykładowcy. Nie blokuj ekranu: w aplikacji z ekranu początkowego iPhone wycisza wtedy mikrofon. Telefon przyciemnisz przyciskiem z księżycem.'
    : isIOS ? 'Połóż telefon ekranem do góry, jak najbliżej wykładowcy. W Safari nagrywanie zwykle trwa też po zablokowaniu ekranu, ale sprawdź to najpierw na krótkiej próbie.'
    : 'Połóż telefon ekranem do góry, jak najbliżej wykładowcy, i nie blokuj ekranu. Telefon przyciemnisz przyciskiem z księżycem.';
  let main;
  if (R) main = '<section class="panel notice"><div class="rec-head"><span class="rec-dot"></span><b>' + (R.paused ? 'Pauza: ' : 'Nagrywanie trwa: ') + esc(R.lecture.course) + '</b></div><div class="row-btns"><button class="btn pri" data-act="back-rec">Wróć do nagrania</button></div></section>';
  else if (!ready && CFG.sttKey && !basesOk) main = '<section class="panel notice"><h2 class="panel-title">Popraw adres API</h2><p>' + BASE_MSG + '. Aplikacja nie wyśle klucza pod adres bez szyfrowania. Popraw go w ustawieniach (domyślny adres Groq: https://api.groq.com/openai/v1).</p><div class="row-btns"><button class="btn pri" data-act="settings">Ustawienia</button></div></section>';
  else if (!ready) main = '<section class="panel notice"><h2 class="panel-title">Połącz z usługą transkrypcji</h2><p>Aplikacja potrzebuje klucza API, żeby zamieniać mowę na tekst i pisać notatki. Wpisujesz go raz, zostaje tylko na tym urządzeniu.</p><div class="row-btns"><button class="btn pri" data-act="settings">Dodaj klucz API</button></div></section>';
  else if (AUD) main = audPanel();
  else if (DECK && START_MODE !== 'talk') main = deckPanel();
  else if (START_MODE === 'talk') main = '<section class="panel">' + modeSwitch() +
    '<label class="lbl" for="course">Tytuł rozmowy (opcjonalnie)</label>' +
    '<input id="course" placeholder="np. Konsultacje z promotorem" autocomplete="off" autocapitalize="sentences">' +
    '<button class="btn-rec" data-act="start" data-kind="talk"><span class="w" aria-hidden="true"></span>Nagraj rozmowę</button>' +
    '<button class="btn ghost wide aud-pick" data-act="audpick">' + icon('upload') + 'Wczytaj nagranie z pliku</button>' +
    '<p class="help">' + (CFG.gladiaKey ? 'Po zakończeniu aplikacja rozpozna osoby po głosie (Gladia), a potem zrobi notatki: kto co powiedział, ustalenia i zadania. Telefon połóż między rozmówcami.' : 'Do rozpoznawania osób potrzebny jest darmowy klucz Gladia (10 godzin miesięcznie). Możesz nagrać rozmowę już teraz i dodać klucz w ustawieniach przed jej opracowaniem.') + '</p></section>';
  else main = '<section class="panel">' + modeSwitch() +
    '<label class="lbl" for="course">Przedmiot</label>' +
    '<input id="course" list="courses" placeholder="np. Prawo administracyjne" value="' + esc(cur) + '" autocomplete="off" autocapitalize="sentences">' +
    '<datalist id="courses">' + courses.map(c => '<option value="' + esc(c) + '">').join('') + '</datalist>' +
    '<details class="hints"><summary>' + icon('next') + 'Słowa kluczowe dla transkrypcji</summary><textarea id="hints" placeholder="Zimmermann, k.p.a., decyzja administracyjna, WSA">' + esc((CFG.courses[cur] || {}).hints || '') + '</textarea><p class="help">Nazwiska, skróty i terminy, które mogą paść na wykładzie. Zapamiętuję je osobno dla każdego przedmiotu.</p><p class="help" id="autoterms" hidden></p></details>' +
    '<button class="btn-rec" data-act="start"><span class="w" aria-hidden="true"></span>Zacznij słuchać</button>' +
    '<button class="btn ghost wide aud-pick" data-act="audpick">' + icon('upload') + 'Wczytaj nagranie z dyktafonu</button>' +
    '<button class="btn ghost wide aud-pick deck-pick" data-act="deckpick">' + icon('slides') + 'Notatki z prezentacji, bez nagrania</button>' +
    '<p class="help">' + hint + '</p></section>';
  const full = STORE.failAt ? '<section class="panel notice tight" id="storewarn"><h2 class="panel-title">' + icon('alert') + 'Brakuje miejsca w pamięci</h2><p>' + (STORE.kind === 'audio' ? 'Część nagrania nie zapisała się do odsłuchu.' : 'Ostatni zapis się nie udał, więc nowe notatki mogą zniknąć po zamknięciu aplikacji.') + ' Pobierz kopię, a potem usuń stare nagrania w ustawieniach.</p><div class="row-btns"><button class="btn pri sm" data-act="exportfull">' + icon('download') + 'Pobierz kopię</button><button class="btn sec sm" data-act="settings">Ustawienia</button></div></section>' : '';
  const nRev = R ? 0 : reviewPool(0).length;
  const review = nRev ? '<button class="btn sec wide review-btn" data-act="review">' + icon('cap') + 'Powtórka na dziś: ' + nRev + ' ' + plural(nRev, 'pytanie', 'pytania', 'pytań') + '</button>' : '';
  const due = !R && backupDue();
  const backup = due ? '<section class="panel notice tight"><p>' + esc(due) + ' Safari może wyczyścić dane aplikacji, jeśli długo jej nie otwierasz.</p><div class="row-btns"><button class="btn sec sm" data-act="exportfull">' + icon('download') + 'Pobierz kopię</button><button class="btn ghost sm" data-act="snooze">Później</button></div></section>' : '';
  const lectCourses = [...new Set(LECT.map(l => l.course))];
  const tools = LECT.length ? '<div class="arch-tools"><label class="search">' + icon('search') + '<input id="q" type="search" placeholder="Szukaj w notatkach" value="' + esc(FILTER.q) + '" autocomplete="off" enterkeyhint="search"></label>' +
    (lectCourses.length > 1 ? '<div class="chips" role="tablist"><button class="chip' + (!FILTER.course ? ' on' : '') + '" data-act="fcourse" data-c="">Wszystkie</button>' + lectCourses.map(c => '<button class="chip' + (FILTER.course === c ? ' on' : '') + '" data-act="fcourse" data-c="' + esc(c) + '">' + esc(c) + '</button>').join('') + '</div>' : '') + '</div>' : '';
  const upcoming = upcomingEvents(5);
  const events = !R && upcoming.length ? '<div class="sec-head"><h2>Nadchodzące terminy</h2><button class="btn ghost sm" data-act="cal">' + icon('calendar') + 'Kalendarz</button></div><div class="list">' + upcoming.map(e => eventRow(e, false)).join('') + '</div>' : '';
  const strip = '<div id="achstrip">' + (R ? '' : achStrip()) + '</div>';
  return head + main + full + review + strip + backup + events + '<div class="sec-head"><h2>Archiwum</h2>' + (LECT.length ? '<span class="count" id="acount">' + LECT.length + '</span>' : '') + '</div>' + tools + '<div id="arch">' + archiveHtml() + '</div>';
}
function snippet(text, q){
  const f = fold(text), i = f.indexOf(q); if (i < 0) return '';
  let a = Math.max(0, i - 40), b = Math.min(text.length, i + q.length + 60);
  if (a > 0){ const sp = text.indexOf(' ', a); if (sp > -1 && sp < i) a = sp + 1; }
  return (a ? '…' : '') + esc(text.slice(a, i)) + '<mark>' + esc(text.slice(i, i + q.length)) + '</mark>' + esc(text.slice(i + q.length, b)) + (b < text.length ? '…' : '');
}
function archiveHtml(){
  if (!LECT.length) return '<div class="list"><p class="empty">Tu trafią notatki z każdego wykładu, z podsumowaniem i pełną transkrypcją.</p></div>';
  const q = fold(FILTER.q.trim());
  const rows = LECT.filter(l => !FILTER.course || l.course === FILTER.course).map(l => {
    if (!q) return {l};
    const plain = t => String(t || '').replace(/^\s{0,3}#{1,4}\s*/gm, '').replace(/\*\*|__/g, '').replace(/^\s*[-*•–]\s+/gm, '').replace(/\s+/g, ' ').trim();
    const fields = [l.topic, l.course, plain(l.summary), studyReady(l) ? plain(studyPlain(l)) : '', plain(stripMarks(l.notes)), showTr(transcriptText(l))];
    const hit = fields.find(x => fold(x).includes(q)); return hit === undefined ? null : {l, snip:snippet(String(hit), q)};
  }).filter(Boolean);
  const c = $('#acount'); if (c) c.textContent = rows.length === LECT.length ? LECT.length : rows.length + ' z ' + LECT.length;
  const only = [...new Set(LECT.map(l => l.course))], fc = FILTER.course || (only.length === 1 && !FILTER.q.trim() ? only[0] : '');
  const quiz = fc ? '<button class="btn sec quiz-course" data-act="course" data-c="' + esc(fc) + '">' + icon('book') + 'Przedmiot: skrypt, słownik, powtórka</button>' : '';
  if (!rows.length) return quiz + '<div class="list"><p class="empty">Nic nie pasuje do wyszukiwania.</p></div>';
  return quiz + '<div class="list">' + rows.map(({l, snip}) => {
    const live = R && R.lecture.id === l.id, partial = l.status !== 'done' && !live;
    // the state stands apart from the rest, so a long subject name cannot push it out of sight
    const deck = isDeck(l), todo = deck && !l.study;
    const meta = '<span class="em-text">' + [l.topic ? esc(l.course) : '', deck ? (l.multi ? 'notatki z ' + (l.decks || []).length + ' prezentacji' : 'prezentacja') : esc(fmtShort(l.startedAt)), l.durationSec ? '<span class="num">' + fmtDur(l.durationSec) + '</span>' : ''].filter(Boolean).join(' · ') + '</span>' + (live ? '<span class="em-state">nagrywanie</span>' : partial ? '<span class="em-state state">niepełne</span>' : todo ? '<span class="em-state">do opracowania</span>' : '');
    return '<button class="entry" data-act="' + (live ? 'back-rec' : 'open') + '" data-id="' + esc(l.id) + '"' + (q ? ' data-find="1"' : '') + '><div class="entry-main"><div class="entry-title">' + (live ? '<i class="rec-dot" aria-hidden="true"></i>' : '') + '<span>' + esc(l.topic || l.course) + '</span></div><div class="entry-meta split">' + meta + '</div>' + (snip ? '<div class="entry-snip">' + snip + '</div>' : '') + '</div>' + icon('next') + '</button>';
  }).join('') + '</div>';
}

/* ---------- recording ---------- */
let START_MODE = 'lecture';
const modeSwitch = () => '<div class="seg mode-seg" role="tablist" aria-label="Rodzaj nagrania"><button role="tab" data-act="mode" data-m="lecture" class="' + (START_MODE === 'lecture' ? 'on' : '') + '">' + icon('cap') + 'Wykład</button><button role="tab" data-act="mode" data-m="talk" class="' + (START_MODE === 'talk' ? 'on' : '') + '">' + icon('users') + 'Rozmowa</button></div>';
function vRec(){
  const L = R.lecture;
  return '<header class="top"><div class="rec-head" id="rhead"><span class="rec-dot" aria-hidden="true"></span><b>' + esc(L.course) + '</b></div><button class="icon-btn" data-act="blackout" aria-label="Wygaś ekran">' + icon('moon') + '</button></header>' +
    '<section class="panel"><div class="mute" id="rlabel">Nagrywanie</div><div class="timer" id="timer">' + fmtDur(recSeconds()) + '</div><canvas id="wave" class="wave" aria-hidden="true"></canvas><div class="status" id="status"></div>' +
    (isTalk(L) ? '<p class="help" style="margin:12px 0 0">Rozmowa: po zakończeniu aplikacja rozpozna osoby po głosie i zrobi notatki z ustaleniami.</p>' : '<div class="rec-tools"><button class="btn sec" data-act="mark">' + icon('flag') + 'Ważne</button><button class="btn sec" data-act="photo">' + icon('camera') + 'Zdjęcie</button></div>') + '</section>' +
    (isTalk(L) ? '' : '<div class="seg" role="tablist"><button role="tab" data-act="tab" data-tab="notes" class="' + (R.tab === 'notes' ? 'on' : '') + '">Notatki</button><button role="tab" data-act="tab" data-tab="tr" class="' + (R.tab === 'tr' ? 'on' : '') + '">Transkrypcja</button></div>') +
    '<section class="panel"><div id="notes" class="md"' + (R.tab === 'notes' ? '' : ' hidden') + '></div><div id="tr" class="tr"' + (R.tab === 'tr' ? '' : ' hidden') + '></div></section>' +
    '<div class="dock" id="bar"><button class="btn sec" id="pausebtn" data-act="pause">' + pauseIcon + 'Pauza</button><button class="btn pri" data-act="stop">' + stopIcon + 'Zakończ</button></div>';
}
function uiRecState(){
  if (!R || R.finishing) return;
  const b = $('#pausebtn'), l = $('#rlabel'), h = $('#rhead');
  if (b){ b.dataset.act = R.paused ? 'resume' : 'pause'; b.innerHTML = R.paused ? playIcon + 'Wznów' : pauseIcon + 'Pauza'; b.classList.toggle('pri-soft', R.paused); }
  const st = document.querySelector('#bar [data-act=stop]'); if (st){ st.classList.toggle('pri', !R.paused); st.classList.toggle('sec', R.paused); }
  if (l) l.textContent = R.paused ? 'Pauza' : 'Nagrywanie';
  if (h) h.classList.toggle('paused', R.paused);
}
function uiNotes(){ const n = $('#notes'); if (!n || !R) return; n.innerHTML = R.lecture.notes ? mdHtml(tidyNotes(R.lecture.notes)) : '<p class="placeholder">Pierwsze notatki pojawią się po około ' + CFG.notesEveryMin + ' min słuchania.</p>'; }
function uiTranscript(){ const t = $('#tr'); if (!t || !R) return; t.textContent = showTr(transcriptText(R.lecture)) || 'Pierwszy fragment pojawi się po około pół minuty.'; }
function uiStatus(){
  const s = $('#status'); if (!s || !R) return;
  const parts = [R.done + ' ' + plural(R.done, 'fragment', 'fragmenty', 'fragmentów')];
  if (R.queue.length) parts.push(R.queue.length + ' w kolejce');
  if (R.marks) parts.push(R.marks + ' ' + plural(R.marks, 'oznaczony', 'oznaczone', 'oznaczonych'));
  if (R.events) parts.push(R.events + ' ' + plural(R.events, 'termin', 'terminy', 'terminów'));
  if (R.photos) parts.push(R.photos + ' ' + plural(R.photos, 'zdjęcie', 'zdjęcia', 'zdjęć'));
  if (R.failed) parts.push(R.failed + ' ' + plural(R.failed, 'pominięty', 'pominięte', 'pominiętych'));
  if (R.notesBusy) parts.push('piszę notatki');
  else if (R.paused) parts.push('pauza');
  else if (!R.finishing){
    const every = (dbg().notesEverySec || CFG.notesEveryMin * 60) * 1000, left = every - (Date.now() - R.lastNotesAt);
    parts.push(left > 60000 ? 'notatki za ok. ' + Math.ceil(left / 60000) + ' min' : 'notatki za chwilę');
  }
  s.innerHTML = esc(parts.join(' · ')) + (R.netErr ? '<div class="err">' + esc(R.netErr) + ' Ponawiam.</div>' : '') + (R.notesErr ? '<div class="err">Notatki: ' + esc(R.notesErr) + '</div>' : '');
}
function uiFinish(msg, allowSkip){
  const b = $('#bar'); if (b) b.innerHTML = '<div class="finish">' + esc(msg) + (allowSkip ? '<br><button class="btn sm sec" data-act="skipq">Zakończ bez czekania</button>' : '') + '</div>';
}

/* live level trace */
// The level as the iPhone voice recorder shows it: tall bars across the whole card, newest on the right, sliding smoothly.
// The raw RMS goes through decibels with a slowly falling peak, so a lecturer far away still fills the height.
const WAVE = []; let WAVE_COL = null, WAVE_PEAK = -40, WAVE_NOISE = -60, WAVE_T = 0, WAVE_RAF = 0;
const WAVE_STEP = 100;          // ms between two levels (Rec.tick)
function pushLevel(rms){
  rms = +rms || 0;
  const db = 20 * Math.log10(Math.max(rms, 1e-6));
  if (rms > 0){
    WAVE_PEAK = Math.max(db, WAVE_PEAK - 0.15);                  // the peak falls about 1.5 dB a second
    WAVE_NOISE = Math.min(db, WAVE_NOISE + 0.05);                 // the room's noise: drops at once, rises 0.5 dB a second
  }
  const top = Math.max(WAVE_PEAK, -34), floor = Math.min(top - 10, Math.max(WAVE_NOISE + 4, top - 30));    // silence and hum stay dots
  WAVE.push(rms > 0 ? Math.pow(Math.min(1, Math.max(0, (db - floor) / (top - floor))), 1.3) : 0);
  if (WAVE.length > 600) WAVE.shift();
  WAVE_T = performance.now();
  if (!WAVE_RAF) WAVE_RAF = requestAnimationFrame(waveFrame);
}
function waveFrame(){
  WAVE_RAF = 0; drawWave();
  if ($('#wave') && R && !R.paused && !calm() && performance.now() - WAVE_T < WAVE_STEP * 4) WAVE_RAF = requestAnimationFrame(waveFrame);
}
function drawWave(){
  const c = $('#wave'); if (!c) return;
  const w = c.clientWidth, h = c.clientHeight; if (!w || !h) return;
  const dpr = window.devicePixelRatio || 1;
  if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)){ c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
  if (!WAVE_COL){ const cs = getComputedStyle(c); WAVE_COL = {base:cs.getPropertyValue('--wave').trim() || '#999', hot:cs.getPropertyValue('--rec-ink').trim() || cs.getPropertyValue('--rec').trim() || '#b42318'}; }
  const x = c.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, w, h);
  const bw = 2.5, pitch = 5.5, mid = h / 2, live = R && !R.paused;
  const frac = live && !calm() ? Math.min(1, (performance.now() - WAVE_T) / WAVE_STEP) : 0;     // the newest bar slides in from the right edge
  x.fillStyle = live ? WAVE_COL.hot : WAVE_COL.base;
  const n = Math.ceil(w / pitch) + 1;
  for (let j = 0; j < n; j++){
    const i = WAVE.length - 1 - j, px = w - bw - (j + frac) * pitch;
    if (px < -bw) break;
    if (i < 0){ x.globalAlpha = .35; x.beginPath(); x.arc(px + bw / 2, mid, 1, 0, 7); x.fill(); x.globalAlpha = 1; continue; }     // dots where nothing is recorded yet
    const v = WAVE[i];
    if (v < 0.06){ x.beginPath(); x.arc(px + bw / 2, mid, 1.2, 0, 7); x.fill(); continue; }                                          // silence: a dot, like the iPhone recorder
    const bh = Math.max(4, Math.round(v * (h - 4)));
    const py = Math.round(mid - bh / 2);
    if (x.roundRect){ x.beginPath(); x.roundRect(px, py, bw, bh, bw / 2); x.fill(); } else x.fillRect(px, py, bw, bh);
  }
}
window.addEventListener('resize', () => { WAVE_COL = null; drawWave(); });

/* ---------- lecture ---------- */
// The lecture's tools in one row above the notes; each opens its panel in place (no re-render, so typed text and progress messages stay).
const LTOOL = Object.create(null);
function lectureTools(L, hasAudio, nQuiz, ask){
  const talk = isTalk(L), id = esc(L.id);
  if (MAT_PENDING && MAT_PENDING.lid === L.id) LTOOL[L.id] = 'slides';
  const hint = !talk && !L.study && !PLANS[L.id] && (L.transcript || []).length > 0 && !canStudy(L);
  const dueN = nQuiz ? dueItems(L.quiz.items, quizCap({kind:'lecture', id:L.id}), Date.now() - 20 * 60000).length : 0;
  const tools = [
    L.notes || studyReady(L) ? ['ask', 'ask', 'Zapytaj', ''] : null,
    (L.notes || studyReady(L)) && !talk ? ['quiz', 'cap', 'Powtórka', nQuiz ? (dueN || nQuiz) : ''] : null,
    !talk && !L.multi ? ['slides', 'slides', 'Slajdy', slidesFor(L) ? '✓' : ''] : null,
    (L.transcript || []).length ? ['tr', 'list', 'Transkrypcja', ''] : null,
    ['more', 'more', 'Więcej', '']
  ].filter(Boolean);
  if (!tools.some(t => t[0] === LTOOL[L.id])) delete LTOOL[L.id];
  const open = LTOOL[L.id] || '';
  const btn = ([t, ic, lab, badge]) => t === 'quiz'
    ? '<button class="ltool" data-act="quiz" data-kind="lecture" data-id="' + id + '" aria-label="Pytania do powtórki' + (nQuiz ? ' (' + nQuiz + ')' : '') + '">' + icon(ic) + '<span>' + lab + '</span>' + (badge !== '' ? '<i class="lt-badge' + (dueN ? ' due' : '') + '">' + badge + '</i>' : '') + '</button>'
    : '<button class="ltool' + (open === t ? ' on' : '') + '" data-act="ltool" data-t="' + t + '" data-id="' + id + '"' + (t === 'tr' ? '' : ' aria-expanded="' + (open === t) + '"') + '>' + icon(ic) + '<span>' + lab + '</span>' + (badge !== '' ? '<i class="lt-badge">' + badge + '</i>' : '') + '</button>';
  const panel = (t, html) => '<div class="lt-panel" data-t="' + t + '"' + (open === t ? '' : ' hidden') + '>' + html + '</div>';
  const item = (act, ic, lab, cls) => '<button class="menu-item' + (cls ? ' ' + cls : '') + '" data-act="' + act + '" data-id="' + id + '">' + icon(ic) + lab + '</button>';
  return '<nav class="ltools" aria-label="Narzędzia wykładu">' + tools.map(btn).join('') + '</nav><div id="msg" class="mute"></div>' +
    (L.notes || studyReady(L) ? panel('ask', askPanel('lecture', L.id, talk ? 'Zapytaj o tę rozmowę' : isDeck(L) ? 'Zapytaj o tę prezentację' : 'Zapytaj o ten wykład', 'np. Co mówił o zamiarze ewentualnym?', ask)) : '') +
    (talk ? '' : panel('slides', slidesPanel(L))) +
    panel('more', '<section class="panel menu">' +
      (hint ? '<button class="menu-item" data-act="course" data-c="' + esc(L.course) + '">' + icon('book') + '<span>Dodaj materiały do notatek „Do nauki”<small>Podręcznik albo ustawa na ekranie przedmiotu, prezentacja pod przyciskiem „Slajdy”</small></span></button>' : '') +
      (L.study && L.study.state === 'done' ? item('studyredo', 'redo', 'Opracuj do nauki od nowa') : '') +
      (isDeck(L) ? '' : item('redo', 'redo', 'Napisz notatki od nowa')) +
      (isDeck(L) || slidesFor(L) ? '<button class="menu-item" data-act="notesimp" data-c="' + esc(L.course) + '" data-lid="' + esc(L.id) + '">' + icon('upload') + '<span>Wczytaj gotowe notatki<small>Plik .md z notatkami do tej prezentacji, bez AI</small></span></button>' : '') +
      (isDeck(L) ? '<button class="menu-item" data-act="course" data-c="' + esc(L.course) + '">' + icon('book') + '<span>Podręcznik i ustawa<small>Dodasz je na ekranie przedmiotu – notatki będą pełniejsze</small></span></button>' : '') +
      (hasAudio ? item('delaudio', 'volume', 'Usuń nagranie') : '') +
      item('del', 'trash', talk ? 'Usuń rozmowę' : isDeck(L) ? 'Usuń z archiwum' : 'Usuń wykład', 'danger') + '</section>');
}
function toggleTool(L, t){
  if (t === 'tr'){
    const box = $('#trbox'); if (!box) return; box.open = true;
    requestAnimationFrame(() => window.scrollTo({top:Math.max(0, box.getBoundingClientRect().top + window.scrollY - 70), behavior:'smooth'})); return;
  }
  const open = LTOOL[L.id] === t ? '' : t; if (open) LTOOL[L.id] = open; else delete LTOOL[L.id];
  document.querySelectorAll('.lt-panel').forEach(p => { p.hidden = p.dataset.t !== open; });
  document.querySelectorAll('.ltool[data-act=ltool]').forEach(b => { if (b.dataset.t === 'tr') return; b.classList.toggle('on', b.dataset.t === open); b.setAttribute('aria-expanded', String(b.dataset.t === open)); });
  if (open === 'ask'){ const q = $('#askq'); if (q) q.focus(); }
}
function vLecture(L){
  if (!L) return '<header class="top"><button class="back" data-act="home">' + icon('back') + 'Archiwum</button></header><p class="mute">Nie ma takiego wykładu.</p>';
  const unfinished = L.status !== 'done';
  const gaps = (L.gaps || []), gapSec = gaps.reduce((a, g) => a + g.sec, 0);
  const deck = isDeck(L);
  const nDeck = (L.decks || []).length;
  const meta = (deck ? [fmtDate(L.startedAt), L.multi ? 'z ' + nDeck + ' ' + plural(nDeck, 'prezentacji', 'prezentacji', 'prezentacji') + ', bez nagrania' : 'z prezentacji, bez nagrania'] : [fmtDate(L.startedAt), fmtTime(L.startedAt), L.durationSec ? fmtDur(L.durationSec) : '']).filter(Boolean).join(' · ');
  const laws = extractLaws(showStudy(L) ? studyMd(L).replace(/\{[^}]*\}/g, '') : (L.summary || '') + '\n' + (L.notes || ''));
  const hasAudio = lectureHasAudio(L);
  const ask = ASK[L.id];
  const nTr = (L.transcript || []).length, marks = Number(L.marks) || 0, nQuiz = quizCount(L.quiz);
  return '<header class="top"><button class="back" data-act="home">' + icon('back') + 'Archiwum</button>' + (deck ? '' : '<button class="icon-btn" data-act="edit" data-id="' + esc(L.id) + '" aria-label="Edytuj notatki">' + icon('edit') + '</button>') + '</header>' +
    (isTalk(L) ? talkPanel(L) : '') + impPanel(L) +
    (unfinished && !L.imp && IMPORTING !== L.id && !(isTalk(L) && L.talkState && L.talkState.state !== 'done') ? '<section class="panel notice"><h2 class="panel-title">Notatki są niepełne</h2><p>Nagranie zostało przerwane albo nie wszystko zdążyło się przetworzyć. Transkrypcja jest zapisana, więc notatki można z niej dokończyć.</p><div class="row-btns"><button class="btn pri" data-act="finish" data-id="' + esc(L.id) + '">Dokończ notatki</button></div></section>' : '') +
    studyPanel(L) +
    lectureTools(L, hasAudio, nQuiz, ask) +
    '<article class="paper">' +
      (isTalk(L) ? '<div class="eyebrow">' + icon('users') + 'Rozmowa</div>' : '<button class="eyebrow linkish" data-act="course" data-c="' + esc(L.course) + '">' + esc(L.course) + '</button>') +
      '<h1 class="doc-title">' + esc(L.topic || L.course) + '</h1>' +
      '<div class="doc-meta">' + esc(meta) + (marks ? ' · ' + marks + ' ' + plural(marks, 'oznaczenie', 'oznaczenia', 'oznaczeń') : '') + '</div>' +
      (gaps.length ? '<div class="gap-note">Przerwy w nagraniu: ' + gaps.length + ' (razem ' + fmtDur(gapSec) + '). Ekran był wtedy zablokowany albo aplikacja w tle.</div>' : '') +
      '<div class="doc-actions">' + (L.notes || studyReady(L) ? readBtn(L) : '') + '<button class="btn ' + (L.notes || studyReady(L) ? 'sec' : 'pri') + ' sm" data-act="share" data-id="' + esc(L.id) + '">' + icon('share') + 'Udostępnij</button><button class="btn sec sm" data-act="docx" data-id="' + esc(L.id) + '">' + icon('download') + 'Word</button><button class="btn sec sm" data-act="copy" data-id="' + esc(L.id) + '">' + icon('copy') + 'Kopiuj</button></div>' +
      studyTabs(L) +
      (L.summary && !showStudy(L) ? '<div class="summary md">' + mdHtml(L.summary) + '</div>' : '') +
      ((L.events || []).length ? '<div class="events"><div class="mini-h">Terminy z wykładu</div>' + L.events.slice().sort(evSort).map(e => eventRow({...e, l:L, course:L.course}, true)).join('') + '</div>' : '') +
      (showStudy(L) ? '<p class="help study-legend">Przy każdym elemencie jest źródło: ' + icon('book') + 'podręcznik, ' + icon('scale') + 'ustawa, ' + icon('slides') + 'prezentacja i slajd' + (deck ? '' : ', ' + playIcon + 'wykład') + '. Stuknij, żeby zobaczyć fragment.</p><div class="md study-md" id="studymd">' + studyHtml(L) + '</div>'
        : '<div class="md">' + (L.notes ? mdHtml(tidyNotes(L.notes, true), jumpChips(L)) : '<p class="placeholder">' + (deck ? (L.study ? 'Pierwszy temat jest w drodze.' : 'Notatki powstaną po „Opracuj do nauki”.') : 'Brak notatek.') + '</p>') + '</div>') +
      (laws.length ? '<div class="laws"><div class="mini-h">Przywołane przepisy</div>' + lawChips(laws) + '</div>' : '') +
      (L.summaryErr && !L.summary ? '<p class="err">Podsumowanie się nie udało: ' + esc(L.summaryErr) + '</p>' : '') +
    '</article>' +
    '<div id="photos"></div>' + (deck ? '' :
    '<details class="panel" id="trbox"' + (PLAYER.lid === L.id ? ' open' : '') + '><summary>' + icon('next') + 'Pełna transkrypcja' + (hasAudio ? ' i nagranie' : '') + ' <span class="count">' + nTr + ' ' + plural(nTr, 'fragment', 'fragmenty', 'fragmentów') + '</span></summary>' +
      (hasAudio ? '<p class="help" style="margin:0 0 8px">Stuknij fragment, żeby go odsłuchać. Odtwarzanie idzie dalej po kolei.</p>' : '') +
      '<div class="tlist" id="tlist">' + transcriptRows(L, hasAudio) + '</div></details>');
}
const quizCount = q => Array.isArray(q && q.items) ? q.items.length : 0;
const lectureHasAudio = L => !L.audioDeleted && (L.transcript || []).some(x => x.a);
const lawChips = laws => '<div class="law-chips">' + laws.map(x => '<span class="law">' + esc(x.ref) + (x.n > 1 ? ' <i>' + x.n + '×</i>' : '') + '</span>').join('') + '</div>';
function askPanel(kind, id, label, ph, ans){
  return '<section class="panel ask"><label class="lbl first" for="askq">' + icon('ask') + esc(label) + '</label><div class="ask-row"><input id="askq" placeholder="' + esc(ph) + '" autocomplete="off" enterkeyhint="send"><button class="btn pri" data-act="ask" data-kind="' + kind + '" data-id="' + esc(id) + '">Zapytaj</button></div><div id="askout" class="ask-out md">' + (ans ? askHtml(ans) : '') + '</div></section>';
}
function transcriptRows(L, hasAudio){
  const photos = (PHOTO_CACHE[L.id] || []).slice().sort((a, b) => a.t - b.t); let pi = 0;
  const rows = [];
  (L.transcript || []).forEach((x, i) => {
    while (pi < photos.length && photos[pi].t <= x.t) rows.push(photoRow(photos[pi++]));
    const playable = hasAudio && x.a;
    rows.push((playable ? '<button class="tseg" data-act="play" data-id="' + esc(L.id) + '" data-i="' + i + '">' : '<div class="tseg" data-i="' + i + '">') +
      '<span class="tt">' + fmtDur(x.t || 0) + '</span><span class="tx">' + (x.sp !== undefined && x.sp !== null ? '<span class="spk s' + (Number(x.sp) % 6) + '">' + esc(spName(L, x.sp)) + '</span>' : '') + esc(showTr(x.text)) + '</span>' + (playable ? '</button>' : '</div>'));
  });
  while (pi < photos.length) rows.push(photoRow(photos[pi++]));
  return rows.join('') || '<p class="mute">Brak transkrypcji.</p>';
}
// photo addresses are always blob: URLs made on this phone; anything else is dropped, and the value is escaped anyway
const blobUrl = u => /^blob:/.test(String(u || '')) ? String(u) : '';
const photoRow = ph => '<button class="tphoto" data-act="viewphoto" data-key="' + esc(ph.key) + '"><span class="tt">' + fmtDur(ph.t) + '</span><img src="' + esc(blobUrl(ph.url)) + '" alt="Zdjęcie z ' + fmtDur(ph.t) + '"></button>';

/* ---------- reader: the notes as a book on the whole screen (v.69) ---------- */
// "Czytaj" on a lecture opens the notes of the visible tab ("Do nauki" / "Z zajęć") as pages on the whole screen, like
// Apple Books: serif text, a page number at the bottom, the section on top. A page turns with a curl that follows the
// finger (or by tapping the left / right edge); a tap in the middle shows the bars: close, contents, "Aa" (letter size,
// paper colour) and at the bottom a slider and "Strona [n] z N" to type a page number. The page is kept like a bookmark
// on this device (localStorage, slucham_read), also after the app is closed.
const RD_HEAD = 'h1,h2,h3,h4,.q-head';
const RD_THEMES = {app:'Jak aplikacja', sepia:'Sepia', dark:'Ciemny'};
const RD_FS = [14, 15, 16, 17, 18, 20, 22, 24];
const RD = {open:false};
const rdKey = (L, tab) => L.id + ':' + tab;
const rdTab = L => showStudy(L) ? 'study' : 'notes';
function rdMarks(){ try { const m = JSON.parse(localStorage.getItem('slucham_read') || '{}'); return m && typeof m === 'object' && !Array.isArray(m) ? m : {}; } catch { return {}; } }
function rdMarkGet(key){ const m = rdMarks()[key]; return m && Number.isInteger(m.b) && m.b >= 0 ? m : null; }
function rdMarkSet(key, b){
  const m = rdMarks(); m[key] = {b, t:Date.now()};
  const keys = Object.keys(m); if (keys.length > 300) keys.sort((a, c) => (m[a].t || 0) - (m[c].t || 0)).slice(0, keys.length - 300).forEach(k => delete m[k]);
  try { localStorage.setItem('slucham_read', JSON.stringify(m)); } catch {}
}
const rdFs = () => RD_FS.includes(CFG.rdFs) ? CFG.rdFs : 17;
const rdTheme = () => Object.hasOwn(RD_THEMES, CFG.rdTheme) ? CFG.rdTheme : 'app';
// what the reader shows: a title block, then the notes of the tab (each top-level block is one unit of a page)
function rdSource(L, tab){
  const deck = isDeck(L);
  const body = tab === 'study' ? studyHtml(L) : L.notes ? mdHtml(tidyNotes(L.notes, true), jumpChips(L)) : '';
  const meta = deck ? fmtDate(L.startedAt) : [fmtDate(L.startedAt), L.durationSec ? fmtDur(L.durationSec) : ''].filter(Boolean).join(' · ');
  const box = document.createElement('div');
  box.innerHTML = '<div class="rd-title"><div class="rd-eyebrow">' + esc(isTalk(L) ? 'Rozmowa' : L.course) + (tab === 'study' && !deck ? ' · do nauki' : '') + '</div><h1>' + esc(L.topic || L.course) + '</h1><div class="rd-meta">' + esc(meta) + '</div></div>' + body;
  return [...box.children];
}

/* cutting into pages: whole blocks; a box or a table split between rows, a long paragraph between words; no heading at the bottom */
function rdOver(body){ const last = body.lastElementChild; return !!last && last.getBoundingClientRect().bottom - body.getBoundingClientRect().top > body.clientHeight + .5; }
function rdSplitRows(el, body, alone){
  const unitsOf = x => x.matches('.ntab-w') ? [...x.querySelectorAll('tbody > tr')] : x.matches('.call') ? [...x.children].filter(c => !c.matches('.call-lab')) : [];
  const all = unitsOf(el); if (all.length < 2) return null;
  const a = el.cloneNode(true), ua = unitsOf(a); ua.forEach(u => u.remove());
  el.replaceWith(a);
  let k = 0;
  for (const u of ua){ (a.matches('.ntab-w') ? a.querySelector('tbody') : a).append(u); if (rdOver(body)){ u.remove(); break; } k++; }
  let part = null;   // a box line that does not fit goes on on the next page, like a paragraph
  if (a.matches('.call') && k < all.length){ const u = ua[k]; a.append(u); part = rdSplitText(u, body, alone || k ? 3 : 5); if (!part) u.remove(); }
  if (!part){
    if (k >= 2 && all.length - k === 1) k--;   // no single row alone at the top of the next page
    if (k < (alone ? 1 : 2) || k >= all.length){ a.replaceWith(el); return null; }
    ua.slice(k).forEach(u => u.remove());
  }
  const rest = el.cloneNode(true), ru = unitsOf(rest); ru.slice(0, k + (part ? 1 : 0)).forEach(u => u.remove());
  if (part){ const next = ru[k + 1]; if (next) next.before(part); else rest.append(part); }
  if (rest.matches('.call')){ rest.classList.add('cont'); rest.querySelectorAll('.call-lab .jump').forEach(j => j.remove()); }
  return rest;
}
// a paragraph or a list item split between words (inline formatting and chips kept on the right side)
function rdSplitText(el, body, minWords){
  if (!el.matches('p, .li, .ol, .cl-ol')) return null;
  const texts = el2 => { const w = document.createTreeWalker(el2, NodeFilter.SHOW_TEXT), out = []; while (w.nextNode()) out.push(w.currentNode); return out; };
  const marks = []; texts(el).forEach((n, ti) => { const re = /\s+/g; let m; while ((m = re.exec(n.nodeValue))) if (m.index > 0) marks.push([ti, m.index]); });
  if (marks.length < minWords + 2) return null;
  const cut = (x, [ti, off], head) => {   // keeps the part before (head) or after the boundary
    let n = texts(x)[ti]; n.nodeValue = head ? n.nodeValue.slice(0, off) : n.nodeValue.slice(off).replace(/^\s+/, '');
    for (let c = n; c && c !== x; c = c.parentNode){ const sib = head ? 'nextSibling' : 'previousSibling'; while (c[sib]) c[sib].remove(); }
    return x;
  };
  let cur = el.cloneNode(true); el.replaceWith(cur);
  const put = x => { cur.replaceWith(x); cur = x; };
  let lo = 0, hi = marks.length - 1, best = -1;
  while (lo <= hi){
    const mid = (lo + hi) >> 1;
    put(cut(el.cloneNode(true), marks[mid], true));
    if (rdOver(body)) hi = mid - 1; else { best = mid; lo = mid + 1; }
  }
  if (best < minWords || best >= marks.length - 2){ put(el); return null; }
  put(cut(el.cloneNode(true), marks[best], true));
  const rest = cut(el.cloneNode(true), marks[best], false);
  rest.classList.add('cont'); rest.removeAttribute('data-n');
  return rest;
}
function rdPaginate(src, open){
  const starts = []; let body = null;
  const start = i => { body = open(i); starts.push(i); };
  start(0);
  for (let i = 0; i < src.length; i++){
    let el = src[i];
    while (el){
      body.append(el);
      if (!rdOver(body)) break;
      const alone = [...body.children].every(c => c === el || c.matches(RD_HEAD));
      const rest = rdSplitRows(el, body, alone) || ((alone || el.matches('p')) && rdSplitText(el, body, alone ? 1 : 6));
      if (rest){ start(i); el = rest; continue; }
      if (alone) break;   // cannot be split: it is cut at the bottom of its own page (very rare)
      el.remove();
      const carry = []; while (body.childElementCount > 1 && body.lastElementChild.matches(RD_HEAD)){ const h = body.lastElementChild; h.remove(); carry.unshift(h); }
      start(i - carry.length); carry.forEach(c => body.append(c));
    }
  }
  return starts;
}

/* the reader on the screen */
function rdEl(){
  let r = $('#reader'); if (r) return r;
  document.body.insertAdjacentHTML('beforeend', '<div id="reader" class="rd" hidden lang="pl" role="dialog" aria-modal="true" aria-label="Czytnik notatek">' +
    '<div class="rd-stage" id="rdstage"></div>' +
    '<div class="rd-nav"><button class="icon-btn" data-act="rdturn" data-d="-1" aria-label="Poprzednia strona">' + icon('back') + '</button><span id="rdnum"></span><button class="icon-btn" data-act="rdturn" data-d="1" aria-label="Następna strona">' + icon('next') + '</button></div>' +
    '<div class="rd-top"><button class="icon-btn" data-act="rdclose" aria-label="Zamknij czytnik">' + icon('x') + '</button><div class="rd-ttl" id="rdttl"></div>' +
      '<button class="icon-btn" data-act="rdtoc" aria-label="Spis treści" aria-expanded="false">' + icon('list') + '</button><button class="icon-btn rd-aab" data-act="rdaa" aria-label="Wygląd strony" aria-expanded="false">Aa</button></div>' +
    '<div class="rd-bot"><input type="range" id="rdsl" min="1" max="1" step="1" value="1" aria-label="Strona"><label class="rd-pg">Strona <input id="rdin" type="text" inputmode="numeric" pattern="[0-9]*" enterkeyhint="go" autocomplete="off" aria-label="Numer strony – wpisz i zatwierdź"> z <b id="rdn"></b></label></div>' +
    '<div class="rd-sheet" id="rdaa" hidden><div class="rd-fs"><button class="btn sec" data-act="rdfs" data-d="-1" aria-label="Mniejsze litery"><span style="font-size:14px">A</span></button><span id="rdfsv"></span><button class="btn sec" data-act="rdfs" data-d="1" aria-label="Większe litery"><span style="font-size:22px">A</span></button></div>' +
      '<div class="rd-themes">' + Object.keys(RD_THEMES).map(k => '<button class="rd-th t-' + k + '" data-act="rdtheme" data-t="' + k + '">' + RD_THEMES[k] + '</button>').join('') + '</div></div>' +
    '<div class="rd-sheet rd-toc" id="rdtoc" hidden></div>' +
    '</div>');
  r = $('#reader');
  rdWire($('#rdstage'));
  const sl = $('#rdsl');
  sl.addEventListener('input', () => rdJump(+sl.value - 1, true));
  const inp = $('#rdin');
  inp.addEventListener('focus', () => setTimeout(() => { try { inp.select(); } catch {} }, 0));
  inp.addEventListener('keydown', ev => { if (ev.key === 'Enter'){ ev.preventDefault(); inp.blur(); } else if (ev.key === 'Escape'){ inp.value = RD.p + 1; inp.blur(); } ev.stopPropagation(); });
  inp.addEventListener('blur', () => {
    const want = parseInt(inp.value.replace(/\D/g, ''), 10), n = RD.pages ? RD.pages.length : 0;
    if (!want || want === RD.p + 1){ inp.value = RD.p + 1; return; }
    if (want > n) toast('Notatki mają ' + n + ' ' + plural(n, 'stronę', 'strony', 'stron') + ' – otwieram ostatnią');
    rdJump(want - 1);
  });
  r.addEventListener('toggle', ev => { if (ev.target.matches && ev.target.matches('details') && RD.open) rdLayout(); }, true);   // an opened answer gets room: pages are made again
  return r;
}
function readerOpen(L){
  if (!L) return;
  const r = rdEl(), tab = rdTab(L);
  Object.assign(RD, {open:true, lid:L.id, tab, key:rdKey(L, tab), src:rdSource(L, tab), p:0, at:(rdMarkGet(rdKey(L, tab)) || {b:0}).b, turn:null});
  $('#rdttl').textContent = L.topic || L.course;
  r.className = 'rd th-' + rdTheme(); r.hidden = false;
  document.documentElement.classList.add('rd-open');
  r.classList.add('ui');   // the bars are shown at first, so it is clear how to close; the first turn hides them
  rdLayout();
  requestAnimationFrame(() => r.classList.add('in'));
  haptic();
}
function readerClose(){
  const r = $('#reader'); if (!r || !RD.open) return;
  rdTurnStop(true);
  RD.open = false; r.classList.remove('in', 'ui');
  document.documentElement.classList.remove('rd-open');
  rdSheet(null);
  setTimeout(() => { if (!RD.open){ r.hidden = true; $('#rdstage').replaceChildren(); RD.pages = null; } }, calm() ? 0 : 260);
  if (VIEW.name === 'lecture'){ const b = document.querySelector('[data-act=read]'); if (b) b.outerHTML = readBtn(LECT.find(l => l.id === RD.lid)); }
}
function rdLayout(){
  const stage = $('#rdstage'); if (!stage) return;
  rdTurnStop(true);
  const r = $('#reader');
  r.style.setProperty('--rd-fs', rdFs() + 'px');
  stage.replaceChildren();
  const pages = [];
  const starts = rdPaginate(RD.src, () => {
    const pg = document.createElement('div'); pg.className = 'rd-page';
    pg.innerHTML = '<div class="rd-run"></div><div class="rd-body md"></div>';
    stage.append(pg); pages.push(pg); return pg.querySelector('.rd-body');
  });
  // section on top: the heading the page starts in (none on the first page)
  const head = []; let cur = '';
  RD.src.forEach((el, i) => { if (el.matches && el.matches('h1,h2,h3') && !el.closest('.rd-title')) cur = el.textContent.replace(/\s+/g, ' ').trim(); head[i] = cur; });
  pages.forEach((pg, i) => {
    const first = pg.querySelector('.rd-body').firstElementChild, own = first && first.matches('h2,h3') ? '' : head[starts[i]] || '';
    pg.querySelector('.rd-run').textContent = i ? own : '';
    pg.setAttribute('aria-label', 'Strona ' + (i + 1) + ' z ' + pages.length);
  });
  RD.pages = pages; RD.starts = starts; RD_DIM = stage.clientWidth + 'x' + stage.clientHeight;
  let p = 0; starts.forEach((s, i) => { if (s <= RD.at) p = i; });
  const sl = $('#rdsl'); sl.max = pages.length; $('#rdn').textContent = pages.length;
  rdShow(p);
  $('#rdfsv').textContent = rdFs() + ' pt';
  document.querySelectorAll('.rd-th').forEach(b => b.classList.toggle('on', b.dataset.t === rdTheme()));
}
function rdShow(p){
  RD.p = Math.max(0, Math.min(RD.pages.length - 1, p));
  RD.pages.forEach((pg, i) => { pg.hidden = i !== RD.p; pg.className = 'rd-page'; pg.style.clipPath = ''; pg.inert = i !== RD.p; });
  const at = RD.at, end = RD.p + 1 < RD.starts.length ? RD.starts[RD.p + 1] : Infinity;
  if (!(at >= RD.starts[RD.p] && at < end)) RD.at = RD.starts[RD.p];   // a heading chosen in the contents stays the place to keep
  rdMarkSet(RD.key, RD.at);
  $('#rdsl').value = RD.p + 1; $('#rdnum').textContent = RD.p + 1;
  document.querySelectorAll('#reader [data-act=rdturn]').forEach(b => { const off = b.dataset.d < 0 ? RD.p === 0 : RD.p === RD.pages.length - 1; b.classList.toggle('off', off); b.setAttribute('aria-disabled', String(off)); });
  const inp = $('#rdin'); if (document.activeElement !== inp) inp.value = RD.p + 1;
  if (!$('#rdtoc').hidden) rdTocFill();
}
// a jump (slider, typed number, contents): no curl, a short fade
function rdJump(p, quick){
  if (!RD.pages) return; rdTurnStop(true);
  p = Math.max(0, Math.min(RD.pages.length - 1, p)); if (p === RD.p) return;
  rdShow(p);
  if (!quick && !calm()){ const pg = RD.pages[RD.p]; pg.classList.add('fade'); setTimeout(() => pg.classList.remove('fade'), 260); }
}
function rdSheet(which){
  ['rdaa', 'rdtoc'].forEach(id => { const s = $('#' + id); if (!s) return; s.hidden = id !== which; });
  document.querySelectorAll('#reader [data-act=rdaa],#reader [data-act=rdtoc]').forEach(b => b.setAttribute('aria-expanded', String('rd' + b.dataset.act.slice(2) === which)));
  if (which === 'rdtoc') rdTocFill();
}
function rdTocFill(){
  const box = $('#rdtoc'), items = [];
  RD.pages.forEach((pg, j) => pg.querySelectorAll('.rd-body h1, .rd-body h2, .rd-body h3').forEach(h => {
    if (h.closest('.rd-title')) return;
    const t = h.textContent.replace(/\s+/g, ' ').trim(), last = items[items.length - 1];
    if (t && !(last && last.t === t)) items.push({t, p:j, l:h.tagName === 'H3' ? 3 : 2, s:RD.src.indexOf(h)});
  }));
  let cur = -1; items.forEach((x, j) => { if (x.p <= RD.p) cur = j; });
  box.innerHTML = '<div class="rd-toc-h">Spis treści</div>' + (items.length ? items.map((x, j) => '<button class="rd-ti l' + x.l + (j === cur ? ' on' : '') + '" data-act="rdgo" data-p="' + x.p + '" data-s="' + x.s + '"><span>' + esc(x.t) + '</span><b>' + (x.p + 1) + '</b></button>').join('') : '<p class="rd-toc-h">W tych notatkach nie ma nagłówków.</p>');
  const on = box.querySelector('.rd-ti.on'); if (on) on.scrollIntoView({block:'center'});
}

/* the page curl: the turning page is cut along a fold line, the part beyond it is mirrored over the page as its back
   (paper colour, the text faintly showing through), with shadows along the fold. The fold is the perpendicular
   bisector between the page corner and the point the corner is pulled to. */
function rdCut(pts, M, n, keepPos){
  const s = P => ((P[0] - M[0]) * n[0] + (P[1] - M[1]) * n[1]) * (keepPos ? 1 : -1), out = [];
  for (let i = 0; i < pts.length; i++){
    const A = pts[i], B = pts[(i + 1) % pts.length], sa = s(A), sb = s(B);
    if (sa >= 0) out.push(A);
    if ((sa >= 0) !== (sb >= 0)){ const k = sa / (sa - sb); out.push([A[0] + (B[0] - A[0]) * k, A[1] + (B[1] - A[1]) * k]); }
  }
  return out.length < 3 ? 'polygon(0 0,0 0,0 0)' : 'polygon(' + out.map(p => p[0].toFixed(1) + 'px ' + p[1].toFixed(1) + 'px').join(',') + ')';
}
function rdTurnBegin(dir, cy){
  const ti = dir > 0 ? RD.p : RD.p - 1, ui = dir > 0 ? RD.p + 1 : RD.p;
  if (!RD.pages || ti < 0 || ui >= RD.pages.length) return null;
  const stage = $('#rdstage'), w = stage.clientWidth, h = stage.clientHeight;
  const turn = RD.pages[ti], under = RD.pages[ui];
  RD.pages.forEach(pg => { pg.hidden = pg !== turn && pg !== under; pg.inert = true; });
  turn.className = 'rd-page turn'; under.className = 'rd-page under';
  const mk = cls => { const d = document.createElement('div'); d.className = cls; stage.append(d); return d; };
  const flap = document.createElement('div'), ghost = turn.cloneNode(true); ghost.className = 'rd-ghost'; ghost.removeAttribute('aria-label'); ghost.inert = true; flap.className = 'rd-flap'; flap.append(ghost, Object.assign(document.createElement('div'), {className:'rd-sh rd-sh-flap'}));
    const wrap = mk('rd-flapw'); wrap.append(flap);
  const shw = cls => { const c = mk('rd-shw'); c.append(Object.assign(document.createElement('div'), {className:'rd-sh ' + cls})); return c; };
  const T = {dir, ti, ui, turn, under, flap, wrap, cast:shw('rd-sh-cast'), bend:shw('rd-sh-bend'), w, h, cy:cy === undefined ? h : cy, t:dir > 0 ? 0 : 1, dy:0};
  RD.turn = T; rdCurl(T);
  return T;
}
function rdCurl(T){
  const {w, h, cy, t} = T, diag = Math.hypot(w, h);
  const side = cy > h * .66 ? 1 : cy < h * .34 ? -1 : 0;   // a corner lifts while it turns; from the middle the fold stays upright
  const C = [w, cy], F = [w - 2 * w * t, cy - side * Math.sin(Math.PI * t) * h * .12 + T.dy * (1 - t)];
  const dx = C[0] - F[0], dy = C[1] - F[1], d = Math.hypot(dx, dy);
  if (t <= .001 || d < .5){ T.turn.style.clipPath = ''; T.flap.style.visibility = T.cast.style.visibility = T.bend.style.visibility = 'hidden'; return; }
  T.flap.style.visibility = T.cast.style.visibility = T.bend.style.visibility = '';
  const n = [dx / d, dy / d], M = [(C[0] + F[0]) / 2, (C[1] + F[1]) / 2], rect = [[0, 0], [w, 0], [w, h], [0, h]];
  const keep = rdCut(rect, M, n, false), fold = rdCut(rect, M, n, true);
  T.turn.style.clipPath = keep; T.bend.style.clipPath = keep; T.cast.style.clipPath = fold;
  // reflection across the fold line: x' = x − 2((x − M)·n)n
  const a = 1 - 2 * n[0] * n[0], b = -2 * n[0] * n[1], e = 1 - 2 * n[1] * n[1], k = 2 * (M[0] * n[0] + M[1] * n[1]);
  T.flap.style.transform = 'matrix(' + [a, b, b, e, k * n[0], k * n[1]].map(v => v.toFixed(5)).join(',') + ')';
  T.flap.style.clipPath = fold;
  const ang = Math.atan2(n[1], n[0]) * 180 / Math.PI - 90, strip = (el, flip) => { el.style.width = (2 * diag) + 'px'; el.style.transform = 'translate(' + M[0].toFixed(1) + 'px,' + M[1].toFixed(1) + 'px) rotate(' + (ang + (flip ? 180 : 0)).toFixed(2) + 'deg) translateX(-50%)'; };
  const sh = Math.sin(Math.PI * Math.min(1, t * 1.15));
  strip(T.flap.lastChild, false); strip(T.cast.firstChild, false); strip(T.bend.firstChild, true);
  T.cast.style.opacity = sh.toFixed(3); T.bend.style.opacity = (sh * .8).toFixed(3); T.flap.lastChild.style.opacity = (.55 + .45 * sh).toFixed(3);
}
function rdTurnEnd(T, done){
  T.wrap.remove(); T.cast.remove(); T.bend.remove();
  RD.turn = null;
  rdShow(done ? (T.dir > 0 ? T.ui : T.ti) : (T.dir > 0 ? T.ti : T.ui));
  if (done && !calm()) haptic();
}
// glide t to its end (1 = turned, 0 = lying flat); a tap uses a slow-in-slow-out curve, a released finger a slowing one
function rdAnimate(T, to, how){
  const from = T.t, dy0 = T.dy, dist = Math.abs(to - from);
  if (calm() || dist < .001){ T.t = to; rdTurnEnd(T, (T.dir > 0) === (to === 1)); return; }
  const dur = how === 'tap' ? 720 : 300 + 420 * dist, t0 = performance.now();
  const ease = how === 'tap' ? (x => x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2) : (x => 1 - Math.pow(1 - x, 3));
  T.anim = true;
  const step = now => {
    if (RD.turn !== T) return;
    const x = Math.min(1, (now - t0) / dur), e = ease(x);
    T.t = from + (to - from) * e; T.dy = dy0 * (1 - e); rdCurl(T);
    if (x < 1) T.raf = requestAnimationFrame(step); else rdTurnEnd(T, (T.dir > 0) === (to === 1));
  };
  T.raf = requestAnimationFrame(step);
}
// a turn still moving is finished at once (a quick second tap goes on from the next page)
function rdTurnStop(){ const T = RD.turn; if (!T) return; cancelAnimationFrame(T.raf); const done = T.anim ? (T.dir > 0 ? T.target === 1 : T.target === 0) : false; rdTurnEnd(T, done); }
function rdFlip(dir){
  if (RD.turn) rdTurnStop();
  const T = rdTurnBegin(dir); if (!T){ if (dir > 0 && RD.pages && RD.p === RD.pages.length - 1) toast('To ostatnia strona', 1400); return; }
  $('#reader').classList.remove('ui'); rdSheet(null);
  T.target = dir > 0 ? 1 : 0; rdAnimate(T, T.target, 'tap');
}
function rdWire(stage){
  let s = null;
  stage.addEventListener('pointerdown', ev => {
    if (ev.button > 0 || ev.target.closest('button, a, summary, input')) return;
    if (RD.turn) rdTurnStop();
    s = {x:ev.clientX, y:ev.clientY, t:performance.now(), id:ev.pointerId, T:null, lx:ev.clientX, lt:performance.now(), v:0};
  });
  stage.addEventListener('pointermove', ev => {
    if (!s || ev.pointerId !== s.id) return;
    const dx = ev.clientX - s.x, dy = ev.clientY - s.y, r = stage.getBoundingClientRect();
    if (!s.T){
      if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(dy)) return;
      const y = ev.clientY - r.top, cy = y > r.height * .7 ? r.height : y < r.height * .25 ? 0 : y;   // grabbed near a corner: a corner curl
      s.T = rdTurnBegin(dx < 0 ? 1 : -1, cy); if (!s.T){ s = null; return; }
      try { stage.setPointerCapture(ev.pointerId); } catch {}
      $('#reader').classList.remove('ui'); rdSheet(null);
    }
    const T = s.T, now = performance.now();
    s.v = (ev.clientX - s.lx) / Math.max(1, now - s.lt); s.lx = ev.clientX; s.lt = now;
    const pull = 1.5 * dx / (2 * T.w);
    T.t = Math.max(0, Math.min(1, T.dir > 0 ? -pull : 1 - pull)); T.dy = Math.max(-T.h * .3, Math.min(T.h * .3, dy)); rdCurl(T);
  });
  const up = ev => {
    if (!s || ev.pointerId !== s.id) return;
    const st = s; s = null;
    if (st.T){
      const T = st.T, fling = Math.abs(st.v) > .35;
      const done = T.dir > 0 ? (fling ? st.v < 0 : T.t > .3) : (fling ? st.v > 0 : T.t < .7);
      T.target = done ? (T.dir > 0 ? 1 : 0) : (T.dir > 0 ? 0 : 1);
      rdAnimate(T, T.target, 'release'); return;
    }
    if (ev.type === 'pointercancel' || Math.hypot(ev.clientX - st.x, ev.clientY - st.y) > 10 || performance.now() - st.t > 600) return;
    const r = stage.getBoundingClientRect(), x = (ev.clientX - r.left) / r.width;
    if (x > .7) rdFlip(1); else if (x < .3) rdFlip(-1);
    else { const R = $('#reader'); rdSheet(null); R.classList.toggle('ui'); }
  };
  stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
}
document.addEventListener('keydown', ev => {
  if (!RD.open || (ev.target.matches && ev.target.matches('input, textarea'))) return;
  if (ev.key === 'ArrowRight' || ev.key === ' ' || ev.key === 'PageDown'){ ev.preventDefault(); rdFlip(1); }
  else if (ev.key === 'ArrowLeft' || ev.key === 'PageUp'){ ev.preventDefault(); rdFlip(-1); }
  else if (ev.key === 'Escape'){ ev.preventDefault(); if (!$('#rdaa').hidden || !$('#rdtoc').hidden) rdSheet(null); else readerClose(); }
}, true);
let RD_RT = 0, RD_DIM = '';
window.addEventListener('resize', () => {
  clearTimeout(RD_RT);
  RD_RT = setTimeout(() => {
    if (!RD.open || document.activeElement === $('#rdin')) return;
    const st = $('#rdstage'), dim = st.clientWidth + 'x' + st.clientHeight; if (dim === RD_DIM) return; RD_DIM = dim; rdLayout();
  }, 250);
});
// "Czytaj" under the lecture title; "Czytaj dalej · s. N" when there is a bookmark further on
function readBtn(L){
  if (!L) return '';
  const m = rdMarkGet(rdKey(L, rdTab(L)));
  return '<button class="btn pri" data-act="read" data-id="' + esc(L.id) + '">' + icon('book') + (m && m.b > 0 ? 'Czytaj dalej' : 'Czytaj') + '</button>';
}

/* ---------- photos taken during the lecture ---------- */
const PHOTO_CACHE = Object.create(null);
async function loadPhotos(lid){
  const list = await DB.byLid('photos', lid);
  (PHOTO_CACHE[lid] || []).forEach(p => URL.revokeObjectURL(p.url));
  PHOTO_CACHE[lid] = list.sort((a, b) => a.t - b.t).map(p => ({...p, url:URL.createObjectURL(new Blob([p.data], {type:p.type || 'image/jpeg'}))}));
  if (VIEW.name !== 'lecture' || VIEW.arg !== lid) return;
  const box = $('#photos'), L = LECT.find(l => l.id === lid), n = PHOTO_CACHE[lid].length;
  if (box) box.innerHTML = n ? '<div class="sec-head" style="margin-top:8px"><h2>Zdjęcia z wykładu</h2><span class="count">' + n + '</span></div><div class="photo-strip">' + PHOTO_CACHE[lid].map(photoRow).join('') + '</div>' : '';
  const tl = $('#tlist'); if (tl && L) tl.innerHTML = transcriptRows(L, lectureHasAudio(L));
  uiPlayer();
}
async function takePhoto(file){
  if (!R || !file) return;
  const L = R.lecture;
  try {
    const url = URL.createObjectURL(file);
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
    const blob = await new Promise(res => c.toBlob(res, 'image/jpeg', 0.72));
    const sec = Math.round((Date.now() - L.startedAt) / 1000);
    await DB.putIn('photos', {key:L.id + ':p:' + Date.now(), lid:L.id, t:sec, w:c.width, h:c.height, type:'image/jpeg', data:await blob.arrayBuffer()});
    R.photos = (R.photos || 0) + 1; L.photos = (L.photos || 0) + 1; DB.put(L); uiStatus(); toast('Zdjęcie dołączone do wykładu');
  } catch { toast('Nie udało się zapisać zdjęcia'); }
}
function openViewer(key){
  const ph = Object.values(PHOTO_CACHE).flat().find(p => p.key === key); if (!ph) return;
  const v = $('#viewer'), im = v.querySelector('img'); im.src = blobUrl(ph.url); im.alt = 'Zdjęcie z ' + fmtDur(ph.t);
  v.querySelector('button').innerHTML = icon('x'); v.hidden = false;
}

/* ---------- listening to the recording ---------- */
const PLAYER = {el:null, lid:null, i:-1, url:null};
const SILENT = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';
function playerEl(){
  if (!PLAYER.el){
    PLAYER.el = new Audio(); PLAYER.el.preload = 'auto';
    PLAYER.el.addEventListener('ended', () => {
      if (!PLAYER.lid || !PLAYER.el.src.startsWith('blob:')) return;
      if (PLAYER.cont){ const L = LECT.find(l => l.id === PLAYER.lid), nx = L ? L.transcript.findIndex((x, j) => j > PLAYER.i && x.a && x.a !== PLAYER.key) : -1; if (nx > 0) playEntry(PLAYER.lid, nx, true); else stopPlayer(); return; }
      playEntry(PLAYER.lid, PLAYER.i + 1, true);
    });
    PLAYER.el.addEventListener('timeupdate', () => {
      if (!PLAYER.cont || !PLAYER.lid) return; const L = LECT.find(l => l.id === PLAYER.lid); if (!L) return;
      const t = PLAYER.el.currentTime; let k = PLAYER.i;
      L.transcript.forEach((x, j) => { if (x.a === PLAYER.key && x.o !== undefined && x.o <= t + 0.05) k = j; });
      if (k !== PLAYER.i){ PLAYER.i = k; uiPlayer(); }
    });
    ['play', 'pause'].forEach(ev => PLAYER.el.addEventListener(ev, uiPlayer));
  }
  return PLAYER.el;
}
async function playEntry(lid, i, auto){
  const el = playerEl(), L = LECT.find(l => l.id === lid);
  // iOS only lets audio start inside the tap: start a silent sound now, swap in the fragment after the read
  if (!auto){ try { el.src = SILENT; const pr = el.play(); if (pr) pr.catch(() => {}); } catch {} }
  while (L && i < L.transcript.length && !L.transcript[i].a) i++;
  if (!L || i >= L.transcript.length){ stopPlayer(); return; }
  const x = L.transcript[i];
  if (x.o !== undefined && PLAYER.key === x.a && PLAYER.url){
    PLAYER.lid = lid; PLAYER.i = i; PLAYER.cont = true; el.src = PLAYER.url;
  } else {
    const rec = await DB.get('audio', x.a);
    if (!rec){ toast('Tego fragmentu nagrania nie ma już na urządzeniu'); stopPlayer(); return; }
    if (PLAYER.url) URL.revokeObjectURL(PLAYER.url);
    PLAYER.url = URL.createObjectURL(new Blob([rec.data], {type:rec.type || 'audio/mp4'}));
    PLAYER.lid = lid; PLAYER.i = i; PLAYER.key = x.a; PLAYER.cont = x.o !== undefined; el.src = PLAYER.url;
  }
  if (x.o !== undefined){
    await new Promise(r => { if (el.readyState >= 1) return r(); el.addEventListener('loadedmetadata', r, {once:true}); setTimeout(r, 3000); });
    try { el.currentTime = x.o; } catch {}
  }
  try { await el.play(); } catch { toast('Nie udało się odtworzyć nagrania'); }
  uiPlayer();
}
function stopPlayer(){ if (PLAYER.el){ try { PLAYER.el.pause(); } catch {} } PLAYER.lid = null; PLAYER.i = -1; PLAYER.cont = false; uiPlayer(); }
function uiPlayer(){
  const bar = $('#player'); if (!bar) return;
  const L = PLAYER.lid && LECT.find(l => l.id === PLAYER.lid);
  document.querySelectorAll('.tseg.playing').forEach(x => x.classList.remove('playing'));
  if (!L){ bar.hidden = true; document.body.classList.remove('has-player'); return; }
  const x = L.transcript[PLAYER.i] || {}, paused = !PLAYER.el || PLAYER.el.paused;
  const row = document.querySelector('.tseg[data-id="' + CSS.escape(L.id) + '"][data-i="' + Number(PLAYER.i) + '"]'); if (row) row.classList.add('playing');
  bar.hidden = false; document.body.classList.add('has-player');
  bar.innerHTML = '<button class="icon-btn" data-act="' + (paused ? 'presume' : 'ppause') + '" aria-label="' + (paused ? 'Odtwarzaj' : 'Pauza') + '">' + (paused ? playIcon : pauseIcon) + '</button>' +
    '<div class="pl-main"><div class="pl-t">' + esc(L.topic || L.course) + ' · ' + fmtDur(x.t || 0) + '</div><div class="pl-x">' + esc(showTr(x.text || '')) + '</div></div>' +
    '<button class="icon-btn" data-act="pstop" aria-label="Zamknij odtwarzacz">' + icon('x') + '</button>';
}

/* ---------- laws, terms, subject script ---------- */
const CODE_RE = '(?:[A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż]{1,6}\\.){2,6}|Konstytucji(?: RP)?|KRP|EKPCz?|TUE|TFUE';
const CODE_END = new RegExp('(' + CODE_RE + ')$');
function extractLaws(text){
  const re = new RegExp('\\bart(?:\\.|ykuł(?:u|em|y|ów)?)\\s*(\\d+[a-z]?)((?:\\s*(?:§|ust\\.|pkt|lit\\.)\\s*\\d+[a-z]?\\)?)*)(?:\\s+(' + CODE_RE + '))?', 'gi');
  const map = new Map(); let m;
  const clean = String(text || '').replace(/\*\*|__/g, '');
  while ((m = re.exec(clean))){
    const ref = ('art. ' + m[1] + (m[2] ? ' ' + m[2].replace(/\s+/g, ' ').trim() : '') + (m[3] ? ' ' + m[3] : '')).replace(/\s+/g, ' ').trim();
    const k = ref.toLowerCase(), cur = map.get(k);
    map.set(k, {ref:cur ? cur.ref : ref, n:(cur ? cur.n : 0) + 1});
  }
  return [...map.values()].sort((a, b) => {
    const ca = (a.ref.match(CODE_END) || [''])[0], cb = (b.ref.match(CODE_END) || [''])[0];
    return ca.localeCompare(cb, 'pl') || (parseInt(a.ref.slice(5)) - parseInt(b.ref.slice(5))) || a.ref.localeCompare(b.ref, 'pl');
  });
}
function extractTerms(lectures){
  const out = new Map();
  for (const L of lectures){
    for (const line of tidyNotes(L.notes || '').split('\n')){
      const m = line.match(/^\s*(?:[-*•]|>\s*\[!DEF\])\s+\*\*([^*]{2,80})\*\*\s*(?:[–—-]|:)\s*(.{4,})$/i);
      if (!m || /^ważne:?$/i.test(m[1].trim())) continue;
      const term = m[1].trim().replace(/[:–-]+$/, '').trim(), k = fold(term);
      if (!out.has(k)) out.set(k, {term, defs:[]});
      else if (/^[a-ząćęłńóśźż]/.test(out.get(k).term) && /^[A-ZĄĆĘŁŃÓŚŹŻ]/.test(term)) out.get(k).term = term;
      out.get(k).defs.push({def:m[2].trim(), date:L.startedAt, lid:L.id});
    }
  }
  return [...out.values()].sort((a, b) => a.term.localeCompare(b.term, 'pl'));
}
const courseLectures = c => LECT.filter(l => l.course === c).sort((a, b) => a.startedAt - b.startedAt);
const dayOnly = t => new Date(t).toLocaleDateString('pl-PL', {day:'numeric', month:'short'});
function scriptMd(c){
  const ls = courseLectures(c).filter(l => l.notes || l.summary || studyReady(l));
  const terms = extractTerms(ls), laws = extractLaws(ls.map(l => (l.summary || '') + '\n' + (l.notes || '')).join('\n'));
  const head = (l, i) => (i + 1) + '. ' + fmtDate(l.startedAt) + (l.topic ? ' — ' + l.topic : '');
  let md = '# ' + c + ' — skrypt z wykładów\n\n' + ls.length + ' ' + plural(ls.length, 'wykład', 'wykłady', 'wykładów') + (ls.length ? ', od ' + fmtDate(ls[0].startedAt) + ' do ' + fmtDate(ls[ls.length - 1].startedAt) : '') + '. Notatki zrobione automatycznie z nagrań – rzeczy ważne na egzamin sprawdzaj w transkrypcji.\n\n## Spis treści\n' +
    ls.map((l, i) => '- ' + head(l, i)).join('\n') + (terms.length ? '\n- Słownik pojęć' : '') + (laws.length ? '\n- Przywołane przepisy' : '') + '\n';
  ls.forEach((l, i) => {
    md += '\n<<<PB>>>\n# ' + head(l, i) + '\n\n' + fmtTime(l.startedAt) + (l.durationSec ? ' · ' + fmtDur(l.durationSec) : '') + '\n\n' + (studyReady(l) ? studyDocMd(l) + '\n' : '') + (studyReady(l) ? '' : (l.summary ? l.summary + '\n\n---\n\n' : '')) + (studyReady(l) ? '' : l.notes ? tidyNotes(l.notes) : '') + '\n';
  });
  if (terms.length) md += '\n<<<PB>>>\n# Słownik pojęć\n\n' + terms.map(t => '- **' + t.term + '** – ' + t.defs.map(d => d.def + ' (' + dayOnly(d.date) + ')').join('; ')).join('\n') + '\n';
  if (laws.length) md += '\n<<<PB>>>\n# Przywołane przepisy\n\n' + laws.map(x => '- ' + x.ref + (x.n > 1 ? ' (' + x.n + '×)' : '')).join('\n') + '\n';
  return md;
}
function lectureDocx(L){
  const photos = PHOTO_CACHE[L.id] || [], images = {};
  let md = lectureMd(L);
  if ((L.events || []).length) md += '\n\n## Terminy\n' + L.events.map(e => '- ' + (e.date || 'bez daty') + ': ' + e.text).join('\n');
  if (photos.length){ md += '\n\n<<<PB>>>\n## Zdjęcia z wykładu\n'; photos.forEach(p => { images[p.key] = p; md += '\n![Zdjęcie z ' + fmtDur(p.t) + '](img:' + p.key + ')'; }); }
  return buildDocx(md, images);
}

/* ---------- questions to the notes ---------- */
const ASK = Object.create(null);
const SYS_ASK = `Odpowiadasz na pytanie studenta wyłącznie na podstawie jego notatek z wykładów. Jeśli w notatkach nie ma odpowiedzi, napisz dokładnie: „W notatkach tego nie ma.” i nie dodawaj nic z własnej wiedzy. Odpowiedz po polsku, krótko: najwyżej 6 zdań albo punktów. Na końcu w nawiasie podaj, z której części notatek pochodzi odpowiedź (nagłówek, a przy kilku wykładach także datę wykładu).`;
const SYS_ASK_STUDY = `Odpowiadasz na pytanie studenta wyłącznie na podstawie jego notatki do nauki. Notatka powstała z podręcznika, ustawy i prezentacji; po zdaniach stoją znaczniki źródeł w nawiasach klamrowych, np. {@3} albo {@2.7}. Jeśli w notatce nie ma odpowiedzi, napisz dokładnie: „W notatkach tego nie ma.” i nie dodawaj nic z własnej wiedzy. Odpowiedz po polsku, krótko: najwyżej 6 zdań albo punktów. Po każdym zdaniu albo punkcie przepisz znacznik źródła zdania z notatki, na którym się opierasz, dokładnie tak, jak tam stoi. Nie wymyślaj znaczników i nie opisuj źródeł słowami. Twierdzenia oznaczone {?} przytaczaj z zastrzeżeniem, że są do sprawdzenia.`;
// answers come from the study notes ("Do nauki") with their sources when the lecture has them, otherwise from the class notes
async function askNotes(kind, id, q){
  if (!q.trim()) return;
  let src, key, Q = null;
  if (kind === 'lecture'){ const L = LECT.find(l => l.id === id); if (!L) return; key = id; if (studyReady(L)) Q = quizSource({kind:'lecture', id}); else src = (L.summary ? L.summary + '\n\n' : '') + tidyNotes(L.notes || ''); }
  else { key = 'c:' + id; Q = quizSource({kind:'course', course:id}); if (Q.from !== 'study'){ src = Q.src; Q = null; } }
  const out = () => $('#askout');
  if (out()){ out().className = 'ask-out mute'; out().textContent = 'Szukam w notatkach…'; }
  try {
    const build = n => 'Pytanie: ' + q.trim() + '\n\n' + (Q ? 'Notatka do nauki' : 'Notatki') + ':\n<<<\n' + condenseNotes(Q ? Q.src : src, n) + '\n>>>';
    const a = await chat(Q ? SYS_ASK_STUDY : SYS_ASK, build(room(10000, 40000)), sec => { if (out()) out().textContent = 'Szukam w notatkach… Czekam ' + sec + ' s na limit ' + limName(); }, {small:() => build(10000)});
    // source markers from the answer become "{@@lecture:index}", which askHtml turns into source buttons; unknown ones go
    const body = Q ? a.trim().replace(/\{\s*@([\d.]+)\s*\}/g, (m, k) => { const r = Q.map['@' + k]; return r ? '{@@' + r[0] + ':' + r[1] + '}' : ''; }).replace(/\{\?\}|\{W\}/g, '') : a.trim();
    ASK[key] = '**' + q.trim().replace(/\*/g, '') + '**\n\n' + body;
    if (out()){ out().className = 'ask-out md'; out().innerHTML = askHtml(ASK[key]); }
  } catch (e){ if (out()){ out().className = 'ask-out err'; out().textContent = 'Nie udało się: ' + e.message; } }
}
function askHtml(md){
  return mdHtml(String(md || '')).replace(/\{@@([A-Za-z0-9_-]{1,40}):(\d{1,4})\}/g, (m, lid, n) => {
    const L = LECT.find(l => l.id === lid), r = L && L.study && L.study.refs[+n];
    if (!r || !Object.hasOwn(MAT_KIND, r.kind)) return '';
    return '<button class="src-chip k-' + r.kind + '" data-act="src" data-id="' + esc(lid) + '" data-r="' + (+n) + '" aria-label="Źródło: ' + esc(r.name + ', ' + r.label) + '">' + icon(MAT_KIND[r.kind].ic) + esc(REF_LAB(r)) + '</button>';
  });
}

/* ---------- subject screen ---------- */
function vCourse(c){
  const ls = courseLectures(c), withNotes = ls.filter(l => l.notes);
  const total = ls.reduce((a, l) => a + (l.durationSec || 0), 0);
  const terms = extractTerms(withNotes), laws = extractLaws(withNotes.map(l => (l.summary || '') + '\n' + (l.notes || '')).join('\n'));
  const evs = ls.flatMap(l => (l.events || []).map(e => ({...e, l, course:l.course}))).sort(evSort);
  const usable = ls.filter(l => l.notes || studyReady(l)), anyMat = MATS.some(m => m.course === c && matReady(m));
  const cc = CFG.courses[c] || {}, none = usable.length ? '' : ' disabled', noQuiz = usable.length || anyMat ? '' : ' disabled';
  return '<header class="top"><button class="back" data-act="home">' + icon('back') + 'Archiwum</button></header>' +
    '<div class="eyebrow">Przedmiot</div><h1 class="page-title course-title">' + esc(c) + '</h1>' +
    '<div class="doc-meta course-meta">' + courseCount(ls) + (total ? ' · razem ' + fmtDur(total) : '') + '</div>' +
    '<div class="doc-actions course-actions"><button class="btn pri sm" data-act="script" data-c="' + esc(c) + '"' + none + '>' + icon('download') + 'Skrypt (Word)</button><button class="btn sec sm" data-act="quiz" data-kind="course" data-c="' + esc(c) + '"' + noQuiz + '>' + icon('cap') + (quizCount(cc.quiz) ? 'Powtórka (' + quizCount(cc.quiz) + ')' : 'Powtórka') + '</button></div>' +
    matsPanel(c) + notesPanel(c) +
    '<section class="panel tight cstyle"><label class="lbl first" for="c-style">Styl notatek dla tego przedmiotu</label><select id="c-style" data-c="' + esc(c) + '"><option value="">Jak w ustawieniach (' + ((CFG.noteStyle || 'nauka') === 'nauka' ? 'tryb nauki' : 'zwykłe punkty') + ')</option><option value="nauka"' + (cc.style === 'nauka' ? ' selected' : '') + '>Tryb nauki</option><option value="zwykle"' + (cc.style === 'zwykle' ? ' selected' : '') + '>Zwykłe punkty</option></select></section>' +
    (usable.length ? askPanel('course', c, 'Zapytaj o cały przedmiot', 'np. Czym różni się zamiar bezpośredni od ewentualnego?', ASK['c:' + c]) : '') +
    (evs.length ? '<div class="sec-head"><h2>Terminy</h2></div><div class="list">' + evs.map(e => eventRow(e, true)).join('') + '</div>' : '') +
    '<details class="panel course-box"><summary>' + icon('next') + 'Słownik pojęć <span class="count">' + terms.length + '</span></summary>' +
      (terms.length ? '<div class="terms">' + terms.map(t => '<div class="term"><b>' + esc(t.term) + '</b>' + t.defs.map(d => '<div class="def">' + esc(d.def) + ' <span class="when">' + esc(dayOnly(d.date)) + '</span></div>').join('') + '</div>').join('') + '</div>'
        : '<p class="mute">Słownik zbiera pogrubione pojęcia z definicją, np. „kazus – …”. W notatkach tego przedmiotu jeszcze ich nie ma.</p>') + '</details>' +
    '<details class="panel"><summary>' + icon('next') + 'Przywołane przepisy <span class="count">' + laws.length + '</span></summary>' +
      (laws.length ? lawChips(laws) : '<p class="mute">W notatkach nie ma jeszcze odwołań do przepisów.</p>') + '</details>' +
    '<div class="sec-head"><h2>' + (ls.length && ls.every(l => isDeck(l) && !l.multi) ? 'Prezentacje' : ls.length && ls.every(isDeck) ? 'Notatki' : 'Wykłady') + '</h2></div><div class="list">' + ls.slice().reverse().map(l => '<button class="entry" data-act="open" data-id="' + esc(l.id) + '"><div class="entry-main"><div class="entry-title"><span>' + esc(l.topic || l.course) + '</span></div><div class="entry-meta">' + (isDeck(l) ? (l.multi ? 'notatki z ' + (l.decks || []).length + ' prezentacji' : 'prezentacja') + (l.study ? '' : ' · <span class="state">do opracowania</span>') : esc(fmtShort(l.startedAt)) + (l.durationSec ? ' · <span class="num">' + fmtDur(l.durationSec) + '</span>' : '') + (l.status !== 'done' ? ' · <span class="state">niepełne</span>' : '')) + '</div></div>' + icon('next') + '</button>').join('') + '</div>';
}
function courseCount(ls){
  const mu = ls.filter(l => isDeck(l) && l.multi).length, d = ls.filter(isDeck).length - mu, r = ls.length - d - mu;
  return [r || (!d && !mu) ? r + ' ' + plural(r, 'wykład', 'wykłady', 'wykładów') : '', d ? d + ' ' + plural(d, 'prezentacja', 'prezentacje', 'prezentacji') + ' bez nagrania' : '', mu ? mu + ' ' + plural(mu, 'zestaw notatek', 'zestawy notatek', 'zestawów notatek') : ''].filter(Boolean).join(' · ');
}
// "⟦t:a-b⟧" lines (the link from notes to the recording) are not shown in the editor; after editing they go back next to the line they stood by
function remark(orig, edited){
  const o = String(orig || '').split('\n'), out = String(edited || '').split('\n');
  const marks = [];
  o.forEach((l, i) => {
    if (!MARK_RE.test(l.trim())) return;
    const near = (from, step) => { for (let j = from; j >= 0 && j < o.length; j += step){ const t = o[j].trim(); if (t && !MARK_RE.test(t)) return t; } return ''; };
    marks.push({mark:l.trim(), next:near(i + 1, 1), prev:near(i - 1, -1)});
  });
  let from = 0;
  for (const m of marks){
    let at = m.next ? out.findIndex((l, j) => j >= from && l.trim() === m.next) : -1;
    if (at < 0 && m.prev){ const p = out.findIndex((l, j) => j >= from && l.trim() === m.prev); if (p >= 0) at = p + 1; }
    if (at < 0) continue;
    out.splice(at, 0, m.mark); from = at + 1;
  }
  return out.join('\n');
}
// study notes in the editor: sources as readable braces, e.g. {art. 86}, {s. 214–215}, {wykład}
function studyEditText(L, t, keepMarks){
  const refs = L.study.refs || [];
  return String(t.md || '').split('\n').filter(l => keepMarks || !MARK_RE.test(l.trim())).join('\n')
    .replace(/\{@(\d+)\}/g, (m, n) => refs[+n] ? '{' + refs[+n].label + '}' : '').replace(/\{W\}/g, '{wykład}').replace(/\{\?\}/g, '{do sprawdzenia}');
}
function studyFromEdit(L, t, text){
  const refs = L.study.refs || [], byLabel = new Map();
  const used = [...String(t.md || '').matchAll(/\{@(\d+)\}/g)].map(m => +m[1]);
  [...used, ...refs.map((r, i) => i)].forEach(n => { const r = refs[n]; if (r && !byLabel.has(fold(r.label))) byLabel.set(fold(r.label), n); });
  const back = remark(studyEditText(L, t, true), String(text || '').replace(/\r/g, '').trim());
  return back.split('\n').map(l => MARK_RE.test(l.trim()) ? l : l.replace(/\{([^{}\n]{1,80})\}/g, (m, x) => {
    const k = fold(x.trim());
    if (k === 'wyklad') return '{W}';
    if (k === 'do sprawdzenia') return '{?}';
    return byLabel.has(k) ? '{@' + byLabel.get(k) + '}' : '';
  })).join('\n').slice(0, 60000);
}
const EDIT_TAB = Object.create(null);
function vEdit(L){
  if (!L) return vLecture(L);
  const study = studyReady(L), tab = study ? (EDIT_TAB[L.id] || (showStudy(L) ? 'study' : 'notes')) : 'notes';
  const topics = study ? L.study.topics.map((t, i) => ({t, i})).filter(x => x.t.done) : [];
  return '<header class="top"><button class="back" data-act="open" data-id="' + esc(L.id) + '">' + icon('back') + 'Anuluj</button><button class="btn pri sm" data-act="saveedit" data-id="' + esc(L.id) + '">Zapisz</button></header>' +
    '<h1 class="page-title">Edycja notatek</h1>' +
    (study ? '<div class="seg study-tabs" role="tablist" style="margin-top:0"><button role="tab" data-act="etab" data-t="study" data-id="' + esc(L.id) + '" class="' + (tab === 'study' ? 'on' : '') + '">' + icon('cap') + 'Do nauki</button><button role="tab" data-act="etab" data-t="notes" data-id="' + esc(L.id) + '" class="' + (tab === 'notes' ? 'on' : '') + '">' + icon('edit') + 'Z zajęć</button></div>' : '') +
    (study ? '<section class="panel" id="edit-study"' + (tab === 'study' ? '' : ' hidden') + '>' +
      topics.map(({t, i}, k) => '<label class="lbl' + (k ? '' : ' first') + '" for="e-st-' + i + '">' + esc(t.title || 'Temat ' + (i + 1)) + '</label><textarea id="e-st-' + i + '" class="edit-area e-study" data-i="' + i + '">' + esc(studyEditText(L, t)) + '</textarea>').join('') +
      '<p class="help">W klamrach stoją źródła, np. {art. 86}, {s. 214–215}, {wykład}. Zostaw klamrę przy zdaniu, którego dotyczy; skasowanie klamry usuwa źródło. Linia zaczynająca się od „&gt; [!DEF]” to ramka z definicją, „??” to pytanie kontrolne (pytanie || odpowiedź). „Opracuj do nauki od nowa” zastąpi Twoje poprawki.</p></section>' : '') +
    '<section class="panel" id="edit-notes"' + (tab === 'notes' ? '' : ' hidden') + '><label class="lbl first" for="e-topic">Temat</label><input id="e-topic" value="' + esc(L.topic || '') + '" placeholder="Temat wykładu">' +
    '<label class="lbl" for="e-sum">Podsumowanie</label><textarea id="e-sum" class="edit-area short">' + esc(L.summary || '') + '</textarea>' +
    '<label class="lbl" for="e-notes">Notatki</label><textarea id="e-notes" class="edit-area">' + esc(L.notes ? tidyNotes(L.notes) : '') + '</textarea>' +
    '<p class="help">## na początku linii to nagłówek, - to punkt, **tekst** to pogrubienie. „Napisz od nowa” zastąpi Twoje poprawki nowymi notatkami.</p></section>';
}
async function saveEdit(L){
  L.topic = $('#e-topic').value.trim(); L.summary = $('#e-sum').value.trim();
  const notes = $('#e-notes').value.replace(/\r/g, '').trim();
  // untouched notes stay exactly as they were; edited ones get their links to the recording back
  if (notes !== (L.notes ? tidyNotes(L.notes) : '').trim()) L.notes = remark(tidyNotes(L.notes || '', true), notes);
  document.querySelectorAll('textarea.e-study').forEach(ta => {
    const t = L.study && L.study.topics[parseInt(ta.dataset.i, 10)]; if (!t || !t.done) return;
    if (ta.value.replace(/\r/g, '').trim() !== studyEditText(L, t).trim()) t.md = studyFromEdit(L, t, ta.value);
  });
  L.edited = Date.now(); await DB.put(L);
}

/* ---------- review questions ---------- */
function quizTarget(arg){
  if (!arg) return null;
  if (arg.kind === 'lecture'){ const L = LECT.find(l => l.id === arg.id); return L && {title:L.topic || L.course, sub:L.topic ? L.course : fmtDate(L.startedAt), store:L, back:{act:'open', id:L.id}, save:() => DB.put(L)}; }
  const c = arg.course, cc = CFG.courses[c] = CFG.courses[c] || {};
  return {title:c, sub:'Powtórka z przedmiotu', store:cc, back:{act:'course', c}, save:() => saveCfg()};
}
function vQuiz(arg){
  const T = quizTarget(arg); if (!T) return vHome();
  const q = quizCount(T.store.quiz) ? T.store.quiz : null, backBtn = '<button class="back" data-act="' + T.back.act + '"' + (T.back.id ? ' data-id="' + esc(T.back.id) + '"' : '') + (T.back.c ? ' data-c="' + esc(T.back.c) + '"' : '') + '>' + icon('back') + 'Wróć</button>';
  const now = Date.now(), cap = quizCap(arg), ex = nextExam(quizCourse(arg));
  const flt = q && q.items.some(it => it.lv) ? QFILTER[qKey(arg)] || 0 : 0, inF = it => !flt || it.lv === flt;
  const due = q && q.items ? dueItems(q.items.filter(inF), cap, now) : [];
  const known = q ? q.items.filter(isKnown).length : 0;
  const exam = ex ? '<p class="exam-note">' + icon('calendar') + '<span>' + esc(ex.text) + ' – ' + esc(dayOnly(evDate(ex.date))) + ' (' + daysTo(ex.date) + '). Powtórki są ułożone tak, żeby każde pytanie wróciło najpóźniej dzień wcześniej.</span></p>' : '';
  if (q && q.items.length && STUDY.on){
    const it = due[0], ag = it ? null : againNext(arg);
    const top = '<header class="top"><button class="back" data-act="studyoff">' + icon('back') + 'Wszystkie pytania</button></header><div class="eyebrow">' + esc(T.sub) + '</div><h1 class="page-title" style="margin-top:4px">' + esc(T.title) + '</h1>';
    if (ag){ const rr = STUDY.again.filter(x => sameArg(x.arg, arg)).map(x => ({arg:x.arg, qi:x.qi, it:q.items[x.qi], cap})).filter(x => x.it);
      return top + studyCard('Runda na koniec: jeszcze ' + rr.length + ' ' + plural(rr.length, 'pytanie', 'pytania', 'pytań') + ' do utrwalenia', rr, true); }
    return top + exam +
      (it ? studyCard('Zostało teraz: ' + due.length + (flt ? ' (tylko ' + LV_NAME[flt].toLowerCase() + ')' : '') + ' · opanowane: ' + known + ' z ' + q.items.length, due.map(d => ({arg, qi:q.items.indexOf(d), it:d, cap})))
        : '<section class="panel notice"><h2 class="panel-title">Na dziś wszystko powtórzone</h2><p>Opanowane: ' + known + ' z ' + q.items.length + '. ' + nextDueText(q.items, cap) + '</p><div class="row-btns"><button class="btn sec" data-act="studyoff">Wszystkie pytania</button></div></section>');
  }
  const study = willStudyQuiz(arg);
  const body = q && q.items.length
    ? exam + learnHtml(arg) + setsHtml(arg, q) +
      '<div class="row-btns set-new"><button class="btn sec" data-act="' + (quizOptions(arg).length ? 'qpopen' : 'quizgen') + '">' + icon('plus') + 'Nowy zestaw fiszek</button></div>' +
      (QPICK_OPEN[qKey(arg)] ? quizPickerHtml(arg, false) : '') + (QPICK_OPEN[qKey(arg)] && QKIND[qKey(arg)] === 'learn' ? '' : modePanel()) +
      '<section class="panel set-algo"><h2 class="panel-title">Powtórka ze wszystkich zestawów</h2><p class="help">Pytania ze wszystkich zestawów ' + (arg.kind === 'course' ? 'tego przedmiotu' : 'tego wykładu') + ' wracają wtedy, gdy algorytm FSRS uzna, że czas je odświeżyć: im lepiej pamiętasz, tym później.</p>' +
      lvFilter(q, flt) + '<button class="btn pri wide" data-act="studyon">' + icon('cap') + 'Ucz się' + (flt ? ' – ' + LV_NAME[flt].toLowerCase() : '') + (due.length ? ' · ' + due.length + ' do powtórki' : ' · wszystko powtórzone') + '</button>' + rejHtml(arg) + '</section>' +
      '<p class="help">' + (q.from === 'mix' ? 'Pytania powstały z wybranych źródeł. Stuknij źródło przy odpowiedzi, żeby zobaczyć cały fragment.' : q.from === 'study' ? 'Pytania powstały z opracowania do nauki. Stuknij źródło przy odpowiedzi, żeby zobaczyć fragment podręcznika, ustawy albo slajdu.' : 'Pytania powstały tylko z notatek z zajęć, więc mają te same ograniczenia co notatki.' + (study ? ' Jest już opracowanie do nauki: nowy zestaw ułoży pytania z niego, ze źródłami.' : '')) + '</p>' +
      '<div class="row-btns" style="margin-top:12px"><button class="btn sec sm" data-act="quizdocx">' + icon('download') + 'Word – wszystkie</button><button class="btn sec sm" data-act="quizanki">' + icon('download') + 'Anki – wszystkie</button></div>'
    : learnHtml(arg) + (arg.kind === 'course' ? setsHtml(arg, null) : '') + (quizOptions(arg).length ? quizPickerHtml(arg, true) + (QKIND[qKey(arg)] === 'learn' ? '' : modePanel()) : '<section class="panel notice">' + lvSeg(arg) + '<p class="qp-lvnote" id="qplvnote">' + esc(lvNote(quizLv(arg), quizN(arg), true)) + '</p><p>Ułożę ' + (arg.kind === 'course' ? '15' : '10') + ' pytań z odpowiedziami na podstawie ' + (study ? (arg.kind === 'course' ? 'opracowań do nauki z tego przedmiotu (a gdzie ich nie ma – notatek z zajęć). Przy odpowiedziach będą źródła: strona podręcznika, artykuł, slajd.' : 'opracowania do nauki. Przy każdej odpowiedzi będzie źródło: strona podręcznika, artykuł albo slajd.') : (arg.kind === 'course' ? 'notatek ze wszystkich wykładów z tego przedmiotu.' : 'notatek z tego wykładu.')) + ' Pytania zapiszą się jako zestaw fiszek, do którego zawsze możesz wrócić. Zużywa to trochę dziennego limitu notatek.</p><div class="row-btns"><button class="btn pri" data-act="quizgen">' + icon('cap') + 'Ułóż pytania</button></div></section>');
  return '<header class="top">' + backBtn + '</header><div class="eyebrow">' + esc(T.sub) + '</div><h1 class="page-title" style="margin-top:4px">' + esc(T.title) + '</h1>' + body + '<div id="msg" class="mute" style="margin-top:12px"></div>';
}
/* ---------- sets of flashcards (v.67): each "Ułóż pytania" / "Nowy zestaw" is a set kept in the "Powtórka" archive ---------- */
// The questions stay in one pool per lecture or subject (FSRS, "Ucz się", the review of the day work as before); a set is a
// named list of their ids with the results of each run. A question remembers its own answers: it.st = {n, k, t, h}
// (answers, correct ones, last time, the last 10 as "1"/"0").
const newQid = () => 'q' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const RUN = {key:'', pool:'', set:'', ids:[], done:{}, fin:null};      // a run through one set: every question once
const SETUI = {ren:'', sort:'order', shuf:true};
const setPool = arg => arg.kind === 'lecture' ? {kind:'lecture', id:arg.id} : {kind:'course', course:arg.course};
const setKey = (arg, sid) => qKey(arg) + '#' + sid;
function setName(sets){
  const n = sets.reduce((m, s) => { const x = /^Zestaw fiszek (\d+)$/.exec(s.title); return x ? Math.max(m, +x[1]) : m; }, 0);
  return 'Zestaw fiszek ' + Math.max(n + 1, sets.length + 1);
}
// ids for the questions; questions without a set (made before v.67) become "Zestaw fiszek 1". True when something changed.
function qsetsFix(q){
  if (!quizCount(q)) return false;
  let ch = false;
  for (const it of q.items) if (!it.id){ it.id = newQid(); ch = true; }
  if (!Array.isArray(q.sets)){ q.sets = []; ch = true; }
  const has = new Set(q.items.map(it => it.id));
  for (const s of q.sets){ const n = s.ids.length; s.ids = s.ids.filter(id => has.has(id)); if (s.ids.length !== n) ch = true; }
  const n = q.sets.length; q.sets = q.sets.filter(s => s.ids.length); if (q.sets.length !== n) ch = true;
  const inSet = new Set(q.sets.flatMap(s => s.ids)), loose = q.items.filter(it => !inSet.has(it.id));
  if (loose.length){ q.sets.push({id:newQid(), title:setName(q.sets), at:q.sets.length ? Date.now() : q.at || Date.now(), ids:loose.map(it => it.id), runs:[]}); ch = true; }
  return ch;
}
const qsets = q => { qsetsFix(q); return quizCount(q) ? q.sets : []; };
function setItems(q, S){
  const at = new Map(q.items.map((it, qi) => [it.id, qi]));
  return S.ids.filter(id => at.has(id)).map(id => ({qi:at.get(id), it:q.items[at.get(id)]}));
}
function setFind(arg){
  const T = quizTarget(arg), q = T && T.store.quiz;
  const S = q && qsets(q).find(s => s.id === arg.set);
  return S ? {T, q, S} : null;
}
function statAnswer(it, ok){
  const s = isObj(it.st) ? it.st : (it.st = {n:0, k:0});
  s.n = (s.n | 0) + 1; s.k = (s.k | 0) + (ok ? 1 : 0); s.t = Date.now(); s.h = ((s.h || '') + (ok ? '1' : '0')).slice(-10);
}
const lastOk = it => it.st && it.st.h ? it.st.h.slice(-1) === '1' : null;
const pctOf = (k, n) => n ? Math.round(k * 100 / n) : 0;
const agoTxt = t => { const d = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 86400000); return d <= 0 ? 'dziś' : d === 1 ? 'wczoraj' : d + ' dni temu'; };
// called by gradeCard: the answer counts for the question and, during a run, for the run
function runAnswer(arg, T, it, ok){
  statAnswer(it, ok);
  if (!RUN.key || RUN.pool !== qKey(arg) || !it.id || !RUN.ids.includes(it.id) || Object.hasOwn(RUN.done, it.id)) return;
  RUN.done[it.id] = ok;
  const q = T.store.quiz, S = (q.sets || []).find(s => s.id === RUN.set); if (!S) return;
  const live = new Set(q.items.map(x => x.id)), ids = RUN.ids.filter(id => live.has(id));
  if (ids.some(id => !Object.hasOwn(RUN.done, id))) return;
  const k = ids.filter(id => RUN.done[id]).length;
  RUN.fin = {n:ids.length, k, at:Date.now()};
  S.runs = [...(S.runs || []), {at:RUN.fin.at, n:ids.length, k}].slice(-30);
}
function runStart(arg, m){
  const F = setFind(arg); if (!F) return false;
  let list = setItems(F.q, F.S).map(x => x.it);
  if (m === 'bad') list = list.filter(it => lastOk(it) === false);
  else if (m === 'wrong' && RUN.key === setKey(arg, F.S.id)){ const w = new Set(RUN.ids.filter(id => RUN.done[id] === false)); list = list.filter(it => w.has(it.id)); }
  if (!list.length) return false;
  const ids = list.map(it => it.id);
  if (SETUI.shuf) for (let i = ids.length - 1; i > 0; i--){ const j = Math.floor(Math.random() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
  Object.assign(RUN, {key:setKey(arg, F.S.id), pool:qKey(arg), set:F.S.id, ids, done:{}, fin:null, m});
  STUDY.view = STUDY.ans = STUDY.set = STUDY.mix = null; STUDY.again = []; STUDY.show = false;
  return true;
}
const setArgAttrs = (arg, sid) => (arg.kind === 'lecture' ? ' data-kind="lecture" data-id="' + esc(arg.id) + '"' : ' data-kind="course" data-c="' + esc(arg.course) + '"') + ' data-s="' + esc(sid) + '"';
// one card in the archive
function setCard(arg, q, S, sub, from){
  const list = setItems(q, S), n = list.length, runs = S.runs || [], last = runs[runs.length - 1], known = list.filter(x => isKnown(x.it)).length;
  const res = last ? 'ostatnio ' + last.k + '/' + last.n + ' (' + pctOf(last.k, last.n) + '%)' : 'jeszcze nie rozwiązany';
  return '<button class="set-card" data-act="qset"' + setArgAttrs(arg, S.id) + (from ? ' data-from="' + esc(from) + '"' : '') + '><span class="set-ic">' + icon('layers') + '</span><span class="set-txt">' +
    (sub ? '<small class="set-sub">' + esc(sub) + '</small>' : '') + '<b>' + esc(S.title) + '</b><small>' + n + ' ' + plural(n, 'pytanie', 'pytania', 'pytań') + ' · ' + res + '</small>' +
    '<span class="set-prog" aria-label="Opanowane: ' + known + ' z ' + n + '"><i style="width:' + pctOf(known, n) + '%"></i></span></span>' + icon('next') + '</button>';
}
// the archive on the "Powtórka" screen: the sets of this lecture or subject; on the subject also those of its lectures
function setsHtml(arg, q){
  const own = q ? qsets(q) : [], out = [];
  if (own.length) out.push('<div class="sec-head set-head"><h2>Zestawy fiszek</h2><span class="mute">' + own.length + '</span></div><div class="set-list">' + own.slice().reverse().map(S => setCard(arg, q, S, '', '')).join('') + '</div>');
  if (arg.kind === 'course'){
    const ls = LECT.filter(L => L.course === arg.course && !isTalk(L) && quizCount(L.quiz));
    const cards = ls.flatMap(L => qsets(L.quiz).slice().reverse().map(S => setCard({kind:'lecture', id:L.id}, L.quiz, S, L.topic || fmtDate(L.startedAt), arg.course)));
    if (cards.length) out.push('<div class="sec-head set-head"><h2>' + (own.length ? 'Z wykładów i prezentacji' : 'Zestawy fiszek z wykładów') + '</h2><span class="mute">' + cards.length + '</span></div><div class="set-list">' + cards.join('') + '</div>');
  }
  return out.join('');
}
const histDots = h => h ? '<span class="qs-dots" aria-label="Ostatnie odpowiedzi">' + [...h].map(c => '<i class="' + (c === '1' ? 'ok' : 'bad') + '"></i>').join('') + '</span>' : '';
function qStatLine(it){
  const s = it.st;
  if (!s || !s.n) return '<p class="qs-line">Jeszcze bez odpowiedzi.</p>';
  return '<p class="qs-line">Odpowiedzi: ' + s.n + ' · dobrze ' + s.k + ' (' + pctOf(s.k, s.n) + '%) · ostatnio ' + (lastOk(it) ? 'dobrze' : 'źle') + (s.t ? ', ' + agoTxt(s.t) : '') + histDots(s.h) + '</p>';
}
const qBadge = it => it.st && it.st.n ? '<span class="qs-badge ' + (lastOk(it) ? 'ok' : 'bad') + '">' + it.st.k + '/' + it.st.n + '</span>' : '<span class="qs-badge">nowe</span>';
function vSet(arg){
  const F = setFind(arg), P = setPool(arg), from = arg.from ? {kind:'course', course:arg.from} : P;
  const backTo = '<button class="back" data-act="quiz"' + (from.kind === 'course' ? ' data-kind="course" data-c="' + esc(from.course) + '"' : ' data-kind="lecture" data-id="' + esc(from.id) + '"') + '>' + icon('back') + 'Powtórka</button>';
  if (!F) return '<header class="top">' + backTo + '</header><section class="panel notice"><p>Tego zestawu już nie ma.</p></section>';
  const {T, q, S} = F, key = setKey(arg, S.id), list = setItems(q, S), n = list.length, cap = quizCap(arg);
  const head = '<div class="eyebrow">' + esc(T.title) + '</div><h1 class="page-title" style="margin-top:4px">' + esc(S.title) + '</h1>';
  if (RUN.key === key){
    const top = '<header class="top"><button class="back" data-act="setend">' + icon('back') + (RUN.fin ? 'Zestaw' : 'Przerwij') + '</button></header>' + head;
    if (RUN.fin){
      const f = RUN.fin, p = pctOf(f.k, f.n), wrong = list.filter(x => RUN.done[x.it.id] === false);
      const say = p === 100 ? 'Wszystko dobrze.' : p >= 80 ? 'Bardzo dobrze.' : p >= 50 ? 'Nieźle – błędne warto powtórzyć.' : 'Te pytania trzeba jeszcze powtórzyć.';
      return top + '<section class="panel set-fin"><div class="set-score"><b>' + f.k + '</b> z ' + f.n + ' <span>(' + p + '%)</span></div><div class="set-bar"><i style="width:' + p + '%"></i></div><p>' + say + '</p>' +
        '<div class="set-btns">' + (wrong.length ? '<button class="btn pri wide" data-act="setrun" data-m="wrong">' + icon('redo') + 'Powtórz błędne (' + wrong.length + ')</button>' : '') +
        '<button class="btn ' + (wrong.length ? 'sec' : 'pri') + ' wide" data-act="setrun" data-m="all">Jeszcze raz cały zestaw</button><button class="btn ghost wide" data-act="setend">Statystyki zestawu</button></div></section>' +
        (wrong.length ? '<div class="sec-head"><h2>Błędne w tym podejściu</h2></div><div class="qlist">' + wrong.map(x => '<details class="qcard"><summary><span class="qn">' + (S.ids.indexOf(x.it.id) + 1) + '</span><span' + kzCls(x.it, '') + '>' + esc(x.it.q) + '</span></summary><div class="qa">' + esc(x.it.a) + quizSrcHtml(x.it) + trapHtml(x.it) + '</div></details>').join('') + '</div>' : '');
    }
    const rest = RUN.ids.filter(id => !Object.hasOwn(RUN.done, id)).map(id => list.find(x => x.it.id === id)).filter(Boolean);
    if (!rest.length){ RUN.key = ''; return vSet(arg); }
    const d = Object.keys(RUN.done).length, k = Object.values(RUN.done).filter(Boolean).length;
    return top + studyCard('Pytanie ' + Math.min(d + 1, RUN.ids.length) + ' z ' + RUN.ids.length + ' · dobrze: ' + k, rest.map(x => ({arg:P, qi:x.qi, it:x.it, cap})));
  }
  const runs = S.runs || [], last = runs[runs.length - 1], best = runs.reduce((m, r) => Math.max(m, pctOf(r.k, r.n)), 0);
  const known = list.filter(x => isKnown(x.it)).length, bad = list.filter(x => lastOk(x.it) === false).length;
  const lvs = [1, 2, 3].map(l => [l, list.filter(x => x.it.lv === l).length]).filter(x => x[1]);
  const meta = n + ' ' + plural(n, 'pytanie', 'pytania', 'pytań') + (lvs.length ? ' · ' + lvs.map(([l, c]) => LV_NAME[l].toLowerCase() + ' ' + c).join(', ') : '') + ' · ' + esc(fmtDay(S.at || Date.now()));
  const name = SETUI.ren === key
    ? '<div class="set-ren"><input id="setname" type="text" maxlength="80" value="' + esc(S.title) + '" aria-label="Nazwa zestawu"><button class="btn pri sm" data-act="setrensave">Zapisz</button><button class="btn ghost sm" data-act="setrencancel">Anuluj</button></div>'
    : '<p class="set-meta">' + meta + ' · <button class="linkish" data-act="setren">Zmień nazwę</button></p>';
  const start = '<section class="panel set-start"><button class="btn pri wide" data-act="setrun" data-m="all">' + icon('cap') + 'Uruchom fiszki · ' + n + ' ' + plural(n, 'pytanie', 'pytania', 'pytań') + '</button>' +
    (bad ? '<button class="btn sec wide" data-act="setrun" data-m="bad">Tylko te, które ostatnio były źle (' + bad + ')</button>' : '') +
    '<div class="set-modes"><span class="alen-lab">Rodzaj fiszek</span>' + modeBar() + '</div>' +
    '<label class="notes-clean set-shuf"><input type="checkbox" id="setshuf"' + (SETUI.shuf ? ' checked' : '') + '><span>Losowa kolejność pytań</span></label>' +
    '<p class="help">Każde pytanie pojawi się raz; na końcu zobaczysz wynik. Odpowiedzi liczą się też do powtórek z algorytmu.</p></section>';
  const stats = '<section class="panel set-stats"><h2 class="panel-title">Statystyki</h2><div class="set-tiles">' +
    [[runs.length, plural(runs.length, 'rozwiązanie', 'rozwiązania', 'rozwiązań')], [last ? pctOf(last.k, last.n) + '%' : '–', 'ostatni wynik'], [runs.length ? best + '%' : '–', 'najlepszy wynik'], [known + '/' + n, 'opanowane']]
      .map(([v, l]) => '<div class="set-tile"><b>' + v + '</b><small>' + l + '</small></div>').join('') + '</div>' +
    (runs.length ? '<div class="set-runs">' + runs.slice(-8).reverse().map(r => '<div class="set-run"><span>' + esc(r.at ? fmtShort(r.at) : '') + '</span><span class="set-bar sm"><i style="width:' + pctOf(r.k, r.n) + '%"></i></span><b>' + r.k + '/' + r.n + '</b></div>').join('') + '</div>'
      : '<p class="help">Wyniki pojawią się po pierwszym rozwiązaniu zestawu.</p>') + '</section>';
  const rate = it => it.st && it.st.n ? it.st.k / it.st.n - (lastOk(it) ? 0 : 0.5) : 0.75;
  const order = SETUI.sort === 'weak' ? list.slice().sort((a, b) => rate(a.it) - rate(b.it)) : list;
  const qs = '<div class="sec-head set-head"><h2>Pytania</h2><div class="set-sort" role="radiogroup" aria-label="Kolejność">' + [['order', 'Po kolei'], ['weak', 'Najsłabsze']].map(([v, l]) => '<button role="radio" aria-checked="' + (SETUI.sort === v) + '"' + (SETUI.sort === v ? ' class="on"' : '') + ' data-act="setsort" data-v="' + v + '">' + l + '</button>').join('') + '</div></div>' +
    '<div class="qlist">' + order.map(x => '<details class="qcard"><summary><span class="qn">' + (list.indexOf(x) + 1) + '</span><span class="qt"><span' + kzCls(x.it, '') + '>' + esc(x.it.q) + lvTag(x.it) + '</span></span>' + qBadge(x.it) + '</summary><div class="qa">' + esc(x.it.a) + quizSrcHtml(x.it) + trapHtml(x.it) + qStatLine(x.it) + '</div></details>').join('') + '</div>';
  return '<header class="top">' + backTo + '</header>' + head + name + start + stats + qs +
    '<div class="row-btns" style="margin-top:12px"><button class="btn sec sm" data-act="quizdocx">' + icon('download') + 'Word</button><button class="btn sec sm" data-act="quizanki">' + icon('download') + 'Anki</button><button class="btn ghost sm" data-act="setdel">Usuń zestaw</button></div>';
}
// the questions of a view: a set on its screen, otherwise the whole pool
const viewItems = arg => { const F = arg.set ? setFind(arg) : null; return F ? setItems(F.q, F.S).map(x => x.it) : quizTarget(arg).store.quiz.items; };
// FSRS without minute steps: a question comes back after days, like in Fiszkoteka
const STUDY = {on:false, show:false, again:[], cur:null, view:null, ans:null, set:null};   // again: questions answered „Do powtórki” in this sitting, asked once more at the end
const BOX_DAYS = [0, 1, 3, 7, 14, 30];     // the old fixed intervals: only when the FSRS file cannot be loaded (first use without internet)

/* ---------- spaced repetition: FSRS from ts-fsrs (Open Spaced Repetition, MIT), file in vendor/ts-fsrs ---------- */
let FSRS_LIB = null, FSRS_LOADING = null;
function loadFsrs(){
  if (FSRS_LIB) return Promise.resolve(FSRS_LIB);
  if (!FSRS_LOADING) FSRS_LOADING = new Promise((res, rej) => {
    const sc = document.createElement('script');
    sc.src = new URL('vendor/ts-fsrs/index.umd.js', location.href).href;
    sc.onload = () => { const F = globalThis.FSRS; if (F && typeof F.fsrs === 'function' && typeof F.createEmptyCard === 'function'){ FSRS_LIB = {F, s:F.fsrs({enable_fuzz:false, request_retention:0.9, learning_steps:[], relearning_steps:[]})}; res(FSRS_LIB); } else rej(new Error('fsrs')); };
    sc.onerror = () => rej(new Error('fsrs'));
    document.head.appendChild(sc);
  }).catch(e => { FSRS_LOADING = null; throw e; });
  return FSRS_LOADING;
}
// the card is kept on the question as plain numbers: due and last review in ms, the rest as FSRS has them
function toCard(it, now){
  const f = it.f;
  if (!f) return FSRS_LIB.F.createEmptyCard(now);
  const c = {due:new Date(f.due), stability:f.s, difficulty:f.d, scheduled_days:f.sd, reps:f.r, lapses:f.l, learning_steps:f.ls, state:f.st};
  if (f.lr) c.last_review = new Date(f.lr);
  return c;
}
function fromCard(c){
  const o = {due:+new Date(c.due), s:+c.stability || 0, d:+c.difficulty || 0, sd:Math.max(0, Math.round(+c.scheduled_days || 0)), r:c.reps | 0, l:c.lapses | 0, ls:c.learning_steps | 0, st:c.state | 0};
  if (c.last_review) o.lr = +new Date(c.last_review);
  return o;
}
const isKnown = it => it.f ? it.f.st === 2 && it.f.s >= 3 : (it.box || 0) >= 2;
// questions due now; ones that come back within 20 minutes (the short learning steps) count too, so a session does not stop halfway
function dueItems(items, cap, now){
  const eff = it => it.due ? capDue(it.due, cap) : 0;
  const rank = it => !it.due ? 1 : eff(it) <= now ? 0 : 2;      // due now, then new ones, then the ones just answered
  return items.filter(it => eff(it) <= now + 20 * 60000).sort((a, b) => rank(a) - rank(b) || eff(a) - eff(b));
}
function nextDueText(items, cap){
  const next = items.map(it => it.due ? capDue(it.due, cap) : 0).filter(Boolean).sort((a, b) => a - b)[0];
  if (!next) return '';
  const w = whenBack(next, Date.now(), 0).replace(/^wróci /, '').replace(/^zaraz jeszcze raz$/, 'za chwilę');
  return 'Następna powtórka: ' + w + '.';
}
// exams and tests from the calendar: no question waits until after the next one
const quizCourse = arg => arg.kind === 'course' ? arg.course : ((LECT.find(l => l.id === arg.id) || {}).course || '');
function nextExam(course){
  if (!course) return null;
  const t = todayYmd(), fc = fold(course);
  return allEvents().filter(e => e.date && e.date > t && evKind(e) !== 'other' && (fold(e.course || '') === fc || fold(e.text).includes(fc))).sort(evSort)[0] || null;
}
function quizCap(arg){
  const e = nextExam(quizCourse(arg)); if (!e) return 0;
  const day = new Date(e.date + 'T06:00:00').getTime(), soon = Date.now() + 3600000;
  return day - 86400000 > soon ? day - 86400000 : day > soon ? day : 0;     // the day before, else the morning of the exam
}
const capDue = (due, cap) => cap && due > cap ? cap : due;
const daysTo = ymdS => { const n = Math.round((evDate(ymdS) - evDate(todayYmd())) / 86400000); return n === 1 ? 'jutro' : 'za ' + n + ' dni'; };
// What happens to the question after each answer, said the way a person would say it.
function whenBack(due, now, cap){
  const n = +now, ms = due - n, min = Math.round(ms / 60000);
  if (cap && due >= cap) return 'wróci przed ' + (cap - n < 86400000 * 1.5 ? 'jutrzejszym ' : '') + 'zaliczeniem';
  if (min <= 2) return 'zaraz jeszcze raz';
  if (min < 60) return 'wróci za ' + min + ' min';
  const day = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); return +x; };
  const days = Math.round((day(due) - day(n)) / 86400000);
  if (days <= 0) return 'wróci jeszcze dziś';
  if (days === 1) return 'wróci jutro';
  if (days === 2) return 'wróci pojutrze';
  if (days < 7) return 'wróci za ' + days + ' dni';
  if (days < 11) return 'wróci za tydzień';
  if (days < 25) return 'wróci za ' + Math.round(days / 7) + ' tygodnie';
  if (days < 45) return 'wróci za miesiąc';
  const mo = Math.round(days / 30); return 'wróci za ' + mo + ' ' + plural(mo, 'miesiąc', 'miesiące', 'miesięcy');
}
// Two answers: back to the pile soon, or known (FSRS "Again" and "Good"). Under each, when the question comes back.
const GRADES = [[1, 'Do powtórki', 'sec fc-again'], [3, 'Potrafię', 'pri fc-know']];
function gradeButtons(it, qi, cap, round){
  const now = new Date(), card = FSRS_LIB ? toCard(it, now) : null;
  return GRADES.map(([g, lab, cls]) => {
    let when = '';
    if (round) when = g === 1 ? 'jeszcze raz na końcu' : 'na dziś wystarczy';
    else if (g === 1) when = VIEW.name === 'qset' ? 'wróci jutro' : 'na końcu nauki i jutro';
    else if (card) try { when = whenBack(capDue(dueAfter(+new Date(FSRS_LIB.s.next(card, now, g).card.due), g, now), cap), now, cap); } catch {}
    else when = 'wróci za kilka dni';
    return '<button class="btn fc-btn ' + cls + '" data-act="grade" data-g="' + g + '" data-q="' + qi + '"' + (round ? ' data-round="1"' : '') + '>' + lab + (when ? '<small>' + esc(when) + '</small>' : '') + '</button>';
  }).join('');
}
// A flashcard: the question on the front, tap to turn it over, the answer with its sources on the back.
function flashCard(meta, it, qi, cap, round){
  const up = STUDY.show;
  return '<div class="fc-wrap"><div class="mini-h">' + meta + '</div>' +
    '<div class="fc' + (up ? ' flipped' : '') + '" data-act="flip" role="button" tabindex="0" aria-pressed="' + up + '" aria-label="Karta – stuknij, żeby odwrócić">' +
      '<div class="fc-in">' +
        '<div class="fc-face fc-front" aria-hidden="' + up + '"><span class="fc-tag">Pytanie' + lvTag(it) + '</span><div class="fc-text' + kzCls(it, 'x') + '">' + esc(it.q) + '</div><span class="fc-hint">' + icon('redo') + 'Stuknij, żeby odwrócić</span></div>' +
        '<div class="fc-face fc-back" aria-hidden="' + !up + '"><span class="fc-tag">Odpowiedź' + lvTag(it) + '</span>' + ansHtml(it, true) + quizSrcHtml(it) + trapHtml(it) + '</div>' +
      '</div></div>' +
    '<div class="fc-grade' + (up ? ' on' : '') + '" data-q="' + qi + '"' + (round ? ' data-round="1"' : '') + '>' + gradeButtons(it, qi, cap, round) + '</div></div>';
}
async function flipCard(el){
  const up = !el.classList.contains('flipped'); haptic();
  el.classList.toggle('flipped', up); el.setAttribute('aria-pressed', up);
  el.querySelector('.fc-front').setAttribute('aria-hidden', up); el.querySelector('.fc-back').setAttribute('aria-hidden', !up);
  if (!up) return;
  STUDY.show = true;
  const g = el.parentNode.querySelector('.fc-grade');
  if (!FSRS_LIB){
    try { await loadFsrs(); } catch {}
    const round = !!g.dataset.round, a = round ? againNext(VIEW.name === 'review' ? null : VIEW.arg) : null;
    const c = !round && VIEW.name === 'review' ? reviewPool(0)[0] : null, T = c || a ? null : quizTarget(VIEW.arg);
    const it = a ? a.it : c ? c.it : T && T.store.quiz.items[+g.dataset.q], cap = a ? a.cap : c ? c.cap : quizCap(VIEW.arg);
    if (it && FSRS_LIB) g.innerHTML = gradeButtons(it, +g.dataset.q, cap, round);
  }
  g.classList.add('on');
}
// The card leaves before the next one comes: known – it lifts away with confetti; not yet – it wobbles and drops back
// into the pile, with a quiet grey note saying when it comes back. Without motion (system setting) it just changes.
let CARD_LEAVING = false, RENDER_STILL = false;     // still: next card only, the rest of the screen does not fade in again
async function cardExit(btn, g, o = {}){
  if (CARD_LEAVING) return false;
  haptic();
  const card = o.card || $('.fc') || $('.sx-card'), grade = o.grade || btn.closest('.fc-grade');
  if (!card || matchMedia('(prefers-reduced-motion: reduce)').matches) return true;
  CARD_LEAVING = true; if (grade) grade.style.pointerEvents = 'none';
  try {
    let a;
    if (g >= 3){
      confetti(btn);
      a = card.animate([{transform:'none', opacity:1}, {transform:'translateY(-14px) scale(1.02)', opacity:1, offset:.3}, {transform:'translateY(-90px) scale(.96)', opacity:0}], {duration:420, easing:'cubic-bezier(.4,0,.2,1)', fill:'forwards'});
    } else {
      backNote(card, o.note || (btn.dataset.round ? 'Jeszcze raz na końcu' : 'Wróci na końcu nauki'));
      a = card.animate([
        {transform:'none', opacity:1},
        {transform:'translateX(-7px) rotate(-1.2deg)', opacity:1, offset:.14},
        {transform:'translateX(6px) rotate(1deg)', opacity:1, offset:.28},
        {transform:'translateX(-3px) rotate(-.4deg)', opacity:1, offset:.4},
        {transform:'translate(-14px, 90px) rotate(-4deg) scale(.92)', opacity:0}
      ], {duration:560, easing:'cubic-bezier(.55,0,.75,.4)', fill:'forwards'});
    }
    if (grade) grade.animate([{opacity:1}, {opacity:0}], {duration:260, fill:'forwards'});
    await a.finished;
    await new Promise(r => setTimeout(r, 250));     // a short pause before the next question
  } catch {}
  CARD_LEAVING = false; RENDER_STILL = true;
  return true;
}
function backNote(from, text){
  const r = from.getBoundingClientRect(), n = document.createElement('div');
  n.className = 'back-note'; n.innerHTML = icon('redo') + '<span>' + esc(text) + '</span>';
  n.style.left = (r.left + r.width / 2) + 'px'; n.style.top = (r.top + r.height * .55) + 'px';
  document.body.appendChild(n);
  n.animate([
    {transform:'translate(-50%, -20%) scale(.92)', opacity:0},
    {transform:'translate(-50%, -50%) scale(1)', opacity:1, offset:.2},
    {transform:'translate(-50%, -60%) scale(1)', opacity:1, offset:.7},
    {transform:'translate(-50%, -110%) scale(.98)', opacity:0}
  ], {duration:1300, easing:'ease-out', fill:'forwards'});
  setTimeout(() => n.remove(), 1400);
}

/* ---------- kinds of flashcards: turn over, true or false, pick the answer, type it, match pairs ---------- */
// Every kind ends the same way: right counts like „Potrafię”, wrong like „Do powtórki” (tomorrow, and once more at
// the end of this sitting). The extra material (a short answer, wrong options, a true and a false sentence) is made
// by the model once per question, the first time a kind needs it, and kept with the question.
// the level of a question: three short bars, filled up to its level (questions from before v.57 have none)
const lvTag = it => it && it.lv >= 1 && it.lv <= 3 ? '<span class="lv-bars l' + it.lv + '" role="img" aria-label="Poziom: ' + LV_NAME[it.lv].toLowerCase() + '" title="' + LV_NAME[it.lv] + '"><i></i><i></i><i></i></span>' : '';
const trapHtml = it => it && it.b ? '<div class="q-trap"><b>' + icon('flag') + 'Pułapka</b><p>' + esc(it.b) + '</p></div>' : '';
const QFILTER = Object.create(null);                       // the level shown on a deck's screen, this session only
function lvFilter(q, flt){
  if (!q.items.some(it => it.lv)) return '';
  const cnt = k => q.items.filter(it => it.lv === k).length;
  return '<div class="lv-filter" role="tablist" aria-label="Poziom">' + [[0, 'Wszystkie', q.items.length], [1, 'Łatwe', cnt(1)], [2, 'Średnie', cnt(2)], [3, 'Trudne', cnt(3)]].map(([k, lab, n]) =>
    '<button role="tab" aria-selected="' + (k === flt) + '"' + (k === flt ? ' class="on"' : '') + ' data-act="qflt" data-v="' + k + '"' + (k && !n ? ' disabled' : '') + '>' + lab + ' <span>' + n + '</span></button>').join('') + '</div>';
}
const MODES = [['flip', 'Fiszka', 'Fiszka do odwrócenia'], ['tf', 'Prawda?', 'Prawda czy fałsz'], ['mc', 'Wybór', 'Wybierz odpowiedź'], ['type', 'Wpisz', 'Wpisz odpowiedź'], ['match', 'Pary', 'Połącz w pary'], ['mix', 'Mieszane', 'Mieszane rodzaje']];
const studyMode = () => MODES.some(m => m[0] === CFG.studyMode) ? CFG.studyMode : 'flip';
const refKey = r => qKey(r.arg) + ':' + r.qi;
// "Mieszane": each card draws its kind once (a new render keeps it). Not pairs; typing only for short answers;
// a case only as a flashcard, a choice or true/false; a question without the material for other kinds is a flashcard.
function mixKind(r){
  const key = refKey(r);
  if (STUDY.mix && STUDY.mix.key === key) return STUDY.mix.m;
  const it = r.it; let pool = ['flip', 'tf', 'mc', 'type'];
  if (!hasX(it)) pool = ['flip'];
  else { if (words(it.x.k) > 4 || it.ty === 'kaz') pool = pool.filter(k => k !== 'type'); }
  const m = pool[Math.floor(Math.random() * pool.length)];
  STUDY.mix = {key, m}; return m;
}
// the kind of the card on screen (in "Mieszane" the drawn one)
const curKind = () => { const m = studyMode(); return m === 'mix' && STUDY.mix ? STUDY.mix.m : m; };
const hasX = it => !!(it && it.x && it.x.k && Array.isArray(it.x.w) && it.x.w.length >= 2 && it.x.t && it.x.f);
const EXTRA = {busy:false, fail:''};
const SYS_QUIZ_PLUS = `Dostajesz pytania z odpowiedziami do nauki przed egzaminem z prawa. Dla każdego przygotuj materiał do innych rodzajów ćwiczeń:
- "k": najkrótsza poprawna odpowiedź, 1–6 słów, wynikająca wprost z odpowiedzi (pojęcie, nazwa, przesłanka, skutek);
- "w": trzy błędne odpowiedzi tej samej długości i tego samego rodzaju co "k", z tej samej dziedziny, wiarygodne, ale na pewno nieprawdziwe w świetle odpowiedzi; bez żartów i bez „żadne z powyższych”;
- "t": jedno zdanie twierdzące, prawdziwe, oddające sedno odpowiedzi (bez słów „pytanie” i „odpowiedź”);
- "f": to samo zdanie z jedną istotną zmianą, przez którą jest fałszywe (inny termin, inna przesłanka, inny skutek albo podmiot); nie dodawaj samego „nie”.
Poziom pytania (podany przy pytaniu) zmienia trudność ćwiczeń:
- łatwe: błędne odpowiedzi wyraźnie inne niż dobra; w zdaniu fałszywym zmień kluczowe pojęcie; "k" 1–3 słowa;
- średnie: błędne odpowiedzi tego samego rodzaju i długości co dobra, różnią się jednym elementem; w zdaniu fałszywym zmień jedną przesłankę albo skutek; "k" do 6 słów;
- trudne: "k" to samo rozstrzygnięcie, do 6 słów (np. „tak, skutecznie”); błędne odpowiedzi to inne rozstrzygnięcia albo to samo rozstrzygnięcie ze złą podstawą, a jedna z nich jest skrótem podanej pułapki; w zdaniu fałszywym zmień jeden subtelny element (wyjątek, podmiot, termin albo od kiedy biegnie) albo błędnie zastosuj przepis do faktów z pytania.
Korzystaj tylko z podanych odpowiedzi. Pisz po polsku. Zwróć wyłącznie JSON: {"items":[{"i":1,"k":"…","w":["…","…","…"],"t":"…","f":"…"}]}.`;
async function ensureExtras(refs){
  const need = [], seen = new Set();
  for (const r of refs){ if (r.it && !hasX(r.it) && !seen.has(r.it)){ seen.add(r.it); need.push(r); } if (need.length >= 20) break; }
  if (!need.length || EXTRA.busy) return false;
  EXTRA.busy = true; EXTRA.fail = '';
  try {
    const out = await chat(SYS_QUIZ_PLUS, need.map((r, i) => (i + 1) + '. Poziom: ' + LV_NAME[r.it.lv || 2].toLowerCase() + '\nPytanie: ' + r.it.q + '\nOdpowiedź: ' + r.it.a + (r.it.b ? '\nPułapka: ' + r.it.b : '')).join('\n\n'));
    const got = parseLoose(out).items || [];
    const clean = (t, n) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, n);
    const targets = new Map();
    for (const g of Array.isArray(got) ? got : []){
      const r = need[(parseInt(g && g.i, 10) || 0) - 1]; if (!r) continue;
      const k = clean(g.k, 80), t = clean(g.t, 300), f = clean(g.f, 300);
      const w = (Array.isArray(g.w) ? g.w : []).map(x => clean(x, 80)).filter(x => x && fold(x) !== fold(k)).slice(0, 3);
      if (!k || w.length < 2 || !t || !f || fold(t) === fold(f)) continue;
      r.it.x = {k, w, t, f};
      const T = quizTarget(r.arg); if (T) targets.set(qKey(r.arg), T);
    }
    for (const T of targets.values()) await T.save();
    if (!need.some(r => hasX(r.it))) EXTRA.fail = 'Model nie przygotował pytań do tego trybu.';
  } catch (e){ EXTRA.fail = e instanceof SyntaxError ? 'Odpowiedź modelu była nieczytelna.' : (e.message || 'Błąd'); }
  EXTRA.busy = false;
  return true;
}
function lev(a, b){
  if (a === b) return 0; if (!a.length) return b.length; if (!b.length) return a.length;
  let prev = Array.from({length:b.length + 1}, (_, j) => j);
  for (let i = 1; i <= a.length; i++){
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}
// typed answer: the short answer itself, with a typo or two, or all its key words (inflected forms count)
function typedOk(typed, it){
  const n = t => fold(t).replace(/[^a-z0-9]+/g, ' ').trim();
  const u = n(typed), k = n(it.x ? it.x.k : ''); if (!u || !k) return false;
  if (u === k) return true;
  const L = Math.max(u.length, k.length);
  if (L >= 4 && lev(u, k) <= Math.floor(L * .2)) return true;
  const stem = w => w.slice(0, Math.max(4, Math.min(6, w.length - 2))), kw = k.split(' ').filter(w => w.length > 3);
  const uw = u.split(' ').map(w => w.slice(0, 6));
  return kw.length > 0 && kw.every(w => uw.some(x => x.startsWith(stem(w)) || stem(x) === stem(w)));
}
// each card shown gets its own draw: a true or a false sentence, the order of the options
function viewFor(r){
  const key = refKey(r);
  if (!STUDY.view || STUDY.view.key !== key){
    const o = Array.from({length:1 + (r.it.x ? r.it.x.w.length : 0)}, (_, i) => i);
    for (let i = o.length - 1; i > 0; i--){ const j = Math.floor(Math.random() * (i + 1)); [o[i], o[j]] = [o[j], o[i]]; }
    STUDY.view = {key, tf:Math.random() < .5, order:o}; STUDY.ans = null;
  }
  return STUDY.view;
}
const MODE_DESC = {flip:'Odwróć kartę i oceń się sam', tf:'Zdanie prawdziwe albo z jedną pułapką', mc:'Jedna z czterech krótkich odpowiedzi', type:'Pojęcie albo nazwa, literówki wybaczone', match:'Do pięciu pytań naraz', mix:'Każda karta losuje rodzaj'};
const MODE_IC = {flip:'redo', tf:'check', mc:'list', type:'edit', match:'link', mix:'shuffle'};
// how much of the answer a card shows: the short answer (the rest on a tap), the full one, or the full one with its source
const ANS_LEN = [['short', 'Krótka'], ['full', 'Pełna'], ['src', 'Z podstawą']];
const ansLen = () => ANS_LEN.some(x => x[0] === CFG.ansLen) ? CFG.ansLen : 'full';
const firstSentence = t => (String(t).match(/^[\s\S]*?[.!?](\s|$)/) || [t])[0].trim();
function shortAns(it){ return it.x && it.x.k ? it.x.k : it.lv === 3 ? firstSentence(it.a) : ''; }
function srcExcerpt(it){
  const r = quizRefs(it)[0]; if (!r || !r.r.x) return '';
  const t = String(r.r.x).replace(/\s+/g, ' ').trim();
  return '<div class="a-src"><span class="a-src-lab">' + esc(r.r.label || r.r.name) + '</span>' + esc(t.length > 300 ? t.slice(0, 300).replace(/\s+\S*$/, '') + '…' : t) + '</div>';
}
// the answer of a card in the chosen length; big = the flashcard's back (larger type)
function ansHtml(it, big, withK){
  const L = ansLen(), k = shortAns(it), cls = big ? 'fc-text' : 'a-text';
  if (L === 'short' && k && fold(k) !== fold(it.a))
    return '<div class="' + cls + ' a-short">' + esc(k) + '</div><button class="btn sec sm a-more" data-act="afull">' + icon('next') + '<span>Pokaż pełną odpowiedź</span></button><div class="a-full ' + (big ? 'a-full-big' : '') + '" hidden>' + esc(it.a) + '</div>';
  const head = withK && it.x && it.x.k ? '<b>' + esc(it.x.k) + '</b>' : '';
  return head + (big ? '<div class="fc-text">' + esc(it.a) + '</div>' : '<p>' + esc(it.a) + '</p>') + (L === 'src' ? srcExcerpt(it) : '');
}
// the same choice before learning, on the flashcards screen: tiles with a line of description
function modePanel(){
  const m = studyMode(), al = ansLen();
  return '<section class="panel modes" aria-label="Rodzaj fiszek"><h2 class="panel-title">Rodzaj fiszek</h2><div class="mode-tiles" role="radiogroup">' +
    MODES.map(([k, lab, full]) => '<button class="mode-tile' + (k === m ? ' on' : '') + '" role="radio" aria-checked="' + (k === m) + '" data-act="smode" data-m="' + k + '">' +
      '<span class="mt-ic">' + icon(ICONS[MODE_IC[k]] ? MODE_IC[k] : 'cap') + '</span><span class="mt-txt"><b>' + esc(full) + '</b><small>' + esc(MODE_DESC[k]) + '</small></span></button>').join('') + '</div>' +
    '<div class="alen"><span class="alen-lab">Odpowiedź na karcie</span><div class="alen-seg" role="radiogroup" aria-label="Odpowiedź na karcie">' + ANS_LEN.map(([k, lab]) => '<button role="radio" aria-checked="' + (k === al) + '"' + (k === al ? ' class="on"' : '') + ' data-act="alen" data-v="' + k + '">' + lab + '</button>').join('') + '</div></div></section>';
}
function modeBar(){
  const m = studyMode();
  return '<div class="mode-seg" role="tablist" aria-label="Rodzaj fiszek">' + MODES.map(([k, lab, full]) => '<button role="tab" aria-selected="' + (k === m) + '" aria-label="' + full + '" title="' + full + '" class="' + (k === m ? 'on' : '') + (k === 'mix' ? ' ms-ic' : '') + '" data-act="smode" data-m="' + k + '">' + (k === 'mix' ? icon('shuffle') : lab) + '</button>').join('') + '</div>';      // "Mieszane" as an icon: six fit on a phone
}
// the card for the chosen kind; refs = what is up next ({arg, qi, it, cap}), the first one is shown, pairs take five
function studyCard(meta, refs, round){
  const r = refs[0]; let m = studyMode();
  STUDY.cur = r ? {arg:r.arg, qi:r.qi, round:!!round} : null;
  if (m === 'mix'){
    m = r ? mixKind(r) : 'flip';
    if (r && !EXTRA.busy && !EXTRA.fail && refs.slice(0, 20).some(x => !hasX(x.it))) ensureExtras(refs.slice(0, 20));     // the next cards get the other kinds
  }
  const pairable = x => !(x.it.ty === 'kaz' || x.it.q.length > 140);   // a case is too long to pair: shown as "Wybór"
  if (m === 'match'){ const pr = refs.filter(pairable); if (pr.length < 2 || !pairable(r)) m = 'mc'; else refs = pr; }
  if (m !== 'flip'){
    const want = m === 'match' ? refs.slice(0, 5) : [r];
    if (want.some(x => !hasX(x.it))){
      if (!EXTRA.fail){
        if (!EXTRA.busy) ensureExtras(refs.slice(0, 20)).then(() => { if (VIEW.name === 'quiz' || VIEW.name === 'review' || VIEW.name === 'qset'){ RENDER_STILL = true; render(); } });
        return modeBar() + '<div class="fc-wrap"><div class="mini-h">' + meta + '</div><div class="sx-card sx-load" role="status"><span class="sx-spin" aria-hidden="true"></span>Przygotowuję pytania do tego trybu…<small>Za pierwszym razem dla 20 najbliższych pytań; potem od razu.</small></div></div>';
      }
      if (!want.some(x => hasX(x.it))) return modeBar() + '<p class="help sx-fail">Tego trybu nie da się teraz przygotować (' + esc(EXTRA.fail) + '). <button class="linkish" data-act="sretry">Spróbuj jeszcze raz</button></p>' + flashCard(meta, r.it, r.qi, r.cap, round);
    }
    if (m === 'match') return modeBar() + matchCard(meta, refs.slice(0, 5).filter(x => hasX(x.it)), round);
    return modeBar() + answerCard(meta, r, round, m);
  }
  return modeBar() + flashCard(meta, r.it, r.qi, r.cap, round);
}
function answerCard(meta, r, round, m){
  const it = r.it, x = it.x, v = viewFor(r), A = STUDY.ans && STUDY.ans.key === v.key ? STUDY.ans : null;
  const opt = (lab, cls, act) => act ? '<button class="btn sec sx-opt" ' + act + '>' + esc(lab) + '</button>' : '<div class="sx-opt' + (cls ? ' ' + cls : '') + '">' + esc(lab) + '</div>';
  let body;
  if (m === 'tf'){
    body = '<span class="fc-tag">Prawda czy fałsz?' + lvTag(it) + '</span><div class="sx-q">' + esc(v.tf ? x.t : x.f) + '</div><div class="sx-two">' +
      (A ? opt('Prawda', v.tf ? 'ok' : A.pick === '1' ? 'bad' : '') + opt('Fałsz', !v.tf ? 'ok' : A.pick === '0' ? 'bad' : '')
         : opt('Prawda', '', 'data-act="sans" data-v="1"') + opt('Fałsz', '', 'data-act="sans" data-v="0"')) + '</div>';
  } else if (m === 'mc'){
    const labs = v.order.map(i => i === 0 ? x.k : x.w[i - 1]);
    body = '<span class="fc-tag">Wybierz odpowiedź' + lvTag(it) + '</span><div class="sx-q' + kzCls(it, 'x') + '">' + esc(it.q) + '</div><div class="sx-list">' +
      labs.map((lab, j) => A ? opt(lab, v.order[j] === 0 ? 'ok' : A.pick === String(j) ? 'bad' : 'dim') : opt(lab, '', 'data-act="sans" data-v="' + j + '"')).join('') + '</div>';
  } else {
    body = '<span class="fc-tag">Wpisz odpowiedź' + lvTag(it) + '</span><div class="sx-q' + kzCls(it, 'x') + '">' + esc(it.q) + '</div>' +
      (A ? '<div class="sx-typed ' + (A.ok ? 'ok' : 'bad') + '">' + esc(A.typed || '—') + '</div>'
         : '<div class="sx-type"><input id="sxin" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done" placeholder="' + (it.lv === 3 ? 'Krótko: rozstrzygnięcie, np. „tak, skutecznie”' : 'Krótko: pojęcie, nazwa, przesłanka') + '" aria-label="Twoja odpowiedź"><button class="btn pri" data-act="sans" data-v="type">Sprawdź</button></div>' +
           '<button class="linkish sx-dunno" data-act="sans" data-v="dunno">Nie wiem – pokaż odpowiedź</button>');
  }
  if (A){
    body += '<div class="sx-res ' + (A.ok ? 'ok' : 'bad') + '">' + icon(A.ok ? 'check' : 'x') + (A.ok ? 'Dobrze' : m === 'tf' ? 'Nie – to zdanie jest ' + (v.tf ? 'prawdziwe' : 'fałszywe') : 'Źle') + '</div>' +
      '<div class="sx-ans">' + ansHtml(it, false, m !== 'tf') + quizSrcHtml(it) + trapHtml(it) + '</div>' +
      (m === 'type' && A.pick !== 'dunno' ? '<button class="btn sec sx-over" data-act="sover">' + (A.ok ? icon('redo') + 'Jednak źle – wlicz do powtórki' : icon('check') + 'Miałem rację – zalicz') + '</button>' : '') +
      '<button class="btn pri wide sx-next" data-act="snext" data-g="' + (A.ok ? 3 : 1) + '"' + (round ? ' data-round="1"' : '') + '>Dalej</button>';
  }
  return '<div class="fc-wrap"><div class="mini-h">' + meta + '</div><div class="sx-card' + (A ? (A.ok ? ' is-ok' : ' is-bad') : '') + '">' + body + '</div></div>';
}
function curRef(){
  const c = STUDY.cur; if (!c) return null;
  const T = quizTarget(c.arg), it = T && T.store.quiz && T.store.quiz.items[c.qi];
  return it ? {arg:c.arg, qi:c.qi, it, cap:quizCap(c.arg), round:c.round} : null;
}
function studyAnswer(v){
  const r = curRef(); if (!r || !hasX(r.it)) return;
  const vw = viewFor(r), m = curKind(); let ok, typed = '';
  if (m === 'tf') ok = (v === '1') === vw.tf;
  else if (m === 'mc') ok = vw.order[+v] === 0;
  else if (v === 'dunno') ok = false;
  else { typed = ($('#sxin') || {}).value || ''; if (!typed.trim()){ const i = $('#sxin'); if (i) i.focus(); return; } ok = typedOk(typed, r.it); }
  STUDY.ans = {key:vw.key, ok, pick:v, typed};
  haptic(); RENDER_STILL = true; render();
  const n = $('.sx-next'); if (n) n.scrollIntoView({block:'nearest', behavior:'smooth'});
}
async function studyNext(b){
  const g = +b.dataset.g, r = curRef(); if (!r) return;
  if (!await cardExit(b, g)) return;
  const m = curKind(), over = !!(STUDY.ans && STUDY.ans.over);
  STUDY.ans = null; STUDY.view = null;
  if (over){ const A = achData(); A.ev.over = (A.ev.over || 0) + 1; }
  if (b.dataset.round){ againAnswer(g); achAnswer(m, 1, null); return; }
  if (g === 1 && !STUDY.again.some(y => sameArg(y.arg, r.arg) && y.qi === r.qi)) STUDY.again.push({arg:r.arg, qi:r.qi});
  gradeCard(r.arg, r.qi, g);
  achAnswer(m, 1, r.arg);
}
// pairs: up to five questions, their short answers shuffled; tap one of each. A wrong try marks that question.
function matchCard(meta, refs, round){
  const key = refs.map(refKey).join('|');
  if (!STUDY.set || STUDY.set.key !== key){
    const right = refs.map((_, i) => i); for (let i = right.length - 1; i > 0; i--){ const j = Math.floor(Math.random() * (i + 1)); [right[i], right[j]] = [right[j], right[i]]; }
    STUDY.set = {key, refs:refs.map(r => ({arg:r.arg, qi:r.qi})), right, done:[], miss:[], selQ:null, selA:null, round:!!round};
  }
  const S = STUDY.set, all = S.done.length === refs.length;
  const head = '<span class="fc-tag">Połącz pytanie z odpowiedzią</span>';
  if (all){
    const good = refs.length - S.miss.length;
    return '<div class="fc-wrap"><div class="mini-h">' + meta + '</div><div class="sx-card ' + (S.miss.length ? 'is-bad' : 'is-ok') + '">' + head +
      '<div class="sx-res ' + (S.miss.length ? 'bad' : 'ok') + '">' + icon(S.miss.length ? 'x' : 'check') + 'Od razu dobrze: ' + good + ' z ' + refs.length + '</div>' +
      '<div class="mx-sum">' + refs.map((r, i) => '<div class="mx-row' + (S.miss.includes(i) ? ' bad' : '') + '"><span>' + esc(r.it.q) + '</span><b>' + esc(r.it.x.k) + '</b></div>').join('') + '</div>' +
      (S.miss.length ? '<p class="help">' + (round ? 'Pomylone zostają w rundzie na koniec.' : 'Pomylone wrócą na końcu nauki i jutro.') + '</p>' : '') +
      '<button class="btn pri wide sx-next" data-act="mnext" data-g="' + (S.miss.length ? 1 : 3) + '"' + (round ? ' data-round="1"' : '') + '>Dalej</button></div></div>';
  }
  return '<div class="fc-wrap"><div class="mini-h">' + meta + '</div><div class="sx-card sx-match">' + head + '<div class="mx">' +
    '<div class="mx-col">' + refs.map((r, i) => '<button class="mx-q' + (S.done.includes(i) ? ' ok' : '') + (S.selQ === i ? ' sel' : '') + '" data-act="mq" data-i="' + i + '"' + (S.done.includes(i) ? ' aria-disabled="true"' : '') + '>' + esc(r.it.q) + '</button>').join('') + '</div>' +
    '<div class="mx-col">' + S.right.map(i => '<button class="mx-a' + (S.done.includes(i) ? ' ok' : '') + (S.selA === i ? ' sel' : '') + '" data-act="ma" data-i="' + i + '"' + (S.done.includes(i) ? ' aria-disabled="true"' : '') + '>' + esc(refs[i].it.x.k) + '</button>').join('') + '</div>' +
    '</div></div></div>';
}
function matchTap(side, i, b){
  const S = STUDY.set; if (!S || S.done.includes(i)) return;
  if (side === 'q') S.selQ = S.selQ === i ? null : i; else S.selA = S.selA === i ? null : i;
  document.querySelectorAll('.mx-q').forEach(e => e.classList.toggle('sel', +e.dataset.i === S.selQ));
  document.querySelectorAll('.mx-a').forEach(e => e.classList.toggle('sel', +e.dataset.i === S.selA));
  if (S.selQ == null || S.selA == null) return;
  const q = S.selQ, a = S.selA; S.selQ = S.selA = null;
  const qe = document.querySelector('.mx-q[data-i="' + q + '"]'), ae = document.querySelector('.mx-a[data-i="' + a + '"]');
  if (q === a){
    S.done.push(q); haptic();
    [qe, ae].forEach(e => { if (e){ e.classList.remove('sel'); e.classList.add('ok'); e.setAttribute('aria-disabled', 'true'); if (!calm()) e.animate([{transform:'scale(1)'}, {transform:'scale(1.04)', offset:.4}, {transform:'scale(1)'}], {duration:320, easing:'ease-out'}); } });
    if (S.done.length === S.refs.length) setTimeout(() => { RENDER_STILL = true; render(); }, 380);
  } else {
    if (!S.miss.includes(q)) S.miss.push(q);
    [qe, ae].forEach(e => { if (e){ e.classList.remove('sel'); e.classList.add('bad'); if (!calm()) e.animate([{transform:'translateX(0)'}, {transform:'translateX(-6px)'}, {transform:'translateX(5px)'}, {transform:'translateX(-3px)'}, {transform:'translateX(0)'}], {duration:360, easing:'ease-out'}); setTimeout(() => e.classList.remove('bad'), 600); } });
  }
}
async function matchNext(b){
  const S = STUDY.set; if (!S) return;
  if (!await cardExit(b, +b.dataset.g)) return;
  STUDY.set = null;
  if (S.refs.length === 5 && !S.miss.length){ const A = achData(); A.ev.pp5 = (A.ev.pp5 || 0) + 1; }
  if (S.round){
    const keep = [];
    S.refs.forEach((r, i) => { const at = STUDY.again.findIndex(x => sameArg(x.arg, r.arg) && x.qi === r.qi); if (at >= 0){ const x = STUDY.again.splice(at, 1)[0]; if (S.miss.includes(i)) keep.push(x); } });
    STUDY.again.push(...keep); render(); achAnswer('match', S.refs.length, null); return;
  }
  const saved = new Map();
  S.refs.forEach((r, i) => {
    const g = S.miss.includes(i) ? 1 : 3, T = gradeCard(r.arg, r.qi, g, true);
    if (T) saved.set(qKey(r.arg), T);
    if (g === 1 && !STUDY.again.some(y => sameArg(y.arg, r.arg) && y.qi === r.qi)) STUDY.again.push({arg:r.arg, qi:r.qi});
  });
  for (const T of saved.values()) await T.save();
  render();
  achAnswer('match', S.refs.length, S.refs[0] && S.refs[0].arg);
}
// A burst of confetti shot upwards from a button.
function confetti(from){
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const r = from.getBoundingClientRect(), x0 = r.left + r.width / 2, y0 = r.top + r.height / 3;
  const box = document.createElement('div'); box.className = 'confetti'; document.body.appendChild(box);
  const colors = ['#f2c14e', '#e76f51', '#2a9d8f', '#4d7cfe', '#c86bfa', '#f28ab2', '#7cc36a'];
  for (let i = 0; i < 110; i++){
    const p = document.createElement('i'), w = 7 + Math.random() * 6;
    p.style.cssText = 'left:' + x0 + 'px;top:' + y0 + 'px;width:' + w + 'px;height:' + (w * (Math.random() < .5 ? 1.7 : 1)) + 'px;background:' + colors[i % colors.length] + (Math.random() < .3 ? ';border-radius:50%' : '');
    box.appendChild(p);
    // up fast and slowing down, a short float at the top, then drifting down while fading
    const ang = (-90 + (Math.random() - .5) * 100) * Math.PI / 180, v = Math.min(y0 - 40, 360 + Math.random() * 420) * (0.75 + Math.random() * .25);
    const dx = Math.cos(ang) * v * 1.3, dy = Math.sin(ang) * v, rot = (Math.random() - .5) * 1600, t = 1700 + Math.random() * 900;
    const fall = 260 + Math.random() * 300, sway = (Math.random() - .5) * 120;
    const at = (x, y, r) => 'translate(calc(-50% + ' + x + 'px), calc(-50% + ' + y + 'px)) rotate(' + r + 'deg)';
    p.animate([
      {transform:at(0, 0, 0), opacity:1, easing:'cubic-bezier(.1,.75,.3,1)'},
      {transform:at(dx, dy, rot * .4), opacity:1, offset:.38, easing:'cubic-bezier(.45,0,.75,.6)'},
      {transform:at(dx + sway, dy + fall, rot), opacity:0}
    ], {duration:t, fill:'forwards'});
  }
  setTimeout(() => box.remove(), 2800);
}
// Questions come back on a day, from the early morning, not at the hour they were answered.
// Not known: tomorrow (it is also asked once more at the end of this sitting). Known: the day FSRS picks.
const dayStart = t => { const d = new Date(t); d.setHours(4, 0, 0, 0); return +d; };
function dueAfter(due, g, now){
  const tomorrow = dayStart(+now + 86400000);
  return g === 1 ? tomorrow : Math.max(dayStart(due), tomorrow);
}
function gradeCard(arg, qi, g, quiet){
  const T = quizTarget(arg), it = T.store.quiz.items[qi]; if (!it || !(g >= 1 && g <= 4)) return;
  const now = new Date();
  if (FSRS_LIB){
    it.f = fromCard(FSRS_LIB.s.next(toCard(it, now), now, g).card);
    it.due = capDue(dueAfter(it.f.due, g, now), quizCap(arg)); delete it.box;
  } else {
    const ok = g >= 3;
    it.box = ok ? Math.min(5, (it.box || 0) + 1) : 0;
    it.due = capDue(dueAfter(+now + BOX_DAYS[Math.max(1, it.box)] * 86400000, ok ? 3 : 1, now), quizCap(arg));
  }
  runAnswer(arg, T, it, g >= 3);
  if (quiet) return T;
  T.save(); STUDY.show = false; render();
}
const sameArg = (a, b) => a && b && a.kind === b.kind && (a.id || '') === (b.id || '') && (a.course || '') === (b.course || '');
// the reinforcement round: questions marked „Do powtórki” in this sitting, once the due ones are done
function againNext(arg){
  const i = STUDY.again.findIndex(x => !arg || sameArg(x.arg, arg));
  if (i < 0) return null;
  const x = STUDY.again[i], T = quizTarget(x.arg), it = T && T.store.quiz && T.store.quiz.items[x.qi];
  if (!it){ STUDY.again.splice(i, 1); return againNext(arg); }
  return {...x, it, cap:quizCap(x.arg), T};
}
function againAnswer(g){
  const x = STUDY.again.shift(); if (!x) return;
  if (g === 1) STUDY.again.push(x);           // still not: once more at the end
  STUDY.show = false; render();
}

/* ---------- one review session for everything: questions due today from every lecture and subject ---------- */
const REVIEW = {cur:null};
// ahead = minutes to look ahead (the short learning steps stay in the session); 0 counts only what is due now
function reviewPool(ahead){
  const now = Date.now(), out = [];
  const take = (arg, q, title, sub) => {
    if (!quizCount(q)) return; const cap = quizCap(arg);
    q.items.forEach((it, qi) => { const eff = it.due ? capDue(it.due, cap) : 0; if (eff <= now + (ahead || 0) * 60000) out.push({arg, qi, it, cap, eff, title, sub, rank:!it.due ? 1 : eff <= now ? 0 : 2}); });
  };
  for (const L of LECT) if (!isTalk(L)) take({kind:'lecture', id:L.id}, L.quiz, L.topic || L.course, L.topic ? L.course : fmtDate(L.startedAt));
  for (const c of Object.keys(CFG.courses)) take({kind:'course', course:c}, CFG.courses[c].quiz, c, 'Powtórka z przedmiotu');
  return out.sort((a, b) => a.rank - b.rank || a.eff - b.eff);
}
function vReview(){
  const pool = reviewPool(20), c = pool[0];
  const head = '<header class="top"><button class="back" data-act="home">' + icon('back') + 'Zakończ</button></header>';
  const ag = c ? null : againNext(null);
  if (ag){ REVIEW.cur = null; const n = STUDY.again.length;
    const rr = STUDY.again.map(x => { const T = quizTarget(x.arg), it = T && T.store.quiz && T.store.quiz.items[x.qi]; return it ? {arg:x.arg, qi:x.qi, it, cap:quizCap(x.arg)} : null; }).filter(Boolean);
    return head + '<div class="eyebrow">' + esc(ag.T.sub) + '</div><h1 class="page-title" style="margin-top:4px">' + esc(ag.T.title) + '</h1>' + studyCard('Runda na koniec: jeszcze ' + n + ' ' + plural(n, 'pytanie', 'pytania', 'pytań') + ' do utrwalenia', rr, true); }
  if (!c){ REVIEW.cur = null; return head + '<h1 class="page-title">Powtórka</h1><section class="panel notice"><h2 class="panel-title">Na dziś wszystko powtórzone</h2><p>Kolejne pytania wrócą, gdy przyjdzie ich termin. Liczbę pytań na dany dzień zobaczysz na ekranie głównym.</p><div class="row-btns"><button class="btn pri" data-act="home">Wróć</button></div></section>'; }
  REVIEW.cur = {arg:c.arg, qi:c.qi};
  const ex = nextExam(quizCourse(c.arg));
  return head + '<div class="eyebrow">' + esc(c.sub) + '</div><h1 class="page-title" style="margin-top:4px">' + esc(c.title) + '</h1>' +
    studyCard('Zostało na dziś: ' + pool.length + (ex ? ' · ' + esc(ex.text) + ' ' + daysTo(ex.date) : ''), pool.map(p => ({arg:p.arg, qi:p.qi, it:p.it, cap:p.cap})));
}

/* ---------- achievements: a streak of days (like Duolingo) and badges with levels, some hidden (like Steam) ---------- */
// Everything that can be counted from the archive is counted from it (lectures, FSRS state of the questions, materials),
// so badges earned before this version unlock on the first start. Only what leaves no trace is logged in CFG.ach:
// answers per day, answers per kind of flashcard and a few one-off moments. The dates of unlocking are kept, so a
// level once reached stays even after a lecture is deleted.
const ACH_DAY = {answers:10, recSec:600};      // a day counts: 10 answers, or every due question done, or a recorded lecture of 10+ min
const ACH_TIERS = ['Brąz', 'Srebro', 'Złoto'];          // three levels; past gold the screen counts how far over the limit
const ACH = [
  {id:'seria', name:'Systematyczny', ic:'flame', t:[3, 7, 30], v:s => s.best, goal:n => n + ' ' + plural(n, 'dzień', 'dni', 'dni') + ' nauki z rzędu',
    desc:'Ucz się dzień po dniu. Dzień liczy się po 10 fiszkach, po zrobieniu wszystkich fiszek na dziś albo po nagraniu wykładu (10+ min). Raz w tygodniu jeden opuszczony dzień nie przerywa serii. Liczy się najdłuższa seria, jaką udało Ci się zrobić.'},
  {id:'sluchacz', name:'Słuchacz', ic:'mic', t:[5, 25, 75], v:s => s.lectures, goal:n => n + ' ' + plural(n, 'nagrany wykład', 'nagrane wykłady', 'nagranych wykładów'),
    desc:'Nagrywaj wykłady w aplikacji. Liczą się nagrania dłuższe niż 5 minut, bez trybu „Rozmowa”.'},
  {id:'godziny', name:'Godziny w ławce', ic:'clock', t:[10, 50, 150], v:s => s.hours, goal:n => n + ' ' + plural(n, 'godzina', 'godziny', 'godzin') + ' nagrań',
    desc:'Łączny czas nagranych wykładów, w pełnych godzinach.'},
  {id:'opracowane', name:'Opracowane', ic:'book', t:[10, 50, 200], v:s => s.topics, goal:n => n + ' ' + plural(n, 'temat', 'tematy', 'tematów') + ' „Do nauki”',
    desc:'Tematy gotowe w „Opracuj do nauki”, czyli notatki z wykładu połączone z podręcznikiem, ustawą i prezentacją.'},
  {id:'pamiec', name:'Pamięć słonia', ic:'brain', t:[25, 100, 400], v:s => s.known, goal:n => n + ' ' + plural(n, 'fiszka opanowana', 'fiszki opanowane', 'fiszek opanowanych') + ' na 3+ tygodnie',
    desc:'Fiszki, które umiesz tak dobrze, że kolejna powtórka wypada za 3 tygodnie albo później. Szybkie klikanie nic tu nie da – liczy się to, co naprawdę zapamiętane.'},
  {id:'przepisy', name:'Kodeks w głowie', ic:'scale', t:[10, 50, 150], v:s => s.lawKnown, goal:n => n + ' ' + plural(n, 'fiszka z przepisów opanowana', 'fiszki z przepisów opanowane', 'fiszek z przepisów opanowanych'),
    desc:'Fiszki oparte na przepisach – ze źródłem w ustawie – które umiesz tak dobrze, że kolejna powtórka wypada za 3 tygodnie albo później.'},
  {id:'wszech', name:'Wszechstronny', ic:'layers', t:[5, 25, 100], v:s => s.modes, goal:n => 'każdy z 5 rodzajów fiszek po ' + n + ' ' + plural(n, 'raz', 'razy', 'razy'),
    desc:'Ucz się wszystkimi rodzajami fiszek: Fiszka, Prawda?, Wybór, Wpisz i Pary. Liczy się ten rodzaj, którego używasz najrzadziej.'}
];
const ACH_HIDDEN = [
  {id:'maraton', name:'Maraton', ic:'clock', desc:'Wykład dłuższy niż 3 godziny', v:s => s.marathon},
  {id:'piec', name:'Pięć na pięć', ic:'link', desc:'Pary: 5 z 5 bez pomyłki', v:s => s.ev.pp5 > 0},
  {id:'nocny', name:'Nocny marek', ic:'moon', desc:'Powtórka między północą a 4:00', v:s => s.ev.night > 0},
  {id:'prosta', name:'Ostatnia prosta', ic:'flag', desc:'Dzień przed kolokwium albo egzaminem wszystkie fiszki z przedmiotu zrobione', v:s => s.ev.eve > 0},
  {id:'racja', name:'Miałem rację', ic:'check', desc:'10 razy „Miałem rację – zalicz”', v:s => s.ev.over >= 10},
  {id:'archiwista', name:'Archiwista', ic:'download', desc:'Pobrana kopia archiwum', v:s => s.backup}
];
const ACH_OPEN = new Set();       // badges whose description is open on the screen
const ACH_IDS = new Set([...ACH, ...ACH_HIDDEN].map(a => a.id));
const ACH_TOTAL = ACH.length * ACH_TIERS.length + ACH_HIDDEN.length;
const cap1 = t => t.charAt(0).toUpperCase() + t.slice(1);
const fmtDay = t => new Date(t).toLocaleDateString('pl-PL', {day:'numeric', month:'long', year:'numeric'});
function achData(){
  if (!isObj(CFG.ach)) CFG.ach = {};
  const A = CFG.ach;
  if (!isObj(A.days)) A.days = {};
  if (!isObj(A.ev)) A.ev = {};
  if (!isObj(A.ev.modes)) A.ev.modes = {};
  if (!isObj(A.got)) A.got = {};
  return A;
}
const ymdAdd = (s, n) => ymd(new Date(evDate(s).getTime() + n * 86400000));
const weekOf = s => { const d = evDate(s); return ymdAdd(s, -((d.getDay() + 6) % 7)); };    // the Monday of that week
function allQuizzes(){
  const out = [];
  for (const L of LECT) if (!isTalk(L) && quizCount(L.quiz)) out.push(L.quiz);
  for (const c of Object.keys(CFG.courses)) if (quizCount(CFG.courses[c].quiz)) out.push(CFG.courses[c].quiz);
  return out;
}
// one entry per day: answers (logged, or at least as many as questions whose last review fell on that day), all due done, seconds recorded
function achDays(){
  const A = achData(), m = Object.create(null);
  const get = k => m[k] || (m[k] = {n:0, d:false, rec:0});
  for (const k of Object.keys(A.days)){ const v = A.days[k], x = get(k); x.n = v.n || 0; x.d = v.d === true; }
  const lr = Object.create(null);
  for (const q of allQuizzes()) for (const it of q.items) if (it.f && it.f.lr){ const k = ymd(new Date(it.f.lr)); lr[k] = (lr[k] || 0) + 1; }
  for (const k of Object.keys(lr)){ const x = get(k); x.n = Math.max(x.n, lr[k]); }
  for (const L of LECT) if (!isTalk(L) && L.durationSec > 0) get(ymd(new Date(L.startedAt))).rec += L.durationSec;
  return m;
}
const dayOk = x => !!x && (x.n >= ACH_DAY.answers || (x.d && x.n > 0) || x.rec >= ACH_DAY.recSec);
// The streak: today does not break it before the day is over. One missed day a week (Monday to Sunday) is forgiven
// on its own, if the day before it counts; two missed days in a row end the streak.
function achStreak(days){
  const today = todayYmd(), ok = k => dayOk(days[k]), frozen = new Set(), used = new Set();
  let cur = 0, d = ok(today) ? today : ymdAdd(today, -1);
  for (let i = 0; i < 3000; i++){
    if (ok(d)){ cur++; d = ymdAdd(d, -1); continue; }
    const prev = ymdAdd(d, -1), w = weekOf(d);
    if (cur > 0 && !used.has(w) && ok(prev)){ used.add(w); frozen.add(d); d = prev; continue; }
    break;
  }
  // the longest streak, by the same rule, from the first day with anything in it
  const keys = Object.keys(days).filter(k => YMD_RE.test(k) && k <= today).sort();
  let best = cur, run = 0; const usedB = new Set();
  if (keys.length) for (let k = keys[0], i = 0; k <= today && i < 4000; k = ymdAdd(k, 1), i++){
    if (ok(k)){ run++; if (run > best) best = run; continue; }
    if (k === today) break;
    const w = weekOf(k);
    if (run > 0 && !usedB.has(w) && ok(ymdAdd(k, 1))){ usedB.add(w); continue; }
    run = 0;
  }
  const wk = weekOf(today);
  return {cur, best, frozen, today:days[today] || {n:0, d:false, rec:0}, todayOk:ok(today), freeUsed:[...frozen].some(k => weekOf(k) === wk)};
}
function achStats(){
  const A = achData(), days = achDays(), streak = achStreak(days), lects = LECT.filter(l => !isTalk(l));
  // a question is about the law when its source is a statute: its own (mixed sources) or a reference into a lecture's study notes
  const byId = new Map(LECT.map(l => [l.id, l]));
  const fromLaw = it => (Array.isArray(it.s) && it.s.some(x => x && x.kind === 'law')) ||
    (Array.isArray(it.r) && it.r.some(r => { const L = Array.isArray(r) && byId.get(r[0]), ref = L && L.study && Array.isArray(L.study.refs) && L.study.refs[r[1]]; return !!(ref && ref.kind === 'law'); }));
  let known = 0, lawKnown = 0;
  for (const q of allQuizzes()) for (const it of q.items) if (it.f && it.f.sd >= 21){ known++; if (fromLaw(it)) lawKnown++; }
  const modes = MODES.map(m => A.ev.modes[m[0]] || 0);
  return {
    days, streak, best:Math.max(streak.best, A.best || 0),
    lectures:lects.filter(l => (l.durationSec || 0) >= 300).length,
    hours:Math.floor(lects.reduce((s, l) => s + (l.durationSec || 0), 0) / 3600),
    topics:lects.reduce((s, l) => s + (l.study && Array.isArray(l.study.topics) ? l.study.topics.filter(t => t.done && t.md).length : 0), 0),
    known, lawKnown,
    modes:Math.min(...modes),
    marathon:lects.some(l => (l.durationSec || 0) >= 10800),
    backup:!!CFG.lastBackupAt,
    ev:{pp5:A.ev.pp5 || 0, night:A.ev.night || 0, eve:A.ev.eve || 0, over:A.ev.over || 0}
  };
}
const achLevel = (a, st) => a.t.filter(x => a.v(st) >= x).length;
// After the first start the badges already earned unlock quietly, with one note; later each new level shows a banner.
function achCheck(){
  const A = achData(), st = achStats(), fresh = [], now = Date.now();
  for (const id of Object.keys(A.got)) if (!ACH_IDS.has(id)){ delete A.got[id]; saveCfg(); }     // badges dropped in later versions ("Kodeks w kieszeni" until v.52)
  for (const a of ACH){
    const lvl = achLevel(a, st), g = Array.isArray(A.got[a.id]) ? A.got[a.id].slice(0, ACH_TIERS.length) : [];
    if (Array.isArray(A.got[a.id]) && A.got[a.id].length > g.length){ A.got[a.id] = g; saveCfg(); }    // up to v.49 there was a fourth level
    if (lvl > g.length){ while (g.length < lvl) g.push(now); A.got[a.id] = g; fresh.push({a, lvl}); }
  }
  for (const h of ACH_HIDDEN) if (h.v(st) && !(A.got[h.id] || []).length){ A.got[h.id] = [now]; fresh.push({a:h, hidden:true}); }
  const best = Math.max(A.best || 0, st.best), first = !A.init;
  if (!fresh.length && !first && best === (A.best || 0)) return st;
  A.best = best; A.init = true; saveCfg();
  if (first){ if (fresh.length) achPop({sum:fresh.length}); }
  else fresh.forEach(achPop);
  if (VIEW.name === 'ach' && fresh.length){ RENDER_STILL = true; const y = window.scrollY; render(); window.scrollTo(0, y); }
  const strip = $('#achstrip'); if (strip && !R) strip.innerHTML = achStrip();      // the home screen is not drawn again: a half-typed subject stays
  return st;
}
let ACH_T = 0;
function achSoon(){ clearTimeout(ACH_T); ACH_T = setTimeout(() => { try { achCheck(); } catch (e){ console.warn('ach', e); } }, 500); }
// an answer in any kind of flashcards: arg is given when the question was graded (not in the round at the end)
function achAnswer(mode, n, arg){
  const A = achData(), k = todayYmd(), d = isObj(A.days[k]) ? A.days[k] : (A.days[k] = {n:0});
  n = n || 1; d.n = (d.n || 0) + n;
  A.ev.modes[mode] = (A.ev.modes[mode] || 0) + n;
  if (new Date().getHours() < 4) A.ev.night = (A.ev.night || 0) + 1;
  if (arg){
    const left = reviewPool(0).filter(p => p.it.due);      // due questions only: new ones never asked do not hold the day back
    if (!left.length) d.d = true;
    const course = quizCourse(arg), e = course && nextExam(course);
    if (e && e.date === ymdAdd(k, 1) && !left.some(p => quizCourse(p.arg) === course)) A.ev.eve = (A.ev.eve || 0) + 1;
  }
  const keys = Object.keys(A.days); if (keys.length > 800) keys.sort().slice(0, keys.length - 800).forEach(x => delete A.days[x]);
  saveCfg(); achSoon();
}
// the medal: a ring in the colour of the level, the badge's icon inside; level 0 is grey
function medal(icName, lvl, cls){
  const t = lvl === 'h' ? ' th' : lvl > 0 ? ' t' + lvl : '';
  return '<span class="medal' + t + (cls ? ' ' + cls : '') + '" aria-hidden="true">' + icon(icName) + '</span>';
}
function pips(lvl){ return '<span class="pips" aria-hidden="true">' + ACH_TIERS.map((_, i) => '<i class="' + (i < lvl ? 't' + (i + 1) : '') + '"></i>').join('') + '</span>'; }
// banners slide down from the top, one after another; a tap opens the achievements
const ACH_Q = []; let ACH_SHOWING = false;
function achPop(x){ ACH_Q.push(x); if (!ACH_SHOWING) achNextPop(); }
async function achNextPop(){
  const x = ACH_Q.shift(); if (!x){ ACH_SHOWING = false; return; }
  ACH_SHOWING = true;
  let box = $('#achpops'); if (!box){ box = document.createElement('div'); box.id = 'achpops'; document.body.appendChild(box); }
  const p = document.createElement('button'); p.className = 'ach-pop'; p.dataset.act = 'ach'; p.setAttribute('role', 'status');
  if (x.sum) p.innerHTML = medal('trophy', 3) + '<span class="ap-t"><small>Osiągnięcia</small><b>Masz już ' + x.sum + ' ' + plural(x.sum, 'odznakę', 'odznaki', 'odznak') + '</b><span>Za dotychczasową naukę. Zobacz wszystkie</span></span>';
  else if (x.hidden) p.innerHTML = medal(x.a.ic, 'h') + '<span class="ap-t"><small>Ukryte osiągnięcie</small><b>' + esc(x.a.name) + '</b><span>' + esc(x.a.desc) + '</span></span>';
  else p.innerHTML = medal(x.a.ic, x.lvl) + '<span class="ap-t"><small>Nowe osiągnięcie · ' + ACH_TIERS[x.lvl - 1] + '</small><b>' + esc(x.a.name) + '</b><span>' + esc(cap1(x.a.goal(x.a.t[x.lvl - 1]))) + '</span></span>';
  box.appendChild(p); haptic();
  const still = calm();
  try {
    await p.animate(still ? [{opacity:0}, {opacity:1}] : [{transform:'translateY(-120%)', opacity:0}, {transform:'translateY(6%)', opacity:1, offset:.7}, {transform:'none', opacity:1}], {duration:still ? 160 : 520, easing:'cubic-bezier(.22,1,.36,1)', fill:'forwards'}).finished;
    const m = p.querySelector('.medal'); if (m && !still) m.animate([{transform:'scale(1)'}, {transform:'scale(1.18) rotate(-6deg)', offset:.4}, {transform:'scale(1)'}], {duration:520, easing:'ease-out'});
    await sleep(x.sum ? 4200 : 3200);
    await p.animate([{transform:'none', opacity:1}, {transform:still ? 'none' : 'translateY(-110%)', opacity:0}], {duration:still ? 160 : 360, easing:'cubic-bezier(.4,0,1,1)', fill:'forwards'}).finished;
  } catch {}
  p.remove(); achNextPop();
}
// the strip on the home screen
function achStrip(){
  const A = achData(); if (!A.init) return '';
  const st = achStats(), s = st.streak;
  if (!s.cur && !st.best) return '';
  const left = Math.max(0, ACH_DAY.answers - s.today.n);
  const sub = s.todayOk ? 'dzisiaj zaliczone' : s.cur ? 'dziś jeszcze ' + left + ' ' + plural(left, 'fiszka', 'fiszki', 'fiszek') + ' albo wykład' : 'zacznij nową serię';
  return '<button class="streak-row' + (s.todayOk ? ' ok' : '') + '" data-act="ach"><span class="sr-fl">' + icon('flame') + '</span><span class="sr-t"><b>' + s.cur + ' ' + plural(s.cur, 'dzień', 'dni', 'dni') + ' z rzędu</b><span>' + sub + '</span></span><span class="sr-go">Osiągnięcia' + icon('next') + '</span></button>';
}
// the streak calendar: a real month, Monday first, with arrows to earlier months; counted days in colour, forgiven days ringed
const ACH_CAL = {y:0, m:0};
function achCalHtml(st){
  const now = new Date(), today = todayYmd();
  if (!ACH_CAL.y){ ACH_CAL.y = now.getFullYear(); ACH_CAL.m = now.getMonth(); }
  const y = ACH_CAL.y, m = ACH_CAL.m, first = new Date(y, m, 1), dim = new Date(y, m + 1, 0).getDate(), pad = (first.getDay() + 6) % 7;
  const firstData = Object.keys(st.days).filter(k => YMD_RE.test(k)).sort()[0] || today;
  const atNow = y === now.getFullYear() && m === now.getMonth(), atFirst = y * 12 + m <= +firstData.slice(0, 4) * 12 + (+firstData.slice(5, 7) - 1);
  const cells = [];
  for (let i = 0; i < pad; i++) cells.push('<span class="ac-d pad"></span>');
  for (let d = 1; d <= dim; d++){
    const k = y + '-' + pad2(m + 1) + '-' + pad2(d), fut = k > today, ok = !fut && dayOk(st.days[k]), fz = st.streak.frozen.has(k);
    cells.push('<span class="ac-d' + (ok ? ' ok' : '') + (fz ? ' hz' : '') + (k === today ? ' hn' : '') + (fut ? ' fut' : '') + '" aria-label="' + esc(evDate(k).toLocaleDateString('pl-PL', {day:'numeric', month:'long'})) + (ok ? ', dzień zaliczony' : '') + (fz ? ', dzień wolny' : '') + '">' + d + '</span>');
  }
  return '<div class="ach-cal" id="achcal"><div class="cal-nav"><button class="icon-btn" data-act="achcal" data-d="-1" aria-label="Poprzedni miesiąc"' + (atFirst ? ' disabled' : '') + '>' + icon('back') + '</button>' +
    '<div class="cal-month">' + MONTHS[m] + ' ' + y + '</div><button class="icon-btn flip" data-act="achcal" data-d="1" aria-label="Następny miesiąc"' + (atNow ? ' disabled' : '') + '>' + icon('back') + '</button></div>' +
    '<div class="ac-grid">' + WDAYS.map(w => '<span class="cal-w">' + w + '</span>').join('') + cells.join('') + '</div>' +
    '<div class="ac-leg"><span><i class="ok"></i>dzień zaliczony</span><span><i class="hz"></i>dzień wolny</span></div></div>';
}
function vAch(){
  const A = achData(), st = achStats(), s = st.streak, today = todayYmd();
  const head = '<header class="top"><button class="back" data-act="home">' + icon('back') + 'Wróć</button></header>';
  const left = Math.max(0, ACH_DAY.answers - s.today.n);
  const todayTxt = s.todayOk ? icon('check') + 'Dzisiejszy dzień zaliczony'
    : s.today.n ? 'Dziś: ' + s.today.n + ' ' + plural(s.today.n, 'odpowiedź', 'odpowiedzi', 'odpowiedzi') + '. Jeszcze ' + left + ' albo wszystkie fiszki na dziś'
    : 'Dzień zaliczysz: 10 fiszek, wszystkie na dziś albo nagrany wykład (10+ min)';
  const streak = '<section class="panel ach-streak">' +
    '<div class="as-top"><span class="as-fl' + (s.cur ? ' on' : '') + '">' + icon('flame') + '</span><div><div class="as-n">' + s.cur + '</div><div class="as-l">' + plural(s.cur, 'dzień', 'dni', 'dni') + ' z rzędu</div></div><div class="as-best"><small>Najdłuższa</small><b>' + st.best + ' ' + plural(st.best, 'dzień', 'dni', 'dni') + '</b></div></div>' +
    '<p class="as-today' + (s.todayOk ? ' ok' : '') + '">' + todayTxt + '</p>' +
    achCalHtml(st) +
    '</section>';
  let have = 0;
  const top = ACH_TIERS.length;
  const rows = ACH.map(a => {
    const lvl = Math.min(top, Math.max(achLevel(a, st), (A.got[a.id] || []).length)), v = a.v(st); have += lvl;
    const next = lvl < top ? a.t[lvl] : a.t[top - 1], prev = lvl ? a.t[lvl - 1] : 0, over = lvl >= top ? Math.max(0, v - a.t[top - 1]) : 0;
    const pct = lvl >= top ? 100 : Math.max(0, Math.min(100, Math.round((v - prev) / (next - prev) * 100)));
    const open = ACH_OPEN.has(a.id), got = A.got[a.id] || [];
    const levels = '<ol class="ar-lv">' + ACH_TIERS.map((n, i) => '<li class="' + (i < lvl ? 'got' : '') + '"><span class="lv-dot t' + (i + 1) + '"></span><b>' + n + '</b><span>' + esc(cap1(a.goal(a.t[i]))) + '</span><small>' +
      (i < lvl ? (got[i] ? fmtDay(got[i]) : 'zdobyte') : 'brakuje ' + Math.max(0, a.t[i] - v)) + '</small></li>').join('') + '</ol>';
    return '<div class="ach-row' + (lvl ? ' t' + lvl : ' locked') + (open ? ' open' : '') + '" data-act="achrow" data-id="' + a.id + '" role="button" tabindex="0" aria-expanded="' + open + '">' + medal(a.ic, lvl) +
      '<div class="ar-b"><div class="ar-h"><b>' + esc(a.name) + '</b>' + (lvl ? '<span class="ar-tier t' + lvl + '">' + ACH_TIERS[lvl - 1] + (over ? ' · +' + over : '') + '</span>' : '') + '</div>' +
      (lvl >= top ? '<div class="ar-d">' + esc(cap1(a.goal(a.t[top - 1]))) + ' – najwyższy poziom.' + (over ? ' Ponad limit: +' + over + '.' : '') + '</div>'
        : '<div class="ar-d">' + (lvl ? 'Następny: ' + ACH_TIERS[lvl] + ' – ' + esc(a.goal(next)) : esc(cap1(a.goal(next)))) + '</div>') +
      '<div class="ar-p"><span class="bar"><i class="t' + Math.min(top, lvl + 1) + '" style="width:' + pct + '%"></i></span><span class="count">' + (lvl >= top ? v + ' / ' + next : Math.min(v, next) + ' / ' + next) + '</span></div>' +
      '<div class="ar-more"><p>' + esc(a.desc) + '</p>' + levels + '</div>' +
      '<div class="ar-foot">' + pips(lvl) + '<span class="ar-tog" aria-hidden="true">' + icon('next') + '</span></div></div></div>';
  }).join('');
  let hid = 0;
  const tiles = ACH_HIDDEN.map(h => {
    const at = (A.got[h.id] || [])[0];
    if (!at) return '<div class="ach-tile locked">' + medal('lock', 0) + '<b>???</b><span>Ukryte osiągnięcie</span></div>';
    hid++; return '<div class="ach-tile t-h">' + medal(h.ic, 'h') + '<b>' + esc(h.name) + '</b><span>' + esc(h.desc) + '</span><small>' + fmtDay(at) + '</small></div>';
  }).join('');
  return head + '<h1 class="page-title">Osiągnięcia</h1>' + streak +
    '<div class="sec-head"><h2>Odznaki</h2><span class="count">' + (have + hid) + ' z ' + ACH_TOTAL + '</span></div><div class="list ach-list">' + rows + '</div>' +
    '<div class="sec-head"><h2>Ukryte</h2><span class="count">' + hid + ' z ' + ACH_HIDDEN.length + '</span></div><div class="ach-tiles">' + tiles + '</div>' +
    '<p class="help">Odznaki liczą się z tego, co jest w aplikacji: nagrań, opracowań, fiszek i materiałów. Zdobyty poziom zostaje, nawet gdy usuniesz wykład.</p>';
}
// in the backup: days and counters checked like everything else that comes from a file
function cleanAch(a){
  if (!isObj(a)) return undefined;
  const o = {days:{}, ev:{modes:{}}, got:{}};
  if (isObj(a.days)){ let n = 0; for (const [k, v] of Object.entries(a.days)){ if (n >= 800) break; if (cYmd(k) && isObj(v)){ const d = {n:cInt(v.n, 0, 1e6) || 0}; if (v.d === true) d.d = true; o.days[k] = d; n++; } } }
  if (isObj(a.ev)){
    for (const k of ['pp5', 'night', 'eve', 'over']) putV(o.ev, k, cInt(a.ev[k], 0, 1e8));
    if (isObj(a.ev.modes)) for (const [m] of MODES) putV(o.ev.modes, m, cInt(a.ev.modes[m], 0, 1e8));
  }
  if (isObj(a.got)) for (const id of ACH_IDS){ const x = cArr(a.got[id], ACH_HIDDEN.some(h => h.id === id) ? 1 : ACH_TIERS.length, t => cNum(t, 1)); if (x && x.length) o.got[id] = x; }
  putV(o, 'best', cInt(a.best, 0, 1e5));
  if (a.init === true) o.init = true;
  return o;
}
function mergeAch(b){
  if (!b) return;
  const A = achData();
  for (const [k, v] of Object.entries(b.days)){ const d = isObj(A.days[k]) ? A.days[k] : (A.days[k] = {n:0}); d.n = Math.max(d.n || 0, v.n || 0); if (v.d) d.d = true; }
  for (const k of ['pp5', 'night', 'eve', 'over']) if (b.ev[k] > (A.ev[k] || 0)) A.ev[k] = b.ev[k];
  for (const [m, n] of Object.entries(b.ev.modes)) if (n > (A.ev.modes[m] || 0)) A.ev.modes[m] = n;
  for (const [id, g] of Object.entries(b.got)){ const mine = Array.isArray(A.got[id]) ? A.got[id] : []; A.got[id] = g.length > mine.length ? g.map((t, i) => mine[i] ? Math.min(mine[i], t) : t) : mine.map((t, i) => g[i] ? Math.min(g[i], t) : t); }
  if (b.best > (A.best || 0)) A.best = b.best;
  if (b.init) A.init = true;
}

/* ---------- Anki: a text file Anki imports as notes (File → Import), with the deck, tags and a stable id ---------- */
function ankiTxt(arg){
  const T = quizTarget(arg), course = quizCourse(arg) || T.title;
  const cell = t => esc(String(t || '').replace(/\t/g, ' ')).replace(/\r?\n/g, '<br>');
  const tag = t => String(t || '').trim().replace(/\s+/g, '_').replace(/[^\p{L}\p{N}_:-]/gu, '').slice(0, 60);
  const L = arg.kind === 'lecture' ? LECT.find(l => l.id === arg.id) : null;
  const tags = ['slucham', tag(course), L ? 'wyklad_' + new Date(L.startedAt).toISOString().slice(0, 10) : ''].filter(Boolean).join(' ');
  const rows = viewItems(arg).map(it => {
    const rs = quizRefs(it);
    const back = cell(it.a) + (it.b ? '<br><br><b>Pułapka:</b> ' + cell(it.b) : '') + (rs.length ? '<br><br><small>Źródło: ' + rs.map(x => cell(refText(x.r))).join('; ') + '</small>' : '');
    const guid = 'slucham-' + (crc32(new TextEncoder().encode(course + '\n' + it.q)) >>> 0).toString(36);
    return [cell(it.q), back, tags + (it.lv ? ' poziom_' + ['latwe', 'srednie', 'trudne'][it.lv - 1] : ''), guid].join('\t');
  });
  const deck = ('słuch\'am::' + course.replace(/::/g, ':')).replace(/[\t\r\n]/g, ' ');
  return ['#separator:tab', '#html:true', '#notetype:Basic', '#deck:' + deck, '#tags column:3', '#guid column:4', ...rows].join('\n') + '\n';
}
// what the questions are made from: the study notes ("Do nauki") with their source markers when there are any, otherwise the class notes
function quizSource(arg){
  const map = Object.create(null);
  const studyPart = (L, k) => studyMd(L).replace(/\{W\}/g, '').replace(/\{@(\d+)\}/g, (m, n) => {
    if (!L.study.refs[+n]) return '';
    const key = '@' + (k ? k + '.' : '') + n; map[key] = [L.id, +n]; return '{' + key + '}';
  });
  if (arg.kind === 'lecture'){
    const L = LECT.find(l => l.id === arg.id); if (!L) return {src:'', from:'notes', map};
    return studyReady(L) ? {src:studyPart(L, 0), from:'study', map} : {src:tidyNotes(L.notes || ''), from:'notes', map};
  }
  const ls = courseLectures(arg.course).filter(l => studyReady(l) || l.notes);
  const src = ls.map((l, i) => '## Wykład ' + fmtDate(l.startedAt) + (l.topic ? ': ' + l.topic : '') + '\n' + (studyReady(l) ? studyPart(l, i + 1) : tidyNotes(l.notes)).replace(/^##/gm, '###')).join('\n\n');
  return {src, from:ls.some(studyReady) ? 'study' : 'notes', map};
}
const willStudyQuiz = arg => arg.kind === 'lecture' ? studyReady(LECT.find(l => l.id === arg.id) || {}) : courseLectures(arg.course).some(studyReady);
function quizItems(out, map){
  const a = out.indexOf('{'), b = out.lastIndexOf('}');
  const strip = t => String(t).replace(/\{@[\d.]+\}|\{\?\}|\{W\}/g, '').replace(/\s+([.,;:])/g, '$1').replace(/\s{2,}/g, ' ').trim();
  return (JSON.parse(out.slice(a, b + 1)).items || []).filter(x => x && x.q && x.a).map(x => {
    const it = {q:strip(x.q), a:strip(x.a)};
    const keys = [...(Array.isArray(x.src) ? x.src : [x.src]).map(String), ...(String(x.a).match(/@[\d.]+/g) || [])]
      .map(t => { const m = /(\d+(?:\.\d+)?)/.exec(t); return m ? '@' + m[1] : ''; }).filter(k => map[k]);
    const r = [...new Set(keys)].slice(0, 3).map(k => map[k]);
    const lr = r.filter(Array.isArray), own = r.filter(x => !Array.isArray(x)).map(x => x.own);
    if (lr.length) it.r = lr;
    if (own.length) it.s = own;
    return it;
  }).filter(it => it.q && it.a).slice(0, 20);
}
// what the material is, the first part of the instruction for every level (quizSys adds the level's rules and the format)
const QSRC_NOTES = `Na podstawie notatek z wykładu ułóż pytania do powtórki przed egzaminem. Korzystaj wyłącznie z notatek: nie dodawaj twierdzeń prawnych (przepisów, przesłanek, terminów, skutków) spoza nich. Punkty oznaczone „Ważne:” uwzględnij w pierwszej kolejności. Odpowiedź ma wynikać z notatek.`;
const QSRC_STUDY = `Na podstawie notatki do nauki ułóż pytania do powtórki przed egzaminem. Notatka powstała z podręcznika, ustawy i prezentacji; po zdaniach stoją znaczniki źródeł w nawiasach klamrowych, np. {@3} albo {@2.7}. Korzystaj wyłącznie z notatki: nie dodawaj twierdzeń prawnych (przepisów, przesłanek, terminów, skutków) spoza niej. To, co wykładowca podkreślił, uwzględnij w pierwszej kolejności. Nie układaj pytań z twierdzeń oznaczonych {?} ani z części „Nie omówiono na zajęciach”, chyba że brakuje innych. Nie pytaj o liczby i daty z przykładów w notatce. Odpowiedź ma wynikać z notatki.`;
const QSRC_MIX = `Na podstawie podanych materiałów ułóż pytania do powtórki przed egzaminem. Materiały wybrał student: notatki z zajęć, opracowania do nauki, slajdy prezentacji, fragmenty podręcznika i przepisy ustaw. Przy fragmentach stoją znaczniki źródeł w nawiasach klamrowych, np. {@0.3} albo {@2.7}; znacznik przy nagłówku fragmentu dotyczy całego fragmentu. Korzystaj wyłącznie z materiałów: nie dodawaj twierdzeń prawnych (przepisów, przesłanek, terminów, skutków) spoza nich. Rozłóż pytania mniej więcej po równo na wszystkie podane źródła. Nie pytaj o liczby i daty z przykładów w materiałach, o numery stron ani o to, na którym slajdzie coś jest. Odpowiedź ma wynikać z materiałów.`;
/* ---------- levels of the questions: easy, medium, hard, each with its own rules, checked here before a question is kept ---------- */
// One request asks for one level only ("mixed" is three runs), because a request for a mix flattens the levels.
// Hard questions go through a second request, an examiner, that drops the ones a single quoted sentence answers,
// the ambiguous ones and the ones the sources do not support.
const LV_NAME = {1:'Łatwe', 2:'Średnie', 3:'Trudne'};
const LV_DESC = {1:'definicje i pojedyncze fakty', 2:'przesłanki, porównania, wyjątki', 3:'kazusy i pułapki', mix:'wszystkiego po trochu'};
const LV_TYPES = {1:['def', 'fakt'], 2:['prz', 'por', 'wyj', 'sku'], 3:['kaz', 'lacz', 'pul']};
const LV_BATCH = {1:15, 2:15, 3:4};
// Claude: hard ones in one batch of up to 16 (Groq's per-minute limit needed batches of 4), one check for the whole batch
const lvBatch = lv => lv === 3 && useClaude() ? 16 : LV_BATCH[lv];
const lvAsk = (lv, left) => lv === 3 && useClaude() ? Math.min(16, Math.ceil(left * 1.4)) : Math.min(LV_BATCH[lv], left);
const LV_MIX = [[1, .3], [2, .4], [3, .3]];
const LV_BAD_START = /^(co to jest|czym jest|czym sa|jak nazywa sie|jak sie nazywa)\b/;
// the shape of a good question; from labour and civil law – a question copying one of them is dropped (exampleCopy)
const LV_EX = {
  1:{q:'Ile wynosi okres wypowiedzenia umowy o pracę na czas nieokreślony przy zatrudnieniu u danego pracodawcy krótszym niż 6 miesięcy?', a:'2 tygodnie.', ty:'fakt'},
  2:{q:'Czym różnią się przesłanki uchylenia się od skutków oświadczenia woli przy błędzie i przy podstępie drugiej strony?', a:'Przy błędzie musi on dotyczyć treści czynności prawnej i być istotny, a gdy oświadczenie złożono innej osobie – musi ona błąd wywołać, wiedzieć o nim albo móc go łatwo zauważyć. Przy podstępie drugiej strony można się uchylić także wtedy, gdy błąd nie był istotny ani nie dotyczył treści czynności.', ty:'por'},
  3:{q:'Anna kupiła od Marka obraz za 20 000 zł. Do zakupu przekonał ją Piotr, znajomy Marka, który zapewniał, że to oryginał, choć wiedział, że to kopia. Marek słyszał te zapewnienia i nie zaprzeczył. Po 14 miesiącach od zakupu rzeczoznawca stwierdził, że obraz jest kopią, a miesiąc później Anna wysłała Markowi pismo, że uchyla się od skutków umowy. Czy uchyliła się skutecznie?',
     a:'Tak. Podstęp osoby trzeciej jest jednoznaczny z podstępem strony, jeżeli strona o nim wiedziała i nie zawiadomiła drugiej strony – Marek słyszał zapewnienia Piotra i milczał. Roczny termin na uchylenie się biegnie od wykrycia błędu, a nie od zawarcia umowy, więc pismo wysłane miesiąc po opinii rzeczoznawcy jest w terminie, a forma pisemna zachowana.',
     b:'Liczenie roku od dnia zakupu albo uznanie, że podstęp Piotra nie obciąża Marka – obie odpowiedzi pomijają wiedzę Marka i początek biegu terminu.', ty:'kaz'}
};
const LV_RULES = {
  1:`POZIOM: ŁATWE – odtworzenie jednego faktu.
- Każde pytanie dotyczy jednej rzeczy: definicji pojęcia albo jednego faktu (termin, podmiot, nazwa, forma, skutek zapisany wprost).
- Odpowiedź da się wskazać w jednym zdaniu materiału.
- Pytanie ma najwyżej 20 słów, odpowiedź to jedno zdanie, najwyżej 25 słów.
- Bez stanów faktycznych, bez porównań, bez „wymień wszystkie” i bez pytań o warunki albo wyjątki – to już poziom średni.
- "ty": "def" (definicja, pojęcie) albo "fakt" (termin, podmiot, nazwa, liczba z przepisu).`,
  2:`POZIOM: ŚREDNIE – zrozumienie i zestawienie, a nie odtworzenie jednego zdania.
- Każda odpowiedź wymaga co najmniej dwóch elementów naraz: kompletu przesłanek albo elementów, obu stron porównania, zasady razem z wyjątkiem albo warunku razem ze skutkiem.
- Odpowiedź wzorcowa wymienia komplet; odpowiedź z częścią przesłanek byłaby zła.
- Pytanie nie może zaczynać się od „Co to jest”, „Czym jest” ani „Jak nazywa się”.
- Nie pytaj o to, co w materiale jest jednym zdaniem albo jedną przesłanką – takie pytanie jest łatwe.
- Odpowiedź ma 2–3 zdania.
- "ty": "prz" (komplet przesłanek albo elementów), "por" (porównanie dwóch instytucji: w czym podobne i czym się różnią), "wyj" (zasada i wyjątek od niej), "sku" (skutek spełnienia albo niespełnienia warunku). Używaj różnych typów.`,
  3:`POZIOM: TRUDNE – zastosowanie przepisów do nowej sytuacji, jak w kazusie na egzaminie.
Najważniejsza zasada: jeśli na pytanie da się odpowiedzieć, przepisując albo parafrazując jedno zdanie z materiału, to NIE jest trudne pytanie – nie układaj go.
Każde pytanie układaj w tej kolejności:
1. Wybierz z materiału jeden albo dwa przepisy i ustal dokładnie, jakie przesłanki i jaki skutek z nich wynikają, razem z wyjątkami.
2. Ustal rozstrzygnięcie, które ma wyjść.
3. Dopiero potem zbuduj fakty tak, żeby każda przesłanka była w nich rozstrzygnięta (spełniona albo nie), a jedna okoliczność kusiła do złego rozstrzygnięcia.
4. Sprawdź, że rozstrzygnięcie wynika z tych przepisów i z niczego więcej i że nie mylisz pojęć (np. podstęp strony i podstęp osoby trzeciej, nieważność i uchylenie się od skutków, termin i początek jego biegu). Pytanie, którego nie jesteś pewien, pomiń.
Dozwolone typy ("ty"):
- "kaz" (kazus): stan faktyczny 5–6 pełnych zdań (60–90 słów; krótszy zostanie odrzucony), który wymyślasz sam: konkretne osoby (imiona albo role), kolejność zdarzeń, daty albo okresy i kwoty, gdy przepis od nich zależy. Nie przepisuj przykładu z materiału. Co najmniej jeden szczegół mylący, który podsuwa błędne rozstrzygnięcie (np. termin liczony od innego zdarzenia, osoba trzecia zamiast strony, czynność nieodpłatna zamiast odpłatnej, wiedza albo jej brak, forma ustna zamiast pisemnej). Wszystkie dane potrzebne do rozstrzygnięcia są w treści, a poprawne rozstrzygnięcie jest jedno. Kończ pytaniem o rozstrzygnięcie („Czy…?”, „Komu przysługuje…?”, „Jaki jest skutek…?”). Nie podawaj w pytaniu nazwy instytucji ani przepisu – to student ma je rozpoznać.
- "lacz" (łączenie): odpowiedź wymaga połączenia co najmniej dwóch różnych przepisów (np. przesłanka z jednego, termin albo forma z drugiego), najlepiej na krótkim stanie faktycznym; w "src" podaj co najmniej dwa różne znaczniki.
- "pul" (pułapka): pytanie o rozróżnienie, przy którym sama zasada ogólna daje złą odpowiedź (wyjątek, wyjątek od wyjątku, podobne pojęcia o różnych skutkach).
Co najmniej trzy na cztery pytania to kazusy.
Odpowiedź wzorcowa ma 3–5 zdań: rozstrzygnięcie; podstawa z numerem artykułu i paragrafu z materiału (gdy materiał nie podaje numeru, nazwij przepis słowami, bez numeru – numer spoza materiału odrzuca pytanie); zastosowanie do faktów – każda przesłanka po kolei z odniesieniem do konkretnego faktu z pytania.
Pole "b" (pułapka) jest obowiązkowe: najczęstsza błędna odpowiedź i jedno zdanie, dlaczego jest błędna.
Przepisy, przesłanki, terminy i skutki bierz wyłącznie z materiału; fakty kazusu (osoby, daty, kwoty) wymyślasz i wolno ich używać. Gdy materiał nie wystarcza do jednoznacznego rozstrzygnięcia, nie układaj takiego pytania – lepiej mniej pytań, ale bez błędów.`
};
const lvExample = lv => '\nPrzykład formy, z innego tematu – nie powtarzaj go ani nie przerabiaj: ' + JSON.stringify(LV_EX[lv]);
// The instruction for one level: what the material is (with its markers) + the level's rules + the reply format.
function quizSys(from, lv, marked){
  const what = from === 'mix' ? QSRC_MIX : from === 'study' ? QSRC_STUDY : QSRC_NOTES;
  const src = marked ? ' W polu "src" podaj znaczniki źródeł zdań, z których wynika odpowiedź, dokładnie tak, jak stoją w materiale' + (from === 'mix' ? ', np. ["@0.3"]' : ', np. ["@3","@5"]') + (lv === 3 ? '; przy "lacz" co najmniej dwa różne' : '') + '. Nie wpisuj znaczników do pytania ani do odpowiedzi.' : '';
  const shape = '{"q":"pytanie","a":"odpowiedź","ty":"' + LV_TYPES[lv][0] + '"' + (marked ? ',"src":["@3"]' : '') + (lv === 3 ? ',"b":"pułapka"' : '') + '}';
  return what + '\n\n' + LV_RULES[lv] + lvExample(lv) + '\n\n' + src + ' Pisz po polsku. Zwróć wyłącznie JSON w postaci {"items":[' + shape + ']}, bez żadnego innego tekstu.';
}
// JSON from the model; a bare " inside a text (a quoted statement) is repaired: inside a string, a quote that is not
// followed by , } ] or : is taken as part of the text
function parseLoose(out){
  const a = out.indexOf('{'), b = out.lastIndexOf('}'), t = out.slice(a, b + 1);
  try { return JSON.parse(t); } catch (e){
    let r = '', inS = false;
    for (let i = 0; i < t.length; i++){
      const ch = t[i];
      if (inS && ch === '\\'){ r += ch + (t[i + 1] || ''); i++; continue; }
      if (ch === '"'){
        if (!inS){ inS = true; r += ch; continue; }
        const rest = t.slice(i + 1).match(/^\s*(.)/);
        if (!rest || ',}]:'.includes(rest[1])){ inS = false; r += ch; } else r += '\\"';
        continue;
      }
      r += inS && (ch === '\n' || ch === '\r') ? ' ' : ch;
    }
    try { return JSON.parse(r); } catch (e2){
      // a reply cut off (the token limit): keep the items that are complete
      for (let i = r.lastIndexOf('}'); i > 0; i = r.lastIndexOf('}', i - 1)){
        try { const j = JSON.parse(r.slice(0, i + 1) + ']}'); if (j && Array.isArray(j.items) && j.items.length) return j; } catch {}
      }
      throw e2;
    }
  }
}
const words = t => String(t || '').trim().split(/\s+/).filter(Boolean).length;
const sentences = t => (String(t || '').match(/[^.!?…]+[.!?…]+(\s|$)/g) || []).length || (String(t || '').trim() ? 1 : 0);
// a question that is mostly one of the examples above, reworded
function exampleCopy(q){
  const ks = t => new Set(fold(t).replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(w => w.length > 3).map(w => w.slice(0, 6)));
  const a = ks(q); if (!a.size) return false;
  return Object.values(LV_EX).some(ex => { const b = ks(ex.q); let n = 0; for (const w of a) if (b.has(w)) n++; return n >= 6 && n / Math.max(a.size, b.size) > .5; });      // the same topic is fine, the same question is not
}
// The rules of the level, checked here. Returns '' when the question may stay, otherwise why not (for tests and the live check).
// a case ends with a question, or with a task: "Przyporządkuj…", "Oceń…", "Rozstrzygnij…"
const KAZ_TASK = /^(przyporządkuj|oceń|rozstrzygnij|wskaż|ustal|określ|zakwalifikuj|uzasadnij|rozważ)/i;
const lastSentence = t => (String(t).trim().match(/[^.?!]+[.?!]*$/) || [''])[0].trim();
function levelWhy(it, lv, srcText, marked){
  const fq = fold(it.q).trim();
  if (it.ty && !LV_TYPES[lv].includes(it.ty)) return 'typ z innego poziomu';
  if (exampleCopy(it.q)) return 'kopia przykładu';
  if (lv === 1){
    if (words(it.q) > 20) return 'pytanie za długie';
    if (words(it.a) > 25) return 'odpowiedź za długa';
    return '';
  }
  if (lv === 2){
    if (LV_BAD_START.test(fq)) return 'pytanie o samą definicję';
    if (sentences(it.a) < 2 && !/[;:]/.test(it.a) && (it.a.match(/,/g) || []).length < 2) return 'odpowiedź z jednym elementem';
    return '';
  }
  if (!it.ty) return 'brak typu';
  if (!it.b || it.b.length < 10) return 'brak pułapki';
  if (it.ty === 'kaz'){
    if (words(it.q) < 45) return 'kazus za krótki';
    if (!/\?\s*$/.test(it.q) && !KAZ_TASK.test(lastSentence(it.q))) return 'kazus bez pytania';
  }
  if (sentences(it.a) < (it.ty === 'kaz' ? 3 : 2)) return 'odpowiedź bez uzasadnienia';
  if (it.ty === 'lacz' && marked && (it.keys || []).length < 2) return 'łączenie z jednym źródłem';   // plain notes have no markers to count
  const norm = numNorm(String(srcText || '') + ' ' + it.q);           // facts of the case may come from the question
  const badNum = numTokens(it.a).find(t => !numberOk(t, norm));
  if (badNum) return 'liczba albo przepis spoza materiału: ' + badNum;
  return '';
}
// The model's reply -> questions with their level; the rejected ones with the reason (kept for the live check).
function levelItems(out, map, lv, srcText, rej){
  const strip = t => String(t || '').replace(/\{@[\d.]+\}|\{\?\}|\{W\}/g, '').replace(/\s+([.,;:])/g, '$1').replace(/\s{2,}/g, ' ').trim();
  const res = [];
  for (const x of (parseLoose(out).items || [])){
    if (!x || !x.q || !x.a) continue;
    const it = {q:strip(x.q), a:strip(x.a)};
    const keys = [...new Set([...(Array.isArray(x.src) ? x.src : [x.src]).map(String), ...(String(x.a).match(/@[\d.]+/g) || [])]
      .map(t => { const m = /(\d+(?:\.\d+)?)/.exec(t); return m ? '@' + m[1] : ''; }).filter(k => map[k]))];
    const ty = String(x.ty || '').toLowerCase().trim();
    it.keys = keys; if (LV_TYPES[1].concat(LV_TYPES[2], LV_TYPES[3]).includes(ty)) it.ty = ty;
    if (lv === 3) it.b = strip(x.b).slice(0, 300);
    const why = !it.q || !it.a ? 'puste' : levelWhy(it, lv, srcText, Object.keys(map || {}).length > 0);
    if (why){ rej && rej.push({lv, why, q:it.q, a:it.a, ty:it.ty}); continue; }
    const r = keys.slice(0, 3).map(k => map[k]);
    const lr = r.filter(Array.isArray), own = r.filter(z => !Array.isArray(z)).map(z => z.own);
    if (lr.length) it.r = lr;
    if (own.length) it.s = own;
    it.lv = lv; if (!it.ty) delete it.ty;
    res.push(it);
  }
  return res.slice(0, 20);
}
const SYS_QUIZ_CHECK = `Jesteś surowym egzaminatorem z prawa i sprawdzasz pytania, które mają być TRUDNE: kazusy, pytania łączące kilka przepisów i pułapki. Dostajesz materiał i pytania z odpowiedziami wzorcowymi oraz „pułapką” – opisem najczęstszego błędu. Dla każdego pytania osobno:
1. Najpierw sam rozwiąż pytanie wyłącznie na podstawie materiału, nie patrząc na odpowiedź wzorcową: ustal przepis, przesłanki i rozstrzygnięcie.
2. Potem porównaj swoje rozwiązanie z odpowiedzią wzorcową.
Zwróć dla każdego pytania:
- "res": twoje rozstrzygnięcie w kilku słowach;
- "sup": true tylko wtedy, gdy twoje rozstrzygnięcie i podstawa są takie same jak we wzorcu, a ani wzorzec, ani pułapka nie mają żadnego błędu prawnego (zły albo zbędny przepis, pomylone pojęcia, pominięta lub zła przesłanka – np. istotność błędu – zły termin albo jego początek, fakty przekręcone względem pytania);
- "one": true, jeśli wystarczy przepisać albo sparafrazować jedno zdanie materiału, bez stosowania przepisu do faktów i bez łączenia przepisów;
- "amb": true, jeśli brakuje danych do rozstrzygnięcia albo możliwe są dwa różne rozstrzygnięcia;
- "leak": true, jeśli pytanie samo podaje nazwę instytucji albo przepis, który student ma rozpoznać;
- "why": jedno krótkie zdanie uzasadnienia.
Zwróć wyłącznie JSON: {"items":[{"i":1,"res":"…","sup":true,"one":false,"amb":false,"leak":false,"why":"…"}]}.`;
// the text of a source marker, for the examiner: a fragment of the mixed sources or the excerpt behind a study note's marker
function srcFrag(Q, key){
  const v = Q.map[key]; if (!v) return '';
  if (Array.isArray(v)){ const L = LECT.find(l => l.id === v[0]), r = L && L.study && L.study.refs[v[1]]; return r ? (r.label ? r.label + ': ' : '') + String(r.x || '') : ''; }
  const at = Q.src.indexOf('{' + key + '}'); if (at < 0) return v.own && v.own.x || '';
  const nl = Q.src.lastIndexOf('\n###', at), end = Q.src.indexOf('\n#', at + key.length + 2);
  return Q.src.slice(nl < 0 ? at : nl + 1, end < 0 ? undefined : end).replace(/\{@[\d.]+\}/g, '').trim();
}
async function examine(items, Q, onWait, rej){
  if (!items.length) return [];
  // the whole material when it is short, otherwise the fragments behind the questions' markers (Claude: about three times more)
  const build = (CAP, WHOLE, PER) => {
    const frags = new Map(), whole = Q.src.length <= WHOLE; let total = 0;
    const ids = items.map(it => (it.keys || []).map(k => {
      if (!frags.has(k)){ const t = srcFrag(Q, k).slice(0, PER); if (!t || total + t.length > CAP) return null; total += t.length; frags.set(k, {n:frags.size + 1, t}); }
      return frags.get(k).n;
    }).filter(Boolean));
    const fragText = whole ? Q.src.replace(/\{@[\d.]+\}/g, '') : frags.size ? [...frags.values()].map(f => '[' + f.n + '] ' + f.t).join('\n\n') : condenseNotes(Q.src, CAP);
    return 'Materiał:\n"""\n' + fragText + '\n"""\n\n' + items.map((it, i) => (i + 1) + '. Pytanie: ' + it.q + '\nOdpowiedź wzorcowa: ' + it.a + (it.b ? '\nPułapka: ' + it.b : '') + (!whole && ids[i].length ? '\nFragmenty: ' + ids[i].join(', ') : '')).join('\n\n');
  };
  const groq = () => build(6500, 9000, 1600);
  const user = useClaude() ? build(20000, 30000, 3000) : groq();
  const out = await chat(SYS_QUIZ_CHECK, user, onWait, {think:true, out:4500, small:groq});
  let got;
  try { got = parseLoose(out).items || []; }
  catch { throw Object.assign(new Error('Odpowiedź egzaminatora była nieczytelna'), {retry:true}); }
  const verdict = new Map();
  for (const g of Array.isArray(got) ? got : []){ const i = (parseInt(g && g.i, 10) || 0) - 1; if (items[i]) verdict.set(i, g); }
  return items.filter((it, i) => {
    const g = verdict.get(i);
    const why = !g ? 'egzaminator pominął' : g.sup !== true ? 'niepoparte źródłami' : g.one === true ? 'jedno zdanie wystarcza' : g.amb === true ? 'niejednoznaczne' : g.leak === true ? 'pytanie zdradza odpowiedź' : '';
    if (why){ rej && rej.push({lv:3, why:why + (g && (g.why || g.res) ? ' (' + String(g.why || g.res).slice(0, 200) + ')' : ''), q:it.q, a:it.a, ty:it.ty, stage:'egzaminator'}); return false; }
    return true;
  });
}
// how many of each level: mixed is 30/40/30, the rounding goes to the medium ones
function lvPlan(lv, n){
  if (lv !== 'mix') return [[+lv, n]];
  const e = Math.round(n * .3), h = Math.round(n * .3), m = n - e - h;
  return [[1, e], [2, m], [3, h]].filter(x => x[1] > 0);
}
// One request for one level, then the checks; the examiner for hard ones. Returns the questions kept.
async function levelBatch(lv, ask, Q, avoid, onWait, rej){
  const marked = Object.keys(Q.map).length > 0;
  // mixed sources are already cut to size in quizMixSource; for Groq they are shortened again only if Groq has to stand in
  const text = Q.from === 'mix' ? Q.src : condenseNotes(Q.src, room(10000, 40000));
  const label = Q.from === 'mix' ? 'Materiały' : Q.from === 'study' ? 'Notatka do nauki' : 'Notatki';
  const build = t => 'Liczba pytań: ' + ask + avoid + '\n\n' + label + ':\n"""\n' + t + '\n"""';
  const small = () => build(condenseNotes(text, Q.from === 'mix' ? 13000 : 10000));
  const out = await chat(quizSys(Q.from, lv, marked), build(text), onWait, lv === 3 ? {think:true, effort:'medium', out:4500, small} : {small});
  let items;
  const full = text + '\n' + Object.keys(Q.map).map(k => srcFrag(Q, k)).join('\n');        // numbers and articles may stand only in the sources behind the markers
  try { items = levelItems(out, Q.map, lv, full, rej); }
  catch (e){ if (e instanceof SyntaxError){ rej && rej.push({lv, why:'nieczytelna odpowiedź modelu', raw:String(out).slice(0, 4000)}); throw Object.assign(new Error('Odpowiedź modelu była nieczytelna'), {retry:true}); } throw e; }
  if (lv === 3 && items.length) items = await examine(items, Q, onWait, rej);
  items.forEach(it => delete it.keys);
  return items;
}
/* ---------- what the flashcards are made from: any mix of class notes, presentations, books and statutes ---------- */
const QPICK = Object.create(null), QPICK_OPEN = Object.create(null), QPICK_N = Object.create(null), QPICK_LV = Object.create(null), QKIND = Object.create(null);   // QKIND: 'test' (checking questions) or 'learn' (lessons), this session
// measured on Groq's free plan (gpt-oss-120b): a batch of 4 hard questions with its check
const LV_COST = {min:[1, 2], tok:15000};
// minutes for n hard questions, growing with every question (per question: Groq ~15–30 s measured, Claude estimated)
function lvMinutes(n){
  const per = useClaude() ? [.25, .45] : [LV_COST.min[0] / LV_BATCH[3], LV_COST.min[1] / LV_BATCH[3]];
  const lo = Math.max(1, Math.round(n * per[0])); return [lo, Math.max(lo + 1, Math.ceil(n * per[1]))];
}
function lvNote(lv, n, notesOnly){
  const hard = lv === 3 ? n : lv === 'mix' ? lvPlan('mix', n).filter(x => x[0] === 3).reduce((a, x) => a + x[1], 0) : 0;
  const parts = [];
  if (hard) { const [lo, hi] = lvMinutes(hard); parts.push('Trudne układają się dłużej i każde sprawdza drugi model: ok. ' + lo + '–' + hi + ' min na ' + hard + ' ' + plural(hard, 'pytanie', 'pytania', 'pytań') + (useClaude() ? '.' : ' i ok. ' + Math.round(hard * LV_COST.tok / LV_BATCH[3] / 1000) + ' tys. tokenów z dziennego limitu 200 tys.')); }
  if (hard && notesOnly) parts.push('Trudne pytania wychodzą najlepiej z opracowania do nauki, podręcznika albo ustawy.');
  return parts.join(' ');
}
// a case (and any long hard question) is set justified: kzCls(it, '') -> ' class="kz"', kzCls(it, 'x') -> ' kz' inside a class
const kzCls = (it, inClass) => it && (it.ty === 'kaz' || (it.lv === 3 && String(it.q).length > 160)) ? (inClass ? ' kz' : ' class="kz"') : '';
// questions dropped by the checks in the last batch for this deck: the count and, on a tap, each with its reason
let REJ_OPEN = false;
function rejHtml(arg){
  const L = window.LV_LAST; if (!L || L.key !== qKey(arg) || !L.rej) return '';
  const r = L.rej.filter(x => x.q);
  if (!r.length) return '';
  const top = Object.entries(r.reduce((a, x) => { const k = String(x.why).replace(/ \(.*$|: .*$/, ''); a[k] = (a[k] || 0) + 1; return a; }, {})).sort((a, b) => b[1] - a[1]);
  return '<div class="rej"><button class="btn sec sm" data-act="rejopen" aria-expanded="' + REJ_OPEN + '">' + icon('list') + 'Odrzucone przy sprawdzaniu: ' + r.length + '</button>' +
    (REJ_OPEN ? '<p class="help">Najczęściej: ' + top.slice(0, 3).map(([k, n]) => esc(k) + ' (' + n + ')').join(', ') + '.</p><ol class="rej-list">' + r.map(x => '<li><b>' + esc(x.why) + '</b>' + (x.stage ? ' · ' + esc(x.stage) : '') + '<br>' + esc(String(x.q).slice(0, 400)) + '</li>').join('') + '</ol>' : '') + '</div>';
}
function lvSeg(arg){
  const v = quizLv(arg);
  return '<div class="lv-pick"><span class="lv-lab">Poziom pytań</span><div class="lv-seg" role="radiogroup" aria-label="Poziom pytań">' +
    [1, 2, 3, 'mix'].map(k => '<button role="radio" aria-checked="' + (k === v) + '"' + (k === v ? ' class="on"' : '') + ' data-act="qplv" data-v="' + k + '"><b>' + (k === 'mix' ? 'Mieszane' : LV_NAME[k]) + '</b><small>' + LV_DESC[k] + '</small></button>').join('') + '</div></div>';
}
const qpNotesOnly = sel => sel.size > 0 && [...sel].every(x => { if (!x.startsWith('L:')) return false; const L = LECT.find(l => l.id === x.slice(2)); return !L || !studyReady(L); });
// the level chosen for new questions: this session's choice, the last one used for this deck, mixed
const LV_OK = v => v === 1 || v === 2 || v === 3 || v === 'mix';
function quizLv(arg){ const k = qKey(arg), T = quizTarget(arg), q = T && T.store.quiz, d = dbg().quizLv; return LV_OK(QPICK_LV[k]) ? QPICK_LV[k] : q && LV_OK(q.lv) ? q.lv : LV_OK(d) ? d : 'mix'; }
const QUIZ_MAX = 150, QUIZ_BATCH = 15;      // 150 questions per lecture or subject, in sets
// how many questions: typed by the user, 1–60, and never more than still fits (answered questions are kept)
function quizRoom(arg){ const T = quizTarget(arg), q = T && T.store.quiz; return QUIZ_MAX - quizCount(q); }      // questions in sets stay until their set is deleted
function quizN(arg){
  const k = qKey(arg), T = quizTarget(arg), q = T && T.store.quiz, def = arg.kind === 'course' ? 15 : 10;
  const v = QPICK_N[k] != null ? QPICK_N[k] : q && q.n ? q.n : def;
  return Math.max(1, Math.min(v, QUIZ_MAX, Math.max(1, quizRoom(arg))));
}
const qKey = arg => arg.kind === 'lecture' ? 'L' + arg.id : 'C' + arg.course;
const QP_GROUPS = [['notes', 'Notatki z zajęć'], ['slides', 'Prezentacje'], ['book', 'Podręczniki'], ['law', 'Ustawy']];
function quizOptions(arg){
  const course = quizCourse(arg), out = [];
  for (const L of courseLectures(course)) if (!isTalk(L) && (studyReady(L) || (L.notes || '').trim()))
    out.push({id:'L:' + L.id, g:'notes', name:L.topic || 'Wykład ' + fmtDate(L.startedAt), meta:(L.topic ? fmtDate(L.startedAt) + ' · ' : '') + (studyReady(L) ? 'opracowanie do nauki' : 'notatki z zajęć')});
  for (const m of MATS.filter(m => m.course === course && matReady(m) && Object.hasOwn(MAT_KIND, m.kind)).sort((a, b) => (a.added || 0) - (b.added || 0)))
    out.push({id:'M:' + m.id, g:m.kind, name:m.name, meta:m.kind === 'slides' ? (m.chunks || 0) + ' ' + plural(m.chunks || 0, 'slajd', 'slajdy', 'slajdów') : m.kind === 'law' ? (m.arts ? m.arts + ' art.' : 'ustawa') : (m.pages ? m.pages + ' s.' : fmtChars(m.chars || 0))});
  return out;
}
function quizPick(arg){
  const k = qKey(arg), opts = quizOptions(arg), ids = new Set(opts.map(o => o.id));
  if (!QPICK[k]){
    const T = quizTarget(arg), saved = T && T.store.quiz && Array.isArray(T.store.quiz.pick) ? T.store.quiz.pick.filter(x => ids.has(x)) : [];
    QPICK[k] = new Set(saved.length ? saved : arg.kind === 'lecture' ? ['L:' + arg.id].filter(x => ids.has(x)) : opts.filter(o => o.g === 'notes').map(o => o.id));
  }
  for (const x of [...QPICK[k]]) if (!ids.has(x)) QPICK[k].delete(x);
  return {sel:QPICK[k], opts};
}
// a statute for the cases, added from ISAP without leaving the flashcards; the articles matching the notes are picked on the device
function qpLawHtml(arg, opts){
  if (ISAP && ISAP.quiz === qKey(arg)) return '<div class="qp-law">' + isapForm() + '</div>';
  const has = opts.some(o => o.g === 'law');
  return '<div class="qp-law">' + (has ? '' : '<p class="help">Do kazusów dodaj ustawę, której dotyczy wykład. Aplikacja sama wybierze z niej przepisy pasujące do notatek, z aktualnego tekstu z ISAP.</p>') +
    '<button class="btn sec sm" data-act="isapopen" data-c="' + esc(quizCourse(arg)) + '" data-q="' + esc(qKey(arg)) + '">' + icon('scale') + (has ? 'Dodaj kolejną ustawę' : 'Dodaj ustawę z ISAP') + '</button></div>';
}
function quizPickerHtml(arg, first){
  const {sel, opts} = quizPick(arg), n = quizN(arg), room = quizRoom(arg), max = Math.max(1, Math.min(QUIZ_MAX, room));
  if (!opts.length) return '';
  const groups = QP_GROUPS.map(([g, lab]) => {
    const rows = opts.filter(o => o.g === g); if (!rows.length) return '';
    const all = rows.every(o => sel.has(o.id));
    return '<div class="qp-group"><div class="qp-head"><span>' + lab + '</span>' + (rows.length > 1 ? '<button class="linkish" data-act="qpall" data-g="' + g + '">' + (all ? 'odznacz' : 'zaznacz') + ' wszystkie</button>' : '') + '</div>' +
      rows.map(o => '<label class="qp-row"><input type="checkbox" data-qp="' + esc(o.id) + '"' + (sel.has(o.id) ? ' checked' : '') + '><span class="qp-main"><span class="qp-name">' + esc(o.name) + '</span><span class="qp-meta">' + esc(o.meta) + '</span></span></label>').join('') + '</div>';
  }).join('');
  const learn = QKIND[qKey(arg)] === 'learn';
  const kindSeg = '<div class="qk-seg" role="radiogroup" aria-label="Rodzaj fiszek">' + [['test', 'cap', 'Sprawdzające', 'Pytania o to, co już umiesz'], ['learn', 'bulb', 'Do nauki', 'Krótkie lekcje, które tłumaczą notatki']].map(([k, ic, t, d]) =>
    '<button role="radio" aria-checked="' + (learn === (k === 'learn')) + '" class="qk-tile' + (learn === (k === 'learn') ? ' on' : '') + '" data-act="qkind" data-k="' + k + '">' + icon(ic) + '<b>' + t + '</b><small>' + d + '</small></button>').join('') + '</div>';
  if (learn) return '<section class="panel qpick" id="qpick"><h2 class="panel-title">Nowy zestaw fiszek</h2>' + kindSeg + '<p class="help">Zaznacz źródła. Z nich powstaną lekcje po kilka pojęć: najpierw wyjaśnienie, potem łatwe ćwiczenie z podpowiedzią.</p>' + groups +
    '<div class="qp-foot"><p class="qp-lvnote">Pierwszą lekcję przygotuję od razu, kolejne w trakcie nauki. Jedna lekcja kosztuje mniej więcej tyle, co jedna seria pytań.</p>' +
      '<div class="qp-go">' + (first ? '' : '<button class="btn sec" data-act="qpclose">Anuluj</button>') + '<button class="btn pri" data-act="learngen" id="qpgo"' + (sel.size ? '' : ' disabled') + '>' + icon('bulb') + 'Ułóż lekcje</button></div>' +
      '<p class="qp-note" id="qpcount">' + qpCount(sel) + '</p></div></section>';
  return '<section class="panel qpick" id="qpick"><h2 class="panel-title">Nowy zestaw fiszek</h2>' + kindSeg + '<p class="help">Zaznacz źródła. Pytania powstaną tylko z nich, a przy każdej odpowiedzi będzie źródło. Z dużej książki biorę za każdym razem kolejne fragmenty, a gdy zaznaczysz też notatki – fragmenty pasujące do wykładu.</p>' + groups + qpLawHtml(arg, opts) +
    '<div class="qp-foot">' + lvSeg(arg) + '<p class="qp-lvnote" id="qplvnote">' + esc(lvNote(quizLv(arg), n, qpNotesOnly(sel))) + '</p>' +
      '<div class="qp-count"><div class="qp-count-l"><label for="qpn">Liczba pytań</label><span class="qp-hint" id="qpmax">' + qpMaxText(n, max, room) + '</span></div>' +
        '<div class="stepper"><button class="icon-btn" data-act="qpn" data-d="-1" aria-label="Mniej pytań"' + (n <= 1 ? ' disabled' : '') + '>−</button>' +
        '<input id="qpn" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="3" autocomplete="off" value="' + n + '" data-max="' + max + '" aria-describedby="qpmax">' +
        '<button class="icon-btn" data-act="qpn" data-d="1" aria-label="Więcej pytań"' + (n >= max ? ' disabled' : '') + '>+</button></div></div>' +
      '<div class="qp-go">' + (first ? '' : '<button class="btn sec" data-act="qpclose">Anuluj</button>') + '<button class="btn pri" data-act="quizgen" id="qpgo"' + (sel.size && room > 0 ? '' : ' disabled') + '>' + icon('cap') + 'Ułóż ' + n + ' ' + plural(n, 'pytanie', 'pytania', 'pytań') + '</button></div>' +
      '<p class="qp-note" id="qpcount">' + qpCount(sel) + '</p>' +
    '</div></section>';
}
function qpMaxText(n, max, room, over){
  if (room <= 0) return 'Masz już ' + QUIZ_MAX + ' pytań w zestawach – usuń stary zestaw, żeby zrobić miejsce';
  return (over ? '<b>Maksymalnie ' + max + '</b>' : 'Od 1 do ' + max) + (max < QUIZ_MAX ? ' – tyle jeszcze się zmieści' : '') +
    (n > QUIZ_BATCH ? '<br>partiami, ok.&nbsp;' + Math.ceil(n / QUIZ_BATCH) + '&nbsp;min' : '');
}
// the typed number: digits only, clamped to 1…max, the rest of the panel follows it
function qpSetN(v, typing){
  const inp = $('#qpn'); if (!inp) return;
  const max = +inp.dataset.max || QUIZ_MAX, raw = String(v).replace(/\D+/g, '');
  let n = parseInt(raw, 10), over = false;
  if (raw === '' && typing){ inp.value = ''; return; }
  if (!(n >= 1)) n = 1;
  if (n > max){ n = max; over = true; }
  inp.value = String(n); QPICK_N[qKey(VIEW.arg)] = n;
  const go = $('#qpgo'), m = $('#qpmax'), btns = document.querySelectorAll('[data-act=qpn]');
  if (go) go.innerHTML = icon('cap') + 'Ułóż ' + n + ' ' + plural(n, 'pytanie', 'pytania', 'pytań');
  if (m) m.innerHTML = qpMaxText(n, max, quizRoom(VIEW.arg), over);
  const ln = $('#qplvnote'); if (ln) ln.textContent = lvNote(quizLv(VIEW.arg), n, qpNotesOnly(quizPick(VIEW.arg).sel));
  btns.forEach(b => { b.disabled = +b.dataset.d < 0 ? n <= 1 : n >= max; });
}
function qpCount(sel){
  const n = sel.size; if (!n) return 'Zaznacz co najmniej jedno źródło.';
  return 'Zaznaczone: ' + n + ' ' + plural(n, 'źródło', 'źródła', 'źródeł');
}
const kindHead = {slides:'Prezentacja', book:'Podręcznik', law:'Ustawa'};
// the text sent to the model: each chosen source gets an even share of the budget
async function quizMixSource(arg, sel){
  const T = quizTarget(arg), q = T.store.quiz || {}, seen = isObj(q.seen) ? {...q.seen} : {};
  const lids = [...sel].filter(x => x.startsWith('L:')).map(x => x.slice(2)), mids = [...sel].filter(x => x.startsWith('M:')).map(x => x.slice(2));
  const lects = lids.map(id => LECT.find(l => l.id === id)).filter(Boolean).sort((a, b) => a.startedAt - b.startedAt);
  const mats = mids.map(id => MATS.find(m => m.id === id)).filter(m => m && matReady(m));
  const BUDGET = room(11000, 36000), PER = room(1600, 3000), share = Math.max(1800, Math.floor(BUDGET / Math.max(1, lects.length + mats.length)));
  const map = Object.create(null), parts = [];
  lects.forEach((L, i) => {
    const k = i + 1, body = studyReady(L) ? studyMd(L).replace(/\{W\}/g, '').replace(/\{@(\d+)\}/g, (m, n) => { if (!L.study.refs[+n]) return ''; const key = '@' + k + '.' + n; map[key] = [L.id, +n]; return '{' + key + '}'; }) : tidyNotes(L.notes || '');
    parts.push('## Wykład ' + fmtDate(L.startedAt) + (L.topic ? ': ' + L.topic : '') + '\n' + condenseNotes(body.replace(/^##/gm, '###'), share));
  });
  const lectText = lects.map(L => studyReady(L) ? studyPlain(L) : L.notes || '').join('\n').slice(0, 20000);
  let j = 0;
  for (const m of mats){
    let ch = (await matChunks([m.id])).filter(c => c.text && !(m.kind === 'slides' && (SKIP_SLIDE.test(fold(c.title || '')) || ((c.slide || c.page) === 1 && c.text.length < 160)))).sort((a, b) => (a.i || 0) - (b.i || 0));
    if (!ch.length) continue;
    const avg = ch.reduce((a, c) => a + Math.min(PER, c.text.length), 0) / ch.length, want = Math.max(1, Math.floor(share / (avg + 40)));
    let pick;
    if (ch.length <= want) pick = ch;
    else if (lectText.trim()){
      const cs = ch.map(c => ({...c, ks:new Set((c.k || '').split(' '))})), idf = makeIdf(cs.map(c => c.ks));
      pick = bestChunks(lectText, '', cs, idf, want).map(x => x.c);
      if (pick.length < want){ const have = new Set(pick.map(c => c.key)); pick.push(...ch.filter(c => !have.has(c.key)).slice(0, want - pick.length)); }
      pick.sort((a, b) => (a.i || 0) - (b.i || 0));
    } else {
      const from = (+seen[m.id] || 0) % ch.length;               // a big book: the next stretch each time
      pick = [...ch.slice(from), ...ch.slice(0, from)].slice(0, want); seen[m.id] = (from + want) % ch.length;
    }
    parts.push('## ' + kindHead[m.kind] + ' „' + m.name + '”\n' + pick.map(c => {
      const key = '@0.' + (++j), label = c.label || (m.kind === 'slides' ? 'slajd ' + c.i : '');
      map[key] = {own:{kind:m.kind, name:m.name, label, mid:m.id, key:c.key, x:c.text.slice(0, 500)}};
      return '### ' + label + (c.title ? ' – ' + c.title : c.head ? ' – ' + c.head : '') + ' {' + key + '}\n' + c.text.slice(0, PER);
    }).join('\n\n'));
  }
  return {src:parts.join('\n\n'), map, seen, from:mats.length ? 'mix' : lects.some(studyReady) ? 'study' : 'notes'};
}
async function makeQuiz(arg, over){   // over: {Q, n, plan, title} – the questions to check one lesson
  const T = quizTarget(arg), msg = $('#msg') || {};
  const n = over ? Math.max(1, Math.min(over.n, quizRoom(arg))) : quizN(arg);
  if (quizRoom(arg) <= 0){ msg.className = 'err'; msg.textContent = 'Masz już ' + QUIZ_MAX + ' pytań w zestawach – usuń stary zestaw, żeby zrobić miejsce.'; return; }
  const {sel, opts} = quizPick(arg);
  if (!over && opts.length && !sel.size){ msg.className = 'err'; msg.textContent = 'Zaznacz co najmniej jedno źródło.'; return; }
  const plain = !opts.length || (sel.size === 1 && arg.kind === 'lecture' && sel.has('L:' + arg.id)) ||
    (arg.kind === 'course' && [...sel].every(x => x.startsWith('L:')) && opts.filter(o => o.g === 'notes').every(o => sel.has(o.id)));
  const Q = over ? over.Q : plain ? quizSource(arg) : await quizMixSource(arg, sel), study = Q.from === 'study', mix = Q.from === 'mix';
  // questions already there stay: new ones from other sources add up (at most 60; the oldest never answered make room)
  const kept = quizCount(T.store.quiz) ? T.store.quiz.items : [];
  if (!Q.src.trim()){ msg.textContent = 'Brak notatek, z których można ułożyć pytania.'; return; }
  msg.className = 'mute'; msg.textContent = mix ? 'Układam pytania z wybranych źródeł…' : study ? 'Układam pytania z opracowania do nauki…' : 'Układam pytania…';
  // all questions stay; duplicates of ones already there are dropped. Each level is asked for separately, in batches
  // (15 easy or medium, 5 hard ones – long answers and a second request), each told which questions it must not repeat.
  const qk = t => fold(t).replace(/[^a-z0-9]+/g, ' ').trim();
  const have = new Set(kept.map(it => qk(it.q))), added = [], rej = [], lvSel = over ? 'mix' : quizLv(arg), plan = over ? over.plan(n) : lvPlan(lvSel, n), short = [];
  const head = mix ? 'Układam pytania z wybranych źródeł' : study ? 'Układam pytania z opracowania do nauki' : 'Układam pytania';
  let fail = null;
  outer: for (const [lv, cnt] of plan){
    let got = 0;
    for (let tries = 0; got < cnt && tries < Math.ceil(cnt / lvBatch(lv)) + (lv === 3 ? 1 : 2); tries++){
      const ask = lvAsk(lv, cnt - got);
      const prog = ' (' + LV_NAME[lv].toLowerCase() + (lv === 3 ? ', z drugim sprawdzeniem' : '') + ')' + (n > ask ? ' ' + added.length + ' z ' + n : '');
      msg.className = 'mute'; msg.textContent = head + prog + '…';
      const prev = [...kept, ...added];
      const avoid = prev.length ? '\n\nTe pytania już są, ułóż inne:\n' + prev.slice(lv === 3 ? -15 : -40).map(it => '- ' + it.q.slice(0, lv === 3 ? 90 : 140)).join('\n') : '';
      try {
        const fresh = (await levelBatch(lv, ask, Q, avoid, sec => { msg.textContent = head + prog + '… Czekam ' + sec + ' s na limit ' + limName(); }, rej)).filter(it => !have.has(qk(it.q)) && have.add(qk(it.q)));
        const use = fresh.slice(0, cnt - got); added.push(...use); got += use.length;
        if (!fresh.length && lv !== 3) break;
      } catch (e){ if (e.retry && tries < 4) continue; fail = e; break outer; }   // an unreadable reply: once more
    }
    if (got < cnt) short.push([lv, got, cnt]);
  }
  window.LV_LAST = {rej, plan, key:qKey(arg)};                      // what was dropped and why (tests, the live check)
  try {
    if (!added.length) throw fail || new Error('Model nie zwrócił pytań. Spróbuj jeszcze raz.');
    const keep = [...kept], sets = kept.length ? qsets(T.store.quiz) : [];      // nothing is dropped: every question is in a set
    const room = Math.max(0, QUIZ_MAX - keep.length), use = added.slice(0, room);
    for (const it of use) it.id = newQid();
    const title = over && over.title ? over.title.slice(0, 80) : setName(sets), sid = newQid();
    const nq = {at:Date.now(), from:kept.length && T.store.quiz.from !== Q.from ? 'mix' : Q.from, items:[...keep, ...use], pick:over ? (kept.length && Array.isArray(T.store.quiz.pick) ? T.store.quiz.pick : []) : [...sel], n:over && kept.length ? T.store.quiz.n || n : n, lv:over && kept.length ? T.store.quiz.lv || lvSel : lvSel,
      sets:[...sets, {id:sid, title, at:Date.now(), ids:use.map(it => it.id), runs:[]}]};
    const seen = Q.seen || (T.store.quiz && T.store.quiz.seen); if (seen && Object.keys(seen).length) nq.seen = seen;
    T.store.quiz = nq; QPICK_OPEN[qKey(arg)] = false; await T.save(); render();
    const hard = short.find(x => x[0] === 3);
    const why = use.length < n ? (fail ? ' Przerwane: ' + (fail.message || 'błąd') + '. Pozostałe ułożysz później („Nowe pytania”).' : hard ? ' Trudnych wyszło ' + hard[1] + ' z ' + hard[2] + ' – reszta nie przeszła sprawdzenia.' : ' Więcej różnych pytań z tych źródeł nie wyszło.') : '';
    toast('Nowy zestaw „' + title + '”: ' + use.length + (use.length < n ? ' z ' + n + ' ' + plural(n, 'pytania', 'pytań', 'pytań') : ' ' + plural(use.length, 'pytanie', 'pytania', 'pytań')) + '.' + why, 7000);
    return sid;
  } catch (e){ const m = $('#msg'); if (m){ m.className = 'err'; m.textContent = 'Nie udało się: ' + (e instanceof SyntaxError ? 'odpowiedź modelu była nieczytelna. Spróbuj jeszcze raz.' : e.message); } }
}
// sources of an answer: [lecture id, index into that lecture's study refs]
const quizRefs = it => [...(Array.isArray(it.r) ? it.r : []).map(([lid, n]) => { const L = LECT.find(l => l.id === lid), r = L && L.study && L.study.refs[n]; return r && Object.hasOwn(MAT_KIND, r.kind) ? {lid, n, r} : null; }),
  ...(Array.isArray(it.s) ? it.s : []).map(r => r && Object.hasOwn(MAT_KIND, r.kind) ? {own:true, r} : null)].filter(Boolean);
const QSRC = [];      // sources kept on the question itself, for the chips drawn in this render
const refText = r => MAT_KIND[r.kind].lab + ' „' + r.name + '”, ' + r.label;
function quizSrcHtml(it){
  const rs = quizRefs(it); if (!rs.length) return '';
  return '<div class="q-src">' + rs.map(x => '<button class="src-chip k-' + x.r.kind + '" ' + (x.own ? 'data-act="qsrc" data-i="' + (QSRC.push(x.r) - 1) + '"' : 'data-act="src" data-id="' + esc(x.lid) + '" data-r="' + x.n + '"') + ' aria-label="Źródło: ' + esc(x.r.name + ', ' + x.r.label) + '">' + icon(MAT_KIND[x.r.kind].ic) + esc(REF_LAB(x.r)) + '</button>').join('') + '</div>';
}
function quizMd(arg){
  const T = quizTarget(arg), F = arg.set ? setFind(arg) : null;
  return '# Powtórka: ' + T.title + (F ? ' – ' + F.S.title : '') + '\n\n*' + T.sub + '*\n\n' + viewItems(arg).map((it, i) => { const rs = quizRefs(it); return '## ' + (i + 1) + '. ' + it.q + (it.lv ? ' *(' + LV_NAME[it.lv].toLowerCase() + ')*' : '') + '\n' + it.a + (it.b ? '\n\n**Pułapka:** ' + it.b : '') + (rs.length ? '\n\n*Źródło: ' + rs.map(x => refText(x.r)).join('; ') + '*' : ''); }).join('\n\n');
}

/* ---------- lessons (v.71): flashcards that teach instead of test ---------- */
// "Nowy zestaw fiszek" → "Do nauki" cuts the chosen material into short lessons (3–6 ideas each). A lesson is made by the
// model when it is first opened (the next one is prepared in the background meanwhile): a "Poznaj" card explains one idea
// (in plain words, the definition from the notes, what to remember, an example, why, a memory hook), then easy exercises
// with a hint (a gap to fill from a word bank, pairs). Nothing is graded and nothing goes to the review: "Nie rozumiem"
// sends the card to the end of the lesson, where it comes back explained more simply. Stored per lecture or subject in
// store.learn = {kits:[{id, title, at, from, lessons:[{id, title, src, map, cards, made, done, doneAt}]}]}.
const LEARN_KITS = 30, LEARN_LESSONS = 24;
const SYS_LEARN = `Jesteś korepetytorem studenta prawa. Z podanego materiału przygotuj jedną krótką lekcję, która ma go nauczyć tego, co jest w materiale. To nie jest sprawdzian: najpierw tłumaczysz, potem dajesz łatwe ćwiczenie, które utrwala to, co student przed chwilą przeczytał.

Treść:
- Wybierz od 3 do 6 najważniejszych pojęć, instytucji albo zasad z materiału, w kolejności z materiału. Lepiej mniej i dokładnie.
- Twierdzenia prawne (definicje, przepisy, przesłanki, terminy, skutki, wyjątki) bierz wyłącznie z materiału. Niczego nie dopisuj z własnej wiedzy. Przykład i skojarzenie możesz wymyślić, ale nie mogą dodawać nowych reguł.
- Jeśli po zdaniach w materiale stoją znaczniki źródeł w klamrach, np. {@3} albo {@2.7}, przy każdym pojęciu w polu "src" podaj znaczniki, z których wziąłeś jego treść, bez klamer (np. "@2.7"). Do tekstów znaczników nie przepisuj.
- Pomiń części „Nie omówiono na zajęciach” i twierdzenia oznaczone {?}, chyba że materiał nie ma nic innego.

Styl (student ma rozumieć od razu):
- Pisz prostą polszczyzną, w drugiej osobie, krótkimi zdaniami, tak jak dobry korepetytor tłumaczy przy stole.
- Każde zdanie ma wnosić nową informację. Bez wstępów („Przyjrzyjmy się”, „Warto wiedzieć”, „Pamiętaj, że”), bez zdań, które powtarzają poprzednie innymi słowami, bez podsumowań na końcu.
- Nie używaj konstrukcji „to nie X, ale Y” ani „nie tylko X, ale także Y”, chyba że student naprawdę mógłby pomylić X z Y.
- Nie wyliczaj na siłę trzech rzeczy. Wylicz tyle, ile jest w materiale.
- Nie łącz zdań myślnikiem. Użyj kropki, przecinka albo dwukropka. Półpauza zostaje tylko w zakresach, np. „art. 84–88”.
- Bez nadętych słów: „kluczowy”, „fundamentalny”, „istotną rolę odgrywa”, „stanowi”, „pełni funkcję”, „w kontekście”. Pisz „jest”, „ma”, „chroni”.
- Bez pogrubień, wykrzykników i emoji.
- Przykład ma być konkretny: osoba z imieniem, konkretna sytuacja, liczby, jeśli pasują (np. „Ania podpisuje umowę o pracę w sklepie…”).

Pola pojęcia ("learn"):
- "title": nazwa pojęcia, 1–6 słów.
- "plain": 1–2 zdania po ludzku, o co chodzi. Bez żargonu; jeśli termin jest konieczny, od razu go wyjaśnij.
- "def": definicja albo treść przepisu tak, jak jest w materiale, dosłownie albo prawie dosłownie. Pusty tekst, jeśli materiał jej nie ma.
- "keys": 0–4 krótkie hasła do zapamiętania (cechy, przesłanki, elementy), każde do 6 słów. Tylko to, co materiał wymienia.
- "ex": przykład z życia w 1–3 zdaniach, który pokazuje pojęcie w działaniu.
- "why": 1–2 zdania, dlaczego tak jest albo do czego to służy. Tylko jeśli wynika z materiału, inaczej pusty tekst.
- "hook": jedno zdanie skojarzenia, które pomaga zapamiętać (obraz, porównanie). Pusty tekst, jeśli nie ma dobrego.
- "alt": to samo wyjaśnione jeszcze prościej i innym przykładem, dla kogoś, kto po pierwszym wyjaśnieniu nie zrozumiał. 2–3 zdania.
- "src": lista znaczników.

Luki ("gaps"), do każdego pojęcia jedna:
- "c": numer pojęcia (od 1), którego dotyczy.
- "text": jedno zdanie z treści pojęcia z dokładnie jedną luką zapisaną jako ___ (trzy podkreślniki). Luka zastępuje słowo albo krótkie wyrażenie, które naprawdę trzeba zapamiętać, a nie słowo oczywiste z kontekstu.
- "ans": brakujące słowo albo wyrażenie (1–4 słowa) w formie pasującej do zdania.
- "opts": 2 albo 3 błędne odpowiedzi w tej samej formie gramatycznej, wiarygodne (np. sąsiednie pojęcie z lekcji), ale jednoznacznie złe.
- "hint": podpowiedź, która naprowadza, ale nie zdradza odpowiedzi.
- "why": jedno zdanie, dlaczego to ta odpowiedź.

Pary ("pairs"): jeśli w lekcji są co najmniej 3 rzeczy, które łączą się w pary (pojęcie i cecha, przepis i treść, instytucja i skutek), dodaj jedno ćwiczenie z 3–5 parami, każdy tekst do 8 słów. Jeśli nic się nie łączy, zostaw pustą listę.

"title" lekcji: 2–6 słów, o czym jest.

Zwróć wyłącznie JSON:
{"title":"…","learn":[{"title":"…","plain":"…","def":"…","keys":["…"],"ex":"…","why":"…","hook":"…","alt":"…","src":["@1"]}],"gaps":[{"c":1,"text":"… ___ …","ans":"…","opts":["…","…"],"hint":"…","why":"…"}],"pairs":[{"hint":"…","items":[["…","…"]]}]}`;
const learnOf = T => { const v = T && T.store.learn; return isObj(v) && Array.isArray(v.kits) ? v : null; };
const kitName = kits => 'Nauka ' + (kits.reduce((m, k) => { const x = /^Nauka (\d+)$/.exec(k.title); return x ? Math.max(m, +x[1]) : m; }, 0) + 1);
// the material cut into lessons: by its headings, small parts joined, long ones cut between paragraphs (about 1–3 thousand characters)
function learnSplit(src){
  const secs = []; let cur = null, h2 = '';
  for (const l of String(src).split('\n')){
    const m = /^(#{2,3})\s+(.*)$/.exec(l);
    if (m){ const head = m[2].replace(/\{[^{}]*\}/g, '').trim(); if (m[1] === '##') h2 = head; cur = {head, ctx:m[1] === '###' ? h2 : '', lines:[l]}; secs.push(cur); }
    else { if (!cur){ cur = {head:'', ctx:'', lines:[]}; secs.push(cur); } cur.lines.push(l); }
  }
  const out = []; let acc = null;
  const close = () => { if (acc && acc.len) out.push(acc); acc = null; };
  for (const s of secs){
    const t = s.lines.join('\n').trim(), body = t.replace(/^#.*$/gm, '').trim();
    if (body.length < 40){ if (acc){ acc.text += '\n\n' + t; } continue; }
    if (acc && acc.len + body.length > 3200 && acc.len >= 900) close();
    if (!acc) acc = {title:s.head || s.ctx || '', text:'', len:0};
    acc.text += (acc.text ? '\n\n' : '') + (s.ctx && !acc.text.includes('## ' + s.ctx + '\n') && !t.startsWith('## ') ? '## ' + s.ctx + '\n' : '') + t; acc.len += body.length;
  }
  close();
  const res = [];
  for (const L of out){
    if (L.text.length <= 4500){ res.push(L); continue; }
    const paras = L.text.split(/\n{2,}/); let part = '', n = 1;
    for (const p of paras){ if (part && part.length + p.length > 3000){ res.push({title:L.title + (L.title ? ' (cz. ' + n + ')' : ''), text:part}); n++; part = ''; } part += (part ? '\n\n' : '') + p; }
    if (part) res.push({title:L.title + (L.title && n > 1 ? ' (cz. ' + n + ')' : ''), text:part});
  }
  return res.slice(0, LEARN_LESSONS);
}
const lnStrip = t => String(t || '').replace(/\{@[\d.]+\}|\{\?\}|\{W\}/g, '').replace(/\*\*/g, '').replace(/\s+([.,;:])/g, '$1').replace(/\s{2,}/g, ' ').trim();
function lnRefs(o, src, map){
  const keys = (Array.isArray(src) ? src : [src]).map(String).map(t => { const m = /(\d+(?:\.\d+)?)/.exec(t); return m ? '@' + m[1] : ''; }).filter(k => map[k]);
  const r = [...new Set(keys)].slice(0, 3).map(k => map[k]), lr = r.filter(Array.isArray), own = r.filter(x => !Array.isArray(x)).map(x => x.own);
  if (lr.length) o.r = lr; if (own.length) o.s = own;
  return o;
}
// the model's lesson → cards in the order of learning: two ideas, their gaps, two more ideas, their gaps…, pairs at the end
function learnBuild(out, map){
  const a = out.indexOf('{'), b = out.lastIndexOf('}'); const j = JSON.parse(out.slice(a, b + 1));
  const s = (x, n) => lnStrip(x).slice(0, n);
  const learns = (Array.isArray(j.learn) ? j.learn : []).map(x => {
    if (!isObj(x) || !s(x.title, 100) || !s(x.plain, 700)) return null;
    const o = {t:'learn', title:s(x.title, 100), plain:s(x.plain, 700)};
    for (const [k, n] of [['def', 900], ['ex', 600], ['why', 500], ['hook', 300], ['alt', 800]]){ const v = s(x[k], n); if (v) o[k] = v; }
    const keys = (Array.isArray(x.keys) ? x.keys : []).map(k => s(k, 80)).filter(Boolean).slice(0, 5); if (keys.length) o.keys = keys;
    return lnRefs(o, x.src, map);
  }).filter(Boolean).slice(0, 8);
  if (!learns.length) throw new Error('Model nie zwrócił lekcji.');
  const gaps = (Array.isArray(j.gaps) ? j.gaps : []).map(x => {
    if (!isObj(x)) return null;
    const text = s(x.text, 400).replace(/_{3,}/g, '___'), ans = s(x.ans, 60);
    if (!ans || text.split('___').length !== 2) return null;
    const opts = [...new Set((Array.isArray(x.opts) ? x.opts : []).map(o => s(o, 60)).filter(o => o && fold(o) !== fold(ans)))].slice(0, 3);
    if (opts.length < 1) return null;
    const o = {t:'gap', text, ans, opts, c:Math.max(0, Math.min(learns.length - 1, (parseInt(x.c, 10) || 1) - 1))};
    const h = s(x.hint, 200), w = s(x.why, 400); if (h) o.hint = h; if (w) o.why = w;
    return o;
  }).filter(Boolean);
  const pairs = (Array.isArray(j.pairs) ? j.pairs : []).map(x => {
    const items = (isObj(x) && Array.isArray(x.items) ? x.items : []).filter(p => Array.isArray(p) && s(p[0], 90) && s(p[1], 90)).map(p => [s(p[0], 90), s(p[1], 90)]).slice(0, 5);
    if (items.length < 3 || new Set(items.map(p => fold(p[1]))).size !== items.length) return null;
    const o = {t:'pairs', items}; const h = s(x.hint, 200); if (h) o.hint = h; return o;
  }).filter(Boolean).slice(0, 1);
  const cards = [];
  for (let i = 0; i < learns.length; i += 2){
    const grp = learns.slice(i, i + 2), at = cards.length;
    grp.forEach(l => cards.push(l));
    gaps.filter(g => g.c >= i && g.c < i + 2).forEach(g => cards.push({...g, c:at + (g.c - i)}));
  }
  cards.push(...pairs);
  return {title:s(j.title, 80), cards};
}
const LN_BUSY = Object.create(null);
const lnKey = (arg, id) => qKey(arg) + '#' + id;
function lnFind(arg, kid, lid){
  const T = quizTarget(arg), V = learnOf(T), K = V && V.kits.find(k => k.id === kid), Ls = K && lid ? K.lessons.find(x => x.id === lid) : null;
  return K ? {T, V, K, Ls} : null;
}
// make one lesson (once; a second call waits for the first)
function lnGen(arg, kid, lid){
  const key = lnKey(arg, lid);
  if (LN_BUSY[key]) return LN_BUSY[key];
  const p = (async () => {
    const F = lnFind(arg, kid, lid); if (!F || !F.Ls) throw new Error('Tej lekcji już nie ma.');
    if (F.Ls.cards) return F.Ls;
    const i = F.K.lessons.indexOf(F.Ls), before = F.K.lessons.slice(0, i).map(x => x.title).filter(Boolean);
    const user = 'Lekcja ' + (i + 1) + ' z ' + F.K.lessons.length + '.' + (before.length ? ' Wcześniejsze lekcje: ' + before.join('; ') + '. Nie powtarzaj ich pojęć, chyba że materiał tej lekcji je rozwija.' : '') + '\n\nMateriał:\n' + F.Ls.src;
    let res = null, err = null;
    for (let t = 0; t < 2 && !res; t++){
      const out = await chat(SYS_LEARN, user, sec => { const m = $('#lnmsg'); if (m) m.textContent = 'Czekam ' + sec + ' s na limit ' + limName() + '…'; }, {out:6000});
      try { res = learnBuild(out, F.Ls.map || {}); } catch (e){ err = e; }
    }
    if (!res) throw err instanceof SyntaxError || !err ? new Error('odpowiedź modelu była nieczytelna. Spróbuj jeszcze raz.') : err;
    const G = lnFind(arg, kid, lid); if (!G || !G.Ls) throw new Error('Tej lekcji już nie ma.');
    G.Ls.cards = res.cards; if (res.title) G.Ls.title = res.title; G.Ls.made = Date.now();
    await G.T.save();
    return G.Ls;
  })();
  LN_BUSY[key] = p;
  p.finally(() => { delete LN_BUSY[key]; if (VIEW.name === 'learn' && !LEARN.key) render(); }).catch(() => {});
  return p;
}
// the next lesson not made yet is prepared while this one is being read
function lnPrefetch(arg, kid, lid){
  const F = lnFind(arg, kid, lid); if (!F) return;
  const i = F.K.lessons.indexOf(F.Ls), nx = F.K.lessons.slice(i + 1).find(x => !x.cards);
  if (nx && nx === F.K.lessons[i + 1]) lnGen(arg, kid, nx.id).catch(() => {});
}
async function learnMake(arg){
  const T = quizTarget(arg), msg = $('#msg') || {};
  const {sel, opts} = quizPick(arg);
  if (opts.length && !sel.size){ msg.className = 'err'; msg.textContent = 'Zaznacz co najmniej jedno źródło.'; return; }
  const plain = !opts.length || (sel.size === 1 && arg.kind === 'lecture' && sel.has('L:' + arg.id)) ||
    (arg.kind === 'course' && [...sel].every(x => x.startsWith('L:')) && opts.filter(o => o.g === 'notes').every(o => sel.has(o.id)));
  const Q = plain ? quizSource(arg) : await quizMixSource(arg, sel);
  const parts = learnSplit(Q.src || '');
  if (!parts.length){ msg.className = 'err'; msg.textContent = 'W wybranych źródłach nie ma tekstu, z którego da się zrobić lekcję.'; return; }
  const V = learnOf(T) || (T.store.learn = {kits:[]});
  const kit = {id:newQid(), title:kitName(V.kits), at:Date.now(), from:Q.from, lessons:parts.map((p, i) => {
    const used = Object.create(null); (p.text.match(/\{@[\d.]+\}/g) || []).forEach(m => { const k = m.slice(1, -1); if (Q.map[k]) used[k] = Q.map[k]; });
    return {id:newQid(), title:p.title || 'Lekcja ' + (i + 1), src:p.text.slice(0, 9000), map:used};
  })};
  V.kits.push(kit); if (V.kits.length > LEARN_KITS) V.kits.splice(0, V.kits.length - LEARN_KITS);
  QPICK_OPEN[qKey(arg)] = false; QKIND[qKey(arg)] = 'test';
  await T.save();
  toast('„' + kit.title + '”: ' + kit.lessons.length + ' ' + plural(kit.lessons.length, 'lekcja', 'lekcje', 'lekcji') + '. Pierwszą już przygotowuję.', 5000);
  lnGen(arg, kit.id, kit.lessons[0].id).catch(e => { const m = $('#lnmsg'); if (m){ m.className = 'err'; m.textContent = 'Nie udało się przygotować lekcji: ' + e.message; } });
  go('learn', {...setPool(arg), kit:kit.id});   // after lnGen started: the list shows the first lesson as being prepared
}
// the archive card on the "Powtórka" screen
function kitCard(arg, K, sub, from){
  const n = K.lessons.length, d = K.lessons.filter(x => x.done).length;
  return '<button class="set-card" data-act="learn"' + (arg.kind === 'lecture' ? ' data-kind="lecture" data-id="' + esc(arg.id) + '"' : ' data-kind="course" data-c="' + esc(arg.course) + '"') + ' data-k="' + esc(K.id) + '"' + (from ? ' data-from="' + esc(from) + '"' : '') + '>' +
    '<span class="set-ic ln-ic">' + icon('bulb') + '</span><span class="set-txt">' + (sub ? '<small class="set-sub">' + esc(sub) + '</small>' : '') + '<b>' + esc(K.title) + '</b><small>' + n + ' ' + plural(n, 'lekcja', 'lekcje', 'lekcji') + ' · ' + (d ? 'ukończone ' + d : 'jeszcze nie zaczęta') + '</small>' +
    '<span class="set-prog" aria-label="Ukończone: ' + d + ' z ' + n + '"><i style="width:' + pctOf(d, n) + '%"></i></span></span>' + icon('next') + '</button>';
}
function learnHtml(arg){
  const own = (learnOf(quizTarget(arg)) || {kits:[]}).kits, out = [];
  const cards = own.slice().reverse().map(K => kitCard(arg, K, '', ''));
  if (arg.kind === 'course') for (const L of LECT.filter(L => L.course === arg.course && !isTalk(L))){ const V = learnOf({store:L}); if (V) cards.push(...V.kits.slice().reverse().map(K => kitCard({kind:'lecture', id:L.id}, K, L.topic || fmtDate(L.startedAt), arg.course))); }
  if (cards.length) out.push('<div class="sec-head set-head"><h2>Lekcje do nauki</h2><span class="mute">' + cards.length + '</span></div><div class="set-list">' + cards.join('') + '</div>');
  return out.join('');
}

/* the lesson being learnt */
const LEARN = {key:'', kit:'', les:'', q:[], i:0, st:null, nope:0, fin:false};
function lnStart(arg, kid, lid){
  const F = lnFind(arg, kid, lid); if (!F || !F.Ls || !F.Ls.cards) return false;
  Object.assign(LEARN, {key:lnKey(arg, lid), kit:kid, les:lid, q:F.Ls.cards.map((c, i) => ({i, alt:false, n:0})), i:0, st:null, nope:0, fin:false});
  lnPrefetch(arg, kid, lid);
  return true;
}
const lnPart = (lab, html) => html ? '<div class="ln-part"><span class="ln-lab">' + lab + '</span>' + html + '</div>' : '';
function lnCardHtml(F, e){
  const c = F.Ls.cards[e.i], st = LEARN.st || (LEARN.st = {});
  const learns = F.Ls.cards.filter(x => x.t === 'learn'), li = learns.indexOf(c);
  if (c.t === 'learn'){
    return '<div class="fc-wrap ln-wrap"><div class="mini-h">' + icon('bulb') + (e.alt ? 'Jeszcze raz, prościej' : 'Poznaj · ' + (li + 1) + ' z ' + learns.length) + '</div>' +
      '<div class="sx-card ln-card"><h2 class="ln-title">' + esc(c.title) + '</h2>' +
      (e.alt && c.alt ? lnPart('Inaczej', '<p>' + esc(c.alt) + '</p>') : '') +
      lnPart('Po ludzku', '<p>' + esc(c.plain) + '</p>') + lnPart('Z notatek', c.def && '<p>' + esc(c.def) + '</p>') +
      lnPart('Zapamiętaj', c.keys && '<p class="ln-keys">' + c.keys.map(esc).join(' · ') + '</p>') +
      (c.ex ? '<div class="ln-ex"><span class="ln-lab">Przykład</span><p>' + esc(c.ex) + '</p></div>' : '') +
      lnPart('Dlaczego tak?', c.why && '<p>' + esc(c.why) + '</p>') + lnPart('Skojarzenie', c.hook && '<p>' + esc(c.hook) + '</p>') + quizSrcHtml(c) + '</div>' +
      '<div class="ln-btns"><button class="btn sec" data-act="lnno">Nie rozumiem</button><button class="btn pri" data-act="lnok">' + icon('check') + 'Rozumiem</button></div></div>';
  }
  if (c.t === 'gap'){
    if (!st.words) st.words = shuffle([c.ans, ...c.opts]);
    st.picked = st.picked || [];
    const [x, y] = c.text.split('___'), shown = st.done || st.reveal ? c.ans : st.picked[st.picked.length - 1] || '';
    const gap = '<span class="ln-gap' + (st.done ? ' ok' : st.reveal ? ' rev' : shown ? ' bad' : '') + '">' + (shown ? esc(shown) : '&nbsp;') + '</span>';
    const about = F.Ls.cards[c.c];
    return '<div class="fc-wrap ln-wrap' + (st.calm ? ' ln-calm' : '') + '"><div class="mini-h">' + icon('edit') + 'Utrwal · uzupełnij lukę</div>' +
      '<div class="sx-card ln-card' + (st.done ? ' is-ok' : st.reveal ? ' is-bad' : '') + '"><p class="ln-sent">' + esc(x) + gap + esc(y) + '</p>' +
      (c.hint && !st.done && !st.reveal ? '<p class="ln-hint">' + icon('bulb') + '<span>' + esc(c.hint) + '</span></p>' : '') +
      '<div class="ln-bank">' + st.words.map(w => '<button class="sx-opt ln-w' + ((st.done || st.reveal) && w === c.ans ? ' ok' : st.picked.includes(w) && w !== c.ans ? ' bad' : '') + '" data-act="lngap" data-w="' + esc(w) + '"' + (st.done || st.reveal || st.picked.includes(w) ? ' disabled' : '') + '>' + esc(w) + '</button>').join('') + '</div>' +
      (st.done ? '<div class="sx-res ok">' + icon('check') + 'Tak.</div>' + (c.why ? '<p class="sx-ans">' + esc(c.why) + '</p>' : '')
        : st.reveal ? '<div class="sx-res bad">Odpowiedź: ' + esc(c.ans) + '</div>' + (c.why ? '<p class="sx-ans">' + esc(c.why) + '</p>' : '') + '<p class="ln-note">Ta luka wróci na końcu lekcji.</p>'
        : st.picked.length ? '<p class="ln-try">Jeszcze nie. ' + (about && about.t === 'learn' ? 'Przypomnij sobie: ' + esc(about.plain) : 'Spróbuj jeszcze raz.') + '</p>' : '') +
      (st.done || st.reveal ? '<button class="btn pri wide sx-next" data-act="lnnext">Dalej</button>' : '') + '</div></div>';
  }
  // pairs: tap the left one, then its match on the right
  if (!st.right) st.right = shuffle(c.items.map((p, k) => k));
  st.ok = st.ok || [];
  const all = st.ok.length === c.items.length;
  return '<div class="fc-wrap ln-wrap' + (st.calm ? ' ln-calm' : '') + '"><div class="mini-h">' + icon('shuffle') + 'Utrwal · połącz w pary</div><div class="sx-card ln-card' + (all ? ' is-ok' : '') + '">' +
    (c.hint ? '<p class="ln-hint">' + icon('bulb') + '<span>' + esc(c.hint) + '</span></p>' : '') +
    '<div class="mx"><div class="mx-col">' + c.items.map((p, k) => '<button class="mx-q' + (st.ok.includes(k) ? ' ok' : st.sel === k ? ' sel' : st.miss === k ? ' bad' : '') + '" data-act="lnpl" data-i="' + k + '"' + (st.ok.includes(k) ? ' disabled' : '') + '>' + esc(p[0]) + '</button>').join('') + '</div>' +
    '<div class="mx-col">' + st.right.map(k => '<button class="mx-a' + (st.ok.includes(k) ? ' ok' : '') + '" data-act="lnpr" data-i="' + k + '"' + (st.ok.includes(k) ? ' disabled' : '') + '>' + esc(c.items[k][1]) + '</button>').join('') + '</div></div>' +
    (all ? '<div class="sx-res ok">' + icon('check') + 'Wszystkie pary.</div><button class="btn pri wide sx-next" data-act="lnnext">Dalej</button>'
      : '<p class="ln-note">' + (st.miss !== undefined && st.miss !== null ? 'To nie ta para. Spróbuj jeszcze raz.' : st.sel !== undefined && st.sel !== null ? 'Teraz stuknij pasującą odpowiedź po prawej.' : 'Stuknij pojęcie po lewej, potem jego parę po prawej.') + '</p>') + '</div></div>';
}
function shuffle(a){ a = a.slice(); for (let i = a.length - 1; i > 0; i--){ const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
// the next card; at the end the lesson is marked as done
async function lnNext(arg){
  LEARN.i++; LEARN.st = null; RENDER_STILL = true;
  if (LEARN.i >= LEARN.q.length){
    LEARN.fin = true;
    const F = lnFind(arg, LEARN.kit, LEARN.les); if (F && F.Ls){ F.Ls.done = true; F.Ls.doneAt = Date.now(); await F.T.save(); }
  }
  render();
}
function vLearn(arg){
  const F = lnFind(arg, arg.kit), P = setPool(arg), from = arg.from ? {kind:'course', course:arg.from} : P;
  const backTo = '<button class="back" data-act="quiz"' + (from.kind === 'course' ? ' data-kind="course" data-c="' + esc(from.course) + '"' : ' data-kind="lecture" data-id="' + esc(from.id) + '"') + '>' + icon('back') + 'Powtórka</button>';
  if (!F) return '<header class="top">' + backTo + '</header><section class="panel notice"><p>Tych lekcji już nie ma.</p></section>';
  const {T, K} = F, head = '<div class="eyebrow">' + esc(T.title) + '</div>';
  const Ls = LEARN.key && LEARN.kit === K.id ? K.lessons.find(x => x.id === LEARN.les) : null;
  if (Ls && Ls.cards){
    const G = {...F, Ls}, i = K.lessons.indexOf(Ls);
    const top = '<header class="top"><button class="back" data-act="lnstop">' + icon('back') + (LEARN.fin ? 'Lekcje' : 'Przerwij') + '</button></header>' + head + '<h1 class="page-title" style="margin-top:4px">' + esc(Ls.title) + '</h1>';
    if (LEARN.fin){
      const learnt = Ls.cards.filter(c => c.t === 'learn'), nx = K.lessons[i + 1];
      return top + '<section class="panel ln-fin"><div class="ln-fin-ic">' + icon('check') + '</div><h2>Lekcja skończona</h2><p>' + (learnt.length === 1 ? 'Poznałeś jedno pojęcie:' : 'Poznałeś ' + learnt.length + ' ' + plural(learnt.length, 'pojęcie', 'pojęcia', 'pojęć') + ':') + '</p>' +
        '<ul class="ln-done">' + learnt.map(c => '<li>' + icon('check') + '<span>' + esc(c.title) + '</span></li>').join('') + '</ul>' +
        (LEARN.nope ? '<p class="help">Do ' + LEARN.nope + ' ' + plural(LEARN.nope, 'pojęcia', 'pojęć', 'pojęć') + ' wracałeś jeszcze raz. Jeśli coś nadal jest niejasne, zapytaj o to w „Zapytaj o ten wykład”.</p>' : '') +
        '<div class="set-btns">' + (nx ? '<button class="btn pri wide" data-act="lnopen" data-l="' + esc(nx.id) + '">' + icon('next') + 'Następna lekcja: ' + esc(nx.title) + '</button>' : '<p class="ln-all">To była ostatnia lekcja z „' + esc(K.title) + '”.</p>') +
        '<button class="btn ' + (nx ? 'sec' : 'pri') + ' wide" data-act="lncheck" data-l="' + esc(Ls.id) + '">' + icon('cap') + 'Sprawdź się z tej lekcji</button>' +
        '<button class="btn ghost wide" data-act="lnopen" data-l="' + esc(Ls.id) + '">Jeszcze raz tę lekcję</button></div><div id="msg" class="mute" style="margin-top:10px"></div></section>';
    }
    const e = LEARN.q[LEARN.i];
    const dots = '<div class="ln-dots" role="progressbar" aria-valuemin="0" aria-valuemax="' + LEARN.q.length + '" aria-valuenow="' + LEARN.i + '" aria-label="Postęp lekcji">' + LEARN.q.map((x, k) => '<i class="' + (k < LEARN.i ? 'on' : k === LEARN.i ? 'cur' : '') + '"></i>').join('') + '</div>';
    return top + dots + lnCardHtml(G, e);
  }
  const n = K.lessons.length, d = K.lessons.filter(x => x.done).length, nextL = K.lessons.find(x => !x.done) || K.lessons[0];
  const rows = K.lessons.map((x, k) => {
    const busy = !!LN_BUSY[lnKey(arg, x.id)], cnt = x.cards ? x.cards.filter(c => c.t === 'learn').length : 0;
    const state = x.done ? '<span class="ln-state ok">' + icon('check') + 'ukończona</span>' : busy ? '<span class="ln-state"><i class="ln-spin"></i>przygotowuję</span>' : x.cards ? '<span class="ln-state">' + cnt + ' ' + plural(cnt, 'pojęcie', 'pojęcia', 'pojęć') + '</span>' : '<span class="ln-state mute">przygotuję po otwarciu</span>';
    return '<button class="ln-row' + (x.done ? ' done' : '') + '" data-act="lnopen" data-l="' + esc(x.id) + '"><span class="ln-num">' + (k + 1) + '</span><span class="ln-rt"><b>' + esc(x.title) + '</b>' + state + '</span>' + icon('next') + '</button>';
  }).join('');
  return '<header class="top">' + backTo + '</header>' + head + '<h1 class="page-title" style="margin-top:4px">' + esc(K.title) + '</h1>' +
    '<p class="set-meta">' + n + ' ' + plural(n, 'lekcja', 'lekcje', 'lekcji') + ' · ukończone ' + d + ' · ' + esc(fmtDay(K.at || Date.now())) + '</p>' +
    '<section class="panel set-start"><button class="btn pri wide" data-act="lnopen" data-l="' + esc(nextL.id) + '">' + icon('bulb') + (d === n ? 'Powtórz lekcję 1' : d ? 'Dalej: lekcja ' + (K.lessons.indexOf(nextL) + 1) : 'Zacznij lekcję 1') + '</button>' +
    '<p class="help">Każda lekcja najpierw tłumaczy kilka pojęć, potem daje łatwe ćwiczenia z podpowiedzią. Nic tu nie jest oceniane. Sprawdzić się możesz na końcu lekcji.</p><p id="lnmsg" class="mute"></p></section>' +
    '<div class="sec-head set-head"><h2>Lekcje</h2></div><div class="ln-list">' + rows + '</div>' +
    '<div class="row-btns" style="margin-top:12px"><button class="btn ghost sm" data-act="lndel">Usuń lekcje</button></div>';
}
// open a lesson: made first if needed (the screen says so), then started
async function lnOpen(arg, lid){
  const F = lnFind(arg, arg.kit, lid); if (!F || !F.Ls) return;
  if (!F.Ls.cards){
    LEARN.key = ''; render();
    const m = $('#lnmsg'); if (m){ m.className = 'mute'; m.textContent = 'Przygotowuję lekcję „' + F.Ls.title + '”… To zwykle zajmuje pół minuty.'; m.scrollIntoView({block:'center', behavior:'smooth'}); }
    try { await lnGen(arg, arg.kit, lid); }
    catch (e){ const m2 = $('#lnmsg'); if (m2){ m2.className = 'err'; m2.textContent = 'Nie udało się przygotować lekcji: ' + e.message; } return; }
    if (VIEW.name !== 'learn' || VIEW.arg.kit !== arg.kit) return;
  }
  if (lnStart(arg, arg.kit, lid)){ NAV_ANIM = 'fwd'; render(); window.scrollTo(0, 0); }
}

/* ================= calendar ================= */
const pad2 = n => String(n).padStart(2, '0');
const ymd = d => d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
const todayYmd = () => ymd(new Date());
const evDate = s => new Date(s + 'T12:00:00');
const newEvId = () => 'e' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const MONTHS = ['styczeń', 'luty', 'marzec', 'kwiecień', 'maj', 'czerwiec', 'lipiec', 'sierpień', 'wrzesień', 'październik', 'listopad', 'grudzień'];
const WDAYS = ['Pn', 'Wt', 'Śr', 'Cz', 'Pt', 'So', 'Nd'];

// one line of an event from the model: "@termin 2027-01-15 10:00 | kolokwium" (notes) or "- 2027-01-15 | kolokwium" (summary)
function parseEvLine(line, needTag){
  const re = needTag
    ? /^\s*[-*•]?\s*@termin\s*:?\s*(\d{4}-\d{2}-\d{2}|bez daty)(?:\s*,?\s*(?:godz\.?\s*)?(\d{1,2})[:.](\d{2}))?\s*\|\s*(.+)$/i
    : /^\s*[-*•]\s*(?:@termin\s*:?\s*)?(\d{4}-\d{2}-\d{2}|bez daty)(?:\s*,?\s*(?:godz\.?\s*)?(\d{1,2})[:.](\d{2}))?\s*\|\s*(.+)$/i;
  const m = String(line).match(re); if (!m) return null;
  const text = m[4].replace(/[*_]+/g, '').trim(); if (text.length < 3) return null;
  const date = /^\d/.test(m[1]) ? m[1] : '';
  if (date && isNaN(evDate(date))) return null;
  const h = m[2] ? parseInt(m[2], 10) : -1;
  return {date, time:h >= 0 && h < 24 ? pad2(h) + ':' + m[3] : '', text:text.slice(0, 160)};
}
// drops guessed exam hints and trivia questions the model still produces now and then
function cleanStudy(md){
  const lines = String(md || '').split('\n'), out = []; let skip = false;
  for (let i = 0; i < lines.length; i++){
    const l = lines[i];
    if (/^\s*>\s*\[!EGZ\]/i.test(l)){
      const block = [l]; let j = i + 1; while (j < lines.length && /^\s*>/.test(lines[j]) && !/^\s*>\s*\[!/.test(lines[j])) block.push(lines[j++]);
      if (/(mo[żz]e|mog[ąa])\s+(si[ęe]\s+)?pojawi|prawdopodobnie\s+(b[ęe]dzie|pojawi)|mo[żz]e\s+by[ćc]\s+pytanie/i.test(block.join(' '))){ i = j - 1; continue; }
    }
    const q = l.replace(/\{[^{}]*\}/g, '').match(/^\s*\?\?.*?(?:\|\||\s\|\s|→)\s*(.+)$/);
    if (q && /^[\d\s.,:%–\-\/]+(?:\s*(?:l|zł|r\.?|rok|roku|mln|tys\.?|osób|mieszkańców|pkt))?\.?$/i.test(q[1].trim())) continue;
    out.push(l);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
function splitEvents(add){
  const events = [], keep = [];
  for (const line of String(add || '').split('\n')){
    if (/@termin/i.test(line)){ const e = parseEvLine(line, true); if (e) events.push(e); continue; }
    keep.push(line);
  }
  return {notes:keep.join('\n').trim(), events};
}
const evWords = t => new Set(fold(t).split(/[^a-z0-9]+/).filter(w => w.length > 3));
function sameEvent(a, b){
  if ((a.date || '') !== (b.date || '')) return false;
  const A = evWords(a.text), B = evWords(b.text); if (!A.size || !B.size) return fold(a.text) === fold(b.text);
  let n = 0; A.forEach(w => { if (B.has(w)) n++; });
  return n / Math.min(A.size, B.size) >= 0.5;
}
// adds events found by the model to a lecture, skipping duplicates and ones the user deleted
function addAutoEvents(L, list){
  L.events = L.events || []; const added = [];
  const from = ymd(new Date(L.startedAt - 86400000));
  for (const e of list){
    if (e.date && e.date < from) continue;
    // on lectures the next regular class is in the timetable already
    if (!isTalk(L) && /^\s*(kolejne\s+|następne\s+|najbliższe\s+)?(spotkanie|zajęcia|wykład|ćwiczenia|warsztaty|seminarium)\b/i.test(e.text) && !/kolokw|egzamin|test|sprawdzian|kartk|zaliczen|odda|przeniesion|odwoła|dodatkow|zamiast|konsultac|online|zdaln/i.test(e.text)) continue;
    if ((L.dismissed || []).some(d => sameEvent(d, e))) continue;
    // an undated event that later gets a date: update it instead of adding a second one
    const same = L.events.find(x => sameEvent(x, e)) || (e.date ? L.events.find(x => !x.date && sameEvent({...x, date:e.date}, e)) : null);
    if (same){ if (!same.edited){ if (!same.date && e.date) same.date = e.date; if (!same.time && e.time) same.time = e.time; } continue; }
    const ev = {id:newEvId(), date:e.date, time:e.time || '', text:e.text, src:'auto'};
    L.events.push(ev); added.push(ev);
  }
  if (L.events.length > 30) L.events = L.events.slice(-30);
  return added;
}
function normalizeEvents(L){
  let ch = false;
  for (const e of (L.events || [])){ if (!e.id){ e.id = newEvId(); e.src = e.src || 'auto'; e.time = e.time || ''; ch = true; } }
  return ch;
}
function allEvents(){
  LECT.forEach(normalizeEvents);
  return [...LECT.flatMap(l => (l.events || []).map(e => ({...e, l, course:l.course}))), ...(CFG.events || []).map(e => ({...e}))];
}
function findEvent(id){
  for (const l of LECT){ const e = (l.events || []).find(x => x.id === id); if (e) return {e, L:l}; }
  const e = (CFG.events || []).find(x => x.id === id); return e ? {e, L:null} : null;
}
const evKind = e => /egzamin/i.test(e.text) ? 'exam' : /kolokw|test|sprawdzian|kartk|zaliczen/i.test(e.text) ? 'test' : 'other';
const evSort = (a, b) => (a.date || '9999').localeCompare(b.date || '9999') || (a.time || '99').localeCompare(b.time || '99');
function upcomingEvents(n){ const t = todayYmd(); return allEvents().filter(e => e.date && e.date >= t).sort(evSort).slice(0, n); }

function eventRow(e, inLecture){
  const d = e.date ? evDate(e.date) : null, isToday = e.date === todayYmd();
  const when = d ? esc(isToday ? 'dziś' : d.toLocaleDateString('pl-PL', {day:'numeric', month:'short'})) + '<span>' + esc(e.time || (isToday ? 'cały dzień' : d.toLocaleDateString('pl-PL', {weekday:'short'}))) + '</span>' : 'bez daty';
  const sub = inLecture ? (e.time ? '' : '') : e.course || '';
  return '<div class="ev ' + evKind(e) + '"><button class="ev-hit" data-act="evedit" data-ev="' + esc(e.id) + '"><div class="ev-when' + (d ? '' : ' nodate') + '">' + when + '</div><div class="ev-main"><div class="ev-text">' + esc(e.text) + '</div>' + (sub ? '<div class="ev-sub">' + esc(sub) + '</div>' : '') + '</div></button>' +
    (d ? '<button class="icon-btn sm" data-act="ics" data-ev="' + esc(e.id) + '" aria-label="Dodaj do kalendarza w telefonie lub komputerze">' + icon('calendar') + '</button>' : '') + '</div>';
}

/* ---------- file for the iPhone calendar ---------- */
function icsFile(e, L){
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const q = t => String(t).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, ' ').replace(/\\/g, '\\\\').replace(/([,;])/g, '\\$1').replace(/\n/g, '\\n');
  const d = String(e.date || '').replace(/[^0-9]/g, '').slice(0, 8), lines = [];
  if (/^\d{2}:\d{2}$/.test(e.time || '')){
    const s = new Date(e.date + 'T' + e.time + ':00'), en = new Date(s.getTime() + 90 * 60000);
    const f = x => ymd(x).replace(/-/g, '') + 'T' + pad2(x.getHours()) + pad2(x.getMinutes()) + '00';
    lines.push('DTSTART:' + f(s), 'DTEND:' + f(en));
  } else {
    const n = evDate(e.date); n.setDate(n.getDate() + 1);
    lines.push('DTSTART;VALUE=DATE:' + d, 'DTEND;VALUE=DATE:' + ymd(n).replace(/-/g, ''));
  }
  const course = e.course || (L && L.course) || '';
  const desc = e.note || (L ? 'Zapowiedziane na wykładzie ' + fmtDate(L.startedAt) + '. Sprawdź w transkrypcji.' : '');
  const alarm = tr => ['BEGIN:VALARM', 'TRIGGER:' + tr, 'ACTION:DISPLAY', 'DESCRIPTION:' + q(e.text), 'END:VALARM'];
  const body = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//slucham//PL', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
    'UID:' + String(e.id).replace(/[^A-Za-z0-9_-]/g, '') + '@slucham', 'DTSTAMP:' + stamp, ...lines,
    'SUMMARY:' + q((course ? course + ': ' : '') + e.text), ...(desc ? ['DESCRIPTION:' + q(desc)] : []),
    ...(e.time ? [...alarm('-PT1H'), ...alarm('-P1D')] : alarm('-PT15H')), 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  return new Blob([body], {type:'text/calendar'});
}
function addToCalendar(id){
  const f = findEvent(id); if (!f || !f.e.date || !YMD_RE.test(f.e.date) || isNaN(evDate(f.e.date))){ toast('Najpierw ustal dzień tego wydarzenia'); return; }
  const e = {...f.e, course:f.e.course || (f.L && f.L.course)};
  const blob = icsFile(e, f.L), name = ((e.course ? e.course + ' ' : '') + e.date).replace(/[\\/:*?"<>|]+/g, ' ') + '.ics';
  if (isIOS){ blob.text().then(t => { location.href = 'data:text/calendar;charset=utf-8,' + encodeURIComponent(t); }); return; }
  saveBlob(blob, name);
}

/* ---------- calendar screen ---------- */
const CAL = {y:0, m:0, sel:''};
function calOpen(date){
  const d = date ? evDate(date) : new Date();
  CAL.y = d.getFullYear(); CAL.m = d.getMonth(); CAL.sel = date || todayYmd();
  go('cal');
}
function vCal(){
  if (!CAL.sel) { const d = new Date(); CAL.y = d.getFullYear(); CAL.m = d.getMonth(); CAL.sel = todayYmd(); }
  const evs = allEvents(), byDay = {};
  evs.forEach(e => { if (e.date) (byDay[e.date] = byDay[e.date] || []).push(e); });
  const first = new Date(CAL.y, CAL.m, 1), start = new Date(first); start.setDate(1 - ((first.getDay() + 6) % 7));
  const today = todayYmd(), cells = [];
  for (let i = 0; i < 42; i++){
    const d = new Date(start); d.setDate(start.getDate() + i); const k = ymd(d), n = (byDay[k] || []).length;
    if (i === 35 && d.getMonth() !== CAL.m) break;
    cells.push('<button class="cal-d' + (n ? ' has' : '') + (d.getMonth() !== CAL.m ? ' out' : '') + (k === today ? ' today' : '') + (k === CAL.sel ? ' sel' : '') + '" data-act="calday" data-d="' + k + '" aria-label="' + esc(d.toLocaleDateString('pl-PL', {day:'numeric', month:'long'})) + (n ? ', wydarzenia: ' + n : '') + '"><span>' + d.getDate() + '</span>' + (n ? '<i>' + byDay[k].slice().sort((a, b) => ['exam', 'test', 'other'].indexOf(evKind(a)) - ['exam', 'test', 'other'].indexOf(evKind(b))).slice(0, 3).map(e => '<b class="' + evKind(e) + '"></b>').join('') + '</i>' : '') + '</button>');
  }
  const sel = (byDay[CAL.sel] || []).sort(evSort), sd = evDate(CAL.sel);
  const undated = evs.filter(e => !e.date);
  const next = evs.filter(e => e.date && e.date > CAL.sel).sort(evSort).slice(0, 5);
  return '<header class="top"><button class="back" data-act="home">' + icon('back') + 'Archiwum</button><button class="btn pri sm" data-act="evnew">' + icon('plus') + 'Dodaj</button></header>' +
    '<h1 class="page-title cal-title">Kalendarz</h1>' +
    '<section class="panel cal"><div class="cal-nav"><button class="icon-btn" data-act="calprev" aria-label="Poprzedni miesiąc">' + icon('back') + '</button><div class="cal-month">' + MONTHS[CAL.m] + ' ' + CAL.y + '</div><button class="icon-btn flip" data-act="calnext" aria-label="Następny miesiąc">' + icon('back') + '</button></div>' +
      '<div class="cal-grid">' + WDAYS.map(w => '<div class="cal-w">' + w + '</div>').join('') + cells.join('') + '</div>' +
      '<div class="cal-legend"><span><b class="exam"></b>egzamin</span><span><b class="test"></b>kolokwium, test</span><span><b class="other"></b>inne</span>' +
      (CAL.sel !== today || CAL.m !== new Date().getMonth() ? '<button class="btn ghost sm cal-today" data-act="caltoday">Dziś</button>' : '') + '</div></section>' +
    '<div class="sec-head"><h2>' + esc(sd.toLocaleDateString('pl-PL', {weekday:'long', day:'numeric', month:'long'}).replace(/^./, c => c.toUpperCase())) + '</h2></div>' +
    (sel.length ? '<div class="list">' + sel.map(e => eventRow(e, false)).join('') + '</div>' : '<p class="mute cal-empty">Nic zaplanowanego.</p>') +
    '<button class="btn sec wide" data-act="evnew" data-d="' + CAL.sel + '">' + icon('plus') + 'Dodaj wydarzenie na ten dzień</button>' +
    '<button class="btn ghost wide imp-open" data-act="evimport">' + icon('camera') + 'Wczytaj terminy ze zrzutu ekranu lub tekstu</button>' +
    (next.length ? '<div class="sec-head"><h2>Później</h2></div><div class="list">' + next.map(e => eventRow(e, false)).join('') + '</div>' : '') +
    (undated.length ? '<div class="sec-head"><h2>Bez daty</h2><span class="count">' + undated.length + '</span></div><p class="help" style="margin:-4px 0 8px">Bez ustalonego dnia. Stuknij, żeby go wybrać.</p><div class="list">' + undated.map(e => eventRow(e, false)).join('') + '</div>' : '') +
    '<p class="help">Wydarzenia z wykładów dopisują się same w trakcie nagrywania. Ikona kalendarza przy wydarzeniu dodaje je do kalendarza w telefonie albo komputerze.</p>';
}
function vEvForm(arg){
  arg = arg || {};
  const f = arg.id ? findEvent(arg.id) : null, e = f ? f.e : {date:arg.date || CAL.sel || todayYmd(), time:'', text:'', course:'', note:''};
  if (arg.id && !f) return '<header class="top"><button class="back" data-act="cal">' + icon('back') + 'Kalendarz</button></header><p class="mute">Tego wydarzenia już nie ma.</p>';
  const L = f && f.L, courses = [...new Set([...Object.keys(CFG.courses), ...LECT.map(l => l.course)])];
  return '<header class="top"><button class="back" data-act="cal">' + icon('back') + 'Kalendarz</button></header>' +
    '<h1 class="page-title">' + (f ? 'Wydarzenie' : 'Nowe wydarzenie') + '</h1>' +
    (L ? '<section class="panel tight ev-src"><div class="mini-h">Z wykładu</div><button class="linkish" data-act="open" data-id="' + esc(L.id) + '">' + esc((L.topic || L.course) + ' · ' + fmtDate(L.startedAt)) + '</button></section>' : '') +
    '<section class="panel">' +
      '<label class="lbl first" for="ev-text">Co</label><input id="ev-text" value="' + esc(e.text) + '" placeholder="np. Kolokwium z części ogólnej" autocomplete="off">' +
      '<div class="ev-dt"><div><label class="lbl" for="ev-date">Dzień</label><input id="ev-date" type="date" value="' + esc(e.date || '') + '"></div>' +
      '<div><label class="lbl" for="ev-time">Godzina</label><input id="ev-time" type="time" value="' + esc(e.time || '') + '"></div></div>' +
      '<p class="help" style="margin:6px 0 0">Bez godziny wydarzenie jest całodniowe.</p>' +
      (L ? '' : '<label class="lbl" for="ev-course">Przedmiot</label><input id="ev-course" list="ev-courses" value="' + esc(e.course || '') + '" placeholder="opcjonalnie" autocomplete="off"><datalist id="ev-courses">' + courses.map(c => '<option value="' + esc(c) + '">').join('') + '</datalist>') +
      '<label class="lbl" for="ev-note">Notatka</label><textarea id="ev-note" rows="3" placeholder="opcjonalnie, np. sala, zakres materiału">' + esc(e.note || '') + '</textarea>' +
      '<div class="row-btns" style="margin-top:20px"><button class="btn pri" data-act="evsave"' + (f ? ' data-ev="' + esc(e.id) + '"' : '') + '>Zapisz</button>' +
        (f && e.date ? '<button class="btn sec" data-act="ics" data-ev="' + esc(e.id) + '">' + icon('calendar') + 'Dodaj do swojego kalendarza</button>' : '') + '</div>' +
      '<div id="evmsg" class="err"></div></section>' +
    (f ? '<div class="quiet"><button class="btn ghost sm danger" data-act="evdel" data-ev="' + esc(e.id) + '">' + icon('trash') + 'Usuń wydarzenie</button></div>' : '');
}
async function saveEvent(id){
  const text = $('#ev-text').value.trim(), date = $('#ev-date').value, time = $('#ev-time').value, note = $('#ev-note').value.trim();
  const msg = $('#evmsg');
  if (!text){ msg.textContent = 'Wpisz, co to za wydarzenie.'; $('#ev-text').focus(); return; }
  const f = id ? findEvent(id) : null;
  if (!date && !(f && f.L)){ msg.textContent = 'Wybierz dzień.'; return; }
  if (f && f.L){
    Object.assign(f.e, {text, date, time, note, edited:true}); await DB.put(f.L);
  } else {
    const course = (($('#ev-course') || {}).value || '').trim();
    CFG.events = CFG.events || [];
    if (f) Object.assign(f.e, {text, date, time, note, course});
    else CFG.events.push({id:newEvId(), date, time, text, note, course, src:'manual', created:Date.now()});
    saveCfg();
  }
  toast(f ? 'Zapisane' : 'Dodane do kalendarza w aplikacji');
  if (date) calOpen(date); else go('cal');
}
async function deleteEvent(id){
  const f = findEvent(id); if (!f) return;
  if (!confirm('Usunąć to wydarzenie?')) return;
  if (f.L){
    f.L.events = f.L.events.filter(x => x.id !== id);
    (f.L.dismissed = f.L.dismissed || []).push({date:f.e.date, text:f.e.text});
    await DB.put(f.L);
  } else { CFG.events = (CFG.events || []).filter(x => x.id !== id); saveCfg(); }
  go('cal');
}

/* ---------- reading deadlines from a screenshot or pasted text ---------- */
const SYS_IMPORT = `Dostajesz zrzut ekranu albo tekst z notatnika studenta z terminami zaliczeń: przedmioty, a pod nimi kolokwia, egzaminy, testy, kartkówki, prace pisemne i projekty. Wypisz każde takie wydarzenie osobno. Odpowiedz wyłącznie obiektem JSON w postaci:
{"items":[{"course":"…","text":"…","date":"RRRR-MM-DD","time":"GG:MM","note":"…","done":false}]}
Zasady:
- course: nazwa przedmiotu, pod którym wydarzenie jest zapisane, dokładnie jak w notatniku.
- text: krótka nazwa wydarzenia, np. „Kolokwium I”, „Egzamin – termin 0”, „Praca pisemna”. Bez daty i bez szczegółów.
- date: dzień w formacie RRRR-MM-DD. Rok przepisz dokładnie tak, jak jest zapisany, nawet jeśli wygląda na błąd. Jeśli roku nie ma, wybierz najbliższą taką datę od dzisiaj w przód. Jeśli dnia nie ma, wpisz "".
- time: godzina, jeśli jest zapisana, inaczej "".
- note: szczegóły zapisane przy wydarzeniu i w podpunktach pod nim (zakres, forma, punkty, warunki), połączone średnikami; jeśli nic nie ma, "".
- done: true, jeśli wydarzenie jest odhaczone, zaznaczone jako zrobione albo przekreślone.
- Nie wymyślaj wydarzeń, dat ani szczegółów, których nie ma w notatniku. Podpunkt opisujący wydarzenie nie jest osobnym wydarzeniem.`;
const IMP = {images:[], text:'', items:null, busy:false, err:''};
function vImport(){
  const today = todayYmd(), it = IMP.items;
  const rows = it ? it.map((x, i) => {
    const warn = [x.done ? 'odhaczone w notatniku' : '', x.date && x.date < today ? 'data już minęła – sprawdź rok' : '', !x.date ? 'bez dnia – trafi do „Bez daty”' : '', x.dup ? 'już jest w kalendarzu' : ''].filter(Boolean);
    return '<div class="imp-row' + (x.on ? '' : ' off') + '"><label class="imp-check"><input type="checkbox" data-i="' + i + '" class="imp-on"' + (x.on ? ' checked' : '') + '><span class="sr">Dodaj</span></label><div class="imp-main">' +
      '<input class="imp-text" data-i="' + i + '" value="' + esc(x.text) + '" aria-label="Nazwa">' +
      '<div class="imp-course">' + esc(x.course || 'bez przedmiotu') + '</div>' +
      '<div class="imp-dt"><input type="date" class="imp-date" data-i="' + i + '" value="' + esc(x.date) + '" aria-label="Dzień"><input type="time" class="imp-time" data-i="' + i + '" value="' + esc(x.time) + '" aria-label="Godzina"></div>' +
      (x.note ? '<div class="imp-note">' + esc(x.note) + '</div>' : '') +
      (warn.length ? '<div class="imp-warn">' + esc(warn.join(' · ')) + '</div>' : '') + '</div></div>';
  }).join('') : '';
  const n = it ? it.filter(x => x.on).length : 0;
  return '<header class="top"><button class="back" data-act="cal">' + icon('back') + 'Kalendarz</button></header>' +
    '<h1 class="page-title">Wczytaj terminy</h1>' +
    '<p class="help imp-lead">Zrzut ekranu z notatnika albo wklejony tekst. Aplikacja wypisze wydarzenia, a ty sprawdzisz daty i zaznaczysz, które dodać.</p>' +
    '<section class="panel">' +
      '<div class="row-btns"><button class="btn sec" data-act="impimg">' + icon('camera') + 'Wybierz zrzuty ekranu</button></div>' +
      '<input type="file" id="impimgf" accept="image/*" multiple hidden>' +
      (IMP.images.length ? '<div class="imp-thumbs">' + IMP.images.map((u, i) => '<div class="imp-thumb"><img src="' + u + '" alt="Zrzut ' + (i + 1) + '"><button class="icon-btn sm" data-act="impdrop" data-i="' + i + '" aria-label="Usuń zrzut">' + icon('x') + '</button></div>').join('') + '</div>' : '') +
      '<label class="lbl" for="imptext">albo wklej tekst albo listę terminów od Claude</label><textarea id="imptext" rows="4" placeholder="np. Prawo pracy – 15.12 sprawdzian testowy">' + esc(IMP.text) + '</textarea>' +
      '<div class="row-btns" style="margin-top:16px"><button class="btn pri" data-act="impread"' + (IMP.busy ? ' disabled' : '') + '>' + (IMP.busy ? 'Odczytuję…' : 'Odczytaj') + '</button></div>' +
      '<div id="impmsg" class="' + (IMP.err ? 'err' : 'mute') + '" style="margin-top:8px">' + esc(IMP.err) + '</div></section>' +
    (it ? (it.length ? '<div class="sec-head"><h2>Znalezione</h2><span class="count">' + it.length + '</span></div><div class="imp-list">' + rows + '</div>' +
      '<button class="btn pri wide" data-act="impadd"' + (n ? '' : ' disabled') + '>Dodaj zaznaczone (' + n + ')</button>'
      : '<p class="mute">Nie znalazłem żadnych terminów.</p>') : '');
}
async function shrinkImage(file, max){
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.85);
  } finally { URL.revokeObjectURL(url); }
}
async function addImportImages(files){
  for (const f of [...files].slice(0, 3 - IMP.images.length)){ try { IMP.images.push(await shrinkImage(f, 2000)); } catch {} }
  if (files.length > 3) toast('Naraz najwyżej 3 zrzuty');
  IMP.text = ($('#imptext') || {}).value || IMP.text; render();
}
function parseJsonObj(out){
  const m = String(out || '').match(/\{[\s\S]*\}/); if (!m) throw new Error('Model nie zwrócił listy terminów.');
  return JSON.parse(m[0]);
}
async function readImport(){
  IMP.text = (($('#imptext') || {}).value || '').trim();
  if (!IMP.images.length && !IMP.text){ IMP.err = 'Dodaj zrzut ekranu albo wklej tekst.'; render(); return; }
  if (!IMP.images.length && /^\s*[\[{]/.test(IMP.text)){
    try {
      const j = JSON.parse(IMP.text), list = Array.isArray(j) ? j : (j.events || j.items || []);
      if (list.length){ IMP.items = importItems(list); IMP.err = ''; render(); return; }
    } catch {}
  }
  IMP.busy = true; IMP.err = ''; render();
  const user = 'Dzisiaj jest ' + todayYmd() + '.' + (IMP.text ? '\n\nTekst z notatnika:\n<<<\n' + IMP.text.slice(0, 8000) + '\n>>>' : '') + (IMP.images.length ? '\n\nZrzuty ekranu z notatnika są w załączniku.' : '');
  try {
    const wait = sec => { const m = $('#impmsg'); if (m) m.textContent = 'Czekam ' + sec + ' s na limit ' + limName(); };
    const out = await chat(SYS_IMPORT, user, wait, IMP.images.length ? {images:IMP.images, model:CFG.visionModel || 'qwen/qwen3.8-27b'} : null);
    IMP.items = importItems(parseJsonObj(out).items || []);
  } catch (e){ IMP.err = 'Nie udało się odczytać: ' + e.message; }
  IMP.busy = false; render();
}
function importItems(list){
    const existing = allEvents();
    return list.map(x => {
      const date = /^\d{4}-\d{2}-\d{2}$/.test(x.date || '') && !isNaN(evDate(x.date)) ? x.date : '';
      const time = /^\d{1,2}:\d{2}$/.test(x.time || '') ? x.time.padStart(5, '0') : '';
      const e = {course:String(x.course || '').trim().slice(0, 80), text:String(x.text || '').replace(/[*_]+/g, '').trim().slice(0, 160), date, time, note:String(x.note || '').trim().slice(0, 600), done:!!x.done};
      e.dup = existing.some(o => (o.course || '') === e.course && sameEvent(o, e));
      e.on = !e.done && !e.dup;
      return e;
    }).filter(e => e.text);
}
function syncImportForm(){
  document.querySelectorAll('.imp-on').forEach(x => { IMP.items[x.dataset.i].on = x.checked; });
  document.querySelectorAll('.imp-text').forEach(x => { IMP.items[x.dataset.i].text = x.value.trim(); });
  document.querySelectorAll('.imp-date').forEach(x => { IMP.items[x.dataset.i].date = x.value; });
  document.querySelectorAll('.imp-time').forEach(x => { IMP.items[x.dataset.i].time = x.value; });
}
function addImported(){
  syncImportForm();
  const sel = IMP.items.filter(x => x.on && x.text); if (!sel.length) return;
  CFG.events = CFG.events || [];
  sel.forEach(x => CFG.events.push({id:newEvId(), date:x.date, time:x.time, text:x.text, note:x.note, course:x.course, src:'manual', created:Date.now()}));
  saveCfg();
  const first = sel.filter(x => x.date && x.date >= todayYmd()).sort(evSort)[0];
  toast('Dodano do kalendarza: ' + sel.length + ' ' + plural(sel.length, 'wydarzenie', 'wydarzenia', 'wydarzeń'));
  IMP.images = []; IMP.text = ''; IMP.items = null; IMP.err = '';
  calOpen(first ? first.date : '');
}

/* ================= conversations: who said what ================= */
const SYS_TALK = `Robisz notatki z rozmowy (spotkania, konsultacji, dyskusji), a nie z wykładu. Dostajesz kolejny fragment transkrypcji, w której każda wypowiedź zaczyna się od nazwy osoby i dwukropka, listę nagłówków, które już są w notatkach, i końcówkę dotychczasowych notatek.

Najważniejsza zasada: zapisuj wyłącznie to, co padło w rozmowie. Nie dopisuj faktów, wniosków ani ustaleń, których nie było. Przypisuj wypowiedzi tylko tym osobom, przy których stoją w transkrypcji.

Forma:
- Markdown po polsku. Każdy temat rozmowy zaczynaj nagłówkiem "## ". Gdy temat już ma nagłówek na liście, użyj dokładnie tego samego.
- Pod nagłówkiem zwięzłe punkty "- ". Gdy ważne jest, kto coś powiedział, zaproponował albo z czym się nie zgodził, zacznij punkt od nazwy osoby pogrubionej, np. "- **Osoba 1:** proponuje przesunąć termin".
- Każde ustalenie zapisuj jako osobny blok "> [!UST] treść ustalenia", a zadania jako "- **Zadanie:** kto – co – do kiedy" (tylko te elementy, które padły).
- Pomijaj powitania, małą rozmowę i powtórzenia. Gdy fragment jest niezrozumiały, napisz krótko, czego dotyczył, i dopisz "(niewyraźne w nagraniu)".
- Jeśli w rozmowie pada konkretne wydarzenie z datą (spotkanie, termin oddania, egzamin), na samym końcu odpowiedzi dopisz osobną linię: @termin RRRR-MM-DD GG:MM | krótki opis. Datę ustal na podstawie daty rozmowy; godzinę pomiń, jeśli nie padła; gdy dzień nie padł, napisz „@termin bez daty | opis”.
- Zwróć wyłącznie ciąg dalszy notatek, bez wstępów. Jeśli fragment nie wnosi nic nowego, zwróć dokładnie: BRAK`;
const SYS_TALK_SUM = `Dostajesz notatki z jednej rozmowy. Korzystaj wyłącznie z nich. Odpowiedz po polsku dokładnie w tym układzie, bez pogrubień w pierwszej linii:
TEMAT: <temat rozmowy w maksymalnie 8 słowach>
## Najważniejsze
- 3 do 7 punktów: o czym rozmawiano i jakie stanowiska zajęły osoby
## Ustalenia
- tylko to, co zostało ustalone; jeśli nic, pomiń całą sekcję
## Zadania
- kto – co – do kiedy, tylko zadania, które padły; jeśli żadnych, pomiń całą sekcję
## Terminy
- RRRR-MM-DD GG:MM | opis (godzinę pomiń, jeśli nie padła); jeśli żadnych, pomiń całą sekcję`;
const isTalk = L => L && L.kind === 'talk';
const isDeck = L => !!L && L.source === 'deck';      // made from a presentation alone, without a recording (v.62)
const spName = (L, sp) => ((L.speakers || {})[sp]) || ('Osoba ' + (Number(sp) + 1));
const entryText = (L, s) => (s.sp !== undefined && s.sp !== null ? spName(L, s.sp) + ': ' : '') + s.text;
const GLADIA = 'https://api.gladia.io/v2';
async function gladia(path, opts){
  const r = await fetch(GLADIA + path, {...opts, headers:{'x-gladia-key':CFG.gladiaKey, ...(opts && opts.headers || {})}});
  let j = null; try { j = await r.json(); } catch {}
  if (!r.ok){ const e = new Error((j && (j.message || (j.error && j.error.message))) || ('HTTP ' + r.status)); e.status = r.status; throw e; }
  return j || {};
}
function talkMsg(t, err){ const m = $('#talkmsg'); if (m){ m.textContent = t; m.className = err ? 'err' : 'mute'; } }
const TALK_BUSY = Object.create(null);
// after the result is saved on the phone, ask Gladia to delete the job with its audio file and transcript
async function gladiaForget(L, jobs){
  let kept = 0;
  for (const id of jobs){ try { await gladia('/pre-recorded/' + encodeURIComponent(id), {method:'DELETE'}); } catch { kept++; } }
  if (kept) L.gladiaKept = (L.gladiaKept || 0) + kept; else delete L.gladiaKept;
  await DB.put(L);
}
async function diarizeTalk(L){
  if (TALK_BUSY[L.id]) return; TALK_BUSY[L.id] = true;
  const jobs = [];
  try {
    if (!CFG.gladiaKey){ L.talkState = {state:'nokey'}; await DB.put(L); render(); return; }
    const recs = (await DB.byLid('audio', L.id)).filter(r => r.full || r.talkPart !== undefined);
    const parts = (L.parts || []).map((p, i) => ({...p, i})).filter(Boolean);
    if (!parts.length){ L.talkState = {state:'error', msg:'Nie ma pełnego nagrania tej rozmowy na urządzeniu.'}; await DB.put(L); render(); return; }
    L.talkState = {state:'busy'}; await DB.put(L); render();
    const out = [];
    for (const p of parts){
      let whole = recs.find(r => r.talkPart === p.i);
      if (!whole){
        const ch = recs.filter(r => r.full && r.part === p.i).sort((a, b) => a.n - b.n); if (!ch.length) continue;
        whole = {key:L.id + ':talk:' + p.i, lid:L.id, talkPart:p.i, type:(p.mime || 'audio/mp4').split(';')[0], data:await new Blob(ch.map(c => c.data)).arrayBuffer()};
        await DB.putIn('audio', whole); await DB.delKeys('audio', ch.map(c => c.key));
      }
      const blob = new Blob([whole.data], {type:whole.type});
      if (blob.size < 3000) continue;
      const tag = parts.length > 1 ? ' (część ' + (p.i + 1) + ' z ' + parts.length + ')' : '';
      talkMsg('Wysyłam nagranie' + tag + ', ' + (blob.size / 1048576).toFixed(1).replace('.', ',') + ' MB…');
      const fd = new FormData(); fd.append('audio', blob, 'rozmowa.' + (whole.type.includes('mp4') ? 'm4a' : whole.type.includes('ogg') ? 'ogg' : 'webm'));
      const up = await gladia('/upload', {method:'POST', body:fd});
      const job = await gladia('/pre-recorded', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({audio_url:up.audio_url, diarization:true, language_config:{languages:['pl'], code_switching:false}})});
      if (job.id) jobs.push(job.id);
      const t0 = Date.now(); let res;
      for (;;){
        await sleep(3000);
        res = await gladia('/pre-recorded/' + job.id, {method:'GET'});
        if (res.status === 'done') break;
        if (res.status === 'error') throw new Error('Gladia zgłosiła błąd' + (res.error_code ? ' ' + res.error_code : ''));
        talkMsg('Rozpoznaję osoby' + tag + '… ' + Math.round((Date.now() - t0) / 1000) + ' s');
        if (Date.now() - t0 > 25 * 60000) throw new Error('Gladia nie skończyła w 25 minut. Spróbuj ponownie później.');
      }
      for (const u of ((res.result || {}).transcription || {}).utterances || []){
        const text = String(u.text || '').trim(); if (!text) continue;
        const prev = out[out.length - 1], sp = u.speaker === undefined || u.speaker === null ? 0 : u.speaker;
        // glue very short consecutive turns of the same person
        if (prev && prev.sp === sp && prev.a === whole.key && u.start - prev.end < 1.5 && prev.text.length < 400){ prev.text += ' ' + text; prev.end = u.end; continue; }
        out.push({t:Math.round((p.t0 || 0) + u.start), text, sp, a:whole.key, o:Math.max(0, u.start - 0.15), end:u.end});
      }
    }
    if (!out.length) throw new Error('Gladia nie zwróciła żadnej wypowiedzi.');
    L.groqTranscript = L.groqTranscript || L.transcript;
    L.transcript = out.map(({end, ...x}) => x);
    L.speakers = L.speakers || {};
    [...new Set(out.map(x => x.sp))].forEach(sp => { if (!L.speakers[sp]) L.speakers[sp] = 'Osoba ' + (Number(sp) + 1); });
    L.multiPart = parts.length > 1;
    L.talkState = {state:'done'}; await DB.put(L);
    await gladiaForget(L, jobs); render();
    await finishLecture(L, true);
  } catch (e){
    L.talkState = {state:'error', msg:(e.status === 401 || e.status === 403 ? 'Gladia nie przyjęła klucza. Sprawdź go w ustawieniach.' : e.message)};
    await DB.put(L);
    if (jobs.length) await gladiaForget(L, jobs);
    render();
  } finally { delete TALK_BUSY[L.id]; }
}
const gladiaKeptNote = L => L.gladiaKept ? '<section class="panel notice tight gladia-kept"><p class="err" style="margin:0">Gladia nie potwierdziła usunięcia nagrania ze swoich serwerów. Możesz je usunąć w panelu app.gladia.io.</p></section>' : '';
function talkPanel(L){
  return gladiaKeptNote(L) + talkPanelInner(L);
}
function talkPanelInner(L){
  const st = (L.talkState || {}).state;
  if (st === 'busy') return '<section class="panel notice"><h2 class="panel-title">Rozpoznaję osoby</h2><p id="talkmsg" class="mute">Przygotowuję nagranie…</p><p class="help">Gladia potrzebuje ok. minuty na godzinę rozmowy. Możesz wyjść z tego ekranu, ale nie zamykaj aplikacji.</p></section>';
  if (st === 'nokey') return '<section class="panel notice"><h2 class="panel-title">Potrzebny klucz Gladia</h2><p>Do rozpoznawania osób po głosie aplikacja używa darmowej usługi Gladia (10 godzin miesięcznie). Załóż konto na app.gladia.io, skopiuj klucz API i wpisz go w ustawieniach. Nagranie czeka na urządzeniu.</p><div class="row-btns"><button class="btn pri" data-act="settings">Ustawienia</button><button class="btn sec" data-act="diarize" data-id="' + esc(L.id) + '">Spróbuj ponownie</button></div><div class="row-btns" style="margin-top:8px"><button class="btn ghost sm" data-act="finish" data-id="' + esc(L.id) + '">Notatki bez podziału na osoby</button></div></section>';
  if (st === 'error') return '<section class="panel notice"><h2 class="panel-title">Nie udało się rozpoznać osób</h2><p class="err">' + esc(L.talkState.msg || '') + '</p><div class="row-btns"><button class="btn pri" data-act="diarize" data-id="' + esc(L.id) + '">Spróbuj ponownie</button><button class="btn sec" data-act="finish" data-id="' + esc(L.id) + '">Notatki bez podziału</button></div></section>';
  if (!L.speakers) return '';
  const ids = Object.keys(L.speakers), counts = {};
  (L.transcript || []).forEach(x => { counts[x.sp] = (counts[x.sp] || 0) + 1; });
  return '<details class="panel speakers"><summary>' + icon('users') + 'Osoby w rozmowie <span class="count">' + ids.length + '</span></summary>' +
    '<p class="help" style="margin:0 0 10px">Nadaj nazwy, np. „Promotor”, „Ja”. Zmienią się w transkrypcji, notatkach i podsumowaniu.' + (L.multiPart ? ' Rozmowa miała przerwę w nagrywaniu, więc numeracja osób w drugiej części może się różnić.' : '') + '</p>' +
    ids.map(id => '<div class="sp-row"><span class="spk s' + (Number(id) % 6) + '">' + esc(String(Number(id) + 1)) + '</span><input id="sp-' + esc(id) + '" data-sp="' + esc(id) + '" value="' + esc(L.speakers[id]) + '" autocomplete="off"><span class="count">' + (counts[id] || 0) + '</span></div>').join('') +
    '<div class="row-btns" style="margin-top:12px"><button class="btn pri sm" data-act="spsave" data-id="' + esc(L.id) + '">Zapisz nazwy</button></div></details>';
}
async function saveSpeakers(L){
  const ch = [];
  document.querySelectorAll('.sp-row input').forEach(inp => { const id = inp.dataset.sp, v = inp.value.trim().slice(0, 40); if (v && v !== L.speakers[id]){ ch.push([L.speakers[id], v]); L.speakers[id] = v; } });
  if (!ch.length){ toast('Bez zmian'); return; }
  const swap = t => ch.reduce((s, [a, b]) => s.split(a).join(b), String(t || ''));
  L.notes = swap(L.notes); L.summary = swap(L.summary); L.topic = swap(L.topic);
  await DB.put(L); render(); toast('Nazwy zapisane');
}

/* ================= course materials (PDF: textbook, statute, slides) ================= */
// Only the extracted text is kept on the phone (split into chunks), never the PDF itself.
let MATS = [];
const MAT_KIND = {book:{lab:'Podręcznik', ic:'book'}, law:{lab:'Ustawa', ic:'scale'}, slides:{lab:'Prezentacja', ic:'slides'}};
const matsFor = c => MATS.filter(m => m.course === c && m.kind !== 'slides');
const slidesFor = L => L ? MATS.find(m => m.kind === 'slides' && m.lid === L.id && matReady(m)) : null;
const freeSlides = c => MATS.filter(m => m.kind === 'slides' && m.course === c && !m.lid && matReady(m));

/* ---------- which presentation belongs to which lecture, by what was said ---------- */
// Several decks added at once to a subject, lectures recorded later: each lecture gets the deck whose words it covers best.
// Words are weighed by how rare they are among the subject's slides, so the subject's everyday vocabulary decides nothing.
const DECK_KEYS = Object.create(null), LECT_KEYS = Object.create(null);
const DECK_MIN = {chars:2500, abs:0.35, alone:0.5, ratio:3, margin:1.25, other:1.15};
async function deckKeys(m){
  if (DECK_KEYS[m.id]) return DECK_KEYS[m.id];
  const all = new Set(), per = [];
  for (const c of await matChunks([m.id])){
    if (SKIP_SLIDE.test(fold(c.title || ''))) continue;
    const ks = new Set(String(c.k || '').split(' ').filter(Boolean)); per.push(ks); ks.forEach(k => all.add(k));
    wordKeys(c.title || '').forEach(k => all.add(k));
  }
  return (DECK_KEYS[m.id] = {all, per});
}
function lectureKeys(L){
  const txt = transcriptText(L), e = LECT_KEYS[L.id];
  if (e && e.len === txt.length) return e.keys;
  const keys = wordKeys(txt); LECT_KEYS[L.id] = {len:txt.length, keys}; return keys;
}
const deckChars = () => +dbg().deckChars || DECK_MIN.chars;     // about 5 minutes of a lecture
const deckCandidate = L => L && !isTalk(L) && !slidesFor(L) && transcriptText(L).length >= deckChars();
// Share of a deck's words (rare ones weigh more) that were said in the lecture, for every deck of the subject.
// A long lecture touches many words of every deck, so a score counts only against the lecture's scores for the other decks.
async function deckScores(course, lects){
  const decks = MATS.filter(m => m.kind === 'slides' && m.course === course && matReady(m));
  if (!decks.some(m => !m.lid) || !lects.length) return null;
  const dk = []; for (const m of decks) dk.push(await deckKeys(m));
  const idf = makeIdf(dk.flatMap(d => d.per));
  const rows = lects.map(L => {
    const T = lectureKeys(L);
    return decks.map((m, i) => {
      let have = 0, all = 0; dk[i].all.forEach(k => { const w = idf(k); all += w; if (T.has(k)) have += w; });
      return all ? have / all : 0;
    });
  });
  return {decks, rows};
}
function deckFits(row, di, decks, offs){
  const v = row[di], rest = row.filter((x, i) => i !== di);
  if (offs.has(decks[di].id)) return false;
  if (rest.length < 2) return v >= DECK_MIN.alone;                    // nothing to compare with: only a very clear match
  const mean = rest.reduce((a, b) => a + b, 0) / rest.length;
  const bestFree = Math.max(0, ...row.filter((x, i) => i !== di && !decks[i].lid));
  return v >= DECK_MIN.abs && v >= mean * DECK_MIN.ratio && (!bestFree || v >= bestFree * DECK_MIN.margin);
}
// Pairs a deck with a lecture only when the choice is clear both ways: the deck fits this lecture far better than the
// subject's other decks do, and no other lecture without slides fits this deck about as well.
async function autoDecks(course, live, quiet){
  if (!course) return [];
  const lects = LECT.filter(L => L.course === course && deckCandidate(L) && (L.status === 'done' || L.status === 'interrupted' || (live && L.id === live.id)));
  const S = await deckScores(course, lects); if (!S) return [];
  const {decks, rows} = S, usedL = new Set(), made = [];
  const pairs = [];
  rows.forEach((r, li) => r.forEach((v, di) => { if (!decks[di].lid) pairs.push({li, di, v}); }));
  pairs.sort((a, b) => b.v - a.v);
  for (const p of pairs){
    const m = decks[p.di];
    if (usedL.has(p.li) || m.lid) continue;
    const L = lects[p.li];
    if (!deckFits(rows[p.li], p.di, decks, new Set(L.deckOff || []))) continue;
    const otherL = Math.max(0, ...rows.map((rr, li) => li !== p.li && !usedL.has(li) ? rr[p.di] : 0));
    if (otherL && p.v < otherL * DECK_MIN.other) continue;
    usedL.add(p.li);
    m.lid = L.id; m.auto = true; await DB.putIn('materials', m); made.push({m, L, score:p.v});
  }
  if (made.length){
    for (const k of Object.keys(STT_TERMS)) delete STT_TERMS[k];
    if (!quiet) toast(deckMsg(made), 5000);
  }
  return made;
}
function deckMsg(made){
  if (!made.length) return '';
  const one = made[0], lname = L => L.topic ? '„' + L.topic + '”' : 'z ' + new Date(L.startedAt).toLocaleDateString('pl-PL', {day:'numeric', month:'long'});
  return made.length === 1 ? 'Prezentacja „' + one.m.name + '” pasuje do wykładu ' + lname(one.L) + '. Dołączyłem ją, w „Slajdach” można odłączyć.'
    : 'Dopasowałem ' + made.length + ' ' + plural(made.length, 'prezentację', 'prezentacje', 'prezentacji') + ' do wykładów po treści. W „Slajdach” można odłączyć.';
}
let DECK_LIVE = {id:'', len:0};
function autoDecksLive(L){
  if (!L || isTalk(L) || slidesFor(L) || !freeSlides(L.course).length) return;
  const len = transcriptText(L).length;
  if (DECK_LIVE.id !== L.id) DECK_LIVE = {id:L.id, len:0};
  if (len < deckChars() * 1.6 || len - DECK_LIVE.len < deckChars() * 1.2) return;
  DECK_LIVE.len = len;
  autoDecks(L.course, L).then(() => { if (VIEW.name === 'lecture' && VIEW.arg === L.id) render(); }).catch(() => {});
}
let PDFJS = null;
async function loadPdfjs(){
  if (PDFJS) return PDFJS;
  const m = await import(new URL('vendor/pdfjs/pdf.min.mjs', location.href).href);
  m.GlobalWorkerOptions.workerSrc = new URL('vendor/pdfjs/pdf.worker.min.mjs', location.href).href;
  PDFJS = m; return m;
}
async function pdfPages(buf, onProg){
  const pdfjs = await loadPdfjs();
  const doc = await pdfjs.getDocument({data:new Uint8Array(buf), cMapUrl:new URL('vendor/pdfjs/cmaps/', location.href).href, cMapPacked:true, isEvalSupported:false, disableFontFace:true}).promise;
  const pages = [];
  try {
    for (let n = 1; n <= doc.numPages; n++){
      const page = await doc.getPage(n);
      const tc = await page.getTextContent();
      pages.push({n, lines:textLines(tc.items)});
      page.cleanup();
      if (onProg) onProg(n, doc.numPages);
      if (n % 5 === 0) await sleep(0);
    }
  } finally { try { await doc.destroy(); } catch {} }
  return pages;
}
const SUP_CH = {0:'⁰', 1:'¹', 2:'²', 3:'³', 4:'⁴', 5:'⁵', 6:'⁶', 7:'⁷', 8:'⁸', 9:'⁹', a:'ᵃ', b:'ᵇ', c:'ᶜ', d:'ᵈ', e:'ᵉ', f:'ᶠ', g:'ᵍ', h:'ʰ', i:'ⁱ', j:'ʲ', k:'ᵏ', l:'ˡ', m:'ᵐ', n:'ⁿ', o:'ᵒ', p:'ᵖ', r:'ʳ', s:'ˢ', t:'ᵗ', u:'ᵘ', v:'ᵛ', w:'ʷ', x:'ˣ', y:'ʸ', z:'ᶻ'};
const SUP_RE = '[⁰¹²³⁴⁵⁶⁷⁸⁹ᵃᵇᶜᵈᵉᶠᵍʰⁱʲᵏˡᵐⁿᵒᵖʳˢᵗᵘᵛʷˣʸᶻ]';
const supText = t => String(t).replace(/[0-9a-z]/g, c => SUP_CH[c] || c);
function textLines(items){
  const lines = []; let cur = null;
  const push = () => { if (cur){ cur.t = cur.t.replace(/\s+/g, ' ').trim().replace(/([0-9IVXLC])\[(\d{1,3}[a-z]{0,3})\]/g, (m, a, b) => a + supText(b)); if (cur.t) lines.push(cur); } cur = null; };
  for (const it of items){
    if (typeof it.str !== 'string') continue;
    const tr = it.transform || [1, 0, 0, 1, 0, 0], y = tr[5], x = tr[4], h = Math.abs(tr[3]) || Math.hypot(tr[2], tr[3]) || it.height || 10;
    if (cur && it.str.trim() && Math.abs(y - cur.y) > Math.max(cur.h, h) * 0.6) push();
    if (!cur) cur = {t:'', y, x, h:0, x2:x};
    if (it.str){
      // small raised digits (art. 2¹, dm³) become superscript characters
      const sup = cur.h && h < cur.h * 0.78 && y - cur.y > cur.h * 0.15 && /^\d{1,3}$/.test(it.str.trim());
      // ISAP unified texts print article indexes small and barely raised, in brackets: "Art. 18[3a]" -> "Art. 18³ᵃ"
      const idx = !sup && cur.h && h < cur.h * 0.78 && y - cur.y > -cur.h * 0.05 && /\d$/.test(cur.t) && /^\[\d{1,3}[a-z]{0,3}\]$/.test(it.str.trim());
      if (sup || idx){ cur.t += supText(it.str.trim().replace(/[[\]]/g, '')); cur.x2 = x + (it.width || 0); }
      else {
        if (cur.t && !/\s$/.test(cur.t) && !/^\s/.test(it.str) && x - cur.x2 > h * 0.2) cur.t += ' ';
        if (!cur.t.trim()) cur.y = y;
        cur.t += it.str; if (it.str.trim()) cur.h = Math.max(cur.h, h); cur.x2 = x + (it.width || 0);
      }
    }
    if (it.hasEOL) push();
  }
  push();
  return lines;
}
const median = a => { if (!a.length) return 0; const s = a.slice().sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
// running headers and footers (the same line at the top or bottom of many pages) and bare page numbers
function cleanPages(pages){
  const norm = t => fold(t).replace(/\d+/g, '#').replace(/\s+/g, ' ').trim();
  const edge = p => [...p.lines.slice(0, 2), ...p.lines.slice(-2)];
  const cnt = new Map();
  pages.forEach(p => new Set(edge(p).map(l => norm(l.t))).forEach(k => cnt.set(k, (cnt.get(k) || 0) + 1)));
  const lim = Math.max(3, pages.length * 0.4);
  for (const p of pages){
    const e = new Set(edge(p));
    p.lines = p.lines.filter(l => {
      if (!e.has(l)) return true;
      if (/^\s*[-–—]?\s*\d{1,4}\s*[-–—]?\s*$/.test(l.t)){ p.num = parseInt(l.t.replace(/\D/g, ''), 10); return false; }
      return !(pages.length >= 4 && cnt.get(norm(l.t)) >= lim);
    });
  }
  // printed page numbers are used in labels only when they run consistently with the file's pages
  const nums = pages.filter(p => p.num);
  const steady = nums.length >= Math.max(3, pages.length * 0.5) && nums.every(p => p.num - p.n === nums[0].num - nums[0].n);
  pages.forEach(p => { p.pg = steady ? p.n + (nums[0].num - nums[0].n) : p.n; });
  return pages;
}
function joinLine(a, b){
  if (/[a-ząćęłńóśźż]-$/i.test(a) && /^[a-ząćęłńóśźż]/.test(b)) return a.slice(0, -1) + b;
  return a + ' ' + b;
}
function paragraphs(pages){
  const body = median(pages.flatMap(p => p.lines.map(l => Math.round(l.h * 10) / 10))) || 10;
  const out = []; let para = null;
  const flush = () => { if (para){ para.text = para.text.replace(/\s+/g, ' ').trim(); if (para.text) out.push(para); } para = null; };
  for (const p of pages){
    let prev = null;
    for (const l of p.lines){
      const head = l.h > body * 1.12 && l.t.length < 160;
      const starts = /^(Art\.\s*\d|§\s*\d|Rozdział\s|DZIAŁ\s|Dział\s|\d{1,2}[.)]\s|[a-z]\)\s|[-•–·▪]\s)/.test(l.t);
      const cont = para && !para.h && !/[.!?:;]$/.test(para.text) && /^[a-ząćęłńóśźż]/.test(l.t);
      const fresh = !para || head || para.h || starts || (prev ? (prev.y - l.y) > Math.max(prev.h, l.h) * 1.75 : !cont);
      if (fresh){ flush(); para = {text:l.t, page:p.pg || p.n, h:head}; }
      else para.text = joinLine(para.text, l.t);
      prev = l;
    }
  }
  flush();
  return out;
}
// "scan" = no text layer, "enc" = text with broken Polish characters
function textQuality(text, pages, kind){
  if (text.replace(/\s/g, '').length / Math.max(1, pages) < (kind === 'slides' ? 25 : 200)) return 'scan';
  const letters = (text.match(/\p{L}/gu) || []).length || 1;
  const junk = (text.match(/[-�\u0000-\u0008\u000E-\u001F]/g) || []).length;
  const pl = (text.match(/[ąęśćżźłńĄĘŚĆŻŹŁŃ]/g) || []).length, moji = (text.match(/[¹¿œŸ¥ê]/g) || []).length;
  if (junk / letters > 0.03 || (moji > 20 && moji > pl)) return 'enc';
  return '';
}
function splitLong(text, max){
  if (text.length <= max) return [text];
  const out = []; let rest = text;
  while (rest.length > max){
    let cut = rest.lastIndexOf('. ', max); if (cut < max * 0.5) cut = rest.lastIndexOf(' ', max); if (cut < 1) cut = max;
    out.push(rest.slice(0, cut + 1).trim()); rest = rest.slice(cut + 1);
  }
  if (rest.trim()) out.push(rest.trim());
  return out;
}
const pageLabel = (a, b) => 's. ' + a + (b && b !== a ? '–' + b : '');
function bookChunks(paras){
  const out = []; let cur = null, head = '';
  const close = () => { if (cur && cur.text.trim()){ cur.label = pageLabel(cur.page, cur.page2); out.push(cur); } cur = null; };
  for (const p of paras){
    if (p.h){ if (cur && cur.text.length >= 400) close(); head = p.text; if (cur) cur.text += '\n' + p.text; continue; }
    for (const part of splitLong(p.text, 1700)){
      if (cur && ((cur.text.length >= 1200 && cur.text.length + part.length > 1800) || (cur.text.length >= 500 && cur.text.length + part.length > 2000))) close();
      if (!cur) cur = {page:p.page, page2:p.page, head, text:''};
      cur.text += (cur.text ? '\n' : '') + part; cur.page2 = p.page;
    }
  }
  close();
  return out;
}
function lawChunks(paras){
  const text = paras.map(p => p.text).join('\n'), pageAt = [];
  let off = 0; paras.forEach(p => { pageAt.push([off, p.page]); off += p.text.length + 1; });
  const page = o => { let pg = 1; for (const [a, n] of pageAt){ if (a > o) break; pg = n; } return pg; };
  const re = new RegExp('(?:^|\\n)\\s*Art\\.\\s*(\\d+[a-z]{0,3}' + SUP_RE + '*)\\.?\\s', 'g'), starts = []; let m;
  while ((m = re.exec(text))) starts.push({o:m.index + (m[0].startsWith('\n') ? 1 : 0), art:m[1]});
  const out = [];
  if (!starts.length) return bookChunks(paras);
  if (starts[0].o > 40) out.push({art:'', label:'tytuł i preambuła', page:1, text:text.slice(0, starts[0].o).trim()});
  starts.forEach((s, i) => {
    const t = text.slice(s.o, i + 1 < starts.length ? starts[i + 1].o : text.length).trim();
    const parts = t.length > 2500 ? splitLong(t, 1800) : [t];
    parts.forEach((pt, j) => out.push({art:s.art, label:'art. ' + s.art + (parts.length > 1 ? ' (cz. ' + (j + 1) + ')' : ''), page:page(s.o), text:pt}));
  });
  return out.filter(c => c.text);
}
function slideChunks(pages){
  return pages.map(p => {
    if (!p.lines.length) return null;
    const med = median(p.lines.map(l => l.h)), top = p.lines.reduce((a, l) => l.h > a.h ? l : a, p.lines[0]);
    const title = (top.h > med * 1.15 || p.lines.length <= 2) ? top.t : p.lines[0].t;
    return {slide:p.n, label:'slajd ' + p.n, title:title.slice(0, 140), page:p.n, text:p.lines.map(l => l.t).join('\n')};
  }).filter(Boolean);
}
// reads the PDF; slides that are only pictures come back in "need" (their text has to be read from the image, see startOcr)
async function readMaterial(file, kind, onProg){
  const buf = await file.arrayBuffer();
  let pages;
  try { pages = await pdfPages(buf, onProg); }
  catch (e){
    if (/password/i.test((e && (e.name + ' ' + e.message)) || '')) throw new Error('Ten PDF jest zabezpieczony hasłem. Otwórz go, zapisz bez hasła i dodaj jeszcze raz.');
    if (e && /import|module|fetch/i.test(e.message || '')) throw new Error('Nie udało się wczytać czytnika PDF. Sprawdź internet i spróbuj ponownie (pierwszy raz czytnik pobiera się z sieci).');
    throw new Error('Nie udało się odczytać tego PDF-a (' + ((e && e.message) || e) + ').');
  }
  cleanPages(pages);
  const all = pages.map(p => p.lines.map(l => l.t).join('\n')).join('\n');
  const q = textQuality(all, pages.length, kind);
  if (q === 'enc') throw new Error('Polskie znaki w tym PDF-ie są zapisane w sposób, którego nie da się poprawnie odczytać. Spróbuj innego wydania pliku.');
  if (kind === 'slides'){
    // a picture slide: no letters in its text layer (a slide number or a logo do not count). Short slides with a few words are not pictures.
    // In a deck that is mostly pictures, also slides with only a few words as text (a title over a pasted picture) are read, so their content is not lost.
    const letters = p => (p.lines.map(l => l.t).join(' ').match(/\p{L}/gu) || []).length;
    const pics = pages.filter(p => letters(p) < 4), scan = pics.length >= Math.max(1, Math.ceil(pages.length * 0.6));
    const need = (scan ? pages.filter(p => letters(p) < 40) : pics).map(p => p.n);
    // a few pictures among text slides (a photo, a diagram) are fine; many, or all, are worth reading
    if (need.length && (scan || need.length >= Math.max(3, Math.ceil(pages.length * 0.25)))) return {pages, need, scan};
    return {pages, need:[]};
  }
  if (q === 'scan') throw new Error('Ten PDF nie ma tekstu do odczytania – to najpewniej skan. Skanów podręczników i ustaw aplikacja jeszcze nie czyta (prezentacje złożone z obrazów odczyta).');
  return {pages, need:[]};
}
async function saveMaterial(pages, kind, name, course, lid, extra){
  const chunks = kind === 'slides' ? slideChunks(pages) : kind === 'law' ? lawChunks(paragraphs(pages)) : bookChunks(paragraphs(pages));
  if (!chunks.length) throw new Error('Nie znalazłem w tym PDF-ie tekstu.');
  const id = 'M' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  const recs = chunks.map((c, i) => ({...c, key:id + ':' + String(i).padStart(5, '0'), mid:id, i, k:[...wordKeys((c.head || '') + ' ' + (c.title || '') + ' ' + c.text)].join(' ')}));
  await DB.putMany('mchunks', recs);
  const rec = {id, kind, course, lid:lid || '', name:name.slice(0, 120), pages:pages.length, chars:recs.reduce((a, c) => a + c.text.length, 0), chunks:recs.length, added:Date.now()};
  if (kind === 'law') rec.arts = recs.filter(c => c.art).length;
  if (extra) Object.assign(rec, extra);
  await DB.putIn('materials', rec); MATS.push(rec);
  if (kind === 'slides' && !rec.lid) setTimeout(() => autoDecks(course).then(x => { if (x.length) rerenderMats(); }).catch(() => {}), 0);
  return rec;
}
async function importMaterial(file, kind, name, course, lid, onProg, extra){
  const r = await readMaterial(file, kind, onProg);
  if (r.need.length){ const e = new Error('Ta prezentacja to obrazy – tekst trzeba z nich odczytać.'); e.ocr = r; throw e; }
  return saveMaterial(r.pages, kind, name, course, lid, extra);
}
async function deleteMaterial(id){
  delete DECK_KEYS[id];
  await DB.delByIndex('mchunks', 'mid', id); await DB.delIn('materials', id); await DB.delIn('mfiles', id);
  MATS = MATS.filter(m => m.id !== id);
}
async function matChunks(mids){ const out = []; for (const id of mids) out.push(...await DB.byIndex('mchunks', 'mid', id)); return out; }
const fmtChars = n => n >= 1e6 ? (n / 1e6).toFixed(1).replace('.', ',') + ' mln znaków' : n >= 1000 ? Math.round(n / 1000) + ' tys. znaków' : n + ' znaków';
function matMeta(m){
  if (m.ocr){
    const o = m.ocr, part = o.done + ' z ' + o.total;
    if (o.state === 'queue') return 'Czeka na odczyt tekstu ze slajdów (' + o.total + ' ' + plural(o.total, 'slajd', 'slajdy', 'slajdów') + ') – zacznie się po poprzedniej prezentacji.';
    if (o.state === 'run') return 'Odczytuję tekst ze slajdów: ' + part + (o.wait === 'rec' ? ' · wstrzymane na czas nagrywania' : typeof o.wait === 'number' ? ' · czekam na limit ' + limName() + ' (' + o.wait + ' s)' : '');
    if (o.err === 'limit') return 'Wstrzymane na dzienny limit Groq: odczytano ' + part + ' slajdów. Dokończ jutro.';
    return (o.err ? 'Zatrzymane (' + o.err + ')' : 'Przerwane') + ': odczytano ' + part + ' slajdów.';
  }
  if (m.isap) return 'Ustawa · ' + (m.arts ? m.arts + ' art. · ' : '') + 'ISAP, ' + m.isap.what + ', pobrano ' + new Date(m.isap.at).toLocaleDateString('pl-PL');
  return [MAT_KIND[m.kind].lab, m.pages + ' ' + plural(m.pages, 'strona', 'strony', 'stron'), m.kind === 'law' && m.arts ? m.arts + ' art.' : m.kind === 'slides' ? (m.fromImages ? 'tekst odczytany z obrazów' : '') : fmtChars(m.chars)].filter(Boolean).join(' · ').replace(/(\d+) (strona|strony|stron)$/, (a, n) => m.kind === 'slides' ? n + ' ' + plural(+n, 'slajd', 'slajdy', 'slajdów') : a);
}
const ocrBtns = m => (m.ocr.state === 'run' ? '<button class="btn ghost sm" data-act="ocrstop" data-mid="' + esc(m.id) + '">Przerwij</button>' : '<button class="btn sec sm" data-act="ocrresume" data-mid="' + esc(m.id) + '">Dokończ</button><button class="icon-btn sm" data-act="matdel" data-mid="' + esc(m.id) + '" aria-label="Usuń materiał">' + icon('trash') + '</button>');
const matRow = (m, extra) => m.ocr
  ? '<div class="mat"><span class="mat-ic">' + icon(MAT_KIND[m.kind].ic) + '</span><div class="mat-main"><div class="mat-name">' + esc(m.name) + '</div><div class="mat-meta" id="ocr-' + esc(m.id) + '">' + esc(matMeta(m)) + '</div><div class="bar"><i id="ocrbar-' + esc(m.id) + '" style="width:' + Math.round(m.ocr.done / Math.max(1, m.ocr.total) * 100) + '%"></i></div></div>' + ocrBtns(m) + '</div>'
  : '<div class="mat"><span class="mat-ic">' + icon(MAT_KIND[m.kind].ic) + '</span><div class="mat-main"><div class="mat-name">' + esc(m.name) + '</div><div class="mat-meta">' + esc(matMeta(m)) + '</div></div>' + (extra || (m.isap ? '<button class="icon-btn sm" data-act="isapupd" data-mid="' + esc(m.id) + '" aria-label="Sprawdź, czy w ISAP jest nowszy tekst">' + icon('redo') + '</button>' : '') + '<button class="icon-btn sm" data-act="matdel" data-mid="' + esc(m.id) + '" aria-label="Usuń materiał">' + icon('trash') + '</button>') + '</div>';
let MAT_PENDING = null, MAT_ASK = null;
function guessKind(name){
  const n = fold(name);
  if (/ustaw|kodeks|dz\.?\s?u|isap|rozporz|konstytuc|\bk\.?[cpk]\.?|kpa|d20\d\d/.test(n)) return 'law';
  if (/prezent|slajd|wyklad|ppt|slides/.test(n)) return 'slides';
  return 'book';
}
function matForm(){
  const P = MAT_PENDING; if (!P) return '';
  if (P.ocr && !P.busy) return ocrPlanHtml(P);
  if (P.busy) return '<div class="matform"><div class="mat-name">' + esc(P.name) + '</div><p class="mute" id="matprog">' + esc(P.prog || 'Otwieram plik…') + '</p><div class="bar"><i id="matbar" style="width:' + (P.pct || 0) + '%"></i></div></div>';
  const kinds = P.lid ? ['slides'] : ['book', 'law', 'slides'];
  return '<div class="matform">' + (P.err ? '<p class="err">' + esc(P.err) + '</p>' : '') +
    '<label class="lbl first" for="matname">Nazwa</label><input id="matname" value="' + esc(P.name) + '" autocomplete="off">' +
    (kinds.length > 1 ? '<div class="lbl">Rodzaj</div><div class="seg mat-seg" role="radiogroup">' + kinds.map(k => '<button role="radio" data-act="matkind" data-k="' + k + '" class="' + (P.kind === k ? 'on' : '') + '" aria-checked="' + (P.kind === k) + '">' + MAT_KIND[k].lab + '</button>').join('') + '</div>' +
      '<p class="help" style="margin:6px 0 0">' + (P.kind === 'law' ? 'Ustawa dzielona jest na artykuły, więc w notatkach źródło będzie wyglądać jak „art. 46”.' : P.kind === 'slides' ? 'Prezentację bez przypisania wybierzesz potem na ekranie wykładu.' : 'Podręcznik albo rozdziały. W notatkach źródłem będzie numer strony.') + '</p>' : '') +
    (P.file && P.file.size > 25 * 1048576 ? '<p class="help ocr-note">' + icon('info') + 'Duży plik (' + Math.round(P.file.size / 1048576) + ' MB): wczytanie może potrwać kilka minut, a telefon w tym czasie zwolni. Zwykły tekst z PDF-a czyta się w telefonie i nie zużywa limitów Groq; zapytam osobno, gdyby trzeba było odczytywać obrazy.</p>' : '') +
    '<div class="row-btns" style="margin-top:14px"><button class="btn pri" data-act="matgo">Dodaj</button><button class="btn sec" data-act="matcancel">Anuluj</button></div></div>';
}
function matsPanel(c){
  const ms = MATS.filter(m => m.course === c).sort((a, b) => a.added - b.added);
  return '<section class="panel mats" id="matpanel"><h2 class="panel-title">' + icon('book') + 'Materiały</h2>' +
    '<p class="help" style="margin-top:0">Podręczniki, ustawy i prezentacje w PDF. Z nich powstają notatki „Do nauki”.</p>' +
    (ms.length ? '<div class="mat-list">' + ms.map(m => m.kind === 'slides' && !m.lid && matReady(m) ? matRow(m, '<button class="btn sec sm" data-act="deckfree" data-mid="' + esc(m.id) + '" aria-label="Notatki z prezentacji ' + esc(m.name) + ' bez nagrania">Opracuj</button><button class="icon-btn sm" data-act="matdel" data-mid="' + esc(m.id) + '" aria-label="Usuń materiał">' + icon('trash') + '</button>') : matRow(m)).join('') + '</div>' : '') +
    (ms.some(m => m.kind === 'slides' && !m.lid && matReady(m)) ? '<p class="help ocr-note">' + icon('info') + 'Prezentacja bez wykładu: „Opracuj” zrobi z niej osobny wpis z notatkami do nauki, bez nagrania. Gdy nagrasz wykład, do którego pasuje, dołączę ją do niego sama.</p>' : '') +
    (MAT_PENDING && !MAT_PENDING.lid ? matForm() : ISAP && ISAP.course === c ? isapForm() : '<div class="row-btns"><button class="btn sec" data-act="matadd" data-c="' + esc(c) + '">' + icon('plus') + 'Dodaj PDF</button><button class="btn sec" data-act="isapopen" data-c="' + esc(c) + '">' + icon('scale') + 'Ustawa z ISAP</button></div>') +
    (MAT_PENDING || (ISAP && ISAP.course === c) ? '' : '<button class="btn ghost wide notes-pick" data-act="notesimp" data-c="' + esc(c) + '">' + icon('upload') + 'Wczytaj gotowe notatki (bez AI)</button>') + '</section>';
}
function slidesPanel(L){
  const s = slidesFor(L), free = freeSlides(L.course);
  if (MAT_PENDING && MAT_PENDING.lid === L.id) return '<section class="panel mats" id="matpanel"><h2 class="panel-title">' + icon('slides') + 'Prezentacja do tego wykładu</h2>' + matForm() + '</section>';
  return '<section class="panel mats" id="matpanel"><h2 class="panel-title">' + icon('slides') + 'Prezentacja do tego wykładu</h2>' +
    MATS.filter(m => m.ocr && m.ocr.lid === L.id).map(m => '<div class="mat-list">' + matRow(m) + '</div>').join('') +
    (s ? matRow(s, '<button class="btn ghost sm" data-act="slideoff" data-mid="' + esc(s.id) + '">Odłącz</button>') +
        (s.auto ? '<p class="help ocr-note" id="deckauto">Dobrana sama: na wykładzie padło najwięcej słów z tej prezentacji. Jeśli to nie ta, odłącz ją i wybierz właściwą – tej już sama nie dołączę.</p>' : '')
      : '<p class="help" style="margin-top:0">Ze slajdów powstaje układ notatek „Do nauki”. Bez prezentacji tematy wezmę z notatek z zajęć.</p>' +
        (free.length ? '<div class="mat-list">' + free.map(m => matRow(m, '<button class="btn sec sm" data-act="slideon" data-id="' + esc(L.id) + '" data-mid="' + esc(m.id) + '">Wybierz</button>')).join('') + '</div>' : '') +
        '<button class="btn sec" data-act="matadd" data-c="' + esc(L.course) + '" data-lid="' + esc(L.id) + '">' + icon('plus') + 'Dodaj prezentację (PDF)</button>') + '</section>';
}
async function runImport(){
  const P = MAT_PENDING; if (!P || P.busy) return;
  P.name = (($('#matname') || {}).value || P.name).trim() || P.name;
  P.busy = true; P.err = ''; render();
  try {
    const r = await readMaterial(P.file, P.kind, (n, tot) => {
      P.prog = 'Czytam stronę ' + n + ' z ' + tot + '…'; P.pct = Math.round(n / tot * 100);
      const a = $('#matprog'), b = $('#matbar'); if (a) a.textContent = P.prog; if (b) b.style.width = P.pct + '%';
    });
    if (r.need.length){ P.ocr = {need:r.need, total:r.pages.length, pages:r.pages, scan:!!r.scan}; P.busy = false; render(); return; }    // ask first: reading pictures uses Groq
    const rec = await saveMaterial(r.pages, P.kind, P.name, P.course, P.lid);
    MAT_PENDING = null; render(); toast('Dodano: ' + rec.name + ' (' + matMeta(rec) + ')');
  } catch (e){ P.busy = false; P.err = e.message || String(e); render(); }
}

/* ---------- slides that are only pictures: the text is read from each slide by a model that reads images ---------- */
// Runs once, when the presentation is added; afterwards the slides are plain text like any other.
// Uses the model that reads screenshots (its own daily limit at Groq), pauses at the daily limit and while recording, and can be finished later.
const OCR_LIMIT = {tpd:200000, tpm:7000};      // Groq free plan for that model: 200 thousand tokens a day, 8 thousand a minute (the app keeps under 7)
const OCR_TOK = 1600;                          // tokens for one slide before the app has measured it (picture about 1000 + instruction + text)
const OCR_SIDE = 1280;                         // longer side of the picture sent, in pixels: enough for slide text, few tokens
const ocrModel = () => CFG.visionModel || 'qwen/qwen3.8-27b';
const ocrTok = () => Math.max(400, Math.min(6000, Math.round(+CFG.ocrTok || OCR_TOK)));
const SYS_OCR = `Przepisz tekst widoczny na slajdzie z prezentacji do wykładu. Pierwsza linia to tytuł slajdu (jeśli go nie ma, napisz krótko, czego dotyczy slajd, i dodaj na końcu „(bez tytułu)”). Dalej przepisz cały pozostały tekst w kolejności czytania: każdy punkt albo akapit w osobnej linii, punkty zaczynaj od „- ”, wiersze tabeli zapisz jako komórki rozdzielone „ | ”. Przepisuj wiernie, z polskimi znakami, numerami artykułów i liczbami dokładnie tak, jak są na slajdzie. Nie opisuj zdjęć ani grafik, nie streszczaj, nie dodawaj nic od siebie. Jeśli na slajdzie nie ma żadnego tekstu, zwróć tylko słowo BRAK.`;
// how long it takes and how much of the day's limit it uses
function ocrEstimate(n){
  const tok = ocrTok(), perMin = Math.max(1, Math.floor(OCR_LIMIT.tpm / tok)), perDay = Math.max(1, Math.floor(OCR_LIMIT.tpd / tok));
  const min = Math.max(1, Math.ceil(n / perMin)), days = Math.ceil(n / perDay);
  return {n, tok, min, days, perDay, pct:Math.round(n * tok / OCR_LIMIT.tpd * 100)};
}
const fmtMin = m => m < 60 ? m + ' min' : (Math.floor(m / 60) + ' godz.' + (m % 60 ? ' ' + (m % 60) + ' min' : ''));
function ocrPlanHtml(P){
  const e = ocrEstimate(P.ocr.need.length), big = e.days > 1 || e.pct >= 25 || e.min >= 15;
  const what = P.ocr.scan ? 'Ta prezentacja to same obrazy, bez tekstu do skopiowania.' : P.ocr.need.length + ' z ' + P.ocr.total + ' slajdów to same obrazy, bez tekstu do skopiowania.';
  return '<div class="matform"><div class="mat-name">' + esc(P.name) + '</div>' +
    '<p style="margin:6px 0 0">' + esc(what) + ' Aplikacja może odczytać z nich tekst – raz, teraz – a potem używać go jak zwykłych slajdów.</p>' +
    '<div class="ocr-est' + (big ? ' big' : '') + '">' + (big ? icon('alert') : icon('info')) + '<div>' +
      '<b>Szacunek: ok. ' + fmtMin(e.min) + ' i ok. ' + Math.round(e.n * e.tok / 1000) + ' tys. tokenów.</b> ' +
      (e.days > 1
        ? 'To więcej niż dzienny darmowy limit modelu, który czyta obrazy (mieści się ok. ' + e.perDay + ' slajdów na dobę), więc odczyt potrwa ok. ' + e.days + ' ' + plural(e.days, 'dzień', 'dni', 'dni') + ': sam zatrzyma się na limicie, a następnego dnia dokończysz go jednym stuknięciem.'
        : 'To ok. ' + Math.max(1, e.pct) + '% dziennego darmowego limitu modelu, który czyta obrazy.') +
      ' Ten limit nie dotyczy głównego modelu notatek z wykładów; ten model jest tylko ich ostatnim zapasowym.' +
      ' Odczyt działa w tle, wstrzymuje się na czas nagrywania i można go przerwać.</div></div>' +
    '<div class="row-btns" style="margin-top:14px"><button class="btn pri" data-act="ocrgo">' + icon('slides') + 'Odczytaj tekst' + (e.n > 1 ? ' (' + e.n + ' ' + plural(e.n, 'slajd', 'slajdy', 'slajdów') + ')' : '') + '</button>' +
      (P.ocr.scan ? '' : '<button class="btn sec" data-act="ocrskip">Dodaj bez nich</button>') + '<button class="btn ghost" data-act="matcancel">Anuluj</button></div></div>';
}
// slide picture: JPEG with the longer side about OCR_SIDE pixels
async function slideJpeg(doc, n){
  const page = await doc.getPage(n);
  try {
    const v1 = page.getViewport({scale:1}), scale = Math.min(3, OCR_SIDE / Math.max(v1.width, v1.height)), v = page.getViewport({scale});
    const cv = document.createElement('canvas'); cv.width = Math.round(v.width); cv.height = Math.round(v.height);
    const cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height);
    await page.render({canvasContext:cx, viewport:v}).promise;
    const url = cv.toDataURL('image/jpeg', 0.78); cv.width = cv.height = 0; return url;
  } finally { page.cleanup(); }
}
function ocrChunk(text, n){
  const lines = String(text || '').replace(/```[a-z]*\n?|```/g, '').split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  if (!lines.length || (lines.length === 1 && /^brak\.?$/i.test(lines[0]))) return null;
  const title = lines[0].replace(/^#+\s*/, '').replace(/\s*\(bez tytułu\)\s*$/i, '').slice(0, 140);
  return {slide:n, label:'slajd ' + n, title, page:n, text:[title, ...lines.slice(1)].join('\n').slice(0, 6000), ocr:true};
}
const slideKey = (mid, n) => mid + ':' + String(n).padStart(5, '0');
function chunkRec(mid, c){ return {...c, key:slideKey(mid, c.slide), mid, i:c.slide, k:[...wordKeys((c.title || '') + ' ' + c.text)].join(' ')}; }
// starts reading: keeps the PDF on the device until the text is read, saves the slides that already have text
async function startOcr(P){
  const id = 'M' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  const need = new Set(P.ocr.need);
  const textSlides = slideChunks(P.ocr.pages.filter(p => !need.has(p.n)));
  await DB.putIn('mfiles', {mid:id, blob:P.file});
  if (textSlides.length) await DB.putMany('mchunks', textSlides.map(c => chunkRec(id, c)));
  const rec = {id, kind:'slides', course:P.course, lid:'', name:P.name.slice(0, 120), pages:P.ocr.total, chars:0, chunks:0, added:Date.now(),
    ocr:{todo:[...need].sort((a, b) => a - b), total:need.size, done:0, state:OCR_RUN ? 'queue' : 'run', err:'', lid:P.lid || ''}};      // a lecture's slides are attached when the text is complete; 'queue' waits for the one being read
  await DB.putIn('materials', rec); MATS.push(rec);
  runOcr(id);
  return rec;
}
let OCR_RUN = '', OCR_STOP = false;
function ocrUi(m){
  const el = document.getElementById('ocr-' + m.id); if (el) el.textContent = matMeta(m);
  const bar = document.getElementById('ocrbar-' + m.id); if (bar) bar.style.width = Math.round(m.ocr.done / Math.max(1, m.ocr.total) * 100) + '%';
}
async function runOcr(mid){
  const m = MATS.find(x => x.id === mid); if (!m || !m.ocr || OCR_RUN) return;
  OCR_RUN = mid; OCR_STOP = false; m.ocr.state = 'run'; m.ocr.err = ''; await DB.putIn('materials', m); rerenderMats();
  let doc = null, goOn = false;
  try {
    const f = await DB.get('mfiles', mid);
    if (!f || !f.blob) throw Object.assign(new Error('Na urządzeniu nie ma już pliku tej prezentacji. Usuń ją i dodaj jeszcze raz.'), {fatal:true});
    const pdfjs = await loadPdfjs();
    doc = await pdfjs.getDocument({data:new Uint8Array(await f.blob.arrayBuffer()), cMapUrl:new URL('vendor/pdfjs/cmaps/', location.href).href, cMapPacked:true, isEvalSupported:false, disableFontFace:true}).promise;
    while (m.ocr.todo.length){
      if (OCR_STOP) throw Object.assign(new Error(''), {stopped:true});
      while (R){ m.ocr.wait = 'rec'; ocrUi(m); await sleep(4000); if (OCR_STOP) throw Object.assign(new Error(''), {stopped:true}); }
      m.ocr.wait = '';
      const n = m.ocr.todo[0];
      const img = await slideJpeg(doc, n);
      const out = await chat(SYS_OCR, 'Slajd ' + n + ' z ' + m.pages + '.', sec => { m.ocr.wait = sec; ocrUi(m); }, {images:[img], model:ocrModel(), imgTok:ocrTok() - 300, effort:'low'});
      m.ocr.wait = '';
      if (LAST_TOKENS) CFG.ocrTok = Math.round(CFG.ocrTok ? CFG.ocrTok * 0.7 + LAST_TOKENS * 0.3 : LAST_TOKENS);     // learn the real cost of a slide
      const c = ocrChunk(out, n);
      if (c) await DB.putMany('mchunks', [chunkRec(mid, c)]);
      m.ocr.todo.shift(); m.ocr.done++;
      await DB.putIn('materials', m); saveCfg(); ocrUi(m);
    }
    // done: the slides are ordinary text now
    const ch = await DB.byIndex('mchunks', 'mid', mid), want = m.ocr.lid;
    m.chunks = ch.length; m.chars = ch.reduce((a, c) => a + c.text.length, 0); m.fromImages = m.ocr.total; delete m.ocr;
    const L = want && LECT.find(l => l.id === want); if (L && !slidesFor(L)) m.lid = want;
    await DB.putIn('materials', m); await DB.delIn('mfiles', mid);
    for (const k of Object.keys(STT_TERMS)) delete STT_TERMS[k];
    toast(ch.length ? 'Odczytano tekst prezentacji „' + m.name + '”' : 'W prezentacji „' + m.name + '” nie znalazłem tekstu', 4000);
    if (ch.length && !m.lid) setTimeout(() => autoDecks(m.course).then(x => { if (x.length) rerenderMats(); }).catch(() => {}), 4300);
    goOn = true;
  } catch (e){
    goOn = !!e.stopped;     // after an error (a limit, a refused picture) the next deck would only hit the same wall
    const mm = MATS.find(x => x.id === mid);
    if (mm && mm.ocr){
      mm.ocr.state = 'paused'; mm.ocr.wait = '';
      mm.ocr.err = e.stopped ? '' : e.status === 429 && e.daily ? 'limit' : (e.status === 400 || e.status === 404) ? 'Model ' + ocrModel() + ' nie przyjął obrazu slajdu (' + String(e.message || '').slice(0, 120) + ').' : (e.message || String(e)).slice(0, 300);
      await DB.putIn('materials', mm);
      if (!e.stopped) toast(mm.ocr.err === 'limit' ? 'Wyczerpany dzienny limit modelu, który czyta obrazy. Odczyt prezentacji dokończysz jutro' : 'Odczyt prezentacji się zatrzymał: ' + mm.ocr.err, 6000);
    }
  } finally {
    try { if (doc) await doc.destroy(); } catch {}
    OCR_RUN = ''; OCR_STOP = false; rerenderMats();
    const next = goOn && MATS.find(x => x.ocr && x.ocr.state === 'queue');
    if (next) setTimeout(() => runOcr(next.id), 300);
  }
}
function rerenderMats(){ try { if ((VIEW.name === 'course' || VIEW.name === 'lecture') && !(MAT_PENDING && MAT_PENDING.busy)) render(); } catch {} }
const matReady = m => !m.ocr;     // slides still being read are not used for notes yet

/* ---------- statutes straight from ISAP (the Sejm's public ELI API, which allows requests from this page) ---------- */
const ELI_API = 'https://api.sejm.gov.pl/eli';
const ELI_RE = /^(DU|MP)\/(\d{4})\/(\d{1,5})$/, ELI_FILE = /^[A-Za-z0-9_-]{1,60}\.pdf$/;
const ELI_AMEND = /o zmianie|zmieniaj[aą]c|wprowadzaj[aą]c|o uchyleniu|o ratyfikacji|przepisy wprowadz/i;
let ISAP = null;                    // {course, q, items, busy, err, prog, pct}
async function eliGet(path, asBuf){
  let r;
  try { r = await fetch(ELI_API + path, {credentials:'omit', referrerPolicy:'no-referrer', cache:'no-store'}); }
  catch { throw new Error('Nie udało się połączyć z ISAP. Sprawdź internet i spróbuj ponownie.'); }
  if (!r.ok) throw new Error('ISAP odpowiedział błędem ' + r.status + '. Spróbuj za chwilę.');
  return asBuf ? r.arrayBuffer() : r.json();
}
const eliPath = eli => { const m = ELI_RE.exec(String(eli || '')); return m ? '/acts/' + m[1] + '/' + m[2] + '/' + m[3] : null; };
function eliShort(title){
  let t = String(title || '').replace(/\s+/g, ' ').trim().replace(/\.$/, '');
  t = t.replace(/^Ustawa z dnia \d{1,2} \S+ \d{4} r\.\s*[-–]?\s*/i, m => '');
  t = t.replace(/^(Konstytucja Rzeczypospolitej Polskiej) z dnia .*$/i, '$1');
  if (/^o\s/i.test(t)) t = 'Ustawa ' + t;
  return (t.charAt(0).toUpperCase() + t.slice(1)).slice(0, 110) || 'Ustawa';
}
// statutes first, the act itself before the acts that amend it, acts in force before repealed ones
function isapRank(items, q){
  const words = fold(q).split(/[^a-z0-9]+/).filter(w => w.length > 2);
  const scored = (items || []).filter(a => a && ELI_RE.test(a.ELI) && typeof a.title === 'string' && /^(Ustawa|Konstytucja|Rozporządzenie|Dekret)$/.test(a.type)).map(a => {
    const ft = fold(a.title); let s = 0;
    if (a.inForce === 'IN_FORCE') s += 100;
    if (a.type === 'Ustawa' || a.type === 'Konstytucja') s += 40;
    if (ELI_AMEND.test(a.title)) s -= 80;
    s += words.filter(w => ft.includes(w)).length * 10 - a.title.length / 20;
    return {a, s};
  }).sort((x, y) => y.s - x.s);
  const main = scored.filter(x => !ELI_AMEND.test(x.a.title)), acts = main.filter(x => x.a.type === 'Ustawa' || x.a.type === 'Konstytucja');
  return (acts.length ? acts : main.length ? main : scored).slice(0, 8).map(x => x.a);   // regulations only when no statute matches
}
async function isapSearch(){
  const q = (($('#isapq') || {}).value || '').trim(); if (!ISAP) return;
  ISAP.q = q; ISAP.err = '';
  if (q.length < 3){ ISAP.err = 'Wpisz co najmniej 3 litery, np. kodeks pracy.'; render(); return; }
  ISAP.busy = true; ISAP.prog = 'Szukam w ISAP…'; ISAP.pct = 0; render();
  try {
    const j = await eliGet('/acts/search?' + new URLSearchParams({title:q, publisher:'DU', limit:'500'}));
    ISAP.items = isapRank(j && j.items, q);
    if (!ISAP.items.length) ISAP.err = 'Nie znalazłem takiego aktu. Spróbuj innych słów z tytułu, np. „postępowania administracyjnego”.';
  } catch (e){ ISAP.err = e.message; }
  ISAP.busy = false; render();
}
// which text to take: the unified text kept up to date by the Sejm Chancellery, else the newest consolidated text, else the published one
async function isapSource(eli){
  const path = eliPath(eli); if (!path) throw new Error('Zły identyfikator aktu.');
  const d = await eliGet(path);
  const fileOf = (x, t) => (x.texts || []).find(f => f && f.type === t && ELI_FILE.test(f.fileName || ''));
  let f = fileOf(d, 'U');
  if (f) return {d, eli, type:'U', file:f.fileName, what:'tekst ujednolicony'};
  const tj = ((d.references || {})['Inf. o tekście jednolitym'] || []).map(r => r && r.id).filter(id => ELI_RE.test(id || ''))
    .sort((a, b) => { const [, ya, pa] = ELI_RE.exec(a), [, yb, pb] = ELI_RE.exec(b); return (+yb - +ya) || (+pb - +pa); })[0];
  if (tj){
    const dd = await eliGet(eliPath(tj));
    f = fileOf(dd, 'T') || fileOf(dd, 'I') || fileOf(dd, 'O');
    if (f) return {d, eli:tj, type:f.type, file:f.fileName, what:'tekst jednolity ' + String(dd.displayAddress || tj).slice(0, 40)};
  }
  f = fileOf(d, 'T') || fileOf(d, 'I') || fileOf(d, 'O');
  if (f) return {d, eli, type:f.type, file:f.fileName, what:'tekst ogłoszony'};
  throw new Error('ISAP nie ma pliku PDF z tekstem tego aktu.');
}
async function isapDownload(eli, course, name, onProg){
  const src = await isapSource(eli);
  onProg && onProg('Pobieram ' + src.what + '…', 0);
  const buf = await eliGet(eliPath(src.eli) + '/text/' + src.type + '/' + src.file, true);
  if (!buf || buf.byteLength < 1000 || new TextDecoder().decode(new Uint8Array(buf, 0, 5)) !== '%PDF-') throw new Error('ISAP zwrócił plik, który nie jest PDF-em.');
  if (buf.byteLength > 40 * 1048576) throw new Error('Ten plik z ISAP jest za duży.');
  const title = name || eliShort(src.d.title);
  return importMaterial(new Blob([buf], {type:'application/pdf'}), 'law', title, course, '', (n, tot) => onProg && onProg('Czytam stronę ' + n + ' z ' + tot + '…', Math.round(n / tot * 100)),
    {isap:{eli:String(eli), what:src.what, at:Date.now(), change:String(src.d.changeDate || '').slice(0, 30)}});
}
function isapProg(t, pct){
  if (!ISAP) return; ISAP.prog = t; ISAP.pct = pct;
  const a = $('#isapprog'), b = $('#isapbar'); if (a) a.textContent = t; if (b) b.style.width = pct + '%';
}
async function isapAdd(eli){
  if (!ISAP || ISAP.busy || !ELI_RE.test(eli || '')) return;
  const a = (ISAP.items || []).find(x => x.ELI === eli);
  ISAP.busy = true; ISAP.err = ''; ISAP.prog = 'Sprawdzam tekst w ISAP…'; ISAP.pct = 0; render();
  try {
    const rec = await isapDownload(eli, ISAP.course, a ? eliShort(a.title) : '', isapProg);
    const qk = ISAP.quiz; ISAP = null;
    if (qk && QPICK[qk]) QPICK[qk].add('M:' + rec.id);          // added from the flashcards: ticked at once
    render(); toast('Dodano: ' + rec.name + ' (' + rec.arts + ' art.)' + (qk ? '. Zaznaczona jako źródło fiszek' : ''), 3500);
  } catch (e){ if (ISAP){ ISAP.busy = false; ISAP.err = e.message || String(e); render(); } }
}
async function isapUpdate(mid){
  const m = MATS.find(x => x.id === mid); if (!m || !m.isap || WORKING) return;
  toast('Sprawdzam ISAP…', 8000);
  try {
    const src = await isapSource(m.isap.eli);
    if (String(src.d.changeDate || '').slice(0, 30) === m.isap.change && src.what === m.isap.what){ toast('Masz najnowszy tekst z ISAP.'); return; }
    toast('W ISAP jest nowszy tekst. Pobieram…', 15000);
    const rec = await isapDownload(m.isap.eli, m.course, m.name, null);
    await deleteMaterial(m.id); render(); toast('Zaktualizowano: ' + rec.name + ' (' + rec.isap.what + ')', 3500);
  } catch (e){ toast(e.message || String(e), 5000); }
}
function isapForm(){
  const I = ISAP;
  if (I.busy) return '<div class="matform"><div class="mat-name">ISAP</div><p class="mute" id="isapprog">' + esc(I.prog || 'Czekam na ISAP…') + '</p><div class="bar"><i id="isapbar" style="width:' + (I.pct || 0) + '%"></i></div></div>';
  return '<div class="matform">' + (I.err ? '<p class="err">' + esc(I.err) + '</p>' : '') +
    '<label class="lbl first" for="isapq">Nazwa ustawy</label><div class="isap-row"><input id="isapq" value="' + esc(I.q || '') + '" placeholder="np. kodeks pracy" autocomplete="off" enterkeyhint="search"><button class="btn pri sm" data-act="isapgo">' + icon('search') + 'Szukaj</button></div>' +
    (I.items && I.items.length ? '<div class="mat-list isap-list">' + I.items.map(a => '<div class="mat"><span class="mat-ic">' + icon('scale') + '</span><div class="mat-main"><div class="mat-name">' + esc(eliShort(a.title)) + '</div><div class="mat-meta">' + esc([a.displayAddress, a.status].filter(Boolean).join(' · ')) + '</div></div><button class="btn sec sm" data-act="isapadd" data-eli="' + esc(a.ELI) + '">Dodaj</button></div>').join('') + '</div>' : '') +
    '<p class="help" style="margin:8px 0 0">Aplikacja pobierze z ISAP aktualny tekst (ujednolicony albo jednolity) i podzieli go na artykuły. Tekst ujednolicony przygotowuje Kancelaria Sejmu; nie jest urzędowy, ale uwzględnia wszystkie zmiany.</p>' +
    '<div class="row-btns" style="margin-top:12px"><button class="btn sec" data-act="isapclose">Zamknij</button></div></div>';
}

/* ================= "Do nauki": slides give the outline, textbook and statute the content, the lecture the emphasis ================= */
const STUDY_TOK = 5400;           // estTokens budget for one topic request (with the system prompt)
const STUDY_TOK_CLAUDE = 16000;   // the same with a Claude key: longer passages and more of the transcript
const STUDY_OUT = 900;            // expected answer, used for the estimate shown to the person
const SYS_STUDY = `Opracowujesz jeden temat wykładu w notatkę do nauki dla studenta prawa. Dostajesz źródła pisane z identyfikatorami w nawiasach kwadratowych ([P…] prezentacja, [K…] podręcznik, [U…] ustawa) oraz transkrypcję wykładu [W].

Zasady wierności – ważniejsze niż kompletność:
1. Definicje, przesłanki, elementy, liczby, daty, jednostki i numery artykułów bierz wyłącznie ze źródeł pisanych P, K, U, w ich brzmieniu. Transkrypcja nie jest źródłem liczb ani definicji, bo rozpoznawanie mowy przekręca słowa i liczby.
2. Z wykładu bierz tylko: to, co wykładowca podkreślił, jego przykłady, uwagi o egzaminie i wyjaśnienia, których nie ma w materiałach. Wyjaśnienie spoza materiałów oznacz na końcu dopiskiem „(tylko z wykładu, sprawdź)”.
3. Gdy transkrypcja różni się od źródła pisanego (inna liczba, jednostka, warunek, przeczenie), podaj wersję ze źródła i dodaj blok "> [!SPR]" z jednym zdaniem, czym różni się nagranie.
4. Nie dopisuj niczego z własnej wiedzy. Jeśli źródła nie wystarczają, napisz krótko, czego w materiałach brakuje.
5. Pomijaj sprawy organizacyjne, dygresje, anegdoty i powtórzenia. Treść z bloku albo tabeli nie powtarza się w punktach.
6. Jednostki zapisuj dokładnie jak w źródle (‰ to nie %).

Źródło przy każdym elemencie: na końcu każdego punktu, w pierwszej linii każdego bloku i w osobnej linii pod tabelą dopisz w nawiasach klamrowych identyfikatory źródeł, z których pochodzi treść, np. {U1} albo {K1, P8}. Dla treści z wykładu użyj {W}. Używaj tylko identyfikatorów, które dostałeś.

Forma (Markdown po polsku):
- Zacznij od nagłówka "## " z tytułem tematu.
- Bloki – każda linia bloku zaczyna się od "> ":
> [!DEF] **pojęcie** – definicja {U1}
> [!PRZ] Przesłanki {K1}
> 1. …
> [!EX] przykład ze źródeł albo od wykładowcy {W}
> [!WYK] to, co wykładowca podkreślił {W}
> [!EGZ] uwaga o egzaminie – tylko gdy wykładowca sam to powiedział {W}
> [!SPR] czym nagranie różni się od źródła {W, U1}
- Porównanie pojęć według tych samych cech zapisz jako tabelę Markdown (najwyżej 4 kolumny).
- Resztę zapisz zwięzłymi punktami "- ".
- Na końcu najwyżej 2 pytania kontrolne z treści źródeł pisanych, sprawdzające rozumienie: "?? pytanie || krótka odpowiedź {U1}". Bez pytań o liczby z przykładów i statystyk.
- Jeśli wykładowca zapowiedział kolokwium, egzamin albo termin oddania pracy, na samym końcu dopisz linię "@termin RRRR-MM-DD GG:MM | opis" (godzina opcjonalna, datę licz od daty wykładu). Nie twórz takich linii z dat w materiałach ani dla kolejnych zwykłych zajęć.
- Zwróć tylko notatkę, bez wstępów i komentarzy.`;
// the same notes from a presentation alone: no recording, so nothing about what the lecturer stressed, no exam remarks, no dates of colloquia
const SYS_STUDY_DECK = `Opracowujesz jeden temat z prezentacji do wykładu w notatkę do nauki dla studenta prawa. Nagrania wykładu nie ma. Dostajesz tylko źródła pisane z identyfikatorami w nawiasach kwadratowych ([P…] prezentacja, [K…] podręcznik, [U…] ustawa).

Zasady wierności – ważniejsze niż kompletność:
1. Definicje, przesłanki, elementy, liczby, daty, jednostki i numery artykułów bierz wyłącznie ze źródeł, w ich brzmieniu.
2. Slajdy są skrótowe: zapisz ich treść pełnymi, zrozumiałymi zdaniami, a rozwinięcia bierz z podręcznika i ustawy. Gdy slajd jest jedynym źródłem, trzymaj się tego, co na nim jest, i nie dopowiadaj, co autor miał na myśli.
3. Gdy slajd różni się od ustawy albo podręcznika (inna liczba, termin, warunek, przeczenie), podaj wersję z ustawy (a gdy jej nie ma – z podręcznika) i dodaj blok "> [!SPR]" z jednym zdaniem, czym różni się slajd.
4. Nie dopisuj niczego z własnej wiedzy. Jeśli źródła nie wystarczają, napisz krótko, czego w materiałach brakuje.
5. Pomijaj sprawy organizacyjne i powtórzenia. Treść z bloku albo tabeli nie powtarza się w punktach.
6. Jednostki zapisuj dokładnie jak w źródle (‰ to nie %).

Źródło przy każdym elemencie: na końcu każdego punktu, w pierwszej linii każdego bloku i w osobnej linii pod tabelą dopisz w nawiasach klamrowych identyfikatory źródeł, z których pochodzi treść, np. {U1} albo {K1, P8}. Używaj tylko identyfikatorów, które dostałeś.

Forma (Markdown po polsku):
- Zacznij od nagłówka "## " z tytułem tematu.
- Bloki – każda linia bloku zaczyna się od "> ":
> [!DEF] **pojęcie** – definicja {U1}
> [!PRZ] Przesłanki {K1}
> 1. …
> [!EX] przykład ze źródeł {P3}
> [!SPR] czym slajd różni się od ustawy albo podręcznika {P3, U1}
- Porównanie pojęć według tych samych cech zapisz jako tabelę Markdown (najwyżej 4 kolumny).
- Resztę zapisz zwięzłymi punktami "- ".
- Na końcu najwyżej 2 pytania kontrolne z treści źródeł, sprawdzające rozumienie: "?? pytanie || krótka odpowiedź {U1}". Bez pytań o liczby z przykładów i statystyk.
- Zwróć tylko notatkę, bez wstępów i komentarzy.`;
const SYS_GROUP = `Dostajesz listę slajdów prezentacji z wykładu (numer i początek tekstu). Pogrupuj kolejne slajdy w 8–15 tematów do nauki. Pomiń slajd tytułowy, plan wykładu, literaturę i podziękowania. Odpowiedz wyłącznie JSON: {"topics":[{"title":"krótki tytuł tematu","slides":[2,3]}]}. Slajdy w temacie muszą być kolejne.`;
const SKIP_SLIDE = /^(dzi[eę]kuj[eę]|pytania\??$|plan (wyk[lł]adu|zaj[eę][cć]|prezentacji)|agenda|literatura|bibliografia|[zź]r[oó]d[lł]a$|spis tre[sś]ci|koniec$)/i;
const normTitle = t => fold(t).replace(/\(?\s*(c\.?\s?d\.?|ciag dalszy)\s*\)?\.?\s*$/, '').replace(/\(\s*\d+\s*\)\s*$/, '').replace(/\s\d+\s*\/\s*\d+\s*$/, '').replace(/^\d+[.)]\s*/, '').replace(/[\s:.,–-]+$/, '').trim();
const tokOf = s => [...wordKeys(s)];
const ARTS_RE = new RegExp('\\bart\\.?\\s*(\\d+[a-z]{0,3}' + SUP_RE + '*)', 'gi');
const artsIn = t => [...String(t).matchAll(ARTS_RE)].map(m => m[1].toLowerCase());

// slides -> topics; null when the titles do not tell the topics apart (then the model groups them)
function groupSlides(chunks){
  let sl = chunks.filter(c => c.text.replace(/\s/g, '').length >= 12 && !SKIP_SLIDE.test(c.title.trim()));
  if (sl.length > 3 && sl[0].slide === 1 && chunks[0].text.length < 220 && chunks[0].text.split('\n').length <= 4) sl = sl.slice(1);
  if (!sl.length) return [];
  const titles = sl.map(c => normTitle(c.title));
  if (sl.length >= 6 && new Set(titles).size < sl.length * 0.3) return null;
  let g = [];
  sl.forEach((c, i) => {
    const last = g[g.length - 1];
    if (last && last.key === titles[i]) { last.slides.push(c.slide); last.text += '\n' + c.text; }
    else g.push({key:titles[i], title:c.title.replace(/\s*\(\s*c\.?\s?d\.?\s*\)\s*$/i, '').trim(), slides:[c.slide], text:c.text});
  });
  while (g.length > 15){
    let best = -1, bs = -1;
    for (let i = 0; i + 1 < g.length; i++){
      const a = new Set(tokOf(g[i].title)), b = tokOf(g[i + 1].title); let ov = b.filter(k => a.has(k)).length;
      const sc = ov * 10000 - (g[i].text.length + g[i + 1].text.length);
      if (sc > bs){ bs = sc; best = i; }
    }
    const a = g[best], b = g.splice(best + 1, 1)[0];
    a.slides.push(...b.slides); a.text += '\n' + b.text; if (!fold(a.title).includes(fold(b.title))) a.title = a.title + '; ' + b.title;
  }
  return g.map(x => ({title:x.title, slides:x.slides, text:x.text}));
}
async function groupSlidesAI(chunks){
  const list = chunks.map(c => c.slide + ': ' + c.text.replace(/\s+/g, ' ').slice(0, 110)).join('\n');
  const out = await chat(SYS_GROUP, list.slice(0, room(7000, 20000)), null, {effort:'low', small:() => list.slice(0, 7000)});
  const j = parseJsonObj(out), by = new Map(chunks.map(c => [c.slide, c]));
  return (j.topics || []).map(t => {
    const sl = (t.slides || []).map(Number).filter(n => by.has(n));
    return sl.length ? {title:String(t.title || '').slice(0, 120) || by.get(sl[0]).title, slides:sl, text:sl.map(n => by.get(n).text).join('\n')} : null;
  }).filter(Boolean);
}
// topics from the lecture's own notes when there is no presentation
function topicsFromNotes(L){
  const out = []; let cur = null;
  for (const line of tidyNotes(L.notes || '', true).split('\n')){
    const m = line.match(/^#{2,3}\s+(.+)/), mk = line.trim().match(MARK_RE);
    if (m){ cur = {title:m[1].replace(/\*+/g, '').trim(), slides:[], text:'', a:Infinity, b:-1}; out.push(cur); continue; }
    if (!cur) continue;
    if (mk){ cur.a = Math.min(cur.a, +mk[1]); cur.b = Math.max(cur.b, +mk[2]); continue; }
    cur.text += line + '\n';
  }
  out.forEach(t => { t.range = t.b >= 0 ? {a:t.a, b:t.b} : null; delete t.a; delete t.b; });
  if (out.length) return out;
  // no notes either: plain slices of the transcript
  const tr = L.transcript || [], parts = []; let s = 0, len = 0;
  tr.forEach((x, i) => { len += x.text.length; if (len > 3000 || i === tr.length - 1){ parts.push({title:'', slides:[], text:'', range:{a:s, b:i}}); s = i + 1; len = 0; } });
  return parts;
}
function makeIdf(sets){
  const df = new Map(); sets.forEach(s => s.forEach(k => df.set(k, (df.get(k) || 0) + 1)));
  return k => Math.log(1 + sets.length / (df.get(k) || 1));
}
function bestChunks(qText, title, chunks, idf, n){
  const q = new Set(tokOf(qText)), tk = new Set(tokOf(title)), arts = new Set(artsIn(qText + ' ' + title));
  const scored = chunks.map(c => {
    let s = 0, hit = 0;
    q.forEach(k => { if (c.ks.has(k)){ s += idf(k) * (tk.has(k) ? 2 : 1); hit++; } });
    if (c.art && arts.has(String(c.art).toLowerCase())) s += 8;
    if (c.art === '' && /preambu/.test(c.label)) s *= 0.4;
    return {c, s, hit};
  }).filter(x => x.hit >= 2 && x.s >= 4).sort((a, b) => b.s - a.s);
  const out = [], law = scored.find(x => x.c.art && arts.has(String(x.c.art).toLowerCase()));
  if (law) out.push({c:law.c, s:law.s + 1000});
  for (const x of scored){ if (out.length >= n) break; if (!out.some(o => o.c === x.c)) out.push(x); }
  return out;
}
// lecture window for each slide topic, going forward through the transcript as the slides do
function alignTopics(L, topics){
  const tr = L.transcript || [], keys = tr.map(x => new Set(tokOf(showTr(x.text)))), idf = makeIdf(keys);
  let ptr = 0;
  for (const t of topics){
    if (t.range !== undefined) continue;
    const q = new Set(tokOf(t.title + ' ' + t.text)), tq = new Set(tokOf(t.title));
    const s = keys.map(ks => { let v = 0; q.forEach(k => { if (ks.has(k)) v += idf(k) * (tq.has(k) ? 1.5 : 1); }); return v; });
    const hits = keys.map(ks => { let h = 0; q.forEach(k => { if (ks.has(k)) h++; }); return h; });
    let best = -1, bv = 0;
    for (let i = Math.max(0, ptr - 3); i < tr.length; i++){
      const v = (s[i - 1] || 0) * 0.5 + s[i] + (s[i + 1] || 0) * 0.5;
      const h = (hits[i - 1] || 0) + hits[i] + (hits[i + 1] || 0);
      const adj = v / (1 + Math.max(0, i - ptr) * 0.01);
      if (h >= 3 && v >= 6 && adj > bv){ bv = adj; best = i; }
    }
    if (best < 0){ t.range = null; continue; }
    // grow around the best match while the neighbours still talk about the topic (one step of slack), up to ~3000 characters
    let a = best, b = best, len = tr[best].text.length;
    const near = i => i >= 0 && i < tr.length && (s[i] > 0 || Math.abs(i - best) <= 1);
    while (len < 3000){
      const r = near(b + 1) ? s[b + 1] + (b + 1 - best <= 1 ? 1 : 0) : -1, l = near(a - 1) ? s[a - 1] + (best - a + 1 <= 1 ? 1 : 0) : -1;
      if (r < 0 && l < 0) break;
      if (r >= l){ b++; len += tr[b].text.length; } else { a--; len += tr[a].text.length; }
    }
    t.range = {a, b}; ptr = best;
  }
  return topics;
}
async function planStudy(L){
  if (!slidesFor(L)) try { await autoDecks(L.course); } catch {}
  const sm = slidesFor(L), mats = matsFor(L.course);
  let topics;
  if (sm){
    const ch = (await matChunks([sm.id])).sort((a, b) => a.slide - b.slide);
    topics = groupSlides(ch);
    if (topics === null){ try { topics = await groupSlidesAI(ch); } catch { topics = []; } if (!topics.length) topics = groupSlides(ch.map(c => ({...c, title:c.text.split('\n')[0]}))) || []; }
    alignTopics(L, topics);
  } else topics = topicsFromNotes(L);
  const all = (await matChunks(mats.map(m => m.id))).map(c => ({...c, ks:new Set((c.k || '').split(' '))}));
  const idf = makeIdf(all.map(c => c.ks));
  const byMid = new Map(mats.map(m => [m.id, m]));
  const tr = L.transcript || [];
  return topics.map(t => {
    const win = t.range ? tr.slice(t.range.a, t.range.b + 1).map(x => showTr(x.text)).join(' ') : '';
    const q = t.title + '\n' + t.text + (t.slides.length ? '' : '\n' + win.slice(0, 1500));
    // Claude takes more text per topic: more passages from the books and statutes (Groq: the best 3)
    const books = bestChunks(q, t.title, all.filter(c => byMid.get(c.mid).kind === 'book'), idf, room(2, 3));
    const laws = bestChunks(q, t.title, all.filter(c => byMid.get(c.mid).kind === 'law'), idf, room(2, 3));
    const picked = [...books, ...laws].sort((a, b) => b.s - a.s).slice(0, room(3, 5)).map(x => x.c);
    return {title:t.title, slides:t.slides, win:t.range, ck:picked.map(c => c.key), done:false, md:''};
  }).filter(t => t.slides.length || t.win || t.ck.length);
}
const PLANS = Object.create(null);
function studyEstimate(topics){
  const tok = topics.length * (room(STUDY_TOK, STUDY_TOK_CLAUDE) + STUDY_OUT);
  return {tok, min:Math.max(1, Math.round(tok / 7000)), share:Math.round(tok / 200000 * 100)};
}
async function topicRequest(L, t){
  const sm = slidesFor(L), parts = [], src = {};
  const date = new Date(L.startedAt).toISOString().slice(0, 10);
  if (t.slides.length && sm){
    for (const n of t.slides){
      let c = await DB.get('mchunks', sm.id + ':' + String(n - 1).padStart(5, '0'));
      if (!c || c.slide !== n) c = (await DB.byIndex('mchunks', 'mid', sm.id)).find(x => x.slide === n);
      if (!c) continue;
      const id = 'P' + n; src[id] = {mid:sm.id, key:c.key, kind:'slides', name:sm.name, label:c.label, x:c.text};
      parts.push({id, head:'Prezentacja, ' + c.label, text:c.text, cut:room(2200, 4000)});
    }
  }
  let kn = 0, un = 0;
  for (const key of t.ck){
    const c = await DB.get('mchunks', key); if (!c) continue;
    const m = MATS.find(x => x.id === c.mid); if (!m) continue;
    const id = m.kind === 'law' ? 'U' + (++un) : 'K' + (++kn);
    src[id] = {mid:m.id, key, kind:m.kind, name:m.name, label:c.label, x:c.text};
    parts.push({id, head:(m.kind === 'law' ? 'Ustawa' : 'Podręcznik') + ' „' + m.name + '”, ' + c.label + (c.head ? ' (' + c.head + ')' : ''), text:c.text, cut:room(1500, 3500)});
  }
  const tr = L.transcript || [], deck = isDeck(L), sys = deck ? SYS_STUDY_DECK : SYS_STUDY;
  let win = t.win ? tr.slice(t.win.a, t.win.b + 1).map(x => '[' + fmtDur(x.t || 0) + '] ' + showTr(x.text)).join('\n') : '';
  const build = () => deck ? 'Przedmiot: ' + L.course + '\nPrezentacja: ' + (sm ? sm.name : L.topic || '') + '\nTemat: ' + (t.title || '(nadaj tytuł na podstawie treści)') + '\n\nŹRÓDŁA PISANE (jedyne źródło treści):\n' +
    (parts.length ? parts.map(p => '[' + p.id + '] ' + p.head + ':\n' + p.text.slice(0, p.cut)).join('\n\n') : '(w materiałach nie ma nic o tym temacie)')
    : 'Data wykładu: ' + date + '\nPrzedmiot: ' + L.course + '\nTemat: ' + (t.title || '(nadaj tytuł na podstawie treści)') + '\n\nŹRÓDŁA PISANE (jedyne źródło definicji, przesłanek, liczb, dat i numerów artykułów):\n' +
    (parts.length ? parts.map(p => '[' + p.id + '] ' + p.head + ':\n' + p.text.slice(0, p.cut)).join('\n\n') : '(w materiałach nie ma nic o tym temacie)') +
    '\n\nWYKŁAD [W] – transkrypcja automatyczna, może zawierać przekręcone słowa i liczby:\n' + (win || 'Na zajęciach ten temat nie był omawiany.');
  // the transcript first, then the longest written passage, until the request fits the budget
  const fit = budget => {
    let user = build(), guard = 0;
    while (estTokens(sys + user) > budget && guard++ < 60){
      if (win.length > 1200) win = win.slice(0, Math.floor(win.length * 0.85));
      else { const p = parts.filter(x => x.id[0] !== 'P').sort((a, b) => b.cut - a.cut)[0] || parts.sort((a, b) => b.cut - a.cut)[0]; if (!p || p.cut < 500) break; p.cut = Math.floor(p.cut * 0.85); }
      user = build();
    }
    return user;
  };
  const user = fit(room(STUDY_TOK, STUDY_TOK_CLAUDE)), written = parts.map(p => p.text.slice(0, p.cut)).join('\n');
  return {user, src, written, small:() => fit(STUDY_TOK), sys, deck};
}
// numbers, units and article numbers must appear in the written sources the topic was given
// the space after an article number is kept as "~", so "art. 31 ust. 3" is still article 31 once spaces are gone (and "art. 31a" is not)
const ART_SPACE = new RegExp('(art\\.?\\s*\\d+[a-z]{0,3}' + SUP_RE + '*)[\\s\\u00a0]+', 'g');
const numNorm = s => fold(s).replace(/promil\w*/g, '‰').replace(/procent\w*/g, '%').replace(/dm\s*3/g, 'dm³').replace(ART_SPACE, '$1~').replace(/[\s\u00a0]+/g, '').replace(/,/g, '.');
function numTokens(t){
  const out = [];
  for (const m of t.matchAll(ARTS_RE)) out.push(m[0]);
  for (const m of t.matchAll(/\d+(?:[.,]\d+)?(?:\s\d{3})*\s*(?:‰|%|promil\w*|procent\w*|zł|mg|dm³|ml|lat\b|dni\b|miesi\w+|godz\w*)/gi)) out.push(m[0]);
  for (const m of t.matchAll(/(?<![\d.,§])\d+[.,]\d+(?![\d‰%])|(?<![\d.,])\d{3,}(?:\s\d{3})*(?![\d.,])/g)) out.push(m[0]);
  return out;
}
function numberOk(tok, srcNorm){
  const n = numNorm(tok);
  if (/^art\./.test(n)){ const re = new RegExp(n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![0-9a-z]|' + SUP_RE + ')'); return re.test(srcNorm); }
  return srcNorm.includes(n);
}
function finishTopic(md, req, t, refs){
  md = String(md || '').replace(/^```\w*\n?|```$/g, '').trim();
  const local = {};
  const lines = md.split('\n').map(line => line.replace(/\{([^{}\n]{1,40})\}/g, (all, inner) => {
    const toks = inner.split(/[,;\s]+/).filter(Boolean);
    if (!toks.every(x => /^([KPU]\d+[a-z⁰¹²³⁴⁵⁶⁷⁸⁹]*|W|\d{1,2}:\d{2}|\?)$/i.test(x))) return all;
    let out = '';
    for (const x of toks){
      const id = x.toUpperCase();
      if (id === 'W' || /^\d/.test(id)){ if (!req.deck && !out.includes('{W}')) out += '{W}'; continue; }     // no lecture behind a presentation entry
      if (!req.src[id]) continue;
      if (local[id] === undefined){ local[id] = refs.length; refs.push(req.src[id]); }
      out += '{@' + local[id] + '}';
    }
    return out;
  }));
  // elements: a callout, a table (with the tag line under it) or a single line
  const srcNorm = numNorm(req.written), out = [];
  for (let i = 0; i < lines.length; i++){
    let j = i;
    if (/^\s*>/.test(lines[i])){ while (j + 1 < lines.length && /^\s*>/.test(lines[j + 1]) && !/^\s*>\s*\[!/.test(lines[j + 1])) j++; }
    else if (/^\s*\|/.test(lines[i])){ while (j + 1 < lines.length && /^\s*\|/.test(lines[j + 1])) j++; if (j + 1 < lines.length && /^\s*(\{@\d+\}|\{W\})+\s*$/.test(lines[j + 1])) j++; }
    const el = lines.slice(i, j + 1), text = el.join('\n');
    if (/\{@\d+\}/.test(text)){
      const bad = numTokens(text.replace(/\{[^}]*\}/g, ' ')).filter(x => !numberOk(x, srcNorm));
      if (bad.length){ const k = el.findIndex(l => numTokens(l.replace(/\{[^}]*\}/g, ' ')).some(x => bad.includes(x))); el[k < 0 ? 0 : k] += ' {?}'; }
    }
    out.push(...el); i = j;
  }
  md = out.join('\n').trim();
  if (!/^##\s/.test(md)) md = '## ' + (t.title || 'Temat') + '\n' + md;
  const head = md.match(/^##\s+(.+)/); if (head && !t.title) t.title = head[1].replace(/\{[^}]*\}/g, '').trim();
  const parts = md.split('\n'); const h = parts.shift();
  return h + '\n' + (t.win || req.deck ? '' : '> [!NOW] Opracowanie tylko z materiałów.\n\n') + (t.win ? '⟦t:' + t.win.a + '-' + t.win.b + '⟧\n' : '') + parts.join('\n').trim();
}
let STUDY_RUN = null;
// the study notes as plain text for searching: no source markers, callout tags or table rules
const studyPlain = L => stripMarks(studyMd(L)).replace(/\{@\d+\}|\{W\}|\{\?\}/g, '').replace(/^>\s?(\[![A-Z]+\]\s?)?/gm, '').replace(/^\?\?\s*/gm, '').replace(/\s*\|\|\s*/g, ' – ').replace(/^\|?[\s:|-]+\|?$/gm, '').replace(/\|/g, ' ');
const studyMd = L => (L.study && L.study.topics || []).filter(t => t.done).map(t => t.md).join('\n\n');
async function runStudy(L){
  if (STUDY_RUN) { toast('Trwa już opracowanie innego wykładu'); return; }
  const S = L.study; if (!S) return;
  STUDY_RUN = {lid:L.id}; S.state = 'running'; S.msg = ''; await DB.put(L); uiStudy(L);
  try {
    for (let i = 0; i < S.topics.length; i++){
      const t = S.topics[i]; if (t.done) continue;
      S.cur = i; uiStudy(L);
      const req = await topicRequest(L, t);
      const raw = await chat(req.sys, req.user, sec => { S.msg = 'Czekam ' + sec + ' s na limit ' + limName(); uiStudy(L, true); }, {effort:studyEffort(), small:req.small});
      S.msg = '';
      const sp = splitEvents(raw); if (!req.deck) addAutoEvents(L, sp.events);      // no lecture, so no colloquium announced on it
      t.md = finishTopic(cleanStudy(sp.notes), req, t, S.refs);
      t.done = true; await DB.put(L); uiStudy(L);
    }
    S.state = 'done'; S.doneAt = Date.now(); delete S.cur;
    await DB.put(L); toast('Notatki do nauki gotowe: ' + S.topics.length + ' ' + plural(S.topics.length, 'temat', 'tematy', 'tematów'));
  } catch (e){
    S.state = 'paused'; S.msg = e.message || String(e); await DB.put(L);
  } finally { STUDY_RUN = null; if (VIEW.name === 'lecture' && VIEW.arg === L.id) render(); }
}
async function startStudy(L){
  const P = PLANS[L.id]; if (!P || !P.topics.length) return;
  L.study = {v:1, state:'paused', topics:P.topics, refs:[], startedAt:Date.now()};
  STUDY_TAB[L.id] = 'study'; delete PLANS[L.id];
  await DB.put(L); runStudy(L);
}
const STUDY_TAB = Object.create(null);
const studyReady = L => !!(L.study && L.study.topics && L.study.topics.some(t => t.done));
const canStudy = L => !isTalk(L) && (isDeck(L) ? !!slidesFor(L) : (L.transcript || []).length > 0 && (!!slidesFor(L) || matsFor(L.course).length > 0));
function studyPanel(L){
  const deck = isDeck(L);
  if (isTalk(L) || (!(L.transcript || []).length && !deck)) return '';
  const S = L.study, P = PLANS[L.id];
  if (S && S.state !== 'done'){
    const done = S.topics.filter(t => t.done).length, n = S.topics.length, running = STUDY_RUN && STUDY_RUN.lid === L.id;
    const cur = S.topics[S.cur !== undefined ? S.cur : done];
    return '<section class="panel study-box" id="studybox"><h2 class="panel-title">' + icon('cap') + (running ? 'Opracowuję do nauki' : 'Opracowanie przerwane') + '</h2>' +
      '<p class="mute" id="studyprog">' + (running ? 'Temat ' + Math.min(done + 1, n) + ' z ' + n + (cur && cur.title ? ': ' + esc(cur.title) : '') : 'Gotowe ' + done + ' z ' + n + ' ' + plural(n, 'tematu', 'tematów', 'tematów') + '.') + '</p>' +
      '<div class="bar"><i id="studybar" style="width:' + Math.round(done / n * 100) + '%"></i></div>' +
      '<p class="' + (running ? 'mute' : 'err') + '" id="studymsg" style="margin:8px 0 0">' + esc(S.msg || (running ? 'Możesz wyjść z tego ekranu, ale nie zamykaj aplikacji.' : '')) + '</p>' +
      (running ? '' : '<div class="row-btns" style="margin-top:12px"><button class="btn pri" data-act="studyrun" data-id="' + esc(L.id) + '">Dokończ opracowanie</button></div>') + '</section>';
  }
  if (S) return '';
  if (deck && !canStudy(L)){         // a presentation entry without readable slides yet
    const reading = MATS.some(m => m.ocr && m.ocr.lid === L.id);
    return '<section class="panel study-box" id="studybox"><h2 class="panel-title">' + icon('cap') + 'Opracuj do nauki</h2><p class="help" style="margin:0">' +
      (reading ? 'Najpierw odczytuję tekst ze slajdów (postęp pod przyciskiem „Slajdy”). Gdy się skończy, będzie można zrobić z nich notatki.' : 'Ten wpis nie ma prezentacji. Dodaj ją pod przyciskiem „Slajdy”.') + '</p></section>';
  }
  if (!canStudy(L)) return '';      // the hint about adding materials is under the "Do nauki" tool
  const sm = slidesFor(L), mats = matsFor(L.course);
  const srcs = [sm ? 'prezentacja „' + sm.name + '”' : '', ...mats.map(m => (m.kind === 'law' ? 'ustawa' : 'podręcznik') + ' „' + m.name + '”')].filter(Boolean);
  if (P){
    if (P.busy) return '<section class="panel study-box" id="studybox"><h2 class="panel-title">' + icon('cap') + 'Opracuj do nauki</h2><p class="mute">Układam tematy i dobieram fragmenty…</p></section>';
    if (P.err) return '<section class="panel study-box" id="studybox"><h2 class="panel-title">' + icon('cap') + 'Opracuj do nauki</h2><p class="err">' + esc(P.err) + '</p><div class="row-btns"><button class="btn sec" data-act="studyplan" data-id="' + esc(L.id) + '">Spróbuj ponownie</button></div></section>';
    const e = studyEstimate(P.topics), miss = P.topics.filter(t => !t.win).length;
    return '<section class="panel study-box" id="studybox"><h2 class="panel-title">' + icon('cap') + 'Opracuj do nauki</h2>' +
      '<p style="margin:0 0 8px">' + P.topics.length + ' ' + plural(P.topics.length, 'temat', 'tematy', 'tematów') + (sm ? ' ze slajdów' : ' z notatek z zajęć') + (miss && !deck ? ', w tym ' + miss + ' ' + plural(miss, 'nieomówiony', 'nieomówione', 'nieomówionych') + ' na zajęciach' : '') + '.</p>' +
      '<ol class="plan-list">' + P.topics.map(t => '<li>' + esc(t.title || 'Fragment wykładu') + (t.win || deck ? '' : ' <span class="tag-mute">nie omówiono</span>') + (t.ck.length || (deck && !mats.length) ? '' : ' <span class="tag-mute">' + (deck ? 'tylko ze slajdów' : 'brak w materiałach') + '</span>') + '</li>').join('') + '</ol>' +
      '<p class="help">' + (useClaude() ? 'Zużyje do ok. ' + Math.round(e.tok / 1000) + ' tys. tokenów Claude.' : 'Potrwa ok. ' + e.min + ' min i zużyje ok. ' + Math.round(e.tok / 1000) + ' tys. tokenów, czyli ok. ' + e.share + '% dziennego limitu jednego modelu.') + ' Opracowanie idzie w tle; możesz je przerwać i dokończyć później.</p>' +
      '<div class="row-btns"><button class="btn pri" data-act="studygo" data-id="' + esc(L.id) + '">Zacznij</button><button class="btn sec" data-act="studycancel" data-id="' + esc(L.id) + '">Anuluj</button></div></section>';
  }
  if (deck) return '<section class="panel study-box" id="studybox"><h2 class="panel-title">' + icon('cap') + 'Opracuj do nauki</h2>' +
    '<p class="help" style="margin:0 0 12px">Notatka gotowa do nauki: tematy ze slajdów, zapisane pełnymi zdaniami, ze źródłem przy każdym punkcie. Źródła: ' + esc(srcs.join(', ')) + '.' +
      (mats.length ? '' : ' Bez podręcznika i ustawy notatka powtórzy tylko to, co jest na slajdach – dodaj je na ekranie przedmiotu (ustawę także z ISAP), a definicje i przesłanki będą pełniejsze.') + '</p>' +
    '<div class="row-btns"><button class="btn pri" data-act="studyplan" data-id="' + esc(L.id) + '">' + icon('cap') + 'Opracuj do nauki</button>' +
      (mats.length ? '' : '<button class="btn sec" data-act="course" data-c="' + esc(L.course) + '">' + icon('book') + 'Dodaj podręcznik lub ustawę</button>') + '</div>' +
    '<button class="btn ghost wide notes-pick" data-act="notesimp" data-c="' + esc(L.course) + '" data-lid="' + esc(L.id) + '">' + icon('upload') + 'Mam gotowe notatki – wczytaj z pliku (bez AI)</button></section>';
  return '<section class="panel study-box" id="studybox"><h2 class="panel-title">' + icon('cap') + 'Opracuj do nauki</h2>' +
    '<p class="help" style="margin:0 0 12px">Notatka gotowa do nauki: układ ze slajdów, treść z materiałów, z wykładu tylko to, co wykładowca podkreślił. Źródła: ' + esc(srcs.join(', ')) + '.</p>' +
    '<button class="btn pri" data-act="studyplan" data-id="' + esc(L.id) + '">' + icon('cap') + 'Opracuj do nauki</button></section>';
}
async function makePlan(L){
  PLANS[L.id] = {busy:true}; render();
  try {
    const topics = await planStudy(L);
    PLANS[L.id] = topics.length ? {topics} : {err:'Nie udało się wyznaczyć tematów: brak slajdów z treścią i notatek z zajęć.'};
  } catch (e){ PLANS[L.id] = {err:e.message || String(e)}; }
  if (VIEW.name === 'lecture' && VIEW.arg === L.id) render();
}
function uiStudy(L, msgOnly){
  if (!(VIEW.name === 'lecture' && VIEW.arg === L.id)) return;
  const S = L.study, box = $('#studybox'); if (!S || !box){ render(); return; }
  const m = $('#studymsg'); if (m) m.textContent = S.msg || 'Możesz wyjść z tego ekranu, ale nie zamykaj aplikacji.';
  if (msgOnly) return;
  const done = S.topics.filter(t => t.done).length, n = S.topics.length, cur = S.topics[S.cur !== undefined ? S.cur : done];
  const p = $('#studyprog'), b = $('#studybar');
  if (p) p.textContent = 'Temat ' + Math.min(done + 1, n) + ' z ' + n + (cur && cur.title ? ': ' + cur.title : '');
  if (b) b.style.width = Math.round(done / n * 100) + '%';
  const md = $('#studymd'); if (md && studyReady(L)) md.innerHTML = studyHtml(L);
  else if (!md && studyReady(L)) render();
}
/* ---------- showing the study notes ---------- */
// a slide chip says which presentation it is from (v.72): "konw. 3, slajd 5". The number comes from the deck's name
// ("…konwersatorium 3", "Wykład_2", "3. Prawa…"); a name without a number gets the deck's place among the subject's decks.
const DECK_WORDS = [['konwersatori', 'konw.'], ['wyklad', 'wykł.'], ['cwiczeni', 'ćw.'], ['zajeci', 'zaj.'], ['warsztat', 'warszt.'], ['seminari', 'sem.'], ['lekcj', 'lekcja'], ['temat', 'temat'], ['spotkani', 'spotk.'], ['modul', 'moduł'], ['czesc', 'cz.'], ['prezentacj', 'prez.']]
  .map(([w, ab]) => [new RegExp(w + '\\p{L}*\\.?[\\s._-]*(?:nr\\.?[\\s._-]*)?(\\d{1,3})(?!\\d)', 'u'), ab]);
function deckTag(name, mid){
  const f = fold(String(name || '').replace(/\.(pdf|pptx?|odp|key)$/i, ''));
  for (const [re, ab] of DECK_WORDS){ const m = f.match(re); if (m) return ab + ' ' + +m[1]; }
  const n = f.match(/(?:^|[^\d.,])(\d{1,2})(?![\d,%]|\.\d)/); if (n) return 'prez. ' + +n[1];
  const d = mid && MATS.find(x => x.id === mid);
  if (d){ const list = MATS.filter(x => x.kind === 'slides' && x.course === d.course).sort((a, b) => a.added - b.added), i = list.indexOf(d); if (i >= 0) return 'prez. ' + (i + 1); }
  return '';
}
const REF_LAB = r => { if (r.kind === 'slides' && /^slajd/i.test(r.label || '')){ const t = deckTag(r.name, r.mid); if (t) return t + ', ' + r.label; } return r.label; };
function studyHtml(L){
  const S = L.study, md = studyMd(L)
    .replace(/\{@(\d+)\}/g, '$1').replace(/\{W\}/g, '').replace(/\s?\{\?\}/g, '');
  const match = makeMatcher(L);
  const jump = b => {
    const txt = blockText(b); if (!txt.includes('')) return '';
    const r = match(txt.replace(/[-]\d*/g, ' '), b.rng); if (!r) return '';
    const x = L.transcript[r.i];
    return '<button class="jump" data-act="jump" data-id="' + esc(L.id) + '" data-i="' + r.i + '" data-k="' + esc([...r.q].join(' ')) + '" aria-label="Pokaż w nagraniu, ' + fmtDur(x.t || 0) + '">' + (lectureHasAudio(L) && x.a ? playIcon : icon('next')) + fmtDur(x.t || 0) + '</button>';
  };
  return mdHtml(md, jump)
    .replace(/(\d+)/g, (a, n) => { const r = S.refs[+n]; if (!r || !Object.hasOwn(MAT_KIND, r.kind)) return ''; return '<button class="src-chip k-' + r.kind + '" data-act="src" data-id="' + esc(L.id) + '" data-r="' + n + '" aria-label="Źródło: ' + esc(r.name + ', ' + r.label) + '">' + icon(MAT_KIND[r.kind].ic) + esc(REF_LAB(r)) + '</button>'; })
    .replace(//g, '<span class="chk-chip">' + icon('alert') + 'do sprawdzenia</span>')
    .replace(//g, '');
}
function studyTabs(L){
  if (!studyReady(L) || isDeck(L)) return '';
  const t = STUDY_TAB[L.id] || 'study';
  return '<div class="seg study-tabs" role="tablist"><button role="tab" data-act="stab" data-t="study" data-id="' + esc(L.id) + '" class="' + (t === 'study' ? 'on' : '') + '">' + icon('cap') + 'Do nauki</button><button role="tab" data-act="stab" data-t="notes" data-id="' + esc(L.id) + '" class="' + (t === 'notes' ? 'on' : '') + '">' + icon('edit') + 'Z zajęć</button></div>';
}
const showStudy = L => studyReady(L) && (isDeck(L) || (STUDY_TAB[L.id] || 'study') === 'study');
function openSource(L, n){
  const r = L.study && L.study.refs[n]; if (!r || !Object.hasOwn(MAT_KIND, r.kind)) return;
  showSource(r);
}
// a source kept on a flashcard: the whole fragment from the material when it is still on the device
async function openOwnSource(r){
  if (!r || !Object.hasOwn(MAT_KIND, r.kind)) return;
  let x = r.x;
  try { const c = r.key && await DB.get('mchunks', r.key); if (c && c.mid === r.mid && c.text) x = c.text; } catch {}
  showSource({...r, x});
}
function showSource(r){
  const box = $('#srcpanel');
  box.innerHTML = '<div class="src-sheet" role="dialog" aria-modal="true" aria-label="Źródło"><div class="src-head"><span class="mat-ic">' + icon(MAT_KIND[r.kind].ic) + '</span><div class="mat-main"><div class="mat-name">' + esc(r.name) + '</div><div class="mat-meta">' + esc(MAT_KIND[r.kind].lab + ' · ' + r.label) + '</div></div><button class="icon-btn" data-act="srcclose" aria-label="Zamknij">' + icon('x') + '</button></div>' +
    '<div class="src-body">' + String(r.x || '').split('\n').filter(Boolean).map(p => '<p>' + esc(p) + '</p>').join('') + '</div>' +
    (MATS.some(m => m.id === r.mid) ? '' : '<p class="help">Tego materiału nie ma już na urządzeniu; pokazuję fragment zapisany przy notatce.</p>') + '</div>';
  box.hidden = false;
}
// Word and the subject script: sources as small grey text in brackets
function studyDocMd(L){
  const S = L.study;
  const body = studyMd(L).replace(/\{@(\d+)\}/g, (a, n) => { const r = S.refs[+n]; return r ? ' ⟪' + (r.kind === 'law' ? 'ustawa' : r.kind === 'slides' ? 'prezentacja' : 'podręcznik') + ', ' + r.label + '⟫' : ''; })
    .replace(/\{W\}/g, ' ⟪wykład⟫').replace(/\s?\{\?\}/g, ' ⟪do sprawdzenia⟫').replace(/⟫\s*⟪/g, '; ').replace(/(⟪[^⟫]*⟫)\s*(⟪)/g, '$1 $2');
  return tidyNotes(body);
}

function vSettings(){
  return '<header class="top"><button class="back" data-act="home">' + icon('back') + 'Wróć</button></header><h1 class="page-title">Ustawienia</h1>' +
    '<section class="panel"><h2 class="panel-title">Wygląd</h2>' + themeSeg() + '<p class="help" style="margin-top:0">„Automatycznie” idzie za ustawieniem telefonu albo komputera. Motyw zmienisz też przyciskiem ' + icon('contrast') + ' na ekranie głównym.</p></section>' +
    '<section class="panel"><h2 class="panel-title">Klucz API</h2><p class="help" style="margin-top:0">Domyślnie Groq: jeden klucz do transkrypcji i notatek, tworzony na console.groq.com/keys. Klucz zostaje tylko w tej przeglądarce i jest wysyłany wyłącznie pod adres poniżej.</p>' +
    '<label class="lbl" for="sttKey">Klucz</label><input id="sttKey" type="password" value="' + esc(CFG.sttKey) + '" placeholder="gsk_…" autocomplete="off" autocapitalize="off" spellcheck="false">' +
    '<label class="lbl" for="sttBase">Adres API</label><input id="sttBase" value="' + esc(CFG.sttBase) + '" autocapitalize="off" spellcheck="false" inputmode="url">' +
    '<div class="row-btns" style="margin-top:20px"><button class="btn pri" data-act="test">Zapisz i sprawdź</button></div><div id="testmsg" class="mute" style="margin-top:12px"></div></section>' +
    claudePanel() +
    '<section class="panel"><h2 class="panel-title">Notatki i transkrypcja</h2>' +
    '<label class="lbl" for="sttModel">Model transkrypcji</label><input id="sttModel" list="sttList" value="' + esc(CFG.sttModel) + '" autocapitalize="off" spellcheck="false"><datalist id="sttList"></datalist>' +
    '<label class="lbl" for="llmModel">Model notatek</label><input id="llmModel" list="llmList" value="' + esc(CFG.llmModel) + '" autocapitalize="off" spellcheck="false"><datalist id="llmList"></datalist>' +
    '<label class="lbl" for="gladiaKey">Klucz Gladia (rozpoznawanie osób w rozmowach)</label><input id="gladiaKey" type="password" value="' + esc(CFG.gladiaKey || '') + '" placeholder="opcjonalnie" autocomplete="off" autocapitalize="off" spellcheck="false">' +
    '<p class="help" style="margin:6px 0 0">Darmowe konto na app.gladia.io daje 10 godzin miesięcznie. Klucz zostaje tylko na tym urządzeniu. Potrzebny tylko w trybie „Rozmowa”.</p>' +
    '<label class="lbl" for="nstyle">Styl notatek</label><select id="nstyle"><option value="nauka"' + ((CFG.noteStyle || 'nauka') === 'nauka' ? ' selected' : '') + '>Tryb nauki: definicje, przesłanki, tabele, pytania</option><option value="zwykle"' + (CFG.noteStyle === 'zwykle' ? ' selected' : '') + '>Zwykłe punkty</option></select>' +
    '<p class="help" style="margin:6px 0 0">Dla jednego przedmiotu można to zmienić na ekranie przedmiotu. Starsze wykłady zmienią styl po „Napisz od nowa”.</p>' +
    '<label class="lbl" for="every">Nowe notatki co</label><select id="every">' + [2, 3, 4, 5].map(n => '<option value="' + n + '"' + (CFG.notesEveryMin === n ? ' selected' : '') + '>' + n + ' min</option>').join('') + '</select>' +
    '<label class="lbl" for="amode">Format dźwięku</label><select id="amode"><option value="auto"' + (CFG.audioMode === 'auto' ? ' selected' : '') + '>Automatyczny</option><option value="mr"' + (CFG.audioMode === 'mr' ? ' selected' : '') + '>Skompresowany, mniej danych</option><option value="wav"' + (CFG.audioMode === 'wav' ? ' selected' : '') + '>WAV, awaryjny (ok. 2 MB na minutę)</option></select>' +
    '<details style="margin-top:12px"><summary>' + icon('next') + 'Inny dostawca do notatek</summary><label class="check"><input type="checkbox" id="llmSame"' + (CFG.llmSame ? ' checked' : '') + '>Ten sam klucz i adres co transkrypcja</label><label class="lbl" for="llmBase">Adres API zgodny z OpenAI</label><input id="llmBase" value="' + esc(CFG.llmBase) + '" placeholder="https://openrouter.ai/api/v1" autocapitalize="off" spellcheck="false"><label class="lbl" for="llmKey">Klucz</label><input id="llmKey" type="password" value="' + esc(CFG.llmKey) + '" autocomplete="off" autocapitalize="off" spellcheck="false"></details>' +
    '<div class="row-btns" style="margin-top:20px"><button class="btn sec" data-act="savecfg">Zapisz</button></div></section>' +
    '<section class="panel"><h2 class="panel-title">Pamięć urządzenia</h2><p class="help" style="margin-top:0">Nagrania zostają na urządzeniu, żeby można było odsłuchać fragment wykładu. Godzina nagrania to ok. 15 MB.</p><div id="stor" class="mute" style="margin:12px 0 0">Sprawdzam…</div><div class="row-btns" style="margin-top:16px"><button class="btn sec sm" data-act="delold">' + icon('trash') + 'Usuń nagrania starsze niż 30 dni</button></div></section>' +
    '<section class="panel"><h2 class="panel-title">Kopia archiwum</h2><p class="help" style="margin-top:0">Wszystko jest zapisane w pamięci tej przeglądarki. Safari może ją wyczyścić, jeśli długo nie otwierasz strony, więc co jakiś czas zrób kopię. Aplikacja przypomni o niej po tygodniu. Kopia (plik ZIP) zawiera notatki, transkrypcje, kalendarz, pytania z postępem powtórek, zdjęcia i materiały. Nie zawiera nagrań dźwięku.</p><div class="row-btns" style="margin-top:16px"><button class="btn pri sm" data-act="exportfull">' + icon('download') + 'Pobierz kopię</button><button class="btn sec sm" data-act="import">Wczytaj kopię</button><input type="file" id="impf" accept="application/zip,.zip,application/json,.json" hidden></div><div class="quiet" style="margin-bottom:0"><button class="btn ghost sm" data-act="export">Same notatki (mały plik JSON)</button></div></section>' +
    '<section class="panel"><h2 class="panel-title">Wersja aplikacji</h2><p class="help" style="margin-top:0">' + esc(verLabel(APP_VERSION)) + '. Aplikacja aktualizuje się sama, gdy wrócisz do ekranu głównego albo zamkniesz ją i otworzysz ponownie.</p><div class="row-btns"><button class="btn sec sm" data-act="forceupd">' + icon('redo') + 'Sprawdź aktualizację</button></div></section>';
}

function claudePanel(){
  const down = CFG.claudeKey && CFG.claudeDown && Date.now() < CFG.claudeDown;
  return '<section class="panel"><h2 class="panel-title">Claude do notatek i fiszek</h2><p class="help" style="margin-top:0">Opcjonalnie. Z kluczem Claude notatki, opracowania i fiszki pisze Claude Sonnet 5.5, a transkrypcja dalej idzie przez Groq. Klucz tworzysz na console.anthropic.com, płacisz za zużycie. Zostaje tylko w tej przeglądarce i trafia wyłącznie do api.anthropic.com.</p>' +
    '<label class="lbl" for="claudeKey">Klucz Claude</label><input id="claudeKey" type="password" value="' + esc(CFG.claudeKey || '') + '" placeholder="sk-ant-…" autocomplete="off" autocapitalize="off" spellcheck="false">' +
    '<label class="lbl" for="seff">Opracowanie do nauki</label><select id="seff"><option value="medium"' + (studyEffort() === 'medium' ? ' selected' : '') + '>Staranne</option><option value="high"' + (studyEffort() === 'high' ? ' selected' : '') + '>Najstaranniejsze, ok. 2× drożej</option></select>' +
    '<div class="row-btns" style="margin-top:20px"><button class="btn pri" data-act="testclaude">Zapisz i sprawdź</button></div><div id="claudemsg" class="' + (down ? 'err' : 'mute') + '" style="margin-top:12px">' + (down ? 'Claude był niedostępny (klucz albo środki na koncie), więc przez chwilę pisze Groq. „Zapisz i sprawdź” spróbuje od razu.' : '') + '</div></section>';
}
async function testClaude(){
  readSettingsForm(); const m = $('#claudemsg'); if (!m) return;
  if (!CFG.claudeKey){ m.className = 'mute'; m.textContent = 'Bez klucza Claude notatki i fiszki pisze model z Groq.'; return; }
  m.className = 'mute'; m.textContent = 'Sprawdzam…';
  try {
    const j = await claudeApi('/models?limit=100'); const ids = (j.data || []).map(x => x.id);
    CFG.claudeDown = 0; saveCfg();
    m.className = !ids.length || ids.includes(claudeModel()) ? 'okc' : 'err';
    m.textContent = !ids.length || ids.includes(claudeModel()) ? 'Działa. Notatki i fiszki pisze teraz Claude Sonnet 5.5.' : 'Klucz działa, ale model ' + claudeModel() + ' nie jest dostępny na tym koncie.';
  } catch (e){ m.className = 'err'; m.textContent = e.status === 401 ? 'Klucz Claude jest nieprawidłowy.' : e.message; }
}
async function fillStorage(){
  const el = $('#stor'); if (!el) return;
  let audio = 0, photos = 0, lects = 0;
  for (const L of LECT){ const a = await DB.keysByLid('audio', L.id), p = await DB.keysByLid('photos', L.id); audio += a.length; photos += p.length; if (a.length) lects++; }
  let used = '';
  try { const e = await navigator.storage.estimate(); used = (e.usage / 1048576).toFixed(e.usage > 104857600 ? 0 : 1).replace('.', ',') + ' MB'; } catch {}
  let persist = '';
  try { if (navigator.storage && navigator.storage.persisted) persist = (await navigator.storage.persisted()) ? ' Pamięć jest chroniona przed automatycznym czyszczeniem.' : ''; } catch {}
  const mc = MATS.reduce((a, m) => a + m.chars, 0);
  const e2 = $('#stor'); if (e2) e2.textContent = (used ? 'Zajęte: ' + used + '. ' : '') + 'Nagrania z ' + lects + ' ' + plural(lects, 'wykładu', 'wykładów', 'wykładów') + ', zdjęć: ' + photos + ', materiałów: ' + MATS.length + (MATS.length ? ' (' + fmtChars(mc) + ')' : '') + '.' + persist;
}
async function deleteOldAudio(days){
  const lim = Date.now() - days * 86400000; let n = 0;
  for (const L of LECT){ if (L.startedAt < lim && !L.audioDeleted){ const k = await DB.delByLid('audio', L.id); if (k){ n++; } L.audioDeleted = true; await DB.put(L); } }
  return n;
}
function readSettingsForm(){
  const v = id => { const e = $('#' + id); return e ? e.value.trim() : null; };
  const bad = [];
  if (v('sttKey') !== null) CFG.sttKey = v('sttKey');
  if (v('sttBase')){ if (baseOk(v('sttBase'))) CFG.sttBase = v('sttBase').replace(/\/+$/, ''); else bad.push('sttBase'); }
  if (v('sttModel')) CFG.sttModel = v('sttModel'); if (v('llmModel')) CFG.llmModel = v('llmModel');
  if ($('#nstyle')) CFG.noteStyle = $('#nstyle').value;
  if ($('#gladiaKey')) CFG.gladiaKey = $('#gladiaKey').value.trim();
  if ($('#claudeKey')){ const k = $('#claudeKey').value.trim(); if (k !== (CFG.claudeKey || '')) CFG.claudeDown = 0; CFG.claudeKey = k; }
  if ($('#seff')) CFG.studyEffort = $('#seff').value;
  if ($('#every')) CFG.notesEveryMin = parseInt($('#every').value, 10) || 3; if ($('#amode')) CFG.audioMode = $('#amode').value;
  if ($('#llmSame')) CFG.llmSame = $('#llmSame').checked; if (v('llmBase') !== null){ if (!v('llmBase') || baseOk(v('llmBase'))) CFG.llmBase = v('llmBase').replace(/\/+$/, ''); else bad.push('llmBase'); } if (v('llmKey') !== null) CFG.llmKey = v('llmKey');
  if (CFG.audioMode !== 'auto') CFG.autoWav = false;
  saveCfg();
  return bad;
}
async function testConn(){
  const bad = readSettingsForm(), m = $('#testmsg');
  if (bad.length){ m.className = 'err'; m.textContent = BASE_MSG + '. Ten adres nie został zapisany.'; return; }
  m.className = 'mute'; m.textContent = 'Sprawdzam…';
  try {
    const j = await api(CFG.sttBase, CFG.sttKey, '/models'); const ids = (j.data || []).map(x => x.id).sort();
    const stt = ids.filter(i => /whisper|transcri/i.test(i)), llm = ids.filter(i => !/whisper|transcri|tts|guard|embed|speech|orpheus|playai/i.test(i));
    $('#sttList').innerHTML = stt.map(i => '<option value="' + esc(i) + '">').join(''); $('#llmList').innerHTML = llm.map(i => '<option value="' + esc(i) + '">').join('');
    const warn = []; if (ids.length && !ids.includes(CFG.sttModel)) warn.push('modelu transkrypcji „' + CFG.sttModel + '” nie ma na liście'); if (CFG.llmSame && ids.length && !ids.includes(CFG.llmModel)) warn.push('modelu notatek „' + CFG.llmModel + '” nie ma na liście');
    CFG.keyOk = true; saveCfg(); m.className = warn.length ? 'err' : 'okc'; m.textContent = warn.length ? 'Klucz działa, ale ' + warn.join(' i ') + '. Wybierz inny z podpowiedzi.' : 'Działa. Klucz i modele są w porządku.';
  } catch (e){ CFG.keyOk = false; saveCfg(); m.className = 'err'; m.textContent = e.status === 401 ? 'Klucz jest nieprawidłowy.' : e.message; }
}
async function finishLecture(L, redo){
  const msg = $('#msg') || {}; if (R){ toast('Najpierw zakończ bieżące nagranie.'); return; }
  if (redo){ L.notes = ''; L.summary = ''; L.notedChars = 0; L.topic = L.fixedTopic ? L.topic : ''; L.events = (L.events || []).filter(e => e.edited); }
  L.status = 'interrupted'; L.summaryErr = ''; await DB.put(L);
  R = {lecture:L, queue:[], done:0, skipped:0, failed:0, netErr:'', notesErr:'', lastNotesAt:0, virtual:true};
  try {
    const full = transcriptText(L);
    while ((L.notedChars || 0) < full.length && !R.notesErrFatal){
      const before = L.notedChars || 0; msg.textContent = 'Piszę notatki… ' + Math.round(before / Math.max(1, full.length) * 100) + '%';
      const rest = full.slice(before); let take = rest.slice(0, 6000);
      if (rest.length > 6000){ const cut = Math.max(take.lastIndexOf('. '), take.lastIndexOf('? '), take.lastIndexOf('! ')); if (cut > 3000) take = take.slice(0, cut + 1); }
      const user = notesUser(L, take);
      const pct = Math.round(before / Math.max(1, full.length) * 100);
      const sp = splitEvents(await chat(notesSys(L), user, sec => { msg.textContent = 'Piszę notatki… ' + pct + '%. Czekam ' + sec + ' s na limit ' + limName(); }, {effort:'low'}));
      const add = cleanStudy(sp.notes); addAutoEvents(L, sp.events);
      L.notedChars = before + take.length; if (add && !/^BRAK\.?$/i.test(add.trim())) L.notes = (L.notes ? L.notes + '\n\n' : '') + trMark(L, before, take.length) + '\n' + add.trim();
      await DB.put(L);
    }
    msg.textContent = 'Robię podsumowanie…'; L.summaryErr = ''; await summarize(L);
    if (!L.endedAt){ L.endedAt = L.startedAt + ((L.transcript.slice(-1)[0] || {}).t || 0) * 1000; L.durationSec = Math.round((L.endedAt - L.startedAt) / 1000); }
    L.status = 'done'; await DB.put(L); R = null; render(); toast('Gotowe');
    try { if (await autoDecks(L.course).then(x => x.length)) render(); } catch {}
  } catch (e){ R = null; render(); const m2 = $('#msg'); if (m2){ m2.className = 'err'; m2.textContent = 'Nie udało się: ' + e.message; } }
}
// touch feedback: iOS shows :active only with a touch listener; a button that turns disabled right after it was
// pressed is doing something longer, so it gets a small spinner until it is enabled again
document.addEventListener('touchstart', () => {}, {passive:true});
let PRESSED = null;
document.addEventListener('click', ev => { if (ev.target.closest && ev.target.closest('[data-haptic]')) return; PRESSED = ev.target.closest && ev.target.closest('button'); setTimeout(() => { PRESSED = null; }, 400); }, true);
// A firm press: the button goes down at once and comes back with a little overshoot. Done here and not with :active,
// because a quick tap on the iPhone keeps :active for a few milliseconds and the press would not be seen at all.
const PRESS_SEL = '.lv-seg button,.lv-filter button,.streak-row,.ach-pop,.btn,.btn-rec,.back,.icon-btn,.entry,.chip,.ltool,.menu-item,.seg button,.mode-seg button,.mode-tile,.mx-q:not(.ok),.mx-a:not(.ok),.src-chip,.cal-d,button.tseg,.jump,.qp-row,details>summary,.rd-th,.rd-ti,.qk-tile,.ln-row,.ln-bank .sx-opt';
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
let PRESS = null;
document.addEventListener('pointerdown', ev => {
  if (ev.button > 0 || calm()) return;
  const el = ev.target.closest && ev.target.closest(PRESS_SEL); if (!el || el.disabled) return;
  const sc = el.matches('.entry,.qp-row,details>summary') ? .975 : el.matches('.back,.icon-btn,.src-chip,.cal-d') ? .9 : .94;
  try { PRESS = {el, sc, a:el.animate([{transform:'scale(1)'}, {transform:'scale(' + sc + ')'}], {duration:110, easing:'cubic-bezier(.2,.8,.3,1)', fill:'forwards'})}; } catch {}
}, {passive:true});
function pressRelease(){
  if (!PRESS) return; const {el, sc, a} = PRESS; PRESS = null;
  try { a.cancel(); if (el.isConnected) el.animate([{transform:'scale(' + sc + ')'}, {transform:'scale(' + (1 + (1 - sc) * .42).toFixed(3) + ')', offset:.4}, {transform:'scale(.997)', offset:.72}, {transform:'scale(1)'}], {duration:460, easing:'cubic-bezier(.25,.8,.35,1)'}); } catch {}
}
document.addEventListener('pointerup', pressRelease, {passive:true});
document.addEventListener('pointercancel', pressRelease, {passive:true});
// A light tap felt in the hand for the bigger actions. Safari on iOS 18+ gives one when a switch is toggled;
// elsewhere this does nothing.
const HAPTIC_OK = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
function haptic(){
  if (!HAPTIC_OK) return;
  try {
    const l = document.createElement('label'), i = document.createElement('input');
    l.dataset.haptic = '1'; l.setAttribute('aria-hidden', 'true'); l.style.display = 'none';
    i.type = 'checkbox'; i.setAttribute('switch', ''); i.tabIndex = -1; l.appendChild(i); document.body.appendChild(l); l.click(); l.remove();
  } catch {}
}
new MutationObserver(ms => { for (const m of ms){ const t = m.target; if (!(t instanceof HTMLButtonElement)) continue; if (t.disabled && t === PRESSED) t.classList.add('busy'); else if (!t.disabled) t.classList.remove('busy'); } })
  .observe(document.getElementById('app'), {subtree:true, attributes:true, attributeFilter:['disabled']});
document.addEventListener('click', async ev => {
  const b = ev.target.closest('[data-act]'); if (!b) return; const act = b.dataset.act, L = b.dataset.id && LECT.find(l => l.id === b.dataset.id);
  if (RD.open && act === 'jump' && b.closest('#reader')) readerClose();   // the transcript is on the lecture screen
  if (b.classList.contains('menu-item') && L && LTOOL[L.id] === 'more') toggleTool(L, 'more');   // a choice from the menu closes it
  if (act === 'theme'){ haptic(); if (window.THEME) THEME.set(b.dataset.t); }
  else if (act === 'themetoggle'){ haptic(); if (window.THEME){ THEME.set(themeShown() === 'dark' ? 'light' : 'dark'); toast(themeShown() === 'dark' ? 'Tryb ciemny' : 'Tryb jasny', 1600); } }
  else if (act === 'settings') go('settings');
  else if (act === 'audpick') audPick();
  else if (act === 'audgo') audStart();
  else if (act === 'audcancel'){ AUD = null; render(); }
  else if (act === 'deckpick'){ if (DECK){ DECK.course = (($('#deckcourse') || {}).value || DECK.course || '').trim(); } deckPick(); }
  else if (act === 'deckgo') deckStart();
  else if (act === 'deckocr' && DECK) deckCreate(DECK, true);
  else if (act === 'decknopic' && DECK) deckCreate(DECK, false);
  else if (act === 'deckdrop' && DECK && !DECK.busy){ DECK.course = (($('#deckcourse') || {}).value || DECK.course || '').trim(); DECK.files.splice(+b.dataset.i, 1); if (!DECK.files.length) DECK = null; else if (!DECK.files.some(f => f.r && f.r.need.length)) DECK.ask = false; render(); }
  else if (act === 'deckcancel'){ if (!(DECK && DECK.busy)){ DECK = null; render(); } }
  else if (act === 'deckfree') deckFromMat(b.dataset.mid);
  else if (act === 'notesimp') notesPick(b.dataset.c, b.dataset.lid);
  else if (act === 'notesgo') notesApply();
  else if (act === 'notesmode' && NOTESIMP && !NOTESIMP.busy){ notesKeep(); NOTESIMP.mode = b.dataset.m; render(); }
  else if (act === 'notescancel'){ if (!(NOTESIMP && NOTESIMP.busy)){ NOTESIMP = null; render(); } }
  else if (act === 'audresume' && L) audRun(L, null);
  else if (act === 'ach'){ ACH_CAL.y = 0; go('ach'); }
  else if (act === 'achcal'){ const d = new Date(ACH_CAL.y, ACH_CAL.m + (+b.dataset.d), 1); ACH_CAL.y = d.getFullYear(); ACH_CAL.m = d.getMonth(); haptic(); const el = $('#achcal'); if (el) el.outerHTML = achCalHtml(achStats()); }
  else if (act === 'achrow'){
    const id = b.dataset.id, open = !ACH_OPEN.has(id); open ? ACH_OPEN.add(id) : ACH_OPEN.delete(id); haptic();
    b.classList.toggle('open', open); b.setAttribute('aria-expanded', String(open));
  }
  else if (act === 'home') go('home');
  else if (act === 'back-rec') go('rec');
  else if (act === 'start'){ haptic(); stopPlayer(); b.disabled = true; await startRecording($('#course').value, ($('#hints') || {}).value, b.dataset.kind); b.disabled = false; }
  else if (act === 'mode'){ START_MODE = b.dataset.m; render(); }
  else if (act === 'diarize' && L) diarizeTalk(L);
  else if (act === 'spsave' && L) saveSpeakers(L);
  else if (act === 'stop'){ haptic(); stopRecording(); }
  else if (act === 'pause') pauseRecording();
  else if (act === 'resume') resumeRecording();
  else if (act === 'mark'){ haptic(); markImportant(); }
  else if (act === 'edit' && L) go('edit', L.id);
  else if (act === 'saveedit' && L){ await saveEdit(L); go('lecture', L.id); toast('Zapisane'); }
  else if (act === 'etab' && L){ EDIT_TAB[L.id] = b.dataset.t; const a = $('#edit-study'), n = $('#edit-notes'); if (a) a.hidden = b.dataset.t !== 'study'; if (n) n.hidden = b.dataset.t !== 'notes'; document.querySelectorAll('[data-act=etab]').forEach(x => x.classList.toggle('on', x.dataset.t === b.dataset.t)); }
  else if (act === 'quiz'){ STUDY.on = false; go('quiz', b.dataset.kind === 'course' ? {kind:'course', course:b.dataset.c} : {kind:'lecture', id:b.dataset.id}); }
  else if (act === 'quizgen'){ b.disabled = true; await makeQuiz(VIEW.arg); b.disabled = false; }
  else if (act === 'qkind'){ QKIND[qKey(VIEW.arg)] = b.dataset.k === 'learn' ? 'learn' : 'test'; haptic(); RENDER_STILL = true; render(); }
  else if (act === 'learngen'){ b.disabled = true; await learnMake(VIEW.arg); if (document.body.contains(b)) b.disabled = false; }
  else if (act === 'learn'){ const a = b.dataset.kind === 'course' ? {kind:'course', course:b.dataset.c} : {kind:'lecture', id:b.dataset.id}; a.kit = b.dataset.k; if (b.dataset.from) a.from = b.dataset.from; LEARN.key = ''; go('learn', a); }
  else if (act === 'lnopen') await lnOpen(VIEW.arg, b.dataset.l);
  else if (act === 'lnstop'){ LEARN.key = ''; LEARN.fin = false; NAV_ANIM = 'back'; render(); window.scrollTo(0, 0); }
  else if (act === 'lnok'){ if (await cardExit(b, 3, {card:$('.ln-card'), grade:$('.ln-btns')})) await lnNext(VIEW.arg); }
  else if (act === 'lnno'){
    const e = LEARN.q[LEARN.i]; if (!e) return;
    const again = e.n < 2; if (again) LEARN.q.push({i:e.i, alt:true, n:e.n + 1});
    if (!e.n) LEARN.nope++;
    if (await cardExit(b, 1, {card:$('.ln-card'), grade:$('.ln-btns'), note:again ? 'Wróci na końcu lekcji, prościej' : 'Na razie dalej'})) await lnNext(VIEW.arg);
  }
  else if (act === 'lngap'){
    const F = lnFind(VIEW.arg, LEARN.kit, LEARN.les), e = LEARN.q[LEARN.i], c = F && F.Ls && e && F.Ls.cards[e.i], st = LEARN.st; if (!c || !st) return;
    const w = b.dataset.w;
    if (w === c.ans){ st.done = true; haptic(); }
    else { st.picked.push(w); if (st.picked.length >= 2){ st.reveal = true; if (e.n < 1) LEARN.q.push({i:e.i, alt:false, n:e.n + 1}); } }
    st.calm = true; RENDER_STILL = true; render();
  }
  else if (act === 'lnpl'){ const st = LEARN.st; if (!st) return; st.sel = +b.dataset.i; st.miss = null; st.calm = true; RENDER_STILL = true; render(); }
  else if (act === 'lnpr'){
    const st = LEARN.st; if (!st) return; const k = +b.dataset.i;
    if (st.sel === null || st.sel === undefined){ st.miss = null; }
    else if (k === st.sel){ st.ok.push(k); st.sel = null; st.miss = null; haptic(); }
    else { st.miss = st.sel; st.sel = null; }
    st.calm = true; RENDER_STILL = true; render();
  }
  else if (act === 'lnnext') await lnNext(VIEW.arg);
  else if (act === 'lncheck'){
    const F = lnFind(VIEW.arg, VIEW.arg.kit, b.dataset.l); if (!F || !F.Ls) return;
    b.disabled = true; const P = setPool(VIEW.arg);
    const sid = await makeQuiz(P, {Q:{src:F.Ls.src, map:F.Ls.map || {}, from:F.K.from || 'notes'}, n:8, plan:n => [[1, Math.ceil(n / 2)], [2, Math.floor(n / 2)]].filter(x => x[1] > 0), title:'Sprawdzian: ' + F.Ls.title});
    if (document.body.contains(b)) b.disabled = false;
    if (sid){ LEARN.key = ''; try { await loadFsrs(); } catch {} go('qset', {...P, set:sid}); }
  }
  else if (act === 'lndel'){
    const F = lnFind(VIEW.arg, VIEW.arg.kit); if (!F) return;
    if (!confirm('Usunąć „' + F.K.title + '”? ' + F.K.lessons.length + ' ' + plural(F.K.lessons.length, 'lekcja zniknie', 'lekcje znikną', 'lekcji zniknie') + '.')) return;
    F.V.kits = F.V.kits.filter(k => k !== F.K); if (!F.V.kits.length) delete F.T.store.learn;
    await F.T.save(); const a = VIEW.arg; LEARN.key = ''; go('quiz', a.from ? {kind:'course', course:a.from} : setPool(a)); toast('Lekcje usunięte', 3000);
  }
  else if (act === 'qset'){
    const a = b.dataset.kind === 'course' ? {kind:'course', course:b.dataset.c} : {kind:'lecture', id:b.dataset.id}; a.set = b.dataset.s; if (b.dataset.from) a.from = b.dataset.from;
    if (RUN.key !== setKey(a, a.set)) RUN.key = ''; SETUI.ren = ''; SETUI.sort = 'order'; try { await loadFsrs(); } catch {} go('qset', a);
  }
  else if (act === 'setrun'){ try { await loadFsrs(); } catch {} if (runStart(VIEW.arg, b.dataset.m)){ NAV_ANIM = 'fwd'; render(); window.scrollTo(0, 0); } }
  else if (act === 'setend'){ RUN.key = ''; RUN.fin = null; NAV_ANIM = 'back'; render(); window.scrollTo(0, 0); }
  else if (act === 'setren'){ SETUI.ren = setKey(VIEW.arg, VIEW.arg.set); render(); const i = $('#setname'); if (i){ i.focus(); i.select(); } }
  else if (act === 'setrencancel'){ SETUI.ren = ''; render(); }
  else if (act === 'setrensave'){ const F = setFind(VIEW.arg), v = (($('#setname') || {}).value || '').replace(/\s+/g, ' ').trim().slice(0, 80); if (F && v){ F.S.title = v; await F.T.save(); } SETUI.ren = ''; render(); }
  else if (act === 'setsort'){ SETUI.sort = b.dataset.v === 'weak' ? 'weak' : 'order'; RENDER_STILL = true; render(); }
  else if (act === 'setdel'){
    const F = setFind(VIEW.arg); if (!F) return;
    const n = F.S.ids.length;
    if (!confirm('Usunąć „' + F.S.title + '”? ' + n + ' ' + plural(n, 'pytanie zniknie', 'pytania znikną', 'pytań zniknie') + ' także z powtórki.')) return;
    const gone = new Set(F.S.ids);
    F.q.items = F.q.items.filter(it => !gone.has(it.id)); F.q.sets = F.q.sets.filter(x => x !== F.S); STUDY.again = []; RUN.key = '';
    if (!F.q.items.length) delete F.T.store.quiz;
    await F.T.save(); const a = VIEW.arg; go('quiz', a.from ? {kind:'course', course:a.from} : setPool(a)); toast('Zestaw usunięty', 3000);
  }
  else if (act === 'qpopen'){ QPICK_OPEN[qKey(VIEW.arg)] = !QPICK_OPEN[qKey(VIEW.arg)]; render(); const el = $('#qpick'); if (el) el.scrollIntoView({block:'start', behavior:'smooth'}); }
  else if (act === 'qplv'){ const v = b.dataset.v === 'mix' ? 'mix' : +b.dataset.v; if (!LV_OK(v)) return; QPICK_LV[qKey(VIEW.arg)] = v; haptic();
    document.querySelectorAll('[data-act=qplv]').forEach(x => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-checked', String(on)); });
    const ln = $('#qplvnote'), inp = $('#qpn'); if (ln) ln.textContent = lvNote(v, inp ? (parseInt(inp.value, 10) || 1) : quizN(VIEW.arg), qpNotesOnly(quizPick(VIEW.arg).sel)); }
  else if (act === 'rejopen'){ REJ_OPEN = !REJ_OPEN; haptic(); RENDER_STILL = true; const y = window.scrollY; render(); window.scrollTo(0, y); }
  else if (act === 'qflt'){ const k = qKey(VIEW.arg), v = +b.dataset.v || 0; if (v) QFILTER[k] = v; else delete QFILTER[k]; haptic(); RENDER_STILL = true; const y = window.scrollY; render(); window.scrollTo(0, y); }
  else if (act === 'qpn'){ const inp = $('#qpn'); if (inp) qpSetN((parseInt(inp.value, 10) || 1) + (+b.dataset.d)); }
  else if (act === 'qpclose'){ QPICK_OPEN[qKey(VIEW.arg)] = false; render(); }
  else if (act === 'qpall'){
    const {sel, opts} = quizPick(VIEW.arg), rows = opts.filter(o => o.g === b.dataset.g), all = rows.every(o => sel.has(o.id));
    rows.forEach(o => all ? sel.delete(o.id) : sel.add(o.id)); render();
  }
  else if (act === 'qsrc') openOwnSource(QSRC[+b.dataset.i]);
  else if (act === 'alen'){ if (!ANS_LEN.some(x => x[0] === b.dataset.v)) return; CFG.ansLen = b.dataset.v; saveCfg(); haptic(); const y = window.scrollY; RENDER_STILL = true; render(); window.scrollTo(0, y); }
  else if (act === 'afull'){ const f = b.parentNode.querySelector('.a-full'); if (f){ f.hidden = !f.hidden; b.classList.toggle('open', !f.hidden); b.querySelector('span').textContent = f.hidden ? 'Pokaż pełną odpowiedź' : 'Schowaj pełną odpowiedź'; } }
  else if (act === 'smode'){ haptic(); CFG.studyMode = b.dataset.m; saveCfg(); STUDY.view = STUDY.ans = STUDY.set = STUDY.mix = null; STUDY.show = false; EXTRA.fail = ''; const y = window.scrollY; RENDER_STILL = true; render(); window.scrollTo(0, y); }
  else if (act === 'sretry'){ EXTRA.fail = ''; RENDER_STILL = true; render(); }
  else if (act === 'sans') studyAnswer(b.dataset.v);
  else if (act === 'sover'){ if (STUDY.ans){ STUDY.ans.ok = !STUDY.ans.ok; STUDY.ans.over = STUDY.ans.ok; RENDER_STILL = true; render(); } }
  else if (act === 'snext') studyNext(b);
  else if (act === 'mq' || act === 'ma') matchTap(act === 'mq' ? 'q' : 'a', +b.dataset.i, b);
  else if (act === 'mnext') matchNext(b);
  else if (act === 'forceupd') forceUpdate(b);
  else if (act === 'quizanki'){ const T = quizTarget(VIEW.arg); if (T && quizCount(T.store.quiz)) saveFile(new Blob([ankiTxt(VIEW.arg)], {type:'text/plain;charset=utf-8'}), ('Anki - ' + T.title + (VIEW.arg.set && setFind(VIEW.arg) ? ' - ' + setFind(VIEW.arg).S.title : '')).replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) + '.txt'); }
  else if (act === 'quizdocx'){ const T = quizTarget(VIEW.arg); saveFile(buildDocx(quizMd(VIEW.arg)), ('Powtórka - ' + T.title + (VIEW.arg.set && setFind(VIEW.arg) ? ' - ' + setFind(VIEW.arg).S.title : '')).replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 80) + '.docx'); }
  else if (act === 'fcourse'){ FILTER.course = b.dataset.c; document.querySelectorAll('.chip').forEach(x => x.classList.toggle('on', x.dataset.c === FILTER.course)); $('#arch').innerHTML = archiveHtml(); }
  else if (act === 'snooze'){ CFG.backupSnooze = Date.now() + 3 * 86400000; saveCfg(); render(); }
  else if (act === 'skipq'){ if (R) R.dropQueue = true; }
  else if (act === 'blackout') $('#blackout').classList.add('on');
  else if (act === 'tab'){ R.tab = b.dataset.tab; $('#notes').hidden = R.tab !== 'notes'; $('#tr').hidden = R.tab !== 'tr'; document.querySelectorAll('.seg button').forEach(x => x.classList.toggle('on', x.dataset.tab === R.tab)); }
  else if (act === 'open'){ go('lecture', b.dataset.id); if (b.dataset.find && L) findInLecture(L, fold(FILTER.q.trim())); }
  else if (act === 'share' && L) shareLecture(L);
  else if (act === 'docx' && L) saveFile(lectureDocx(L), fileBase(L) + '.docx');
  else if (act === 'copy' && L){ try { await navigator.clipboard.writeText(mdPlain(lectureMd(L))); toast('Skopiowane'); } catch { toast('Nie udało się skopiować'); } }
  else if (act === 'del' && L){ if (confirm(isDeck(L) ? 'Usunąć ten wpis z archiwum razem z notatkami? Prezentacja zostanie w materiałach przedmiotu.' : 'Usunąć ten wykład z archiwum razem z nagraniem i zdjęciami?')){ if (PLAYER.lid === L.id) stopPlayer(); LECT = LECT.filter(l => l.id !== L.id); await DB.del(L.id); await DB.delByLid('audio', L.id); await DB.delByLid('photos', L.id); for (const m of MATS.filter(x => x.lid === L.id)){ m.lid = ''; delete m.auto; await DB.putIn('materials', m); } go('home'); } }
  else if (act === 'delaudio' && L){ if (confirm('Usunąć nagranie tego wykładu z urządzenia? Notatki i transkrypcja zostają.')){ if (PLAYER.lid === L.id) stopPlayer(); await DB.delByLid('audio', L.id); L.audioDeleted = true; await DB.put(L); render(); toast('Nagranie usunięte'); } }
  else if (act === 'delold'){ const n = await deleteOldAudio(30); STORE.failAt = 0; STORE.kind = ''; toast(n ? 'Usunięto nagrania z ' + n + ' ' + plural(n, 'wykładu', 'wykładów', 'wykładów') : 'Nie ma nagrań starszych niż 30 dni'); fillStorage(); }
  else if (act === 'play') playEntry(b.dataset.id, parseInt(b.dataset.i, 10), false);
  else if (act === 'ppause'){ if (PLAYER.el) PLAYER.el.pause(); }
  else if (act === 'presume'){ if (PLAYER.el) PLAYER.el.play().catch(() => {}); }
  else if (act === 'pstop') stopPlayer();
  else if (act === 'viewphoto') openViewer(b.dataset.key);
  else if (act === 'closeviewer') $('#viewer').hidden = true;
  else if (act === 'photo'){ PICKING = true; const f = $('#camf'); f.value = ''; f.click(); }
  else if (act === 'course'){ STUDY.on = false; go('course', b.dataset.c); }
  else if (act === 'script'){ const c = b.dataset.c; saveFile(buildDocx(scriptMd(c)), ('Skrypt - ' + c).replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 80) + '.docx'); }
  else if (act === 'ask'){ const q = ($('#askq') || {}).value || ''; b.disabled = true; await askNotes(b.dataset.kind, b.dataset.id, q); b.disabled = false; }
  else if (act === 'ics') addToCalendar(b.dataset.ev);
  else if (act === 'cal') calOpen(VIEW.name === 'evform' ? CAL.sel : '');
  else if (act === 'calday'){ CAL.sel = b.dataset.d; const d = evDate(CAL.sel); if (d.getMonth() !== CAL.m){ CAL.m = d.getMonth(); CAL.y = d.getFullYear(); } render(); }
  else if (act === 'calprev' || act === 'calnext'){ const d = new Date(CAL.y, CAL.m + (act === 'calnext' ? 1 : -1), 1); CAL.y = d.getFullYear(); CAL.m = d.getMonth(); CAL.sel = ymd(d.getMonth() === new Date().getMonth() && d.getFullYear() === new Date().getFullYear() ? new Date() : d); render(); }
  else if (act === 'caltoday') calOpen('');
  else if (act === 'evnew') go('evform', {date:b.dataset.d || CAL.sel || todayYmd()});
  else if (act === 'evedit') go('evform', {id:b.dataset.ev});
  else if (act === 'evsave') saveEvent(b.dataset.ev);
  else if (act === 'evdel') deleteEvent(b.dataset.ev);
  else if (act === 'evimport') go('evimport');
  else if (act === 'studyplan' && L) makePlan(L);
  else if (act === 'studygo' && L) startStudy(L);
  else if (act === 'studycancel' && L){ delete PLANS[L.id]; render(); }
  else if (act === 'studyrun' && L) runStudy(L);
  else if (act === 'studyredo' && L){ if (confirm('Opracować ten wykład do nauki od nowa? Obecna wersja „Do nauki” zostanie zastąpiona.')){ delete L.study; await DB.put(L); makePlan(L); } }
  else if (act === 'ltool' && L) toggleTool(L, b.dataset.t);
  else if (act === 'stab' && L){ STUDY_TAB[L.id] = b.dataset.t; render(); }
  else if (act === 'read' && L) readerOpen(L);
  else if (act === 'rdclose') readerClose();
  else if (act === 'rdturn'){ if (b.getAttribute('aria-disabled') !== 'true') rdFlip(+b.dataset.d); }
  else if (act === 'rdtoc') rdSheet($('#rdtoc').hidden ? 'rdtoc' : null);
  else if (act === 'rdaa') rdSheet($('#rdaa').hidden ? 'rdaa' : null);
  else if (act === 'rdfs'){ const i = RD_FS.indexOf(rdFs()), j = Math.max(0, Math.min(RD_FS.length - 1, i + (+b.dataset.d))); if (j !== i){ CFG.rdFs = RD_FS[j]; saveCfg(); rdLayout(); } }
  else if (act === 'rdtheme' && Object.hasOwn(RD_THEMES, b.dataset.t)){ CFG.rdTheme = b.dataset.t; saveCfg(); const r = $('#reader'); Object.keys(RD_THEMES).forEach(k => r.classList.toggle('th-' + k, k === b.dataset.t)); document.querySelectorAll('.rd-th').forEach(x => x.classList.toggle('on', x === b)); }
  else if (act === 'rdgo'){ rdSheet(null); $('#reader').classList.remove('ui'); if (+b.dataset.s >= 0) RD.at = +b.dataset.s; rdJump(+b.dataset.p); rdMarkSet(RD.key, RD.at); }
  else if (act === 'src' && L) openSource(L, +b.dataset.r);
  else if (act === 'srcclose') $('#srcpanel').hidden = true;
  else if (act === 'matadd'){ if ((MAT_PENDING && MAT_PENDING.busy) || (ISAP && ISAP.busy)) return; MAT_PENDING = null; ISAP = null; MAT_ASK = {course:b.dataset.c, lid:b.dataset.lid || ''}; const f = $('#matf'); f.value = ''; f.click(); }
  else if (act === 'matkind' && MAT_PENDING){ MAT_PENDING.name = ($('#matname') || {}).value || MAT_PENDING.name; MAT_PENDING.kind = b.dataset.k; render(); }
  else if (act === 'matgo') runImport();
  else if (act === 'isapopen'){ if (MAT_PENDING && MAT_PENDING.busy) return; MAT_PENDING = null; ISAP = {course:b.dataset.c, q:'', items:null, quiz:b.dataset.q || ''}; render(); const q = $('#isapq'); if (q) q.focus(); }
  else if (act === 'isapgo') isapSearch();
  else if (act === 'isapadd') isapAdd(b.dataset.eli);
  else if (act === 'isapclose'){ if (!(ISAP && ISAP.busy)){ ISAP = null; render(); } }
  else if (act === 'isapupd') isapUpdate(b.dataset.mid);
  else if (act === 'matcancel'){ MAT_PENDING = null; render(); }
  else if (act === 'ocrgo' && MAT_PENDING && MAT_PENDING.ocr){
    if (OCR_RUN){ toast('Najpierw musi się skończyć odczyt innej prezentacji (albo go przerwij)', 4000); return; }
    const P = MAT_PENDING; P.busy = true; P.prog = 'Zapisuję plik…'; render();
    try { await startOcr(P); MAT_PENDING = null; render(); toast('Odczytuję tekst ze slajdów. Możesz w tym czasie korzystać z aplikacji', 4000); }
    catch (e){ P.busy = false; P.err = e.message || String(e); P.ocr = null; render(); }
  }
  else if (act === 'ocrskip' && MAT_PENDING && MAT_PENDING.ocr){
    const P = MAT_PENDING, need = new Set(P.ocr.need);
    try { const rec = await saveMaterial(P.ocr.pages.filter(p => !need.has(p.n)), 'slides', P.name, P.course, P.lid, {pages:P.ocr.total}); MAT_PENDING = null; render(); toast('Dodano: ' + rec.name + ' (bez ' + need.size + ' slajdów z obrazami)'); }
    catch (e){ P.err = e.message || String(e); P.ocr = null; render(); }
  }
  else if (act === 'ocrstop'){ if (OCR_RUN === b.dataset.mid) OCR_STOP = true; }
  else if (act === 'ocrresume'){ if (OCR_RUN){ toast('Trwa odczyt innej prezentacji', 3000); return; } runOcr(b.dataset.mid); }
  else if (act === 'matdel'){ const m = MATS.find(x => x.id === b.dataset.mid); if (m && confirm('Usunąć „' + m.name + '” z materiałów? Notatki „Do nauki”, które już powstały, zostaną.')){ if (OCR_RUN === m.id){ OCR_STOP = true; while (OCR_RUN === m.id) await sleep(200); } await deleteMaterial(m.id); render(); } }
  else if (act === 'slideon' && L){ const m = MATS.find(x => x.id === b.dataset.mid); if (m){ m.lid = L.id; delete m.auto; await DB.putIn('materials', m); if (L.deckOff){ L.deckOff = L.deckOff.filter(x => x !== m.id); await DB.put(L); } for (const k of Object.keys(STT_TERMS)) delete STT_TERMS[k]; render(); } }
  else if (act === 'slideoff'){
    const m = MATS.find(x => x.id === b.dataset.mid);
    if (m){
      const was = LECT.find(l => l.id === m.lid);   // detached by hand: never paired with this lecture again on its own
      if (was && !(was.deckOff || []).includes(m.id)){ was.deckOff = [...(was.deckOff || []), m.id].slice(-50); await DB.put(was); }
      m.lid = ''; delete m.auto; await DB.putIn('materials', m); for (const k of Object.keys(STT_TERMS)) delete STT_TERMS[k]; render();
    }
  }
  else if (act === 'jump'){ showBack(b); jumpTo(b.dataset.id, parseInt(b.dataset.i, 10), b.dataset.k); }
  else if (act === 'backnotes') goBack();
  else if (act === 'impimg'){ IMP.text = ($('#imptext') || {}).value || ''; const f = $('#impimgf'); f.value = ''; f.click(); }
  else if (act === 'impdrop'){ IMP.text = ($('#imptext') || {}).value || ''; IMP.images.splice(parseInt(b.dataset.i, 10), 1); render(); }
  else if (act === 'impread') readImport();
  else if (act === 'impadd') addImported();
  else if (act === 'studyon'){ try { await loadFsrs(); } catch {} NAV_ANIM = 'fwd'; STUDY.view = STUDY.ans = STUDY.set = null; STUDY.on = true; STUDY.show = false; STUDY.again = []; render(); window.scrollTo(0, 0); }
  else if (act === 'studyoff'){ NAV_ANIM = 'back'; STUDY.on = false; STUDY.again = []; render(); }
  else if (act === 'flip') flipCard(b);
  else if (act === 'grade' && b.dataset.round){ const g = parseInt(b.dataset.g, 10); if (await cardExit(b, g)){ againAnswer(g); achAnswer('flip', 1, null); } }
  else if (act === 'grade'){ if (!await cardExit(b, +b.dataset.g)) return;
    if (+b.dataset.g === 1){ const x = VIEW.name === 'review' ? REVIEW.cur && {arg:REVIEW.cur.arg, qi:REVIEW.cur.qi} : {arg:VIEW.arg, qi:parseInt(b.dataset.q, 10)}; if (x && !STUDY.again.some(y => sameArg(y.arg, x.arg) && y.qi === x.qi)) STUDY.again.push(x); } const ga = VIEW.name === 'review' ? REVIEW.cur && REVIEW.cur.arg : VIEW.arg; if (VIEW.name === 'review'){ if (REVIEW.cur) gradeCard(REVIEW.cur.arg, REVIEW.cur.qi, parseInt(b.dataset.g, 10)); } else gradeCard(VIEW.arg, parseInt(b.dataset.q, 10), parseInt(b.dataset.g, 10)); if (ga) achAnswer('flip', 1, ga); }
  else if (act === 'review'){ try { await loadFsrs(); } catch {} STUDY.show = false; STUDY.again = []; go('review'); }
  else if (act === 'finish' && L) finishLecture(L, false);
  else if (act === 'redo' && L){ if (confirm('Napisać notatki od nowa z zapisanej transkrypcji?')) finishLecture(L, true); }
  else if (act === 'test') testConn();
  else if (act === 'testclaude') testClaude();
  else if (act === 'savecfg'){ const bad = readSettingsForm(); if (bad.length){ const m = $('#testmsg'); if (m){ m.className = 'err'; m.textContent = BASE_MSG + '. Ten adres nie został zapisany.'; } toast(BASE_MSG, 4000); } else toast('Zapisane'); }
  else if (act === 'export'){
    const ok = await saveFile(new Blob([archiveJson()], {type:'application/json'}), 'slucham-archiwum-' + new Date().toISOString().slice(0, 10) + '.json');
    if (ok){ CFG.lastBackupAt = Date.now(); CFG.backupSnooze = 0; saveCfg(); if (VIEW.name === 'home') render(); }
  }
  else if (act === 'exportfull'){
    b.disabled = true; toast('Przygotowuję kopię…', 8000);
    try {
      const z = await buildFullBackup();
      const ok = await saveFile(z.blob, 'slucham-kopia-' + new Date().toISOString().slice(0, 10) + '.zip');
      if (ok){ CFG.lastBackupAt = Date.now(); CFG.backupSnooze = 0; saveCfg(); toast('Kopia: wykładów ' + LECT.length + ', zdjęć ' + z.photos + ', materiałów ' + z.mats, 4000); if (VIEW.name === 'home') render(); }
    } catch (e){ toast('Nie udało się przygotować kopii: ' + ((e && e.message) || e), 5000); }
    b.disabled = false;
  }
  else if (act === 'import') $('#impf').click();
});
document.addEventListener('change', async ev => {
  if (ev.target.id === 'c-style'){ const c = ev.target.dataset.c; CFG.courses[c] = CFG.courses[c] || {}; if (ev.target.value) CFG.courses[c].style = ev.target.value; else delete CFG.courses[c].style; saveCfg(); toast('Styl zapisany. Nowe notatki z tego przedmiotu będą w tym stylu'); }
  if (ev.target.id === 'matf' && ev.target.files.length && MAT_ASK){ const f = ev.target.files[0]; MAT_PENDING = {file:f, course:MAT_ASK.course, lid:MAT_ASK.lid, name:unpct(f.name).replace(/\.pdf$/i, '').replace(/\.(pptx?|key|odp)$/i, ''), kind:MAT_ASK.lid ? 'slides' : guessKind(f.name)}; MAT_ASK = null; render(); const mp = $('#matpanel'); if (mp) mp.scrollIntoView({block:'center'}); }
  if (ev.target.id === 'impimgf' && ev.target.files.length) addImportImages(ev.target.files);
  if (ev.target.id === 'notesf' && ev.target.files.length){ const f = ev.target.files[0]; ev.target.value = ''; notesChosen(f); }
  if (ev.target.dataset && ev.target.dataset.np !== undefined && NOTESIMP && NOTESIMP.sections){ const s = NOTESIMP.sections[+ev.target.dataset.np]; if (s){ notesKeep(); s.pick = ev.target.value; render(); } }
  if (ev.target.id === 'notesclean' && NOTESIMP) NOTESIMP.clean = ev.target.checked;
  if (ev.target.id === 'setshuf') SETUI.shuf = ev.target.checked;
  if (ev.target.id === 'deckf' && ev.target.files.length){ const fs = [...ev.target.files]; ev.target.value = ''; deckChosen(fs); }
  if (ev.target.id === 'audf' && ev.target.files.length){ const f = ev.target.files[0]; ev.target.value = ''; audChosen(f); }     // cleared: the same file can be picked again
  if (ev.target.classList && ev.target.classList.contains('imp-on') && IMP.items){ syncImportForm(); const n = IMP.items.filter(x => x.on).length; const bb = document.querySelector('[data-act=impadd]'); if (bb){ bb.textContent = 'Dodaj zaznaczone (' + n + ')'; bb.disabled = !n; } ev.target.closest('.imp-row').classList.toggle('off', !ev.target.checked); }
  if (ev.target.id === 'camf'){ const f = ev.target.files && ev.target.files[0]; if (f) takePhoto(f); setTimeout(() => { PICKING = false; }, 4000); }
  if (ev.target.id === 'impf' && ev.target.files[0]){
    try { const r = await importArchive(ev.target.files[0]); toast('Wczytano wykładów: ' + r.n + (r.ne ? ', wydarzeń w kalendarzu: ' + r.ne : '') + (r.photos ? ', zdjęć: ' + r.photos : '') + (r.mats ? ', materiałów: ' + r.mats : '') + (r.skipped ? ', pominięto uszkodzonych: ' + r.skipped : ''), 4000); if (VIEW.name !== 'settings') render(); }
    catch { toast('To nie jest plik kopii archiwum.'); }
    ev.target.value = '';
  }
  if (ev.target.id === 'course'){ const h = $('#hints'); if (h) h.value = (CFG.courses[ev.target.value.trim()] || {}).hints || ''; fillAutoTerms(); }
});
document.addEventListener('input', ev => { if (ev.target.id === 'qpn') qpSetN(ev.target.value, true); });
document.addEventListener('keydown', ev => { if (ev.key === 'Enter' && ev.target.id === 'sxin'){ ev.preventDefault(); studyAnswer('type'); } });
document.addEventListener('focusout', ev => { if (ev.target.id === 'qpn') qpSetN(ev.target.value); });
document.addEventListener('change', ev => {
  const k = ev.target.dataset && ev.target.dataset.qp; if (!k || VIEW.name !== 'quiz') return;
  haptic();
  const {sel} = quizPick(VIEW.arg); ev.target.checked ? sel.add(k) : sel.delete(k);
  const go = $('#qpgo'), c = $('#qpcount'); if (go) go.disabled = !sel.size; if (c) c.textContent = qpCount(sel);
  document.querySelectorAll('#qpick [data-act=qpall]').forEach(bt => { const g = bt.dataset.g, rows = quizOptions(VIEW.arg).filter(o => o.g === g); bt.textContent = (rows.every(o => sel.has(o.id)) ? 'odznacz' : 'zaznacz') + ' wszystkie'; });
});
document.addEventListener('keydown', ev => { if ((ev.key === 'Enter' || ev.key === ' ') && ev.target.classList && ev.target.classList.contains('fc')){ ev.preventDefault(); flipCard(ev.target); } });
document.addEventListener('keydown', ev => { if ((ev.key === 'Enter' || ev.key === ' ') && ev.target.dataset && ev.target.dataset.act === 'achrow'){ ev.preventDefault(); ev.target.click(); } });
document.addEventListener('keydown', ev => { if (ev.key === 'Enter' && ev.target.id === 'isapq'){ ev.preventDefault(); isapSearch(); } });
document.addEventListener('keydown', ev => { if (ev.key === 'Enter' && ev.target.id === 'askq'){ ev.preventDefault(); const b = document.querySelector('[data-act="ask"]'); if (b && !b.disabled) b.click(); } });
$('#srcpanel').addEventListener('click', ev => { if (ev.target.id === 'srcpanel') $('#srcpanel').hidden = true; });
$('#viewer').addEventListener('click', ev => { if (ev.target.id === 'viewer') $('#viewer').hidden = true; });
document.addEventListener('input', ev => { if (ev.target.id === 'course' && START_MODE !== 'talk') HOME_COURSE = ev.target.value; if (ev.target.id === 'q'){ FILTER.q = ev.target.value; const a = $('#arch'); if (a) a.innerHTML = archiveHtml(); } });
$('#blackout').addEventListener('click', () => $('#blackout').classList.remove('on'));

/* ================= archive import: only known fields, each of the right type ================= */
// A backup file can come from anyone (a classmate's notes), so nothing from it reaches the app unchecked.
const ID_RE = /^[A-Za-z0-9_-]{1,40}$/, KEY_RE = /^[A-Za-z0-9:_-]{1,80}$/, YMD_RE = /^\d{4}-\d{2}-\d{2}$/, HM_RE = /^\d{2}:\d{2}$/;
const isObj = x => !!x && typeof x === 'object' && !Array.isArray(x);
const cStr = (x, max) => typeof x === 'string' ? x.slice(0, max) : undefined;
const cNum = (x, min = 0, max = Number.MAX_SAFE_INTEGER) => typeof x === 'number' && isFinite(x) && x >= min && x <= max ? x : undefined;
const cInt = (x, min, max) => Number.isInteger(x) && x >= min && x <= max ? x : undefined;
const cId = x => typeof x === 'string' && ID_RE.test(x) && !BAD_KEYS.has(x) ? x : undefined;
const cKey = x => typeof x === 'string' && KEY_RE.test(x) && !BAD_KEYS.has(x) ? x : undefined;
const cYmd = x => typeof x === 'string' && YMD_RE.test(x) && !isNaN(evDate(x)) ? x : undefined;
const cArr = (x, max, f) => Array.isArray(x) ? x.slice(0, max).map(f).filter(v => v !== undefined) : undefined;
const putV = (o, k, v) => { if (v !== undefined) o[k] = v; };
function cleanEvent(x){
  if (!isObj(x)) return undefined;
  const text = cStr(x.text, 160); if (!text || !text.trim()) return undefined;
  const e = {id:cId(x.id) || newEvId()};
  if (x.date !== undefined) e.date = cYmd(x.date) || '';
  if (x.time !== undefined) e.time = typeof x.time === 'string' && HM_RE.test(x.time) ? x.time : '';
  e.text = text;
  putV(e, 'note', cStr(x.note, 600)); putV(e, 'course', cStr(x.course, 80));
  if (x.src === 'auto' || x.src === 'manual') e.src = x.src;
  putV(e, 'created', cNum(x.created));
  if (x.edited === true) e.edited = true;
  return e;
}
// FSRS card state of a question (see toCard / fromCard)
function cFsrs(f){
  if (!isObj(f)) return undefined;
  const o = {due:cNum(f.due), s:cNum(f.s, 0, 1e6), d:cNum(f.d, 0, 100), sd:cInt(f.sd, 0, 1e6), r:cInt(f.r, 0, 1e6), l:cInt(f.l, 0, 1e6), ls:cInt(f.ls, 0, 100), st:cInt(f.st, 0, 3)};
  if (Object.values(o).some(v => v === undefined)) return undefined;
  putV(o, 'lr', cNum(f.lr)); return o;
}
// lessons in an archive copy (v.71): built from scratch like everything else
const cOwnSrc = x => { if (!isObj(x) || !Object.hasOwn(MAT_KIND, x.kind) || !cStr(x.name, 200)) return undefined; const r = {kind:x.kind, name:cStr(x.name, 200), label:cStr(x.label, 120) || ''}; putV(r, 'mid', cId(x.mid)); putV(r, 'key', cStr(x.key, 160)); putV(r, 'x', cStr(x.x, 600)); return r; };
const cLRef = x => Array.isArray(x) && x.length === 2 && cId(x[0]) && cInt(x[1], 0, 1999) !== undefined ? [x[0], x[1]] : undefined;
const cTxt = (x, n) => cStr(x, n) || undefined;
function cLCard(c){
  if (!isObj(c)) return undefined;
  const refs = o => { putV(o, 'r', cArr(c.r, 3, cLRef)); putV(o, 's', cArr(c.s, 3, cOwnSrc)); return o; };
  if (c.t === 'learn'){
    const title = cTxt(c.title, 100), plain = cTxt(c.plain, 700); if (!title || !plain) return undefined;
    const o = {t:'learn', title, plain}; for (const [k, n] of [['def', 900], ['ex', 600], ['why', 500], ['hook', 300], ['alt', 800]]) putV(o, k, cTxt(c[k], n));
    const keys = cArr(c.keys, 5, y => cTxt(y, 80)); if (keys && keys.length) o.keys = keys;
    return refs(o);
  }
  if (c.t === 'gap'){
    const text = cTxt(c.text, 400), ans = cTxt(c.ans, 60), opts = cArr(c.opts, 3, y => cTxt(y, 60));
    if (!text || !ans || text.split('___').length !== 2 || !opts || !opts.length) return undefined;
    const o = {t:'gap', text, ans, opts}; putV(o, 'c', cInt(c.c, 0, 39)); putV(o, 'hint', cTxt(c.hint, 200)); putV(o, 'why', cTxt(c.why, 400)); return o;
  }
  if (c.t === 'pairs'){
    const items = cArr(c.items, 5, p => Array.isArray(p) && cTxt(p[0], 90) && cTxt(p[1], 90) ? [p[0].slice(0, 90), p[1].slice(0, 90)] : undefined);
    if (!items || items.length < 3) return undefined;
    const o = {t:'pairs', items}; putV(o, 'hint', cTxt(c.hint, 200)); return o;
  }
  return undefined;
}
function cleanLearn(v){
  if (!isObj(v)) return undefined;
  const kits = cArr(v.kits, LEARN_KITS, K => {
    if (!isObj(K)) return undefined;
    const id = cId(K.id), title = cTxt(K.title, 80); if (!id || !title) return undefined;
    const lessons = cArr(K.lessons, LEARN_LESSONS, x => {
      if (!isObj(x)) return undefined;
      const lid = cId(x.id), lt = cTxt(x.title, 120), src = cTxt(x.src, 9000); if (!lid || !lt || !src) return undefined;
      const o = {id:lid, title:lt, src};
      if (isObj(x.map)){ const m = {}; for (const [k, val] of Object.entries(x.map).slice(0, 400)){ if (!/^@\d+(\.\d+)?$/.test(k)) continue; const r = cLRef(val); if (r) m[k] = r; else if (isObj(val) && cOwnSrc(val.own)) m[k] = {own:cOwnSrc(val.own)}; } o.map = m; }
      const cards = cArr(x.cards, 40, cLCard); if (cards && cards.length) o.cards = cards;
      putV(o, 'made', cNum(x.made)); if (x.done === true) o.done = true; putV(o, 'doneAt', cNum(x.doneAt));
      return o;
    });
    if (!lessons || !lessons.length) return undefined;
    const o = {id, title}; putV(o, 'at', cNum(K.at)); if (K.from === 'study' || K.from === 'notes' || K.from === 'mix') o.from = K.from; o.lessons = lessons; return o;
  });
  return kits && kits.length ? {kits} : undefined;
}
function cleanQuiz(q){
  if (!isObj(q)) return undefined;
  const items = cArr(q.items, QUIZ_MAX, it => {
    if (!isObj(it)) return undefined;
    const o = {q:cStr(it.q, 600), a:cStr(it.a, 2000)}; if (!o.q || !o.a) return undefined;
    putV(o, 'id', cId(it.id));
    if (isObj(it.st)){ const n = cInt(it.st.n, 0, 1e6), k = cInt(it.st.k, 0, 1e6);
      if (n !== undefined && k !== undefined && k <= n){ const st = {n, k}; putV(st, 't', cNum(it.st.t)); if (typeof it.st.h === 'string' && /^[01]{1,10}$/.test(it.st.h)) st.h = it.st.h; o.st = st; } }
    putV(o, 'box', cInt(it.box, 0, 5)); putV(o, 'due', cNum(it.due));
    const lv = cInt(it.lv, 1, 3); if (lv){ o.lv = lv; if (LV_TYPES[lv].includes(it.ty)) o.ty = it.ty; if (lv === 3) putV(o, 'b', cStr(it.b, 300)); }
    putV(o, 'f', cFsrs(it.f));
    putV(o, 'r', cArr(it.r, 3, x => Array.isArray(x) && x.length === 2 && cId(x[0]) && cInt(x[1], 0, 1999) !== undefined ? [x[0], x[1]] : undefined));
    if (isObj(it.x)){ const k = cStr(it.x.k, 80), t = cStr(it.x.t, 300), f = cStr(it.x.f, 300), w = cArr(it.x.w, 3, y => cStr(y, 80));
      if (k && t && f && w && w.length >= 2) o.x = {k, w, t, f}; }
    putV(o, 's', cArr(it.s, 3, x => {
      if (!isObj(x) || !Object.hasOwn(MAT_KIND, x.kind) || !cStr(x.name, 200)) return undefined;
      const r = {kind:x.kind, name:cStr(x.name, 200), label:cStr(x.label, 120) || ''};
      putV(r, 'mid', cId(x.mid)); putV(r, 'key', cStr(x.key, 160)); putV(r, 'x', cStr(x.x, 600)); return r;
    }));
    return o;
  });
  if (!items) return undefined;
  const o = {}; putV(o, 'at', cNum(q.at)); if (q.from === 'study' || q.from === 'notes' || q.from === 'mix') o.from = q.from; o.items = items;
  putV(o, 'n', cInt(q.n, 1, QUIZ_MAX));
  if (LV_OK(q.lv)) o.lv = q.lv;
  putV(o, 'sets', cArr(q.sets, 100, x => {
    if (!isObj(x)) return undefined;
    const id = cId(x.id), title = cStr(x.title, 80), ids = cArr(x.ids, QUIZ_MAX, cId);
    if (!id || !title || !ids || !ids.length) return undefined;
    const r = {id, title}; putV(r, 'at', cNum(x.at)); r.ids = ids;
    r.runs = cArr(x.runs, 30, y => { if (!isObj(y)) return undefined; const n = cInt(y.n, 1, 1000), k = cInt(y.k, 0, 1000); if (n === undefined || k === undefined || k > n) return undefined; const z = {at:cNum(y.at), n, k}; if (z.at === undefined) delete z.at; return z; }) || [];
    return r;
  }));
  putV(o, 'pick', cArr(q.pick, 200, x => typeof x === 'string' && /^[LM]:[\w-]{1,80}$/.test(x) ? x : undefined));
  if (isObj(q.seen)){ const sn = Object.create(null); let n = 0; for (const [k, v] of Object.entries(q.seen)) if (n < 200 && cId(k) && cInt(v, 0, 1e6) !== undefined){ sn[k] = v; n++; } if (n) o.seen = {...sn}; }
  return o;
}
const cRange = w => isObj(w) && cInt(w.a, 0, 1e6) !== undefined && cInt(w.b, 0, 1e6) !== undefined ? {a:w.a, b:w.b} : w === null ? null : undefined;
function cleanStudyRec(s){
  if (!isObj(s)) return undefined;
  const topics = cArr(s.topics, 300, t => {
    if (!isObj(t)) return undefined;
    const o = {title:cStr(t.title, 200) || '', slides:cArr(t.slides, 200, n => cInt(n, 0, 1e5)) || []};
    putV(o, 'win', cRange(t.win));
    o.ck = cArr(t.ck, 20, cKey) || [];
    o.done = t.done === true;
    o.md = cStr(t.md, 60000) || '';
    return o;
  });
  if (!topics || !topics.length) return undefined;
  const o = {};
  putV(o, 'v', cInt(s.v, 0, 100));
  o.state = s.state === 'done' ? 'done' : 'paused';
  putV(o, 'msg', cStr(s.msg, 300));
  if (s.state === 'running' && !o.msg) o.msg = 'Opracowanie przerwało zamknięcie aplikacji. Gotowe tematy są zapisane.';
  o.topics = topics;
  o.refs = cArr(s.refs, 2000, r => {
    if (!isObj(r) || !Object.hasOwn(MAT_KIND, r.kind)) return undefined;
    const o = {mid:cId(r.mid) || '', key:cKey(r.key) || '', kind:r.kind, name:cStr(r.name, 200) || '', label:cStr(r.label, 120) || '', x:cStr(r.x, 6000) || ''};
    return o;
  }) || [];
  putV(o, 'cur', cInt(s.cur, 0, 1000)); putV(o, 'startedAt', cNum(s.startedAt)); putV(o, 'doneAt', cNum(s.doneAt));
  return o;
}
const cTranscript = x => cArr(x, 20000, s => {
  if (!isObj(s)) return undefined;
  const text = cStr(s.text, 5000); if (!text) return undefined;
  const o = {t:cNum(s.t) || 0, text};
  putV(o, 'a', cKey(s.a)); putV(o, 'o', cNum(s.o)); putV(o, 'sp', cInt(s.sp, 0, 50));
  return o;
});
function cleanLecture(x){
  if (!isObj(x)) return undefined;
  const id = cId(x.id), startedAt = cNum(x.startedAt, 1);
  if (!id || !startedAt) return undefined;
  const L = {id, course:(cStr(x.course, 120) || '').trim() || 'Wykład', startedAt};
  putV(L, 'topic', cStr(x.topic, 200));
  putV(L, 'notes', cStr(x.notes, 400000)); putV(L, 'summary', cStr(x.summary, 20000)); putV(L, 'summaryErr', cStr(x.summaryErr, 300));
  for (const k of ['endedAt', 'durationSec', 'notedChars', 'edited']) putV(L, k, cNum(x[k]));
  for (const k of ['marks', 'photos', 'gladiaKept']) putV(L, k, cInt(x[k], 0, 1e6));
  L.status = x.status === 'done' ? 'done' : 'interrupted';
  if (x.kind === 'talk') L.kind = 'talk';
  for (const k of ['fixedTopic', 'audioDeleted', 'multiPart', 'fullFailed']) if (typeof x[k] === 'boolean') L[k] = x[k];
  L.transcript = cTranscript(x.transcript) || [];
  putV(L, 'groqTranscript', cTranscript(x.groqTranscript));
  putV(L, 'events', cArr(x.events, 500, cleanEvent));
  putV(L, 'dismissed', cArr(x.dismissed, 500, d => isObj(d) && cStr(d.text, 160) ? {date:cYmd(d.date) || '', text:d.text.slice(0, 160)} : undefined));
  if (isObj(x.speakers)){ const sp = {}; for (const [k, v] of Object.entries(x.speakers)) if (/^\d{1,2}$/.test(k) && cStr(v, 40)) sp[k] = v.slice(0, 40); L.speakers = sp; }
  if (isObj(x.talkState)){
    const st = x.talkState.state;
    if (st === 'nokey' || st === 'done') L.talkState = {state:st};
    else if (st === 'error' || st === 'busy') L.talkState = {state:'error', msg:cStr(x.talkState.msg, 300) || 'Rozpoznawanie przerwało zamknięcie aplikacji. Nagranie jest na urządzeniu.'};
  }
  putV(L, 'quiz', cleanQuiz(x.quiz));
  putV(L, 'learn', cleanLearn(x.learn));
  putV(L, 'gaps', cArr(x.gaps, 500, g => isObj(g) && cNum(g.t) !== undefined && cNum(g.sec) !== undefined ? {t:g.t, sec:g.sec} : undefined));
  // parts keep their positions (part numbers point into this array)
  putV(L, 'parts', cArr(x.parts, 50, p => isObj(p) ? Object.assign({t0:cNum(p.t0) || 0}, typeof p.mime === 'string' && /^[\w\/;=.+ -]{1,60}$/.test(p.mime) ? {mime:p.mime} : {}) : null));
  putV(L, 'study', cleanStudyRec(x.study));
  putV(L, 'deckOff', cArr(x.deckOff, 50, d => cId(d)));
  if (x.source === 'file' || x.source === 'deck') L.source = x.source;
  if (x.multi === true && L.source === 'deck') L.multi = true;
  putV(L, 'decks', cArr(x.decks, 50, d => cId(d)));
  putV(L, 'fileName', cStr(x.fileName, 160));
  if (isObj(x.imp) && cInt(x.imp.done, 0, 1e4) !== undefined && cInt(x.imp.total, 0, 1e4) !== undefined) L.imp = {done:x.imp.done, total:x.imp.total};
  return L;
}
function cleanCourse(v){
  if (!isObj(v)) return undefined;
  const o = {};
  putV(o, 'hints', cStr(v.hints, 2000));
  if (v.style === 'nauka' || v.style === 'zwykle') o.style = v.style;
  putV(o, 'quiz', cleanQuiz(v.quiz));
  putV(o, 'learn', cleanLearn(v.learn));
  return o;
}
function cleanArchive(j){
  if (!isObj(j)) throw new Error('not an archive');
  let skipped = 0;
  const lectures = [];
  for (const x of Array.isArray(j.lectures) ? j.lectures : []){ const L = cleanLecture(x); if (L) lectures.push(L); else skipped++; }
  const courses = {};
  if (isObj(j.courses)) for (const [k, v] of Object.entries(j.courses)){
    const name = k.slice(0, 120);
    if (!name.trim() || BAD_KEYS.has(name)){ skipped++; continue; }
    const c = cleanCourse(v); if (c) courses[name] = c; else skipped++;
  }
  const events = [];
  for (const x of Array.isArray(j.events) ? j.events : []){ const e = cleanEvent(x); if (e) events.push(e); else skipped++; }
  return {lectures, courses, events, ach:cleanAch(j.ach), skipped};
}
async function mergeArchive(a){
  let n = 0, ne = 0;
  for (const l of a.lectures){ if (!LECT.some(x => x.id === l.id)){ LECT.push(l); await DB.put(l); n++; } }
  for (const [k, v] of Object.entries(a.courses)){ if (!Object.hasOwn(CFG.courses, k)) CFG.courses[k] = v; else CFG.courses[k] = Object.assign({}, v, CFG.courses[k]); }
  CFG.events = CFG.events || [];
  for (const e of a.events) if (!CFG.events.some(x => x.id === e.id)){ CFG.events.push(e); ne++; }
  mergeAch(a.ach);
  saveCfg(); sortLect();
  return {n, ne, skipped:a.skipped};
}
async function importArchive(file){
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  if (head[0] === 0x50 && head[1] === 0x4B) return importFullBackup(file);      // "PK": the full backup (ZIP)
  if (file.size > 60 * 1048576) throw new Error('too big');
  return mergeArchive(cleanArchive(JSON.parse(await file.text())));
}

/* ================= full backup: one ZIP with the notes, the photos and the text of the materials ================= */
// Recordings stay out: an hour is about 15 MB and a semester would not fit in the phone's memory while the file is built.
const archiveJson = () => JSON.stringify({app:'slucham', v:1, lectures:LECT, courses:CFG.courses, events:CFG.events || [], ach:CFG.ach || null});
async function buildFullBackup(){
  const files = [{name:'archiwum.json', data:archiveJson()}];
  const photos = (await DB.allIn('photos')).filter(p => p && p.data && LECT.some(l => l.id === p.lid));
  const list = [];
  photos.forEach((p, i) => { const file = 'zdjecia/' + (i + 1) + '.jpg'; list.push({file, key:p.key, lid:p.lid, t:p.t, w:p.w, h:p.h, type:p.type || 'image/jpeg'}); files.push({name:file, data:new Uint8Array(p.data)}); });
  files.push({name:'zdjecia.json', data:JSON.stringify(list)});
  const ready = MATS.filter(matReady), rid = new Set(ready.map(m => m.id));
  files.push({name:'materialy.json', data:JSON.stringify({materials:ready, chunks:(await DB.allIn('mchunks')).filter(c => rid.has(c.mid))})});
  return {blob:zipStore(files, 'application/zip'), photos:photos.length, mats:ready.length};
}
// reads a ZIP made by zipStore (files stored without compression), piece by piece, so a large file never sits in memory whole
const ZIP_NAME = /^(archiwum\.json|zdjecia\.json|materialy\.json|zdjecia\/\d{1,5}\.jpg)$/;
async function zipEntries(file){
  const u8 = async (a, b) => new Uint8Array(await file.slice(a, b).arrayBuffer());
  const tail = await u8(Math.max(0, file.size - 66000), file.size), tv = new DataView(tail.buffer);
  let e = -1; for (let i = tail.length - 22; i >= 0; i--) if (tv.getUint32(i, true) === 0x06054b50){ e = i; break; }
  if (e < 0) throw new Error('zip');
  const n = tv.getUint16(e + 10, true), csize = tv.getUint32(e + 12, true), coff = tv.getUint32(e + 16, true);
  if (n > 5000 || coff + csize > file.size) throw new Error('zip');
  const cd = await u8(coff, coff + csize), cv = new DataView(cd.buffer), dec = new TextDecoder(), out = Object.create(null);
  let p = 0;
  for (let i = 0; i < n && p + 46 <= cd.length; i++){
    if (cv.getUint32(p, true) !== 0x02014b50) throw new Error('zip');
    const method = cv.getUint16(p + 10, true), size = cv.getUint32(p + 20, true), usize = cv.getUint32(p + 24, true);
    const nl = cv.getUint16(p + 28, true), xl = cv.getUint16(p + 30, true), cl = cv.getUint16(p + 32, true), lho = cv.getUint32(p + 42, true);
    const name = dec.decode(cd.subarray(p + 46, p + 46 + nl)); p += 46 + nl + xl + cl;
    // only the names this app writes, stored as they are; anything else in the file is ignored
    if (method !== 0 || size !== usize || !ZIP_NAME.test(name) || name in out) continue;
    out[name] = {size, read:async () => {
      const lh = await u8(lho, lho + 30), lv = new DataView(lh.buffer);
      if (lh.length < 30 || lv.getUint32(0, true) !== 0x04034b50) throw new Error('zip');
      const start = lho + 30 + lv.getUint16(26, true) + lv.getUint16(28, true);
      if (start + size > file.size) throw new Error('zip');
      return u8(start, start + size);
    }};
  }
  return out;
}
const PHOTO_KEY = /^([A-Za-z0-9_-]{1,40}):p:\d{1,15}$/, CHUNK_KEY = /^([A-Za-z0-9_-]{1,40}):\d{5,6}$/;
function cleanMaterial(m){
  if (!isObj(m) || !cId(m.id) || !Object.hasOwn(MAT_KIND, m.kind)) return undefined;
  const o = {id:m.id, kind:m.kind, course:(cStr(m.course, 120) || '').trim(), lid:cId(m.lid) || '', name:(cStr(m.name, 120) || '').trim() || 'Materiał',
    pages:cInt(m.pages, 0, 1e5) || 0, chars:cInt(m.chars, 0, 1e9) || 0, chunks:cInt(m.chunks, 0, 1e6) || 0, added:cNum(m.added) || Date.now()};
  if (!o.course) return undefined;
  putV(o, 'arts', cInt(m.arts, 0, 1e5)); putV(o, 'fromImages', cInt(m.fromImages, 1, 1e5)); if (m.auto === true && o.lid) o.auto = true;
  if (isObj(m.isap) && ELI_RE.test(String(m.isap.eli || ''))) o.isap = {eli:String(m.isap.eli), what:cStr(m.isap.what, 60) || '', at:cNum(m.isap.at) || 0, change:cStr(m.isap.change, 30) || ''};
  return o;
}
function cleanChunk(c, mids){
  if (!isObj(c) || typeof c.key !== 'string') return undefined;
  const k = CHUNK_KEY.exec(c.key); if (!k || !mids.has(k[1]) || c.mid !== k[1] || BAD_KEYS.has(k[1])) return undefined;
  const text = cStr(c.text, 8000); if (!text) return undefined;
  const o = {key:c.key, mid:c.mid, i:cInt(c.i, 0, 1e6) || 0, text, k:cStr(c.k, 30000) || ''};
  putV(o, 'label', cStr(c.label, 60)); putV(o, 'head', cStr(c.head, 300)); putV(o, 'title', cStr(c.title, 140));
  putV(o, 'page', cInt(c.page, 0, 1e5)); putV(o, 'page2', cInt(c.page2, 0, 1e5)); putV(o, 'slide', cInt(c.slide, 0, 1e5));
  if (typeof c.art === 'string' && c.art.length <= 20) o.art = c.art;
  if (c.ocr === true) o.ocr = true;
  return o;
}
async function importFullBackup(file){
  if (file.size > 600 * 1048576) throw new Error('too big');
  const z = await zipEntries(file), dec = new TextDecoder();
  const main = z['archiwum.json']; if (!main || main.size > 60 * 1048576) throw new Error('not an archive');
  const r = await mergeArchive(cleanArchive(JSON.parse(dec.decode(await main.read()))));
  r.photos = 0; r.mats = 0;
  // materials first (a lecture's slides), then the photos
  const mj = z['materialy.json'];
  if (mj && mj.size <= 120 * 1048576){
    let j = null; try { j = JSON.parse(dec.decode(await mj.read())); } catch { r.skipped++; }
    if (isObj(j)){
      const add = [];
      for (const x of Array.isArray(j.materials) ? j.materials.slice(0, 500) : []){
        const m = cleanMaterial(x); if (!m){ r.skipped++; continue; }
        if (MATS.some(y => y.id === m.id)) continue;
        if (m.lid && (!LECT.some(l => l.id === m.lid) || MATS.some(y => y.kind === 'slides' && y.lid === m.lid))){ m.lid = ''; delete m.auto; }
        add.push(m);
      }
      const mids = new Set(add.map(m => m.id)), chunks = [];
      for (const x of Array.isArray(j.chunks) ? j.chunks : []){ const c = cleanChunk(x, mids); if (c) chunks.push(c); }
      for (const m of add){
        const mine = chunks.filter(c => c.mid === m.id); if (!mine.length){ r.skipped++; continue; }
        m.chunks = mine.length; m.chars = mine.reduce((a, c) => a + c.text.length, 0);
        await DB.putMany('mchunks', mine); await DB.putIn('materials', m); MATS.push(m); r.mats++;
      }
      for (const k of Object.keys(STT_TERMS)) delete STT_TERMS[k];
    }
  }
  const pj = z['zdjecia.json'];
  if (pj && pj.size <= 2 * 1048576){
    let list = []; try { list = JSON.parse(dec.decode(await pj.read())); } catch { r.skipped++; }
    for (const x of Array.isArray(list) ? list.slice(0, 5000) : []){
      const k = isObj(x) && typeof x.key === 'string' && PHOTO_KEY.exec(x.key), ent = isObj(x) && typeof x.file === 'string' && ZIP_NAME.test(x.file) && z[x.file];
      if (!k || k[1] !== x.lid || BAD_KEYS.has(k[1]) || !ent || ent.size > 8 * 1048576 || !LECT.some(l => l.id === x.lid)){ r.skipped++; continue; }
      if (await DB.get('photos', x.key)) continue;
      const data = await ent.read();
      if (!(data[0] === 0xFF && data[1] === 0xD8 && data[2] === 0xFF)){ r.skipped++; continue; }     // photos are always JPEG here
      await DB.putIn('photos', {key:x.key, lid:x.lid, t:cNum(x.t, 0, 1e6) || 0, w:cInt(x.w, 1, 20000) || 0, h:cInt(x.h, 1, 20000) || 0, type:'image/jpeg', data:data.buffer});
      r.photos++;
    }
  }
  return r;
}

/* ================= updates ================= */
const APP_VERSION = '2026-12-11.72';
let SW_REG = null, RELOAD_PENDING = false;
// a new version never interrupts a recording, notes being written or an edit: it waits for the next return to the archive
function reloadWhenIdle(){ if (R || WORKING || OCR_RUN || VIEW.name !== 'home'){ RELOAD_PENDING = true; return; } location.reload(); }
if ('serviceWorker' in navigator && location.protocol !== 'file:' && !dbg().noSW){
  navigator.serviceWorker.register('sw.js').then(reg => { SW_REG = reg; }).catch(() => {});
  let hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController) reloadWhenIdle(); hadController = true; });
}
const verLabel = v => { const m = /^(\d{4})-(\d\d)-(\d\d)\.(\d+)$/.exec(v); return m ? 'Wersja ' + m[4] + ' z ' + (+m[3]) + '.' + m[2] + '.' + m[1] : 'Wersja ' + v; };
// "Sprawdź aktualizację": fetch the newest files now and restart the app with them
async function forceUpdate(btn){
  if (R || WORKING || OCR_RUN){ toast('Najpierw zakończ nagrywanie albo poczekaj, aż skończy się praca w tle.', 3500); return; }
  btn.disabled = true; const was = btn.innerHTML; btn.textContent = 'Sprawdzam…';
  try {
    const r = await fetch('version.json?t=' + Date.now(), {cache:'no-store'}); const v = String((await r.json()).version || '');
    if (!v || v === APP_VERSION){ toast('Masz najnowszą wersję (' + verLabel(APP_VERSION).replace('Wersja ', '') + ').', 3000); btn.disabled = false; btn.innerHTML = was; return; }
    btn.textContent = 'Pobieram ' + verLabel(v).replace('Wersja', 'wersję') + '…';
    if (SW_REG){ try { await SW_REG.update(); } catch {} await new Promise(res => { navigator.serviceWorker.addEventListener('controllerchange', res, {once:true}); setTimeout(res, 8000); }); }
    location.replace(location.pathname + '?v=' + encodeURIComponent(v) + location.hash);
  } catch { toast('Nie udało się sprawdzić – brak internetu?', 3000); btn.disabled = false; btn.innerHTML = was; }
}
async function checkUpdate(){
  if (R) return;
  try {
    const r = await fetch('version.json?t=' + Date.now(), {cache:'no-store'});
    if (!r.ok) return;
    const v = String((await r.json()).version || '');
    if (!v || v === APP_VERSION || R) return;
    if (SW_REG && navigator.serviceWorker.controller){ try { await SW_REG.update(); } catch {} return; }
    const seen = sessionStorage.getItem('slucham_upd');
    if (seen === v) return;
    sessionStorage.setItem('slucham_upd', v);
    location.replace(location.pathname + '?v=' + encodeURIComponent(v) + location.hash);
  } catch {}
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && RELOAD_PENDING && !R && !WORKING && !OCR_RUN && VIEW.name !== 'edit'){ location.reload(); return; }
  if (document.visibilityState === 'visible' && !R){ checkUpdate(); recoverPending(); }
});

/* ================= boot ================= */
(async () => {
  await DB.open(); LECT = await DB.all(); sortLect(); MATS = await DB.allIn('materials');
  for (const m of MATS) if (m.ocr && (m.ocr.state === 'run' || m.ocr.state === 'queue')){ m.ocr.state = 'paused'; m.ocr.wait = ''; DB.putIn('materials', m); }
  for (const m of MATS) if (/%[0-9a-f]{2}/i.test(m.name)){ const n = unpct(m.name); if (n !== m.name){ m.name = n.slice(0, 120); DB.putIn('materials', m); } }      // names saved URL-encoded before v.65
  for (const l of LECT) if (isDeck(l) && /%[0-9a-f]{2}/i.test(l.topic || '')){ const n = unpct(l.topic); if (n !== l.topic){ l.topic = n.slice(0, 200); DB.put(l); } }
  for (const l of LECT) if (quizCount(l.quiz) && qsetsFix(l.quiz)) DB.put(l);       // v.67: questions get ids, old ones become "Zestaw fiszek 1"
  if (Object.values(CFG.courses || {}).filter(c => isObj(c) && quizCount(c.quiz)).map(c => qsetsFix(c.quiz)).some(Boolean)) saveCfg();
  for (const l of LECT){
    if (normalizeEvents(l)) DB.put(l);
    if (l.study && l.study.state === 'running'){ l.study.state = 'paused'; l.study.msg = 'Opracowanie przerwało zamknięcie aplikacji. Gotowe tematy są zapisane.'; DB.put(l); }
    if (l.talkState && l.talkState.state === 'busy'){ l.talkState = {state:'error', msg:'Rozpoznawanie przerwało zamknięcie aplikacji. Nagranie jest na urządzeniu.'}; DB.put(l); }
    if (l.status === 'recording'){ l.status = 'interrupted'; DB.put(l); }
    else if (l.status === 'done' && transcriptText(l).length - (l.notedChars || 0) > 200){ l.status = 'interrupted'; DB.put(l); }
  }
  render();
  checkUpdate();
  recoverPending();
})();
window.__slucham = {buildDocx, mdBlocks, mdHtml, cleanText, encodeWav, downTo16k, lectureMd, mdPlain, zipStore, crc32};
