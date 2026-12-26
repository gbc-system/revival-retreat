'use strict';
const $=UI.$;let record=null,stream=null,scanning=false,queue=Promise.resolve(),loginConfig=null,lastVisible,cameraRequest=0;
const serial=fn=>{queue=queue.then(fn).catch(e=>{UI.toast(e.message,true);if(!$('camera').hidden)$('scanStatus').textContent=e.message});return queue};
const labels={old:'이전 버전의 QR코드입니다. 현재 저장된 최신 정보가 유지됩니다.',duplicate:'이미 저장된 배정 정보입니다.',unchanged:'변경된 정보가 없습니다. 기존 배정 정보를 그대로 이용해 주세요.',changed:'변경된 배정 정보가 있습니다. 아래 내용을 확인해 주세요.'};
async function persist(next){record=await Store.commitAttendee(next);render()}
// Present existing lecture text without changing stored assignments or Excel columns.
function lecturePresentation(value){
 const original=String(value||'').trim();let before=original,affiliation='';
 if(/[)）]$/.test(original)){let depth=0;for(let i=original.length-1;i>=0;i--){if(/[)）]/.test(original[i]))depth++;else if(/[(（]/.test(original[i])){depth--;if(depth===0){before=original.slice(0,i).trim();affiliation=original.slice(i+1,-1).trim();break}}}}
 const match=before.match(/^(.*?)\s*[-–—]\s*([^-–—]+)$/u);
 if(match&&match[1].trim()&&match[2].trim().length<=80&&/(님|목사|교수|대표|위원장|처장|부장|강사|이사|상무|전도사|간사|선교사|장로|집사)$/u.test(match[2].trim()))return {title:match[1].trim(),speaker:match[2].trim(),affiliation};
 // Unrecognized formats stay intact, including parentheses and hyphens in titles.
 return {title:original,speaker:'',affiliation:''};
}
function lectureCard(label,value,place,time){
 const card=UI.node('article',undefined,'card lecture-card'),copy=lecturePresentation(value||'미배정');
 card.append(UI.node('h2',label,'lecture-label'),UI.node('h3',copy.title,'lecture-title'));
 if(copy.speaker)card.append(UI.node('p',copy.speaker,'lecture-speaker'));
 if(copy.affiliation)card.append(UI.node('p',copy.affiliation,'lecture-affiliation'));
 if(value&&value!=='미배정'){const meta=UI.node('dl',undefined,'lecture-meta');for(const [name,text]of [['장소',place||'추후 안내'],['시간',time||'추후 안내']]){const row=UI.node('div'),detail=UI.node('dd'),tone=name==='장소'?RV.lectureVenueTone(text):'';if(tone)detail.append(UI.node('span',text,'lecture-venue venue-'+tone));else detail.textContent=text;row.append(UI.node('dt',name),detail);meta.append(row)}card.append(meta)}
 return card;
}
function render(){const s=record?.session;globalThis.Prayer?.render(s);document.body.classList.toggle('is-login',!s);$('login').hidden=!!s;$('myInfo').hidden=!s;if(!s)return;const values=RV.display(s.private,s.resources);const open=RV.canView(s);lastVisible=open;$('welcome').textContent=(s.private.name||s.base.name||'참석자')+'님, 반가워요';$('releaseWaiting').hidden=open;$('cards').hidden=!open;$('releaseWhen').textContent=open?'':'배정 정보는 '+new Date(s.release.at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',month:'long',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})+' 이후 공개됩니다. (한국 시간)';$('version').textContent='V'+s.version+' · '+new Date(s.at).toLocaleString('ko-KR');$('ready').textContent=s.ready?(open?'오프라인 저장 완료':'오프라인 저장 완료 · 배정 공개 대기'):'오프라인 저장 미완료 · 인터넷 연결 후 준비해 주세요.';$('ready').className='assignment-storage';$('prepare').hidden=s.ready;const areas=values.상태?{'참가 상태':['상태']}:{숙소:['숙소'],조:['조','조장','조원'],'특강 1':['특강1','특강1장소','특강1시간'],'특강 2':['특강2','특강2장소','특강2시간'],'참가 상태':['상태']};$('cards').replaceChildren();for(const [title,fields]of (open?Object.entries(areas):[])){if(title==='특강 1'||title==='특강 2'){$('cards').append(lectureCard(title,values[fields[0]],values[fields[1]],values[fields[2]]));continue}const card=UI.node('article',undefined,'card');card.append(UI.node('h2',title==='조'?(values.조||'조'):title));let n=title==='조'&&values.조?1:0;for(const k of fields){if(k==='조'||!values[k])continue;n++;const row=UI.node('div',undefined,k==='조'?'info-row group-number-row':'info-row');row.append(UI.node('span',({'특강1':'강의명','특강1장소':'장소','특강1시간':'시간','특강2':'강의명','특강2장소':'장소','특강2시간':'시간'})[k]||k),UI.node('strong',values[k]));card.append(row)}if(n)$('cards').append(card)}$('cancelParts').hidden=!record.pending;$('progress').hidden=!record.pending;$('progress').textContent=record.pending?'QR 수집 '+Object.keys(record.pending.parts).length+' / '+record.pending.total+' · 모두 스캔하면 반영됩니다.':'';UI.status()}
async function fetchJSON(path){const c=new AbortController(),t=setTimeout(()=>c.abort(),15000);try{const r=await fetch(path,{cache:'no-store',signal:c.signal});RV.assert(r.ok,'배포 파일을 가져오지 못했습니다. 운영진 안내와 인터넷 연결을 확인하세요.');return await r.json()}finally{clearTimeout(t)}}
function freshness(state,text){const node=$('assignmentFreshness');if(!node)return;node.dataset.state=state;node.textContent=text}
function savedFreshness(){if(!record)return;const session=record.session,last=session.lastVerifiedAt?new Date(session.lastVerifiedAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}):'확인 기록 없음';freshness(navigator.onLine?'stale':'offline',(navigator.onLine?'저장된 배정':'오프라인 · 저장된 배정')+' V'+session.version+' · 마지막 온라인 확인 '+last)}
async function refresh({notify=false}={}){
 if(!record)return;freshness('checking','서버의 최신 배정을 확인하고 있습니다…');
 try{
  const previous=record.session,seed=await fetchJSON('./published/config.json');RV.assert(seed.event===previous.config.event,'수련회 설정이 변경되었습니다. 운영진에게 문의해 주세요.');
  let result,publication=previous.publication;
  if(seed.cloud?.enabled){
   let latest=await Lookup.public(seed,'latest');
   for(let attempt=0;attempt<3;attempt++){
    const head=await RV.unpack(latest.value,previous.config.pub);RV.assert(head.event===previous.config.event&&head.baseId===previous.config.baseId,'다른 수련회의 배정 정보입니다.');
    if(head.version<previous.version){freshness('stale','서버 배정보다 최신인 저장 배정 V'+previous.version+'을 유지합니다.');return}
    publication=latest.publication;RV.assert(typeof publication==='string'&&/^[\w-]{22}$/.test(publication),'서버 반영 정보를 확인하지 못했습니다.');
    // Manual updates rebuild from the same signed snapshot as a new login. Equal
    // version numbers must not leave stale local private data or baselines intact.
    if(notify||publication!==previous.publication){
     const [configResult,personResult]=await Promise.all([Lookup.public(seed,'config',null,publication),Lookup.public(seed,'person',previous.token.locator,publication)]);
     const config=configResult.value;RV.assert(configResult.publication===publication&&personResult.publication===publication,'서로 다른 반영 자료를 받았습니다.');
     RV.assert(config.event===previous.config.event&&config.baseId===previous.config.baseId&&Lookup.endpoint(config.login.endpoint)===Lookup.endpoint(seed.login.endpoint)&&RV.canon(config.pub)===RV.canon(previous.config.pub),'수련회 서명 설정이 변경되었습니다. 운영진에게 문의해 주세요.');
     const code='RV1.'+previous.token.locator+'.'+previous.token.key;
     const fresh=await RV.login(code,config,personResult.value);const rebuilt=await RV.apply(fresh,latest.value);RV.assert(rebuilt.session.base.id===previous.base.id,'개인 배정 식별번호가 일치하지 않습니다.');
     const current=await Lookup.public(seed,'latest');
     if(current.publication!==publication){latest=current;RV.assert(attempt<2,'운영진 반영이 진행 중입니다. 잠시 후 다시 확인해 주세요.');continue}
     RV.assert(RV.canon(current.value)===RV.canon(latest.value),'같은 반영 자료의 내용이 서로 다릅니다.');
     const changes=RV.diff(RV.display(previous.private,previous.resources),RV.display(rebuilt.session.private,rebuilt.session.resources));
     result={session:{...rebuilt.session,ready:previous.ready,changes},status:rebuilt.session.version===previous.version&&!changes.length?'duplicate':changes.length?'changed':'unchanged'};
    }else result=await RV.apply(previous,latest.value);
    break;
   }
  }else result=await RV.apply(previous,await fetchJSON('./published/latest.json'));
  RV.assert(result,'배정 정보를 확인하지 못했습니다.');
  if(result.status==='old'){freshness('stale','서버 배정보다 최신인 저장 배정 V'+previous.version+'을 유지합니다.');return}
  const verifiedVersion=result.session.version;
  await persist({session:{...result.session,publication,lastVerifiedAt:new Date().toISOString()},pending:result.status==='duplicate'?record.pending:null});
  if(record.session.version!==verifiedVersion||record.session.publication!==publication){freshness('stale','다른 창에서 배정이 갱신되었습니다. 최신 정보를 다시 확인해 주세요.');return}
  freshness('current','서버 확인: '+new Date().toLocaleString('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})+' · 배정 V'+record.session.version);if(notify)$('message').hidden=true;
 }catch(error){savedFreshness();freshness('stale','최신 배정을 확인하지 못했습니다. 저장된 V'+record.session.version+' 배정을 표시합니다. 인터넷 연결 후 다시 확인해 주세요.');throw error}
}

let refreshQueued=false;
function requestRefresh(){if(!record||!navigator.onLine||document.hidden||refreshQueued)return;refreshQueued=true;return serial(async()=>{try{await refresh()}catch{}finally{refreshQueued=false}})}

async function prepare(){await UI.offline();if(globalThis.Schedule)await Schedule.prime(record?.session?.config);const next=RV.clone(record);next.session.ready=true;await persist(next);const check=await Store.get('attendee');RV.assert(check.session.ready,'저장 검증 실패');$('message').hidden=true;savedFreshness()}
// The participant screen always uses name + last four digits. Configuration failures
// must never fall back to the former individual-code form.
async function loginMode(){const seed=await fetchJSON('./published/config.json'),config=seed.cloud?.enabled?(await Lookup.public(seed,'config')).value:seed;RV.assert(config.login?.mode==='name-last4','로그인 설정을 확인하지 못했습니다. 잠시 후 다시 시도해 주세요. 계속되면 운영진에게 알려주세요.');Lookup.endpoint(config.login.endpoint);loginConfig=config;return config;}
$('loginForm').onsubmit=e=>{e.preventDefault();const name=$('name').value.trim(),last4=$('last4').value.trim();if($('loginButton').disabled)return;UI.loginState?.('loginForm','최신 로그인 정보를 확인하고 있습니다…',true);serial(async()=>{$('loginButton').disabled=true;try{await loginMode();UI.loginState?.('loginForm','성명과 전화번호 뒤 4자리를 확인하고 있습니다…',true);const config=loginConfig;const result=config.cloud?.enabled?await Lookup.signinResult(config,name,last4):{code:await Lookup.signin(config,name,last4)};const code=result.code,token=RV.parseCode(code);const env=config.cloud?.enabled?(await Lookup.public(config,'person',token.locator,result.publication)).value:await fetchJSON('./published/people/'+token.locator+'.json');let session=await RV.login(code,config,env);const latest=config.cloud?.enabled?(await Lookup.public(config,'latest',null,result.publication)).value:await fetchJSON('./published/latest.json');session=(await RV.apply(session,latest)).session;if(result.publication)session.publication=result.publication;if(name&&session.private.name)RV.assert(Lookup.name(name)===Lookup.name(session.private.name),'성명과 조회 정보를 확인해 주세요.');$('message').hidden=true;await persist({session,pending:null});$('last4').value='';await prepare();if(navigator.onLine)try{await refresh()}catch{}}finally{$('loginButton').disabled=false;UI.loginState?.('loginForm',null,false)}})};
$('prepare').onclick=()=>serial(prepare);
$('refresh').onclick=()=>{const button=$('refresh');if(button.disabled)return;if(!record){UI.toast('먼저 로그인해 주세요.',true);return}if(!navigator.onLine){UI.toast('최신 배정을 확인하려면 인터넷에 연결해 주세요. 운영진의 변경 QR코드가 있다면 ‘저장 정보 · 설정’에서 QR코드를 스캔할 수 있습니다.',true);return}button.disabled=true;button.setAttribute('aria-busy','true');button.textContent='최신 정보 확인 중…';return serial(async()=>{try{await refresh({notify:true})}finally{button.disabled=false;button.removeAttribute('aria-busy');button.textContent='배정 정보 업데이트'}})};
async function ingest(text){RV.assert(record,'먼저 본인 정보를 저장해 주세요.');const result=await RV.collect(record.pending,text,record.session);if(result.status==='partial'){await persist({...record,pending:result.pending});UI.toast('QR 수집 '+result.count+' / '+result.total+' · 다음 QR을 스캔해 주세요.');return}if(result.session)await persist({session:result.session,pending:null});else if(record.pending)await persist({...record,pending:null});savedFreshness();UI.toast(labels[result.status]);stopCamera()}
$('cancelParts').onclick=()=>serial(async()=>{if(record)await persist({...record,pending:null});$('scanStatus').textContent='수집 중인 QR을 초기화했습니다. 처음 QR부터 다시 스캔해 주세요.'});
function stopCamera(){cameraRequest++;scanning=false;if(stream)stream.getTracks().forEach(t=>t.stop());stream=null;const wasOpen=!$('camera').hidden;$('camera').hidden=true;$('video').srcObject=null;$('video').hidden=true;if(wasOpen)$('scan').focus?.();}
$('stopCamera').onclick=stopCamera;
$('scan').onclick=async()=>{stopCamera();if(!record){UI.toast('먼저 로그인해 주세요.',true);return}const request=++cameraRequest;$('camera').hidden=false;$('cameraFallback').open=false;$('scanStatus').textContent='카메라를 여는 중입니다…';$('stopCamera').focus?.();try{RV.assert(navigator.mediaDevices?.getUserMedia,'이 브라우저에서는 카메라를 사용할 수 없습니다.');const opened=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}},audio:false});if(request!==cameraRequest){opened.getTracks().forEach(t=>t.stop());return}stream=opened;$('video').hidden=false;$('video').srcObject=stream;await $('video').play();if(request!==cameraRequest)return;scanning=true;$('scanStatus').textContent='QR코드가 화면 안에 들어오도록 비춰 주세요.';const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});let last='',at=0;const tick=async()=>{if(!scanning||request!==cameraRequest)return;try{const v=$('video');if(v.readyState>=2&&v.videoWidth>0){const ratio=Math.min(1,1100/v.videoWidth);canvas.width=Math.floor(v.videoWidth*ratio);canvas.height=Math.floor(v.videoHeight*ratio);ctx.drawImage(v,0,0,canvas.width,canvas.height);const img=ctx.getImageData(0,0,canvas.width,canvas.height),qr=jsQR(img.data,img.width,img.height,{inversionAttempts:'dontInvert'});if(qr&&(qr.data!==last||Date.now()-at>3000)){last=qr.data;at=Date.now();await serial(()=>ingest(qr.data))}}}catch(e){$('scanStatus').textContent=e.message}if(scanning&&request===cameraRequest)setTimeout(tick,180)};tick()}catch(e){if(request!==cameraRequest)return;scanning=false;if(stream)stream.getTracks().forEach(t=>t.stop());stream=null;$('video').srcObject=null;$('video').hidden=true;$('scanStatus').textContent='카메라를 열지 못했습니다. 아래에서 카메라 권한 안내를 확인하거나 QR 이미지를 선택해 주세요.';$('cameraFallback').open=true}};
$('camera').addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();stopCamera()}if(e.key==='Tab'){const controls=[...$('camera').querySelectorAll('button,summary,input,a[href],label.file-button')].filter(el=>!el.hidden&&el.getClientRects().length&&(!el.closest('details')||el.tagName==='SUMMARY'||el.closest('details').open));const first=controls[0],last=controls[controls.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus()}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus()}}});
$('chooseImage').onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();$('images').click()}};
$('images').onchange=e=>{const files=[...e.target.files];e.target.value='';serial(async()=>{try{RV.assert(record,'먼저 로그인해 주세요.');for(const file of files){RV.assert(file.size<=20000000,'QR 이미지는 20MB 이내로 선택하세요.');const url=URL.createObjectURL(file);try{const img=new Image();img.src=url;await img.decode();const canvas=document.createElement('canvas');const scale=Math.min(1,2200/Math.max(img.width,img.height));canvas.width=Math.round(img.width*scale);canvas.height=Math.round(img.height*scale);const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(img,0,0,canvas.width,canvas.height);const d=ctx.getImageData(0,0,canvas.width,canvas.height);const qr=jsQR(d.data,d.width,d.height);RV.assert(qr,'QR코드를 찾지 못했습니다. 한 장씩 선명한 이미지로 선택하세요.');await ingest(qr.data)}finally{URL.revokeObjectURL(url)}}}catch(e){$('scanStatus').textContent=e.message;throw e}})};
$('delete').onclick=()=>{if(!confirm('로그아웃할까요? 내 배정 정보는 이 기기에서 삭제되며, 작성한 내용은 보관됩니다. 다시 확인하려면 인터넷에 연결해 로그인해 주세요.'))return;serial(async()=>{stopCamera();await Store.del('attendee');record=null;render();try{if(navigator.onLine)await loginMode();UI.toast('로그아웃했습니다. 다시 조회하려면 인터넷에 연결해 로그인해 주세요.')}finally{$('loginButton').disabled=false}})};
addEventListener('pagehide',stopCamera);document.addEventListener('visibilitychange',()=>{if(document.hidden)stopCamera();else {render();if(record&&navigator.onLine)requestRefresh();else savedFreshness()}});addEventListener('offline',savedFreshness);addEventListener('online',()=>{if(record)requestRefresh();else serial(async()=>{try{await loginMode()}finally{$('loginButton').disabled=false}})});setInterval(requestRefresh,30000);
serial(async()=>{try{record=await Store.get('attendee');}catch(error){UI.loginState?.('loginForm',error.message,false,true);$('loginButton').disabled=false;throw error}if(record&&navigator.onLine){UI.toast('저장된 로그인으로 최신 배정을 확인하고 있습니다…');try{await refresh();if($('message').textContent==='저장된 로그인으로 최신 배정을 확인하고 있습니다…')$('message').hidden=true}catch(e){UI.toast('저장된 정보를 표시합니다. 최신 정보 확인 실패: '+e.message,true)}render();return}render();if(record){savedFreshness();return}try{if(navigator.onLine)await loginMode();else UI.toast('최초 로그인에는 인터넷 연결이 필요합니다.',true)}catch(e){UI.toast('로그인 설정을 확인하지 못했습니다. 인터넷 연결 후 다시 시도해 주세요.',true)}finally{$('loginButton').disabled=false}});

// The local device clock is intentional; this is a display schedule, not secrecy enforcement.
setInterval(()=>{if(!record)return;const visible=RV.canView(record.session);if(visible!==lastVisible){lastVisible=visible;render()}},1000);

addEventListener('focus',requestRefresh);addEventListener('pageshow',requestRefresh);
