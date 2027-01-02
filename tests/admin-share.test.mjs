import test from 'node:test';
import assert from 'node:assert/strict';
import { articleShareLinks, linkedinPhotoCaption } from '../src/lib/admin/share.ts';
const article={slug:'ai-news',title:'AI & robotics #1',status:'published',excerpt:'An update on practical AI and robotics research.'};
test('manual composers contain only a public URL and correctly encoded title',()=>{
  const links=articleShareLinks('https://orbyte.example.org',article);
  assert.equal(links.articleUrl,'https://orbyte.example.org/articles/ai-news');
  const x=new URL(links.x),linkedin=new URL(links.linkedin);
  assert.equal(x.hostname,'twitter.com');assert.equal(x.searchParams.get('text'),article.title+'\n\n'+article.excerpt);
  assert.equal(x.searchParams.get('url'),links.articleUrl);
  assert.equal(links.linkedinCaption,article.title+'\n\n'+article.excerpt+'\n\n'+links.articleUrl);
  assert.ok(links.linkedinCaption.endsWith(links.articleUrl));
  assert.equal(linkedin.hostname,'www.linkedin.com');assert.equal(linkedin.searchParams.get('url'),links.articleUrl);
});
test('draft, archived, local, insecure, invalid or injected URLs never share',()=>{
  for(const origin of [undefined,'http://localhost:4321','https://localhost','https://127.0.0.1','https://[::1]','https://private.local','http://orbyte.example.org','https://user:secret@orbyte.example.org','https://orbyte.example.org/path','not-a-url']) assert.equal(articleShareLinks(origin,article),null);
  for(const status of ['draft','archived']) assert.equal(articleShareLinks('https://orbyte.example.org',{...article,status}),null);
  assert.equal(articleShareLinks('https://orbyte.example.org',{...article,slug:'../admin'}),null);
});

test('X caption preserves title and clips description within a conservative budget',()=>{
  const links=articleShareLinks('https://orbyte.example.org',{...article,excerpt:'Research update '.repeat(100)});
  const caption=new URL(links.x).searchParams.get('text');
  assert.ok(caption.startsWith(article.title+'\n\n'));
  assert.ok(caption.endsWith('…'));
  assert.ok(Array.from(caption).length + 24 <= 280);
  assert.ok(links.linkedinCaption.includes('Research update '.repeat(99)));
});

test('WhatsApp share opens the recipient chooser with headline and URL only',()=>{
  const links=articleShareLinks('https://orbyte.example.org',article);
  const wa=new URL(links.whatsapp);
  assert.equal(wa.hostname,'wa.me');assert.equal(wa.pathname,'/');
  assert.equal(wa.searchParams.get('text'),article.title+'\n\n'+links.articleUrl);
  assert.ok(!wa.searchParams.get('text').includes(article.excerpt));
});

test('LinkedIn detached photo post keeps caption, image attribution and public URL',()=>{
 const caption=linkedinPhotoCaption('Headline','Short summary','https://orbyte.example.org/articles/a','Photographer · CC BY 4.0 · https://commons.wikimedia.org/wiki/File:Example.jpg');
 assert.ok(caption.includes('Image credit: Photographer'));
 assert.ok(caption.includes('Short summary'));
 assert.ok(caption.endsWith('https://orbyte.example.org/articles/a'));
});
