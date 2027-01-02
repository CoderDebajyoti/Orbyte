import test from 'node:test';
import assert from 'node:assert/strict';
import { socialMetadata, socialCoverPath, officialPibCover, fetchPibCover } from '../src/lib/social-metadata.ts';
const page=new URL('https://orbyte.example.org/articles/demo?utm_source=x');
test('absolute canonical and fallback image even without Astro site setting',()=>{
  const result=socialMetadata(page);
  assert.equal(result.canonical,'https://orbyte.example.org/articles/demo');
  assert.equal(result.image,'https://orbyte.example.org/images/orbyte-social.png');
  assert.equal(result.fallback,true);
});
test('real article cover overrides the fallback',()=>{
  const external=socialMetadata(page,undefined,'https://static.pib.gov.in/example.jpg','Official photo');
  assert.equal(external.image,'https://static.pib.gov.in/example.jpg');
  assert.equal(external.alt,'Official photo');
  assert.equal(external.fallback,false);
  const local=socialMetadata(page,undefined,'/images/example.png');
  assert.equal(local.image,'https://orbyte.example.org/images/example.png');
  assert.equal(socialMetadata(page,undefined,'javascript:alert(1)').fallback,true);
});

test('PIB social image is same-origin, while unrelated image URLs are not proxied',()=>{
  const pib='https://static.pib.gov.in/WriteReadData/userfiles/image/photo.jpg';
  assert.equal(socialCoverPath('ai-news',pib),'/social-cover/ai-news');
  assert.equal(socialCoverPath('ai-news','https://example.org/photo.jpg'),'https://example.org/photo.jpg');
  for(const bad of ['http://static.pib.gov.in/WriteReadData/photo.jpg','https://static.pib.gov.in.evil.example/WriteReadData/photo.jpg','https://static.pib.gov.in/WriteReadData/photo.jpg?forward=1','https://static.pib.gov.in/WriteReadData/logo.svg']) assert.equal(officialPibCover(bad),null);
});
test('PIB preview verifies MIME and bytes, bounds fetch, prohibits redirects',async()=>{
  const pib='https://static.pib.gov.in/WriteReadData/userfiles/image/photo.jpg';
  const image=await fetchPibCover(pib,async (url,opts)=>{
    assert.equal(url,pib);assert.equal(opts.redirect,'manual');
    return new Response(new Uint8Array([255,216,255,0]),{headers:{'Content-Type':'image/jpeg'}});
  });
  assert.ok(image);assert.equal(image.headers.get('Content-Type'),'image/jpeg');
  assert.equal(await fetchPibCover(pib,async()=>new Response('not an image',{headers:{'Content-Type':'image/jpeg'}})),null);
  assert.equal(await fetchPibCover(pib,async()=>new Response(new Uint8Array([255,216,255]),{headers:{'Content-Type':'image/jpeg','Content-Length':'3000001'}})),null);
  assert.equal(await fetchPibCover('https://example.org/photo.jpg',async()=>{throw Error('must not fetch');}),null);
});

test('current attributed PIB photo resolves to a direct local JPG with explicit dimensions',()=>{
  const cover='https://static.pib.gov.in/WriteReadData/userfiles/image/image003UY3B.jpg';
  const local=socialCoverPath('telecom-update',cover);
  assert.equal(local,'/images/social/pib-brics-communications-2026-08-21.jpg');
  const result=socialMetadata(page,undefined,local,'BRICS Communications Ministers Meeting');
  assert.equal(result.image,'https://orbyte.example.org'+local);
  assert.deepEqual(result.dimensions,{width:624,height:416,type:'image/jpeg'});
});

test('source cover redirect response is refused without following it',async()=>{
 let calls=0;
 const image=await fetchPibCover('https://static.pib.gov.in/WriteReadData/userfiles/image/photo.jpg',async(url,opts)=>{calls++;assert.equal(opts.redirect,'manual');return new Response(null,{status:302,headers:{Location:'https://example.com/untrusted'}});});
 assert.equal(calls,1);assert.equal(image,null);
});
