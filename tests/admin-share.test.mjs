import test from 'node:test';
import assert from 'node:assert/strict';
import { articleShareLinks } from '../src/lib/admin/share.ts';
const article={slug:'ai-news',title:'AI & robotics #1',status:'published'};
test('manual composers contain only a public URL and correctly encoded title',()=>{
  const links=articleShareLinks('https://orbyte.example.org',article);
  assert.equal(links.articleUrl,'https://orbyte.example.org/articles/ai-news');
  const x=new URL(links.x),linkedin=new URL(links.linkedin);
  assert.equal(x.hostname,'twitter.com');assert.equal(x.searchParams.get('text'),article.title);
  assert.equal(x.searchParams.get('url'),links.articleUrl);
  assert.equal(linkedin.hostname,'www.linkedin.com');assert.equal(linkedin.searchParams.get('url'),links.articleUrl);
});
test('draft, archived, local, insecure, invalid or injected URLs never share',()=>{
  for(const origin of [undefined,'http://localhost:4321','https://localhost','https://127.0.0.1','https://[::1]','https://private.local','http://orbyte.example.org','https://user:secret@orbyte.example.org','https://orbyte.example.org/path','not-a-url']) assert.equal(articleShareLinks(origin,article),null);
  for(const status of ['draft','archived']) assert.equal(articleShareLinks('https://orbyte.example.org',{...article,status}),null);
  assert.equal(articleShareLinks('https://orbyte.example.org',{...article,slug:'../admin'}),null);
});
