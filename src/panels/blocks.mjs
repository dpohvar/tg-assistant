// Building blocks shared by all panel screens.
export const PAGE=10;
export const p=text=>({type:'paragraph',text});
export const bold=text=>({type:'bold',text});
export const code=text=>({type:'code',text:String(text)});
export const inline=button=>({type:'button',button});
export const off=text=>({text,disabled:{}});
export const row=buttons=>({type:'buttons',align:'center',buttons});
export const clip=(text,max)=>{const chars=[...String(text)];return chars.length>max?chars.slice(0,max-1).join('')+'…':chars.join('');};

export function table(rows){
  return {type:'table',is_bordered:true,cells:rows.map(([name,value])=>[{text:name,is_header:true,align:'left',valign:'top'},{text:value,align:'left',valign:'top'}])};
}
export function tail(blocks,{confirmation,status},button,rows){
  if(confirmation)blocks.push({type:'divider'},p(confirmation.text),row([button('Confirm',{do:'confirm'},'danger'),button('Cancel',{do:'cancel'})]));
  else for(const buttons of rows)if(buttons.length)blocks.push(row(buttons));
  if(status)blocks.push({type:'footer',text:status});
  return {blocks};
}
export function pager({screen,total,size},button){
  const page=screen.page,from=total?page*size+1:0,to=Math.min((page+1)*size,total);
  const go=(text,ok,target)=>ok?button(text,{go:target},'success'):off(text);
  return row([
    ...(screen.back?[button('↩️',{go:screen.back},'success')]:[]),
    go('◀️',page>0,{...screen,page:page-1}),off(`${from}-${to}/${total}`),go('▶️',to<total,{...screen,page:page+1}),
    button('🔄',{do:'refresh'},'success'),
  ]);
}
