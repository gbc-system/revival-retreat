(function(G){'use strict';const L={};L.name=s=>s.normalize('NFC').trim().replace(/\s+/g,' ').toLocaleLowerCase('en-US');
L.POLL_MS=30*60000;
// A shared request wrapper preserves conflict payloads and honors server cooldowns.
const cooldowns=new Map();
const bucket=url=>{const u=new URL(url),p=u.pathname;return u.origin+':'+(p==='/public'||p==='/prayer'?'public':p.startsWith('/admin/')?'admin':p.startsWith('/pastor/')?'pastor':'login')};
const cooldownKey=url=>'rv-request-wait:'+bucket(url);
function until(url){let value=cooldowns.get(bucket(url))||0;try{value=Math.max(value,Number(G.sessionStorage?.getItem(cooldownKey(url)))||0)}catch{}return value}
L.request=async(url,data,{timeout=30000}={})=>{
 const waiting=until(url);if(waiting>Date.now()){const e=Error('접속 제한 대기 중입니다. '+Math.ceil((waiting-Date.now())/60000)+'분 뒤 다시 확인해 주세요.');e.status=429;e.retryAt=waiting;throw e}
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeout);
 try{const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),credentials:'omit',cache:'no-store',signal:controller.signal});let body;try{body=await r.json()}catch{if(r.ok)throw Error('서버 응답을 확인하지 못했습니다. 잠시 후 다시 확인해 주세요.');body={error:'서버 응답을 확인하지 못했습니다. 잠시 후 다시 확인해 주세요.'}}
  if(!r.ok){const e=Error(body.error||'서버에 연결하지 못했습니다.');e.status=r.status;e.payload=body;if(r.status===429){const header=r.headers.get('Retry-After'),seconds=/^\d+$/.test(header||'')?Number(header):null,parsed=Date.parse(header||'');e.retryAt=Date.now()+Math.max(1000,seconds!==null?Math.min(seconds,86400)*1000:Number.isFinite(parsed)?Math.min(86400000,parsed-Date.now()):900000);cooldowns.set(bucket(url),e.retryAt);try{G.sessionStorage?.setItem(cooldownKey(url),String(e.retryAt))}catch{}}throw e}return body;
 }catch(error){if(error.name==='AbortError'){const e=Error('서버 응답이 지연되고 있습니다. 저장된 정보를 유지하며 잠시 후 다시 확인합니다.');e.name='AbortError';throw e}if(error instanceof TypeError)throw Error('서버에 연결하지 못했습니다. 인터넷 연결 후 다시 확인해 주세요.');throw error}finally{clearTimeout(timer)}
};
L.poll=(interval=L.POLL_MS)=>{let next=0,failures=0;return{due:()=>Date.now()>=next,start(){next=Date.now()+interval},success(){failures=0;next=Date.now()+interval+Math.floor(Math.random()*Math.min(60000,interval/10))},failure(error){failures++;next=error?.retryAt||Date.now()+Math.min(15*60000,60000*2**Math.min(failures-1,4))+Math.floor(Math.random()*15000)},reset(){next=0;failures=0}}};
L.endpoint=input=>{const u=new URL(input);RV.assert(u.protocol==='https:'&&u.hostname.endsWith('.workers.dev')&&!u.username&&!u.password&&!u.search&&!u.hash&&(u.pathname==='/'||u.pathname===''),'Cloudflare에서 발급받은 https://…workers.dev 주소를 입력하세요.');return u.origin};
L.rows=state=>{const seen=new Set(),codes=new Set();return [...state.current.people].sort((a,b)=>a.id.localeCompare(b.id)).map(p=>{RV.assert(/^\d{4}$/.test(p.last4||''),p.id+' / '+p.name+': 전화번호 뒤 4자리를 등록하세요.');const key=L.name(p.name)+'\0'+p.last4;RV.assert(!seen.has(key),'성명과 뒤 4자리가 같은 참석자가 있습니다: '+p.name+' / '+p.last4);seen.add(key);const code=RV.code(state,p.id);RV.assert(!codes.has(code),'중복 개인 코드');codes.add(code);return {name:p.name,last4:p.last4,personId:p.id,code}})};
L.registration=async state=>{const rows=L.rows(state),registry=RV.random(16),parts=[];for(let i=0;i<rows.length;i+=30)parts.push(rows.slice(i,i+30));const digests=await Promise.all(parts.map(p=>RV.hash(RV.canon(p))));const common={event:state.event,baseId:state.baseId,version:state.version,registry};const packets=[];for(let i=0;i<parts.length;i++){const payload={...common,type:'part',index:i,totalParts:parts.length,digest:digests[i],records:parts[i],issuedAt:Date.now()};packets.push({payload,signature:await RV.sign(RV.canon(payload),state.keys.priv)})}const payload={...common,type:'commit',digests,totalRows:rows.length,dataDigest:await RV.hash(RV.canon(rows)),issuedAt:Date.now()};packets.push({payload,signature:await RV.sign(RV.canon(payload),state.keys.priv)});return packets};
L.post=(url,data)=>L.request(url,data);
L.signinResult=async(config,name,last4)=>{RV.assert(name.trim()&&/^\d{4}$/.test(last4),'이름과 전화번호 뒤 4자리를 입력해 주세요.');const result=await L.post(L.endpoint(config.login.endpoint)+'/login',{event:config.event,name,last4});RV.assert(result.event===config.event&&result.code,'다른 수련회의 응답입니다.');RV.parseCode(result.code);return result};
L.signin=async(config,name,last4)=>(await L.signinResult(config,name,last4)).code;
L.public=async(config,kind,locator,publication)=>L.post(L.endpoint(config.login.endpoint)+'/public',{event:config.event,kind,...(locator?{locator}:{}),...(publication?{publication}:{})});
G.Lookup=L;if(typeof module!=='undefined')module.exports=L;
})(globalThis);
