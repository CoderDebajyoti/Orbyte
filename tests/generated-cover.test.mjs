import test from 'node:test';
import assert from 'node:assert/strict';
import { generatedCoverPath, isGeneratedCoverPath, renderGeneratedCover } from '../src/lib/generated-cover.ts';
import { hasArticleCover } from '../src/data/articles.ts';
import { socialMetadata } from '../src/lib/social-metadata.ts';
test('generated cover route is tightly scoped',()=>{
 assert.equal(generatedCoverPath('ai-update','2027-01-01'),'/editorial-cover/ai-update?v=2027-01-01');
 assert.equal(generatedCoverPath('../private'),'none');
 assert.equal(isGeneratedCoverPath('/editorial-cover/hello'),true);
 assert.equal(isGeneratedCoverPath('https://evil.test/editorial-cover/hello'),false);
 assert.equal(hasArticleCover({coverImage:'/editorial-cover/hello',imageSourceType:'editorial-illustration'}),true);
 assert.equal(hasArticleCover({coverImage:'/images/articles/old.svg',imageSourceType:'editorial-illustration'}),false);
});
test('original cover is deterministic, bounded and escaped',()=>{
 const svg=renderGeneratedCover('<script>alert(1)</script>& title','software-engineering','2027-01-01');
 assert.match(svg,/ORBYTE/);assert.match(svg,/EDITORIAL GRAPHIC/);assert.match(svg,/2027-01-01/);
 assert.doesNotMatch(svg,/<script>|<image|<foreignObject|href=/);
 assert.match(svg,/&lt;script&gt;/);
 assert.equal(svg,renderGeneratedCover('<script>alert(1)</script>& title','software-engineering','2027-01-01'));
 assert.ok(renderGeneratedCover('x'.repeat(10000),'x'.repeat(10000),'bad').length<5000);
});
test('social metadata retains a platform-compatible raster fallback for generated SVG',()=>{
 const m=socialMetadata(new URL('https://example.com/articles/hello'),undefined,'/editorial-cover/hello','Editorial visual');
 assert.equal(m.image,'https://example.com/images/orbyte-social.png');assert.equal(m.dimensions.type,'image/png');
});
