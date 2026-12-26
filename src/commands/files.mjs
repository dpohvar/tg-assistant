import {syntaxError} from './arguments.mjs';

// /browse, its shortcuts /git and /temp, and the former file commands. Only /browse and
// /git setup act; every other form opens the matching screen and names its button.
const FORMER={
  ls:'Folders open in /browse.',cat:'Files open in /browse.',download:'Press “Download”.',upload:'Press “Upload”.',edit:'Press “Edit”, or “New file” in a folder.',
  mv:'Press “Cut” and then “Move here” in another folder, or “Rename”.',rm:'Press “Delete”.',
};
const GIT={changes:'',sync:'Subcommands were replaced by buttons. Press “Sync”.'},TEMP={status:'',cleanup:'Subcommands were replaced by buttons. Press “Clean up old files”.'};
export const fileSections=new Set(['browse','git','temp',...Object.keys(FORMER)]);

export async function handleFiles({section,parts,botId,m,group,requireAdmin,browse,drop}){
  requireAdmin();
  if(botId==='master'||!browse)throw syntaxError('Browse is available only for child bots.');
  if(['git','temp'].includes(section)&&group)throw syntaxError('This command is available only in a private chat.');
  const [word]=parts;
  if(section==='browse'){
    if(parts.length>1)throw syntaxError('Use /browse [PATH]. Put a path with spaces in a code format.');
    await browse.open(botId,m,word??'.');return true;
  }
  if(section==='git'){
    if(word==='setup'&&parts.length>1){await browse.open(botId,m,'.',{setup:parts.slice(1),drop});return true;}
    if(word!==undefined&&word!=='setup'&&!Object.hasOwn(GIT,word))throw syntaxError('Use /git or /git setup BRANCH [URL [TOKEN]].');
    await browse.open(botId,m,'.',{screen:'git',hint:GIT[word]??''});return true;
  }
  if(section==='temp'){
    if(parts.length>1||word!==undefined&&!Object.hasOwn(TEMP,word))throw syntaxError('Use /temp.');
    await browse.open(botId,m,'.temp',{hint:TEMP[word]??''});return true;
  }
  await browse.open(botId,m,word??'.',{nearest:true,hint:`/${section} was replaced by /browse. ${FORMER[section]}`});return true;
}
