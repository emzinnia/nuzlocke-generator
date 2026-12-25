export const plain = s => (s??"").replace(/<ref[^>]*>.*?<\/ref>|<ref[^>]*\/>|<!--.*?-->|<\/?[^>]+>/g,"").replace(/\{\{PK\}\}\{\{MN\}\}/g,"Pokémon")
  .replace(/\{\{(?:color2|tccolor)\|[^|}]*\|([^{}]*)\}\}/g,(_,a)=>a.split("|").pop()).replace(/\{\{(?:game2?|g|p|tc|rt|ka|m|t|a|OBP|si|DL|gdis|dotw|rtn|player)\|([^{}]*)\}\}/g,(_,a)=>a.split("|").filter(x=>x!=="s").join(" "))
  .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g,"$1").replace(/\{\{([^{}|]*)\}\}/g,"$1").replace(/'''?/g,"").trim();
export function params(body){ // split on | at depth 0
  const out={},pos=[];let d=0,cur="",parts=[];
  for(let i=0;i<body.length;i++){const two=body.slice(i,i+2);
    if(two==="{{"||two==="[["){d++;cur+=two;i++;continue} if(two==="}}"||two==="]]"){d--;cur+=two;i++;continue}
    if(body[i]==="|"&&!d){parts.push(cur);cur=""}else cur+=body[i]}
  parts.push(cur);
  for(const p of parts.slice(1)){const m=p.match(/^\s*([\w-]+)\s*=([\s\S]*)$/);m?out[m[1].toLowerCase()]=m[2].trim():pos.push(p.trim())}
  return {name:parts[0].trim(),...out,pos}}
export function* templates(text){ // top-level templates and headings in order
  let i=0;while(i<text.length){
    if((i===0||text[i-1]==="\n")&&text[i]==="="){const e=text.indexOf("\n",i);const l=text.slice(i,e<0?undefined:e);const m=l.match(/^(=+)\s*(.*?)\s*\1/);if(m){yield {level:m[1].length,heading:m[2]};i+=l.length;continue}}
    if(text.startsWith("{{",i)){let d=0,j=i;for(;j<text.length;j++){if(text.startsWith("{{",j)){d++;j++}else if(text.startsWith("}}",j)){d--;j++;if(!d)break}}
      yield {template:text.slice(i+2,j-1)};i=j+1;continue}
    i++}}
const alone=[];
export function solos(text){alone.length=0;parties(text);return [...alone]}
export function parties(text){
  const path=[],out=[];let cur;
  text=text.replace(/<!--[\s\S]*?-->/g,"");
  for(const t of templates(text)){
    if(t.heading!==undefined){path.length=Math.min(path.length,t.level);path[t.level]=t.heading;for(let k=t.level+1;k<path.length;k++)path[k]=undefined;path.length=t.level+1;cur=undefined;continue}
    const n=t.template.match(/^[^|\n]*/)[0].trim();
    if(/^party(\/2)?$/i.test(n)){const p=params(t.template);cur={path:path.filter(Boolean).map(plain),double:n.endsWith("2"),...p,mons:[]};out.push(cur)}
    else if(/^party\/2\/div/i.test(n)&&cur)cur.div=cur.mons.length;
    else if(/^party\/end/i.test(n))cur=undefined;
    else if(/^pok[eé]mon$/i.test(n))(cur?cur.mons:alone).push({...params(t.template),path:path.filter(Boolean)})
  }
  return out}
