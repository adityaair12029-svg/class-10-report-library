(() => {
  'use strict';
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
  const tabs = [['summary','Summary'],['subjects','Subject Analysis'],['compare','Comparative Analysis'],['chapters','Chapter Analysis'],['questions','Question Analysis'],['practice','Re-attempt Mode'],['key','Answer Key and Solutions']];
  if(data.annotationReview?.pages?.length)tabs.splice(5,0,['handwriting','Handwriting Review']);
  let reviewPage=1;
  let active='summary', metric='score', comparison='score', analysisMode='type', chapterSubject=subjects[0], chapterGroup='Strengths', qSubject='all', qStatus='all', qType='all', qSelected=null, keySubject='all', keySelected=null, practiceSubject=subjects[0], practiceId=qs[0].id;
  const legend = items => '<div class="legend">'+items.map(s=>'<span><i style="background:'+s.color+'"></i>'+esc(s.name)+'</span>').join('')+'</div>';
  const options = (items, selected) => items.map(([v,n])=>'<option value="'+esc(v)+'" '+(v===selected?'selected':'')+'>'+esc(n)+'</option>').join('');
  const subjectOptions = selected => options([['all','All subjects'],...subjects.map(s=>[s,s])],selected);
  const statusLine = () => '<span class="statusline">'+counts.filter(s=>s.n).map(s=>'<span><i style="background:'+s.color+'"></i><b>'+s.n+'</b> '+s.name+'</span>').join('')+'</span>';
  function go(id, scroll=false) {
    active=id;
    tabs.forEach(([k])=>{$(k).hidden=k!==id;});
    document.querySelectorAll('nav button').forEach(b=>{b.classList.toggle('active',b.dataset.tab===id);b.setAttribute('aria-current',b.dataset.tab===id?'page':'false')});
    $('hero').hidden=['summary','compare','questions','practice'].includes(id);
    $('compact').hidden=!['compare','questions'].includes(id);
    if(id==='subjects') renderSubject();
    if(id==='compare') renderCompare();
    if(id==='chapters') renderChapters();
    if(id==='questions') renderQuestions();
    if(id==='handwriting') renderHandwriting();
    if(id==='practice') renderPractice();
    if(id==='key') renderKey();
    if(scroll) document.querySelector('nav').scrollIntoView({block:'start'});
  }
  $('nav').innerHTML=tabs.map(([id,name])=>'<button data-tab="'+id+'">'+name+'</button>').join('');
  document.querySelectorAll('nav button').forEach(b=>b.onclick=()=>{go(b.dataset.tab);window.scrollTo(0,0)});
  $('paperTitle').textContent=data.title;
  $('paperMeta').textContent='Class 10 · '+(data.subject||'Science')+' · Paper '+data.number+(data.reviewDate?' · Reviewed '+data.reviewDate:'');
  const ratio=pct(total.score,total.max);
  $('hero').innerHTML='<div class="hero-inner"><div class="gaugebox"><svg class="gauge" viewBox="0 0 260 145" role="img" aria-label="Score '+fmt(total.score)+' out of '+total.max+'"><path d="M 24 118 A 106 106 0 0 1 236 118" fill="none" stroke="#fff" stroke-width="13" stroke-linecap="round"/><path d="M 24 118 A 106 106 0 0 1 236 118" pathLength="100" fill="none" stroke="#008fc3" stroke-width="13" stroke-linecap="round" stroke-dasharray="'+ratio+' 100"/><text x="130" y="79" text-anchor="middle" fill="#344553" font-size="18">Score</text><text x="130" y="111" text-anchor="middle" fill="#202a35" font-size="29">'+fmt(total.score)+'/'+total.max+'</text></svg>'+statusLine()+'</div><div><div class="hero-panel">Score percentage<b>'+fmt(ratio)+'%</b></div><span class="hero-sub">Rank not available</span></div></div>';
  $('compact').innerHTML='<b>Score: '+fmt(total.score)+'/'+total.max+'</b> '+statusLine();
  function donut(items,center,caption) {
    let pos=0, all=items.reduce((n,s)=>n+s.n,0), circ=2*Math.PI*76;
    const arcs=items.map(s=>{let len=all?circ*s.n/all:0;let out=s.n?'<circle cx="100" cy="100" r="76" fill="none" stroke="'+s.color+'" stroke-width="39" stroke-dasharray="'+Math.max(0,len-5)+' '+(circ-Math.max(0,len-5))+'" stroke-dashoffset="'+(-pos)+'" transform="rotate(-90 100 100)"/>':'';pos+=len;return out}).join('');
    return '<div class="donut"><svg viewBox="0 0 200 200" role="img" aria-label="'+esc(caption)+'"><circle cx="100" cy="100" r="76" fill="none" stroke="#e5e7eb" stroke-width="39"/>'+arcs+'</svg><div class="donut-label"><b>'+center+'</b>'+esc(caption)+'</div></div>';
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
    '<div class="grid two"><div class="card"><h2>Exam timing</h2><p class="muted-note">Time per question and total time were not recorded.</p></div><div class="card"><h2>Review notes</h2><p class="muted-note">'+esc(data.reviewNote||'Scores are board-style estimates.')+'</p><button class="btn primary" id="reviewAll">Review questions</button></div></div>';
    if(data.documents?.length) {
      $('summaryContent').insertAdjacentHTML('beforeend','<div class="card"><h2>Paper documents</h2><p class="muted-note">Open a PDF in your browser or download it for later. Public copies omit identifying details.</p>'+data.documents.map(d=>'<div class="document-row"><div class="row"><b>'+esc(d.name)+'</b><a class="btn" href="'+esc(d.url)+'" target="_blank" rel="noopener">Open PDF ↗</a></div><details><summary>Preview PDF</summary><object class="pdf-preview" data="'+esc(d.url)+'" type="application/pdf"><a href="'+esc(d.url)+'">Open PDF</a></object></details></div>').join('')+'</div>');
    }
    $('spotHelp').onclick=()=>{$('spotNote').hidden=!$('spotNote').hidden};
    document.querySelectorAll('[data-error]').forEach(b=>b.onclick=()=>{qSubject='all';qStatus='deductions';qType='all';qSelected=errors.find(q=>errorGroup(q)===errorGroups[+b.dataset.error].name)?.id;go('questions',true)});
    $('reviewAll').onclick=()=>{qSubject='all';qStatus='all';qSelected=null;go('questions',true)};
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
    return '<div class="question-detail"><div class="row"><h3>Question '+q.id+' · '+esc(q.subject)+'</h3><b>'+fmt(q.score)+' / '+q.max+'</b></div><div class="tag">'+esc(q.chapter)+'</div><p><b>'+esc(q.prompt)+'</b></p><p><b>Submitted answer</b></p><div class="answer">'+esc(q.given)+'</div><p>'+esc(q.note)+'</p>'+(q.parts?.length?'<div class="answer">'+q.parts.map(p=>'<div class="row"><span>'+esc(p.label)+'</span><b>'+esc(p.marks)+'</b></div>').join('')+'</div>':'')+'<details><summary>Model answer</summary><div class="answer">'+esc(q.answer)+'</div></details></div>';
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
    bindGrid('chapter-q',id=>{$('chapterDetail').innerHTML=detail(qs.find(q=>q.id===id));$('chapterDetail').scrollIntoView({block:'nearest'})});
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
    $('handwritingContent').innerHTML='<div class="card"><div class="head"><h2>Handwriting Review</h2><a class="btn primary" href="'+esc(review.url)+'" target="_blank" rel="noopener">Open annotated PDF ↗</a></div>'+
      '<p class="muted-note">AI-assisted teacher-style review. Red ticks show accepted work, circles flag corrections, and G marks grace credit. The score remains '+fmt(total.score)+'/'+total.max+'. Spelling suggestions carry no separate deduction.</p>'+
      '<div class="toolbar">'+review.pages.map(p=>'<button class="btn '+(p.page===page.page?'active':'')+'" data-review-page="'+p.page+'">Page '+p.page+'</button>').join('')+'</div></div>'+
      '<div class="card"><div class="head"><h2>Page '+page.page+' analysis</h2><a class="btn" href="'+esc(review.url)+'#page='+page.page+'" target="_blank" rel="noopener">View marked page ↗</a></div>'+
      page.items.map(item=>'<div class="chapter-block"><div class="row"><h3>'+esc(item.q)+'</h3><b class="review-mark">'+esc(item.score)+'</b></div><p>'+esc(item.note)+'</p>'+
        [item.label,item.label2].filter(Boolean).map(label=>'<span class="correction-label" lang="'+(/[\u0900-\u097f]/.test(label)?'hi':'en')+'">'+esc(label)+'</span>').join('')+'</div>').join('')+'</div>';
    document.querySelectorAll('[data-review-page]').forEach(b=>b.onclick=()=>{reviewPage=+b.dataset.reviewPage;renderHandwriting()});
  }
  let attempts={};
  const storageKey='class10-practice-'+data.number;
  try{attempts=JSON.parse(localStorage.getItem(storageKey)||'{}')||{}}catch(e){}
  function save(){try{localStorage.setItem(storageKey,JSON.stringify(attempts))}catch(e){}}
  function renderPractice() {
    let list=qs.filter(q=>q.subject===practiceSubject);
    if(!list.some(q=>q.id===practiceId))practiceId=list[0].id;
    const q=qs.find(x=>x.id===practiceId),a=attempts[q.id]||{};
    $('practiceContent').innerHTML='<div class="subtabs">'+subjects.map(s=>'<button class="btn '+(s===practiceSubject?'active':'')+'" data-practice-subject="'+esc(s)+'">'+esc(s)+'</button>').join('')+'</div><div class="grid two"><div class="card"><h2>Question '+q.id+'</h2><p style="margin:12px 0">'+esc(q.prompt)+'</p>'+
      (data.documents?.length?'<p class="muted-note"><a href="'+esc(data.documents[0].url)+'" target="_blank" rel="noopener">Open the question paper for the complete question and options ↗</a></p>':'')+
      (q.options?q.options.map((o,i)=>'<label class="option"><input type="radio" name="choice" value="'+i+'" '+(a.choice===i?'checked':'')+'> '+esc(o)+'</label>').join(''):'<textarea id="written" placeholder="Write your answer">'+esc(a.written||'')+'</textarea>')+
      '<div class="toolbar" style="margin-top:12px"><button class="btn primary" id="check">'+(q.options?'Check answer':'Show model answer')+'</button><button class="btn" id="clear">Clear</button></div><div id="practiceFeedback"></div></div><div class="card"><h2>'+esc(practiceSubject)+'</h2>'+grid(list,practiceId,'practice-q')+'</div></div>';
    document.querySelectorAll('[data-practice-subject]').forEach(b=>b.onclick=()=>{practiceSubject=b.dataset.practiceSubject;practiceId=0;renderPractice()});
    bindGrid('practice-q',id=>{practiceId=id;renderPractice()});
    const record=()=>attempts[q.id]||(attempts[q.id]={});
    document.querySelectorAll('input[name=choice]').forEach(el=>el.onchange=()=>{let r=record();r.choice=+el.value;r.revealed=false;save();$('practiceFeedback').innerHTML=''});
    if($('written'))$('written').oninput=e=>{let r=record();r.written=e.target.value;r.revealed=false;save()};
    function feedback(){let r=record();$('practiceFeedback').innerHTML=(q.options?'<div class="notice">'+(r.choice===q.correct?'Correct':'Incorrect')+'</div>':'<div class="notice">Compare your response with the model answer.</div>')+'<div class="answer">'+esc(q.answer)+'</div>'}
    $('check').onclick=()=>{let r=record();if(q.options&&r.choice===undefined){$('practiceFeedback').innerHTML='<p>Select an option first.</p>';return}r.revealed=true;save();feedback()};
    $('clear').onclick=()=>{delete attempts[q.id];save();renderPractice()};
    if(a.revealed)feedback();
  }
  renderSummary();go('summary');
})();
