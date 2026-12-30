#!/usr/bin/env python3
"""Verify the preview deployment created by the footwear upload test.

Checks, through read-only Cloudflare APIs and public HTTP GETs:
- the uploaded deployment exists, is a preview deployment on the test branch
  and finished successfully;
- the production deployment is still the same one recorded before the upload;
- the deployment URL and the branch alias serve the freshly built page.
"""
import json
import os
import re
import sys
import time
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


def fetch_text(url, label):
    request = urllib.request.Request(url, headers={"User-Agent": "shoes-deploy-upload-test/1"}, method="GET")
    try:
        with opener.open(request, timeout=30) as response:
            return response.status, response.read(2097152).decode("utf-8", "replace")
    except urllib.error.HTTPError as error:
        raise CheckFailure(f"{label}: HTTP {error.code}") from None
    except (urllib.error.URLError, TimeoutError, OSError):
        raise CheckFailure(f"{label}: network connection failed") from None


def host_of(url):
    match = re.fullmatch(r"https?://([^/]+)/?", url.strip())
    if not match:
        raise CheckFailure("Deployment URL is not a plain https URL")
    return match.group(1).casefold()


def main():
    project = os.environ["PAGES_PROJECT"].strip()
    account = os.environ["CLOUDFLARE_ACCOUNT_ID"].strip()
    test_branch = os.environ["TEST_BRANCH"].strip()
    deployment_url = os.environ.get("DEPLOYMENT_URL", "").strip()
    alias_url = os.environ.get("ALIAS_URL", "").strip()
    run_id = os.environ.get("RUN_ID", "").strip()
    state = json.loads(Path(os.environ["STATE_PATH"]).read_text(encoding="utf-8"))

    result = {"status": "running", "project": project, "testBranch": test_branch, "runId": run_id}
    summary_path = os.environ.get("GITHUB_STEP_SUMMARY")

    try:
        if not deployment_url.startswith("https://"):
            raise CheckFailure("wrangler-action did not return a deployment URL")
        deployment_host = host_of(deployment_url)
        result["deploymentUrl"] = deployment_url
        result["aliasUrl"] = alias_url or None

        # Cloudflare can need a few seconds before the deployment appears in the list.
        deployment = None
        for attempt in range(10):
            deployments = api_get(
                f"/accounts/{account}/pages/projects/{project}/deployments?per_page=25",
                "Deployment list",
            )
            if not isinstance(deployments, list):
                raise CheckFailure("Deployment list returned an unexpected result")
            for item in deployments:
                if host_of(item.get("url", "")) == deployment_host:
                    deployment = item
                    break
            if deployment:
                break
            time.sleep(3)
        if not deployment:
            raise CheckFailure("Uploaded deployment not found in the Pages deployment list")
        if deployment.get("latest_stage", {}).get("status") != "success":
            raise CheckFailure("Uploaded deployment did not finish successfully")

        trigger = deployment.get("deployment_trigger") or {}
        metadata = trigger.get("metadata") or {}
        result["deployment"] = {
            "id": deployment.get("id"),
            "shortId": deployment.get("short_id"),
            "environment": deployment.get("environment"),
            "branch": metadata.get("branch"),
            "triggerType": trigger.get("type"),
            "commitHash": metadata.get("commit_hash"),
        }
        if deployment.get("environment") != "preview":
            raise CheckFailure("Uploaded deployment is not a preview deployment")
        if metadata.get("branch") != test_branch:
            raise CheckFailure("Uploaded deployment is not on the test branch")

        production = api_get(
            f"/accounts/{account}/pages/projects/{project}/deployments?env=production&per_page=1",
            "Production deployment lookup",
        )
        latest_production = production[0] if isinstance(production, list) and production else {}
        result["productionDeploymentAfter"] = latest_production.get("id")
        result["productionUnchanged"] = latest_production.get("id") == state.get("productionDeploymentId")
        if not result["productionUnchanged"]:
            raise CheckFailure("Production deployment changed during the test")

        index = Path(".vitepress/dist/index.html").read_text(encoding="utf-8")
        title_match = re.search(r"<title>(.*?)</title>", index, re.S)
        if not title_match:
            raise CheckFailure("Built index.html has no title")
        title = title_match.group(1).strip()
        status, body = fetch_text(deployment_url, "Deployment URL")
        if status != 200 or title not in body:
            raise CheckFailure("Deployment URL did not serve the freshly built homepage")
        result["deploymentUrlStatus"] = status
        result["deploymentUrlTitle"] = title

        if alias_url.startswith("https://"):
            alias_status, alias_body = fetch_text(alias_url, "Branch alias URL")
            if alias_status != 200 or title not in alias_body:
                raise CheckFailure("Branch alias URL did not serve the freshly built homepage")
            result["aliasUrlStatus"] = alias_status

        result["status"] = "passed"
    except CheckFailure as error:
        result.update({"status": "failed", "reason": str(error)})

    encoded = json.dumps(result, ensure_ascii=True, sort_keys=True)
    print("CF_DEPLOY_VERIFY_RESULT=" + encoded)
    if summary_path:
        with open(summary_path, "a", encoding="utf-8") as summary:
            summary.write("## Cloudflare upload test result\n\n```json\n" + encoded + "\n```\n")
    if result["status"] != "passed":
        sys.exit(1)


if __name__ == "__main__":
    main()
