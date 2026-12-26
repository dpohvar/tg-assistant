import {bold,clip,code,off,p,row,table} from '../panels/blocks.mjs';

const FILES=10,COMMITS=5;
function list(title,items,limit){
  const shown=items.slice(0,limit).map(line=>clip(line.trim(),120));
  if(items.length>limit)shown.push(`and ${items.length-limit} more`);
  return [p([bold(title),`: ${items.length}`]),...(shown.length?[{type:'pre',text:shown.join('\n')}]:[])];
}

export function renderGit({git,confirmation,status},button){
  const blocks=[p(['🌿 ',bold('Git')])],ready=Boolean(git?.configured&&!git.error);
  if(!git)blocks.push(p('Checking changes…'));
  else if(!git.configured)blocks.push(p('Git is not set up for this bot.'));
  else{
    blocks.push(table([['Branch',git.branch],['Remote',git.remote],['Token',git.token?'configured':'absent']]));
    if(git.error)blocks.push(p(git.description));
    else blocks.push(...list('Changed files',git.files,FILES),...list('Unpushed commits',git.commits,COMMITS));
  }
  if(confirmation)blocks.push({type:'divider'},p(confirmation.text),row([button('Confirm',{action:'confirm'},'danger'),button('Cancel',{action:'cancel'})]));
  blocks.push(row([button('↩️',{action:'open',path:'.'},'success'),...(confirmation?[]:[ready?button('Sync',{action:'sync'}):off('Sync')]),button('🔄',{action:'refresh'},'success')]));
  if(!confirmation)blocks.push(p([git?.configured?'To change the repository: ':'To set it up: ',code('/git setup BRANCH URL TOKEN')]));
  if(status)blocks.push({type:'footer',text:status});
  return {blocks};
}
