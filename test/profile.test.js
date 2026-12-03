import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {profileUpdate} from '../index.js';
import {registrationConfigured} from '../registration.js';
import initSqlJs from 'sql.js/dist/sql-asm.js';
import {createHash} from 'node:crypto';

const schema=readFileSync(new URL('../registration.sql',import.meta.url),'utf8');
function fixture(){
 const sql=new DatabaseSync(':memory:');sql.exec(schema);let mid=1;const sent=[];
 const adapter={prepare(query){return {bind(...values){return {first(key){const row=sql.prepare(query).get(...values);return row?(key?row[key]:row):null;},all(){return {results:sql.prepare(query).all(...values)};},run(){return sql.prepare(query).run(...values);}};}};},batch(list){sql.exec('BEGIN');try{const results=list.map(x=>x.run());sql.exec('COMMIT');return results;}catch(e){sql.exec('ROLLBACK');throw e;}}};
 const env={REGISTRATION_DB:adapter,REGISTRATION_STORAGE_VERIFIED:true,REGISTRATION_ENABLED:'true',REGISTRATION_PROCESSING_CONFIRMED:'v2',REGISTRATION_PRIVACY_NOTICE:'Тестовая политика и контакт.',REGISTRATION_RETENTION_POLICY:'until_withdrawal',REGISTRATION_SCREENSHOT_POLICY:'after_approval',REGISTRATION_INFO_CHAT:'-10010',REGISTRATION_CHAT_URL:'https://t.me/test_club',REGISTRATION_CHANNEL_URL:'https://t.me/test_channel',REGISTRATION_DISCORD_URL:'https://discord.gg/test',ADMIN_IDS:'1,9'};
 Object.defineProperty(env,'DB',{get(){throw new Error('Profile must never open game data');}});
 const send=async(e,method,body)=>{sent.push({method,body});if(method==='getChatMember')return {user:{id:body.user_id,username:'test_'+body.user_id},status:'member'};return {message_id:sent.length+100};};
 const message=(text,user=2,extra={})=>({message_id:mid++,chat:{id:user,type:'private'},from:{id:user,username:'test_'+user},text,...extra});
 const route=(m)=>profileUpdate(env,{update_id:m.message_id,message:m},send);
 const complete=async(user=2,itmo=true)=>{for(const text of ['/start',itmo?'000002':'-','Аня',...(itmo?['ФИТИП','3']:[]),'-'])await route(message(text,user));if(itmo)await route(message('',user,{photo:[{file_id:'new-profile-photo'}]}));return sql.prepare('SELECT * FROM registrations WHERE user=?').get(user);};
 return {sql,env,sent,send,message,route,complete};
}
test('complete student registration and approval use only the profile database',async()=>{
 const f=fixture(),row=await f.complete();assert.equal(row.status,'submitted');assert.equal(f.sent.filter(x=>x.method==='sendPhoto').length,1);
 const result=await profileUpdate(f.env,{callback_query:{id:'approve',data:'reg_approve:'+row.id,from:{id:1},message:{message_id:row.admin_card,chat:{id:1,type:'private'},photo:[{}]}}},f.send);
 assert.match(result.text,/Добавлен/);assert.equal(f.sql.prepare('SELECT status FROM registrations').get().status,'approved');assert.equal(f.sql.prepare('SELECT screenshot_file_id FROM registrations').get().screenshot_file_id,null);
});
test('guest registration skips faculty and screenshot, /start resumes approved status',async()=>{
 const f=fixture(),row=await f.complete(2,false);assert.equal(row.status,'approved');assert.equal(row.isu,null);assert.equal(f.sent.some(x=>x.method==='sendPhoto'),false);
 assert.match((await f.route(f.message('/start'))).text,/одобрена/);assert.equal(f.sql.prepare('SELECT COUNT(*) AS n FROM registrations').get().n,1);
});
test('game commands and map points redirect without opening any game database',async()=>{
 const f=fixture();for(const text of ['/add','/top','/weekly','/monthly','/rating','/status'])assert.match((await f.route(f.message(text))).text,/https:\/\/t.me\/itmoguessr_bot/);
 assert.match((await f.route(f.message('',2,{location:{latitude:0,longitude:0}}))).text,/игровом/);
});
test('/info supports the new bot mention and excludes ISU and screenshot from group responses',async()=>{
 const f=fixture();await f.complete();const reply=await f.route(f.message('/info@itmoguessr_profile_bot @test_2',3,{chat:{id:-10010,type:'supergroup'}}));
 assert.match(reply.text,/ФИТИП/);assert.ok(!reply.text.includes('000002'));assert.ok(!reply.text.includes('new-profile-photo'));
 assert.equal(reply.parse_mode,'HTML');assert.match(reply.text,/<a href="tg:\/\/user\?id=2">Аня<\/a>/);assert.ok(reply.reply_parameters.message_id>0);
 assert.equal(await f.route(f.message('/info@other_bot @test_2',3,{chat:{id:-10010,type:'supergroup'}})),null);
});
test('unavailable configuration fails closed for registration; game routing stays independent',async()=>{
 const f=fixture();f.env.REGISTRATION_ENABLED='false';assert.equal(registrationConfigured(f.env),false);assert.match((await f.route(f.message('/start'))).text,/Не присылай/);
 assert.match((await f.route(f.message('/add'))).text,/игровом/);assert.equal(f.sql.prepare('SELECT COUNT(*) AS n FROM registrations').get().n,0);
});
test('registration cancellation removes only an unfinished draft',async()=>{
 const f=fixture();await f.route(f.message('/start'));await f.route(f.message('000002'));assert.match((await f.route(f.message('/cancel'))).text,/удалена/);assert.equal(f.sql.prepare('SELECT COUNT(*) AS n FROM registrations').get().n,0);
});
test('generated Apps Script contains no game runtime or upload-session query',()=>{
 const code=readFileSync(new URL('../dist/Code.gs',import.meta.url),'utf8');assert.ok(!code.includes('location_upload_sessions'));assert.ok(!code.includes('function googleRuntime_'));new vm.Script(code);
});
test('storage failures expose only the Google reason, without response bodies or credentials',()=>{
 const context=vm.createContext({ScriptApp:{getOAuthToken:()=> 'private-oauth'},UrlFetchApp:{fetch:()=>({getResponseCode:()=>403,getContentText:()=>JSON.stringify({error:{errors:[{reason:'storageQuotaExceeded'}],message:'private-user-data'}})})}});
 vm.runInContext(readFileSync(new URL('../dist/Code.gs',import.meta.url),'utf8'),context);
 assert.throws(()=>context.profileDrive_('get','drive/v3/files/test'),/^Error: Private storage HTTP 403 \(storageQuotaExceeded\)$/);
});
test('editor activation uses the configured production deployment and rejects a dev URL',()=>{
 const production='https://script.google.com/macros/s/test-deployment/exec';
 const props=new Map([['IMPORT_COMPLETE','true'],['ADMIN_IDS','1'],['REGISTRATION_INFO_CHAT','-10010'],['WEBHOOK_SECRET','test-secret']]);
 const calls=[];
 const context=vm.createContext({console:{log:()=>{}},PropertiesService:{getScriptProperties:()=>({getProperty:k=>props.get(k),getProperties:()=>Object.fromEntries(props),setProperty:(k,v)=>props.set(k,v)})},ScriptApp:{getService:()=>({getUrl:()=>production.replace('/exec','/dev')}),getProjectTriggers:()=>[{getHandlerFunction:()=> 'profileMaintenance'}]},testCalls:calls,groupMissing:false});
 vm.runInContext(readFileSync(new URL('../dist/Code.gs',import.meta.url),'utf8')+"\nprofileTelegram_=(env,method,body)=>{testCalls.push({method,body});if(method==='getChatMember'&&groupMissing)throw Error('Telegram HTTP 400');return method==='getMe'?{username:'itmoguessr_profile_bot',id:10}:method==='getChatMember'?{status:'administrator'}:{}};verifyProfile=()=>{};",context);
 assert.throws(()=>context.activateProfile(),/PROFILE_WEB_APP_URL/);assert.equal(calls.length,0);
 props.set('PROFILE_WEB_APP_URL',production);context.activateProfile();
 assert.equal(calls.find(x=>x.method==='setWebhook').body.url,production+'?key=test-secret');assert.equal(props.get('PROFILE_ACTIVE'),'true');assert.equal(props.get('PROFILE_CHAT_READY'),'true');
 context.groupMissing=true;context.activateProfile();assert.equal(props.get('PROFILE_ACTIVE'),'true');assert.equal(props.get('PROFILE_CHAT_READY'),'false');
});
test('one-use migration preserves statuses and fields while removing old bot message and file IDs',async()=>{
 const SQL=await initSqlJs(),source=new SQL.Database();source.run(schema);
 source.run("INSERT INTO registrations(user,id,isu,name,status,step,last_message,created,updated,screenshot_file_id,screenshot_message,admin_photo,admin_card,screenshot_at) VALUES(2,'student','000002','Аня','submitted','done',900,1,1,'old-bot-photo',901,902,902,1)");
 source.run("INSERT INTO registrations(user,id,name,status,step,last_message,created,updated) VALUES(3,'guest','Гость','approved','done',800,1,1),(4,'draft','Черновик','draft','name',700,1,1)");
 const props=new Map([['IMPORT_SECRET','one-use-test'],['PROFILE_ACCESS_KEY','test-api-key']]);const f=fixture();let saved;
 const destination=new SQL.Database();destination.run(schema);
 const context=vm.createContext({PropertiesService:{getScriptProperties:()=>({getProperties:()=>Object.fromEntries(props),getProperty:k=>props.get(k),setProperty:(k,v)=>props.set(k,v),setProperties:values=>Object.entries(values).forEach(([k,v])=>props.set(k,v)),deleteProperty:k=>props.delete(k)})},
  Utilities:{DigestAlgorithm:{SHA_256:'sha256'},Charset:{UTF_8:'utf8'},computeDigest:(alg,s)=>Array.from(createHash('sha256').update(s).digest()),base64Decode:s=>Array.from(Buffer.from(s,'base64'))},
  profileTestRuntime:{env:f.env,SQL,sqlite:destination,persist:bytes=>{saved=bytes;}}});
 vm.runInContext(readFileSync(new URL('../dist/Code.gs',import.meta.url),'utf8')+'\nwithProfile_=action=>action(profileTestRuntime);profileCreate_=()=>"private-backup";profileRead_=()=>"";',context);
 const payload={key:'one-use-test',snapshot:Buffer.from(source.export()).toString('base64'),config:f.env};
 const result=context.importProfile_(payload);assert.equal(result.registrations,3);
 const imported=new SQL.Database(saved),rows=imported.exec('SELECT user,name,status,last_message,screenshot_file_id,screenshot_message,admin_photo,admin_card,card_delivery FROM registrations ORDER BY user')[0].values;
 assert.deepEqual(rows[0],[2,'Аня','submitted',0,null,null,null,null,'ready']);assert.equal(rows[1][2],'approved');assert.equal(rows[2][2],'draft');
 assert.equal(props.get('IMPORT_SECRET'),undefined);assert.equal(props.get('IMPORT_COMPLETE'),'true');assert.throws(()=>context.importProfile_(payload),/authorized/);
 props.set('PROFILE_ACTIVE','true');const check=user=>context.profileMembership_({key:'test-api-key',user,request_id:'check-test'});
 assert.equal(check(2).verified,false);assert.equal(check(3).verified,true);assert.equal(check(4).verified,false);assert.equal(check(999).status,'unregistered');assert.throws(()=>context.profileMembership_({key:'wrong',user:3,request_id:'bad'}),/unavailable/);
 source.close();destination.close();imported.close();
});
