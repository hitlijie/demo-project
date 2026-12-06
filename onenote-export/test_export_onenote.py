import json
import os
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import export_onenote as eo

TOKEN = "test-token"
PNG = b"\x89PNG\r\n\x1a\nfake"


class MockGraph(BaseHTTPRequestHandler):
    throttle_remaining = 1
    seen_auth: list[str] = []
    token_polls = 0

    def log_message(self, *args):
        pass

    def _json(self, payload, status=200):
        body = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _raw(self, body, content_type):
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        length = int(self.headers.get("Content-Length", 0))
        fields = parse_qs(self.rfile.read(length).decode())
        if self.path.endswith("/devicecode"):
            self._json(
                {"device_code": "dc", "user_code": "ABC", "verification_uri": "u",
                 "interval": 0, "expires_in": 60, "message": "go sign in"}
            )
        elif self.path.endswith("/token"):
            MockGraph.token_polls += 1
            if MockGraph.token_polls < 3:
                self._json({"error": "authorization_pending"}, 400)
            else:
                self._json({"access_token": "device-token", "echo": fields["device_code"]})

    def do_GET(self):
        MockGraph.seen_auth.append(self.headers.get("Authorization", ""))
        parsed = urlparse(self.path)
        path, query = parsed.path, parse_qs(parsed.query)
        root = "/v1.0/me/onenote"
        host = f"http://{self.headers['Host']}"

        if path == f"{root}/notebooks":
            self._json({"value": [{"id": "nb1", "displayName": "工作/笔记"}]})
        elif path == f"{root}/notebooks/nb1/sections":
            self._json({"value": [{"id": "s1", "displayName": "Alpha"}]})
        elif path == f"{root}/notebooks/nb1/sectionGroups":
            self._json({"value": [{"id": "g1", "displayName": "Group"}]})
        elif path == f"{root}/sectionGroups/g1/sections":
            self._json({"value": [{"id": "s2", "displayName": "Nested"}]})
        elif path == f"{root}/sectionGroups/g1/sectionGroups":
            self._json({"value": []})
        elif path == f"{root}/sections/s1/pages":
            skip = int(query.get("skip", ["0"])[0])
            top = int(query["top"][0])
            pages = [
                {"id": f"0-p{i}!1", "title": f"页面 {i}", "level": 0, "order": i}
                for i in range(1, 151)
            ]
            self._json({"value": pages[skip : skip + top]})
        elif path == f"{root}/sections/s2/pages":
            if "page2" in query:
                self._json({"value": [{"id": "0-n2!1", "title": "第二页"}]})
            else:
                self._json(
                    {
                        "value": [{"id": "0-n1!1", "title": "嵌套页/带斜杠"}],
                        "@odata.nextLink": f"{host}{root}/sections/s2/pages?page2=1",
                    }
                )
        elif path.endswith("/content") and "/pages/" in path:
            page_id = path.split("/pages/")[1].rsplit("/content", 1)[0]
            if page_id == "0-p1!1" and MockGraph.throttle_remaining > 0:
                MockGraph.throttle_remaining -= 1
                self.send_response(429)
                self.send_header("Retry-After", "0")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            if page_id == "0-p2!1":
                self._json({"error": "boom"}, 500)
                return
            html = (
                f"<html><body><p>{page_id}</p>"
                f'<img src="{host}{root}/resources/img1/$value" data-src-type="image/png"/>'
                f'<img src="{host}{root}/resources/img1/$value"/>'
                f'<object data="{host}{root}/resources/file1/$value" '
                f'data-attachment="报告.pdf" type="application/pdf"></object>'
                f'<img src="http://foreign.invalid/x/resources/evil/$value"/>'
                "</body></html>"
            )
            self._raw(html.encode(), "text/html")
        elif path == f"{root}/resources/img1/$value":
            self._raw(PNG, "image/png")
        elif path == f"{root}/resources/file1/$value":
            self._raw(b"%PDF-fake", "application/pdf")
        else:
            self._json({"error": "not found"}, 404)


class ExportTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), MockGraph)
        cls.base = f"http://127.0.0.1:{cls.server.server_address[1]}"
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()

    def setUp(self):
        MockGraph.throttle_remaining = 1
        MockGraph.seen_auth = []
        MockGraph.token_polls = 0
        self.tmp = tempfile.TemporaryDirectory()
        self.out = Path(self.tmp.name)
        self.sleeps = []
        self.client = eo.GraphClient(TOKEN, self.base, sleep=self.sleeps.append)

    def tearDown(self):
        self.tmp.cleanup()

    def test_inventory_counts_nested_sections_and_paginates(self):
        manifest, stats = eo.run(self.client, self.out, inventory_only=True, log=lambda _: None)
        self.assertEqual((stats.notebooks, stats.sections, stats.pages), (1, 2, 152))
        self.assertTrue((self.out / "inventory.json").exists())
        self.assertFalse((self.out / "manifest.json").exists())
        self.assertEqual(manifest["summary"]["pages"], 152)

    def test_export_writes_html_rewrites_resources_and_records_errors(self):
        manifest, stats = eo.run(
            self.client, self.out, only_section="Alpha", limit_pages=3, log=lambda _: None
        )
        self.assertEqual(stats.pages, 3)
        self.assertEqual(self.sleeps, [0.0])
        self.assertEqual(len(stats.errors), 1)
        self.assertIn("0-p2!1", stats.errors[0])

        section_dir = self.out / "工作_笔记" / "Alpha"
        htmls = sorted(section_dir.glob("*.html"))
        self.assertEqual(len(htmls), 2)

        first = htmls[0].read_text(encoding="utf-8")
        self.assertNotIn("/resources/img1/$value", first)
        self.assertIn("_files/img1.png", first)
        self.assertIn("_files/file1.pdf", first)
        self.assertIn("http://foreign.invalid/x/resources/evil/$value", first)

        files_dir = next(section_dir.glob("*_files"))
        self.assertEqual((files_dir / "img1.png").read_bytes(), PNG)
        self.assertEqual((files_dir / "file1.pdf").read_bytes(), b"%PDF-fake")
        self.assertEqual(stats.resources, 4)

        saved = json.loads((self.out / "manifest.json").read_text(encoding="utf-8"))
        self.assertEqual(saved["summary"]["pages"], 3)
        errored = [p for s in saved["notebooks"][0]["sections"] for p in s["pages"] if "error" in p]
        self.assertEqual(len(errored), 1)

    def test_token_never_sent_to_foreign_host(self):
        eo.run(self.client, self.out, only_section="Alpha", limit_pages=1, log=lambda _: None)
        self.assertTrue(all(a == f"Bearer {TOKEN}" for a in MockGraph.seen_auth))
        with self.assertRaises(eo.GraphError):
            self.client.get_bytes("http://foreign.invalid/x")

    def test_rerun_skips_existing_pages_unless_forced(self):
        eo.run(self.client, self.out, only_section="Nested", log=lambda _: None)
        _, stats = eo.run(self.client, self.out, only_section="Nested", log=lambda _: None)
        self.assertEqual((stats.pages, stats.skipped), (2, 2))
        _, forced = eo.run(self.client, self.out, only_section="Nested", force=True, log=lambda _: None)
        self.assertEqual(forced.skipped, 0)

    def test_nextlink_pagination(self):
        titles = [p["title"] for p in self.client.collection(self.client.url("sections/s2/pages"))]
        self.assertEqual(titles, ["嵌套页/带斜杠", "第二页"])

    def test_device_code_flow(self):
        messages = []
        token = eo.device_code_token(
            "client", "organizations", authority=self.base, sleep=lambda _: None, notify=messages.append
        )
        self.assertEqual(token, "device-token")
        self.assertEqual(messages, ["go sign in"])

    def test_main_requires_token(self):
        env = {k: v for k, v in os.environ.items() if k != "GRAPH_ACCESS_TOKEN"}
        old = os.environ.copy()
        os.environ.clear()
        os.environ.update(env)
        try:
            self.assertEqual(eo.main(["--out", str(self.out)]), 2)
        finally:
            os.environ.clear()
            os.environ.update(old)

    def test_safe_name(self):
        self.assertEqual(eo.safe_name('a/b:c*?"d'), "a_b_c___d")
        self.assertEqual(eo.safe_name("..."), "untitled")


if __name__ == "__main__":
    unittest.main()
