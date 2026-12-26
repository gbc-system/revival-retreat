/* Read-only pastor view. Credentials and reflection rows are held in memory only. */
var record=null;
(function(){'use strict';const $=UI.$;let session=null,rows=[],dept='__all',generation=0,busy=false,timer=null,unassigned=0;
let viewState='idle',lastAttempt=0,departments=[];
const allDepartments=RV.PASTOR_SCOPES;
function applyDepartments(value){
 RV.assert(Array.isArray(value)&&value.length<=7&&value.every(item=>allDepartments.includes(item))&&new Set(value).size===value.length,'조회 가능한 청년처를 확인하지 못했습니다.');
 const changed=JSON.stringify(departments)!==JSON.stringify(value);
 departments=[...value];
 if(dept!=='__all'&&!departments.includes(dept)||departments.length===1){dept=departments.length>1?'__all':departments[0]||'';$('pastorSearch').value='';}
 return changed;
}
const displayTime=n=>new Date(n*1000).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
function resetTimer(){clearTimeout(timer);if(session)timer=setTimeout(()=>lock('15분간 조작이 없어 로그아웃했습니다.'),15*60000)}
function lock(message='로그아웃했습니다.'){generation++;session=null;record=null;rows=[];departments=[];unassigned=0;viewState='idle';lastAttempt=0;busy=false;clearTimeout(timer);$('pastorLogin').reset();$('myInfo').hidden=true;$('pastorGate').hidden=false;$('pastorRows').replaceChildren();document.querySelectorAll('[data-department]').forEach(button=>{button.hidden=true;button.disabled=true});$('pastorSearch').value='';$('pastorStatus').textContent='';$('pastorWho').textContent='목회자 전용';$('pastorLoginStatus').textContent=message;$('pastorLoginButton').disabled=false;}
function render(){
 const q=$('pastorSearch').value.trim().replace(/\s/g,'').toLowerCase(),sort=$('pastorSort').value;
 const current=rows.filter(r=>(dept==='__all'||RV.pastorDivision(r)===dept||RV.rolesFor(r).includes(dept))&&(!q||(r.name+r.group).replace(/\s/g,'').toLowerCase().includes(q)));
 current.sort(sort==='name'?(a,b)=>a.name.localeCompare(b.name,'ko'):sort==='group'?(a,b)=>a.group.localeCompare(b.group,'ko',{numeric:true}):(a,b)=>b.updated-a.updated);
 $('pastorCount').textContent=dept?(dept==='__all'?'모아보기':dept)+' · '+current.length+'명의 나눔':'조회 범위가 지정되지 않았습니다.';$('pastorRows').replaceChildren();
 const tabs=document.querySelector('.pastor-departments');tabs.replaceChildren();
 for(const scope of departments.length>1?['__all',...departments]:departments){const b=UI.node('button',scope==='__all'?'모아보기':scope);b.type='button';b.dataset.department=scope;b.setAttribute('aria-pressed',String(scope===dept));b.append(UI.node('span',String(rows.filter(r=>scope==='__all'||RV.pastorDivision(r)===scope||RV.rolesFor(r).includes(scope)).length)));b.onclick=()=>{dept=scope;$('pastorSearch').value='';render()};tabs.append(b)}
 for(const r of current){const card=UI.node('article',undefined,'pastor-reflection'),head=UI.node('div',undefined,'pastor-person');head.append(UI.node('h3',r.name),UI.node('span',r.group,'pastor-group'));card.append(head);if(RV.pastorDivision(r)==='새가족초원'){head.append(UI.node('span','새가족초원','pastor-group'));if(r.department)card.append(UI.node('small','나이 기준 '+r.department,'pastor-original-department'))}if(r.text.length>160||r.text.split('\n').length>4){const details=UI.node('details',undefined,'pastor-long-note');details.append(UI.node('summary',r.text.slice(0,100).trim()+'… · 전체 보기'),UI.node('p',r.text));card.append(details)}else card.append(UI.node('p',r.text));card.append(UI.node('small',displayTime(r.updated)+' 작성','pastor-note-date'));$('pastorRows').append(card)}
 if(!current.length){
  const message=viewState==='failed'?'새로 확인을 눌러 다시 시도해 주세요.'
   :viewState!=='ready'?'나눔을 확인하는 중입니다.'
   :q?'검색 결과가 없습니다.':'이 조회 범위에 표시할 나눔이 아직 없습니다.';
  $('pastorRows').append(UI.node('p',message,'schedule-empty'));
 }
 $('pastorUnassigned').textContent=unassigned?'청년처 미기재 '+unassigned+'건은 목록에서 제외되어 있습니다. 운영진에게 청년처 등록을 요청해 주세요.':'';
 updateRefreshButton();
}
function updateRefreshButton(){
 const button=$('pastorRefresh');
 button.disabled=busy||!navigator.onLine;
 button.setAttribute('aria-busy',String(busy));
 button.textContent=busy?'확인 중…':'새로 확인';
}
async function load({manual=false}={}){
 if(!session||busy||document.hidden||!navigator.onLine||$('assignmentView').hidden)return;
 if(!manual&&Date.now()-lastAttempt<3000)return;
 const gen=generation,credentials=session;
 lastAttempt=Date.now();
 busy=true;
 if(viewState!=='ready'){$('pastorStatus').textContent='최신 나눔을 확인하고 있습니다.';}
 updateRefreshButton();
 try{
  let result;
  try{result=await Cloud.call('/pastor/read',credentials)}
  catch(error){
   if(error.status!==409||gen!==generation)throw error;
   result=await Cloud.call('/pastor/read',credentials);
  }
  if(gen!==generation)return;
  RV.assert(Array.isArray(result.rows)&&result.rows.length<=2000&&Number.isSafeInteger(result.checkedAt),'나눔 응답을 확인하지 못했습니다.');
  for(const row of result.rows){
   RV.assert(typeof row.name==='string'&&typeof row.group==='string'&&typeof row.department==='string'&&(!row.roles||Array.isArray(row.roles))&&typeof row.text==='string'&&row.text.length<=1000&&Number.isSafeInteger(row.updated),'나눔 형식을 확인하지 못했습니다.');
  }
  const scopeChanged=applyDepartments(result.scopes||result.departments);
  RV.assert(result.rows.every(row=>RV.pastorRowAllowed(row,departments)),'허용된 조회 범위의 응답을 확인하지 못했습니다.');
  const nextRows=result.enabled?result.rows:[];
  const nextUnassigned=result.enabled?(result.unassigned||0):0;
  const changed=scopeChanged||viewState!=='ready'||JSON.stringify(rows)!==JSON.stringify(nextRows)||unassigned!==nextUnassigned;
  rows=nextRows;
  unassigned=nextUnassigned;
  viewState='ready';
  $('pastorStatus').textContent=result.enabled?'최신 나눔 확인: '+displayTime(result.checkedAt):'운영진이 공유 기능을 껐습니다.';
  if(changed)render();
 }catch(error){
  if(gen!==generation)return;
  if(error.status===401){lock('조회 권한을 확인하려면 다시 로그인해 주세요.');return}
  rows=[];
  unassigned=0;
  viewState='failed';
  $('pastorStatus').textContent='최신 나눔을 확인하지 못했습니다. '+error.message;
  render();
 }finally{
  if(gen===generation){busy=false;updateRefreshButton();}
 }
}
$('pastorLogin').onsubmit=async e=>{e.preventDefault();if(busy)return;if(!navigator.onLine){$('pastorLoginStatus').textContent='목회자 조회에는 인터넷 연결이 필요합니다.';return}const name=$('pastorName').value.trim(),pass=$('pastorPassword').value,gen=++generation;busy=true;$('pastorLoginButton').disabled=true;$('pastorLoginStatus').textContent='목회자 계정을 확인하고 있습니다.';try{await Cloud.setup();const info=await Cloud.call('/pastor/info',{name}),credential=await PastorAuth.credential(pass,Cloud.config.event,info.salt),result=await Cloud.call('/pastor/login',{name,credential,departmentVersion:2,scopeVersion:3,classificationVersion:1});if(gen!==generation)return;applyDepartments(result.scopes||result.departments);session={name,credential,departmentVersion:2,scopeVersion:3,classificationVersion:1};record={session:{config:Cloud.config}};$('pastorLogin').reset();$('pastorWho').textContent=result.name;$('pastorGate').hidden=true;$('myInfo').hidden=false;$('pastorLoginStatus').textContent='';busy=false;rows=[];viewState='idle';lastAttempt=0;render();resetTimer();Schedule.prime(Cloud.config);await load()}catch(e){if(gen===generation)$('pastorLoginStatus').textContent=e.status===404?'목회자 서버 기능을 아직 준비 중입니다. 잠시 후 다시 시도해 주세요.':e.message}finally{$('pastorPassword').value='';if(gen===generation){busy=false;$('pastorLoginButton').disabled=false}}};
$('pastorLogout').onclick=()=>lock();$('pastorRefresh').onclick=()=>{UI.checkShell?.();return load({manual:true})};
$('assignmentTab').addEventListener('click',()=>load());
$('pastorSearch').oninput=render;$('pastorSort').onchange=render;
document.querySelectorAll('[data-department]').forEach(b=>b.onclick=()=>{if(!departments.includes(b.dataset.department))return;dept=b.dataset.department;$('pastorSearch').value='';render()});
['pointerdown','keydown'].forEach(type=>addEventListener(type,resetTimer));addEventListener('offline',()=>{if(session)lock('인터넷 연결이 끊겨 나눔 화면을 잠갔습니다. 다시 연결한 뒤 로그인해 주세요.')});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&session){generation++;busy=false;rows=[];unassigned=0;viewState='idle';lastAttempt=0;render()}else if(session)load()});addEventListener('focus',load);addEventListener('pageshow',load);setInterval(()=>{if(session&&!document.hidden)load()},60000);render();
})();
