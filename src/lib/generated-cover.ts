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
  return 'generated:v2:'+JSON.stringify([title,category,date.slice(0,10)]);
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
/** Abstract category art: no screenshot, logo, or depiction of a factual event. */
function motif(category:string,accent:string):string {
 const shell='<g transform="translate(806 194)"><rect width="330" height="350" rx="18" fill="#20262d" stroke="#3a4149"/><path d="M24 40H306M24 309H306" stroke="#404850"/><g fill="'+accent+'"><circle cx="29" cy="21" r="3"/><circle cx="42" cy="21" r="3" opacity=".5"/><circle cx="55" cy="21" r="3" opacity=".25"/></g><path d="M31 74H299M31 128H299M31 182H299M31 236H299M31 290H299M31 74V290M98 74V290M165 74V290M232 74V290M299 74V290" stroke="#353d45" stroke-opacity=".6"/>';
 const art:Record<string,string>={
 'ai-machine-learning':'<path d="M68 117L156 91 258 137 156 181 68 231 156 269 258 225 156 181 68 117M156 91V181 269M258 137V225M68 231L156 181" fill="none"/><g fill="#20262d"><circle cx="68" cy="117" r="12"/><circle cx="68" cy="231" r="12"/><circle cx="156" cy="91" r="12"/><circle cx="156" cy="269" r="12"/><circle cx="258" cy="137" r="12"/><circle cx="258" cy="225" r="12"/></g><circle cx="156" cy="181" r="24" opacity=".16"/><circle cx="156" cy="181" r="13"/>',
 'cybersecurity':'<circle cx="165" cy="181" r="106" opacity=".22" fill="none"/><circle cx="165" cy="181" r="82" opacity=".4" stroke-dasharray="5 7" fill="none"/><path d="M165 94L232 118V181Q232 241 165 272Q98 241 98 181V118Z" fill="#262f35"/><path d="M139 175L158 196 197 151" stroke-width="8" stroke-linecap="round" fill="none"/>',
 'cloud-devops':'<g fill="#29323c"><path d="M165 77L267 134 165 191 63 134Z"/><path d="M63 173L165 230 267 173V200L165 257 63 200Z"/><path d="M63 134V160L165 217 267 160V134M63 134L165 191 267 134"/><path d="M165 191V217M165 230V257" opacity=".5"/></g><path d="M165 91L241 134 165 177 89 134Z" opacity=".2"/>',
 'default':'<g fill="#293039"><path d="M94 105L201 77 275 120 169 149Z"/><path d="M94 105V160L169 203V149M169 203L275 175V120"/><path d="M55 196L161 168 235 211 129 240Z"/><path d="M55 196V251L129 294V240M129 294L235 266V211"/></g><g stroke-width="5" stroke-linecap="round" fill="none"><path d="M158 119L141 116 155 105M186 106L202 109 188 120"/><path d="M91 217L124 236M147 236L204 221M147 250L186 240" opacity=".68"/><path d="M184 176L250 158M184 163L230 150" opacity=".65"/></g>'
 };
 return shell+'<g stroke="'+accent+'" fill="'+accent+'" stroke-width="2.5" stroke-linejoin="round">'+(Object.hasOwn(art,category)?art[category]:art.default)+'</g><g stroke="'+accent+'" stroke-width="2" fill="none"><path d="M24 329H66M76 329H106" opacity=".7"/><path d="M265 329H306" opacity=".4"/></g></g>';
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
      motif(category,accent)+
      '<g font-family="Georgia, serif" font-weight="bold" font-size="46" fill="#faf7f0">'+
      text.map((line,i)=>'<text x="64" y="'+(247+i*61)+'" font-size="'+Math.min(46, Math.floor(690/Math.max(1,Array.from(line).reduce((n,ch)=>n+(/[WM@%\u1100-\uFFFF]/u.test(ch)?1.05:/[A-Z0-9]/.test(ch)?.72:/\s/.test(ch)?.35:.64),0))))+'">'+escape(line)+'</text>').join('')+'</g>'+
      '<path d="M64 594 H1136" stroke="#565a62"/>'+
      '<text x="64" y="638" fill="#bfc1c8" font-size="19" font-family="Arial, sans-serif">'+escape(day)+'</text>'+
      '<text x="1136" y="638" fill="#bfc1c8" font-size="19" text-anchor="end" font-family="Arial, sans-serif">INDEPENDENT TECHNOLOGY PUBLICATION</text></svg>';
}
export function generatedCoverDataUri(title:string,category:string,date:string):string {
  return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(renderGeneratedCover(title,category,date));
}
