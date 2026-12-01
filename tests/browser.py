import csv
import json
from pathlib import Path
import unittest

from playwright.sync_api import expect, sync_playwright
from local import serve


class DispatchBrowser(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.playwright = sync_playwright().start()
        cls.addClassCleanup(cls.playwright.stop)
        cls.browser = cls.playwright.chromium.launch(channel="chrome", headless=True)
        cls.addClassCleanup(cls.browser.close)
        cls.server = serve()
        cls.url = cls.server.__enter__()
        cls.addClassCleanup(cls.server.__exit__, None, None, None)

    def open(self, width=1360, height=900):
        context = self.browser.new_context(viewport={"width": width, "height": height})
        self.addCleanup(context.close)
        page = context.new_page()
        errors = []
        external = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on("request", lambda request: external.append(request.url)
                if not request.url.startswith((self.url, "blob:")) else None)

        def check_tracking():
            self.assertEqual(errors, [])
            self.assertEqual(external, [])

        self.addCleanup(check_tracking)
        self.assertEqual(page.goto(self.url).status, 200)
        expect(page.get_by_role("heading", name="Get surplus to the shelf.")).to_be_visible()
        return page

    def check_outcome(self, page, *expected):
        expect(page.locator("#metrics strong")).to_have_text([str(x) for x in expected])

    def test_full_dispatch_flow(self):
        page = self.open()
        self.check_outcome(page, 26, 18, 2)
        expect(page.get_by_role("row").filter(has_text="Harbor Grocer")
               .filter(has_text="Park Pantry")).to_have_count(1)
        page.get_by_role("button", name="Pantries", exact=True).click()
        close = page.get_by_label("West Pantry closes at")
        close.fill("12:40")
        close.press("Tab")
        self.check_outcome(page, 20, 18, 8)
        expect(page.locator("#coverage")).to_contain_text("0 / 8")
        page.get_by_role("button", name="Routes", exact=True).click()
        expect(page.get_by_text("Arrives 12:43, after 12:40 close")).to_be_visible()
        page.get_by_role("button", name="Reset example").click()
        self.check_outcome(page, 26, 18, 2)
        with page.expect_download() as info:
            page.get_by_role("button", name="Download CSV").click()
        self.assertEqual(info.value.suggested_filename, "pantry-relay-dispatch.csv")
        with Path(info.value.path()).open(newline="") as file:
            rows = list(csv.DictReader(file))
        self.assertEqual(sum(int(row["Crates"]) for row in rows), 26)
        self.assertEqual(len(rows), 4)
        self.assertTrue(all(row["Est. arrival"] <= row["Pantry closes"] for row in rows))

    def test_invalid_input_blocks_export_and_valid_input_recovers(self):
        page = self.open()
        crates = page.get_by_label("Harbor Grocer crates available")
        crates.fill("501")
        crates.press("Tab")
        expect(page.get_by_role("button", name="Download CSV")).to_be_disabled()
        self.check_outcome(page, 26, 18, 2)
        crates.fill("0")
        crates.press("Tab")
        self.check_outcome(page, 14, 14, 14)
        expect(page.get_by_role("button", name="Download CSV")).to_be_enabled()

    def test_route_pause_and_reset(self):
        page = self.open()
        page.get_by_role("button", name="Routes", exact=True).click()
        toggle = page.get_by_label("Enable Riverside Co-op to West Pantry")
        toggle.uncheck()
        expect(page.get_by_text("Paused", exact=True)).to_be_visible()
        self.check_outcome(page, 20, 18, 8)
        toggle.check()
        self.check_outcome(page, 26, 18, 2)

    def test_json_round_trip_and_bad_import(self):
        page = self.open()
        with page.expect_download() as info:
            page.get_by_role("button", name="Save JSON").click()
        payload = json.loads(Path(info.value.path()).read_text())
        payload["name"] = "Test pantry dispatch"
        payload["routes"] = []
        with page.expect_file_chooser() as chooser:
            page.get_by_role("button", name="Import scenario").click()
        chooser.value.set_files({"name": "custom.json", "mimeType": "application/json",
                                 "buffer": json.dumps(payload).encode()})
        expect(page.get_by_text("Loaded Test pantry dispatch.")).to_be_visible()
        self.check_outcome(page, 0, 0, 28)
        expect(page.get_by_text("No feasible transfers.", exact=False)).to_be_visible()
        expect(page.get_by_role("button", name="Download CSV")).to_be_disabled()
        page.locator("#file").set_input_files({"name": "bad.json", "mimeType": "application/json",
                                               "buffer": b'{"name":"bad"}'})
        expect(page.get_by_text("Could not import.", exact=False)).to_be_visible()
        self.check_outcome(page, 0, 0, 28)

    def test_mobile_layout_and_keyboard_entry(self):
        page = self.open(375, 812)
        self.assertTrue(page.evaluate("document.documentElement.scrollWidth <= innerWidth"))
        page.keyboard.press("Tab")
        expect(page.get_by_text("Skip to planner")).to_be_focused()
        page.get_by_label("Harbor Grocer crates available").fill("10")
        page.get_by_label("Harbor Grocer crates available").press("Tab")
        self.check_outcome(page, 24, 16, 4)
        self.assertTrue(page.evaluate("document.documentElement.scrollWidth <= innerWidth"))


if __name__ == "__main__":
    unittest.main(verbosity=2)
