/* Cloudflare Worker + D1. No browser/CDN dependencies. Never log request bodies or codes. */
const te=new TextEncoder(),td=new TextDecoder();
export const canonical=value=>JSON.stringify(value===null?null:Array.isArray(value)?value.map(x=>JSON.parse(canonical(x))):typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(k=>[k,JSON.parse(canonical(value[k]))])):value);
export const normalizeName=s=>s.normalize('NFC').trim().replace(/\s+/g,' ').toLocaleLowerCase('en-US');
const b64=bytes=>{let s='';for(const x of bytes)s+=String.fromCharCode(x);return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')};
const unb64=s=>{if(typeof s!=='string'||!/^[\w-]+$/.test(s))throw Error('encoding');return Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0))};
const ensure=(b,m='invalid')=>{if(!b)throw Error(m)};
const sha=async text=>b64(new Uint8Array(await crypto.subtle.digest('SHA-256',te.encode(text))));
export async function secrets(env){ensure(/^[\w-]{43}$/.test(env.APP_SECRET||''),'configuration');const material=async label=>new Uint8Array(await crypto.subtle.digest('SHA-256',te.encode(label+':'+env.APP_SECRET)));return {hmac:await crypto.subtle.importKey('raw',await material('RV-LOOKUP-HMAC'),{name:'HMAC',hash:'SHA-256'},false,['sign']),aes:await crypto.subtle.importKey('raw',await material('RV-LOOKUP-AES'),'AES-GCM',false,['encrypt','decrypt'])}}
const mac=async(key,text)=>b64(new Uint8Array(await crypto.subtle.sign('HMAC',key,te.encode(text))));
const lookup=async(key,event,name,last4)=>mac(key,canonical(['lookup',event,normalizeName(name),last4]));
const aad=(event,registry,hash)=>te.encode(canonical(['RV-SERVER-1',event,registry,hash]));
async function encrypt(key,value,additionalData){const iv=crypto.getRandomValues(new Uint8Array(12));return {iv:b64(iv),ciphertext:b64(new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData},key,te.encode(JSON.stringify(value)))))};}
async function decrypt(key,row,event,registry,hash){const b=await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(row.iv),additionalData:aad(event,registry,hash)},key,unb64(row.ciphertext));return JSON.parse(td.decode(b))}
const generic='성명과 전화번호 뒤 4자리를 확인해 주세요.';
function response(request,env,data,status=200){const origin=request.headers.get('Origin'),headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','Vary':'Origin','Access-Control-Expose-Headers':'Retry-After','X-Content-Type-Options':'nosniff'};if(origin===env.APP_ORIGIN)headers['Access-Control-Allow-Origin']=origin;if(status===429)headers['Retry-After']='900';return new Response(JSON.stringify({...data,scopeVersion:3,roleVersion:1,classificationVersion:1,affiliationVersion:1,unassignedVersion:1,identityVersion:1,privacyReviewVersion:1,pollingVersion:1}),{status,headers})}
async function body(request,max){const n=Number(request.headers.get('Content-Length')||0);ensure(n<=max,'size');ensure((request.headers.get('Content-Type')||'').startsWith('application/json'),'type');const reader=request.body?.getReader();ensure(reader,'body');let chunks=[],size=0;while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>max){await reader.cancel();throw Error('size')}chunks.push(value)}const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length}return JSON.parse(td.decode(bytes))}
async function budget(db,key,max,seconds,now){const bucket=key+':'+Math.floor(now/seconds),expires=(Math.floor(now/seconds)+1)*seconds;const r=await db.prepare('INSERT INTO login_limits(bucket, attempts, expires) VALUES (?,1,?) ON CONFLICT(bucket) DO UPDATE SET attempts=attempts+1 RETURNING attempts').bind(bucket,expires).first();return r.attempts<=max}
async function verifyRegistration(packet,config){const p=packet?.payload;ensure(p&&typeof packet.signature==='string','signature');const k=await crypto.subtle.importKey('jwk',config.pub,{name:'ECDSA',namedCurve:'P-256'},false,['verify']);ensure(await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},k,unb64(packet.signature),te.encode('REVIVAL1:'+canonical(p))),'signature');ensure(p.event===config.event&&p.baseId===config.baseId,'event');ensure(Number.isSafeInteger(p.version)&&p.version>=1&&/^[\w-]{22}$/.test(p.registry),'version');ensure(Number.isSafeInteger(p.issuedAt)&&Math.abs(Date.now()-p.issuedAt)<20*60*1000,'expired');return p}
async function register(request,env,config,keys,now){await cloudSchema(env.DB);const cloud=await env.DB.prepare('SELECT publication_id FROM admin_vaults WHERE event=?').bind(config.event).first();if(cloud?.publication_id)return response(request,env,{error:'현재는 서버 연동 관리 중입니다. 최신 관리자 화면의 참가자 화면 반영 버튼을 사용해 주세요.'},409);const packet=await body(request,90000);let p;try{p=await verifyRegistration(packet,config)}catch{return response(request,env,{error:'운영진 서명·행사·요청 시각을 확인해 주세요.'},403)}
const active=await env.DB.prepare('SELECT * FROM login_active WHERE event=?').bind(config.event).first();if(active&&(p.version<active.version||active.base_id!==config.baseId))return response(request,env,{error:'이전 버전 등록을 차단했습니다.'},409);
if(p.type==='part'){ensure(Number.isInteger(p.index)&&Number.isInteger(p.totalParts)&&p.totalParts>=1&&p.totalParts<=67&&p.index>=0&&p.index<p.totalParts,'part');ensure(Array.isArray(p.records)&&p.records.length>=1&&p.records.length<=30,'rows');if(active?.registry===p.registry)return response(request,env,{ok:true,already:true});const digest=await sha(canonical(p.records));ensure(digest===p.digest,'digest');const statements=[];statements.push(env.DB.prepare('DELETE FROM login_rows WHERE registry=? AND part=? AND NOT EXISTS(SELECT 1 FROM login_active WHERE registry=?)').bind(p.registry,p.index,p.registry));const seen=new Set();for(const r of p.records){ensure(typeof r.name==='string'&&r.name.trim()&&r.name.length<=80&&/^\d{4}$/.test(r.last4)&&/^RV1\.[\w-]{22}\.[\w-]{43}$/.test(r.code),'record');const hash=await lookup(keys.hmac,config.event,r.name,r.last4);ensure(!seen.has(hash),'duplicate');seen.add(hash);const box=await encrypt(keys.aes,{code:r.code},aad(config.event,p.registry,hash));statements.push(env.DB.prepare('INSERT INTO login_rows(registry,part,lookup_hash,locator,iv,ciphertext,created) SELECT ?,?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM login_active WHERE registry=?)').bind(p.registry,p.index,hash,r.code.split('.')[1],box.iv,box.ciphertext,now,p.registry))}statements.push(env.DB.prepare('INSERT INTO login_parts(registry,part,digest,total_parts,row_count,created) SELECT ?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM login_active WHERE registry=?) ON CONFLICT(registry,part) DO UPDATE SET digest=excluded.digest,total_parts=excluded.total_parts,row_count=excluded.row_count,created=excluded.created').bind(p.registry,p.index,digest,p.totalParts,p.records.length,now,p.registry));await env.DB.batch(statements);return response(request,env,{ok:true,index:p.index,total:p.totalParts})}
if(p.type==='commit'){ensure(Array.isArray(p.digests)&&p.digests.length>=1&&p.digests.length<=67&&p.digests.every(s=>/^[\w-]{43}$/.test(s))&&Number.isInteger(p.totalRows)&&p.totalRows>=1&&p.totalRows<=2000&&/^[\w-]{43}$/.test(p.dataDigest),'manifest');if(active&&p.version===active.version){if(active.digest!==p.dataDigest)return response(request,env,{error:'동일 버전에 다른 로그인 명단이 있습니다. 최신 운영 원본을 확인하세요.'},409);return response(request,env,{ok:true,version:active.version,already:true})}const all=await env.DB.prepare('SELECT * FROM login_parts WHERE registry=? ORDER BY part').bind(p.registry).all();ensure(all.results.length===p.digests.length,'incomplete');for(let i=0;i<p.digests.length;i++)ensure(all.results[i].part===i&&all.results[i].digest===p.digests[i]&&all.results[i].total_parts===p.digests.length,'manifest');const count=await env.DB.prepare('SELECT COUNT(*) AS count FROM login_rows WHERE registry=?').bind(p.registry).first();ensure(count.count===p.totalRows&&all.results.reduce((n,r)=>n+r.row_count,0)===p.totalRows,'count');const result=await env.DB.prepare('INSERT INTO login_active(event,base_id,version,registry,digest,updated) VALUES (?,?,?,?,?,?) ON CONFLICT(event) DO UPDATE SET version=excluded.version,registry=excluded.registry,digest=excluded.digest,updated=excluded.updated WHERE excluded.base_id=login_active.base_id AND excluded.version>login_active.version RETURNING version').bind(p.event,p.baseId,p.version,p.registry,p.dataDigest,now).first();if(!result)return response(request,env,{error:'다른 운영 원본에서 먼저 갱신했습니다. 현재 버전을 확인하세요.'},409);return response(request,env,{ok:true,version:p.version,people:p.totalRows})}
return response(request,env,{error:'등록 형식 오류'},400)}
// The administrator's password never leaves the browser. Cloud authentication uses a
// separately salted PBKDF2 credential; the vault remains password-encrypted end to end.
const cloudDDL=[
 "CREATE TABLE IF NOT EXISTS pastor_accounts(event TEXT NOT NULL,username TEXT NOT NULL,name TEXT NOT NULL,department TEXT NOT NULL DEFAULT '*',salt TEXT NOT NULL,auth_hash TEXT NOT NULL,enabled INTEGER NOT NULL,revision INTEGER NOT NULL,updated INTEGER NOT NULL,PRIMARY KEY(event,username))",
 'CREATE TABLE IF NOT EXISTS prayer_features(event TEXT PRIMARY KEY,enabled INTEGER NOT NULL,updated INTEGER NOT NULL)',
 'CREATE TABLE IF NOT EXISTS prayer_notes(event TEXT NOT NULL,locator TEXT NOT NULL,group_id TEXT NOT NULL,publication TEXT NOT NULL,revision INTEGER NOT NULL,shared INTEGER NOT NULL,iv TEXT NOT NULL,ciphertext TEXT NOT NULL,updated INTEGER NOT NULL,change_id TEXT NOT NULL,digest TEXT NOT NULL,PRIMARY KEY(event,locator))',
 'CREATE INDEX IF NOT EXISTS prayer_group ON prayer_notes(event,group_id,publication,shared)',
 'CREATE TABLE IF NOT EXISTS retreat_schedules(event TEXT PRIMARY KEY,revision INTEGER NOT NULL,days TEXT NOT NULL,updated INTEGER NOT NULL)',
 'CREATE TABLE IF NOT EXISTS admin_vaults(event TEXT PRIMARY KEY,base_id TEXT NOT NULL,auth_salt TEXT NOT NULL,auth_hash TEXT NOT NULL,vault TEXT NOT NULL,revision INTEGER NOT NULL,version INTEGER NOT NULL,digest TEXT NOT NULL,last_request TEXT NOT NULL,publication_id TEXT,published_version INTEGER NOT NULL DEFAULT 0,updated INTEGER NOT NULL)',
 'CREATE TABLE IF NOT EXISTS cloud_bundles(id TEXT PRIMARY KEY,event TEXT NOT NULL,version INTEGER NOT NULL,bundle TEXT NOT NULL,digest TEXT NOT NULL,created INTEGER NOT NULL)',
 'CREATE INDEX IF NOT EXISTS cloud_bundles_event ON cloud_bundles(event,created)'
];
const cloudReady=new WeakMap();
async function cloudSchema(db){
 if(!cloudReady.has(db))cloudReady.set(db,(async()=>{
  await db.batch(cloudDDL.map(sql=>db.prepare(sql)));
  const columns=await db.prepare('PRAGMA table_info(pastor_accounts)').all();
  if(!columns.results.some(column=>column.name==='department')){
   try{await db.prepare("ALTER TABLE pastor_accounts ADD COLUMN department TEXT NOT NULL DEFAULT '*'").run()}
   catch(error){
    // Another Worker may have completed this additive migration concurrently.
    const latest=await db.prepare('PRAGMA table_info(pastor_accounts)').all();
    if(!latest.results.some(column=>column.name==='department'))throw error;
   }
  }
 })().catch(error=>{cloudReady.delete(db);throw error}));
 await cloudReady.get(db);
}
// Common itinerary only; never contains login credentials or participant data.
const emptySchedule=()=>Array.from({length:3},()=>({date:'',items:[]}));
const dateOK=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
const timeOK=s=>typeof s==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(s);
function scheduleDays(input){ensure(Array.isArray(input)&&input.length===3,'schedule');const days=input.map(d=>{ensure(d&&typeof d.date==='string'&&(!d.date||dateOK(d.date))&&Array.isArray(d.items)&&d.items.length<=80,'schedule');ensure(!d.items.length||d.date,'date');const items=d.items.map(i=>{ensure(i&&timeOK(i.start)&&typeof i.end==='string'&&(!i.end||timeOK(i.end)&&i.end!==i.start)&&typeof i.title==='string'&&i.title.trim().length>0&&i.title.trim().length<=150&&typeof i.place==='string'&&i.place.trim().length<=150,'item');return {start:i.start,end:i.end,title:i.title.trim(),place:i.place.trim()}});let offset=0,previous='';for(const item of items){if(previous&&item.start<previous)offset++;ensure(offset<=1,'order');ensure(!(offset&&item.end&&item.end<item.start),'end');previous=item.start}return {date:d.date,items}});const dates=days.map(d=>d.date).filter(Boolean);ensure(dates.every((d,i)=>!i||d>dates[i-1]),'dates');return days}
async function readSchedule(db,event){const r=await db.prepare('SELECT revision,days,updated FROM retreat_schedules WHERE event=?').bind(event).first();return {event,revision:r?.revision||0,days:r?scheduleDays(JSON.parse(r.days)):emptySchedule(),updated:r?.updated||0}}
const equal=(a,b)=>{if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0};
const cloudInfo=row=>({configured:!!row,revision:row?.revision||0,version:row?.version||0,salt:row?.auth_salt||null,publishedVersion:row?.published_version||0,publication:row?.publication_id||null});
const validVault=v=>v?.format==='RV-VAULT-1'&&v.iterations===310000&&/^[\w-]{22}$/.test(v.salt||'')&&/^[\w-]{16}$/.test(v.iv||'')&&typeof v.data==='string'&&/^[\w-]+$/.test(v.data)&&v.data.length<1400000;
async function adminPacket(packet,config,purpose){const p=packet?.payload;ensure(p&&p.purpose===purpose&&p.event===config.event&&p.baseId===config.baseId,'event');ensure(Number.isSafeInteger(p.issuedAt)&&Math.abs(Date.now()-p.issuedAt)<20*60000,'expired');const key=await crypto.subtle.importKey('jwk',config.pub,{name:'ECDSA',namedCurve:'P-256'},false,['verify']);ensure(await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},key,unb64(packet.signature),te.encode('REVIVAL1:'+canonical(p))),'signature');return p}
async function adminAuth(p,row,keys){return !!row&&/^[\w-]{43}$/.test(p?.token||'')&&equal(await mac(keys.hmac,'admin:'+row.event+':'+p.token),row.auth_hash)}
async function cloudRoute(request,env,config,keys,now,ipKey,path){
 await cloudSchema(env.DB);
 const p=await body(request,path==='/admin/publish'?4000000:1600000);
 if(p.event!==config.event&&p.payload?.event!==config.event)return response(request,env,{error:'다른 수련회의 요청입니다.'},403);
 const row=await env.DB.prepare('SELECT * FROM admin_vaults WHERE event=?').bind(config.event).first();
 if(path==='/admin/info')return response(request,env,{...cloudInfo(row),event:config.event,baseId:config.baseId});
 if(path==='/public'){
  if(p.kind==='schedule')return response(request,env,await readSchedule(env.DB,config.event));
  const id=p.publication||row?.publication_id;
  if(!id||!/^[\w-]{22}$/.test(id))return response(request,env,{error:'아직 서버에 반영된 배정이 없습니다.'},404);
  const published=await env.DB.prepare('SELECT bundle FROM cloud_bundles WHERE id=? AND event=?').bind(id,config.event).first();
  if(!published)return response(request,env,{error:'배정 정보를 확인할 수 없습니다. 다시 로그인해 주세요.'},404);
  const bundle=JSON.parse(published.bundle);let value;
  if(p.kind==='config')value=bundle.config;
  else if(p.kind==='latest')value=bundle.latest;
  else if(p.kind==='person'&&/^[\w-]{22}$/.test(p.locator||''))value=bundle.people[p.locator];
  if(!value)return response(request,env,{error:'요청한 배정 정보를 찾지 못했습니다.'},404);
  return response(request,env,{publication:id,value});
 }
 if(path==='/admin/enroll'){
  let q;try{q=await adminPacket(p,config,'cloud-enroll')}catch{return response(request,env,{error:'현재 운영 원본의 관리자 서명을 확인할 수 없습니다.'},403)}
  if(row)return response(request,env,{error:'이미 서버에 연결되어 있습니다. 비밀번호로 로그인해 주세요.'},409);
  ensure(/^[\w-]{22}$/.test(q.salt||'')&&/^[\w-]{43}$/.test(q.token||'')&&/^[\w-]{22}$/.test(q.requestId||'')&&validVault(q.vault)&&Number.isSafeInteger(q.version)&&q.version>=1,'vault');
  const active=await env.DB.prepare('SELECT version,base_id FROM login_active WHERE event=?').bind(config.event).first();
  if(active&&(q.version<active.version||active.base_id!==config.baseId))return response(request,env,{error:'최신 운영 백업을 복원한 뒤 서버에 연결해 주세요.'},409);
  const result=await env.DB.prepare('INSERT INTO admin_vaults(event,base_id,auth_salt,auth_hash,vault,revision,version,digest,last_request,updated) VALUES (?,?,?,?,?,1,?,?,?,?) ON CONFLICT(event) DO NOTHING RETURNING revision').bind(config.event,config.baseId,q.salt,await mac(keys.hmac,'admin:'+config.event+':'+q.token),JSON.stringify(q.vault),q.version,await sha(canonical(q.vault)),q.requestId,now).first();
  if(!result)return response(request,env,{error:'다른 기기에서 먼저 연결했습니다. 다시 로그인해 주세요.'},409);
  return response(request,env,{ok:true,revision:1,version:q.version,publishedVersion:0});
 }
 if(path==='/admin/login'&&!await budget(env.DB,'admin-login:'+ipKey,20,900,now))return response(request,env,{error:'로그인 시도가 많습니다. 15분 뒤 다시 시도해 주세요.'},429);
 if(!await adminAuth(p,row,keys))return response(request,env,{error:'관리자 비밀번호를 확인해 주세요.'},401);
 if(path==='/admin/login')return response(request,env,{...cloudInfo(row),vault:JSON.parse(row.vault),digest:row.digest});
 if(path==='/admin/pastors')return managePastors(request,env,config,keys,now,p);
 if(path==='/admin/prayer-feature'){
  const old=await prayerEnabled(env.DB,config.event);
  if(p.action==='read')return response(request,env,{enabled:old});
  if(p.action!=='save'||typeof p.enabled!=='boolean')return response(request,env,{error:'공유 설정을 확인해 주세요.'},400);
  await env.DB.prepare('INSERT INTO prayer_features(event,enabled,updated) VALUES (?,?,?) ON CONFLICT(event) DO UPDATE SET enabled=excluded.enabled,updated=excluded.updated').bind(config.event,p.enabled?1:0,now).run();
  return response(request,env,{enabled:p.enabled});
 }
 if(path==='/admin/schedule'){
  if(p.action==='read')return response(request,env,await readSchedule(env.DB,config.event));
  if(p.action!=='save'||!Number.isSafeInteger(p.scheduleRevision)||p.scheduleRevision<0)return response(request,env,{error:'일정표 요청 형식을 확인해 주세요.'},400);
  let days;try{days=scheduleDays(p.days)}catch{return response(request,env,{error:'DAY별 날짜, 시작·종료 시각, 일정명을 확인해 주세요.'},400)}
  const current=await readSchedule(env.DB,config.event);
  if(current.revision!==p.scheduleRevision)return response(request,env,{error:'다른 운영진이 일정을 수정했습니다. 서버 일정을 다시 불러온 뒤 수정해 주세요.'},409);
  const saved=await env.DB.prepare('INSERT INTO retreat_schedules(event,revision,days,updated) VALUES (?,1,?,?) ON CONFLICT(event) DO UPDATE SET revision=retreat_schedules.revision+1,days=excluded.days,updated=excluded.updated WHERE retreat_schedules.revision=? RETURNING revision').bind(config.event,JSON.stringify(days),now,p.scheduleRevision).first();
  if(!saved)return response(request,env,{error:'다른 운영진이 일정을 수정했습니다. 서버 일정을 다시 불러와 주세요.'},409);
  return response(request,env,{event:config.event,revision:saved.revision,days,updated:now});
 }
 if(!Number.isSafeInteger(p.expectedRevision)||p.expectedRevision<1)return response(request,env,{error:'다시 로그인해 최신 자료를 불러오세요.'},409);
 if(path==='/admin/password'){
  let q;try{q=await adminPacket(p.packet,config,'cloud-password-change')}catch{return response(request,env,{error:'비밀번호 변경 요청의 관리자 서명을 확인할 수 없습니다.'},403)}
  ensure(/^[\w-]{22}$/.test(q.salt||'')&&/^[\w-]{43}$/.test(q.newToken||'')&&/^[\w-]{22}$/.test(q.requestId||'')&&validVault(q.vault)&&q.expectedRevision===p.expectedRevision&&q.version===row.version,'vault');
  if(row.revision!==p.expectedRevision)return response(request,env,{error:'다른 기기에서 수정했습니다. 다시 로그인해 주세요.'},409);
  const newHash=await mac(keys.hmac,'admin:'+config.event+':'+q.newToken),digest=await sha(canonical(q.vault));
  const saved=await env.DB.prepare('UPDATE admin_vaults SET auth_salt=?,auth_hash=?,vault=?,revision=revision+1,digest=?,last_request=?,updated=? WHERE event=? AND revision=? AND version=? AND auth_hash=? RETURNING revision').bind(q.salt,newHash,JSON.stringify(q.vault),digest,q.requestId,now,config.event,p.expectedRevision,q.version,row.auth_hash).first();
  if(!saved)return response(request,env,{error:'다른 기기에서 먼저 수정했습니다. 다시 로그인해 주세요.'},409);
  return response(request,env,{ok:true,revision:saved.revision,version:row.version,publishedVersion:row.published_version,publication:row.publication_id});
 }
 if(path==='/admin/save'){
  ensure(validVault(p.vault)&&Number.isSafeInteger(p.version)&&p.version>=1&&/^[\w-]{22}$/.test(p.requestId||''),'vault');
  const digest=await sha(canonical(p.vault));
  if(row.last_request===p.requestId&&row.digest===digest)return response(request,env,{ok:true,...cloudInfo(row)});
  if(p.version<row.version)return response(request,env,{error:'이전 버전으로 덮어쓸 수 없습니다. 다시 로그인해 주세요.'},409);
  const saved=await env.DB.prepare('UPDATE admin_vaults SET vault=?,revision=revision+1,version=?,digest=?,last_request=?,updated=? WHERE event=? AND revision=? RETURNING revision').bind(JSON.stringify(p.vault),p.version,digest,p.requestId,now,config.event,p.expectedRevision).first();
  if(!saved)return response(request,env,{error:'다른 노트북에서 먼저 수정했습니다. 다시 로그인해 최신 자료를 확인해 주세요.'},409);
  return response(request,env,{ok:true,revision:saved.revision,version:p.version,publishedVersion:row.published_version,publication:row.publication_id});
 }
 if(path==='/admin/publish'){
  let q;try{q=await adminPacket(p.packet,config,'cloud-publish')}catch{return response(request,env,{error:'반영 요청의 관리자 서명을 확인할 수 없습니다.'},403)}
  ensure(/^[\w-]{22}$/.test(q.id||'')&&Number.isSafeInteger(q.version)&&q.version>=1&&Array.isArray(q.records)&&q.records.length>=1&&q.records.length<=2000&&validVault(q.vault),'publish');
  const bundle=q.bundle;ensure(bundle?.config?.event===config.event&&bundle.config.baseId===config.baseId&&bundle.config.pub.x===config.pub.x&&bundle.config.pub.y===config.pub.y&&bundle.config.login?.endpoint===new URL(request.url).origin&&bundle.config.login?.mode==='name-last4'&&bundle.config.cloud?.enabled===true,'config');
  ensure(bundle.latest?.p&&bundle.latest?.s&&bundle.people&&Object.keys(bundle.people).length<=2000,'bundle');
  const json=JSON.stringify(bundle);ensure(te.encode(json).length<1800000,'size');
  const existing=await env.DB.prepare('SELECT digest FROM cloud_bundles WHERE id=? AND event=?').bind(q.id,config.event).first();
  const digest=await sha(canonical(q));
  if(existing){if(existing.digest===digest)return response(request,env,{ok:true,...cloudInfo(row),already:true});return response(request,env,{error:'같은 반영 요청의 내용이 달라졌습니다.'},409)}
  if(row.revision!==p.expectedRevision||row.version!==q.version)return response(request,env,{error:'서버의 운영 자료가 변경되었습니다. 다시 로그인한 뒤 반영해 주세요.'},409);
  const active=await env.DB.prepare('SELECT version,base_id FROM login_active WHERE event=?').bind(config.event).first();
  if(active&&(active.version>q.version||active.base_id!==config.baseId))return response(request,env,{error:'더 최신 버전의 로그인 명단이 있습니다.'},409);
  const statements=[],lookups=new Set(),locators=new Set();
  statements.push(env.DB.prepare('UPDATE admin_vaults SET vault=?,digest=?,revision=revision+1,publication_id=?,published_version=?,last_request=?,updated=? WHERE event=? AND revision=? AND version=?').bind(JSON.stringify(q.vault),await sha(canonical(q.vault)),q.id,q.version,q.id,now,config.event,p.expectedRevision,q.version));
  const guard='EXISTS(SELECT 1 FROM admin_vaults WHERE event=? AND revision=? AND publication_id=?)',guardValues=[config.event,p.expectedRevision+1,q.id];
  statements.push(env.DB.prepare('INSERT INTO cloud_bundles(id,event,version,bundle,digest,created) SELECT ?,?,?,?,?,? WHERE '+guard).bind(q.id,config.event,q.version,json,digest,now,...guardValues));
  const identityContext={publication:q.id,bundle,latest:await prayerUnzip(unb64(bundle.latest.p))};let previousIdentityContext=null;if(row.publication_id){const old=await env.DB.prepare('SELECT bundle FROM cloud_bundles WHERE id=? AND event=?').bind(row.publication_id,config.event).first();if(old){const prior=JSON.parse(old.bundle);previousIdentityContext={publication:row.publication_id,bundle:prior,latest:await prayerUnzip(unb64(prior.latest.p))};}}
  for(const r of q.records){
   ensure(typeof r.name==='string'&&r.name.trim()&&r.name.length<=80&&/^\d{4}$/.test(r.last4)&&/^RV1\.[\w-]{22}\.[\w-]{43}$/.test(r.code),'record');
   let person;try{person=await prayerIdentity(env.DB,config,r.code,identityContext)}catch{throw Error('participant-binding')}ensure(normalizeName(person.name)===normalizeName(r.name)&&(!r.personId||person.personId===r.personId)&&(!person.loginIdentity||person.loginIdentity===normalizeName(r.name)+'\0'+r.last4),'participant-binding');
   if(previousIdentityContext?.bundle.people[r.code.split('.')[1]]){let previous;try{previous=await prayerIdentity(env.DB,config,r.code,previousIdentityContext)}catch{}if(previous?.loginIdentity)ensure(!(normalizeName(previous.name)!==normalizeName(r.name)&&previous.loginIdentity.slice(-4)!==r.last4),'participant-reuse');}
   const locator=r.code.split('.')[1],hash=await lookup(keys.hmac,config.event,r.name,r.last4);
   ensure(!lookups.has(hash)&&!locators.has(locator)&&bundle.people[locator]?.p&&bundle.people[locator]?.s,'duplicate');lookups.add(hash);locators.add(locator);
   const box=await encrypt(keys.aes,{code:r.code},aad(config.event,q.id,hash));
   statements.push(env.DB.prepare('INSERT INTO login_rows(registry,part,lookup_hash,locator,iv,ciphertext,created) SELECT ?,0,?,?,?,?,? WHERE '+guard).bind(q.id,hash,locator,box.iv,box.ciphertext,now,...guardValues));
  }
  const directoryDigest=await sha(canonical(q.records));
  statements.push(env.DB.prepare('INSERT INTO login_active(event,base_id,version,registry,digest,updated) SELECT ?,?,?,?,?,? WHERE '+guard+' ON CONFLICT(event) DO UPDATE SET base_id=excluded.base_id,version=excluded.version,registry=excluded.registry,digest=excluded.digest,updated=excluded.updated').bind(config.event,config.baseId,q.version,q.id,directoryDigest,now,...guardValues));
  const results=await env.DB.batch(statements);
  if(!results[0].meta?.changes)return response(request,env,{error:'다른 노트북에서 먼저 수정했습니다. 다시 로그인해 주세요.'},409);
  return response(request,env,{ok:true,revision:p.expectedRevision+1,version:q.version,publishedVersion:q.version,publication:q.id});
 }
 return response(request,env,{error:'Not found'},404);
}
// Optional prayer sharing. Authenticate against the current encrypted publication,
// never a group or identity supplied by the browser.
async function prayerUnzip(bytes){return JSON.parse(await new Response(new Response(bytes).body.pipeThrough(new DecompressionStream('gzip'))).text())}
async function prayerOpen(box,key,aadText){const k=await crypto.subtle.importKey('raw',unb64(key),'AES-GCM',false,['decrypt']);const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(box[0]),additionalData:te.encode(aadText)},k,unb64(box[1]));return prayerUnzip(bytes)}
async function prayerIdentity(db,config,code,context=null){
 ensure(/^RV1\.[\w-]{22}\.[\w-]{43}$/.test(code||''),'prayer-auth');
 const [,locator,key]=code.split('.');
 if(!context){const active=await db.prepare('SELECT publication_id FROM admin_vaults WHERE event=?').bind(config.event).first();ensure(active?.publication_id,'prayer-auth');const row=await db.prepare('SELECT bundle FROM cloud_bundles WHERE id=? AND event=?').bind(active.publication_id,config.event).first();ensure(row,'prayer-auth');const bundle=JSON.parse(row.bundle);context={publication:active.publication_id,bundle,latest:await prayerUnzip(unb64(bundle.latest.p))}}
 const {bundle,latest}=context,baseline=bundle.people?.[locator];ensure(baseline,'prayer-auth');
 const base=await prayerUnzip(unb64(baseline.p));
 ensure(base.event===config.event&&base.baseId===config.baseId&&base.locator===locator,'prayer-auth');
 const initial=await prayerOpen(base.box,key,config.event+':'+config.baseId+':baseline:'+locator);
 ensure(latest.event===config.event&&latest.baseId===config.baseId,'prayer-auth');
 const priv=Object.hasOwn(latest.entries,locator)?await prayerOpen(latest.entries[locator],key,config.event+':'+config.baseId+':'+latest.version+':'+locator):initial.private;
 ensure(priv.id===initial.private.id&&!priv.cancelled&&typeof priv.group==='string'&&priv.group&&typeof priv.name==='string','prayer-auth');
 const release=latest.release||initial.release||bundle.config.release;
 const groupPatch=latest.resourcePatch?.groups||{},groupInfo=Object.hasOwn(groupPatch,priv.group)?groupPatch[priv.group]:initial.resources?.groups?.[priv.group];
 return {locator,personId:priv.id,loginIdentity:priv.loginIdentity,group:priv.group,groupName:groupInfo?.name||priv.group,groupAssigned:priv.groupAssigned!==false&&groupInfo?.unassigned!==true&&groupInfo?.name!=='미배정'&&!/^UNASSIGNED_GROUP_/.test(priv.group),department:reflectionDivision(priv),roles:reflectionRoles(priv),affiliationConflict:reflectionConflict(priv),name:priv.name,publication:context.publication,released:release?.mode!=='scheduled'||Date.now()>=Date.parse(release.at),context};
}
const reflectionRoleNames=['초원지기단','임원','처부장단','새가족초원'];
const reflectionDepartment=person=>String(person.department||'').normalize('NFC').replace(/\s/g,'');
function legacyReflectionRoles(person){const values=Array.isArray(person.roles)?person.roles:typeof person.roles==='string'?person.roles.split(/[,，;·/]+/):[];const found=new Set(values.map(v=>String(v).normalize('NFC').replace(/\s/g,'')));return reflectionRoleNames.filter(role=>found.has(role))}
const reflectionConflict=person=>person.affiliationConflict===true||!reflectionRoleNames.includes(reflectionDepartment(person))&&legacyReflectionRoles(person).length>1;
const reflectionDivision=person=>{const department=reflectionDepartment(person);if(reflectionRoleNames.includes(department))return department;const roles=legacyReflectionRoles(person);return roles.length>1?'':roles[0]||(/^[1-4]청년처$/.test(department)?department:'')};
function reflectionRoles(person){const division=reflectionDivision(person);return reflectionRoleNames.includes(division)?[division]:reflectionConflict(person)?legacyReflectionRoles(person):[]}
const officialsOnly=person=>reflectionDivision(person)==='처부장단'||reflectionConflict(person)&&legacyReflectionRoles(person).includes('처부장단');
const sameReflectionAudience=(a,b)=>officialsOnly(a)?officialsOnly(b):!officialsOnly(b)&&a.groupAssigned!==false&&b.groupAssigned!==false&&a.group===b.group;
async function prayerEnabled(db,event){const row=await db.prepare('SELECT enabled FROM prayer_features WHERE event=?').bind(event).first();return row?row.enabled===1:true}
const prayerAAD=(event,locator)=>te.encode(canonical(['RV-PRAYER-1',event,locator]));
async function prayerValue(row,keys,event){if(!row)return {revision:0,visibility:'private',text:'',updated:0};let value={text:''};if(row.shared&&row.iv&&row.ciphertext){const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(row.iv),additionalData:prayerAAD(event,row.locator)},keys.aes,unb64(row.ciphertext));value=JSON.parse(td.decode(bytes))}return {revision:row.revision,visibility:row.shared?'group':'private',text:value.text||'',name:value.name||'',pastorConsent:row.shared===1&&value.pastorConsent===true&&value.consentVersion===1,updated:row.updated}}
async function freshSharedRows(db,event,selected){if(!selected.length)return [];const ids=[...new Set(selected.map(v=>v.locator))],revisions=new Map();for(let offset=0;offset<ids.length;offset+=90){const part=ids.slice(offset,offset+90),current=await db.prepare('SELECT locator,revision FROM prayer_notes WHERE event=? AND shared=1 AND locator IN ('+part.map(()=>'?').join(',')+')').bind(event,...part).all();for(const row of current.results)revisions.set(row.locator,row.revision)}return selected.filter(v=>revisions.get(v.locator)===v.revision).map(v=>v.row)}
async function prayerRoute(request,env,config,keys,now){
 await cloudSchema(env.DB);const p=await body(request,12000);
 if(p.event!==config.event)return response(request,env,{error:'다른 수련회의 요청입니다.'},403);
 let who;try{who=await prayerIdentity(env.DB,config,p.code)}catch{return response(request,env,{error:'기도제목을 확인하려면 온라인에서 다시 로그인해 주세요.'},401)}
 if(!await budget(env.DB,'prayer:'+config.event+':'+who.locator,120,900,now))return response(request,env,{error:'기도제목을 자주 확인했습니다. 잠시 후 다시 확인해 주세요.'},429);
 if(officialsOnly(who)&&p.roleVersion!==1)return response(request,env,{error:'처부장단 나눔은 새 화면 적용 후 이용해 주세요.'},409);
 const enabled=await prayerEnabled(env.DB,config.event);
 let row=await env.DB.prepare('SELECT * FROM prayer_notes WHERE event=? AND locator=?').bind(config.event,who.locator).first();
 if(p.action==='save'){
  if(!enabled)return response(request,env,{error:'관리자가 공유 기능을 껐습니다. 기도제목은 이 기기에 보관됩니다.',disabled:true},409);
  if(!['private','group'].includes(p.visibility)||typeof p.text!=='string'||p.text.length>1000||(p.visibility==='group'&&!p.text.trim())||!Number.isSafeInteger(p.revision)||p.revision<0||!/^[\w-]{22}$/.test(p.changeId||''))return response(request,env,{error:'기도제목과 공유 설정을 확인해 주세요.'},400);
  const pastorConsent=!officialsOnly(who)&&p.visibility==='group'&&p.pastorConsent===true;
  const digest=await sha(canonical([p.visibility,p.visibility==='group'?p.text.trim():'',pastorConsent]));
  const retry=row?.change_id===p.changeId&&row.digest===digest;
  if(!retry){
   if((row?.revision||0)!==p.revision)return response(request,env,{error:'다른 기기에서 기도제목이 수정되었습니다.',conflict:true,own:await prayerValue(row,keys,config.event)},409);
   const box=p.visibility==='group'?await encrypt(keys.aes,{text:p.text.trim(),name:who.name,pastorConsent,consentVersion:pastorConsent?1:0},prayerAAD(config.event,who.locator)):{iv:'',ciphertext:''};
   const saved=await env.DB.prepare('INSERT INTO prayer_notes(event,locator,group_id,publication,revision,shared,iv,ciphertext,updated,change_id,digest) VALUES (?,?,?,?,1,?,?,?,?,?,?) ON CONFLICT(event,locator) DO UPDATE SET group_id=excluded.group_id,publication=excluded.publication,revision=prayer_notes.revision+1,shared=excluded.shared,iv=excluded.iv,ciphertext=excluded.ciphertext,updated=excluded.updated,change_id=excluded.change_id,digest=excluded.digest WHERE prayer_notes.revision=? RETURNING revision').bind(config.event,who.locator,who.group,who.publication,p.visibility==='group'?1:0,box.iv,box.ciphertext,now,p.changeId,digest,p.revision).first();
   if(!saved){row=await env.DB.prepare('SELECT * FROM prayer_notes WHERE event=? AND locator=?').bind(config.event,who.locator).first();return response(request,env,{error:'다른 기기에서 기도제목이 수정되었습니다.',conflict:true,own:await prayerValue(row,keys,config.event)},409)}
   row=await env.DB.prepare('SELECT * FROM prayer_notes WHERE event=? AND locator=?').bind(config.event,who.locator).first();
  }
 }else if(p.action!=='read')return response(request,env,{error:'기도제목 요청 형식을 확인해 주세요.'},400);
 // The author can rebind their own shared note after a group move. Other authors
 // in the same group are checked against the current directory below.
 if(enabled&&row?.shared&&(row.publication!==who.publication||row.group_id!==who.group))await env.DB.prepare('UPDATE prayer_notes SET group_id=?,publication=? WHERE event=? AND locator=? AND revision=?').bind(who.group,who.publication,config.event,who.locator,row.revision).run();
 const rows=[];
 if(enabled&&who.released&&(officialsOnly(who)||who.groupAssigned!==false)){
  // Only current directory members are candidates. A stale publication binding
  // alone does not hide a note: authenticate its author against the current,
  // server-selected publication before carrying an unchanged-group binding over.
  const query='SELECT n.*,l.lookup_hash AS current_lookup_hash,l.iv AS current_login_iv,l.ciphertext AS current_login_ciphertext FROM prayer_notes n JOIN login_rows l ON l.registry=? AND l.locator=n.locator WHERE n.event=?'+(officialsOnly(who)?'':' AND n.group_id=?')+' AND n.shared=1 AND n.locator<>? ORDER BY n.updated DESC LIMIT 2000';
  const args=officialsOnly(who)?[who.publication,config.event,who.locator]:[who.publication,config.event,who.group,who.locator];
  const result=await env.DB.prepare(query).bind(...args).all();
  for(const item of result.results){
   let author;try{const login=await decrypt(keys.aes,{iv:item.current_login_iv,ciphertext:item.current_login_ciphertext},config.event,who.publication,item.current_lookup_hash);author=await prayerIdentity(env.DB,config,login.code,who.context)}catch{continue}
   if(author.locator!==item.locator||!author.released||!sameReflectionAudience(who,author))continue;
   if(item.publication!==who.publication||item.group_id!==author.group){
    const linked=await env.DB.prepare('UPDATE prayer_notes SET publication=?,group_id=? WHERE event=? AND locator=? AND revision=? AND shared=1 AND group_id=? AND publication=? AND EXISTS(SELECT 1 FROM admin_vaults WHERE event=? AND publication_id=?)').bind(who.publication,author.group,config.event,item.locator,item.revision,item.group_id,item.publication,config.event,who.publication).run();
    if(!linked.meta?.changes)continue;
   }
   const value=await prayerValue(item,keys,config.event);rows.push({locator:item.locator,revision:item.revision,row:{name:author.name,text:value.text,updated:value.updated}});
  }
 }
 const safeRows=await freshSharedRows(env.DB,config.event,rows),enabledNow=await prayerEnabled(env.DB,config.event);
 // Do not return a list evaluated against a publication replaced mid-request.
 const activeNow=await env.DB.prepare('SELECT publication_id FROM admin_vaults WHERE event=?').bind(config.event).first();
 if(activeNow?.publication_id!==who.publication)return response(request,env,{error:'배정 정보가 갱신되었습니다. 최신 배정을 확인한 뒤 기도제목을 다시 확인해 주세요.'},409);
 return response(request,env,{enabled:enabledNow,released:who.released,group:who.group,audience:officialsOnly(who)?'officials':'group',publication:who.publication,own:enabledNow?await prayerValue(row,keys,config.event):null,rows:enabledNow?safeRows:[],checkedAt:now});
}

// Pastor credentials grant read-only access to explicitly consented reflections.
const pastorDepartments=['1청년처','2청년처','3청년처','4청년처'];
const pastorScopeNames=[...pastorDepartments,'새가족초원','초원지기단','임원'];
function scopeSelection(value){const values=value==='*'?['*']:Array.isArray(value)?value:[value];if(!values.length||values.length>8||!values.every(v=>v==='*'||pastorScopeNames.includes(v)))throw Error('scope');return values.includes('*')?['*']:pastorScopeNames.filter(v=>values.includes(v))}
function accountSelection(account){try{return scopeSelection(account.department?.startsWith('[')?JSON.parse(account.department):account.department||'*')}catch{return []}}
function accountScopes(account){const scopes=accountSelection(account);return scopes.includes('*')?[...pastorScopeNames]:scopes}
function scopeStorage(p,current){if(p.scopes===undefined&&p.department===undefined&&current)return current.department;if(p.scopes===undefined&&p.department!==undefined&&(typeof p.department!=='string'||!['*',...pastorDepartments].includes(p.department)))throw Error('scope');const selected=scopeSelection(p.scopes===undefined?p.department:p.scopes);return selected.length===1?selected[0]:JSON.stringify(selected)}
const allowedPastorDepartments=account=>accountScopes(account).filter(v=>pastorDepartments.includes(v));

const pastorUsername=v=>typeof v==='string'&&/^[a-z0-9][a-z0-9_-]{2,39}$/.test(v);
const pastorHash=(keys,event,username,token)=>mac(keys.hmac,canonical(['RV-PASTOR-AUTH-1',event,username,token]));
async function managePastors(request,env,config,keys,now,p){
 if(p.action==='list'){
  const result=await env.DB.prepare('SELECT username,name,department,enabled,revision,updated FROM pastor_accounts WHERE event=? ORDER BY updated DESC LIMIT 50').bind(config.event).all();
  return response(request,env,{accounts:result.results.map(r=>({...r,scopes:accountSelection(r),enabled:r.enabled===1}))});
 }
 if(p.action==='create'&&!p.username)p.username='pastor_'+b64(crypto.getRandomValues(new Uint8Array(12))).toLowerCase();
 if(!pastorUsername(p.username))return response(request,env,{error:'계정 정보를 확인하세요.'},400);
 if(p.action==='create'){
  let department;try{department=scopeStorage(p)}catch{return response(request,env,{error:'조회 범위를 하나 이상 선택하세요. 처부장단은 목회자 조회 대상이 아닙니다.'},400);}
  if(typeof p.name!=='string'||!p.name.trim()||p.name.trim().length>80||!/^[\w-]{22}$/.test(p.salt||'')||!/^[\w-]{43}$/.test(p.credential||''))return response(request,env,{error:'목회자 이름과 로그인 정보를 확인하세요.'},400);
  const name=p.name.normalize('NFC').trim().replace(/\s+/g,' '),all=await env.DB.prepare('SELECT name,enabled FROM pastor_accounts WHERE event=? LIMIT 50').bind(config.event).all();
  if(all.results.some(a=>a.enabled===1&&normalizeName(a.name)===normalizeName(name)))return response(request,env,{error:'같은 성명으로 사용 중인 목회자 계정이 있습니다. 기존 계정을 확인하거나 구분할 수 있는 성명으로 등록하세요.'},409);
  const old=await env.DB.prepare('SELECT username FROM pastor_accounts WHERE event=? AND username=?').bind(config.event,p.username).first();
  if(old)return response(request,env,{error:'계정이 이미 등록되었습니다. 목록을 다시 확인하세요.'},409);
  const saved=await env.DB.prepare('INSERT INTO pastor_accounts(event,username,name,department,salt,auth_hash,enabled,revision,updated) SELECT ?,?,?,?,?,?,1,1,? WHERE (SELECT COUNT(*) FROM pastor_accounts WHERE event=?)<50 AND NOT EXISTS(SELECT 1 FROM pastor_accounts WHERE event=? AND name=? COLLATE NOCASE AND enabled=1) ON CONFLICT(event,username) DO NOTHING RETURNING username').bind(config.event,p.username,name,department,p.salt,await pastorHash(keys,config.event,p.username,p.credential),now,config.event,config.event,name).first();
  if(!saved)return response(request,env,{error:'등록 한도 또는 다른 운영진의 변경을 확인하세요. 목록을 다시 불러와 주세요.'},409);
  return response(request,env,{ok:true,username:saved.username});
 }
 if(p.action==='update'){
  if(!Number.isSafeInteger(p.revision)||p.revision<1||typeof p.name!=='string'||!p.name.trim()||p.name.trim().length>80||typeof p.enabled!=='boolean')return response(request,env,{error:'수정할 성명과 계정 상태를 확인하세요.'},400);
  const name=p.name.normalize('NFC').trim().replace(/\s+/g,' '),reset=p.salt!==undefined||p.credential!==undefined;
  if(reset&&(!/^[\w-]{22}$/.test(p.salt||'')||!/^[\w-]{43}$/.test(p.credential||'')))return response(request,env,{error:'새 비밀번호 정보를 확인하세요.'},400);
  const all=await env.DB.prepare('SELECT username,name,enabled FROM pastor_accounts WHERE event=? LIMIT 50').bind(config.event).all();
  if(p.enabled&&all.results.some(a=>a.username!==p.username&&a.enabled===1&&normalizeName(a.name)===normalizeName(name)))return response(request,env,{error:'같은 성명으로 사용 중인 목회자 계정이 있습니다.'},409);
  const current=await env.DB.prepare('SELECT * FROM pastor_accounts WHERE event=? AND username=?').bind(config.event,p.username).first();
  if(!current||current.revision!==p.revision)return response(request,env,{error:'다른 운영진이 이 계정을 수정했습니다. 목록을 새로고침한 뒤 다시 수정하세요.'},409);
  let department;try{department=scopeStorage(p,current)}catch{return response(request,env,{error:'조회 범위를 하나 이상 선택하세요. 처부장단은 목회자 조회 대상이 아닙니다.'},400);}
  const hash=reset?await pastorHash(keys,config.event,p.username,p.credential):current.auth_hash;
  const saved=await env.DB.prepare('UPDATE pastor_accounts SET name=?,department=?,enabled=?,salt=?,auth_hash=?,revision=revision+1,updated=? WHERE event=? AND username=? AND revision=? AND (?=0 OR NOT EXISTS(SELECT 1 FROM pastor_accounts other WHERE other.event=? AND other.username<>? AND other.name=? COLLATE NOCASE AND other.enabled=1)) RETURNING revision').bind(name,department,p.enabled?1:0,reset?p.salt:current.salt,hash,now,config.event,p.username,p.revision,p.enabled?1:0,config.event,p.username,name).first();
  return response(request,env,saved?{ok:true,revision:saved.revision}:{error:'계정 상태나 성명이 변경되었습니다. 목록을 새로고침해 주세요.'},saved?200:409);
 }

 if(p.action==='delete'){
  if(!Number.isSafeInteger(p.revision)||p.revision<1)return response(request,env,{error:'삭제할 계정 정보를 새로 확인해 주세요.'},400);
  const removed=await env.DB.prepare('DELETE FROM pastor_accounts WHERE event=? AND username=? AND revision=? RETURNING username').bind(config.event,p.username,p.revision).first();
  if(removed)return response(request,env,{ok:true});
  const current=await env.DB.prepare('SELECT username FROM pastor_accounts WHERE event=? AND username=?').bind(config.event,p.username).first();
  // A retry after a lost response succeeds when the account was already removed.
  return response(request,env,current?{error:'다른 운영진이 이 계정을 수정했습니다. 목록을 새로고침한 뒤 삭제해 주세요.'}:{ok:true,already:true},current?409:200);
 }
 if(p.action==='revoke'&&Number.isSafeInteger(p.revision)&&p.revision>=1){
  const saved=await env.DB.prepare('UPDATE pastor_accounts SET enabled=0,revision=revision+1,updated=? WHERE event=? AND username=? AND revision=? AND enabled=1 RETURNING username').bind(now,config.event,p.username,p.revision).first();
  return response(request,env,saved?{ok:true}:{error:'계정 상태가 변경되었습니다. 목록을 새로 확인하세요.'},saved?200:409);
 }
 return response(request,env,{error:'목회자 계정 요청을 확인하세요.'},400);
}
async function pastorRoute(request,env,config,keys,now,ipKey,path){
 await cloudSchema(env.DB);const p=await body(request,5000);
 if(p.event!==config.event)return response(request,env,{error:'다른 수련회의 요청입니다.'},403);
 const byName=typeof p.name==='string'&&p.name.trim().length>0&&p.name.length<=80;
 if(!byName&&!pastorUsername(p.username))return response(request,env,{error:'성명과 비밀번호를 확인해 주세요.'},401);
 const login=path!=='/pastor/read';
 if(!await budget(env.DB,(login?'pastor-login:':'pastor-read:')+ipKey,login?80:2000,900,now))return response(request,env,{error:'접속 시도가 많습니다. 잠시 후 다시 시도해 주세요.'},429);
 let account;
 if(byName){const candidates=await env.DB.prepare('SELECT * FROM pastor_accounts WHERE event=? AND enabled=1 LIMIT 50').bind(config.event).all(),matches=candidates.results.filter(a=>normalizeName(a.name)===normalizeName(p.name));if(matches.length===1)account=matches[0];}
 else account=await env.DB.prepare('SELECT * FROM pastor_accounts WHERE event=? AND username=?').bind(config.event,p.username).first();
 if(path==='/pastor/login'&&!await budget(env.DB,'pastor-name:'+config.event+':'+await mac(keys.hmac,byName?normalizeName(p.name):p.username),10,900,now))return response(request,env,{error:'로그인 시도가 많습니다. 15분 후 다시 시도해 주세요.'},429);
 if(path==='/pastor/info')return response(request,env,{event:config.event,salt:account?.enabled?account.salt:(await mac(keys.hmac,'pastor-info:'+config.event+':'+(byName?normalizeName(p.name):p.username))).slice(0,22)});
 if(!account?.enabled||!/^[\w-]{43}$/.test(p.credential||'')||!equal(await pastorHash(keys,config.event,account.username,p.credential),account.auth_hash))return response(request,env,{error:'성명과 비밀번호를 확인하거나 운영진에게 계정 상태를 문의해 주세요.'},401);
 const grantedScopes=accountScopes(account);
 const scopes=p.scopeVersion===3?grantedScopes.filter(v=>p.classificationVersion===1||v!=='새가족초원'):grantedScopes.filter(v=>pastorDepartments.includes(v)&&(p.departmentVersion===2||v!=='4청년처'));
 const departments=scopes.filter(v=>pastorDepartments.includes(v));
 if(!scopes.length)return response(request,env,{error:'허용된 조회 범위가 없습니다. 새 화면 적용 후 다시 로그인해 주세요.'},409);
 if(path==='/pastor/login')return response(request,env,{ok:true,name:account.name,username:account.username,departments,scopes});
 if(path!=='/pastor/read')return response(request,env,{error:'Not found'},404);
 if(!await prayerEnabled(env.DB,config.event))return response(request,env,{rows:[],departments,scopes,enabled:false,unassigned:0,checkedAt:now});
 const active=await env.DB.prepare('SELECT publication_id FROM admin_vaults WHERE event=?').bind(config.event).first();
 if(!active?.publication_id)return response(request,env,{rows:[],departments,scopes,enabled:true,unassigned:0,checkedAt:now});
 const published=await env.DB.prepare('SELECT bundle FROM cloud_bundles WHERE id=? AND event=?').bind(active.publication_id,config.event).first();
 if(!published)return response(request,env,{error:'배정 명단을 확인하지 못했습니다. 다시 확인해 주세요.'},409);
 const bundle=JSON.parse(published.bundle),context={publication:active.publication_id,bundle,latest:await prayerUnzip(unb64(bundle.latest.p))};
 const candidates=await env.DB.prepare('SELECT n.*,l.lookup_hash AS current_lookup_hash,l.iv AS current_login_iv,l.ciphertext AS current_login_ciphertext FROM prayer_notes n JOIN login_rows l ON l.registry=? AND l.locator=n.locator WHERE n.event=? AND n.shared=1 ORDER BY n.updated DESC LIMIT 2000').bind(active.publication_id,config.event).all();
 const rows=[];let unassigned=0;
 for(const item of candidates.results){
  const value=await prayerValue(item,keys,config.event);
  if(!value.pastorConsent)continue;
  let author;try{const login=await decrypt(keys.aes,{iv:item.current_login_iv,ciphertext:item.current_login_ciphertext},config.event,active.publication_id,item.current_lookup_hash);author=await prayerIdentity(env.DB,config,login.code,context)}catch{continue}
  if(author.locator!==item.locator||!author.released)continue;
  if(officialsOnly(author))continue;
  const division=reflectionDivision(author);
  if(division==='새가족초원'&&p.classificationVersion!==1)continue;
  const matched=reflectionConflict(author)?[]:scopes.filter(scope=>scope===division);
  if(!matched.length){if(accountSelection(account).includes('*')&&!pastorScopeNames.includes(division))unassigned++;continue;}
  rows.push({locator:item.locator,revision:item.revision,row:{name:author.name,group:author.groupName,department:author.department,division,roles:author.roles,text:value.text,updated:value.updated}});
 }
 const safeRows=await freshSharedRows(env.DB,config.event,rows);
 // Recheck revocation, sharing and publication after the async scan.
 const current=await env.DB.prepare('SELECT enabled,revision FROM pastor_accounts WHERE event=? AND username=?').bind(config.event,account.username).first();
 if(!current?.enabled||current.revision!==account.revision)return response(request,env,{error:'목회자 조회 권한이 중지되었습니다. 다시 로그인해 주세요.'},401);
 const newest=await env.DB.prepare('SELECT publication_id FROM admin_vaults WHERE event=?').bind(config.event).first();
 if(newest?.publication_id!==active.publication_id)return response(request,env,{error:'명단이 갱신되었습니다. 다시 확인해 주세요.'},409);
 if(!await prayerEnabled(env.DB,config.event))return response(request,env,{rows:[],departments,scopes,enabled:false,unassigned:0,checkedAt:now});
 return response(request,env,{rows:safeRows,departments,scopes,enabled:true,unassigned,checkedAt:now});
}

export default {
 async fetch(request,env,ctx){try{const url=new URL(request.url);if(request.headers.get('Origin')!==env.APP_ORIGIN)return response(request,env,{error:'허용되지 않은 출처'},403);if(request.method==='OPTIONS')return new Response(null,{status:204,headers:{'Access-Control-Allow-Origin':env.APP_ORIGIN,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type','Access-Control-Max-Age':'3600','Vary':'Origin'}});if(request.method!=='POST'||!['/login','/registry','/admin/info','/admin/enroll','/admin/login','/admin/save','/admin/password','/admin/schedule','/admin/prayer-feature','/admin/pastors','/admin/publish','/public','/prayer','/pastor/info','/pastor/login','/pastor/read'].includes(url.pathname))return response(request,env,{error:'Not found'},404);const config=JSON.parse(env.PUBLIC_CONFIG||'null');ensure(config?.schema===1&&config.pub&&!config.pub.d&&config.event&&config.baseId&&env.DB,'configuration');const keys=await secrets(env),now=Math.floor(Date.now()/1000);const ip=request.headers.get('CF-Connecting-IP');ensure(ip,'configuration');const ipKey=await mac(keys.hmac,'ip:'+ip);if(!await budget(env.DB,(['/public','/prayer'].includes(url.pathname)?'public-ip:':url.pathname.startsWith('/admin/')?'admin-ip:':url.pathname.startsWith('/pastor/')?'pastor-ip:':'login-ip:')+ipKey,['/public','/prayer'].includes(url.pathname)?12000:url.pathname==='/registry'?120:400,900,now))return response(request,env,{error:'조회 시도가 많습니다. 잠시 후 다시 시도해 주세요.'},429);
 if(url.pathname.startsWith('/pastor/'))return await pastorRoute(request,env,config,keys,now,ipKey,url.pathname);
 if(url.pathname==='/prayer')return await prayerRoute(request,env,config,keys,now);
 if(url.pathname.startsWith('/admin/')||url.pathname==='/public')return await cloudRoute(request,env,config,keys,now,ipKey,url.pathname);
 if(url.pathname==='/registry')return await register(request,env,config,keys,now);
 const p=await body(request,2048);if(p.event!==config.event||typeof p.name!=='string'||!p.name.trim()||p.name.length>80||typeof p.last4!=='string'||!/^\d{4}$/.test(p.last4))return response(request,env,{error:generic},401);const nameKey=await mac(keys.hmac,'name:'+config.event+':'+normalizeName(p.name));if(!await budget(env.DB,'name:'+nameKey,10,900,now))return response(request,env,{error:'조회 시도가 많습니다. 15분 뒤 다시 시도해 주세요.'},429);const active=await env.DB.prepare('SELECT * FROM login_active WHERE event=?').bind(config.event).first();if(!active)return response(request,env,{error:'운영진이 로그인 명단을 등록 중입니다.'},503);const hash=await lookup(keys.hmac,config.event,p.name,p.last4),row=await env.DB.prepare('SELECT iv,ciphertext FROM login_rows WHERE registry=? AND lookup_hash=?').bind(active.registry,hash).first();if(!row)return response(request,env,{error:generic},401);const data=await decrypt(keys.aes,row,config.event,active.registry,hash);let person;const published=await env.DB.prepare('SELECT bundle FROM cloud_bundles WHERE id=? AND event=?').bind(active.registry,config.event).first();if(published){try{const bundle=JSON.parse(published.bundle);person=await prayerIdentity(env.DB,config,data.code,{publication:active.registry,bundle,latest:await prayerUnzip(unb64(bundle.latest.p))});if(normalizeName(person.name)!==normalizeName(p.name)||person.loginIdentity&&person.loginIdentity!==normalizeName(p.name)+'\0'+p.last4)return response(request,env,{error:generic},401)}catch{return response(request,env,{error:generic},401)}}return response(request,env,{code:data.code,event:config.event,version:active.version,publication:active.registry,...(person?{personId:person.personId}: {})});
 }catch(e){if(e.message==='participant-reuse')return response(request,env,{error:'다른 참가자에게 기존 개인 계정을 재사용할 수 없습니다. 식별번호를 확인하고 신규 참가자는 새 번호로 등록하세요.'},409);if(e.message==='participant-binding')return response(request,env,{error:'로그인 명단과 개인 배정 정보가 일치하지 않습니다. 최신 명단을 저장한 뒤 다시 반영해 주세요.'},409);const configError=e.message==='configuration';return response(request,env,{error:configError?'로그인 서버 설정을 완료해 주세요.':'요청을 처리하지 못했습니다. 입력 또는 서버 상태를 확인해 주세요.'},configError?503:400)}},
 async scheduled(event,env){const cutoff=Math.floor(Date.now()/1000)-86400;await env.DB.batch([env.DB.prepare('DELETE FROM login_limits WHERE expires<?').bind(cutoff),env.DB.prepare('DELETE FROM login_rows WHERE created<? AND registry NOT IN(SELECT registry FROM login_active)').bind(cutoff),env.DB.prepare('DELETE FROM login_parts WHERE created<? AND registry NOT IN(SELECT registry FROM login_active)').bind(cutoff)])}
};
