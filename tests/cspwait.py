# The app has a Content-Security-Policy without 'unsafe-eval' (v.24). Playwright's wait_for_function builds its
# predicate with eval inside the page, so the policy blocks it. This replaces it with polling through
# page.evaluate (sent over the DevTools protocol, which the policy does not cover). Import it in every test that waits.
import asyncio, time
from playwright.async_api import Page

async def _wait_for_function(self, expression, arg=None, *, timeout=None, polling=None):
    end = time.monotonic() + (30000 if timeout is None else timeout) / 1000
    step = (polling / 1000) if isinstance(polling, (int, float)) else 0.03
    while True:
        try:
            v = await (self.evaluate(expression, arg) if arg is not None else self.evaluate(expression))
        except Exception as e:
            # the page may be reloading (app update) – keep waiting
            if 'Execution context was destroyed' not in str(e) and 'navigation' not in str(e).lower(): raise
            v = None
        # JavaScript truthiness: objects (which come back as {} or []) are true, unlike in Python
        if v is not None and v is not False and v != 0 and v != '': return v
        if time.monotonic() > end:
            raise TimeoutError('wait_for_function timed out: ' + expression[:120])
        await asyncio.sleep(step)

Page.wait_for_function = _wait_for_function
