#!/usr/bin/env python3
"""Import parent-level QC references without changing the immutable catalogue.

Only the exact Weidian/Oopbuy buying identity is a join key. Workbook names,
legacy P-numbers, Styles, prices and image filename IDs are never join keys.
QC Count is diagnostic only; original URL strings and audit labels are retained.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import sys
import tempfile
from urllib.parse import parse_qs, unquote, urlsplit

import openpyxl

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / ".vitepress/theme/data"
DEFAULT_WORKBOOK = Path("/home/ubuntu/upload/pasted_file_20wQe2_qc_products.xlsx")
DEFAULT_CATALOG = DATA / "shoes-style-preview.json"
DEFAULT_OUTPUT = DATA / "shoes-qc-source.json"
SHEET = "QC Products"
REQUIRED_COLUMNS = (
    "Product ID", "Weidian Item ID", "Weidian Source URL",
    "Primary Buy URL (Oopbuy)", "QC Link 1", "QC Link 2", "QC Link 3",
    "Extra QC Links", "QC Count", "QC Spot-check",
)
AUDITS = frozenset(("not-checked", "MATCH", "LIKELY", "MISMATCH", "DEAD"))
IMAGE_HOST = "pub-6f79687d857b4bdabb0365db0b4dcddf.r2.dev"
MAX_IMAGES = 24
BAD_TEXT = re.compile(r"[\s\x00-\x1f\x7f\\]")
BAD_ENCODED = re.compile(r"%(?:0[0-9a-f]|1[0-9a-f]|7f|5c)", re.I)


def checked_url(value, host):
    if not isinstance(value, str) or not value or BAD_TEXT.search(value) or BAD_ENCODED.search(value):
        raise ValueError("Unsafe URL: expected an exact HTTPS URL without whitespace or controls")
    # Check the original authority as parsers normalize explicit default ports.
    if not value.startswith(f"https://{host}/"):
        raise ValueError(f"Unsafe URL: expected HTTPS on {host}, without credentials or ports")
    url = urlsplit(value)
    if url.scheme != "https" or url.netloc != host or url.fragment or "#" in value:
        raise ValueError("Unsafe URL: credentials, ports and fragments are forbidden")
    decoded = unquote(url.path)
    if BAD_TEXT.search(decoded) or any(part in (".", "..") for part in decoded.split("/")):
        raise ValueError("Unsafe URL path")
    return url


def buying_identity(weidian_id, source_url, primary_url):
    if isinstance(weidian_id, int) and not isinstance(weidian_id, bool):
        weidian_id = str(weidian_id)
    if not isinstance(weidian_id, str) or not re.fullmatch(r"[1-9][0-9]*", weidian_id):
        raise ValueError("Invalid Weidian Item ID")
    source = checked_url(source_url, "weidian.com")
    ids = parse_qs(source.query, keep_blank_values=True).get("itemID", [])
    if source.path != "/item.html" or ids != [weidian_id]:
        raise ValueError("Weidian Item ID disagrees with parsed source URL itemID")
    primary = checked_url(primary_url, "oopbuy.com")
    if primary.path != f"/product/weidian/{weidian_id}":
        raise ValueError("Weidian Item ID disagrees with parsed Oopbuy product ID")
    return weidian_id


def checked_image(value):
    url = checked_url(value, IMAGE_HOST)
    if not url.path.startswith("/qc_image/") or not re.search(r"\.(?:jpe?g|png|webp)$", url.path, re.I):
        raise ValueError("Unsafe QC image: expected a /qc_image/ jpg, jpeg, png or webp URL")
    for key, values in parse_qs(url.query, keep_blank_values=True).items():
        if key.lower() in ("redirect", "redirect_url", "redirecturi", "url", "target", "destination") or any(re.search(r"(?:https?:)?//", v, re.I) for v in values):
            raise ValueError("Unsafe QC image redirect URL")
    return value  # Do not use parser serialization: preserve exact supplied strings.


def image_values(row):
    values = []
    for name in ("QC Link 1", "QC Link 2", "QC Link 3"):
        value = row[name]
        if value is not None and value != "":
            values.append(checked_image(value))
    extra = row["Extra QC Links"]
    if extra is not None and extra != "":
        if not isinstance(extra, str):
            raise ValueError("Extra QC Links must contain URL strings")
        # Semicolon/comma/pipe separators and whitespace/newlines are permitted.
        # Never read a cell's hidden hyperlink target in place of its value.
        tokens = re.findall(r"[^\s;,|]+", extra)
        for token in tokens:
            values.append(checked_image(token))
    values = list(dict.fromkeys(values))
    if len(values) > MAX_IMAGES:
        raise ValueError(f"QC images exceed the {MAX_IMAGES}-reference safety bound")
    return values


def warn(message):
    print(f"Warning: {message}", file=sys.stderr)


def load_catalog(path):
    dataset = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(dataset, dict) or not isinstance(dataset.get("products"), list):
        raise ValueError("Catalogue requires a products array")
    products = {}
    for product in dataset["products"]:
        if not isinstance(product, dict):
            raise ValueError("Malformed catalogue parent")
        item_id = buying_identity(product.get("weidianId"), product.get("sourceUrl"), product.get("primaryUrl"))
        product_id = f"wd_{item_id}"
        if product.get("productId", product.get("id")) != product_id or ("id" in product and product["id"] != product_id):
            raise ValueError("Catalogue parent ID disagrees with buying identity")
        if item_id in products:
            raise ValueError("Duplicate catalogue parent identity")
        products[item_id] = product
    return products


def import_workbook(workbook_path, catalog_path):
    products = load_catalog(catalog_path)
    digest = hashlib.sha256(workbook_path.read_bytes()).hexdigest()
    workbook = openpyxl.load_workbook(workbook_path, read_only=True, data_only=True)
    try:
        if SHEET not in workbook.sheetnames:
            raise ValueError(f"Missing exact worksheet: {SHEET}")
        rows = workbook[SHEET].iter_rows(values_only=True)
        headers = next(rows, ())
        missing = [name for name in REQUIRED_COLUMNS if headers.count(name) != 1]
        if missing:
            raise ValueError("Missing or duplicate exact workbook columns: " + ", ".join(missing))
        indices = {name: headers.index(name) for name in REQUIRED_COLUMNS}
        seen = {}
        matches = {}
        for row_number, cells in enumerate(rows, 2):
            if all(value is None or value == "" for value in cells):
                continue
            row = {name: cells[index] if index < len(cells) else None for name, index in indices.items()}
            try:
                item_id = buying_identity(row["Weidian Item ID"], row["Weidian Source URL"], row["Primary Buy URL (Oopbuy)"])
                audit = row["QC Spot-check"]
                if audit not in AUDITS:
                    raise ValueError("Invalid QC Spot-check audit label")
                images = image_values(row)
                legacy_id = row["Product ID"]
                if not isinstance(legacy_id, str) or not legacy_id:
                    raise ValueError("Product ID must be a nonempty legacy provenance string")
                count = row["QC Count"]
                if isinstance(count, bool) or not isinstance(count, (int, float)) or count != len(images):
                    warn(f"row {row_number}: QC Count {count!r} differs from {len(images)} unique supplied links; using actual links")
                record = {
                    "productId": f"wd_{item_id}", "weidianId": item_id,
                    "sourceUrl": row["Weidian Source URL"], "primaryUrl": row["Primary Buy URL (Oopbuy)"],
                    "sourceRow": row_number, "legacyProductId": legacy_id,
                    "images": images, "sourceAudit": audit,
                }
                comparable = {k: v for k, v in record.items() if k != "sourceRow"}
                if item_id in seen:
                    if seen[item_id] != comparable:
                        raise ValueError(f"Conflicting duplicate Weidian Item ID {item_id}")
                    warn(f"row {row_number}: identical duplicate identity {item_id}; retaining first source row")
                    continue
                seen[item_id] = comparable
                if item_id in products:
                    parent = products[item_id]
                    if parent["sourceUrl"] != record["sourceUrl"] or parent["primaryUrl"] != record["primaryUrl"]:
                        raise ValueError("Workbook links do not exactly equal the catalogue parent links")
                    matches[item_id] = record
            except (ValueError, TypeError) as error:
                raise ValueError(f"Row {row_number}: {error}") from error
        missing = [item_id for item_id in products if item_id not in matches]
        if missing:
            raise ValueError("Missing exact QC mapping for catalogue parent(s): " + ", ".join(missing))
        return {
            "schemaVersion": 1,
            "provenance": {"fileName": workbook_path.name, "sha256": digest, "sheet": SHEET},
            "records": [matches[item_id] for item_id in products],
        }
    finally:
        workbook.close()


def validate_output(output, workbook, catalog):
    protected = {
        workbook.resolve(), catalog.resolve(), DEFAULT_WORKBOOK.resolve(), DEFAULT_CATALOG.resolve(),
        (DATA / "shoes-release-state.json").resolve(), (DATA / "shoes-release-snapshot.json").resolve(),
    }
    if output.resolve() in protected or output.suffix.lower() != ".json":
        raise ValueError("Output must be a separate JSON sidecar, never a workbook, catalogue or release file")
    if output.is_symlink():
        raise ValueError("Output sidecar must not be a symlink")
    if output.exists() and any(os.path.samefile(output, path) for path in protected if path.exists()):
        raise ValueError("Output aliases a protected original file")


def atomic_write(path, data):
    # Existing output is replaced only after all validation and serialization.
    content = json.dumps(data, ensure_ascii=False, indent=2) + "\n"
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent, prefix=f".{path.name}.", suffix=".tmp", delete=False) as handle:
            temporary = Path(handle.name)
            handle.write(content)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temporary, path)
    finally:
        if temporary is not None and temporary.exists():
            temporary.unlink()


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("workbook", nargs="?", type=Path, default=DEFAULT_WORKBOOK)
    parser.add_argument("--catalog", type=Path, default=DEFAULT_CATALOG)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    args = parser.parse_args(argv)
    try:
        validate_output(args.output, args.workbook, args.catalog)
        sidecar = import_workbook(args.workbook, args.catalog)
        atomic_write(args.output, sidecar)
        print(json.dumps({"output": str(args.output), "recordCount": len(sidecar["records"]), "referenceCount": sum(len(record["images"]) for record in sidecar["records"]), "sha256": sidecar["provenance"]["sha256"]}))
        return 0
    except Exception as error:
        print(json.dumps({"error": str(error)}), file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
