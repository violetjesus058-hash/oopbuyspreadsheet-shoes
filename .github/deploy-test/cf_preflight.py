#!/usr/bin/env python3
"""Read-only preflight for the footwear deployment upload test.

Confirms the saved Cloudflare credentials, the exact Pages project and the
GitHub link before any upload, records the current production deployment so
the post-upload step can prove production was not touched, and reports which
daily-release pieces are present. No assets are uploaded here.
"""
import json
import os
import re
import sys
import urllib.error
import urllib.request
from pathlib import Path


class CheckFailure(Exception):
    pass


class NoRedirects(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


opener = urllib.request.build_opener(NoRedirects())
API = "https://api.cloudflare.com/client/v4"


def api_get(path, label):
    request = urllib.request.Request(
        API + path,
        headers={
            "Authorization": "Bearer " + os.environ["CLOUDFLARE_API_TOKEN"].strip(),
            "Accept": "application/json",
            "User-Agent": "shoes-deploy-upload-test/1",
        },
        method="GET",
    )
    try:
        with opener.open(request, timeout=30) as response:
            status = response.status
            payload = json.loads(response.read(4194304))
    except urllib.error.HTTPError as error:
        codes = []
        try:
            body = json.loads(error.read(65536))
            codes = [item.get("code") for item in body.get("errors", [])]
        except (ValueError, TypeError, AttributeError):
            pass
        raise CheckFailure(f"{label}: HTTP {error.code}; Cloudflare error codes {codes}") from None
    except (urllib.error.URLError, TimeoutError, OSError):
        raise CheckFailure(f"{label}: network connection failed") from None
    except (ValueError, TypeError):
        raise CheckFailure(f"{label}: invalid JSON response") from None
    if status != 200 or not isinstance(payload, dict) or payload.get("success") is not True:
        raise CheckFailure(f"{label}: API did not confirm success")
    return payload.get("result")


def main():
    project = os.environ["PAGES_PROJECT"].strip()
    expected_repo = "violetjesus058-hash/oopbuyspreadsheet-shoes"
    state_path = Path(os.environ["STATE_PATH"])
    result = {"status": "running", "readOnly": True, "deploymentAttempted": False}

    daily_workflow_files = [
        ".github/workflows/shoes-daily-release.yml",
        "scripts/shoe-release.mjs",
        ".vitepress/theme/data/shoes-release-state.json",
        ".vitepress/theme/data/shoes-release-snapshot.json",
    ]
    result["dailyRelease"] = {
        "filesPresent": {name: Path(name).is_file() for name in daily_workflow_files},
        "variableEnabledSet": os.environ.get("DAILY_ENABLED_SET", "") == "true",
        "variableEnabledIsTrue": os.environ.get("DAILY_ENABLED_TRUE", "") == "true",
        "pagesProjectVariableSet": os.environ.get("PAGES_PROJECT_VAR_SET", "") == "true",
    }

    try:
        account = os.environ.get("CLOUDFLARE_ACCOUNT_ID", "").strip()
        token = os.environ.get("CLOUDFLARE_API_TOKEN", "").strip()
        missing = [
            name
            for name, value in [("CLOUDFLARE_ACCOUNT_ID", account), ("CLOUDFLARE_API_TOKEN", token)]
            if not value
        ]
        if missing:
            raise CheckFailure("Missing GitHub Actions Secret(s): " + ", ".join(missing))
        if not re.fullmatch(r"[0-9a-fA-F]{32}", account):
            raise CheckFailure("CLOUDFLARE_ACCOUNT_ID is not a 32-character Account ID")
        if not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,57}", project):
            raise CheckFailure("PAGES_PROJECT must be a Pages project name, not a URL")

        verify_path = f"/accounts/{account}/tokens/verify" if token.startswith("cfat_") else "/user/tokens/verify"
        verification = api_get(verify_path, "Token verification")
        if not isinstance(verification, dict) or verification.get("status") != "active":
            raise CheckFailure("Cloudflare token is not active")
        result["tokenStatus"] = "active"

        details = api_get(f"/accounts/{account}/pages/projects/{project}", "Pages project lookup")
        if not isinstance(details, dict) or details.get("name") != project:
            raise CheckFailure("Pages response did not identify the requested project")
        source = details.get("source") or {}
        config = source.get("config") or {}
        link = f"{config.get('owner', '')}/{config.get('repo_name', '')}"
        if source and link.casefold() != expected_repo.casefold():
            raise CheckFailure("Target Pages project is linked to another repository; stop before deployment")
        result.update(
            {
                "project": project,
                "githubLink": link,
                "productionBranchIsMain": config.get("production_branch") == "main",
            }
        )

        production = api_get(
            f"/accounts/{account}/pages/projects/{project}/deployments?env=production&per_page=1",
            "Production deployment lookup",
        )
        if not isinstance(production, list):
            raise CheckFailure("Production deployment list returned an unexpected result")
        latest = production[0] if production else {}
        result["productionDeploymentBefore"] = {
            "id": latest.get("id"),
            "shortId": latest.get("short_id"),
            "createdOn": latest.get("created_on"),
            "trigger": (latest.get("deployment_trigger") or {}).get("metadata", {}).get("commit_message"),
        }
        state_path.write_text(
            json.dumps(
                {"project": project, "productionDeploymentId": latest.get("id")},
                ensure_ascii=True,
            )
            + "\n",
            encoding="utf-8",
        )
        result["status"] = "passed"
    except CheckFailure as error:
        result.update({"status": "failed", "reason": str(error)})

    encoded = json.dumps(result, ensure_ascii=True, sort_keys=True)
    print("CF_PREFLIGHT_RESULT=" + encoded)
    if result["status"] != "passed":
        sys.exit(1)


if __name__ == "__main__":
    main()
