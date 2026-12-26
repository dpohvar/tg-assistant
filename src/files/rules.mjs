export const RULES_MAX_BYTES=256*1024;
// Accepts exactly what becomes AGENTS.md; a leading BOM and all spacing are preserved.
export function rulesText(bytes){
  if(bytes.length>RULES_MAX_BYTES)throw new Error('Rules exceed the 256 KiB limit.');
  let text;try{text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);}catch{throw new Error('Rules must be valid UTF-8 text.');}
  if(!text.trim())throw new Error('Rules must not be empty.');
  return text;
}
