// Legacy loader. Production now deploys dist/Code.gs directly, without remote code fetches.
const PROFILE_CODE_COMMIT = '170b65d7c64af540835e16616e1ebd150bdf993a';
const PROFILE_CODE_SHA = 'dde60482102b912c859110844192abedb056757aebf3441e2da8184e06bd8824';
function runProfile_(name, event) {
  const cache=CacheService.getScriptCache(),key='profile-code:'+PROFILE_CODE_COMMIT;
  let source=cache.get(key);
  const digest=text=>Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,text,Utilities.Charset.UTF_8).map(x=>(x&255).toString(16).padStart(2,'0')).join('');
  if(!source||digest(source)!==PROFILE_CODE_SHA){
    source=UrlFetchApp.fetch('https://raw.githubusercontent.com/wayoki/itmoguessr-profile-bot/'+PROFILE_CODE_COMMIT+'/dist/Code.gs').getContentText();
    if(digest(source)!==PROFILE_CODE_SHA)throw new Error('Profile source integrity check failed');
    try{cache.put(key,source,21600);}catch(_){}
  }
  const handlers=eval('(function(){'+source+'\nreturn {initializeProfile,activateProfile,profileMaintenance,verifyProfile,rebuildProfileReadIndexes,benchmarkProfileInfo,doGet,doPost};})()');
  return handlers[name](event);
}
function initializeProfile(){return runProfile_('initializeProfile');}
function activateProfile(){return runProfile_('activateProfile');}
function profileMaintenance(){return runProfile_('profileMaintenance');}
function verifyProfile(){return runProfile_('verifyProfile');}
function rebuildProfileReadIndexes(){return runProfile_('rebuildProfileReadIndexes');}
function benchmarkProfileInfo(){return runProfile_('benchmarkProfileInfo');}
function doGet(e){return runProfile_('doGet',e);}
function doPost(e){
  // Ordinary group chat never needs to load the registration runtime or its database.
  let update;try{update=JSON.parse(e.postData.contents);}catch(_){return runProfile_('doPost',e);}
  const m=update.message;
  if(m&&['group','supergroup','channel'].includes(m.chat?.type)&&!m.new_chat_members?.some(x=>!x.is_bot)&&!/^\/info(?:@itmoguessr_profile_bot)?(?:\s|$)/i.test((m.text||'').trim()))return HtmlService.createHtmlOutput('OK');
  return runProfile_('doPost',e);
}
