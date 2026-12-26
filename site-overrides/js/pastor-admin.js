(function(){
'use strict';
const $=UI.$;
let generation=0,active=false,busy=false,editing=null;
const online=()=>!!Cloud.session&&!Cloud.offline&&navigator.onLine&&!$('workspace').hidden;
let scopeSupport=false,classificationSupport=false;
const departmentLabel=values=>{const scopes=RV.normalizePastorScopes(values);return scopes.includes('*')?'전체 (처부장단 제외)':scopes.join(' + ')};
const accountScopes=account=>RV.normalizePastorScopes(account.scopes||account.department||'*');
function selectedScopes(id){return RV.normalizePastorScopes([...$(id).querySelectorAll('input:checked')].map(input=>input.value))}
function assignScopes(id,values){const selected=RV.normalizePastorScopes(values);for(const input of $(id).querySelectorAll('input'))input.checked=selected.includes(input.value)}
function scopePayload(scopes){if(scopes.includes('새가족초원')&&!classificationSupport)throw Error('새가족초원 권한을 지정하려면 로그인 서버를 최신 버전으로 배포하세요.');if(scopeSupport)return {scopes};if(scopes.length===1&&['*','1청년처','2청년처','3청년처','4청년처'].includes(scopes[0]))return {department:scopes[0]};throw Error('복수 범위·역할 권한을 저장하려면 로그인 서버를 먼저 최신 버전으로 배포하세요.')}
for(const id of ['pastorAccountDepartment','pastorAccountEditDepartment'])$(id).addEventListener('change',event=>{const input=event.target;if(input.type!=='checkbox'||!input.checked)return;for(const other of $(id).querySelectorAll('input'))if(other!==input&&(input.value==='*'||other.value==='*'))other.checked=false});

function controls(){
 for(const id of ['pastorAccountCreate','pastorAccountRefresh','pastorAccountEditSave','pastorAccountDelete'])$(id).disabled=busy||!online();
 $('pastorAccountRows').querySelectorAll('button').forEach(button=>button.disabled=busy||!online());
 $('pastorAccountRefresh').setAttribute('aria-busy',String(busy));
}
function status(text){$('pastorAccountStatus').textContent=text;controls()}
function closeEditor(){
 if($('pastorAccountEditor').open)$('pastorAccountEditor').close();
 editing=null;
 $('pastorAccountEditForm').reset();
 $('pastorAccountEditStatus').textContent='';
}
function openEditor(account){
 if(!online()||busy)return;
 editing={...account};
 $('pastorAccountEditForm').reset();
 $('pastorAccountEditName').value=account.name;
 assignScopes('pastorAccountEditDepartment',accountScopes(account));
 $('pastorAccountEditEnabled').value=account.enabled?'enabled':'disabled';
 $('pastorAccountEditorTitle').textContent=account.name+'님 계정 수정';
 $('pastorAccountEditStatus').textContent='';
 controls();
 $('pastorAccountEditor').showModal();
 $('pastorAccountEditName').focus();
}
function draw(accounts){
 $('pastorAccountRows').replaceChildren();
 $('pastorAccountCount').textContent=accounts.filter(account=>account.enabled).length+'명 사용 중 · 전체 '+accounts.length+'명';
 if(!accounts.length){
  $('pastorAccountRows').append(UI.node('p','등록된 목회자가 없습니다. 아래에서 새 계정을 등록해 주세요.','pastor-account-empty'));
  $('pastorCreateSection').open=true;
  return;
 }
 for(const account of accounts){
  const card=UI.node('button',undefined,'pastor-account-card');
  card.type='button';
  card.setAttribute('aria-label',account.name+' 계정 수정');
  const head=UI.node('span',undefined,'pastor-account-card-head');
  head.append(UI.node('strong',account.name),UI.node('span',account.enabled?'사용 중':'사용 중지','pastor-account-badge'+(account.enabled?' is-active':'')));
  const details=UI.node('span',account.enabled?departmentLabel(accountScopes(account))+' 조회':'조회 권한이 중지된 계정','pastor-account-card-detail');
  const bottom=UI.node('span',undefined,'pastor-account-card-bottom');
  bottom.append(UI.node('span',account.updated?'최근 수정 '+new Date(account.updated*1000).toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric'}):''),UI.node('span','계정·조회 범위 수정'));
  card.append(head,details,bottom);
  card.onclick=()=>openEditor(account);
  $('pastorAccountRows').append(card);
 }
}
async function load(){
 if(!online()||busy)return;
 const gen=generation,token=Cloud.session.token;
 busy=true;
 status('계정 목록을 불러오고 있습니다.');
 try{
  const result=await Cloud.call('/admin/pastors',{token,action:'list'});
  if(gen!==generation)return;
  scopeSupport=result.scopeVersion===3;classificationSupport=result.classificationVersion===1;draw(result.accounts);
  status('계정을 선택하면 조회 범위와 로그인 정보를 수정하거나 계정을 삭제할 수 있습니다.');
 }catch(error){if(gen===generation)status(error.message)}
 finally{if(gen===generation){busy=false;controls()}}
}
function checkPassword(pass,again,required){
 if(!pass&&!again&&!required)return;
 if(pass.length<4||pass.length>256||pass.trim()!==pass)throw Error('비밀번호는 앞뒤 공백 없이 4~256자로 입력하세요.');
 if(pass!==again)throw Error('비밀번호 확인이 일치하지 않습니다.');
}
$('pastorAccountForm').onsubmit=async event=>{
 event.preventDefault();
 if(!online()||busy)return;
 const pass=$('pastorAccountPassword').value,name=$('pastorAccountName').value.trim(),gen=generation,token=Cloud.session.token;
 let department;
 try{
  checkPassword(pass,$('pastorAccountConfirm').value,true);
  department=selectedScopes('pastorAccountDepartment');scopePayload(department);
 }catch(error){status(error.message);return}
 if(!confirm(name+'님에게 '+departmentLabel(department)+'의 공유 허용 나눔을 조회하는 권한을 부여할까요?'))return;
 busy=true;
 status('목회자 계정을 등록하고 있습니다.');
 try{
  const salt=RV.random(16),credential=await PastorAuth.credential(pass,Cloud.config.event,salt);
  if(gen!==generation||!online())return;
  await Cloud.call('/admin/pastors',{token,action:'create',name,...scopePayload(department),salt,credential});
  if(gen!==generation)return;
  $('pastorAccountForm').reset();
  $('pastorCreateSection').open=false;
  busy=false;
  await load();
  UI.toast('목회자 계정을 등록했습니다. 성명과 비밀번호를 해당 목회자에게 전달해 주세요.');
 }catch(error){if(gen===generation)status(error.message)}
 finally{
  $('pastorAccountPassword').value='';
  $('pastorAccountConfirm').value='';
  if(gen===generation){busy=false;controls()}
 }
};
$('pastorAccountEditForm').onsubmit=async event=>{
 event.preventDefault();
 if(!editing||!online()||busy)return;
 const account={...editing},gen=generation,token=Cloud.session.token,name=$('pastorAccountEditName').value.trim();
 const enabled=$('pastorAccountEditEnabled').value==='enabled',pass=$('pastorAccountEditPassword').value,again=$('pastorAccountEditConfirm').value;
 let department;
 try{
  if(!name||name.length>80)throw Error('성명을 1~80자로 입력하세요.');
  checkPassword(pass,again,false);
  department=selectedScopes('pastorAccountEditDepartment');scopePayload(department);
  if(name===account.name&&JSON.stringify(department)===JSON.stringify(accountScopes(account))&&enabled===account.enabled&&!pass)throw Error('변경한 내용이 없습니다.');
 }catch(error){$('pastorAccountEditStatus').textContent=error.message;return}
 const changes=[name!==account.name?'성명 변경':'',JSON.stringify(department)!==JSON.stringify(accountScopes(account))?'조회 범위 '+departmentLabel(department):'',pass?'비밀번호 변경':'',enabled!==account.enabled?(enabled?'조회 권한 다시 부여':'조회 권한 중지'):''].filter(Boolean);
 if(!confirm(account.name+'님 계정의 '+changes.join(' · ')+'을 저장할까요?'))return;
 busy=true;
 controls();
 $('pastorAccountEditStatus').textContent='수정 내용을 저장하고 있습니다.';
 try{
  const data={token,action:'update',username:account.username,revision:account.revision,name,enabled,...scopePayload(department)};
  if(pass){data.salt=RV.random(16);data.credential=await PastorAuth.credential(pass,Cloud.config.event,data.salt)}
  if(gen!==generation||!online())return;
  await Cloud.call('/admin/pastors',data);
  if(gen!==generation)return;
  closeEditor();
  busy=false;
  await load();
  UI.toast('목회자 계정을 수정했습니다.'+(pass?' 새 비밀번호를 해당 목회자에게 전달해 주세요.':''));
 }catch(error){if(gen===generation)$('pastorAccountEditStatus').textContent=error.message}
 finally{
  $('pastorAccountEditPassword').value='';
  $('pastorAccountEditConfirm').value='';
  if(gen===generation){busy=false;controls()}
 }
};
$('pastorAccountDelete').onclick=async()=>{
 if(!editing||!online()||busy)return;
 const account={...editing},gen=generation,token=Cloud.session.token;
 if(!confirm(account.name+'님 목회자 계정을 삭제할까요? 삭제하면 이 계정으로 로그인하거나 나눔을 조회할 수 없습니다. 다시 이용하려면 계정을 새로 등록해야 합니다.'))return;
 busy=true;
 controls();
 $('pastorAccountEditStatus').textContent='목회자 계정을 삭제하고 있습니다.';
 try{
  await Cloud.call('/admin/pastors',{token,action:'delete',username:account.username,revision:account.revision});
  if(gen!==generation)return;
  closeEditor();
  busy=false;
  await load();
  UI.toast(account.name+'님 목회자 계정을 삭제했습니다.');
 }catch(error){if(gen===generation)$('pastorAccountEditStatus').textContent=error.message}
 finally{if(gen===generation){busy=false;controls()}}
};
$('pastorAccountEditorClose').onclick=closeEditor;
$('pastorAccountEditCancel').onclick=closeEditor;
$('pastorAccountEditor').onclose=()=>{editing=null;$('pastorAccountEditForm').reset();$('pastorAccountEditStatus').textContent=''};
$('pastorAccountRefresh').onclick=load;
function observe(){
 const next=!$('workspace').hidden;
 if(next&&!active){active=true;generation++;$('pastorAccounts').open=false;load()}
 else if(!next&&active){
  active=false;generation++;busy=false;closeEditor();
  $('pastorAccountForm').reset();$('pastorAccountRows').replaceChildren();$('pastorAccountCount').textContent='';$('pastorAccounts').open=false;
  status('온라인 관리자 로그인 후 계정을 관리할 수 있습니다.');
 }
}
new MutationObserver(observe).observe($('workspace'),{attributes:true,attributeFilter:['hidden']});
addEventListener('offline',()=>{generation++;busy=false;closeEditor();$('pastorAccountForm').reset();controls()});
addEventListener('online',load);
observe();
})();
