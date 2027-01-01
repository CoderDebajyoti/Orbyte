// Local/CI-only rasterizer (no network, no paid services, no Worker CPU).
import { Resvg } from '@resvg/resvg-js';
import { generatedCoverKey, renderGeneratedCover } from '../src/lib/generated-cover.ts';
let input='';
for await(const part of process.stdin){
  input+=part.toString();
  if(input.length>5000)throw Error('Cover input too large');
}
const spec=JSON.parse(input);
if(!spec||typeof spec.title!=='string'||!spec.title.trim()||spec.title.length>240||
   typeof spec.category!=='string'||spec.category.length>80||
   typeof spec.date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(spec.date)||
   spec.key!==generatedCoverKey(spec.title,spec.category,spec.date))throw Error('Invalid generated cover spec');
const svg=renderGeneratedCover(spec.title,spec.category,spec.date);
const png=new Resvg(svg,{font:{loadSystemFonts:true,defaultFontFamily:'Arial',serifFamily:'Georgia',sansSerifFamily:'Arial'}}).render().asPng();
if(png.length>450000)throw Error('Generated image exceeds stored-cover budget');
process.stdout.write(png.toString('base64'));
