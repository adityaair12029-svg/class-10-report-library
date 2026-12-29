(() => {
  'use strict';
  const sunIcon='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32l1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32l1.41-1.41"/></svg>';
  const moonIcon='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';
  const LANG_KEY='class10-lang';
  const I18N={
    en:{back:'← Report library',summary:'Summary',subjects:'Subject Analysis',compare:'Comparative Analysis',chapters:'Chapter Analysis',questions:'Question Analysis',handwriting:'Handwriting Review',practice:'Re-attempt Mode',key:'Answer Key and Solutions',cards:'Revision Cards',splitOn:'Side-by-side PDF',splitOff:'Notes only',print:'Print revision sheet',allQ:'All questions',wrongOnly:'Wrong / Partial only',flaggedOnly:'Flagged only',flag:'Flag for revision',flagged:'Flagged',timerTitle:'Board Exam Timer',start:'Start',pause:'Pause',reset:'Reset',logTime:'Log attempt',pace:'Pace'},
    hi:{back:'← रिपोर्ट लाइब्रेरी',summary:'सारांश',subjects:'विषय विश्लेषण',compare:'तुलनात्मक विश्लेषण',chapters:'अध्याय विश्लेषण',questions:'प्रश्न विश्लेषण',handwriting:'हैंडराइटिंग समीक्षा',practice:'दोबारा अभ्यास',key:'उत्तर कुंजी और हल',cards:'रिवीज़न कार्ड',splitOn:'PDF साथ में देखें',splitOff:'केवल नोट्स',print:'रिवीज़न शीट प्रिंट करें',allQ:'सभी प्रश्न',wrongOnly:'गलत / आंशिक अंक',flaggedOnly:'चिह्नित प्रश्न',flag:'रिवीज़न के लिए चिह्नित करें',flagged:'चिह्नित',timerTitle:'बोर्ड परीक्षा टाइमर',start:'शुरू करें',pause:'रोकें',reset:'रीसेट',logTime:'समय सेव करें',pace:'गति'},
    hinglish:{back:'← Report Library',summary:'Summary',subjects:'Subject Analysis',compare:'Compare',chapters:'Chapter Mastery',questions:'Questions',handwriting:'Copy Review',practice:'Retry Mode',key:'Answer Key',cards:'Revision Cards',splitOn:'Side-by-Side PDF',splitOff:'Sirf Notes',print:'Print Revision Sheet',allQ:'Saare Qs',wrongOnly:'Sirf Galtiyan',flaggedOnly:'Flagged Qs',flag:'Flag karo',flagged:'Flagged',timerTitle:'3-Hour Board Timer',start:'Start',pause:'Pause',reset:'Reset',logTime:'Attempt Save karo',pace:'Speed'}
  };
  let lang=(()=>{try{const v=localStorage.getItem(LANG_KEY);return I18N[v]?v:'en'}catch(e){return 'en'}})();
  const tr=k=>(I18N[lang]||I18N.en)[k]||I18N.en[k]||k;
  const applyTheme = t => {
    document.documentElement.dataset.theme = t;
    const btn = document.getElementById('themeToggle');
    if (btn) {
      btn.innerHTML = t === 'dark' ? sunIcon + '<span>Light</span>' : moonIcon + '<span>Dark</span>';
      btn.setAttribute('aria-pressed', String(t === 'dark'));
      btn.setAttribute('aria-label', t === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
    }
  };
  const topbar = document.querySelector('.topbar');
  if (topbar && !document.getElementById('themeToggle')) {
    const back = topbar.querySelector('.back');
    const actions = document.createElement('div');
    actions.className = 'topbar-actions';
    const langSel = document.createElement('select');
    langSel.id = 'langSelect';
    langSel.className = 'lang-select';
    langSel.setAttribute('aria-label', 'Interface language');
    langSel.innerHTML = '<option value="en">EN</option><option value="hi">EN + हिंदी</option><option value="hinglish">Hinglish</option>';
    langSel.value = lang;
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.id = 'themeToggle';
    toggle.className = 'theme-toggle';
    toggle.addEventListener('click', () => {
      const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      try { localStorage.setItem('theme', next); } catch (e) {}
      applyTheme(next);
    });
    if (back) {
      back.textContent = tr('back');
      topbar.insertBefore(actions, back);
      actions.append(langSel, toggle, back);
    } else {
      actions.append(langSel, toggle);
      topbar.append(actions);
    }
    langSel.addEventListener('change', () => {
      lang = I18N[langSel.value] ? langSel.value : 'en';
      try { localStorage.setItem(LANG_KEY, lang); } catch (e) {}
      if (back) back.textContent = tr('back');
      renderNav();
      go(active);
    });
  }
  const initialTheme = (() => {
    try { return document.documentElement.dataset.theme || localStorage.getItem('theme') || (matchMedia('(prefers-color-scheme:dark)').matches ? 'dark' : 'light'); } catch (e) { return 'light'; }
  })();
  applyTheme(initialTheme);
  const data = JSON.parse(document.getElementById('report-data').textContent);
  const qs = data.questions;
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const fmt = n => Number(n.toFixed(2)).toString();
  const pct = (n, d) => d ? 100 * n / d : 0;
  const sum = a => ({score:a.reduce((n,q)=>n+q.score,0),max:a.reduce((n,q)=>n+q.max,0)});
  const subjects = [...new Set(qs.map(q=>q.subject))];
  const total = sum(qs);
  const groups = subjects.map(name=>({name,...sum(qs.filter(q=>q.subject===name))}));
  const state = q => q.waiver?'waived':q.score===q.max?'full':q.score===0?'zero':'partial';
  const states = [
    {key:'full',name:'Full marks',color:'#75c59a'},
    {key:'partial',name:'Partial marks',color:'#e7b75a'},
    {key:'zero',name:'Zero marks',color:'#e77a75'},
    {key:'waived',name:'Grace credit',color:'#a58bdd'}
  ];
  const counts = states.map(s=>({...s,n:qs.filter(q=>state(q)===s.key).length}));
  if (!$('cards')) {
    const sec = document.createElement('section');
    sec.id = 'cards';
    sec.hidden = true;
    sec.innerHTML = '<div id="cardsContent"></div>';
    document.querySelector('main')?.appendChild(sec);
  }
  const tabKeys = ['summary','subjects','compare','chapters','questions','practice','key','cards'];
  if (data.annotationReview?.pages?.length) tabKeys.splice(5, 0, 'handwriting');
  let reviewPage=1, splitPdf=true, hwZoom=1;
  let active='summary', metric='score', comparison='score', analysisMode='type', chapterSubject=subjects[0], chapterGroup='Strengths', qSubject='all', qStatus='all', qType='all', qSelected=null, keySubject='all', keySelected=null, practiceSubject='all', practiceFilter='all', practiceId=qs[0].id, cardFilter='deductions';
  let activeSpeakKey=null;
  const stopSpeech=()=>{try{if('speechSynthesis' in window)window.speechSynthesis.cancel();}catch{}activeSpeakKey=null;document.querySelectorAll('[data-speak-key].is-speaking').forEach(el=>{el.classList.remove('is-speaking');el.textContent=el.dataset.origLabel||el.textContent;});};
  function speakText(text, speakLang, btn, key){
    if(!('speechSynthesis' in window)){btn.textContent='No audio';return;}
    if(activeSpeakKey===key){stopSpeech();return;}
    stopSpeech();
    const u=new SpeechSynthesisUtterance(String(text||'').slice(0,1800));
    u.lang=speakLang==='hi'?'hi-IN':'en-IN';
    u.rate=0.98;
    const voices=window.speechSynthesis.getVoices()||[];
    const pick=voices.find(v=>v.lang?.toLowerCase().startsWith(speakLang==='hi'?'hi':'en-in'))||voices.find(v=>v.lang?.toLowerCase().startsWith(speakLang==='hi'?'hi':'en'));
    if(pick)u.voice=pick;
    activeSpeakKey=key;
    btn.dataset.origLabel=btn.dataset.origLabel||btn.textContent;
    btn.textContent='■ Stop';
    btn.classList.add('is-speaking');
    u.onend=()=>{if(activeSpeakKey===key)stopSpeech();};
    u.onerror=()=>{if(activeSpeakKey===key)stopSpeech();};
    window.speechSynthesis.speak(u);
  }
  const STOP_WORDS=new Set(['this','that','with','from','into','have','been','will','would','could','should','their','there','about','which','when','where','what','than','then','also','only','very','each','some','such','more','most','both','does','thus','hence','therefore','because','while','given','answer','question','marks','point','points','student','using','used','like','they','them','your','were','here','after','before','between','under','over','above','below','through','other','these','those','made','make','form','forms','part','parts','called','known','shows','show','means','explain','state','write','define','draw','find','calculate','since']);
  function extractKeywords(answer, maxItems=6){
    const raw=String(answer||'');
    if(!raw.trim())return [];
    const out=[], seen=new Set();
    const add=s=>{const t=s.trim().replace(/[.,;:!?()[\]]+$/,'');const k=t.toLowerCase();if(t.length<3||t.length>36||STOP_WORDS.has(k)||seen.has(k))return;seen.add(k);out.push(t);};
    // Formulas / equations first
    (raw.match(/[A-Za-z0-9ΔρΩλ°]+\s*[=→↔]\s*[A-Za-z0-9+\-*/^().,°Ω\s]{1,18}/g)||[]).slice(0,3).forEach(add);
    // Capitalized scientific/CBSE terms or Devanagari key words
    (raw.match(/\b[A-Z][a-zA-Z-]{3,}(?:\s+[A-Z][a-zA-Z-]{3,})?\b/g)||[]).forEach(add);
    // Longer content words fallback
    raw.split(/[\s,;:.()/\n]+/).forEach(w=>{if(w.length>=6||/[\u0900-\u097f]{3,}/.test(w))add(w);});
    return out.slice(0,maxItems);
  }
  function getNoteKey(q){return String(data.number||'00')+'-'+q.id;}
  function readMistakeNote(q){try{const m=JSON.parse(localStorage.getItem('class10-mistake-notes')||'{}')||{};return m[getNoteKey(q)]||'';}catch{return '';}}
  function saveMistakeNote(q, val){try{const m=JSON.parse(localStorage.getItem('class10-mistake-notes')||'{}')||{};m[getNoteKey(q)]=val;localStorage.setItem('class10-mistake-notes',JSON.stringify(m));}catch{}}
  const legend = items => '<div class="legend">'+items.map(s=>'<span><i style="background:'+s.color+'"></i>'+esc(s.name)+'</span>').join('')+'</div>';
  const options = (items, selected) => items.map(([v,n])=>'<option value="'+esc(v)+'" '+(v===selected?'selected':'')+'>'+esc(n)+'</option>').join('');
  const subjectOptions = selected => options([['all','All subjects'],...subjects.map(s=>[s,s])],selected);
  const statusLine = () => '<span class="statusline">'+counts.filter(s=>s.n).map(s=>'<span><i style="background:'+s.color+'"></i><b>'+s.n+'</b> '+s.name+'</span>').join('')+'</span>';
  function renderNav() {
    $('nav').innerHTML = tabKeys.map(id=>'<button data-tab="'+id+'" class="'+(id===active?'active':'')+'" aria-current="'+(id===active?'page':'false')+'">'+esc(tr(id))+'</button>').join('');
    document.querySelectorAll('nav button').forEach(b=>b.onclick=()=>{go(b.dataset.tab);window.scrollTo(0,0)});
  }
  function go(id, scroll=false) {
    if (!tabKeys.includes(id)) id = 'summary';
    active=id;
    tabKeys.forEach(k=>{const el=$(k);if(el)el.hidden=k!==id;});
    document.querySelectorAll('nav button').forEach(b=>{b.classList.toggle('active',b.dataset.tab===id);b.setAttribute('aria-current',b.dataset.tab===id?'page':'false')});
    $('hero').hidden=['summary','compare','questions','practice','cards','handwriting'].includes(id);
    $('compact').hidden=!['compare','questions'].includes(id);
    if(id==='subjects') renderSubject();
    if(id==='compare') renderCompare();
    if(id==='chapters') renderChapters();
    if(id==='questions') renderQuestions();
    if(id==='handwriting') renderHandwriting();
    if(id==='practice') renderPractice();
    if(id==='key') renderKey();
    if(id==='cards') renderCards();
    if(scroll) document.querySelector('nav').scrollIntoView({block:'start'});
  }
  renderNav();
  $('paperTitle').textContent=data.title;
  $('paperMeta').textContent='Class 10 · '+(data.subject||'Science')+' · Paper '+data.number+(data.reviewDate?' · Reviewed '+data.reviewDate:'');
  const ratio=pct(total.score,total.max);
  $('hero').innerHTML='<div class="hero-inner"><div class="gaugebox"><svg class="gauge" viewBox="0 0 260 145" role="img" aria-label="Score '+fmt(total.score)+' out of '+total.max+'"><path d="M 24 118 A 106 106 0 0 1 236 118" fill="none" stroke="var(--gauge-track)" stroke-width="13" stroke-linecap="round"/><path d="M 24 118 A 106 106 0 0 1 236 118" pathLength="100" fill="none" stroke="var(--blue)" stroke-width="13" stroke-linecap="round" stroke-dasharray="'+ratio+' 100"/><text x="130" y="79" text-anchor="middle" fill="var(--muted)" font-size="18">Score</text><text x="130" y="111" text-anchor="middle" fill="var(--ink)" font-size="29">'+fmt(total.score)+'/'+total.max+'</text></svg>'+statusLine()+'</div><div><div class="hero-panel">Score percentage<b>'+fmt(ratio)+'%</b></div><span class="hero-sub">Rank not available</span></div></div>';
  $('compact').innerHTML='<b>Score: '+fmt(total.score)+'/'+total.max+'</b> '+statusLine();
  function donut(items,center,caption) {
    let pos=0, all=items.reduce((n,s)=>n+s.n,0), circ=2*Math.PI*76;
    const arcs=items.map(s=>{let len=all?circ*s.n/all:0;let out=s.n?'<circle cx="100" cy="100" r="76" fill="none" stroke="'+s.color+'" stroke-width="39" stroke-dasharray="'+Math.max(0,len-5)+' '+(circ-Math.max(0,len-5))+'" stroke-dashoffset="'+(-pos)+'" transform="rotate(-90 100 100)"/>':'';pos+=len;return out}).join('');
    return '<div class="donut"><svg viewBox="0 0 200 200" role="img" aria-label="'+esc(caption)+'"><circle cx="100" cy="100" r="76" fill="none" stroke="var(--donut-track)" stroke-width="39"/>'+arcs+'</svg><div class="donut-label"><b>'+center+'</b>'+esc(caption)+'</div></div>';
  }
  const errorNames = ['Concept','Calculation','Incomplete','Blank part'];
  function errorGroup(q) {
    if(q.tag==='Concept')return 'Concept';
    if(q.tag==='Calculation')return 'Calculation';
    if(q.tag==='Incomplete'||q.tag==='Blank part')return 'Incomplete';
    return 'Other feedback';
  }
  const errors=qs.filter(q=>!q.waiver&&q.score<q.max);
  const errorGroups=['Concept','Calculation','Incomplete','Other feedback'].map((name,i)=>({name,n:errors.filter(q=>errorGroup(q)===name).length,color:['#c1d3f8','#f8e8b9','#cfe8d8','#d9dce1'][i]})).filter(x=>x.n);
  function subjectBars() {
    return groups.map((g,i)=>'<div class="barrow"><div class="row"><b>'+esc(g.name)+'</b><span>'+fmt(g.score)+' of '+g.max+'</span></div><div class="track"><span style="width:'+pct(g.score,g.max)+'%;background:'+['#00a9c7','#dfae21','#e64f55'][i%3]+'"></span></div><small>'+fmt(pct(g.score,g.max))+'% of available marks</small></div>').join('');
  }
  function stack(items) {
    const n=items.reduce((a,s)=>a+s.n,0);
    return '<div class="stack">'+items.filter(s=>s.n).map(s=>'<span title="'+esc(s.name)+'" style="width:'+pct(s.n,n)+'%;background:'+s.color+'">'+s.n+'</span>').join('')+'</div>';
  }
  // An estimate based on response format and marks, not a measured difficulty.
  const questionType = q => q.type||(q.options?'Multiple choice':'Written response');
  const difficulty = q => questionType(q)==='Multiple choice'?'Easy':questionType(q)==='Mixed response'||q.max<=2?'Medium':'Hard';
  function difficultyRows() {
    return legend(states)+['Easy','Medium','Hard'].map(name=>{
      const a=qs.filter(q=>difficulty(q)===name);
      return '<div class="barrow"><b>'+name+'</b>'+stack(states.map(s=>({...s,n:a.filter(q=>state(q)===s.key).length})))+'</div>';
    }).join('')+'<p class="muted-note">Estimated from question format and marks.</p>';
  }
  function renderSummary() {
    $('summaryContent').innerHTML='<div class="grid three">'+[
      ['Overall score',fmt(total.score), 'of '+total.max,'blue'],
      ['Rank','—','not available','green'],
      ['Time taken','—','not recorded','purple']
    ].map(([label,n,unit,c],i)=>'<div class="card metric"><h2>'+label+'</h2><div class="num '+c+'">'+n+' <small>'+unit+'</small></div>'+(i===0?'<small>'+fmt(ratio)+'% of available marks</small>':'')+'</div>').join('')+'</div>'+
      '<div class="card"><div class="head plain"><h2>Feedback Spotlight</h2><button class="btn" id="spotHelp">How it works</button></div><div class="ring-layout">'+donut(errorGroups,errors.length,'Questions with deductions')+'<div>'+errorGroups.map((s,i)=>'<button class="spot" data-error="'+i+'"><span class="pct">'+fmt(pct(s.n,errors.length))+'%</span><span>'+s.name+'<small>'+s.n+' questions</small></span><span class="arrow">›</span></button>').join('')+'</div></div><div id="spotNote" hidden class="notice">Feedback groups use the notes from the review. Fully exempt questions are excluded from deductions.</div></div>'+
    '<div class="grid two"><div class="card"><h2>Subject score</h2>'+subjectBars()+'</div><div class="card"><h2>Difficulty analysis</h2>'+difficultyRows()+'</div></div>'+
    '<div class="card"><div class="head"><h2>Marks by question</h2><span class="tag">Select a bar to review</span></div><div id="paceChart"></div></div>'+
    '<div class="grid two"><div class="card"><h2>Exam timing</h2><p class="muted-note">Time per question and total time were not recorded.</p></div><div class="card"><h2>Review notes</h2><p class="muted-note">'+esc(data.reviewNote||'Scores are board-style estimates.')+'</p><div class="toolbar"><button class="btn primary" id="reviewAll">Review questions</button>'+(data.number?'<a class="btn" href="/api/reports/'+encodeURIComponent(data.number)+'/report-card.pdf" target="_blank" rel="noopener">Report Card PDF ↗</a>':'')+(!data.readOnlyShare&&data.number?'<button class="btn" id="shareReportBtn">Share link</button>':'')+'</div><div id="shareResult"></div></div></div>';
    if(data.documents?.length) {
      $('summaryContent').insertAdjacentHTML('beforeend','<div class="card"><h2>Paper documents</h2><p class="muted-note">Open a PDF in your browser or download it for later. Public copies omit identifying details.</p>'+data.documents.map(d=>'<div class="document-row"><div class="row"><b>'+esc(d.name)+'</b><a class="btn" href="'+esc(d.url)+'" target="_blank" rel="noopener">Open PDF ↗</a></div><details><summary>Preview PDF</summary><object class="pdf-preview" data="'+esc(d.url)+'" type="application/pdf"><a href="'+esc(d.url)+'">Open PDF</a></object></details></div>').join('')+'</div>');
    }
    $('spotHelp').onclick=()=>{$('spotNote').hidden=!$('spotNote').hidden};
    document.querySelectorAll('[data-error]').forEach(b=>b.onclick=()=>{qSubject='all';qStatus='deductions';qType='all';qSelected=errors.find(q=>errorGroup(q)===errorGroups[+b.dataset.error].name)?.id;go('questions',true)});
    $('reviewAll').onclick=()=>{qSubject='all';qStatus='all';qSelected=null;go('questions',true)};
    if($('shareReportBtn'))$('shareReportBtn').onclick=async()=>{
      const btn=$('shareReportBtn'), out=$('shareResult');
      btn.disabled=true; out.innerHTML='<p class="muted-note">Creating read-only share link…</p>';
      try{
        const res=await fetch('/api/reports/'+encodeURIComponent(data.number)+'/share',{method:'POST'});
        const body=await res.json();
        if(!res.ok)throw new Error(body.error||'Could not create link.');
        const fullUrl=location.origin+body.shareUrl;
        out.innerHTML='<div class="share-box"><input type="text" readonly value="'+esc(fullUrl)+'" id="shareUrlIn" aria-label="Shareable read-only link"><button type="button" class="btn small primary" id="copyShareBtn">Copy link</button><a class="btn small" href="'+esc(body.shareUrl)+'" target="_blank" rel="noopener">Open ↗</a></div>';
        $('copyShareBtn').onclick=async()=>{try{await navigator.clipboard.writeText(fullUrl);$('copyShareBtn').textContent='Copied ✓'}catch{$('shareUrlIn').select();document.execCommand('copy');$('copyShareBtn').textContent='Copied ✓'}};
      }catch(err){out.innerHTML='<p class="muted-note" style="color:var(--red)">'+esc(err.message)+'</p>'}finally{btn.disabled=false}
    };
    $('paceChart').innerHTML=questionBars(qs);
    bindChartLinks($('paceChart'));
  }
  function questionBars(list) {
    const w=900,h=230,left=40,base=190,step=(w-left-15)/Math.max(list.length,1);
    let grid=[0,25,50,75,100].map(v=>{let y=base-1.55*v;return '<line class="gridline" x1="'+left+'" x2="'+w+'" y1="'+y+'" y2="'+y+'"/><text x="32" y="'+(y+4)+'" text-anchor="end">'+v+'%</text>'}).join('');
    let bars=list.map((q,i)=>{let x=left+step*i+step*.22,height=1.55*pct(q.score,q.max),color=states.find(s=>s.key===state(q)).color;return '<g tabindex="0" role="button" data-chart-q="'+q.id+'" aria-label="Question '+q.id+', '+q.score+' of '+q.max+'"><rect x="'+x+'" y="'+(base-Math.max(height,3))+'" width="'+Math.max(4,step*.56)+'" height="'+Math.max(height,3)+'" rx="3" fill="'+color+'"/><title>Q'+q.id+' · '+q.score+'/'+q.max+'</title>'+(i%3===0?'<text x="'+(x+step*.28)+'" y="211" text-anchor="middle">'+q.id+'</text>':'')+'</g>'}).join('');
    return '<div class="chart-wrap"><svg viewBox="0 0 '+w+' '+h+'" role="img" aria-label="Marks percentage by question">'+grid+bars+'</svg></div>'+legend(states);
  }
  function bindChartLinks(el) {
    el.querySelectorAll('[data-chart-q]').forEach(g=>{const open=()=>{qSubject='all';qStatus='all';qType='all';qSelected=+g.dataset.chartQ;go('questions',true)};g.onclick=open;g.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();open()}}});
  }
  function chart(groups, series, maximum, unit='') {
    const w=900,h=330,left=55,right=880,base=280,top=28,plot=base-top;
    const grid=[0,1,2,3,4,5].map(i=>{let val=maximum*i/5,y=base-plot*i/5;return '<line class="gridline" x1="'+left+'" x2="'+right+'" y1="'+y+'" y2="'+y+'"/><text x="46" y="'+(y+4)+'" text-anchor="end">'+fmt(val)+unit+'</text>'}).join('');
    const slot=(right-left)/Math.max(groups.length,1),bw=Math.min(34,slot/(series.length+2)),gap=Math.min(12,bw/3);
    const subjectPalette=['#f0b976','#ec9394','#8bb56c','#8591aa'];
    const singleSubject=series.length===1&&series[0].name.startsWith('Marks ');
    const bars=groups.map((g,i)=>{let mid=left+slot*(i+.5);return series.map((s,j)=>{let v=s.value(g,i),height=plot*v/maximum,x=mid-(series.length*bw+(series.length-1)*gap)/2+j*(bw+gap);return '<rect x="'+x+'" y="'+(base-height)+'" width="'+bw+'" height="'+Math.max(0,height)+'" rx="3" fill="'+(singleSubject?subjectPalette[i%subjectPalette.length]:s.color)+'"><title>'+esc(g.name+' · '+s.name+': '+fmt(v)+unit)+'</title></rect><text class="value" x="'+(x+bw/2)+'" y="'+(base-height-6)+'" text-anchor="middle">'+fmt(v)+unit+'</text>'}).join('')+'<text x="'+mid+'" y="305" text-anchor="middle">'+esc(g.name)+'</text>'}).join('');
    return '<div class="chart-wrap"><svg viewBox="0 0 '+w+' '+h+'" role="img" aria-label="Comparison bar chart">'+grid+bars+'</svg></div>'+(singleSubject?'':legend(series));
  }
  function metricButtons(current,attr) {
    return '<div class="toolbar">'+[['score','Score'],['accuracy','Accuracy'],['time','Time']].map(([k,n])=>'<button class="btn '+(current===k?'active':'')+'" data-'+attr+'="'+k+'">'+n+'</button>').join('')+'</div>';
  }
  function renderSubject() {
    $('subjectContent').innerHTML='<div class="card"><div class="head"><h2>Subject Analysis</h2>'+metricButtons(metric,'metric')+'</div>'+
      (metric==='time'?'<div class="empty">Subject timing was not recorded.</div>':chart(groups,[{name:metric==='score'?'Marks earned':'Marks percentage',color:'#79bada',value:g=>metric==='score'?g.score:pct(g.score,g.max)}],metric==='score'?Math.ceil(Math.max(...groups.map(g=>g.max))/5)*5:100,metric==='accuracy'?'%':''))+
      (metric==='accuracy'?'<p class="muted-note">Accuracy here shows marks earned as a percentage of available marks.</p>':'')+'</div><div class="card"><h2>Subject details</h2>'+subjectBars()+'</div>';
    document.querySelectorAll('[data-metric]').forEach(b=>b.onclick=()=>{metric=b.dataset.metric;renderSubject()});
  }
  function renderCompare() {
    const old=data.previous;
    let series=[{name:'Revised',color:'#d49b20',value:g=>comparison==='score'?g.score:pct(g.score,g.max)},{name:'Available',color:'#e66b63',value:g=>comparison==='score'?g.max:100}];
    if(old?.subjects)series.splice(1,0,{name:'Previous review',color:'#a9adb2',value:g=>comparison==='score'?(old.subjects[g.name]??0):pct(old.subjects[g.name]??0,g.max)});
    const current=comparison==='score'?total.score:ratio, max=comparison==='score'?total.max:100;
    $('compareContent').innerHTML='<div class="card"><div class="head"><h2>Comparative Analysis</h2>'+metricButtons(comparison,'compare')+'</div>'+
      (comparison==='time'?'<div class="empty">Timing data was not supplied, so time comparisons are unavailable.</div>':
      '<h3>Overall</h3><div class="compare-track">'+(old?.subjects?'<span class="marker" style="left:'+pct(comparison==='score'?Object.values(old.subjects).reduce((a,b)=>a+b,0):pct(Object.values(old.subjects).reduce((a,b)=>a+b,0),total.max),max)+'%;border-color:#a9adb2" title="Previous review"></span>':'')+'<span class="marker" style="left:'+pct(current,max)+'%;border-color:#d49b20" title="Revised '+fmt(current)+'"></span><span class="marker" style="left:100%;border-color:#e66b63" title="Available '+max+'"></span></div><div class="compare-label"><span>0</span><span>'+max+(comparison==='accuracy'?'%':'')+'</span></div><p class="muted-note">Revised: '+fmt(current)+(comparison==='accuracy'?'%':' marks')+' · Available: '+max+'</p>'+legend(series)+'<hr style="border:0;border-top:1px solid #dce0e5;margin:20px 0"><h3>Subject-wise</h3>'+chart(groups,series,comparison==='score'?Math.ceil(Math.max(...groups.map(g=>g.max))/5)*5:100,comparison==='accuracy'?'%':''))+
      '<p class="muted-note">Peer averages and top scores were not supplied.</p></div>';
    document.querySelectorAll('[data-compare]').forEach(b=>b.onclick=()=>{comparison=b.dataset.compare;renderCompare()});
  }
  function grid(list, selected, attr) {
    return '<div class="question-grid">'+list.map(q=>'<button class="qnum '+state(q)+(q.id===selected?' selected':'')+'" data-'+attr+'="'+q.id+'" title="Question '+q.id+' · '+fmt(q.score)+'/'+q.max+'">'+q.id+'</button>').join('')+'</div>';
  }
  function detail(q) {
    const kws=q.max>=2?extractKeywords(q.answer,6):[];
    const savedKw=(attempts[q.id]?.kw)||[];
    const noteVal=readMistakeNote(q);
    const isWrong=!q.waiver&&q.score<q.max;
    const kwHtml=kws.length?'<div class="kw-box"><div class="kw-head"><b>CBSE Marking-Scheme Keyword Checklist</b><span class="tag">'+savedKw.filter(k=>kws.includes(k)).length+'/'+kws.length+' ticked</span></div><div class="kw-list">'+kws.map(kw=>'<label class="kw-chip'+(savedKw.includes(kw)?' done':'')+'"><input type="checkbox" data-kw-q="'+q.id+'" value="'+esc(kw)+'"'+(savedKw.includes(kw)?' checked':'')+'><span>'+esc(kw)+'</span></label>').join('')+'</div></div>':'';
    const retryHtml='<details class="retry-box"'+(isWrong?'':'')+'><summary>Re-attempt with AI Photo / Text Grading</summary><div class="retry-inner"><textarea id="retryText-'+q.id+'" placeholder="Write your improved answer here (or attach a photo of your handwritten sheet below)…"></textarea><div class="toolbar" style="margin-top:8px"><label class="btn small">Attach photo<input type="file" id="retryImg-'+q.id+'" accept="image/*" hidden></label><span class="tag" id="retryImgName-'+q.id+'"></span><button type="button" class="btn small primary" data-grade-retry="'+q.id+'">Check with AI</button></div><div id="retryResult-'+q.id+'"></div></div></details>';
    const noteHtml='<div class="remark-note-box"><label for="qNote-'+q.id+'"><b>Personal Re-mark Note</b> <span class="tag">(saved privately, does not edit your score)</span></label><textarea id="qNote-'+q.id+'" data-remark-q="'+q.id+'" placeholder="Write what to remember before the board exam…">'+esc(noteVal)+'</textarea></div>';
    return '<div class="question-detail"><div class="row"><h3>Question '+q.id+' · '+esc(q.subject)+'</h3><b>'+fmt(q.score)+' / '+q.max+'</b></div><div class="tag">'+esc(q.chapter)+'</div><p><b>'+esc(q.prompt)+'</b></p><p><b>Submitted answer</b></p><div class="answer">'+esc(q.given)+'</div><p>'+esc(q.note)+'</p>'+(q.parts?.length?'<div class="answer">'+q.parts.map(p=>'<div class="row"><span>'+esc(p.label)+'</span><b>'+esc(p.marks)+'</b></div>').join('')+'</div>':'')+'<div class="toolbar" style="margin:12px 0"><button type="button" class="btn small primary" data-ask-q="'+q.id+'">Ask AI Tutor about Q'+q.id+'</button><button type="button" class="btn small" data-bi-q="'+q.id+'">EN + हिंदी Marking Scheme</button><button type="button" class="btn small" data-speak-key="en-'+q.id+'" data-speak-q="'+q.id+'" data-speak-lang="en">Listen EN</button><button type="button" class="btn small" data-speak-key="hi-'+q.id+'" data-speak-q="'+q.id+'" data-speak-lang="hi">हिंदी सुनें</button></div><div id="biBox-'+q.id+'"></div><details><summary>Model answer</summary><div class="answer">'+esc(q.answer)+'</div>'+kwHtml+'</details>'+(!data.readOnlyShare?retryHtml+noteHtml:'')+'</div>';
  }
  function bindDetailTools(){
    document.querySelectorAll('[data-ask-q]').forEach(b=>b.onclick=()=>{
      const q=qs.find(x=>x.id===+b.dataset.askQ);
      if(q)openTutorForQuestion(q);
    });
    document.querySelectorAll('[data-speak-q]').forEach(b=>b.onclick=()=>{
      const q=qs.find(x=>x.id===+b.dataset.speakQ);if(!q)return;
      const sl=b.dataset.speakLang==='hi'?'hi':'en';
      const speech=sl==='hi'
        ? 'प्रश्न '+q.id+'. '+q.prompt+'. शिक्षक टिप्पणी: '+(q.note||'')+'. आदर्श उत्तर: '+(q.answer||'')
        : 'Question '+q.id+'. '+q.prompt+'. Teacher feedback: '+(q.note||'')+'. Model answer: '+(q.answer||'');
      speakText(speech,sl,b,b.dataset.speakKey);
    });
    document.querySelectorAll('[data-remark-q]').forEach(t=>t.oninput=()=>{
      const q=qs.find(x=>x.id===+t.dataset.remarkQ);
      if(q)saveMistakeNote(q,t.value);
    });
    document.querySelectorAll('[data-kw-q]').forEach(cb=>cb.onchange=()=>{
      const qid=+cb.dataset.kwQ;
      const rec=attempts[qid]||(attempts[qid]={});
      const set=new Set(rec.kw||[]);
      if(cb.checked)set.add(cb.value);else set.delete(cb.value);
      rec.kw=[...set];save();
      cb.closest('.kw-chip')?.classList.toggle('done',cb.checked);
      const box=cb.closest('.kw-box');
      if(box){const all=box.querySelectorAll('input[type="checkbox"]').length,done=box.querySelectorAll('input[type="checkbox"]:checked').length;const tg=box.querySelector('.tag');if(tg)tg.textContent=done+'/'+all+' ticked';}
    });
    document.querySelectorAll('input[id^="retryImg-"]').forEach(inp=>inp.onchange=()=>{
      const id=inp.id.replace('retryImg-','');
      const lbl=$('retryImgName-'+id);
      if(lbl)lbl.textContent=inp.files?.[0]?.name||'';
    });
    document.querySelectorAll('[data-grade-retry]').forEach(b=>b.onclick=async()=>{
      const q=qs.find(x=>x.id===+b.dataset.gradeRetry);if(!q)return;
      const txt=($('retryText-'+q.id)?.value||'').trim();
      const file=$('retryImg-'+q.id)?.files?.[0]||null;
      const out=$('retryResult-'+q.id);if(!out)return;
      if(!txt&&!file){out.innerHTML='<p class="muted-note" style="color:var(--red)">Type your answer or attach a photo first.</p>';return;}
      b.disabled=true;out.innerHTML='<p class="muted-note">Grading your re-attempt with AI…</p>';
      try{
        let image=null;
        if(file){
          const dataUrl=await new Promise((resolve,reject)=>{const fr=new FileReader();fr.onload=()=>resolve(String(fr.result||''));fr.onerror=()=>reject(new Error('Could not read photo.'));fr.readAsDataURL(file);});
          image={data:dataUrl,mimeType:file.type||'image/jpeg'};
        }
        const res=await fetch('/api/grade-retry',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({prompt:q.prompt,modelAnswer:q.answer,maxMarks:q.max,studentText:txt,image,language:lang})});
        const d=await res.json();
        if(!res.ok)throw new Error(d.error||'Could not grade retry.');
        const pctScore=q.max?(100*d.score/q.max):0;
        const cls=pctScore>=85?'ok':pctScore>=50?'warn':'err';
        out.innerHTML='<div class="retry-result '+cls+'"><div class="row"><b>AI Retry Score: '+fmt(d.score)+' / '+fmt(d.maxMarks)+'</b><span class="tag">'+Math.round(pctScore)+'%</span></div>'+
          (d.feedback?'<p style="margin:6px 0">'+esc(d.feedback)+'</p>':'')+
          (d.improved?.length?'<div class="retry-list"><b>What improved:</b> '+d.improved.map(x=>'<span>✓ '+esc(x)+'</span>').join(' · ')+'</div>':'')+
          (d.remaining?.length?'<div class="retry-list"><b>Still to polish:</b> '+d.remaining.map(x=>'<span>• '+esc(x)+'</span>').join(' · ')+'</div>':'')+
          (d.keywordsHit?.length?'<div class="tag" style="margin-top:6px">Keywords hit: '+d.keywordsHit.map(esc).join(', ')+'</div>':'')+'</div>';
        const rec=attempts[q.id]||(attempts[q.id]={});rec.selfScore=d.score;save();
      }catch(err){out.innerHTML='<p class="muted-note" style="color:var(--red)">'+esc(err.message)+'</p>';}finally{b.disabled=false;}
    });
    document.querySelectorAll('[data-bi-q]').forEach(b=>b.onclick=async()=>{
      const q=qs.find(x=>x.id===+b.dataset.biQ);
      const box=$('biBox-'+q.id);
      if(!q||!box)return;
      const cacheKey='c10-bi-'+data.number+'-'+q.id;
      try{
        const cached=localStorage.getItem(cacheKey);
        if(cached){const d=JSON.parse(cached);box.innerHTML='<div class="bilingual-grid"><div class="bilingual-col"><h4>English Marking Scheme</h4><div>'+esc(d.english)+'</div></div><div class="bilingual-col"><h4>हिंदी अंक योजना</h4><div>'+esc(d.hindi)+'</div></div></div>'+(d.tip?'<div class="notice"><b>Board Tip:</b> '+esc(d.tip)+'</div>':'');return;}
      }catch{}
      b.disabled=true;
      box.innerHTML='<p class="muted-note">Preparing side-by-side English + Hindi marking scheme…</p>';
      try{
        const res=await fetch('/api/translate-solution',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({prompt:q.prompt,answer:q.answer,note:q.note})});
        const d=await res.json();
        if(!res.ok)throw new Error(d.error||'Failed to generate bilingual view.');
        try{localStorage.setItem(cacheKey,JSON.stringify(d))}catch{}
        box.innerHTML='<div class="bilingual-grid"><div class="bilingual-col"><h4>English Marking Scheme</h4><div>'+esc(d.english)+'</div></div><div class="bilingual-col"><h4>हिंदी अंक योजना</h4><div>'+esc(d.hindi)+'</div></div></div>'+(d.tip?'<div class="notice"><b>Board Tip:</b> '+esc(d.tip)+'</div>':'');
      }catch(err){box.innerHTML='<p class="muted-note" style="color:var(--red)">'+esc(err.message)+'</p>'}finally{b.disabled=false}
    });
  }
  function bindGrid(attr, fn) {
    document.querySelectorAll('[data-'+attr+']').forEach(b=>b.onclick=()=>fn(+b.dataset[attr.replace(/-([a-z])/g,(_,c)=>c.toUpperCase())]));
  }
  function chapterCategory(a) {
    if(a.every(q=>q.waiver))return 'Others';
    let s=sum(a),p=pct(s.score,s.max);
    return p>=85?'Strengths':p>=60?'Need Improvement':'Weakness';
  }
  function renderChapters() {
    let a=qs.filter(q=>q.subject===chapterSubject), names=[...new Set(a.map(q=>q.chapter))];
    let chapters=names.map(name=>({name,qs:a.filter(q=>q.chapter===name)}));
    chapters.forEach(c=>c.category=chapterCategory(c.qs));
    const cats=['Strengths','Need Improvement','Weakness','Others'];
    $('chapterContent').innerHTML='<div class="card"><div class="head"><h2>Chapter Analysis</h2><select id="chapterSubject" aria-label="Subject">'+options(subjects.map(s=>[s,s]),chapterSubject)+'</select></div><div class="chapter-tabs">'+cats.map(c=>'<button class="'+(c===chapterGroup?'active':'')+'" data-cat="'+c+'">'+c+' · '+chapters.filter(x=>x.category===c).length+'</button>').join('')+'</div><p class="muted-note">Strengths ≥ 85%, need improvement 60–84%, weakness below 60%. Exempt-only chapters appear in Others.</p>'+
      (chapters.filter(c=>c.category===chapterGroup).map(c=>{let s=sum(c.qs);return '<div class="chapter-block"><div class="row"><h3>'+esc(c.name)+'</h3><span>'+fmt(s.score)+' / '+s.max+'</span></div>'+grid(c.qs,null,'chapter-q')+'</div>'}).join('')||'<div class="empty">No chapters in this group.</div>')+'<div id="chapterDetail"></div></div>';
    $('chapterSubject').onchange=e=>{chapterSubject=e.target.value;chapterGroup='Strengths';renderChapters()};
    document.querySelectorAll('[data-cat]').forEach(b=>b.onclick=()=>{chapterGroup=b.dataset.cat;renderChapters()});
    bindGrid('chapter-q',id=>{$('chapterDetail').innerHTML=detail(qs.find(q=>q.id===id));bindDetailTools();$('chapterDetail').scrollIntoView({block:'nearest'})});
  }
  function renderQuestions() {
    let list=qs.filter(q=>(qSubject==='all'||q.subject===qSubject)&&(qStatus==='all'||(qStatus==='deductions'?(!q.waiver&&q.score<q.max):state(q)===qStatus))&&(qType==='all'||questionType(q)===({choice:'Multiple choice',written:'Written response',mixed:'Mixed response'})[qType]));
    if(!list.some(q=>q.id===qSelected))qSelected=null;
    const chartList=qs.filter(q=>qSubject==='all'||q.subject===qSubject);
    const chartGroups=(analysisMode==='type'?['Multiple choice','Written response','Mixed response']:['Easy','Medium','Hard']).map(name=>({name,items:chartList.filter(q=>(analysisMode==='type'?questionType(q):difficulty(q))===name)})).filter(g=>g.items.length);
    const chartSeries=states.map(s=>({name:s.name,color:s.color,value:g=>g.items.filter(q=>state(q)===s.key).length}));
    const chartMax=Math.max(5,Math.ceil(Math.max(...chartGroups.map(g=>g.items.length),0)/5)*5);
    $('questionContent').innerHTML='<div class="card"><div class="head"><h2>Question Analysis</h2><select id="qSubject" aria-label="Subject">'+subjectOptions(qSubject)+'</select></div><div class="toolbar"><select id="qStatus" aria-label="Result">'+options([['all','All results'],['deductions','With deductions'],...states.map(s=>[s.key,s.name])],qStatus)+'</select><select id="qType" aria-label="Question type">'+options([['all','All question types'],['choice','Multiple choice'],['written','Written response'],['mixed','Mixed response']],qType)+'</select></div>'+
      '<div class="chapter-tabs">'+[['type','Question type'],['difficulty','Difficulty']].map(([k,n])=>'<button data-mode="'+k+'" class="'+(analysisMode===k?'active':'')+'">'+n+'</button>').join('')+'</div>'+chart(chartGroups,chartSeries,chartMax)+(analysisMode==='difficulty'?'<p class="muted-note">Difficulty is estimated from format and marks.</p>':'')+
      '<h3>Questions</h3>'+grid(list,qSelected,'question-q')+(qSelected?detail(qs.find(q=>q.id===qSelected)):'<p class="muted-note">Select a question to view its feedback.</p>')+'</div>';
    $('qSubject').onchange=e=>{qSubject=e.target.value;qSelected=null;renderQuestions()};
    $('qStatus').onchange=e=>{qStatus=e.target.value;qSelected=null;renderQuestions()};
    $('qType').onchange=e=>{qType=e.target.value;qSelected=null;renderQuestions()};
    document.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>{analysisMode=b.dataset.mode;renderQuestions()});
    bindGrid('question-q',id=>{qSelected=id;renderQuestions();document.querySelector('#questionContent .question-detail')?.scrollIntoView({block:'nearest'})});
    bindDetailTools();
  }
  function renderKey() {
    const list=qs.filter(q=>keySubject==='all'||q.subject===keySubject);
    if(!list.some(q=>q.id===keySelected))keySelected=null;
    $('keyContent').innerHTML='<div class="card"><div class="head"><h2>Answer Key and Solutions</h2><select id="keySubject" aria-label="Subject">'+subjectOptions(keySubject)+'</select></div><h3>Overall Answer Key</h3>'+legend(states)+grid(list,keySelected,'key-q')+
      (keySelected?'<div class="question-detail"><h3>Question '+keySelected+'</h3><p>'+esc(qs.find(q=>q.id===keySelected).prompt)+'</p><div class="answer">'+esc(qs.find(q=>q.id===keySelected).answer)+'</div></div>':'<p class="muted-note">Select a question to view its solution.</p>')+'</div>';
    $('keySubject').onchange=e=>{keySubject=e.target.value;keySelected=null;renderKey()};
    bindGrid('key-q',id=>{keySelected=id;renderKey();document.querySelector('#keyContent .question-detail')?.scrollIntoView({block:'nearest'})});
  }
  function renderHandwriting() {
    const review=data.annotationReview;
    if(!review?.pages?.length)return;
    const page=review.pages.find(p=>p.page===reviewPage)||review.pages[0];
    const isImage=/\.(png|jpe?g|webp)(\?|$)/i.test(review.url||'');
    const pdfSrc=esc(review.url)+(isImage?'':'#page='+page.page);
    const notesHtml='<div class="card split-pane-notes"><div class="head"><h2>Page '+page.page+' analysis</h2><a class="btn small" href="'+pdfSrc+'" target="_blank" rel="noopener">Open full view ↗</a></div>'+
      page.items.map(item=>{
        const m=String(item.q||'').match(/Q?\s*(\d+)/i);
        const qid=m?Number(m[1]):null;
        const matched=qid&&qs.some(x=>x.id===qid);
        return '<div class="chapter-block"><div class="row"><h3>'+esc(item.q)+'</h3><b class="review-mark">'+esc(item.score)+'</b></div><p>'+esc(item.note)+'</p>'+
          [item.label,item.label2].filter(Boolean).map(label=>'<span class="correction-label" lang="'+(/[\u0900-\u097f]/.test(label)?'hi':'en')+'">'+esc(label)+'</span>').join('')+
          (matched?'<div class="toolbar" style="margin-top:8px"><button type="button" class="btn small" data-jump-q="'+qid+'">Jump to Q'+qid+' →</button><button type="button" class="btn small" data-ask-hw="'+qid+'">Ask AI</button></div>':'')+'</div>';
      }).join('')+'</div>';
    const pdfHtml=review.url?'<div class="split-pane-pdf'+(hwZoom>1?' is-zoomed':'')+'"><div class="pdf-pane-bar"><span>Sheet Page '+page.page+'</span><div class="toolbar"><button type="button" class="btn small'+(hwZoom===1?' active':'')+'" data-hw-zoom="1">Fit</button><button type="button" class="btn small'+(hwZoom>1?' active':'')+'" data-hw-zoom="1.45">145%</button></div></div><div class="pdf-pane-scroll">'+(isImage?'<img src="'+esc(review.url)+'" style="width:'+(hwZoom*100)+'%;max-height:'+(hwZoom>1?'none':'74vh')+'" alt="Submitted answer sheet">':'<object data="'+pdfSrc+'" type="application/pdf" style="width:'+(hwZoom*100)+'%;height:'+(hwZoom>1?'92vh':'72vh')+'"><p style="padding:18px"><a class="btn primary" href="'+pdfSrc+'" target="_blank" rel="noopener">Open annotated PDF ↗</a></p></object>')+'</div></div>':'';
    $('handwritingContent').innerHTML='<div class="card"><div class="head"><h2>'+esc(tr('handwriting'))+'</h2><div class="toolbar">'+(review.url?'<button class="btn '+(splitPdf?'active':'')+'" id="toggleSplit">'+esc(splitPdf?tr('splitOn'):tr('splitOff'))+'</button><a class="btn primary" href="'+esc(review.url)+'" target="_blank" rel="noopener">Open PDF ↗</a>':'')+'</div></div>'+
      '<p class="muted-note">AI-assisted teacher-style review. Red ticks show accepted work, circles flag corrections, and G marks grace credit. Score: '+fmt(total.score)+'/'+total.max+'. Spelling suggestions carry no separate deduction.</p>'+
      '<div class="toolbar">'+review.pages.map(p=>'<button class="btn small '+(p.page===page.page?'active':'')+'" data-review-page="'+p.page+'">Page '+p.page+'</button>').join('')+'</div></div>'+
      (splitPdf&&review.url?'<div class="split-view">'+pdfHtml+notesHtml+'</div>':notesHtml);
    if($('toggleSplit'))$('toggleSplit').onclick=()=>{splitPdf=!splitPdf;renderHandwriting()};
    document.querySelectorAll('[data-hw-zoom]').forEach(b=>b.onclick=()=>{hwZoom=Number(b.dataset.hwZoom)||1;renderHandwriting()});
    document.querySelectorAll('[data-review-page]').forEach(b=>b.onclick=()=>{reviewPage=+b.dataset.reviewPage;renderHandwriting()});
    document.querySelectorAll('[data-jump-q]').forEach(b=>b.onclick=()=>{qSubject='all';qStatus='all';qType='all';qSelected=+b.dataset.jumpQ;go('questions',true)});
    document.querySelectorAll('[data-ask-hw]').forEach(b=>b.onclick=()=>{const q=qs.find(x=>x.id===+b.dataset.askHw);if(q)openTutorForQuestion(q)});
  }
  function renderCards() {
    const list=cardFilter==='all'?qs:cardFilter==='flagged'?qs.filter(q=>attempts[q.id]?.flagged):qs.filter(q=>!q.waiver&&q.score<q.max);
    $('cardsContent').innerHTML='<div class="card"><div class="head"><h2>'+esc(tr('cards'))+'</h2><div class="toolbar"><button class="btn primary" id="printCards">'+esc(tr('print'))+'</button></div></div>'+
      '<div class="toolbar">'+[['deductions',tr('wrongOnly')+' ('+errors.length+')'],['flagged',tr('flaggedOnly')+' ('+qs.filter(q=>attempts[q.id]?.flagged).length+')'],['all',tr('allQ')+' ('+qs.length+')']].map(([k,label])=>'<button class="btn small '+(cardFilter===k?'active':'')+'" data-card-filter="'+k+'">'+esc(label)+'</button>').join('')+'</div></div>'+
      (list.length?'<div class="flash-grid">'+list.map(q=>{
        const st=state(q), badgeCls=st==='zero'?'err':st==='partial'?'warn':'';
        return '<article class="flash-card"><div class="flash-top"><b>Q'+q.id+' · '+esc(q.subject)+'</b><span class="flash-badge '+badgeCls+'">'+fmt(q.score)+'/'+q.max+'</span></div>'+
          '<div class="tag">'+esc(q.chapter)+(q.tag?' · '+esc(q.tag):'')+'</div>'+
          '<p><b>'+esc(q.prompt)+'</b></p>'+
          '<p class="muted-note" style="margin:2px 0"><b>Your attempt:</b> '+esc(q.given)+'</p>'+
          '<p style="font-size:14px">'+esc(q.note)+'</p>'+
          '<details><summary style="cursor:pointer;color:var(--blue);font-size:14px;font-weight:600">Model answer</summary><div class="answer" style="margin-top:8px">'+esc(q.answer)+'</div></details>'+
          '<div class="toolbar" style="margin-top:auto"><button class="btn small" data-flash-retry="'+q.id+'">Retry Q'+q.id+' →</button></div></article>';
      }).join('')+'</div>':'<div class="card"><div class="empty">No questions match this card filter.</div></div>');
    $('printCards').onclick=()=>window.print();
    document.querySelectorAll('[data-card-filter]').forEach(b=>b.onclick=()=>{cardFilter=b.dataset.cardFilter;renderCards()});
    document.querySelectorAll('[data-flash-retry]').forEach(b=>b.onclick=()=>{practiceId=+b.dataset.flashRetry;practiceSubject='all';practiceFilter='all';go('practice',true)});
  }
  let attempts={};
  const storageKey='class10-practice-'+data.number;
  try{attempts=JSON.parse(localStorage.getItem(storageKey)||'{}')||{}}catch(e){}
  function save(){try{localStorage.setItem(storageKey,JSON.stringify(attempts))}catch(e){}}
  // --- 3-hour board exam timer ---
  let timerTotalSec=180*60, timerRemainSec=180*60, timerElapsedSec=0, timerHandle=null;
  const fmtClock=s=>{const h=Math.floor(s/3600),m=Math.floor((s%3600)/60),sec=s%60;return [h,m,sec].map(v=>String(v).padStart(2,'0')).join(':')};
  function updateClockDom(){
    const c=$('examClock');if(c){c.textContent=fmtClock(timerRemainSec);c.classList.toggle('low',timerRemainSec<=600&&timerRemainSec>0);}
    const p=$('examPace');if(p){const perQ=qs.length?timerElapsedSec/qs.length:0;p.textContent=tr('pace')+': '+Math.floor(perQ/60)+'m '+Math.floor(perQ%60)+'s / Q · Target '+(timerTotalSec/60/Math.max(qs.length,1)).toFixed(1)+'m / Q';}
    const st=$('timerToggleBtn');if(st)st.textContent=timerHandle?tr('pause'):tr('start');
  }
  function stopTimer(){if(timerHandle){clearInterval(timerHandle);timerHandle=null;}updateClockDom();}
  function saveTimerLog(msgEl){
    const mins=Math.max(1,Math.round(timerElapsedSec/60));
    const key='class10-timer-logs';
    let logs=[];try{logs=JSON.parse(localStorage.getItem(key)||'[]')||[]}catch(e){}
    const selfDone=Object.values(attempts).filter(a=>typeof a.selfScore==='number').length;
    const selfSum=Object.values(attempts).reduce((acc,a)=>acc+(typeof a.selfScore==='number'?a.selfScore:0),0);
    logs.unshift({date:new Date().toISOString().slice(0,10),paper:data.number,title:data.title,minutes:mins,targetMinutes:Math.round(timerTotalSec/60),score:selfDone?Number(selfSum.toFixed(2)):total.score,maximum:total.max,note:selfDone?'Self-graded retry':'Timed practice session'});
    try{localStorage.setItem(key,JSON.stringify(logs.slice(0,50)))}catch(e){}
    if(msgEl)msgEl.textContent='Logged '+mins+' min attempt for Paper '+data.number+'.';
  }
  function renderPractice() {
    let list=qs.filter(q=>{
      if(practiceSubject!=='all'&&q.subject!==practiceSubject)return false;
      if(practiceFilter==='deductions')return !q.waiver&&q.score<q.max;
      if(practiceFilter==='flagged')return Boolean(attempts[q.id]?.flagged);
      return true;
    });
    const flaggedCount=qs.filter(q=>attempts[q.id]?.flagged).length;
    const timerBar='<div class="timer-bar"><div><div class="timer-meta">'+esc(tr('timerTitle'))+'</div><div class="timer-clock" id="examClock">'+fmtClock(timerRemainSec)+'</div><div class="timer-meta" id="examPace"></div></div>'+
      '<div class="toolbar"><button class="btn small" data-preset="30">30m</button><button class="btn small" data-preset="60">1h</button><button class="btn small" data-preset="180">3h</button><button class="btn small primary" id="timerToggleBtn">'+(timerHandle?esc(tr('pause')):esc(tr('start')))+'</button><button class="btn small" id="timerResetBtn">'+esc(tr('reset'))+'</button><button class="btn small" id="timerLogBtn">'+esc(tr('logTime'))+'</button></div><span class="timer-meta" id="timerMsg" style="width:100%"></span></div>';
    const filterBar='<div class="subtabs">'+[['all','All subjects'],...subjects.map(s=>[s,s])].map(([val,label])=>'<button class="btn small '+(val===practiceSubject?'active':'')+'" data-practice-subject="'+esc(val)+'">'+esc(label)+'</button>').join('')+'</div>'+
      '<div class="toolbar" style="margin-bottom:14px">'+[['all',tr('allQ')],['deductions',tr('wrongOnly')+' ('+errors.length+')'],['flagged',tr('flaggedOnly')+' ('+flaggedCount+')']].map(([k,label])=>'<button class="btn small '+(practiceFilter===k?'active':'')+'" data-pfilter="'+k+'">'+esc(label)+'</button>').join('')+'</div>';
    if(!list.length){
      $('practiceContent').innerHTML=timerBar+filterBar+'<div class="card"><div class="empty">No questions match this filter. Switch filter above to continue practicing.</div></div>';
      bindTimerControls();bindPracticeFilters();return;
    }
    if(!list.some(q=>q.id===practiceId))practiceId=list[0].id;
    const q=qs.find(x=>x.id===practiceId),a=attempts[q.id]||{};
    const retryTotal=qs.reduce((acc,x)=>acc+(typeof attempts[x.id]?.selfScore==='number'?attempts[x.id].selfScore:0),0);
    const retryCount=qs.filter(x=>typeof attempts[x.id]?.selfScore==='number').length;
    $('practiceContent').innerHTML=timerBar+filterBar+'<div class="grid two"><div class="card"><div class="row" style="margin-bottom:8px"><h2>Question '+q.id+' · '+fmt(q.max)+'m</h2><button class="btn small '+(a.flagged?'flag-on':'')+'" id="flagBtn">'+(a.flagged?'★ '+esc(tr('flagged')):'☆ '+esc(tr('flag')))+'</button></div><div class="tag">'+esc(q.subject)+' · '+esc(q.chapter)+(q.tag?' · '+esc(q.tag):'')+'</div><p style="margin:12px 0">'+esc(q.prompt)+'</p>'+
      (data.documents?.length?'<p class="muted-note"><a href="'+esc(data.documents[0].url)+'" target="_blank" rel="noopener">Open the question paper for the complete question and options ↗</a></p>':'')+
      (q.options?q.options.map((o,i)=>'<label class="option"><input type="radio" name="choice" value="'+i+'" '+(a.choice===i?'checked':'')+'> '+esc(o)+'</label>').join(''):'<textarea id="written" placeholder="Write your answer">'+esc(a.written||'')+'</textarea>')+
      '<div class="toolbar" style="margin-top:12px"><button class="btn primary" id="check">'+(q.options?'Check answer':'Show model answer')+'</button><button class="btn" id="clear">Clear</button></div><div id="practiceFeedback"></div>'+
      '<div class="self-grade"><span class="muted-note" style="margin:0">Self-grade retry:</span>'+[['full',q.max,'Full ('+fmt(q.max)+')'],['half',Number((q.max/2).toFixed(2)),'Partial ('+fmt(q.max/2)+')'],['zero',0,'Zero (0)']].map(([,val,lbl])=>'<button class="btn small '+(a.selfScore===val?'active':'')+'" data-self-score="'+val+'">'+lbl+'</button>').join('')+'</div></div>'+
      '<div class="card"><div class="row" style="margin-bottom:8px"><h2>Questions ('+list.length+')</h2><span class="tag">Original: '+fmt(q.score)+'/'+fmt(q.max)+'</span></div>'+grid(list,practiceId,'practice-q')+
      (retryCount?'<div class="notice">Retry self-scored: <b>'+fmt(retryTotal)+'</b> across <b>'+retryCount+'</b> question'+(retryCount===1?'':'s')+'.</div>':'<p class="muted-note">Self-grade answers or filter to wrong/partial questions to drill weak spots.</p>')+'</div></div>';
    bindTimerControls();bindPracticeFilters();
    bindGrid('practice-q',id=>{practiceId=id;renderPractice()});
    const record=()=>attempts[q.id]||(attempts[q.id]={});
    $('flagBtn').onclick=()=>{const r=record();r.flagged=!r.flagged;save();renderPractice()};
    document.querySelectorAll('[data-self-score]').forEach(b=>b.onclick=()=>{const r=record();r.selfScore=+b.dataset.selfScore;save();renderPractice()});
    document.querySelectorAll('input[name=choice]').forEach(el=>el.onchange=()=>{let r=record();r.choice=+el.value;r.revealed=false;save();$('practiceFeedback').innerHTML=''});
    if($('written'))$('written').oninput=e=>{let r=record();r.written=e.target.value;r.revealed=false;save()};
    function feedback(){let r=record();$('practiceFeedback').innerHTML=(q.options?'<div class="notice">'+(r.choice===q.correct?'Correct!':'Incorrect — review the model answer below.')+'</div>':'<div class="notice">Compare your response with the model answer.</div>')+'<div class="answer">'+esc(q.answer)+'</div>'}
    $('check').onclick=()=>{let r=record();if(q.options&&r.choice===undefined){$('practiceFeedback').innerHTML='<p>Select an option first.</p>';return}r.revealed=true;if(q.options)r.selfScore=r.choice===q.correct?q.max:0;save();feedback();if(q.options)renderPractice()};
    $('clear').onclick=()=>{delete attempts[q.id];save();renderPractice()};
    if(a.revealed)feedback();
  }
  function bindPracticeFilters(){
    document.querySelectorAll('[data-practice-subject]').forEach(b=>b.onclick=()=>{practiceSubject=b.dataset.practiceSubject;practiceId=0;renderPractice()});
    document.querySelectorAll('[data-pfilter]').forEach(b=>b.onclick=()=>{practiceFilter=b.dataset.pfilter;practiceId=0;renderPractice()});
  }
  function bindTimerControls(){
    updateClockDom();
    document.querySelectorAll('[data-preset]').forEach(b=>b.onclick=()=>{stopTimer();timerTotalSec=(+b.dataset.preset)*60;timerRemainSec=timerTotalSec;timerElapsedSec=0;updateClockDom()});
    if($('timerToggleBtn'))$('timerToggleBtn').onclick=()=>{
      if(timerHandle)return stopTimer();
      timerHandle=setInterval(()=>{timerElapsedSec++;if(timerRemainSec>0)timerRemainSec--;if(timerRemainSec===0)stopTimer();updateClockDom()},1000);
      updateClockDom();
    };
    if($('timerResetBtn'))$('timerResetBtn').onclick=()=>{stopTimer();timerRemainSec=timerTotalSec;timerElapsedSec=0;updateClockDom()};
    if($('timerLogBtn'))$('timerLogBtn').onclick=()=>saveTimerLog($('timerMsg'));
  }
  // --- Inline Question AI Tutor Slide-Over Drawer ---
  let tutorQ=null, tutorMsgs=[];
  function ensureTutorDrawer(){
    if($('tutorDrawer'))return;
    const bd=document.createElement('div');bd.id='tutorBackdrop';bd.className='tutor-backdrop';bd.hidden=true;
    const dr=document.createElement('aside');dr.id='tutorDrawer';dr.className='tutor-drawer';dr.hidden=true;
    dr.innerHTML='<div class="tutor-head"><div><b id="tutorTitle">AI Tutor</b><div class="muted-note" id="tutorSub" style="margin:0;font-size:12px"></div></div><button type="button" class="btn small" id="tutorCloseBtn">✕</button></div><div class="tutor-msgs" id="tutorMsgs"></div><form class="tutor-form" id="tutorForm"><input type="text" id="tutorInput" placeholder="Ask why marks were cut or how to improve…" required><button type="submit" class="btn primary small">Ask</button></form>';
    document.body.append(bd,dr);
    const close=()=>{bd.hidden=true;dr.hidden=true;};
    bd.onclick=close;$('tutorCloseBtn').onclick=close;
    $('tutorForm').onsubmit=async e=>{
      e.preventDefault();
      if(!tutorQ)return;
      const inp=$('tutorInput'), text=inp.value.trim();if(!text)return;
      inp.value='';
      await sendTutorMessage(text);
    };
  }
  function renderTutorMsgs(){
    const box=$('tutorMsgs');if(!box)return;
    box.innerHTML=tutorMsgs.map(m=>'<div class="tutor-msg '+(m.role==='user'?'user':'ai')+'">'+esc(m.text)+'</div>').join('');
    box.scrollTop=box.scrollHeight;
  }
  async function sendTutorMessage(text){
    tutorMsgs.push({role:'user',text});
    tutorMsgs.push({role:'ai',text:'Thinking…'});
    renderTutorMsgs();
    try{
      const context='Question Q'+tutorQ.id+' ('+tutorQ.subject+' - '+tutorQ.chapter+', '+tutorQ.score+'/'+tutorQ.max+' marks): '+tutorQ.prompt+'\nStudent answer: '+tutorQ.given+'\nTeacher feedback: '+tutorQ.note+'\nModel answer: '+tutorQ.answer;
      const res=await fetch('/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({message:context+'\n\nStudent doubt: '+text,language:lang,mode:'quick'})});
      const body=await res.json();
      tutorMsgs[tutorMsgs.length-1]={role:'ai',text:res.ok?(body.reply||'See the model answer above.'):(body.error||'Could not reach AI tutor.')};
    }catch(err){
      tutorMsgs[tutorMsgs.length-1]={role:'ai',text:'Error: '+err.message};
    }
    renderTutorMsgs();
  }
  function openTutorForQuestion(q){
    ensureTutorDrawer();
    tutorQ=q;
    $('tutorTitle').textContent='AI Tutor · Q'+q.id;
    $('tutorSub').textContent=q.subject+' · '+q.chapter+' ('+fmt(q.score)+'/'+q.max+')';
    tutorMsgs=[{role:'ai',text:'Ask anything about Q'+q.id+'! For example: "Why did I lose marks here?" or "Explain this step-by-step in simple Hinglish."'}];
    renderTutorMsgs();
    $('tutorBackdrop').hidden=false;$('tutorDrawer').hidden=false;
    $('tutorInput').focus();
  }

  renderSummary();
  const params=new URLSearchParams(location.search);
  const startTab=params.get('tab')||'summary';
  const startQ=+params.get('q');
  const startFilter=params.get('filter');
  if(startFilter&&['all','deductions','flagged'].includes(startFilter))practiceFilter=startFilter;
  if(startQ&&qs.some(q=>q.id===startQ)){practiceId=startQ;qSelected=startQ;keySelected=startQ;}
  go(startTab);
})();
