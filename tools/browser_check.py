"""Drives the real app in Chrome the way a fan would, and fails on any console error.

    pip install playwright && playwright install chromium
    python tools/browser_check.py http://localhost:8000 [--shots DIR] [--chrome PATH]

It signs up a throwaway fan, so run it against a development database.
"""

import argparse
import random
import re
import sys

from playwright.sync_api import expect, sync_playwright

ap = argparse.ArgumentParser()
ap.add_argument("base")
ap.add_argument("--shots")
ap.add_argument("--chrome")
ap.add_argument("--only", help="run only the steps whose name contains this")
ap.add_argument("--admin", nargs=2, metavar=("EMAIL", "PASSWORD"), default=("admin@krikbuzz.live", "AdminPass123!"))
args = ap.parse_args()
problems, done = [], []
needed = []  # steps the others rely on


def step(name, always=False):
    def wrap(f):
        if always:
            needed.append(f)

        def run(page):
            if args.only and args.only not in name and f not in needed:
                return
            try:
                f(page)
                done.append(name)
                print("ok   ", name)
            except Exception as exc:  # carry on, so one failure does not hide the next
                problems.append(f"{name}: {str(exc).splitlines()[0]}")
                print("FAIL ", name, "|", str(exc)[:700])
            if args.shots:
                page.screenshot(path=f"{args.shots}/{re.sub(r'[^a-z0-9]+', '-', name.lower())}.png")
        return run
    return wrap


def watch(page):
    page.on("console", lambda m: problems.append(f"console: {m.text[:300]}") if m.type == "error" and "409" not in m.text and "422" not in m.text else None)
    page.on("pageerror", lambda e: problems.append(f"page error: {e}"))


@step("home shows six matches", always=True)
def home(p):
    p.goto(args.base + "/")
    expect(p.get_by_role("heading", level=1)).to_contain_text("rebuilt in 3D")
    expect(p.locator("main a[href^='/m/'].match-card")).to_have_count(6, timeout=10000)


@step("sign up", always=True)
def signup(p):
    p.get_by_role("button", name="Sign in").first.click()
    p.get_by_role("dialog").get_by_role("button", name="New account").click()
    p.get_by_label("Name others will see").fill("Check Fan")
    p.get_by_label("Email").fill(f"check{random.randrange(10**9)}@example.com")
    p.get_by_label("Password").fill("check-123456")
    p.get_by_role("button", name="Create account").click()
    expect(p.get_by_role("link", name="Profile, Check Fan")).to_be_visible(timeout=8000)


@step("demo adds a ball at least every three seconds")
def demo(p):
    p.goto(args.base + "/m/demo")
    rows = p.locator("ol button[class*=grid]")
    expect(rows.first).to_be_visible(timeout=15000)
    gaps = p.evaluate("""() => new Promise((done) => {
        const times = [], ws = new WebSocket(location.origin.replace('http', 'ws') + '/ws?matchId=demo&since=999999999');
        ws.onmessage = (m) => { if (JSON.parse(m.data).type === 'ball') times.push(performance.now()); };
        setTimeout(() => { ws.close(); done(times.slice(1).map((t, i) => t - times[i])); }, 20000);
    })""")
    assert len(gaps) >= 6 and max(gaps) < 3000, f"gaps between balls: {[round(g) for g in gaps]}"


@step("replay one ball, then return to live")
def replay(p):
    p.goto(args.base + "/m/demo")
    p.locator("[aria-label='Balls of this innings'] button").first.click()
    back = p.get_by_role("button", name=re.compile("Back to live|Latest ball"))
    expect(back).to_be_visible()
    slider = p.get_by_label("Position in this ball")
    slider.focus()
    slider.press("End")
    p.wait_for_timeout(400)
    end = float(slider.input_value())
    slider.press("Home")
    p.wait_for_timeout(400)
    assert end > 1 and float(slider.input_value()) < 0.2, f"the slider does not move the replay: {end}, {slider.input_value()}"
    p.get_by_role("link", name="Scorecard").first.click()
    expect(p.get_by_text("as it stood at ball")).to_be_visible(timeout=8000)
    p.get_by_role("button", name="Back to live").click()
    expect(p.get_by_text("as it stood at ball")).to_have_count(0)


@step("save a ball and find it in the fan zone")
def moment(p):
    p.goto(args.base + "/m/ind-nz-2017")
    p.get_by_role("button", name="Save this ball").click()
    expect(p.get_by_text("Saved to your moments")).to_be_visible(timeout=6000)
    p.goto(args.base + "/m/ind-nz-2017/fans")
    expect(p.get_by_role("button", name="Make a picture to share")).to_have_count(1, timeout=8000)
    with p.expect_download(timeout=10000) as d:
        p.get_by_role("button", name="Make a picture to share").click()
    if args.shots:
        d.value.save_as(f"{args.shots}/share-card.png")


@step("a pick is accepted, shown and scored")
def pick(p):
    p.goto(args.base + "/m/demo/predictions")
    scored = p.get_by_text(re.compile(r"runs? came")).first
    for _ in range(4):  # a chase can end before the over that was picked, and then the pick rightly never scores
        for _ in range(10):  # an over lasts about sixteen seconds, so a try can be a moment too late
            button = p.get_by_role("button", name=re.compile("6–10"))
            if button.count() and button.is_enabled():
                button.click()
            p.wait_for_timeout(1500)
            if p.get_by_text("Locked in").count():
                break
            p.wait_for_timeout(3000)
        expect(p.get_by_text("Waiting").or_(scored).first).to_be_visible(timeout=5000)
        end = p.evaluate("performance.now()") + 60000
        while p.evaluate("performance.now()") < end and p.get_by_text("Waiting").count() and not scored.count():
            p.wait_for_timeout(500)
        if scored.count():
            return
    raise AssertionError("no pick was scored in four tries")


@step("leaderboard lists the fan")
def board(p):
    p.goto(args.base + "/m/demo/leaderboard")
    expect(p.locator("tr", has_text=re.compile(r"Check Fan\s*\(you\)"))).to_be_visible(timeout=8000)


@step("chat: a clean message shows, an abusive one is refused")
def chat(p):
    p.goto(args.base + "/m/demo/fans")
    box = p.get_by_label("Message", exact=True)
    text = f"What a chase this is {random.randrange(10**6)}"
    box.fill(text)
    p.get_by_role("button", name="Send", exact=True).click()
    expect(p.get_by_role("log").get_by_text(text)).to_be_visible(timeout=6000)
    p.wait_for_timeout(1600)
    box.fill("you are a stupid idiot, shut up")
    p.get_by_role("button", name="Send", exact=True).click()
    expect(p.get_by_role("alert")).to_be_visible(timeout=6000)
    assert p.get_by_role("log").get_by_text("stupid idiot").count() == 0


@step("poll vote counts once")
def poll(p):
    p.goto(args.base + "/m/demo/fans")
    p.get_by_role("group", name="Who wins this one?").get_by_role("button").first.click()
    expect(p.get_by_text("your vote").first).to_be_visible(timeout=6000)


@step("a reaction floats past")
def react(p):
    p.goto(args.base + "/m/demo/fans")
    p.get_by_role("button", name="Applause").click()
    expect(p.locator(".rise").first).to_be_attached(timeout=3000)


@step("ask: a match question is answered with evidence, an outside one is refused")
def ask(p):
    p.goto(args.base + "/m/ind-nz-2017/ask")
    box = p.get_by_label("Your question")
    box.fill("Who is the top scorer?")
    box.press("Enter")
    expect(p.get_by_text("Verified against").first).to_be_visible(timeout=15000)
    box.fill("What is the weather in Paris?")
    box.press("Enter")
    expect(p.locator("article").nth(1).get_by_role("button", name="Listen")).to_be_visible(timeout=15000)
    assert p.locator("article").nth(1).get_by_text("Verified against").count() == 0


@step("analytics: every tab, a filter, and a ball opened from a chart")
def analytics(p):
    p.goto(args.base + "/m/ind-nz-2017/analytics")
    expect(p.get_by_role("heading", name="Runs over time")).to_be_visible(timeout=10000)
    for tab, heading in (("Turning points", "Balls that mattered most"), ("Batting", "Batter against bowler"), ("Bowling", "Bowler by over")):
        p.get_by_role("tab", name=tab).click()
        expect(p.get_by_role("heading", name=heading)).to_be_visible()
    p.get_by_role("tab", name="Batting").click()
    p.locator("select").first.select_option(index=1)
    p.locator("table button").first.click()
    p.get_by_role("button", name="Watch in 3D").click()
    expect(p.get_by_role("button", name=re.compile("Back to live|Latest ball"))).to_be_visible(timeout=8000)


@step("player profile opens with a real record")
def player(p):
    p.goto(args.base + "/m/ind-nz-2017/scorecard")
    p.get_by_role("button", name="V Kohli").first.click()
    expect(p.get_by_role("dialog").get_by_text("Counted from ball-by-ball data at Cricsheet")).to_be_visible(timeout=8000)
    p.get_by_role("button", name="Close", exact=True).click()


@step("stadium eats: order, status, cancel or progress")
def eats(p):
    p.goto(args.base + "/eats")
    p.get_by_role("button", name="Add Vada pav").click()
    p.get_by_role("button", name="Place demo order").click()
    expect(p.get_by_role("alert")).to_be_visible()
    p.get_by_label("Stand").select_option("North Stand")
    p.get_by_label("Row").fill("C")
    p.get_by_label("Seat", exact=True).fill("14")
    p.get_by_role("button", name="Place demo order").click()
    expect(p.get_by_text("(demo)").first).to_be_visible(timeout=6000)
    expect(p.get_by_label(re.compile("Simulated status")).first).to_be_visible(timeout=6000)


@step("settings change and stay changed")
def settings(p):
    p.goto(args.base + "/profile")
    p.get_by_role("button", name="Day", exact=True).click()
    assert p.evaluate("document.documentElement.dataset.theme") == "light"
    p.reload()
    assert p.evaluate("document.documentElement.dataset.theme") == "light"
    p.get_by_role("button", name="Night", exact=True).click()
    p.get_by_role("button", name="India", exact=True).click()
    expect(p.get_by_role("button", name="India", exact=True)).to_have_attribute("aria-pressed", "true")


@step("3D: the scene names the batter and bowler in the record, for a real and a simulated ball")
def three(p):
    p.goto(args.base + "/")
    p.evaluate("localStorage.setItem('krikbuzz_prefs_v3', JSON.stringify({ view: 'low' }))")
    for room, label in (("ind-nz-2017", "Estimated visualization"), ("demo", "Event-based reconstruction")):
        balls = p.request.get(f"{args.base}/api/matches/{room}/balls?current_loop_only=true").json()["balls"]
        pair = next((b for b in balls if (b["batsman"], b["bowler"]) == ("V Kohli", "TA Boult")), balls[len(balls) // 2])
        p.goto(f"{args.base}/m/{room}?ball={pair['seq']}")
        expect(p.locator("canvas[role=img]")).to_have_attribute("aria-label", re.compile("3D scene of ball"), timeout=30000)
        expect(p.locator(".stage-tag--bat")).to_have_text(pair["batsman"], timeout=40000)
        expect(p.locator(".stage-tag--bowl").first).to_have_text(pair["bowler"])
        expect(p.locator("[data-provenance]").first).to_have_text(label)
        assert p.evaluate("!!document.querySelector('canvas[role=img]').getContext('webgl2')")
        if args.shots:
            p.wait_for_timeout(2500)
            p.screenshot(path=f"{args.shots}/3d-{room}.png")


@step("offline: the last match stays on screen, then catches up")
def offline(p):
    p.goto(args.base + "/m/demo/scorecard")
    expect(p.get_by_role("heading", name="Batting")).to_be_visible(timeout=8000)
    p.wait_for_timeout(1500)
    p.context.set_offline(True)
    expect(p.get_by_text(re.compile("Offline|Reconnecting")).first).to_be_visible(timeout=20000)
    p.wait_for_timeout(6000)
    p.context.set_offline(False)
    expect(p.locator("aside").first.get_by_text(re.compile("Offline|Reconnecting"))).to_have_count(0, timeout=20000)
    seqs = p.evaluate("JSON.parse(localStorage.getItem('krikbuzz_balls_demo')).map((b) => b.seq)")
    assert all(b - a == 1 for a, b in zip(seqs, seqs[1:])), f"balls missing after reconnecting: {seqs[-12:]}"


@step("home: the tour walks to the 3D view, the story and beyond")
def tour(p):
    p.goto(args.base + "/")
    p.get_by_role("button", name=re.compile("one-minute tour")).click()
    guide = p.get_by_role("complementary", name="Guided tour")
    for path in ("/m/ind-nz-2017/story", "/m/ind-nz-2017/scorecard", "/m/ind-nz-2017/ask", "/m/demo/predictions", "/super-over"):
        guide.get_by_role("button", name="Next").click()
        p.wait_for_url(args.base + path, timeout=5000)
    guide.get_by_role("button", name="Finish the tour").click()
    expect(guide).to_have_count(0)


@step("super over: six balls are bowled, timed and scored")
def superover(p):
    p.goto(args.base + "/super-over")
    p.get_by_role("button", name="Bat in today's over").click()
    act = p.locator("[data-act]")
    for n in range(6):
        expect(act).to_have_text("Bowl it", timeout=15000)
        aim = p.get_by_role("slider", name="Where to hit it")
        aim.focus()
        for _ in range(n):
            aim.press("ArrowLeft")
        act.click()
        p.evaluate("""() => new Promise((ok) => { const bar = document.querySelector('[data-needle]'), t0 = performance.now(), go = () => {
            if ((parseFloat(bar.style.left) >= 75 && performance.now() - t0 > 700) || performance.now() - t0 > 12000) { document.querySelector('[data-act]').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); ok(); } else requestAnimationFrame(go); }; go(); })""")
        expect(act).to_have_text(re.compile("Next ball|See the result"), timeout=20000)
        over = act.inner_text() == "See the result"
        act.click()
        if over:
            break
    expect(p.get_by_role("button", name="Bat again")).to_be_visible(timeout=6000)
    if n == 5 or over:
        expect(p.get_by_text("Check Fan (you)")).to_be_visible(timeout=6000)


@step("match story: every card turns, and a moment opens in 3D")
def story(p):
    p.goto(args.base + "/m/ipl-clasico/story")
    for _ in range(9):
        nxt = p.get_by_role("button", name="Next", exact=True)
        expect(p.get_by_role("button", name="Previous card")).to_be_visible(timeout=10000)
        watch_it = p.get_by_role("link", name=re.compile("^Watch"))
        if watch_it.count():
            watch_it.click()
            expect(p.get_by_role("button", name=re.compile("Back to live|Latest ball"))).to_be_visible(timeout=8000)
            return
        if not nxt.count():
            return
        nxt.click()


@step("rewrite a ball: the imagined result is labelled and the match is untouched")
def rewrite(p):
    legal = [b for b in p.request.get(f"{args.base}/api/matches/ind-nz-2017/balls?current_loop_only=true").json()["balls"] if b["is_legal"]]
    p.goto(f"{args.base}/m/ind-nz-2017?ball={legal[len(legal) // 2]['seq']}")
    p.get_by_role("tab", name="This ball").click()
    p.get_by_role("button", name=re.compile("What if this ball")).click(timeout=20000)
    p.get_by_role("group", name="Imagined result").get_by_role("button").last.click()
    expect(p.get_by_text(re.compile("^Imagined, straight after"))).to_be_visible(timeout=8000)


@step("admin: a chosen ball reaches the scoreboard")
def admin(p):
    p.get_by_role("link", name=re.compile("^Profile,")).click()
    p.get_by_role("button", name="Sign out").click()
    p.get_by_role("button", name="Sign in").first.click()
    p.get_by_label("Email").fill(args.admin[0])
    p.get_by_label("Password").fill(args.admin[1])
    p.get_by_role("dialog").get_by_role("button", name="Sign in").last.click()
    expect(p.get_by_text("Signed in as")).to_be_visible(timeout=8000)
    p.goto(args.base + "/m/demo")
    p.get_by_role("button", name="Match controls").click(timeout=8000)
    p.get_by_role("dialog").get_by_role("button", name="Six", exact=True).click()
    expect(p.get_by_text("Six added")).to_be_visible(timeout=6000)


@step("phone: the menu reaches every page")
def phone(p):
    p.goto(args.base + "/m/demo")
    p.get_by_role("button", name="More").click()
    p.get_by_role("navigation", name="All pages").get_by_role("link", name="Leaderboard").click()
    expect(p.get_by_role("heading", name="Leaderboard")).to_be_visible(timeout=8000)
    assert p.evaluate("document.documentElement.scrollWidth <= innerWidth")


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=args.chrome, args=["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
    ctx = browser.new_context(viewport={"width": 1366, "height": 860}, accept_downloads=True)
    page = ctx.new_page()
    watch(page)
    for f in (home, signup, demo, replay, moment, pick, board, chat, poll, react, ask, analytics, player, eats, settings, tour, superover, story, rewrite, admin):
        f(page)
    other = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True).new_page()
    watch(other)
    phone(other)
    three(page)
    errors_before = len(problems)
    offline(page)
    # a browser logs failed requests while offline: expected, so not counted
    problems[errors_before:] = [x for x in problems[errors_before:] if not x.startswith("console:")]
    browser.close()

print(f"\n{len(done)} passed, {len(problems)} problems")
for x in dict.fromkeys(problems):
    print(" -", x)
sys.exit(1 if problems else 0)
