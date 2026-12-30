#!/usr/bin/env python3
"""Isolated importer regression tests; never write original source/release files."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

import openpyxl

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts/import_shoe_qc.py"
DATA = ROOT / ".vitepress/theme/data"
WORKBOOK = Path("/home/ubuntu/upload/pasted_file_20wQe2_qc_products.xlsx")
HOST = "https://pub-6f79687d857b4bdabb0365db0b4dcddf.r2.dev"
HEADERS = ["Product ID", "Weidian Item ID", "Weidian Source URL", "Primary Buy URL (Oopbuy)", "QC Link 1", "QC Link 2", "QC Link 3", "Extra QC Links", "QC Count", "QC Spot-check", "Name", "Styles", "Price CNY from"]
URLS = [f"{HOST}/qc_image/20250418/01_01/weidian_9999999999_{index}.jpg" for index in range(3)]


def parent(item_id="1234567890"):
    return {"productId": f"wd_{item_id}", "weidianId": item_id,
            "sourceUrl": f"https://weidian.com/item.html?itemID={item_id}",
            "primaryUrl": f"https://oopbuy.com/product/weidian/{item_id}?inviteCode=KEEP"}


def row(item_id="1234567890"):
    product = parent(item_id)
    return dict(zip(HEADERS, ["P9999", item_id, product["sourceUrl"], product["primaryUrl"], *URLS, None, 3, "not-checked", "Wrong name intentionally", 0, -100]))


class ImportTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.originals = {path: path.read_bytes() for path in [WORKBOOK, DATA / "shoes-style-preview.json", DATA / "shoes-release-state.json", DATA / "shoes-release-snapshot.json"]}

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="shoe-qc-import-test-")
        self.addCleanup(self.temp.cleanup)
        self.directory = Path(self.temp.name)
        self.workbook = self.directory / "fixture.xlsx"
        self.catalog = self.directory / "catalog.json"
        self.output = self.directory / "qc.json"
        self.dataset = {"products": [parent()], "cards": [{"productId": "wd_1234567890", "qc": None, "price": {"amount_from": 42.25}}]}
        self.catalog.write_text(json.dumps(self.dataset) + "\n", encoding="utf-8")
        self.output.write_bytes(b"existing output sentinel\n")

    def save(self, rows=None, headers=None, sheet="QC Products", hyperlink=None):
        workbook = openpyxl.Workbook()
        worksheet = workbook.active
        worksheet.title = sheet
        headers = HEADERS if headers is None else headers
        worksheet.append(headers)
        for record in [row()] if rows is None else rows:
            worksheet.append([record.get(name) for name in headers])
        if hyperlink:
            worksheet.cell(2, HEADERS.index("QC Link 1") + 1).hyperlink = hyperlink
        workbook.save(self.workbook)
        workbook.close()

    def run_import(self, extra=None, expected=0):
        before = {self.workbook: self.workbook.read_bytes(), self.catalog: self.catalog.read_bytes()}
        old_output = self.output.read_bytes()
        result = subprocess.run([sys.executable, str(SCRIPT), str(self.workbook), "--catalog", str(self.catalog), "--output", str(self.output), *(extra or [])], cwd=ROOT, text=True, capture_output=True)
        self.assertEqual(result.returncode, expected, result.stdout + result.stderr)
        for path, contents in before.items():
            self.assertEqual(path.read_bytes(), contents)
        if expected:
            self.assertEqual(self.output.read_bytes(), old_output)
            self.assertIn('"error"', result.stderr)
            self.assertEqual(list(self.directory.glob(".qc.json.*.tmp")), [])
        return result

    def test_valid_exact_identity_no_filename_name_legacy_style_price_join(self):
        self.save([row(), row("2345678901")], hyperlink="https://evil.example/hidden.jpg")
        result = self.run_import()
        sidecar = json.loads(self.output.read_text())
        self.assertEqual(set(sidecar), {"schemaVersion", "provenance", "records"})
        self.assertEqual(sidecar["schemaVersion"], 1)
        self.assertEqual(sidecar["provenance"], {"fileName": "fixture.xlsx", "sha256": hashlib.sha256(self.workbook.read_bytes()).hexdigest(), "sheet": "QC Products"})
        self.assertEqual(len(sidecar["records"]), 1)
        record = sidecar["records"][0]
        self.assertEqual(record, {**parent(), "sourceRow": 2, "legacyProductId": "P9999", "images": URLS, "sourceAudit": "not-checked"})
        self.assertEqual(json.loads(result.stdout)["referenceCount"], 3)
        self.assertTrue(self.output.read_bytes().endswith(b"\n"))

    def test_exact_url_values_dedup_order_extra_delimiters_and_count_diagnostic(self):
        record = row()
        fourth = f"{HOST}/qc_image/different_filename.webp?token=AbC%2B123"
        record.update({"QC Link 2": URLS[0], "QC Link 3": URLS[1], "Extra QC Links": f"{URLS[1]}\n{fourth}; {URLS[2]} | {fourth}", "QC Count": 99})
        self.save([record])
        result = self.run_import()
        self.assertIn("QC Count", result.stderr)
        self.assertEqual(json.loads(self.output.read_text())["records"][0]["images"], [URLS[0], URLS[1], fourth, URLS[2]])

    def test_inconsistent_missing_fractional_count_only_warns(self):
        for count in (None, 0, 2.5, "3"):
            with self.subTest(count=count):
                record = row(); record["QC Count"] = count
                self.save([record])
                self.assertIn("Warning:", self.run_import().stderr)
                self.assertEqual(len(json.loads(self.output.read_text())["records"][0]["images"]), 3)

    def test_identity_link_mismatches_and_unsafe_buy_links_are_atomic_errors(self):
        changes = [
            {"Weidian Item ID": "2345678901"},
            {"Weidian Source URL": "https://weidian.com/item.html?itemID=2345678901"},
            {"Weidian Source URL": "https://weidian.com/item.html?itemID=1234567890&itemID=1234567890"},
            {"Primary Buy URL (Oopbuy)": "https://oopbuy.com/product/weidian/2345678901?inviteCode=KEEP"},
            {"Primary Buy URL (Oopbuy)": parent()["primaryUrl"].replace("KEEP", "DIFFERENT")},
            {"Weidian Source URL": parent()["sourceUrl"] + "&extra=1"},
            {"Weidian Source URL": parent()["sourceUrl"].replace("https:", "http:")},
            {"Primary Buy URL (Oopbuy)": parent()["primaryUrl"].replace("oopbuy.com/", "user:pass@oopbuy.com/")},
            {"Weidian Source URL": parent()["sourceUrl"].replace("weidian.com/", "weidian.com:443/")},
            {"Primary Buy URL (Oopbuy)": parent()["primaryUrl"] + "#fragment"},
        ]
        for change in changes:
            with self.subTest(change=change):
                record = row(); record.update(change)
                self.save([record]); self.run_import(expected=1)

    def test_identical_duplicate_keeps_first_row_without_merge(self):
        self.save([row(), row()])
        result = self.run_import()
        self.assertIn("identical duplicate", result.stderr)
        self.assertEqual(json.loads(self.output.read_text())["records"][0]["sourceRow"], 2)

    def test_conflicting_duplicate_images_audit_and_legacy_provenance_fail(self):
        for change in ({"QC Link 1": f"{HOST}/qc_image/other.png"}, {"QC Spot-check": "DEAD"}, {"Product ID": "P0001"}):
            with self.subTest(change=change):
                other = row(); other.update(change)
                self.save([row(), other])
                self.assertIn("Conflicting duplicate", self.run_import(expected=1).stderr)

    def test_unsafe_image_urls_not_silently_dropped(self):
        unsafe = ["http://" + URLS[0][8:], "//" + URLS[0][8:], URLS[0].replace(".r2.dev/", ".r2.dev.evil.example/"),
                  URLS[0].replace("https://", "https://user:pass@"), URLS[0].replace(".r2.dev/", ".r2.dev:443/"),
                  URLS[0] + "#fragment", URLS[0] + "\n", URLS[0].replace("/qc_image/", "/listing/"),
                  URLS[0].replace(".jpg", ".svg"), URLS[0].replace("/qc_image/", "/qc_image/../"),
                  URLS[0].replace("/qc_image/", "/qc_image/%2e%2e/"), URLS[0].replace("/qc_image/", "/qc_image/\\"),
                  URLS[0] + "?redirect=https://evil.example/other.jpg", URLS[0] + "%0a", "not a URL"]
        for url in unsafe:
            with self.subTest(url=url):
                record = row(); record["QC Link 1"] = url
                self.save([record]); self.run_import(expected=1)

    def test_unsafe_extra_links_fail_instead_of_regex_hiding_them(self):
        record = row(); record["Extra QC Links"] = f"{URLS[0]}\nhttp://evil.example/other.jpg"
        self.save([record]); self.run_import(expected=1)

    def test_image_bound(self):
        record = row(); record["Extra QC Links"] = "\n".join(f"{HOST}/qc_image/{i}.jpg" for i in range(24))
        self.save([record]); self.assertIn("24-reference", self.run_import(expected=1).stderr)

    def test_audit_labels_preserved_never_verified(self):
        for audit in ("not-checked", "MATCH", "LIKELY", "MISMATCH", "DEAD"):
            with self.subTest(audit=audit):
                record = row(); record["QC Spot-check"] = audit
                self.save([record]); self.run_import()
                imported = json.loads(self.output.read_text())["records"][0]
                self.assertEqual(imported["sourceAudit"], audit)
                self.assertEqual(imported["images"], URLS)
        record = row(); record["QC Spot-check"] = "verified"
        self.save([record]); self.run_import(expected=1)

    def test_missing_duplicate_wrong_exact_headers_and_wrong_sheet_fail(self):
        for headers in ([h for h in HEADERS if h != "QC Link 1"], [h.replace("QC Link 1", "QC Link1") for h in HEADERS], HEADERS + ["Weidian Item ID"]):
            with self.subTest(headers=headers):
                self.save(headers=headers); self.run_import(expected=1)
        self.save(sheet="QC Products "); self.run_import(expected=1)

    def test_missing_parent_mapping_not_guessed_by_legacy_or_row(self):
        self.save([row("2345678901")]); self.assertIn("Missing exact QC mapping", self.run_import(expected=1).stderr)

    def test_invalid_and_duplicate_catalogue_identity_fail(self):
        for products in ([{**parent(), "productId": "wd_2345678901"}], [parent(), parent()], [{**parent(), "id": "wd_2345678901"}]):
            self.catalog.write_text(json.dumps({"products": products}))
            self.save(); self.run_import(expected=1)

    def test_protected_original_output_paths_and_symlinks_fail(self):
        self.save()
        for output in (self.workbook, self.catalog, WORKBOOK, DATA / "shoes-style-preview.json", DATA / "shoes-release-state.json", DATA / "shoes-release-snapshot.json"):
            with self.subTest(output=output):
                self.run_import(["--output", str(output)], expected=1)
        alias = self.directory / "alias.json"; alias.symlink_to(self.catalog)
        self.run_import(["--output", str(alias)], expected=1)

    def test_deterministic_repeated_import(self):
        self.save(); self.run_import(); first = self.output.read_bytes()
        self.run_import(); self.assertEqual(self.output.read_bytes(), first)

    def test_real_attachment_default_import_exact_39_117_and_audits(self):
        result = subprocess.run([sys.executable, str(SCRIPT), "--output", str(self.output)], cwd=self.directory, text=True, capture_output=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        sidecar = json.loads(self.output.read_text())
        self.assertEqual(len(sidecar["records"]), 39)
        self.assertEqual(sum(len(record["images"]) for record in sidecar["records"]), 117)
        from collections import Counter
        self.assertEqual(Counter(record["sourceAudit"] for record in sidecar["records"]), {"not-checked": 34, "MATCH": 3, "MISMATCH": 1, "DEAD": 1})
        self.assertEqual(sidecar["provenance"]["sha256"], hashlib.sha256(WORKBOOK.read_bytes()).hexdigest())
        self.assertEqual(self.output.read_bytes(), (DATA / "shoes-qc-source.json").read_bytes())

    def test_source_workbook_and_canonical_release_bytes_are_unchanged(self):
        for path, contents in self.originals.items():
            self.assertEqual(path.read_bytes(), contents, str(path))


if __name__ == "__main__":
    unittest.main(verbosity=2)
