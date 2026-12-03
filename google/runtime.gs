const PROFILE_SQL_ROOT='https://raw.githubusercontent.com/wayoki/itmoguessr.bot/45f5ebb64d6923e0b56bfe2f8b96c63f7c909c0b/google/dist/';
const PROFILE_SQL_SHA='df8da4213967e4bf804e0fbddb235060544a7ef1d1ef783310a182b81e8da9a1';
function profileHash_(text){return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,String(text),Utilities.Charset.UTF_8).map(x=>(x&255).toString(16).padStart(2,'0')).join('');}
function profileEqual_(a,b){if(!a||!b)return false;const x=profileHash_(a),y=profileHash_(b);let diff=0;for(let i=0;i<x.length;i++)diff|=x.charCodeAt(i)^y.charCodeAt(i);return diff===0;}
function profileDrive_(method,path,body,mime){
  const options={method,muteHttpExceptions:true,headers:{Authorization:'Bearer '+ScriptApp.getOAuthToken()}};
  if(body!==undefined){options.payload=mime==='application/json'?JSON.stringify(body):body;options.contentType=mime||'text/plain';}
  let r;try{r=UrlFetchApp.fetch('https://www.googleapis.com/'+path,options);}catch(_){throw new Error('Private storage unavailable');}
  if(r.getResponseCode()<200||r.getResponseCode()>=300){let reason='unknown';try{const e=JSON.parse(r.getContentText()).error;const value=e.errors?.[0]?.reason||e.status;if(/^[A-Za-z_]+$/.test(value||''))reason=value;}catch(_){}throw new Error('Private storage HTTP '+r.getResponseCode()+' ('+reason+')');}return r;
}
function profileRead_(id){return profileDrive_('get','drive/v3/files/'+encodeURIComponent(id)+'?alt=media').getContentText();}
function profileWrite_(id,text){profileDrive_('patch','upload/drive/v3/files/'+encodeURIComponent(id)+'?uploadType=media',text);}
function profileCreate_(name,parent,text,folder){const meta={name,mimeType:folder?'application/vnd.google-apps.folder':'text/plain'};if(parent)meta.parents=[parent];const f=JSON.parse(profileDrive_('post','drive/v3/files',meta,'application/json').getContentText());if(text!==undefined)profileWrite_(f.id,text);return f.id;}
function profilePrivate_(id,parent,folder){
  const path='drive/v3/files/'+encodeURIComponent(id);
  const f=JSON.parse(profileDrive_('get',path+'?fields=ownedByMe,trashed,mimeType,parents,driveId').getContentText());
  if(!f.ownedByMe||f.trashed||f.driveId||(folder&&f.mimeType!=='application/vnd.google-apps.folder')||(parent&&(!f.parents||f.parents.length!==1||f.parents[0]!==parent)))throw new Error('Storage access changed');
  const p=JSON.parse(profileDrive_('get',path+'/permissions?fields=permissions(type,role),nextPageToken&pageSize=100').getContentText());
  if(p.nextPageToken||p.permissions?.length!==1||p.permissions[0].type!=='user'||p.permissions[0].role!=='owner')throw new Error('Storage is shared');
}
function profileTelegram_(env,method,body){
  let r;try{r=UrlFetchApp.fetch('https://api.telegram.org/bot'+env.BOT_TOKEN+'/'+method,{method:'post',contentType:'application/json',payload:JSON.stringify(body),muteHttpExceptions:true});}catch(_){throw new Error('Telegram unavailable');}
  let data;try{data=JSON.parse(r.getContentText());}catch(_){throw new Error('Telegram response unconfirmed');}
  if(!data.ok)throw new Error('Telegram HTTP '+(data.error_code||r.getResponseCode()));return data.result;
}
function profileSql_(){
  const p=PropertiesService.getScriptProperties(),id=p.getProperty('SQLITE_FILE_ID');if(!id)throw new Error('Run initializeProfile first');
  const cache=CacheService.getScriptCache(),prefix='profile-sql:',keys=Array.from({length:61},(_,i)=>prefix+i),parts=cache.getAll(keys);
  let text=keys.every(k=>typeof parts[k]==='string')?keys.map(k=>parts[k]).join(''):'';
  if(profileHash_(text)!==PROFILE_SQL_SHA){text=profileRead_(id);if(profileHash_(text)!==PROFILE_SQL_SHA)throw new Error('SQLite integrity check failed');const values={};keys.forEach((k,i)=>values[k]=text.slice(i*24000,(i+1)*24000));try{cache.putAll(values,21600);}catch(_){}}
  return eval(text+'\nloadGoogleSqlite();');
}
function initializeProfile(){
  const p=PropertiesService.getScriptProperties(),env=p.getProperties();
  if(!env.BOT_TOKEN)throw new Error('Вставь токен нового бота в свойство BOT_TOKEN.');
  const me=profileTelegram_(env,'getMe',{});if(me.username!=='itmoguessr_profile_bot')throw new Error('Expected @itmoguessr_profile_bot');
  if(!env.REGISTRATION_FILE_ID){
    const r=UrlFetchApp.fetch(PROFILE_SQL_ROOT+'sqlite.js.gz'),text=Utilities.ungzip(r.getBlob()).getDataAsString();if(profileHash_(text)!==PROFILE_SQL_SHA)throw new Error('SQLite integrity check failed');
    const folder=profileCreate_('ITMOGUESSR Profile — private',null,undefined,true),sqlId=profileCreate_('sqlite.js',folder,text);
    const SQL=eval(text+'\nloadGoogleSqlite();'),db=new SQL.Database();db.run(PROFILE_SCHEMA);db.run('CREATE TABLE IF NOT EXISTS profile_updates(id INTEGER PRIMARY KEY,updated INTEGER NOT NULL)');
    const dataId=profileCreate_('profile.sqlite.base64',folder,Utilities.base64Encode(Array.from(db.export(),x=>x>127?x-256:x)));db.close();
    p.setProperties({REGISTRATION_FOLDER_ID:folder,REGISTRATION_FILE_ID:dataId,SQLITE_FILE_ID:sqlId,PROFILE_BOT_USERNAME:me.username,PROFILE_BOT_ID:String(me.id),REGISTRATION_ENABLED:'false',PROFILE_ACTIVE:'false',WEBHOOK_SECRET:Utilities.getUuid()+Utilities.getUuid(),IMPORT_SECRET:Utilities.getUuid()+Utilities.getUuid()});
  }
  if(!p.getProperty('PROFILE_ACCESS_KEY'))p.setProperty('PROFILE_ACCESS_KEY',Utilities.getUuid()+Utilities.getUuid());
  console.log('Profile initialized. No webhook changed. Transfer key (one use): '+p.getProperty('IMPORT_SECRET'));
}
function withProfile_(action){
  const lock=LockService.getScriptLock();if(!lock.tryLock(20000))throw new Error('Profile busy; retry');let sqlite;
  try{
    const env=PropertiesService.getScriptProperties().getProperties();profilePrivate_(env.REGISTRATION_FOLDER_ID,null,true);profilePrivate_(env.REGISTRATION_FILE_ID,env.REGISTRATION_FOLDER_ID,false);
    const SQL=profileSql_();sqlite=new SQL.Database(Uint8Array.from(Utilities.base64Decode(profileRead_(env.REGISTRATION_FILE_ID))));sqlite.run(PROFILE_SCHEMA);sqlite.run('CREATE TABLE IF NOT EXISTS profile_updates(id INTEGER PRIMARY KEY,updated INTEGER NOT NULL)');
    const persist=bytes=>{const text=Utilities.base64Encode(Array.from(bytes,x=>x>127?x-256:x));if(text.length>8000000)throw new Error('Profile storage full');profileWrite_(env.REGISTRATION_FILE_ID,text);profilePublishMembership_(sqlite,env);};
    env.REGISTRATION_DB=new GoogleDatabase(sqlite,persist,false);env.REGISTRATION_STORAGE_VERIFIED=true;
    return action({env,sqlite,persist,SQL});
  }finally{if(sqlite)sqlite.close();lock.releaseLock();}
}
function profilePublishMembership_(sqlite,env){
  const p=PropertiesService.getScriptProperties(),old=p.getProperties(),next={},changes={};
  // Only consented group-card fields enter the read index; private application fields stay in SQLite.
  const rows=sqlite.exec('SELECT user,status,submitted_at,public_profile,username,name,faculty,course,academic_year,elo,is_itmo FROM registrations')[0]?.values||[];
  for(const [user,status,submitted,isPublic,username,name,faculty,course,year,elo,is_itmo]of rows){
    const expires=env.REGISTRATION_RETENTION_POLICY==='until_withdrawal'||status==='draft'?0:Number(submitted||0)+Number(env.REGISTRATION_RETENTION_DAYS)*86400;
    next['membership:'+user]=JSON.stringify({status,expires});
    if(isPublic===1&&['submitted','approved'].includes(status)&&regUsername(username))next['public-profile:'+regUsername(username)]=JSON.stringify({user,username:regUsername(username),name,is_itmo,faculty,course,academic_year:year,elo,expires});
  }
  for(const [key,value]of Object.entries(next))if(old[key]!==value)changes[key]=value;
  p.setProperty('PUBLIC_PROFILE_INDEX_READY','false');
  if(Object.keys(changes).length)p.setProperties(changes);
  for(const key of Object.keys(old))if((key.startsWith('membership:')||key.startsWith('public-profile:'))&&!Object.hasOwn(next,key))p.deleteProperty(key);
  p.setProperty('MEMBERSHIP_INDEX_READY','true');
  p.setProperty('PUBLIC_PROFILE_INDEX_READY','true');
}
function rebuildProfileReadIndexes(){withProfile_(r=>profilePublishMembership_(r.sqlite,r.env));console.log('Public profile and membership read indexes rebuilt.');}
function profileUpdateRoute_(env,update){
  if(update.callback_query)return /^(reg_course|reg_approve):/.test(update.callback_query.data||'')?'database':'ignore';
  const m=update.message;if(!m?.chat||!Number.isSafeInteger(m.from?.id))return 'ignore';
  const raw=(m.text||'').trim().split(/\s+/)[0],command=raw.startsWith('/')?raw.split('@')[0].toLowerCase():'';
  if(command&&raw.includes('@')&&raw.split('@')[1].toLowerCase()!==(env.PROFILE_BOT_USERNAME||'itmoguessr_profile_bot').toLowerCase())return 'ignore';
  if(m.chat.type!=='private'){
    if(!registrationClubChat(env,m.chat))return 'ignore';
    if(m.new_chat_members?.some(x=>!x.is_bot))return 'database';
    return command==='/info'?'info':'ignore';
  }
  return command==='/info'?'info':'database';
}
function profileInfoReply_(env,message){
  if(!registrationClubChat(env,message.chat))return {text:'Команда /info доступна в общем чате клуба.'};
  if(!registrationConfigured(env))return null;
  const args=(message.text||'').trim().split(/\s+/).slice(1).join(' '),match=/^@([a-z0-9_]{1,32})$/i.exec(args);
  if(!match)return {text:'Использование: /info @username'};
  if(env.PUBLIC_PROFILE_INDEX_READY!=='true')return {text:'Справочник профилей обновляется. Повтори /info чуть позже.'};
  let row;try{row=JSON.parse(env['public-profile:'+match[1].toLowerCase()]||'null');}catch(_){row=null;}
  if(!row||(row.expires&&row.expires<=Math.floor(Date.now()/1000)))return {text:'Информация об участнике не найдена.'};
  let member;
  try{
    member=profileTelegram_(env,'getChatMember',{chat_id:message.chat.id,user_id:row.user});
    if(!member?.user||member.user.id!==row.user||regUsername(member.user.username)!==row.username||!['creator','administrator','member','restricted'].includes(member.status)||(member.status==='restricted'&&!member.is_member))return {text:'Не удалось подтвердить актуальный профиль.'};
  }catch(_){return {text:'Не удалось подтвердить профиль в Telegram. Попробуй позже.'};}
  const course=row.course!=null&&Number.isInteger(row.academic_year)?advancedCourse(row.course,row.academic_year):row.course;
  return registrationInfoCard({...row,course},member.user);
}
function profileFastInfo_(env,update,enteredAt=Date.now()){
  const p=PropertiesService.getScriptProperties();let seen;try{seen=JSON.parse(p.getProperty('PROFILE_INFO_UPDATES')||'[]');}catch(_){seen=[];}
  if(seen.includes(update.update_id))return;
  const started=Date.now(),response=profileInfoReply_(env,update.message),lookupMs=Date.now()-started,sendStarted=Date.now();
  if(response)profileTelegram_(env,'sendMessage',{chat_id:update.message.chat.id,...registrationReplyTo(update.message),...response});
  const trace={route:'info',handler_ms:Date.now()-enteredAt,lookup_ms:lookupMs,send_ms:Date.now()-sendStarted,received_age_ms:Number.isFinite(update.message.date)?Math.max(0,enteredAt-update.message.date*1000):null,total_age_ms:Number.isFinite(update.message.date)?Math.max(0,Date.now()-update.message.date*1000):null,completed_at:new Date().toISOString()};
  p.setProperties({PROFILE_INFO_UPDATES:JSON.stringify([...seen,update.update_id].slice(-64)),PROFILE_INFO_LAST_MS:String(Date.now()-started),PROFILE_INFO_LAST_TRACE:JSON.stringify(trace)});
  console.log(JSON.stringify(trace));
}
function benchmarkProfileInfo(){
  const env=PropertiesService.getScriptProperties().getProperties(),key=Object.keys(env).find(x=>x.startsWith('public-profile:')&&JSON.parse(env[x]).username);
  if(!key)throw new Error('Public profile index is empty');
  const row=JSON.parse(env[key]),started=Date.now(),response=profileInfoReply_(env,{chat:{id:env.REGISTRATION_INFO_CHAT,type:'supergroup'},text:'/info @'+row.username});
  console.log(JSON.stringify({route:'info',duration_ms:Date.now()-started,profileFound:response?.parse_mode==='HTML'&&Boolean(response.text.includes('tg://user?id=')),databaseOpened:false}));
}
function profileMembership_(body){
  const p=PropertiesService.getScriptProperties();
  if(!profileEqual_(body.key,p.getProperty('PROFILE_ACCESS_KEY'))||p.getProperty('PROFILE_ACTIVE')!=='true'||p.getProperty('MEMBERSHIP_INDEX_READY')!=='true')throw new Error('Access check unavailable');
  if(!Number.isSafeInteger(body.user)||body.user<=0||typeof body.request_id!=='string'||body.request_id.length>100)throw new Error('Invalid membership request');
  let record;try{record=JSON.parse(p.getProperty('membership:'+body.user)||'null');}catch(_){record=null;}
  const expired=record?.expires&&record.expires<=Math.floor(Date.now()/1000),status=!record||expired?'unregistered':record.status;
  return {ok:true,user:body.user,request_id:body.request_id,status,verified:status==='approved'};
}
function importProfile_(body){
  const p=PropertiesService.getScriptProperties();if(!profileEqual_(body.key,p.getProperty('IMPORT_SECRET'))||p.getProperty('IMPORT_COMPLETE')==='true')throw new Error('Transfer not authorized');
  return withProfile_(r=>{
    if(p.getProperty('IMPORT_COMPLETE')==='true'||!profileEqual_(body.key,p.getProperty('IMPORT_SECRET')))throw new Error('Transfer already completed');
    if(r.sqlite.exec('SELECT COUNT(*) FROM registrations')[0].values[0][0])throw new Error('Destination is not empty');
    const incoming=new r.SQL.Database(Uint8Array.from(Utilities.base64Decode(body.snapshot)));
    try{
      const tables=incoming.exec("SELECT name FROM sqlite_master WHERE type='table'")[0]?.values.map(x=>x[0])||[];
      if(tables.some(x=>!['registrations','registration_starts','registration_welcomes','sqlite_sequence'].includes(x)))throw new Error('Unexpected transfer tables');
      incoming.run(PROFILE_SCHEMA);
      const count=incoming.exec('SELECT COUNT(*) FROM registrations')[0].values[0][0];
      incoming.run("UPDATE registrations SET last_message=0,screenshot_file_id=NULL,screenshot_message=NULL,admin_photo=NULL,admin_card=NULL,photo_delivery='sent',card_delivery=CASE WHEN status='submitted' THEN 'ready' ELSE 'sent' END,cleanup_state=CASE WHEN screenshot_file_id IS NOT NULL THEN 'manual' ELSE cleanup_state END");
      incoming.run('CREATE TABLE IF NOT EXISTS profile_updates(id INTEGER PRIMARY KEY,updated INTEGER NOT NULL)');
      const config={};for(const [key,value]of Object.entries(body.config||{}))if(key==='ADMIN_IDS'||/^REGISTRATION_(CHAT_URL|INFO_CHAT|CHANNEL_URL|DISCORD_URL|PRIVACY_NOTICE|RETENTION_POLICY|SCREENSHOT_POLICY|RETENTION_DAYS|SCREENSHOT_HOURS|PROCESSING_CONFIRMED|ENABLED)$/.test(key))config[key]=String(value);
      if(!registrationConfigured({...r.env,...config}))throw new Error('Registration configuration is incomplete');
      profileCreate_('profile-before-import.base64',r.env.REGISTRATION_FOLDER_ID,profileRead_(r.env.REGISTRATION_FILE_ID));
      r.persist(incoming.export());p.setProperties({...config,REGISTRATION_REQUIRED:'false',IMPORT_COMPLETE:'true',MIGRATED_COUNT:String(count)});profilePublishMembership_(incoming,{...r.env,...config});p.deleteProperty('IMPORT_SECRET');
      return {ok:true,registrations:count,access_key:p.getProperty('PROFILE_ACCESS_KEY')};
    }finally{incoming.close();}
  });
}
function activateProfile(){
  const p=PropertiesService.getScriptProperties();if(p.getProperty('IMPORT_COMPLETE')!=='true')throw new Error('Transfer registrations before activation');
  const url=p.getProperty('PROFILE_WEB_APP_URL')||ScriptApp.getService().getUrl();if(!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(url))throw new Error('Set PROFILE_WEB_APP_URL to the deployed web app /exec URL');
  const env=p.getProperties();const me=profileTelegram_(env,'getMe',{});if(me.username!=='itmoguessr_profile_bot')throw new Error('Unexpected bot');
  profileTelegram_(env,'getChat',{chat_id:String(env.ADMIN_IDS).split(/[,\s]+/).find(Boolean)});
  let chatReady=false;
  try{const member=profileTelegram_(env,'getChatMember',{chat_id:env.REGISTRATION_INFO_CHAT,user_id:me.id});chatReady=['administrator','creator'].includes(member.status);}catch(error){if(!/^Telegram HTTP (400|403)$/.test(error.message))throw error;}
  p.setProperty('PROFILE_CHAT_READY',String(chatReady));
  profileTelegram_(env,'setMyCommands',{commands:[{command:'register',description:'Регистрация в клубе'},{command:'info',description:'Информация об участнике'},{command:'cancel',description:'Отменить незавершённую анкету'},{command:'privacy',description:'Условия обработки анкеты'}]});
  profileTelegram_(env,'setWebhook',{url:url+'?key='+encodeURIComponent(env.WEBHOOK_SECRET),max_connections:1,drop_pending_updates:false,allowed_updates:['message','callback_query']});
  p.setProperty('PROFILE_ACTIVE','true');if(!ScriptApp.getProjectTriggers().some(x=>x.getHandlerFunction()==='profileMaintenance'))ScriptApp.newTrigger('profileMaintenance').timeBased().everyHours(1).create();
  verifyProfile();if(!chatReady)console.log('Регистрация и API включены. Для /info и приветствий добавь @itmoguessr_profile_bot администратором общего чата и повтори activateProfile.');
}
function profileMaintenance(){if(PropertiesService.getScriptProperties().getProperty('PROFILE_ACTIVE')!=='true')return;withProfile_(r=>{registrationMaintenance(r.env,profileTelegram_);r.env.REGISTRATION_DB.prepare('DELETE FROM profile_updates WHERE updated<?').bind(Math.floor(Date.now()/1000)-604800).run();});}
function verifyProfile(){withProfile_(r=>{const me=profileTelegram_(r.env,'getMe',{}),hook=profileTelegram_(r.env,'getWebhookInfo',{});console.log(JSON.stringify({username:me.username,active:r.env.PROFILE_ACTIVE==='true',chatReady:r.env.PROFILE_CHAT_READY==='true',registrations:r.sqlite.exec('SELECT COUNT(*) FROM registrations')[0].values[0][0],pendingUpdates:hook.pending_update_count,lastError:hook.last_error_message||null}));});}
function doGet(){const p=PropertiesService.getScriptProperties();return ContentService.createTextOutput(JSON.stringify({service:'itmoguessr-profile',ready:Boolean(p.getProperty('REGISTRATION_FILE_ID')),active:p.getProperty('PROFILE_ACTIVE')==='true'})).setMimeType(ContentService.MimeType.JSON);}
function doPost(event){
  const enteredAt=Date.now();
  let body;try{body=JSON.parse(event.postData.contents);}catch(_){throw new Error('Invalid request');}
  if(body.action==='import-profile')return ContentService.createTextOutput(JSON.stringify(importProfile_(body))).setMimeType(ContentService.MimeType.JSON);
  if(body.action==='membership')return ContentService.createTextOutput(JSON.stringify(profileMembership_(body))).setMimeType(ContentService.MimeType.JSON);
  const p=PropertiesService.getScriptProperties();if(p.getProperty('PROFILE_ACTIVE')!=='true'||!profileEqual_(event.parameter?.key,p.getProperty('WEBHOOK_SECRET')))throw new Error('Forbidden');
  if(!Number.isSafeInteger(body.update_id))throw new Error('Invalid update');
  const env=p.getProperties(),route=profileUpdateRoute_(env,body);
  if(route==='ignore')return HtmlService.createHtmlOutput('OK');
  if(route==='info'){profileFastInfo_(env,body,enteredAt);return HtmlService.createHtmlOutput('OK');}
  return withProfile_(r=>{
    if(r.env.REGISTRATION_DB.prepare('SELECT 1 FROM profile_updates WHERE id=?').bind(body.update_id).first())return HtmlService.createHtmlOutput('OK');
    const response=profileUpdate(r.env,body,profileTelegram_);if(response){const payload={...response},method=payload.method;delete payload.method;profileTelegram_(r.env,method,payload);}
    r.env.REGISTRATION_DB.prepare('INSERT INTO profile_updates VALUES(?,?)').bind(body.update_id,Math.floor(Date.now()/1000)).run();
    return HtmlService.createHtmlOutput('OK');
  });
}
