/** Original, deterministic editorial typography. Never depicts an actual event or person. */
export const GENERATED_COVER = 'generated';
export function generatedCoverPath(slug:string, updatedAt?:string):string {
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) ? '/editorial-cover/'+slug+(updatedAt?'?v='+encodeURIComponent(updatedAt):'') : 'none';
}
export function isGeneratedCoverPath(path:string):boolean {
  return /^\/editorial-cover\/[a-z0-9]+(?:-[a-z0-9]+)*(?:\?v=[^#]*)?$/.test(path);
}
// Stable across publication; changes to title or category invalidate an older render.
export function generatedCoverKey(title:string,category:string,date:string):string {
  return 'generated:v1:'+JSON.stringify([title,category,date.slice(0,10)]);
}
export function generatedPngPath(path:string):string {
  return path+(path.includes('?')?'&':'?')+'format=png';
}
const escape = (s:string) => s.replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[ch]!));
function safeText(s:string,max:number):string {
  return Array.from(s.replace(/[\x00-\x1f\x7f]/g,' ').replace(/\s+/g,' ').trim()).slice(0,max).join('');
}
function lines(text:string):string[] {
  const words=Array.from(safeText(text,180).match(/.{1,27}(?:\s+|$)|\S{1,27}/gu)??[],s=>s.trim()).filter(Boolean);
  if(words.length>5)return [...words.slice(0,4),words[4].slice(0,24)+'...'];
  return words;
}
export function renderGeneratedCover(title:string,category:string,date:string):string {
  const palette:Record<string,string>={'ai-machine-learning':'#fb9c72','cybersecurity':'#73c9b6','software-engineering':'#f4b96a','cloud-devops':'#a4acd3'};
  const accent=Object.hasOwn(palette,category)?palette[category]:'#e39773';
  const label=escape(safeText(category.replace(/-/g,' ').toUpperCase(),40));
  const day=/^\d{4}-\d{2}-\d{2}/.test(date)?date.slice(0,10):'';
  const text=lines(title||'Orbyte editorial');
  return '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="675" viewBox="0 0 1200 675" role="img">'+
      '<title>'+escape(safeText(title,180))+' — Orbyte editorial graphic</title>'+
      '<rect width="1200" height="675" fill="#171b21"/>'+
      '<circle cx="1060" cy="125" r="220" fill="none" stroke="'+accent+'" stroke-opacity=".19" stroke-width="1"/>'+
      '<circle cx="1060" cy="125" r="155" fill="none" stroke="'+accent+'" stroke-opacity=".25" stroke-width="1"/>'+
      '<circle cx="1060" cy="125" r="90" fill="none" stroke="'+accent+'" stroke-opacity=".4" stroke-width="1"/>'+
      '<circle cx="970" cy="125" r="8" fill="'+accent+'"/>'+
      '<path d="M 64 112 H 1136" stroke="#565a62"/>'+
      '<text x="64" y="83" fill="#f8f3eb" font-size="32" font-family="Georgia, serif">ORBYTE</text>'+
      '<text x="1136" y="83" text-anchor="end" fill="'+accent+'" font-size="19" font-family="Arial, sans-serif">EDITORIAL GRAPHIC</text>'+
      '<text x="64" y="177" fill="'+accent+'" font-size="23" font-family="Arial, sans-serif" letter-spacing="2">'+label+'</text>'+
      '<g font-family="Georgia, serif" font-weight="bold" font-size="53" fill="#faf7f0">'+
      text.map((line,i)=>'<text x="64" y="'+(252+i*61)+'" font-size="'+Math.min(53, Math.floor(1040/Math.max(1,Array.from(line).reduce((n,ch)=>n+(/[WM@%\u1100-\uFFFF]/u.test(ch)?1.05:/[A-Z0-9]/.test(ch)?.72:/\s/.test(ch)?.35:.64),0))))+'">'+escape(line)+'</text>').join('')+'</g>'+
      '<path d="M64 594 H1136" stroke="#565a62"/>'+
      '<text x="64" y="638" fill="#bfc1c8" font-size="19" font-family="Arial, sans-serif">'+escape(day)+'</text>'+
      '<text x="1136" y="638" fill="#bfc1c8" font-size="19" text-anchor="end" font-family="Arial, sans-serif">INDEPENDENT TECHNOLOGY PUBLICATION</text></svg>';
}
export function generatedCoverDataUri(title:string,category:string,date:string):string {
  return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(renderGeneratedCover(title,category,date));
}
