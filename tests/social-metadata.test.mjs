import test from 'node:test';
import assert from 'node:assert/strict';
import { socialMetadata } from '../src/lib/social-metadata.ts';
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
