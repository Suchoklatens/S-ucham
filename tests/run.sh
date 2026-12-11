#!/bin/sh
# Runs the browser tests. Needs Playwright (python) and Chrome at /usr/bin/google-chrome.
# Serves the repository on :8766 while the tests run. t12upd.py, t24upd.py, t30upd.py, t26live.py and t_rate.py are manual (see their headers).
cd "$(dirname "$0")"
# vendor/ must stay byte-identical to the official packages: pdfjs-dist 6.5.438 (legacy/build + cmaps, see t25.py)
# and ts-fsrs 6.0.1 (dist/index.umd.js). t26live.py (manual) checks the real ISAP API.
printf '%-12s ' vendor; (cd .. && sha256sum -c --quiet tests/vendor.sha256 && echo "checksums ok") || echo "FAIL vendor checksums"
python3 make_pdfs.py >/dev/null
(cd .. && python3 -m http.server 8766 >/dev/null 2>&1 &) ; sleep 1
for t in t72 t71 t69 t67 t66 t64 t63 t62 t61 t59 t58 t57 t55 t49 t45 t42 t40 t38 t33 t32 t31 t30 t29 t26 t25 t24 t23 t22 t18 t16 t15 t14 t13 t12 t11a t11b n_t1 n_t2 t_fb t_prompt t_sttprompt t_install; do
  printf '%-12s ' $t; timeout 400 python3 $t.py 2>&1 | grep -E "passed|FAIL|Error|errors \[" | tr '\n' ' '; echo
done
