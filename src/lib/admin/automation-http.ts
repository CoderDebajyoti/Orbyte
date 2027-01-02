import { AutomationError, reserveAutomation, completeAutomation, failAutomation } from './automation.ts';
import { constantTimeEqual } from '../auth/crypto.ts';
import { queueManualGeneration, claimManualGeneration, reserveManualGeneration, completeManualGeneration, failManualGeneration } from './manual-generation.ts';
import { storeAutomatedCover } from '../social-cover-storage.ts';
const MAX_BYTES=100_000;
const MAX_COVER_REQUEST_BYTES=610_000;
function json(data:unknown,status=200){
  return Response.json(data,{status,headers:{'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'}});
}
export async function handleAutomation(request:Request,db:D1Database|null,secret:string|undefined,now=new Date()){
  if(request.method!=='POST')return json({error:'method_not_allowed'},405);
  if(!secret||!/^[A-Za-z0-9_-]{43,}$/.test(secret)||!db)return json({error:'not_configured'},503);
  const supplied=request.headers.get('Authorization')??'';
  if(!/^Bearer [A-Za-z0-9_-]{43,128}$/.test(supplied)||
     !await constantTimeEqual(supplied.slice(7),secret))return json({error:'unauthorized'},401);
  if(!request.headers.get('Content-Type')?.startsWith('application/json'))return json({error:'invalid_content_type'},415);
  const maxBytes=request.headers.get('X-Orbyte-Cover')==='1'?MAX_COVER_REQUEST_BYTES:MAX_BYTES;
  const length=Number(request.headers.get('Content-Length')??0);
  if(length>maxBytes)return json({error:'body_too_large'},413);
  try{
    const reader=request.body?.getReader();
    if(!reader)return json({error:'invalid_body'},400);
    let size=0;const decoder=new TextDecoder();let body='';
    while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>maxBytes){await reader.cancel();return json({error:'body_too_large'},413);}body+=decoder.decode(value,{stream:true});}
    body+=decoder.decode();
    const data=JSON.parse(body);
    if(!data||typeof data!=='object'||Array.isArray(data))return json({error:'invalid_body'},400);
    if(size>MAX_BYTES && data.action!=='store_cover')return json({error:'body_too_large'},413);
    if(data.action==='reserve')return json(await reserveAutomation(db,data.candidates,now));
    if(data.action==='manual_enqueue')return json(await queueManualGeneration(db,data.kind,data.category,now));
    if(typeof data.id!=='string'||!/^[-a-f0-9]{36}$/.test(data.id))return json({error:'invalid_run'},400);
    if(data.action==='manual_claim')return json(await claimManualGeneration(db,data.id,now));
    if(data.action==='manual_reserve')return json(await reserveManualGeneration(db,data.id,data.candidates,now));
    if(data.action==='manual_complete')return json(await completeManualGeneration(db,data.id,data.article,now));
    if(data.action==='manual_fail')return json(await failManualGeneration(db,data.id,data.reason,now));
    if(data.action==='complete')return json(await completeAutomation(db,data.id,data.article,now));
    if(data.action==='store_cover')return json(await storeAutomatedCover(db,data.id,data.image,now,data.generatedKey,data.sourceUrl));
    if(data.action==='fail')return json(await failAutomation(db,data.id,data.reason,now));
    return json({error:'invalid_action'},400);
  }catch(e){
    if(e instanceof SyntaxError)return json({error:'invalid_json'},400);
    if(e instanceof AutomationError)return json({error:e.code},e.status);
    return json({error:'automation_unavailable'},503);
  }
}
