import datetime as dt
import os
import pathlib
import sys
import unittest
from unittest.mock import patch
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/"scripts"/"automation"))
import daily

NOW=dt.datetime(2026,12,29,8,tzinfo=dt.timezone.utc)
EVIDENCE="The research team announced a new developer software release. The announcement describes a setup guide and a documentation page. The source does not provide benchmark figures or any claims about adoption."

class AutomationTests(unittest.TestCase):
    def test_feed_filters_stale_invalid_and_entities(self):
        feed=f"""<rss><channel>
        <item><title>AI research tooling release</title><link>https://github.blog/news/example/?utm_source=rss</link><pubDate>Tue, 29 Dec 2026 07:00:00 GMT</pubDate><description>{EVIDENCE}</description></item>
        <item><title>AI old update</title><link>https://github.blog/old</link><pubDate>Tue, 1 Dec 2026 07:00:00 GMT</pubDate><description>{EVIDENCE}</description></item>
        <item><title>AI malicious link</title><link>https://evil.example/article</link><pubDate>Tue, 29 Dec 2026 07:00:00 GMT</pubDate><description>{EVIDENCE}</description></item>
        </channel></rss>""".encode()
        results=daily.feed_candidates(feed,{"github.blog"},"GitHub Blog",NOW)
        self.assertEqual(len(results),1)
        self.assertEqual(results[0]["url"],"https://github.blog/news/example/")
        self.assertEqual(results[0]["categorySlug"],"ai-machine-learning")
        self.assertEqual(daily.feed_candidates(b'<!DOCTYPE x [<!ENTITY x "bad">]><rss/>',{"github.blog"},"GitHub Blog",NOW),[])
    def test_india_listing_fallback_and_release_timestamp(self):
        markup="""<h3>Ministry of Electronics &amp; IT</h3><li><a href='/PressReleseDetailm.aspx?PRID=123'>Government announces AI tooling release</a></li><h3>Ministry of Defence</h3><li><a href='/PressReleseDetailm.aspx?PRID=456'>AI drone update</a></li>"""
        matches=daily.pib_listing_links(markup)
        self.assertEqual(len(matches),1)
        title,url,category=matches[0]
        article=f'<div id="ContentPlaceHolder1_PrDateTime">Posted On: 29 DEC 2026 12:00PM by PIB Delhi</div><p>{EVIDENCE}</p><span id="ContentPlaceHolder1_ReleaseId">Release ID: 123</span>'
        item=daily.pib_article(article,title,url,category,NOW)
        self.assertEqual(item["publisher"],"Press Information Bureau")
        self.assertEqual(item["publishedAt"],"2026-12-29T06:30:00+00:00")
        self.assertIsNone(daily.pib_article(article.replace("29 DEC","01 DEC"),title,url,category,NOW))
    def test_pib_photo_is_from_original_release_and_rejects_uncredited_assets(self):
        link="https://www.pib.gov.in/PressReleseDetailm.aspx?PRID=123"
        approved='<img src="https://static.pib.gov.in/WriteReadData/userfiles/image/photo.jpg" alt="Officials at the technology launch">'
        self.assertEqual(daily.pib_photo(approved,link)["alt"],"Officials at the technology launch")
        self.assertIsNone(daily.pib_photo(approved.replace("static.pib.gov.in","example.com"),link))
        self.assertIsNone(daily.pib_photo(approved+'<p>Photo credit: Reuters</p>',link))
        self.assertIsNone(daily.pib_photo(approved.replace("photo.jpg","logo.svg"),link))
        self.assertIsNone(daily.pib_photo(approved.replace("Officials at the technology launch",""),link))
    def test_budget_before_calls(self):
        b=daily.Budget()
        with self.assertRaisesRegex(daily.PipelineError,"quota"):
            b.reserve([{"content":"a"*12001}],100)
        self.assertEqual(b.calls,0)
        b.reserve([{"content":"a"*12000}],1600)
        b.reserve([{"content":"b"*12000}],100)
        self.assertLessEqual(b.reserved,daily.DAILY_BUDGET)
        with self.assertRaisesRegex(daily.PipelineError,"quota"):
            b.reserve([{"content":"test"}],1)
        with self.assertRaisesRegex(daily.PipelineError,"quota"):
            b.check_usage({"prompt_tokens":100,"completion_tokens":9999},1600)
    def test_schedule_and_commit_meaning(self):
        # New Year's Day IST starts on the preceding UTC date.
        prev = dt.datetime(2026,12,31,tzinfo=dt.timezone.utc)
        self.assertFalse(daily.eligible(prev.replace(hour=18,minute=29)))
        self.assertTrue(daily.eligible(prev.replace(hour=18,minute=30)))
        for hour in (21,22,23):
            self.assertTrue(daily.eligible(prev.replace(hour=hour,minute=17)))
        for hour in (0,1):
            self.assertTrue(daily.eligible(dt.datetime(2027,1,1,hour,17,tzinfo=dt.timezone.utc)))
        self.assertTrue(daily.eligible(dt.datetime(2027,1,1,4,29,tzinfo=dt.timezone.utc)))
        self.assertFalse(daily.eligible(dt.datetime(2027,1,1,4,30,tzinfo=dt.timezone.utc)))
        self.assertFalse(daily.eligible(NOW.replace(hour=14)))
        self.assertTrue(daily.meaningful("Implement secure dashboard publishing workflow"))
        self.assertFalse(daily.meaningful("Merge branch with upstream"))
        self.assertFalse(daily.meaningful("update README"))
    def test_generation_and_independent_verification(self):
        candidate={"kind":"news","title":"Example software release","evidence":EVIDENCE}
        article={"title":"Developer software release includes documentation","summary":"A research team announced a software release for developers with a setup guide and documentation page.","paragraphs":[
            {"section":"introduction","text":"The research team says it has announced a new software release targeted at developers.","evidence_id":1},
            {"section":"development","text":"The published announcement describes a guide for setup together with a documentation page.","evidence_id":1}]}
        class Fake:
            def __init__(self,results): self.results=results;self.calls=0
            def ask(self,*args): self.calls+=1;return self.results.pop(0)
        ai=Fake([article,{"approved":True}])
        result=daily.draft_and_verify(ai,candidate);self.assertTrue(result["verified"]);self.assertEqual(ai.calls,2)
        self.assertTrue(all(p["evidence"] in EVIDENCE for p in result["paragraphs"]))
        ai=Fake([article,{"approved":False}])
        with self.assertRaisesRegex(daily.PipelineError,"verification_failed"):daily.draft_and_verify(ai,candidate)
        ai=Fake([{**article,"paragraphs":[{**x,"evidence_id":999} for x in article["paragraphs"]]}])
        with self.assertRaisesRegex(daily.PipelineError,"verification_failed"):daily.draft_and_verify(ai,candidate)
        self.assertEqual(ai.calls,1)
    def test_manual_news_real_worker_pipeline_uses_evidence_ids_and_preserves_independent_audit(self):
        from copy import deepcopy
        request_id="a"*8+"-"+"b"*4+"-"+"c"*4+"-"+"d"*4+"-"+"e"*12
        candidate={"kind":"news","title":"Example software release","publisher":"arXiv (preprint)","evidence":EVIDENCE}
        draft={"title":"Preprint describes developer software release","summary":"A research preprint describes an announced developer software release along with a setup guide and documentation page.","paragraphs":[
            {"section":"introduction","text":"The preprint describes a research team announcing a new piece of software aimed at developers.","evidence_id":1},
            {"section":"development","text":"The source also directs readers to a setup guide and documentation for the new developer software.","evidence_id":1}]}
        class FixtureAI:
            def __init__(self,approved=True):
                self.budget=daily.Budget()
                self.approved=approved
            def ask(self,system,data,max_output):
                self.budget.reserve([{"content":system},{"content":daily.json.dumps(data,ensure_ascii=False)}],max_output)
                if system==daily.SYSTEM_GENERATE:
                    assert "evidence" not in data
                    assert data["evidence_passages"][0]["id"]==1
                    assert all(p["text"] in EVIDENCE for p in data["evidence_passages"])
                    return deepcopy(draft)
                assert system==daily.SYSTEM_VERIFY
                assert data["source"]==candidate
                assert all(p["evidence"] in EVIDENCE for p in data["article"]["paragraphs"])
                return {"approved":self.approved}
        def run_fixture(approved):
            api_calls=[]
            def api(payload):
                api_calls.append(payload)
                return {"manual_claim":{"status":"collecting","kind":"news"},"manual_reserve":{"status":"reserved","mode":"draft","candidate":candidate,"budget":daily.DAILY_BUDGET,"model":daily.MODEL,"maxCalls":daily.MAX_CALLS},"manual_complete":{"status":"draft","title":"Verified draft","articleId":"test-only"},"manual_fail":{"status":"failed"}}[payload["action"]]
            ai=FixtureAI(approved)
            with patch.object(daily,"news_candidates",return_value=[candidate]),patch.object(daily,"get_photo",return_value=(None,None)):
                result=daily.manual_job(api,ai,request_id)
            self.assertEqual(ai.budget.calls,2)
            self.assertLessEqual(ai.budget.reserved,daily.DAILY_BUDGET)
            return result,api_calls
        ok,calls=run_fixture(True)
        self.assertEqual(ok,0)
        self.assertEqual([c["action"] for c in calls],["manual_claim","manual_reserve","manual_complete"])
        self.assertTrue(calls[-1]["article"]["verified"])
        failed,calls=run_fixture(False)
        self.assertEqual(failed,1)
        self.assertEqual([c["action"] for c in calls],["manual_claim","manual_reserve","manual_fail"])
        self.assertEqual(calls[-1]["reason"],"verification_failed")

    def test_numbered_evidence_is_exact_and_bounded_even_with_unicode_and_short_tail(self):
        source=daily.clean(("A paper describes an example experiment with a system and reports a finding.  "*40)+"尾巴")
        snippets=daily.evidence_passages(source)
        self.assertTrue(all(18<=len(x)<=180 and x in source for x in snippets))
        self.assertTrue(snippets[-1].endswith("尾巴"))
        self.assertTrue(all(len(x.encode("utf-8"))<=900 for x in snippets))

    def test_disabled_never_calls_network(self):
        with patch.dict(os.environ,{"ORBYTE_AUTOMATION_ENABLED":"false"},clear=True),patch.object(daily,"request") as req:
            self.assertEqual(daily.run(True),0);req.assert_not_called()
    def test_preflight_lock_never_calls_ai_or_collectors(self):
        env={"ORBYTE_AUTOMATION_ENABLED":"true","ORBYTE_AI_FREE_ONLY":"true","ORBYTE_PUBLIC_ORIGIN":"https://orbyte.example.org","ORBYTE_AUTOMATION_SECRET":"s"*43,"CF_AI_ACCOUNT_ID":"a"*32,"CF_AI_TOKEN":"not-a-real-token"}
        with patch.dict(os.environ,env,clear=True),patch.object(daily,"json_request",return_value={"status":"already_attempted"}) as api,patch.object(daily,"news_candidates") as collect,patch.object(daily.AI,"ask") as ai:
            self.assertEqual(daily.run(True),0);collect.assert_not_called();ai.assert_not_called();self.assertEqual(api.call_count,1)
    def test_full_mocked_run_saves_draft_without_notification(self):
        env={"ORBYTE_AUTOMATION_ENABLED":"true","ORBYTE_AI_FREE_ONLY":"true","ORBYTE_PUBLIC_ORIGIN":"https://orbyte.example.org","ORBYTE_AUTOMATION_SECRET":"s"*43,"CF_AI_ACCOUNT_ID":"a"*32,"CF_AI_TOKEN":"fake-token"}
        candidate={"kind":"news","title":"Example source","evidence":EVIDENCE}
        calls=[{"status":"no_fresh_source"},{"status":"reserved","id":"test-run","budget":daily.DAILY_BUDGET,"model":daily.MODEL,"maxCalls":daily.MAX_CALLS,"candidate":candidate},{"status":"draft","slug":"example","title":"Example draft"}]
        with patch.dict(os.environ,env,clear=True),patch.object(daily,"json_request",side_effect=calls) as api,patch.object(daily,"github_candidates",return_value=[]),patch.object(daily,"news_candidates",return_value=[candidate]),patch.object(daily,"draft_and_verify",return_value={"verified":True}) as generate,patch.object(daily,"get_photo",return_value=(None,None)),patch.object(daily,"notify") as email:
            self.assertEqual(daily.run(True),0)
            self.assertEqual(api.call_count,3)
            generate.assert_called_once()
            email.assert_not_called()
    def test_url_guard_and_no_paid_fallback(self):
        with self.assertRaises(daily.PipelineError):daily.fixed_origin("http://localhost:4321")
        with self.assertRaises(daily.PipelineError):daily.public_url("https://github.blog.evil.example/news",{"github.blog"})
        self.assertEqual(daily.MODEL,"@cf/google/gemma-4-26b-a4b-it")
    def test_editorial_priority(self):
        self.assertLess(daily.editorial_priority("ai-machine-learning","AI research"),daily.editorial_priority("cloud-devops","Telecom reforms and broadband growth"))
        self.assertLess(daily.editorial_priority("software-engineering","Compiler updates"),daily.editorial_priority("space-research","NASA mission"))
        self.assertEqual(daily.categorize("New database engine and compiler release"),"software-engineering")

    def test_readme_deployed_link_is_new_explicit_public_context(self):
        def file(patch):
            return [{"filename":"README.md","patch":patch}]
        self.assertEqual(daily.readme_deployed_link(file("+**Live publication:** [Orbyte](https://orbyte.workers.dev/)")), "https://orbyte.workers.dev/")
        for diff in ("+Documentation https://project.example.org/", "+Live website https://example.org/?token=abc",
                     "+Live website https://127.0.0.1/", "+Live website https://project.local/",
                     "+Deployment URL pending https://project.example.org/",
                     "-Live website https://project.example.org/\n+Live site https://project.example.org/"):
            self.assertIsNone(daily.readme_deployed_link(file(diff)))
        self.assertIsNone(daily.readme_deployed_link([{"filename":"src/index.ts","patch":"+Live website https://project.example.org/"}]))

    def test_readme_only_never_becomes_activity_but_adds_nearby_context(self):
        code_sha="a"*40
        doc_sha="b"*40
        def commit(sha,msg):
            return {"sha":sha,"author":{"login":daily.OWNER},"commit":{"message":msg,"committer":{"date":"2026-12-28T07:00:00Z"}}}
        code=commit(code_sha,"Implement article sharing controls")
        docs=commit(doc_sha,"Update README")
        def api(path):
            if path.startswith("/users/"): return [{"name":"Orbyte","private":False,"description":"Independent technology publication"}]
            if "/commits?" in path: return [docs,code]
            if path.endswith(doc_sha): return {"files":[{"filename":"README.md","patch":"+Live publication: https://orbyte.workers.dev/"}]}
            if path.endswith(code_sha): return {"files":[{"filename":"src/share.ts"}],"stats":{"additions":10,"deletions":1}}
            raise AssertionError(path)
        with patch.object(daily,"github_json",side_effect=api):
            results=daily.github_candidates(NOW)
        self.assertEqual(len(results),1)
        self.assertTrue(results[0]["url"].endswith(code_sha))
        self.assertIn("https://orbyte.workers.dev/", results[0]["evidence"])
        self.assertIn("not independently verified", results[0]["evidence"])
        def docs_only(path):
            if "/commits?" in path: return [docs]
            return api(path)
        with patch.object(daily,"github_json",side_effect=docs_only):
            self.assertEqual(daily.github_candidates(NOW),[])

    def test_digest_nonoverlapping_windows_and_all_projects(self):
        friday=dt.datetime(2027,1,1,1,54,tzinfo=dt.timezone.utc)
        tuesday=dt.datetime(2027,1,5,1,54,tzinfo=dt.timezone.utc)
        start,end=daily.commit_window(friday)
        self.assertEqual(start.isoformat(),"2026-12-29T02:30:00+05:30")
        self.assertEqual(end,daily.commit_window(tuesday)[0])
        self.assertEqual(daily.commit_window(tuesday)[1].isoformat(),"2027-01-05T00:00:00+05:30")
        self.assertIsNone(daily.commit_window(friday-dt.timedelta(days=1)))
        def item(ch,message,when):
            return {"sha":ch*40,"author":{"login":daily.OWNER},"commit":{"message":message,"committer":{"date":when.isoformat()}}}
        def api(path):
            if path.startswith("/users/"):
                return [{"name":"Orbyte","private":False},{"name":"React-Portfolio","private":False},{"name":"private","private":True}]
            if "/commits?" in path:
                if "/Orbyte/" in path: return [item("a","Add article analytics dashboard",start),item("b","Fix public news metadata",end-dt.timedelta(seconds=1)),item("c","Add excluded boundary change",end)]
                if "/React-Portfolio/" in path: return [item("d","Update portfolio project images",start+dt.timedelta(hours=1))]
                raise AssertionError(path)
            return {"files":[{"filename":"src/index.ts"}]}
        with patch.object(daily,"github_json",side_effect=api):
            result=daily.github_candidates(friday)
        self.assertEqual(len(result),1)
        self.assertEqual(len(result[0]["commits"]),3)
        self.assertIn("Orbyte",result[0]["evidence"])
        self.assertIn("React-Portfolio",result[0]["evidence"])
        self.assertIn("Fix public news metadata",result[0]["evidence"])
        self.assertNotIn("excluded boundary",result[0]["evidence"])
        self.assertEqual(result[0]["periodEnd"],end.isoformat())

    def test_automated_photo_storage_is_optional_after_save(self):
        env={"ORBYTE_AUTOMATION_ENABLED":"true","ORBYTE_AI_FREE_ONLY":"true","ORBYTE_PUBLIC_ORIGIN":"https://orbyte.example.org","ORBYTE_AUTOMATION_SECRET":"s"*43,"CF_AI_ACCOUNT_ID":"a"*32,"CF_AI_TOKEN":"fake-token"}
        candidate={"kind":"news","title":"Example source","evidence":EVIDENCE,"photo":{"url":"https://static.pib.gov.in/WriteReadData/userfiles/image/photo.jpg","alt":"Official technology photo"}}
        calls=[{"status":"no_fresh_source"},{"status":"reserved","id":"test-run","budget":daily.DAILY_BUDGET,"model":daily.MODEL,"maxCalls":daily.MAX_CALLS,"candidate":candidate},{"status":"draft","slug":"example","title":"Example draft"},daily.PipelineError("publication_failed")]
        with patch.dict(os.environ,env,clear=True),patch.object(daily,"json_request",side_effect=calls) as api,patch.object(daily,"github_candidates",return_value=[]),patch.object(daily,"news_candidates",return_value=[candidate]),patch.object(daily,"request",return_value=bytes([255,216,255,0])),patch.object(daily,"draft_and_verify",return_value={"verified":True}):
            self.assertEqual(daily.run(True),0)
            self.assertEqual(api.call_args_list[-1].kwargs["payload"]["action"],"store_cover")
            self.assertEqual(api.call_args_list[-1].kwargs["payload"]["image"],"/9j/AA==")

    def test_commons_photo_validation_and_search_fallback(self):
        import copy
        url="https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Server_racks.jpg/1000px-Server_racks.jpg"
        source="https://commons.wikimedia.org/wiki/File:Server_racks.jpg"
        good={"title":"File:Server racks.jpg","imageinfo":[{"mime":"image/jpeg","width":2000,"height":1200,"thumburl":url,"descriptionurl":source,"metadata":[{"name":"Make","value":"Canon"}],"extmetadata":{k:{"value":v} for k,v in {"LicenseShortName":"CC BY 4.0","LicenseUrl":"https://creativecommons.org/licenses/by/4.0/","Artist":"Example photographer","ImageDescription":"Photograph of server racks in a data center","Categories":"Data centers|Photographs"}.items()}}]}
        data={"query":{"pages":[good]}}
        photos=list(daily.commons_photo_entries(data,"server racks"))
        self.assertEqual(len(photos),1)
        self.assertEqual(photos[0][0]["source"],source)
        self.assertIn("CC BY 4.0",photos[0][1])
        for changed in ("license","generated","irrelevant","host","restrictions"):
            bad=copy.deepcopy(good)
            info=bad["imageinfo"][0]
            if changed=="license":info["extmetadata"]["LicenseShortName"]["value"]="CC BY-NC 4.0"
            elif changed=="generated":info["extmetadata"]["ImageDescription"]["value"]="AI-generated illustration of server racks"
            elif changed=="host":info["thumburl"]=url.replace("upload.wikimedia.org","evil.example")
            elif changed=="restrictions":info["extmetadata"]["Restrictions"]={"value":"Personality rights"}
            else:bad["title"]="File:Landscape.jpg";info["extmetadata"]["ImageDescription"]["value"]="Mountain photograph";info["extmetadata"]["Categories"]["value"]="Nature"
            self.assertEqual(list(daily.commons_photo_entries({"query":{"pages":[bad]}},"server racks")),[])
        candidate={"kind":"github-update","title":"Build digest","evidence":"Cloudflare changes and data center infrastructure","categorySlug":"cloud-devops"}
        with patch.object(daily,"json_request",side_effect=[daily.PipelineError("source_unavailable"),{},data]) as search,patch.object(daily,"request",return_value=b"\xff\xd8\xffsample"):
            article={"format":"commit-metadata","coverPhoto":{"url":"https://untrusted.example/fake"}}
            stored=daily.prepare_photo(article,candidate)
            self.assertEqual(search.call_count,3)
            self.assertEqual(article["coverPhoto"]["url"],url)
            self.assertEqual(stored,(b"\xff\xd8\xffsample",url))
        with patch.object(daily,"json_request",side_effect=daily.PipelineError("source_unavailable")) as search:
            article={"verified":True}
            self.assertEqual(daily.prepare_photo(article,candidate),(None,None))
            self.assertNotIn("coverPhoto",article)
            self.assertGreaterEqual(search.call_count,3)

    def test_manual_category_preserves_hybrid_security_sources_and_rejects_stale_items(self):
        feed=f'''<rss><channel>
        <item><title>Artificial intelligence security research</title><link>https://blog.talosintelligence.com/security-research/</link><pubDate>Tue, 29 Dec 2026 07:00:00 GMT</pubDate><description>{EVIDENCE} This security research is intended for defensive purposes.</description></item>
        <item><title>Artificial intelligence security old research</title><link>https://blog.talosintelligence.com/old/</link><pubDate>Tue, 1 Dec 2026 07:00:00 GMT</pubDate><description>{EVIDENCE}</description></item>
        <item><title>Cybersecurity research on unapproved host</title><link>https://evil.example/article</link><pubDate>Tue, 29 Dec 2026 07:00:00 GMT</pubDate><description>{EVIDENCE}</description></item>
        </channel></rss>'''.encode()
        selected=daily.feed_candidates(feed,{"blog.talosintelligence.com"},"Cisco Talos",NOW,"cybersecurity")
        self.assertEqual(len(selected),1)
        self.assertEqual(selected[0]["categorySlug"],"cybersecurity")
        self.assertEqual(selected[0]["publisher"],"Cisco Talos")

    def test_new_official_feeds_cover_every_category_and_limit_category_search(self):
        topics=set(daily.FEED_TOPICS.values())
        self.assertTrue({"cybersecurity","ai-machine-learning","cloud-devops","software-engineering","robotics-drones","semiconductors-hardware","space-research"}.issubset(topics))
        urls=[f[0] for f in daily.FEEDS]
        self.assertEqual(len(urls),len(set(urls)))
        self.assertIn("https://rss.arxiv.org/rss/cs.CR",urls)
        self.assertIn("https://news.mit.edu/rss/topic/innovation",urls)
        self.assertIn("https://www.ycombinator.com/blog/rss",urls)
        with patch.object(daily,"pib_candidates",return_value=[]),patch.object(daily,"request",return_value=b"<rss/>") as req:
            self.assertEqual(daily.news_candidates(NOW,"cybersecurity"),[])
            visited=[call.args[0] for call in req.call_args_list]
            self.assertIn("https://rss.arxiv.org/rss/cs.CR",visited)
            self.assertNotIn("https://rss.arxiv.org/rss/cs.RO",visited)
            self.assertNotIn("https://aws.amazon.com/blogs/aws/feed/",visited)

if __name__=="__main__":unittest.main()
