import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import initSqlJs from 'sql.js/dist/sql-asm.js';

const code=readFileSync(new URL('../dist/Code.gs',import.meta.url),'utf8');
function fixture(){
 const properties=new Map(Object.entries({BOT_TOKEN:'test-token',WEBHOOK_SECRET:'test-hook',PROFILE_ACTIVE:'true',PROFILE_BOT_USERNAME:'itmoguessr_profile_bot',REGISTRATION_ENABLED:'true',REGISTRATION_PROCESSING_CONFIRMED:'v2',REGISTRATION_PRIVACY_NOTICE:'Test notice',REGISTRATION_RETENTION_POLICY:'until_withdrawal',REGISTRATION_SCREENSHOT_POLICY:'after_approval',REGISTRATION_INFO_CHAT:'-10010',REGISTRATION_CHAT_URL:'https://t.me/test_club',REGISTRATION_CHANNEL_URL:'https://t.me/test_channel',REGISTRATION_DISCORD_URL:'https://discord.gg/test',ADMIN_IDS:'1',PUBLIC_PROFILE_INDEX_READY:'true'}));
 const calls=[];
 const context=vm.createContext({console:{log:()=>{}},PropertiesService:{getScriptProperties:()=>({getProperty:k=>properties.get(k),getProperties:()=>Object.fromEntries(properties),setProperty:(k,v)=>properties.set(k,v),setProperties:values=>Object.entries(values).forEach(([k,v])=>properties.set(k,v)),deleteProperty:k=>properties.delete(k)})},Utilities:{DigestAlgorithm:{SHA_256:'sha256'},Charset:{UTF_8:'utf8'},computeDigest:(alg,s)=>Array.from(createHash('sha256').update(s).digest())},HtmlService:{createHtmlOutput:s=>({body:s})},UrlFetchApp:{fetch:(url,options)=>{
  assert.ok(url.startsWith('https://api.telegram.org/bottest-token/'),'Only Telegram may be queried, never Drive');
  const method=url.split('/').at(-1),body=JSON.parse(options.payload);calls.push({method,body});
  const result=method==='getChatMember'?{user:{id:2,username:'test_user',first_name:'Тест <&>',last_name:'Ник'},status:'member'}:{message_id:100};
  return {getContentText:()=>JSON.stringify({ok:true,result})};
 }}});
 vm.runInContext(code+"\nwithProfile_=()=>{throw Error('Database must not open for info or chat noise')};",context);
 const card={user:2,username:'test_user',name:'Аня',faculty:'ФИТИП',course:'2',academic_year:2026,elo:1000,expires:0};
 properties.set('public-profile:test_user',JSON.stringify(card));
 const post=(text,extra={})=>context.doPost({parameter:{key:'test-hook'},postData:{contents:JSON.stringify({update_id:100,message:{message_id:10,from:{id:1087968824,is_bot:true},chat:{id:-10010,type:'supergroup'},text,...extra}})}});
 return {context,properties,calls,card,post};
}
test('/info reads only the public index, verifies Telegram identity and deduplicates delivery without SQLite',()=>{
 const f=fixture();assert.equal(f.post('/info@itmoguessr_profile_bot @Test_User').body,'OK');
 assert.deepEqual(f.calls.map(x=>x.method),['getChatMember','sendMessage']);
 const reply=f.calls[1].body;assert.equal(reply.chat_id,-10010);assert.match(reply.text,/Аня/);assert.match(reply.text,/ELO: 1000/);
 assert.equal(reply.parse_mode,'HTML');assert.match(reply.text,/^<a href="tg:\/\/user\?id=2">Тест &lt;&amp;&gt; Ник<\/a>/);
 assert.equal(reply.reply_parameters.message_id,10);assert.equal(reply.reply_parameters.allow_sending_without_reply,true);
 assert.equal(f.post('/info@itmoguessr_profile_bot @Test_User').body,'OK');assert.equal(f.calls.length,2);
});
test('ordinary group traffic and commands for other bots never open or write the database',()=>{
 const f=fixture();for(const text of ['кто в сети','/add','/info@other_bot @Test_User'])assert.equal(f.post(text).body,'OK');
 assert.equal(f.calls.length,0);assert.equal(f.properties.has('PROFILE_INFO_UPDATES'),false);
 assert.throws(()=>f.context.doPost({parameter:{key:'wrong'},postData:{contents:JSON.stringify({update_id:5,message:{text:'/info',chat:{id:-10010,type:'supergroup'},from:{id:3}}})}}),/Forbidden/);
});
test('invalid, missing and expired public profiles never expose a card or require Drive',()=>{
 for(const [text,change,expected]of [
  ['/info',()=>{},/Использование/],
  ['/info @missing',()=>{},/не найдена/],
  ['/info @test_user',f=>f.properties.set('public-profile:test_user',JSON.stringify({...f.card,expires:1})),/не найдена/],
  ['/info @test_user',f=>f.properties.set('PUBLIC_PROFILE_INDEX_READY','false'),/обновляется/],
  ['/info @test_user',f=>f.properties.set('public-profile:test_user',JSON.stringify({...f.card,user:999})),/актуальный профиль/],
 ]){
  const f=fixture();change(f);f.post(text);assert.match(f.calls.at(-1).body.text,expected);assert.ok(!f.calls.at(-1).body.text.includes('Аня'));assert.equal(f.calls.at(-1).body.reply_parameters.message_id,10);
 }
});
test('info replies stay in the triggering forum topic and escape public application fields',()=>{
 const f=fixture();f.properties.set('public-profile:test_user',JSON.stringify({...f.card,name:'Аня <b>текст</b>',faculty:'A&B'}));
 f.post('/info @test_user',{message_thread_id:77});const reply=f.calls.at(-1).body;
 assert.equal(reply.message_thread_id,77);assert.equal(reply.reply_parameters.message_id,10);
 assert.ok(reply.text.includes('Имя: Аня &lt;b&gt;текст&lt;/b&gt;'));assert.ok(reply.text.includes('Факультет: A&amp;B'));
});
test('public projection excludes draft/hidden/private data and removes stale username and deleted profiles',async()=>{
 const SQL=await initSqlJs(),sql=new SQL.Database();sql.run(readFileSync(new URL('../registration.sql',import.meta.url),'utf8'));
 sql.run("INSERT INTO registrations(user,id,username,isu,name,status,step,last_message,created,updated,screenshot_file_id) VALUES(2,'a','test_user','000002','Аня','approved','done',0,1,1,'private-screenshot'),(3,'b','draft_user',NULL,'Черновик','draft','name',0,1,1,NULL),(4,'c','hidden_user',NULL,'Скрытый','approved','done',0,1,1,NULL)");
 sql.run('UPDATE registrations SET public_profile=0 WHERE user=4');
 const f=fixture();f.context.profilePublishMembership_(sql,Object.fromEntries(f.properties));
 const projected=JSON.parse(f.properties.get('public-profile:test_user'));
 assert.deepEqual(Object.keys(projected).sort(),['academic_year','course','elo','expires','faculty','is_itmo','name','user','username']);
 assert.ok(!JSON.stringify(projected).includes('000002'));assert.ok(!JSON.stringify(projected).includes('private-screenshot'));
 assert.equal(f.properties.has('public-profile:draft_user'),false);assert.equal(f.properties.has('public-profile:hidden_user'),false);
 sql.run("UPDATE registrations SET username='new_user' WHERE user=2");f.context.profilePublishMembership_(sql,Object.fromEntries(f.properties));
 assert.equal(f.properties.has('public-profile:test_user'),false);assert.equal(f.properties.has('public-profile:new_user'),true);
 sql.run('DELETE FROM registrations WHERE user=2');f.context.profilePublishMembership_(sql,Object.fromEntries(f.properties));assert.equal(f.properties.has('public-profile:new_user'),false);sql.close();
});
test('guest info omits faculty and course completely, including stale academic values',()=>{
 const f=fixture();f.properties.set('public-profile:test_user',JSON.stringify({...f.card,is_itmo:0}));f.post('/info @test_user');
 const text=f.calls.at(-1).body.text;assert.match(text,/Имя: Аня/);assert.match(text,/ELO: 1000/);assert.ok(!text.includes('Факультет:'));assert.ok(!text.includes('Курс:'));
});
test('entrypoint acknowledges irrelevant group messages before loading any remote code',()=>{
 const context=vm.createContext({HtmlService:{createHtmlOutput:s=>({body:s})}});
 vm.runInContext(readFileSync(new URL('../google/entry.gs',import.meta.url),'utf8')+"\nrunProfile_=()=>{throw Error('Runtime should not load')};",context);
 for(const text of ['привет','/add','/info@other_bot @user'])assert.equal(context.doPost({postData:{contents:JSON.stringify({message:{chat:{type:'supergroup'},text}})}}).body,'OK');
 assert.throws(()=>context.doPost({postData:{contents:JSON.stringify({message:{chat:{type:'supergroup'},text:'/info @user'}})}}),/Runtime should not load/);
});
