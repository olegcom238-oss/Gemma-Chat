
(function(){
'use strict';

/* ========== CONSTANTS ========== */
const LS_SETTINGS='gemma_chat_settings';
const LS_CHATS='gemma_chat_chats';
const LS_ACTIVE='gemma_chat_active';
const DEFAULT_SETTINGS={
  server:'http://127.0.0.1:8080',
  apiKey:'',
  model:'gemma-3-1b-it',
  system:'',
  temperature:0.7,
  maxTokens:512,
  stream:true,
  voice:true
};

/* ========== STATE ========== */
let settings={...DEFAULT_SETTINGS};
let chats=[];
let activeChatId=null;
let abortController=null;
let isGenerating=false;
let recognition=null;
let synthesis=window.speechSynthesis||null;
let currentSpeakUtterance=null;

/* ========== DOM ========== */
const $=id=>document.getElementById(id);
const sidebar=$('sidebar'),overlay=$('overlay');
const chatListEl=$('chatList'),messagesEl=$('messages'),chatScroll=$('chatScroll'),welcomeEl=$('welcome');
const msgInput=$('msgInput'),sendBtn=$('sendBtn'),micBtn=$('micBtn');
const statusDot=$('statusDot'),topbarTitle=$('topbarTitle');
const settingsModal=$('settingsModal');
const cfgServer=$('cfgServer'),cfgApiKey=$('cfgApiKey'),cfgModel=$('cfgModel'),
      cfgSystem=$('cfgSystem'),cfgTemp=$('cfgTemp'),cfgMaxTokens=$('cfgMaxTokens'),
      cfgStream=$('cfgStream'),cfgVoice=$('cfgVoice');
const modelsListEl=$('modelsList'),modelsError=$('modelsError'),connError=$('connError');

/* ========== STORAGE ========== */
function loadSettings(){
  try{
    const raw=localStorage.getItem(LS_SETTINGS);
    if(raw) settings={...DEFAULT_SETTINGS,...JSON.parse(raw)};
  }catch(e){}
  cfgServer.value=settings.server;
  cfgApiKey.value=settings.apiKey;
  cfgModel.value=settings.model;
  cfgSystem.value=settings.system;
  cfgTemp.value=settings.temperature;
  cfgMaxTokens.value=settings.maxTokens;
  cfgStream.checked=settings.stream;
  cfgVoice.checked=settings.voice;
}
function saveSettings(){
  settings={
    server:cfgServer.value.trim()||DEFAULT_SETTINGS.server,
    apiKey:cfgApiKey.value.trim(),
    model:cfgModel.value.trim()||DEFAULT_SETTINGS.model,
    system:cfgSystem.value.trim(),
    temperature:parseFloat(cfgTemp.value)||0.7,
    maxTokens:parseInt(cfgMaxTokens.value,10)||512,
    stream:cfgStream.checked,
    voice:cfgVoice.checked
  };
  try{localStorage.setItem(LS_SETTINGS,JSON.stringify(settings));}catch(e){}
  settingsModal.classList.remove('show');
  checkStatus();
}
function loadChats(){
  try{
    const raw=localStorage.getItem(LS_CHATS);
    if(raw) chats=JSON.parse(raw);
  }catch(e){ chats=[]; }
  const active=localStorage.getItem(LS_ACTIVE);
  if(active && chats.find(c=>c.id===active)) activeChatId=active;
  else if(chats.length) activeChatId=chats[0].id;
  else newChat();
}
function saveChats(){
  try{
    localStorage.setItem(LS_CHATS,JSON.stringify(chats));
    localStorage.setItem(LS_ACTIVE,activeChatId||'');
  }catch(e){}
}

/* ========== CHAT MANAGEMENT ========== */
function newChat(){
  const id=Date.now().toString(36)+Math.random().toString(36).slice(2,6);
  const chat={id,title:'Новый чат',messages:[],createdAt:Date.now()};
  chats.unshift(chat);
  activeChatId=id;
  saveChats();
  renderChatList();
  renderMessages();
  updateTopbar();
  return chat;
}
function getActiveChat(){
  return chats.find(c=>c.id===activeChatId)||null;
}
function deleteChat(id){
  if(!confirm('Удалить этот чат?')) return;
  chats=chats.filter(c=>c.id!==id);
  if(activeChatId===id){
    activeChatId=chats.length?chats[0].id:null;
    if(!activeChatId) newChat();
    else { renderMessages(); updateTopbar(); }
  }
  saveChats();
  renderChatList();
}
function renameChat(id){
  const chat=chats.find(c=>c.id===id);
  if(!chat) return;
  const name=prompt('Новое название:',chat.title);
  if(name&&name.trim()){
    chat.title=name.trim();
    saveChats();
    renderChatList();
    updateTopbar();
  }
}

/* ========== RENDER ========== */
function renderChatList(){
  chatListEl.innerHTML='';
  chats.forEach(chat=>{
    const el=document.createElement('div');
    el.className='chat-item'+(chat.id===activeChatId?' active':'');
    el.innerHTML=`<span class="chat-item-title">${escapeHtml(chat.title)}</span>
      <span class="chat-item-actions">
        <button data-rename="${chat.id}" title="Переименовать">✏️</button>
        <button data-delete="${chat.id}" title="Удалить">🗑</button>
      </span>`;
    el.addEventListener('click',e=>{
      if(e.target.closest('[data-rename]')){ e.stopPropagation(); renameChat(chat.id); return; }
      if(e.target.closest('[data-delete]')){ e.stopPropagation(); deleteChat(chat.id); return; }
      activeChatId=chat.id;
      saveChats();
      renderChatList();
      renderMessages();
      updateTopbar();
      closeSidebarMobile();
    });
    chatListEl.appendChild(el);
  });
}

function renderMessages(){
  const chat=getActiveChat();
  messagesEl.innerHTML='';
  if(!chat||chat.messages.length===0){
    welcomeEl.style.display='flex';
    return;
  }
  welcomeEl.style.display='none';
  chat.messages.forEach((msg,idx)=>{
    appendMessageEl(msg.role,msg.content,idx===chat.messages.length-1&&msg.role==='assistant');
  });
  scrollBottom();
}

function appendMessageEl(role,content,showRegen){
  const div=document.createElement('div');
  div.className='msg '+role;
  const avatar=document.createElement('div');
  avatar.className='msg-avatar';
  avatar.textContent=role==='user'?'Вы':'AI';
  const body=document.createElement('div');
  body.className='msg-body';
  const bubble=document.createElement('div');
  bubble.className='msg-bubble';
  bubble.innerHTML=renderMarkdown(content);
  const actions=document.createElement('div');
  actions.className='msg-actions';
  const copyBtn=document.createElement('button');
  copyBtn.textContent='📋 Копировать';
  copyBtn.addEventListener('click',()=>{
    navigator.clipboard.writeText(content).then(()=>{
      copyBtn.textContent='✅ Скопировано';
      setTimeout(()=>copyBtn.textContent='📋 Копировать',1500);
    }).catch(()=>{});
  });
  actions.appendChild(copyBtn);
  if(role==='assistant'){
    if(showRegen){
      const regenBtn=document.createElement('button');
      regenBtn.textContent='🔄 Ещё';
      regenBtn.addEventListener('click',()=>regenerate());
      actions.appendChild(regenBtn);
    }
    const speakBtn=document.createElement('button');
    speakBtn.textContent='🔊 Озвучить';
    speakBtn.addEventListener('click',()=>{
      if(synthesis&&synthesis.speaking){ stopSpeak(); return; }
      speakText(content,bubble);
    });
    actions.appendChild(speakBtn);
  }
  body.appendChild(bubble);
  body.appendChild(actions);
  div.appendChild(avatar);
  div.appendChild(body);
  messagesEl.appendChild(div);
  return bubble;
}

function updateTopbar(){
  const chat=getActiveChat();
  topbarTitle.textContent=chat?chat.title:'Gemma Chat';
}

function scrollBottom(){
  requestAnimationFrame(()=>{ chatScroll.scrollTop=chatScroll.scrollHeight; });
}

function showWelcomeIfEmpty(){
  const chat=getActiveChat();
  if(!chat||chat.messages.length===0) welcomeEl.style.display='flex';
  else welcomeEl.style.display='none';
}

/* ========== MARKDOWN (MINIMAL) ========== */
function escapeHtml(s){
  return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}


function highlightCode(code){
  const escaped=escapeHtml(code);

  const token=/\/\/[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b\d+(?:\.\d+)?\b|\b(?:const|let|var|function|return|if|else|for|while|new|class|try|catch|throw|async|await|true|false|null|undefined|this)\b|[A-Za-z_$А-Яа-яЁё_][\w$А-Яа-яЁё]*(?=\s*\()/g;

  return escaped.replace(token,part=>{
    let cls='';

    if(part.startsWith('//')) cls='syntax-comment';
    else if(/^["'`]/.test(part)) cls='syntax-string';
    else if(/^\d/.test(part)) cls='syntax-number';
    else if(/^(const|let|var|function|return|if|else|for|while|new|class|try|catch|throw|async|await|true|false|null|undefined|this)$/.test(part)) cls='syntax-keyword';
    else cls='syntax-function';

    return '<span class="'+cls+'">'+part+'</span>';
  });
}



function renderMarkdown(text){
  const blocks=[];

  let source=String(text).replace(/```(\w*)\n?([\s\S]*?)```/g,(_,lang,code)=>{
    blocks.push('<pre><code>'+highlightCode(code.trim())+'</code></pre>');
    return '@@CODE'+(blocks.length-1)+'@@';
  });

  let html=escapeHtml(source);

  html=html.replace(/@@CODE(\d+)@@/g,(_,i)=>blocks[Number(i)]);
  html=html.replace(/`([^`]+)`/g,'<code>$1</code>');
  html=html.replace(/\*\*([^*]+)\*\*/g,'<strong>$1</strong>');
  html=html.replace(/\*([^*]+)\*/g,'<em>$1</em>');

  return html;
}



/* ========== API ========== */
async function fetchModels(){
  modelsError.textContent='';
  modelsListEl.innerHTML='';
  const server=cfgServer.value.trim().replace(/\/+$/,'');
  if(!server){ modelsError.textContent='Укажите адрес сервера'; return; }
  try{
    const headers={};
    if(cfgApiKey.value.trim()) headers['Authorization']='Bearer '+cfgApiKey.value.trim();
    const res=await fetch(server+'/v1/models',{headers});
    if(!res.ok) throw new Error('HTTP '+res.status);
    const data=await res.json();
    const models=(data.data||[]).map(m=>m.id);
    if(!models.length){ modelsError.textContent='Список пуст'; return; }
    models.forEach(id=>{
      const chip=document.createElement('span');
      chip.className='model-chip'+(id===cfgModel.value?' active':'');
      chip.textContent=id;
      chip.addEventListener('click',()=>{
        cfgModel.value=id;
        modelsListEl.querySelectorAll('.model-chip').forEach(c=>c.classList.remove('active'));
        chip.classList.add('active');
      });
      modelsListEl.appendChild(chip);
    });
  }catch(e){
    modelsError.textContent='Ошибка: '+e.message;
  }
}

async function testConnection(){
  connError.textContent='';
  const server=cfgServer.value.trim().replace(/\/+$/,'');
  if(!server){ connError.textContent='Укажите адрес сервера'; return; }
  try{
    const headers={};
    if(cfgApiKey.value.trim()) headers['Authorization']='Bearer '+cfgApiKey.value.trim();
    const res=await fetch(server+'/v1/models',{headers});
    if(!res.ok) throw new Error('HTTP '+res.status);
    connError.textContent='✅ Соединение OK';
    connError.style.color='#22c55e';
    setTimeout(()=>{connError.textContent='';connError.style.color='';},3000);
  }catch(e){
    connError.textContent='❌ '+e.message;
    connError.style.color='var(--danger)';
  }
}

async function checkStatus(){
  try{
    const headers={};
    if(settings.apiKey) headers['Authorization']='Bearer '+settings.apiKey;
    const res=await fetch(settings.server.replace(/\/+$/,'')+'/v1/models',{
      headers,
      signal:AbortSignal.timeout?AbortSignal.timeout(4000):undefined
    });
    statusDot.className='status-dot'+(res.ok?' online':' offline');
  }catch(e){
    statusDot.className='status-dot offline';
  }
}


async function sendMessage(){
  if(isGenerating) return;

  const text=msgInput.value.trim();
  if(!text) return;

  const chat=getActiveChat();
  if(!chat) return;

  msgInput.value='';
  msgInput.style.height='auto';

  chat.messages.push({role:'user',content:text,ts:Date.now()});

  if(chat.messages.length===1){
    chat.title=text.slice(0,40)+(text.length>40?'…':'');
    renderChatList();
    updateTopbar();
  }

  saveChats();
  welcomeEl.style.display='none';
  appendMessageEl('user',text,false);
  scrollBottom();

  isGenerating=true;
  abortController=new AbortController();

  sendBtn.innerHTML='<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>';
  sendBtn.title='Остановить';
  sendBtn.classList.add('stop');
  sendBtn.disabled=false;

  const bubble=appendMessageEl('assistant','',false);
  bubble.innerHTML='<div class="typing"><span></span><span></span><span></span></div>';

  let fullText='';

  try{
    const headers={'Content-Type':'application/json'};
    if(settings.apiKey) headers['Authorization']='Bearer '+settings.apiKey;

    const body={
      model:settings.model,
      messages:[
        {role:'system',content:settings.system},
        ...chat.messages.filter(m=>m.role!=='system').map(m=>({
          role:m.role,
          content:m.content
        }))
      ],
      temperature:settings.temperature,
      max_tokens:settings.maxTokens,
      stream:settings.stream
    };

    const url=settings.server.replace(/\/+$/,'')+'/v1/chat/completions';

    const res=await fetch(url,{
      method:'POST',
      headers,
      body:JSON.stringify(body),
      signal:abortController.signal
    });

    if(!res.ok){
      const err=await res.text().catch(()=>'');
      throw new Error('HTTP '+res.status+': '+err.slice(0,200));
    }

    if(!settings.stream){
      const data=await res.json();

      fullText=data.choices&&data.choices[0]&&data.choices[0].message
        ? data.choices[0].message.content||''
        : '';

    }else{
      const reader=res.body.getReader();
      const decoder=new TextDecoder();

      let buffer='';

      function processLine(line){
        if(!line.startsWith('data:')) return;

        const payload=line.slice(5).trim();
        if(!payload||payload==='[DONE]') return;

        try{
          const obj=JSON.parse(payload);
          const delta=obj.choices&&obj.choices[0]&&obj.choices[0].delta;

          if(delta&&typeof delta.content==='string'&&delta.content){
            fullText+=delta.content;
            bubble.innerHTML=renderMarkdown(fullText);
            scrollBottom();
          }
        }catch(e){}
      }

      while(true){
        const{done,value}=await reader.read();

        if(done){
          buffer+=decoder.decode();
          break;
        }

        buffer+=decoder.decode(value,{stream:true});

        const lines=buffer.split('\n');
        buffer=lines.pop()||'';

        for(const line of lines){
          processLine(line);
        }
      }

      if(buffer.trim()){
        processLine(buffer);
      }
    }

    if(!fullText) fullText='(пустой ответ)';

    chat.messages.push({
      role:'assistant',
      content:fullText,
      ts:Date.now()
    });

    saveChats();
    renderMessages();
    scrollBottom();

    if(settings.voice&&fullText&&synthesis){
      speakText(
        fullText,
        messagesEl.lastElementChild?.querySelector('.msg-bubble')
      );
    }

    statusDot.className='status-dot online';

  }catch(e){
    if(e.name==='AbortError'){
      bubble.innerHTML=renderMarkdown(fullText+'\n\n⏹ *Остановлено*');

      if(fullText){
        chat.messages.push({
          role:'assistant',
          content:fullText,
          ts:Date.now()
        });
      }

      saveChats();
    }else{
      bubble.innerHTML=renderMarkdown('⚠️ Ошибка: '+e.message);
      statusDot.className='status-dot offline';
    }

  }finally{
    isGenerating=false;
    abortController=null;

    sendBtn.innerHTML='<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>';
    sendBtn.title='Отправить';
    sendBtn.classList.remove('stop');
    sendBtn.disabled=false;
  }
}


function stopGeneration(){
  if(abortController) abortController.abort();
}

async function regenerate(){
  if(isGenerating) return;
  const chat=getActiveChat();
  if(!chat||!chat.messages.length) return;
  // remove last assistant message
  while(chat.messages.length&&chat.messages[chat.messages.length-1].role==='assistant'){
    chat.messages.pop();
  }
  if(!chat.messages.length) return;
  saveChats();
  renderMessages();
  // resend last user message
  const lastUser=[...chat.messages].reverse().find(m=>m.role==='user');
  if(lastUser){
    msgInput.value=lastUser.content;
    // remove it from history so sendMessage adds it again
    chat.messages.pop();
    saveChats();
    await sendMessage();
  }
}

/* ========== SPEECH ========== */
function initSpeech(){
  const SR=window.SpeechRecognition||window.webkitSpeechRecognition;
  if(!SR) return;
  recognition=new SR();
  recognition.lang='ru-RU';
  recognition.continuous=false;
  recognition.interimResults=true;
  recognition.onresult=e=>{
    let t='';
    for(let i=e.resultIndex;i<e.results.length;i++) t+=e.results[i][0].transcript;
    msgInput.value=t;
  };
  recognition.onend=()=>{ micBtn.classList.remove('listening'); };
  recognition.onerror=()=>{ micBtn.classList.remove('listening'); };
}
function toggleMic(){
  if(!recognition){ alert('Голосовой ввод не поддерживается'); return; }
  if(micBtn.classList.contains('listening')){
    recognition.stop();
    micBtn.classList.remove('listening');
  }else{
    msgInput.value='';
    recognition.start();
    micBtn.classList.add('listening');
  }
}
function speakText(text,bubble){
  if(!synthesis) return;
  stopSpeak();
  const u=new SpeechSynthesisUtterance(text);
  u.lang='ru-RU';
  u.rate=1.0;
  const voices=synthesis.getVoices();
  const ru=voices.find(v=>v.lang.startsWith('ru'));
  if(ru) u.voice=ru;
  if(bubble){ bubble.classList.add('speaking'); u.onend=()=>bubble.classList.remove('speaking'); }
  currentSpeakUtterance=u;
  synthesis.speak(u);
}
function stopSpeak(){
  if(synthesis){ synthesis.cancel(); }
  if(currentSpeakUtterance){
    const bubbles=messagesEl.querySelectorAll('.msg-bubble.speaking');
    bubbles.forEach(b=>b.classList.remove('speaking'));
    currentSpeakUtterance=null;
  }
}

/* ========== SIDEBAR ========== */
function openSidebar(){ sidebar.classList.add('open'); overlay.classList.add('show'); }
function closeSidebarMobile(){
  if(window.innerWidth<600){ sidebar.classList.remove('open'); overlay.classList.remove('show'); }
}

/* ========== EXPORT ========== */
function exportTxt(){
  const chat=getActiveChat();
  if(!chat||!chat.messages.length){ alert('Нет сообщений'); return; }
  let txt='';
  chat.messages.forEach(m=>{
    txt+=(m.role==='user'?'[Вы]':'[AI]')+':\n'+m.content+'\n\n';
  });
  const blob=new Blob([txt],{type:'text/plain;charset=utf-8'});
  const a=document.createElement('a');
  a.href=URL.createObjectURL(blob);
  a.download=chat.title.replace(/[^a-zа-яё0-9]/gi,'_')+'.txt';
  a.click();
  URL.revokeObjectURL(a.href);
}

/* ========== EVENTS ========== */
function bindEvents(){
  $('openSidebar').addEventListener('click',openSidebar);
  $('closeSidebar').addEventListener('click',()=>{sidebar.classList.remove('open');overlay.classList.remove('show');});
  overlay.addEventListener('click',()=>{sidebar.classList.remove('open');overlay.classList.remove('show');});
  $('newChatBtn').addEventListener('click',()=>{newChat();closeSidebarMobile();});
  $('settingsBtn').addEventListener('click',()=>settingsModal.classList.add('show'));
  $('closeSettings').addEventListener('click',()=>settingsModal.classList.remove('show'));
  settingsModal.addEventListener('click',e=>{if(e.target===settingsModal)settingsModal.classList.remove('show');});
  $('saveSettingsBtn').addEventListener('click',saveSettings);
  $('testConnBtn').addEventListener('click',testConnection);
  $('fetchModelsBtn').addEventListener('click',fetchModels);
  $('exportBtn').addEventListener('click',exportTxt);

  sendBtn.addEventListener('click',()=>{
    if(isGenerating) stopGeneration();
    else sendMessage();
  });

  msgInput.addEventListener('keydown',e=>{
    if(e.key==='Enter'&&!e.shiftKey){ e.preventDefault(); if(!isGenerating) sendMessage(); }
  });
  msgInput.addEventListener('input',()=>{
    msgInput.style.height='auto';
    msgInput.style.height=Math.min(msgInput.scrollHeight,120)+'px';
  });

  micBtn.addEventListener('click',toggleMic);
}

/* ========== INIT ========== */
function init(){
  
  loadSettings();
  loadChats();
  renderChatList();
  renderMessages();
  updateTopbar();
  initSpeech();
  bindEvents();
  checkStatus();
  setInterval(checkStatus,30000);

  if('serviceWorker' in navigator){
    navigator.serviceWorker.register('./sw.js').catch(()=>{});
  }
  if(synthesis){
    synthesis.getVoices();
    synthesis.onvoiceschanged=()=>synthesis.getVoices();
  }
}
document.addEventListener('DOMContentLoaded',init);
})();
