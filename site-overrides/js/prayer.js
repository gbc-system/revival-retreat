/* Optional same-group sharing; private text and offline edits remain encrypted locally. */
(function(G){'use strict';
const $=id=>document.getElementById(id),identity=s=>s?'prayer:'+s.config.event+':'+s.token.locator:null;
let key=null,session=null,generation=0,note={},loaded=false,editing=false,saving=false,syncing=false,message='',expanded=false;
const isOfficials=()=>!!session&&RV.isOfficials(session.private),audienceKey=()=>isOfficials()?'officials':'group:'+session?.private?.group;
const hasGroup=()=>isOfficials()||RV.groupAssigned(session?.private),sharingLabel=()=>isOfficials()?'처부장단과 나누기':hasGroup()?'조원과 나누기':'조 배정 후 나누기';
const empty=()=>({text:'',visibility:'private',pastorConsent:false,serverRevision:0,dirty:false,rows:[]});
async function persist(){const target=key;if(target)await Store.set(target,RV.clone(note));}
function statusText(){if(message)return message;if(note.conflict)return '다른 기기에서 수정한 내용이 있습니다. 반영할 내용을 선택해 주세요.';if(note.featureEnabled===false)return '공유 기능이 꺼져 있습니다. 작성한 내용은 이 기기에 보관됩니다.';if(note.dirty)return navigator.onLine?'이 기기에 저장됨 · 서버 반영 대기':'이 기기에 저장됨 · 연결되면 공유 설정이 반영됩니다.';return note.visibility==='group'?(isOfficials()?'처부장단에 공유됨':hasGroup()?'조원에게 공유됨':'조 배정 후 조원에게 공유됩니다.'):'이 기기에 저장됨 · 로그아웃해도 보관됩니다.';}
function measurePrayer(){
 const text=$('prayerText'),more=$('prayerMore');
 if(editing||!note.text){more.hidden=true;return;}
 const overflowing=text.clientHeight>0?text.scrollHeight>text.clientHeight+1:note.text.length>80||note.text.split('\n').length>3;
 more.hidden=!expanded&&!overflowing;
}
function show(){
 $('groupPrayerTitle').textContent=isOfficials()?'처부장단 나눔':'우리 조의 나눔';
 const groupCopy=$('prayerGroup').closest('label');groupCopy.querySelector('strong').textContent=sharingLabel();groupCopy.querySelector('small').textContent=isOfficials()?'처부장단 소속끼리만 내가 적은 내용을 보여줘요':hasGroup()?'같은 조원에게 내가 적은 내용을 보여줘요':'조가 배정되면 같은 조원에게 보여요. 미배정자끼리는 공유하지 않아요';
 document.querySelector('.group-prayer-intro').textContent=isOfficials()?'처부장단이 나눈 내용을 함께 읽고 기도해 주세요.':'조원들이 이번 수련회를 통해 살아나고 싶은 영역을 함께 읽고 기도해 주세요.';
 $('prayerText').textContent=note.text||'';$('prayerText').classList.toggle('is-collapsed',!expanded);$('prayerMore').textContent=expanded?'접기':'전체 보기';$('prayerMore').setAttribute('aria-expanded',String(expanded));$('prayerText').hidden=editing||!note.text;$('prayerEmpty').hidden=editing||!!note.text;
 $('prayerEdit').textContent=note.text?'수정':'작성하기';$('prayerEdit').disabled=!loaded||saving;$('prayerEdit').hidden=editing;$('prayerForm').hidden=!editing;
 $('prayerSave').disabled=saving;$('prayerCancel').disabled=saving;
 $('prayerShareOption').hidden=note.featureEnabled===false;showPastorConsent();
 $('prayerVisibility').textContent=note.visibility==='group'&&note.featureEnabled!==false?(isOfficials()?'처부장단과 나누기':note.pastorConsent?(hasGroup()?'조원·목회자와 나누기':'조 배정 대기 · 목회자와 나누기'):sharingLabel()):'나만 보기';
 $('prayerStorage').textContent=statusText();$('prayerStorage').hidden=!(note.dirty||note.conflict||note.featureEnabled===false||(message&&message!=='공유 상태 확인 중…'));$('prayerPrivateIcon').toggleAttribute('hidden',note.visibility==='group'&&note.featureEnabled!==false);
 $('prayerConflict').hidden=!note.conflict;
 $('prayerServerText').textContent=note.conflict?.visibility==='group'?note.conflict.text:'서버에서는 나만 보기로 설정되어 있습니다.';
 $('groupPrayers').hidden=!session||note.featureEnabled===false;
 const released=session&&RV.canView(session),cacheOK=(note.audienceKey===audienceKey()||(!isOfficials()&&!note.audienceKey))&&released&&hasGroup()&&note.group===session?.private.group;
 $('groupPrayerCount').textContent=!hasGroup()?'조 배정 대기':!released?'공개 대기':cacheOK?String(note.rows?.length||0)+'명 공유':note.checkedAt?'0명 공유':'확인 중';
 $('groupPrayerRows').replaceChildren();
 if(cacheOK)for(const item of note.rows||[]){const card=UI.node('article',undefined,'shared-prayer');card.append(UI.node('h3',item.name),UI.node('p',item.text));$('groupPrayerRows').append(card)}
 $('groupPrayerEmpty').hidden=!!(cacheOK&&note.rows?.length);
 $('groupPrayerEmpty').textContent=!hasGroup()?'조가 배정되면 조원의 나눔을 볼 수 있어요.':!released?(isOfficials()?'처부장단':'조원')+'의 나눔은 배정 공개 후 확인할 수 있습니다.':!navigator.onLine&&!cacheOK?'인터넷에 연결하면 나눈 내용을 받아올 수 있어요.':'아직 나눈 내용이 없습니다.';

 $('groupPrayerRefresh').disabled=!navigator.onLine||syncing;
 measurePrayer();if(typeof requestAnimationFrame==='function')requestAnimationFrame(measurePrayer);
}
async function api(s,data){const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),20000);try{const r=await fetch(Lookup.endpoint(s.config.login.endpoint)+'/prayer',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'omit',cache:'no-store',signal:controller.signal,body:JSON.stringify({roleVersion:1,event:s.config.event,code:'RV1.'+s.token.locator+'.'+s.token.key,...data})});const result=await r.json();if(isOfficials()&&result.roleVersion!==1)throw Error('처부장단 공유를 사용하려면 로그인 서버를 최신 버전으로 배포하세요.');if(!r.ok){const e=Error(result.error||'작성한 내용을 동기화하지 못했습니다.');e.payload=result;throw e}return result}finally{clearTimeout(timer)}}
function acceptOwn(own){if(!own)return;if(own.visibility==='group'){note.text=own.text;note.visibility='group'}else note.visibility='private';note.pastorConsent=own.pastorConsent===true;note.serverRevision=own.revision;}
async function sync(){
 if(!key||!loaded||!navigator.onLine||syncing)return;
 const target=key,s=session,gen=generation;syncing=true;message='공유 상태 확인 중…';show();
 try{
  const result=await api(s,{action:'read'});if(key!==target||gen!==generation)return;
  note.featureEnabled=result.enabled;note.group=result.group;note.audienceKey=result.audience==='officials'?'officials':'group:'+result.group;note.rows=result.rows;note.checkedAt=result.checkedAt;
  if(!result.enabled){note.rows=[];message='';await persist();return;}
  if(note.dirty&&!note.conflict){
   const sent=RV.clone(note);
   const saved=await api(s,{action:'save',text:sent.visibility==='group'?sent.text:'',visibility:sent.visibility,pastorConsent:sent.pastorConsent===true,revision:sent.serverRevision||0,changeId:sent.changeId});
   if(key!==target||gen!==generation)return;
   note.serverRevision=saved.own.revision;
   if(note.changeId===sent.changeId){note.dirty=false;delete note.conflict;}
   note.rows=saved.rows;note.group=saved.group;note.audienceKey=saved.audience==='officials'?'officials':'group:'+saved.group;note.checkedAt=saved.checkedAt;
  }else if(!note.dirty&&result.own&&result.own.revision>=(note.serverRevision||0))acceptOwn(result.own);
  message='';await persist();
 }catch(e){if(key!==target||gen!==generation)return;
  if(e.payload?.conflict){note.conflict=e.payload.own;message='';await persist();}
  else if(e.payload?.disabled){note.featureEnabled=false;note.rows=[];message='';await persist();}
  else message=(note.dirty?'이 기기에 저장됨 · ':'')+(e.name==='AbortError'?'서버 응답 지연 · 다시 연결되면 확인합니다.':e.message);
 }finally{if(key===target&&gen===generation){syncing=false;show();}}
}
$('prayerEdit').onclick=()=>{if(!loaded||saving)return;editing=true;$('prayerInput').value=note.text||'';$('prayerPrivate').checked=note.visibility!=='group'||note.featureEnabled===false;$('prayerGroup').checked=!$('prayerPrivate').checked;$('pastorConsent').checked=note.pastorConsent===true;show();$('prayerInput').focus();};
function showPastorConsent(){$('pastorConsentOption').hidden=isOfficials()||!editing||!$('prayerGroup').checked||note.featureEnabled===false;}
$('prayerPrivate').onchange=showPastorConsent;$('prayerGroup').onchange=showPastorConsent;
$('prayerCancel').onclick=()=>{editing=false;$('prayerInput').value='';show();$('prayerEdit').focus();};
$('prayerInput').oninput=()=>{$('prayerInput').setCustomValidity('');};
$('prayerForm').onsubmit=e=>{e.preventDefault();if(!key||saving||!loaded)return;const text=$('prayerInput').value.trim(),target=key;
 if(!text){$('prayerInput').setCustomValidity('이번 수련회를 통해 살아나고 싶은 영역을 적어 주세요.');$('prayerInput').reportValidity();return;}if(text.length>1000)return;
 saving=true;show();return serial(async()=>{try{
  const attendee=await Store.get('attendee');if(identity(attendee?.session)!==target)throw Error('로그인 정보가 변경되었습니다. 화면을 새로 열어 주세요.');
  const next={...note,text,pastorConsent:!isOfficials()&&$('prayerGroup').checked&&note.featureEnabled!==false&&$('pastorConsent').checked,visibility:$('prayerGroup').checked&&note.featureEnabled!==false?'group':'private',updatedAt:new Date().toISOString(),changeId:RV.random(16),dirty:true};
  delete next.conflict;await Store.set(target,next);if(key!==target)return;note=next;editing=false;expanded=false;message='';$('prayerInput').value='';UI.toast(navigator.onLine?'작성한 내용을 이 기기에 저장했습니다. 공유 상태를 확인합니다.':'작성한 내용을 이 기기에 저장했습니다. 인터넷 연결 후 공유 설정이 반영됩니다.');
 }catch(e){UI.toast('저장 실패: '+e.message,true)}finally{saving=false;show();if(!syncing)sync();}});
};
$('prayerKeepMine').onclick=async()=>{if(!note.conflict)return;note.serverRevision=note.conflict.revision;note.changeId=RV.random(16);delete note.conflict;note.dirty=true;message='';try{await persist();show();sync()}catch(e){UI.toast(e.message,true)}};
$('prayerUseServer').onclick=async()=>{if(!note.conflict)return;acceptOwn(note.conflict);delete note.conflict;note.dirty=false;message='';try{await persist();show()}catch(e){UI.toast(e.message,true)}};
$('groupPrayerRefresh').onclick=sync;
$('prayerMore').onclick=()=>{expanded=!expanded;show();};
$('groupPrayers').ontoggle=()=>{$('groupPrayerToggleLabel').textContent=$('groupPrayers').open?'접기':'펼치기';};
if(typeof ResizeObserver!=='undefined')new ResizeObserver(measurePrayer).observe($('prayerText'));
G.Prayer={async render(s){
 session=s||null;const next=identity(s);if(next===key){if(session&&(note.group!==session.private.group||note.audienceKey!==audienceKey())){note.rows=[];show();sync()}return;}
 key=next;const gen=++generation;note=empty();loaded=false;editing=false;saving=false;syncing=false;message='';expanded=false;$('groupPrayers').open=false;$('prayerInput').value='';$('prayerCard').hidden=!next;show();if(!next)return;
 try{const stored=await Store.get(next);if(gen!==generation)return;note={...empty(),...stored};loaded=true;show();sync()}
 catch(e){if(gen===generation){message='작성한 내용을 불러오지 못했습니다. 화면을 새로 열어 주세요.';show();}}
}};
addEventListener('online',()=>{message='';show();sync()});addEventListener('offline',()=>{message='';show()});document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync()});setInterval(()=>{if(!document.hidden&&!editing)sync()},30000);
})(globalThis);
