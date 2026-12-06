# Checks that the archive import keeps everything the app itself writes:
# every lecture, subject and calendar event in the page must come back unchanged from cleanLecture / cleanCourse / cleanEvent.
JS = r"""(() => {
  const canon = o => JSON.stringify(o, (k, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map(x => [x, v[x]])) : v);
  const raw = o => JSON.parse(JSON.stringify(o));
  const out = [];
  const cmp = (what, a, b) => {
    if (canon(a) === canon(b)) return;
    const ka = Object.keys(a || {}), kb = Object.keys(b || {});
    const keys = [...new Set([...ka, ...kb])].filter(k => canon((a || {})[k]) !== canon((b || {})[k]));
    out.push(what + ': ' + keys.map(k => k + ' ' + canon((b || {})[k]).slice(0, 120) + ' -> ' + canon((a || {})[k]).slice(0, 120)).join(' | '));
  };
  for (const L of LECT) cmp('lecture ' + L.id, cleanLecture(raw(L)), raw(L));
  for (const [k, v] of Object.entries(CFG.courses)) cmp('course ' + k, cleanCourse(raw(v)), raw(v));
  for (const e of CFG.events || []) cmp('event ' + e.id, cleanEvent(raw(e)), raw(e));
  for (const m of (typeof MATS !== 'undefined' ? MATS : [])) if (!m.ocr) cmp('material ' + m.id, cleanMaterial(raw(m)), raw(m));
  return out;
})()"""

async def roundtrip(page):
    return await page.evaluate(JS)
