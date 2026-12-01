"""Upgrade path: an install from before protocol v3 (ML-KEM-768) rebuilds its sessions and keeps chatting.

  Same local setup as e2e_messenger.py, then: python3 test/e2e_migration.py
"""
import time
from playwright.sync_api import sync_playwright
URL="http://localhost:4173/"
def wait(fn, timeout=25):
    t=time.time()
    while time.time()-t<timeout:
        try:
            v=fn()
            if v: return v
        except Exception: pass
        time.sleep(0.3)
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path="/usr/bin/google-chrome", headless=True)
    def person(n):
        c=b.new_context(viewport={"width":1200,"height":800}); p=c.new_page(); p.goto(URL)
        p.fill("#obName", n); p.click("#obGo"); wait(lambda: p.evaluate("window.__pq.m?.online===true")); return p
    A=person("George"); B=person("Sam"); print('accounts up', flush=True)
    A.click("#side [data-act=new]"); A.wait_for_selector(".qr svg"); link=A.evaluate("window.__pq.m.myInvite()")
    B.click("#side [data-act=new]"); B.fill("#pasteLink", link); B.click("[data-act=addLink]"); B.wait_for_selector("#input")
    B.fill("#input","before"); B.click("#sendBtn")
    wait(lambda: A.locator(".conv", has_text="Sam").count()>0); A.locator(".conv", has_text="Sam").first.click(); A.wait_for_selector("#input")
    A.fill("#input","reply1"); A.click("#sendBtn"); print("B got reply1", bool(wait(lambda: "reply1" in B.inner_text("#msgs"))))
    # pretend A is an old install: drop proto marker, reload
    A.evaluate("""new Promise(r => { const q = indexedDB.open('pqtalk-msg'); q.onsuccess = () => { const t = q.result.transaction('kv','readwrite'); t.objectStore('kv').delete('proto'); t.oncomplete = r; }; })""")
    A.reload(); wait(lambda: A.evaluate("window.__pq.m?.online===true"))
    print("A proto", A.evaluate("new Promise(r => { const q = indexedDB.open('pqtalk-msg'); q.onsuccess = () => { const g = q.result.transaction('kv').objectStore('kv').get('proto'); g.onsuccess = () => r(g.result); }; })"))
    A.locator(".conv", has_text="Sam").first.click(); A.wait_for_selector("#input")
    A.fill("#input","after migration"); A.click("#sendBtn")
    print("B got post-migration msg", bool(wait(lambda: "after migration" in B.inner_text("#msgs"))))
    B.fill("#input","B replies"); B.click("#sendBtn")
    print("A got B reply", bool(wait(lambda: "B replies" in A.inner_text("#msgs"))))
