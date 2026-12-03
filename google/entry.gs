const PROFILE_CODE_COMMIT = 'd0675f13f407070fff9ac3710fbd245b3c16b9e2';
const PROFILE_CODE_SHA = 'b2aecf7ac21c0b917c6c2874e4257690b541569fb43a28a00d232a35418b8fe9';
function runProfile_(name, event) {
  const cache=CacheService.getScriptCache(),key='profile-code:'+PROFILE_CODE_COMMIT;
  let source=cache.get(key);
  const digest=text=>Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,text,Utilities.Charset.UTF_8).map(x=>(x&255).toString(16).padStart(2,'0')).join('');
  if(!source||digest(source)!==PROFILE_CODE_SHA){
    source=UrlFetchApp.fetch('https://raw.githubusercontent.com/wayoki/itmoguessr-profile-bot/'+PROFILE_CODE_COMMIT+'/dist/Code.gs').getContentText();
    if(digest(source)!==PROFILE_CODE_SHA)throw new Error('Profile source integrity check failed');
    try{cache.put(key,source,21600);}catch(_){}
  }
  const handlers=eval('(function(){'+source+'\nreturn {initializeProfile,activateProfile,profileMaintenance,verifyProfile,doGet,doPost};})()');
  return handlers[name](event);
}
function initializeProfile(){return runProfile_('initializeProfile');}
function activateProfile(){return runProfile_('activateProfile');}
function profileMaintenance(){return runProfile_('profileMaintenance');}
function verifyProfile(){return runProfile_('verifyProfile');}
function doGet(e){return runProfile_('doGet',e);}
function doPost(e){return runProfile_('doPost',e);}
