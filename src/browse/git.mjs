import path from 'node:path';
import {gitAuth,gitChanges,gitSync} from '../git/operations.mjs';
import {parseGitSetup} from '../git/setup.mjs';

// Git of one bot directory for the Browse screens. Token values stay inside this module.
export function createGitAccess({db,config,setup}){
  const stored=botId=>db.sql.prepare('SELECT * FROM git_settings WHERE botId=?').get(botId);
  const options=(botId,row)=>({root:path.join(config.botsDir,botId),configured:Boolean(row),branch:row?.branch});
  return {
    async read(botId){
      const row=stored(botId);if(!row)return {configured:false};
      return {configured:true,branch:row.branch,remote:row.remoteUrl,token:Boolean(row.secretRef),...await gitChanges(options(botId,row))};
    },
    sync(botId,message){const row=stored(botId);return gitSync({...options(botId,row),env:gitAuth(row?.secretRef)},message);},
    parse:(botId,parts)=>parseGitSetup(parts,stored(botId)),
    setup:(botId,{branch,remote,token})=>setup(botId,[branch,remote,...(token?[token]:[])],stored(botId)),
  };
}
