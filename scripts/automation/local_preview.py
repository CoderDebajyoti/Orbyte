"""Supervised localhost-only AI draft test. Never publishes or sends notifications."""
from __future__ import annotations
import datetime as dt
import json
import pathlib
import re
import sys
import urllib.request
from daily import (AI, PipelineError, DAILY_BUDGET, MAX_CALLS, MODEL, github_candidates,
                   news_candidates, draft_and_verify, SafeRedirect, manual_job)

ROOT=pathlib.Path(__file__).resolve().parents[2]
def local_vars(path):
    values={}
    for line in path.read_text(encoding="utf-8-sig").splitlines():
        if not line.strip() or line.lstrip().startswith("#") or "=" not in line:
            continue
        k,v=line.split("=",1)
        values[k.strip()]=v.strip().strip('"').strip("'")
    return values

def preview(request_id=None):
    config=local_vars(ROOT/".env.automation.local")
    secret=local_vars(ROOT/".dev.vars").get("AUTOMATION_SECRET","")
    if config.get("ORBYTE_AI_FREE_ONLY")!="true" or not re.fullmatch(r"[A-Za-z0-9_-]{43,128}",secret):
        raise PipelineError("configuration")
    ai=AI(config.get("CF_AI_ACCOUNT_ID",""),config.get("CF_AI_TOKEN",""))
    def api(payload):
        url="http://localhost:4321/api/automation/run"
        headers={"Content-Type":"application/json","Authorization":"Bearer "+secret}
        if payload.get("action")=="store_cover": headers["X-Orbyte-Cover"]="1"
        request=urllib.request.Request(url,data=json.dumps(payload,ensure_ascii=False).encode(),headers=headers)
        opener=urllib.request.build_opener(urllib.request.ProxyHandler({}),SafeRedirect({"localhost"},False))
        try:
            with opener.open(request,timeout=15) as response:
                data=response.read(100001)
            if len(data)>100000:raise PipelineError("publication_failed")
            return json.loads(data)
        except (OSError,ValueError):
            raise PipelineError("publication_failed") from None
    if request_id:
        return manual_job(api,ai,request_id)
    state=api({"action":"reserve","candidates":[]})
    if state.get("status")!="no_fresh_source":
        print("Local preview not started:",state.get("status","unavailable"))
        return 0
    if state.get("mode")!="draft":
        print("Set the local dashboard to Draft only before testing.")
        return 1
    now=dt.datetime.now(dt.timezone.utc)
    sources=github_candidates(now)+news_candidates(now)
    if not sources:
        print("No eligible public source. No AI call was made.")
        return 0
    run=api({"action":"reserve","candidates":sources[:16]})
    if run.get("status")!="reserved":
        print("Local preview not started:",run.get("status","unavailable"))
        return 0
    try:
        if run.get("mode")!="draft" or run.get("model")!=MODEL or run.get("budget")!=DAILY_BUDGET or run.get("maxCalls")!=MAX_CALLS:
            raise PipelineError("configuration")
        article=draft_and_verify(ai,run["candidate"])
        result=api({"action":"complete","id":run["id"],"article":article})
        if result.get("status")!="draft":
            raise PipelineError("publication_failed")
        print("Private draft saved. Article:",result["title"])
        print("Article ID:",result["articleId"])
        print("AI calls:",ai.budget.calls,"Estimated reservation:",ai.budget.reserved)
        return 0
    except PipelineError as e:
        try:api({"action":"fail","id":run["id"],"reason":e.code})
        except PipelineError:pass
        raise
if __name__=="__main__":
    try:sys.exit(preview(sys.argv[1] if len(sys.argv)==2 else None))
    except (PipelineError,OSError) as e:
        print("Local draft test stopped safely:",e.code if isinstance(e,PipelineError) else "configuration")
        sys.exit(1)
