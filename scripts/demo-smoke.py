# Optional post-deployment check. Run against your Pages URL, including the repository path.
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
import hashlib
import os
import sys

def demo(p, url):
    bad = []
    p.on('request', lambda r: bad.append(r.url) if not r.url.startswith((url, 'blob:', 'data:')) or '/api/' in r.url else None)
    p.on('response', lambda r: bad.append((r.status, r.url)) if r.status >= 400 else None)

    def check(key):
        p.wait_for_timeout(300)
        print(key, p.url[:68], bad[:3])
        assert not p.locator('.pb-api-btn').count()
        for w in (320, 390, 1024, 1440):
            p.set_viewport_size({'width': w, 'height': 980})
            p.wait_for_timeout(90)
            assert p.evaluate('document.documentElement.scrollWidth') <= w, (key, w)
    p.goto(url)
    check('home')
    p.locator('.entry-bar button').click()
    p.wait_for_selector('.post-card')
    check('search')
    print(p.locator('.views-fact').all_inner_texts())
    assert p.locator('.post-card').count() == 3
    p.locator('.reference-button').first.click()
    p.locator('.vp-tabs button').last.click()
    p.locator('.vp-apply-btn:visible').first.click()
    p.wait_for_selector('.rw-generate:enabled')
    check('rewrite')
    p.locator('.rw-generate').click()
    p.wait_for_selector('.rw-export-actions')
    check('draft')
    p.locator('.rw-export-actions button').last.click()
    p.wait_for_selector('.case-timeline button')
    p.locator('.load-sample').click()
    p.locator('.load-sample').click()
    expect(p.locator('.clip-row')).to_have_count(10)
    p.locator('.clip-row').nth(9).locator('button').first.click()
    assert p.locator('.source-preview').get_attribute('src').endswith('10.mp4')
    p.locator('input[type=file]').set_input_files([str(Path(__file__).resolve().parents[1] / 'source/public/case/clips' / name) for name in ('02.mp4', '03.mp4')])
    expect(p.locator('.clip-row')).to_have_count(12)
    assert p.locator('.source-preview').get_attribute('src').startswith('blob:')
    p.get_by_label('上移 03.mp4').click()
    p.get_by_label('移除 02.mp4').click()
    p.get_by_label('移除 03.mp4').click()
    p.locator('.load-sample').click()
    expect(p.locator('.clip-row')).to_have_count(10)
    print('10 examples, 2 local, reorder, removal OK')
    check('studio')
    for v in ['.source-preview', '.case-video video']:
        value = p.locator(v).evaluate('async el=>{el.muted=true;await el.play();await new Promise(r=>setTimeout(r,720));el.pause();return [el.duration,el.currentTime,el.videoWidth,el.readyState]}')
        print('media', value)
        assert value[1] > 0
    assert p.locator('.case-timeline button').count() == 14
    p.locator('.case-timeline button').nth(6).click()
    p.wait_for_function("document.querySelector('.case-video video').currentTime>5", timeout=10000)
    print('seek', p.locator('.case-video video').evaluate('el=>el.currentTime'))
    p.wait_for_function("document.querySelector('.case-video video').readyState>=3 && !document.querySelector('.case-video video').seeking")
    p.mouse.move(0, 0)
    p.evaluate('scrollTo(0,0)')
    p.wait_for_timeout(400)
    p.locator('.studio-oneclick-card a').click()
    p.wait_for_selector('a[download]')
    check('publish')
    with p.expect_download() as d:
        p.locator('a[download]').first.click()
    assert hashlib.sha256(Path(d.value.path()).read_bytes()).digest() == hashlib.sha256(Path(__file__).resolve().parents[1].joinpath('source/public/case/luosifen.mp4').read_bytes()).digest()
    p.reload()
    p.wait_for_selector('a[download]')
    assert p.evaluate("localStorage.getItem('postbridge-api-settings-v1')") == None
    print('passed', bad[:4])
    assert not bad
if __name__ == '__main__':
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ.get('PB_TEST_BROWSER'))
        try:
            page = browser.new_page(viewport={'width': 1440, 'height': 985})
            page.set_default_timeout(60000)
            demo(page, sys.argv[1].rstrip('/') + '/')
        finally:
            browser.close()
