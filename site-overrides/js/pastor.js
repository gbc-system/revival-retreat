/* Read-only pastor view. Credentials and reflection rows are held in memory only. */
var record=null;
(function(){'use strict';const $=UI.$;let session=null,rows=[],dept='__all',generation=0,busy=false,timer=null,unassigned=0;
let exampleMode=new URL(location.href).searchParams.get('examples')==='1';
const exampleSamples=[{"name":"[예시] 김하늘","group":"1조","department":"1청년처","division":"1청년처","roles":[],"text":"말씀을 읽고 기도하는 기쁨을 회복하고 싶어요.","updated":1800000000},{"name":"[예시] 이서준","group":"2조","department":"1청년처","division":"1청년처","roles":[],"text":"진로에 대한 불안보다 하나님을 신뢰하는 마음이 커지면 좋겠어요.","updated":1799999700},{"name":"[예시] 박지우","group":"3조","department":"1청년처","division":"1청년처","roles":[],"text":"가족에게 먼저 다가가고 사랑을 표현하고 싶어요.","updated":1799999400},{"name":"[예시] 정다은","group":"4조","department":"1청년처","division":"1청년처","roles":[],"text":"다른 사람과 비교하지 않고 나를 소중하게 여기고 싶어요.","updated":1799999100},{"name":"[예시] 최도윤","group":"5조","department":"1청년처","division":"1청년처","roles":[],"text":"예배에 집중하며 감사하는 마음이 살아나길 바라요.","updated":1799998800},{"name":"[예시] 한서연","group":"6조","department":"2청년처","division":"2청년처","roles":[],"text":"직장생활로 지친 마음을 회복하고 일상에서 기쁨을 찾고 싶어요.","updated":1799998500},{"name":"[예시] 윤지호","group":"7조","department":"2청년처","division":"2청년처","roles":[],"text":"공동체에 마음을 열고 함께 신앙생활을 하고 싶어요.","updated":1799998200},{"name":"[예시] 임수빈","group":"8조","department":"2청년처","division":"2청년처","roles":[],"text":"새로운 도전 앞에서 두려움보다 믿음을 선택하고 싶어요.","updated":1799997900},{"name":"[예시] 조현우","group":"9조","department":"2청년처","division":"2청년처","roles":[],"text":"상대방을 이해하고 따뜻하게 말하는 사람이 되고 싶어요.","updated":1799997600},{"name":"[예시] 신예은","group":"10조","department":"2청년처","division":"2청년처","roles":[],"text":"분주한 생활 속에서도 매일 기도하는 시간을 되찾고 싶어요.","updated":1799997300},{"name":"[예시] 오민준","group":"11조","department":"3청년처","division":"3청년처","roles":[],"text":"오래 품고 있던 서운함을 내려놓고 용서하는 마음을 배우고 싶어요.","updated":1799997000},{"name":"[예시] 유채원","group":"12조","department":"3청년처","division":"3청년처","roles":[],"text":"하나님이 주신 은사를 발견하고 기쁘게 섬기고 싶어요.","updated":1799996700},{"name":"[예시] 강시온","group":"13조","department":"3청년처","division":"3청년처","roles":[],"text":"지친 몸과 마음을 돌보고 쉼 가운데 하나님을 만나고 싶어요.","updated":1799996400},{"name":"[예시] 백주원","group":"14조","department":"3청년처","division":"3청년처","roles":[],"text":"작은 일에도 감사하며 오늘 주신 은혜를 발견하고 싶어요.","updated":1799996100},{"name":"[예시] 문지안","group":"15조","department":"3청년처","division":"3청년처","roles":[],"text":"배운 말씀을 관계와 일상에서 실천하는 믿음을 갖고 싶어요.","updated":1799995800},{"name":"[예시] 서은우","group":"16조","department":"4청년처","division":"4청년처","roles":[],"text":"미래에 대한 염려를 내려놓고 하나님이 주시는 평안을 누리고 싶어요.","updated":1799995500},{"name":"[예시] 송지안","group":"17조","department":"4청년처","division":"4청년처","roles":[],"text":"가까운 사람의 말을 끝까지 듣고 마음을 이해하고 싶어요.","updated":1799995200},{"name":"[예시] 장하준","group":"18조","department":"4청년처","division":"4청년처","roles":[],"text":"익숙해진 신앙생활 속에서 하나님을 향한 첫사랑을 회복하고 싶어요.","updated":1799994900},{"name":"[예시] 배수아","group":"19조","department":"4청년처","division":"4청년처","roles":[],"text":"혼자 감당하던 고민을 나누고 도움을 구할 용기를 얻고 싶어요.","updated":1799994600},{"name":"[예시] 차도현","group":"20조","department":"4청년처","division":"4청년처","roles":[],"text":"성공과 성과에 쫓기기보다 하나님 안에서 내 가치를 발견하고 싶어요.","updated":1799994300}];
let viewState='idle',lastAttempt=0,departments=[];
function displayRows(){return exampleMode?(viewState==='ready'?exampleSamples.filter(row=>departments.includes(row.department)):[]):rows;}
function exampleControls(){const button=$('pastorExampleToggle'),banner=$('pastorExampleNotice');if(button){button.textContent=exampleMode?'실제 나눔으로 돌아가기':'예시 나눔 보기';button.setAttribute('aria-pressed',String(exampleMode));button.disabled=busy||!session||!navigator.onLine;}if(banner)banner.hidden=!session||!exampleMode;}
const pastorPoll=Lookup.poll(10*60000);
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
function lock(message='로그아웃했습니다.'){generation++;exampleMode=false;exampleControls();session=null;record=null;rows=[];departments=[];unassigned=0;viewState='idle';lastAttempt=0;busy=false;clearTimeout(timer);$('pastorLogin').reset();$('myInfo').hidden=true;$('pastorGate').hidden=false;$('pastorRows').replaceChildren();document.querySelectorAll('[data-department]').forEach(button=>{button.hidden=true;button.disabled=true});$('pastorSearch').value='';$('pastorStatus').textContent='';$('pastorWho').textContent='목회자 전용';$('pastorLoginStatus').textContent=message;$('pastorLoginButton').disabled=false;}
function render(){
 const q=$('pastorSearch').value.trim().replace(/\s/g,'').toLowerCase(),sort=$('pastorSort').value;
 const shown=displayRows(),current=shown.filter(r=>(dept==='__all'||RV.pastorDivision(r)===dept)&&(!q||(r.name+r.group).replace(/\s/g,'').toLowerCase().includes(q)));
 current.sort(sort==='name'?(a,b)=>a.name.localeCompare(b.name,'ko'):sort==='group'?(a,b)=>a.group.localeCompare(b.group,'ko',{numeric:true}):(a,b)=>b.updated-a.updated);
 exampleControls();$('pastorCount').textContent=dept?(exampleMode?'예시 · ':'')+(dept==='__all'?'모아보기':dept)+' · '+current.length+'명의 나눔':'조회 범위가 지정되지 않았습니다.';$('pastorRows').replaceChildren();
 const tabs=document.querySelector('.pastor-departments');tabs.replaceChildren();
 for(const scope of departments.length>1?['__all',...departments]:departments){const b=UI.node('button',scope==='__all'?'모아보기':scope);b.type='button';b.dataset.department=scope;b.setAttribute('aria-pressed',String(scope===dept));b.append(UI.node('span',String(shown.filter(r=>scope==='__all'||RV.pastorDivision(r)===scope).length)));b.onclick=()=>{dept=scope;$('pastorSearch').value='';render()};tabs.append(b)}
 for(const r of current){const card=UI.node('article',undefined,'pastor-reflection'),head=UI.node('div',undefined,'pastor-person');head.append(UI.node('h3',r.name),UI.node('span',r.group,'pastor-group'));card.append(head);head.append(UI.node('span',RV.pastorDivision(r),'pastor-group'));if(r.text.length>160||r.text.split('\n').length>4){const details=UI.node('details',undefined,'pastor-long-note');details.append(UI.node('summary',r.text.slice(0,100).trim()+'… · 전체 보기'),UI.node('p',r.text));card.append(details)}else card.append(UI.node('p',r.text));card.append(UI.node('small',exampleMode?'가상 인물의 예시 내용':displayTime(r.updated)+' 작성','pastor-note-date'));$('pastorRows').append(card)}
 if(!current.length){
  const message=viewState==='failed'?'새로 확인을 눌러 다시 시도해 주세요.'
   :viewState!=='ready'?'나눔을 확인하는 중입니다.'
   :q?'검색 결과가 없습니다.':exampleMode?'이 조회 범위의 예시는 없습니다. 1~4청년처 예시를 제공합니다.':'이 조회 범위에 표시할 나눔이 아직 없습니다.';
  $('pastorRows').append(UI.node('p',message,'schedule-empty'));
 }
 $('pastorUnassigned').textContent=!exampleMode&&unassigned?'소속 미기재·확인 필요 '+unassigned+'건은 목록에서 제외되어 있습니다. 운영진에게 소속 등록을 요청해 주세요.':'';
 updateRefreshButton();
}
function updateRefreshButton(){
 exampleControls();
 const button=$('pastorRefresh');
 button.disabled=busy||!navigator.onLine;
 button.setAttribute('aria-busy',String(busy));
 button.textContent=busy?'확인 중…':exampleMode?'조회 권한 확인':'새로 확인';
}
async function load({manual=false}={}){
 if(!session||busy||document.hidden||!navigator.onLine||$('assignmentView').hidden)return;
 if(!manual&&(Date.now()-lastAttempt<3000||viewState!=='idle'&&!pastorPoll.due()))return;pastorPoll.start();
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
  viewState='ready';pastorPoll.success();
  $('pastorStatus').textContent=exampleMode?'가상 예시를 보고 있습니다. 실제 나눔은 ‘실제 나눔으로 돌아가기’에서 확인하세요.':result.enabled?'최신 나눔 확인: '+displayTime(result.checkedAt):'운영진이 공유 기능을 껐습니다.';
  if(changed)render();
 }catch(error){
  if(gen!==generation)return;pastorPoll.failure(error);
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
if($('pastorExampleToggle'))$('pastorExampleToggle').onclick=async()=>{if(!session||busy||!navigator.onLine)return;exampleMode=!exampleMode;$('pastorSearch').value='';rows=[];viewState='idle';render();await load({manual:true});};
$('pastorLogout').onclick=()=>lock();$('pastorRefresh').onclick=()=>{UI.checkShell?.();return load({manual:true})};
$('assignmentTab').addEventListener('click',()=>load());
$('pastorSearch').oninput=render;$('pastorSort').onchange=render;
document.querySelectorAll('[data-department]').forEach(b=>b.onclick=()=>{if(!departments.includes(b.dataset.department))return;dept=b.dataset.department;$('pastorSearch').value='';render()});
['pointerdown','keydown'].forEach(type=>addEventListener(type,resetTimer));addEventListener('offline',()=>{if(session)lock('인터넷 연결이 끊겨 나눔 화면을 잠갔습니다. 다시 연결한 뒤 로그인해 주세요.')});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&session){generation++;busy=false;rows=[];unassigned=0;viewState='idle';lastAttempt=0;render()}else if(session)load()});addEventListener('focus',load);addEventListener('pageshow',load);setInterval(()=>{if(session&&!document.hidden)load()},60000);render();
})();
