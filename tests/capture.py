"""Capture a timed walkthrough of the actual local browser and two submission stills."""
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright

from local import ROOT, serve


MEDIA = ROOT / "media"
DURATION = 135
VIEW = {"width": 1440, "height": 960}

CAPTION = """
() => {
  const caption = document.createElement('div');
  caption.id = 'demo-caption';
  Object.assign(caption.style, {
    position: 'fixed', bottom: '19px', left: '50%', transform: 'translateX(-50%)',
    width: 'min(1050px, 92%)', background: '#142b23', color: 'white', borderRadius: '12px',
    padding: '14px 32px', font: '600 24px/1.35 system-ui', textAlign: 'center',
    pointerEvents: 'none', zIndex: '5', boxShadow: '0 4px 24px #142b2338'
  });
  const pointer = document.createElement('div');
  Object.assign(pointer.style, {
    position: 'fixed', top: '0', left: '0', width: '18px', height: '18px',
    border: '3px solid #254333', background: '#f1c547', borderRadius: '50%',
    pointerEvents: 'none', zIndex: '6', opacity: '0'
  });
  addEventListener('mousemove', event => {
    pointer.style.transform = 'translate(' + (event.clientX - 9) + 'px,' + (event.clientY - 9) + 'px)';
    pointer.style.opacity = '1';
  });
  const layout = document.createElement('style');
  layout.textContent = `
    body { padding-bottom: 125px; }
    .masthead { min-height: 61px; }
    .intro { padding-block: 24px 18px; }
    .section-head { padding-block: .75rem; }
    .edit-row { padding-block: .65rem; }
    th, td { padding-block: .4rem; }
    .results { gap: .65rem; }
  `;
  document.head.append(layout);
  document.body.append(caption, pointer);
}
"""


class Timeline:
    def __init__(self, page, directory):
        self.page = page
        self.directory = Path(directory)
        self.entries = []

    def show(self, text, seconds):
        self.page.locator("#demo-caption").evaluate(
            "(node, text) => node.textContent = text", text
        )
        frame = f"frame-{len(self.entries):02d}.png"
        self.page.screenshot(path=self.directory / frame)
        self.entries.append((frame, seconds))

    def write(self):
        total = sum(seconds for _, seconds in self.entries)
        assert total == DURATION, f"Expected {DURATION} seconds, got {total}"
        script = self.directory / "timeline.ffconcat"
        commands = ["ffconcat version 1.0"]
        for frame, seconds in self.entries:
            commands.extend([f"file '{frame}'", f"duration {seconds}"])
        commands.append(f"file '{self.entries[-1][0]}'")
        script.write_text("\n".join(commands) + "\n")
        return script


def point(page, locator, click=False):
    box = locator.bounding_box()
    page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2, steps=16)
    if click:
        locator.click()


def change_cutoff(page):
    page.get_by_role("button", name="Pantries", exact=True).click()
    close = page.get_by_label("West Pantry closes at")
    close.fill("12:40")
    close.press("Tab")
    expect(page.locator("#metrics strong")).to_have_text(["20", "18", "8"])


def capture(browser, url, tmp):
    stills = browser.new_page(viewport=VIEW)
    stills.goto(url)
    expect(stills.locator("#metrics strong")).to_have_text(["26", "18", "2"])
    stills.screenshot(path=MEDIA / "01-dispatch-plan.png")
    change_cutoff(stills)
    stills.screenshot(path=MEDIA / "02-window-constraint.png")
    stills.close()

    context = browser.new_context(viewport=VIEW)
    page = context.new_page()
    page.goto(url)
    expect(page.locator("#metrics strong")).to_have_text(["26", "18", "2"])
    page.evaluate(CAPTION)
    timeline = Timeline(page, tmp)
    timeline.show("Pantry Relay turns available crates and receiving windows into a dispatch plan.", 11)
    timeline.show("This synthetic Saturday has three donors, 26 crates, and three pantries requesting 28.", 11)
    point(page, page.get_by_text("Nearest first", exact=True))
    timeline.show("Sending each donor to the closest reachable pantry first moves 18 crates.", 10)
    point(page, page.get_by_text("Planner moves 8 more", exact=True))
    timeline.show("The planner assigns all 26 by keeping North Pantry space open for Market Hall.", 13)
    point(page, page.get_by_role("button", name="Pantries", exact=True), click=True)
    close = page.get_by_label("West Pantry closes at")
    point(page, close)
    timeline.show("Now West Pantry tells us it needs to close earlier. Change its cutoff to 12:40.", 11)
    close.fill("12:40")
    timeline.show("Set West Pantry’s cutoff to 12:40, then leave the field to commit.", 5)
    close.press("Tab")
    expect(page.locator("#metrics strong")).to_have_text(["20", "18", "8"])
    timeline.show("The plan updates immediately. Six crates lose their destination and unmet demand rises to eight.", 13)
    point(page, page.get_by_role("button", name="Routes", exact=True), click=True)
    reason = page.get_by_text("Arrives 12:43, after 12:40 close", exact=True)
    reason.evaluate("(node) => node.scrollIntoView({block: 'center'})")
    point(page, reason)
    timeline.show("The route stays visible with the reason it was excluded: arrival is three minutes after close.", 13)
    page.evaluate("window.scrollTo(0, 0)")
    point(page, page.get_by_role("button", name="Reset example"), click=True)
    expect(page.locator("#metrics strong")).to_have_text(["26", "18", "2"])
    point(page, page.get_by_role("button", name="Download CSV"))
    timeline.show("With the original windows restored, download the four planned handoffs as CSV.", 12)
    with page.expect_download() as transfer:
        page.get_by_role("button", name="Download CSV").click()
    assert transfer.value.suggested_filename == "pantry-relay-dispatch.csv"
    timeline.show("The manifest includes crate counts, pickup readiness, estimated arrivals, and each pantry's cutoff.", 11)
    timeline.show("The planner runs locally. Confirm volunteer capacity and timing before using a dispatch plan.", 25)
    path = timeline.write()
    context.close()
    return path


def main():
    MEDIA.mkdir(exist_ok=True)
    with TemporaryDirectory(dir=MEDIA) as tmp, serve() as url, sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="chrome", headless=True)
        try:
            raw = capture(browser, url, tmp)
            subprocess.run(
                ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-f", "concat",
                 "-safe", "0", "-i", str(raw), "-vf", "fps=30",
                 "-t", str(DURATION), "-c:v", "libx264", "-preset", "medium", "-crf", "18",
                 "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-an",
                 str(MEDIA / "pantry-relay-demo.mp4")], check=True
            )
        finally:
            browser.close()
    print("Captured two PNG screenshots and a 135-second browser walkthrough with embedded captions.")


if __name__ == "__main__":
    main()
