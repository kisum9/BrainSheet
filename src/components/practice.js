import { trainingTasks } from '#app/content/training'
import { escapeHtml as esc } from '#app/components/html'
import { practiceClient, mastery, practiceOverview, independentStats, syllabusPlan, pendingQuestion, ratings } from '#app/core/practice'

import { writtenAnswer, bindWritten } from '#app/components/reference'
import { mountSyllabus } from '#app/components/syllabus'

const stages = { initial:'初测',variant:'强化变式',retest:'独立复测',practice:'自由练习' }
const difficulties = {basic:'基础',standard:'标准',advanced:'进阶'}
const short = q => q.id.slice(0,7)
const type = q => q.blanks ? '整数填空' : q.type === '选择' ? '单选' : q.type
const levels = ['条件','方法','关键一步','完整解析']
const metric = m => m.count ? m.mean+' 分' : '未练习'
const date = time => new Date(time).toLocaleString('zh-CN',{dateStyle:'short',timeStyle:'short'})

export function mountPractice(root, offline, db, onProfile, reviewWritten) {
  const client = practiceClient(offline,db.paths,db.trialOnly,db.references)
  const references = new Map(db.references.map(q=>[q.id,q]))
  let cancelReview
  const cards = db.syllabusCards
  const cardByCode = new Map(cards.map(t=>[t.code,t]))
  let openCard
  const paths = new Map(db.paths.map(p => [p.id,p]))
  const errors = new Map(db.misconceptions.map(m => [m.id,m]))
  const key = db.trialOnly ? 'brainsheet-trial-stars-v3' : 'brainsheet-practice-stars'
  let items, records, groups, selected, input = '', rows = [], busy = false
  let reviewTimer, nextReview = Infinity, checkingRelease = false, retryReleaseAt = 0
  let stars = new Set()
  const drafts=new Map()
  try { stars = new Set(JSON.parse(localStorage.getItem(key) || '[]')) } catch {}
  const get = id => root.querySelector('#pb-'+id)
  const buttons = (el, label, value) => el.add(new Option(label,value))
  const linked = q => q.topicIds.map(id => db.byId.get(id)).filter(Boolean)

  function setup() {
    root.innerHTML = `
      <section class="pb-overview" aria-labelledby="pb-heading">
        <div class="pb-row pb-heading">
          <strong id="pb-heading">我的学习情况</strong>
          <button data-pb="toggle" aria-controls="pb-detail" aria-expanded="false">统计详情</button>
          <button data-pb="toggle" aria-controls="pb-rules" aria-expanded="false">评分规则</button>
        </div>
        <div class="pb-stats">
          <div><span>已练习</span><strong id="pb-count"></strong></div>
          <div><span>独立首答正确率</span><strong id="pb-p0"></strong></div>
          <div><span>客观题首答均分</span><strong id="pb-score"></strong></div>
          <button data-pb="filter" data-id="plan"><span>待复习</span><strong id="pb-plan"></strong></button>
          <button data-pb="filter" data-id="wrong"><span>错题与跳过</span><strong id="pb-wrong"></strong></button>
        </div>
        <div class="pb-row pb-review"><b>复习计划</b><span id="pb-due" role="status"></span>
          <button data-pb="filter" data-id="due" hidden>开始复习 →</button>
        </div>
        <div id="pb-detail" class="pb-extra" hidden>
          <b>客观题 · 答对次数 / 提交次数</b>
          <div id="pb-stages"></div><p id="pb-errors"></p>
          <p>独立首答正确率只统计首次提交前没看过提示、解析或同题的客观题作答。同一任务只算一次，跳过和缺少记录的旧作答不计入。</p>
        </div>
        <div id="pb-rules" class="pb-extra" hidden>
          <p><b>客观题得分</b>　首次答对得 100 分，每用一级提示减 20 分。答错或跳过得 0 分，重做不改首分。只看解析不计分。</p>
          ${db.trialOnly ? '' : '<p><b>主观题自评</b>　自评后计入已练习，单独统计，不影响正确率、均分或掌握度评分。选“不熟悉”或“完全不会”后 24 小时复习，选“已掌握”后移出计划。</p>'}
          <p id="pb-policy"><b>分组训练</b>　先做初测，再做变式。首次提交变式 24 小时后解锁新题复测。初测和复测提交前不提供提示和题内知识卡。每组只计一次，以最近一次独立复测成绩替代初测成绩。</p>
          <p><b>同题复习</b>　自由练习中答错、跳过、借助提示作答或只看解析，24 小时后可复习。立即改对仍需复习，到期后独立答对才会移出计划。展开提示会更新最近帮助时间。</p>
          <p><b>掌握度评分</b>　按关联的知识卡汇总，自由练习优先看最近的独立成绩。练习较少时，分数仅供参考。</p>
        </div>
        <div id="pb-ratings" hidden></div>
        <div class="pb-topics"><b>知识点掌握情况</b><div id="pb-profile"></div></div>
      </section>
      <div class="pb-row pb-scope-row">
        <p id="pb-scope" class="pb-caption">${offline ? '浏览器离线版 · ' : ''}共 ${items.length} 题 · 客观题 ${items.length-references.size} 道 · 主观题 ${references.size} 道</p>
        <button data-pb="toggle" aria-controls="pb-resources" aria-expanded="false">学习资料</button>
      </div>
      <div id="pb-resources" class="pb-resources" hidden>
        <details id="pb-syllabus"></details>
      </div>
      <div class="pb-row pb-filter">
        <input id="pb-search" type="search" aria-label="搜索题库" placeholder="搜题号、题干、知识点">
        <select id="pb-module" aria-label="章节"><option value="">全部章节</option></select>
        <select id="pb-code" aria-label="考点"></select>
        <select id="pb-type" aria-label="题型"><option value="">全部题型</option></select>
        <select id="pb-stage" aria-label="训练阶段"><option value="">全部阶段</option></select>
        <select id="pb-difficulty" aria-label="难度"><option value="">全部难度</option></select>
        <select id="pb-error" aria-label="已记录的错因"><option value="">全部错因</option></select>
        <select id="pb-state" aria-label="练习状态"><option value="">全部状态</option><option value="pending">待训练</option><option value="new">未提交</option>
          <option value="wrong">错题与跳过</option><option value="plan">待复习</option><option value="due">到期复习</option>
          <option value="trial">优先试练</option><option value="star">已收藏</option></select><button data-pb="reset">重置</button>
      </div>
      <div class="pb-layout">
        <article class="coach-exercise"><div id="pb-card"></div><p id="pb-notice" role="alert"></p></article>
        <section class="coach-progress"><div class="pb-row"><strong id="pb-found"></strong>
          <button data-pb="random">随机一题</button></div><div id="pb-list"></div></section>
      </div>`
    for (const [chapter,title] of new Map(cards.map(t=>[t.code.slice(0,2),t.section])))
      buttons(get('module'),chapter+' · '+title,chapter)
    if (references.size) buttons(get('type'),'全部主观题','written')
    for (const v of new Set(items.map(type))) buttons(get('type'),v,v)
    if (db.trialOnly) {
      get('stage').hidden = true
      get('scope').textContent='独立试练版 · 全部 '+items.length+' 题均可直接作答。进度只保存在此浏览器，与网站分开。'
      get('policy').hidden = true
    }
    const showCard = mountSyllabus(get('syllabus'),db,groups,card=>{
      resetFilters()
      get('code').value=card.code
      filter()
    })
    openCard = (id,expand=true) => {
      if (expand) setPanel(get('resources'),true)
      showCard(id,expand)
    }
    for (const [k,label] of Object.entries(stages)) buttons(get('stage'),label,k)
    for (const [k,label] of Object.entries(difficulties)) buttons(get('difficulty'),label,k)
    for (const m of db.misconceptions) buttons(get('error'),m.name,m.id)
    for (const id of ['module','code','type','state','search','stage','difficulty','error']) get(id).oninput = () => {
      if (get('state').value==='trial' && (id==='code' || id==='module' || id==='stage' || id==='error' || id==='type' ||
          (id==='search' && /^QB/i.test(get('search').value.trim())))) get('state').value=''
      if (id === 'module') setCodes()
      if (id==='code' || id==='module') {
        const card=cardByCode.get(get('code').value)
        if (card) openCard(card.id,!groups[card.code])
        else get('syllabus').open=false
      }
      filter()
    }
    setCodes()
  }

  function setPanel(panel,expanded) {
    panel.hidden = !expanded
    root.querySelector(`[aria-controls="${panel.id}"]`).setAttribute('aria-expanded',String(expanded))
  }
  function setCodes() {
    const code = get('code')
    code.replaceChildren(new Option('全部考点',''))
    const chapter=get('module').value
    for (const card of cards) {
      if (!chapter || card.code.startsWith(chapter+'-')) buttons(code,card.code+' · '+card.title,card.code)
    }
  }
  function resetFilters() {
    for (const k of ['module','type','state','search','stage','difficulty','error']) get(k).value=''
    setCodes()
  }
  // 只在下一次复习或解锁时唤醒。浏览器休眠、后台限时后，回到页面立即补查。
  function scheduleReview(now) {
    clearTimeout(reviewTimer)
    nextReview = Infinity
    for (const q of items) {
      const due = records[q.id]?.due
      if (due > now) nextReview = Math.min(nextReview,due)
      if (q.locked && q.releaseAt != null) {
        // 服务端仍未开放或暂时离线时，避免在到期点循环请求。
        nextReview = Math.min(nextReview,Math.max(q.releaseAt,retryReleaseAt))
      }
    }
    if (Number.isFinite(nextReview))
      reviewTimer = setTimeout(checkReview,Math.max(0,Math.min(nextReview-Date.now(),2147483647)))
  }
  async function checkReview() {
    if (!items || checkingRelease || !Number.isFinite(nextReview)) return
    clearTimeout(reviewTimer)
    if (busy) {
      reviewTimer = setTimeout(checkReview,250)
      return
    }
    const now = Date.now()
    if (now < nextReview) return scheduleReview(now)
    const unlock = items.filter(q=>q.locked && q.releaseAt!=null && q.releaseAt<=now && now>=retryReleaseAt)
    let redraw = false
    if (unlock.length) {
      // 解锁后的题面只能由题库返回。只更新仍锁定的题，不覆盖并发保存的进度。
      checkingRelease = true
      try {
        const data = await client.load()
        const available = new Map(data.items.filter(q=>!q.locked).map(q=>[q.id,q]))
        for (const q of unlock) {
          if (!q.locked || !available.has(q.id)) continue
          Object.assign(q,available.get(q.id))
          if (q===selected || q.id===selected?.nextId) redraw = true
        }
      } catch {
        get('notice').textContent = '暂时无法确认题目是否解锁，稍后会自动重试。'
      } finally {
        retryReleaseAt = unlock.some(q=>q.locked) ? Date.now()+30000 : 0
        checkingRelease = false
      }
    }
    const current = Date.now()
    stats(current)
    // 保留正在输入的答案、光标和展开的解析。
    updateRows(current)
    if (!selected && rows.length) select(rows.find(q=>!q.locked) || rows[0])
    else {
      renderList()
      if (redraw) draw()
      else updateNavigation()
    }
  }
  window.addEventListener('focus',checkReview)
  window.addEventListener('pageshow',checkReview)
  document.addEventListener('visibilitychange',()=>{ if (!document.hidden) checkReview() })

  function stats(now = Date.now()) {
    const total = mastery(items,records)
    const tasks = trainingTasks(items,records)
    const overview = practiceOverview(items,records,db.frequency,now,tasks)
    const rated = items.filter(q=>q.written && records[q.id]?.rating)
    const count = total.count + rated.length
    // 看板进度与能力训练题量一致：客观题按提交计，主观题按自评计。
    const planRows = syllabusPlan(cards,items,records,now,overview.rows,tasks)
    onProfile(planRows,{...total,count,size:items.length},{questions:items,records,tasks})
    get('count').textContent = count+' / '+items.length
    get('ratings').hidden = !rated.length
    get('ratings').textContent = '主观题自评　'+ratings.map(label=>
      label+' '+rated.filter(q=>records[q.id].rating===label).length+' 题').join('　')
    get('score').textContent = total.count ? metric(total) : '—'
    const p0 = independentStats(items,records)
    get('p0').innerHTML = p0.count ? `${p0.rate}% <small>(${p0.correct}/${p0.count})</small>` : '—'
    const phases = {independent:'独立首答', assisted:'提示后作答', repair:'即时订正', retest:'延迟复测', exposed:'看过解析或同题后作答', repeat:'答对后重复练习'}
    get('stages').innerHTML = Object.entries(phases).map(([key,label]) => {
      const rows = items.map(q => records[q.id]?.phases?.[key]).filter(Boolean)
      const sum = field => rows.reduce((n,row) => n+Number(row[field]),0)
      const attempts = sum('attempts')
      return attempts ? `<span>${label} <b>${sum('correct')}/${attempts}</b></span>` : ''
    }).join('') || '还没有提交记录。'
    const plan = items.filter(q => matches(q,'plan'))
    const due = plan.filter(q => matches(q,'due',now)).length
    const wrong = items.filter(q => matches(q,'wrong')).length
    get('plan').textContent = plan.length+' 题'
    get('wrong').textContent = wrong+' 题'
    get('plan').parentElement.disabled = !plan.length
    get('wrong').parentElement.disabled = !wrong
    get('due').nextElementSibling.hidden = !due
    get('due').textContent = due ? due+' 题已到期' : plan.length
      ? '下次复习时间 '+date(Math.min(...plan.map(q => records[q.id]?.due ?? q.releaseAt)))
      : '暂无待复习题目'
    scheduleReview(now)
    const all = Object.values(records)
    const counts = db.misconceptions.map(m => [m.name,all.reduce((sum,r)=>sum+(r.errorCounts?.[m.id]||0),0)])
    const causes = counts.filter(([,n])=>n).map(([label,n])=>label+' '+n+' 次')
    get('errors').textContent = '提示后提交 '+all.reduce((sum,r)=>sum+(r.hintedAttempts||0),0)+' 次'+
      (causes.length ? '　可能错因　'+causes.join('　') : '')
    const profile = Object.entries(groups).map(([id,g]) => ({ id, title:cardByCode.get(id).title,
      self:g.filter(q=>q.written && records[q.id]?.rating).length,
      score:planRows.find(x=>x.card.code===id)?.score, ...mastery(g,records) }))
      .filter(m => m.count || m.self || m.score!=null).sort((a,b) => (a.mean??Infinity)-(b.mean??Infinity))
    const topic = m => `<button data-pb="topic" data-id="${esc(m.id)}">
      <span>${esc(m.title)}</span>${m.self ? '<small>主观题已自评 '+m.self+' 题</small>' : ''}
      ${m.count ? '<small>客观题 '+m.count+' 题 · 首答均分 '+metric(m)+'</small>' : ''}
      ${m.count || m.score!=null ? `<b class="${m.score != null && m.score < 60 ? 'pb-weak' : ''}">掌握度 ${m.score == null ? '待测' : m.score+' 分'}</b>` : ''}
      ${m.count === 1 ? '<small>再练几题，看看是否掌握</small>' : ''}</button>`
    const expanded = get('profile').querySelector('details')?.open
    get('profile').innerHTML = profile.length ? topic(profile[0]) + (profile.length > 1
      ? `<details ${expanded ? 'open' : ''}><summary>查看其余 ${profile.length-1} 个考点</summary>${profile.slice(1).map(topic).join('')}</details>` : '')
      : '完成第一题后查看考点成绩'
  }
  function matches(q,mode,now) {
    const r = records[q.id]
    if (mode === 'pending') return pendingQuestion(q,r)
    if (mode === 'star') return stars.has(q.id)
    if (mode === 'trial') return q.trial
    if (mode === 'new') return q.written ? !r?.rating : !r?.first
    if (mode === 'wrong' && q.written) return r?.rating==='完全不会'
    if (mode === 'wrong') return (r?.lastRight ?? r?.result?.right ?? r?.first?.right) === false
    if (q.stage === 'retest' && !r?.first && q.releaseAt != null && ['due','plan'].includes(mode))
      return mode === 'plan' || !q.locked
    if (mode === 'plan') return r?.due != null
    if (mode === 'due') return r?.due != null && r.due <= now
    return true
  }
  function updateRows(now = Date.now()) {
    const query = get('search').value.trim().toLowerCase()
    rows = items.filter(q => (!get('module').value || q.syllabusId.startsWith(get('module').value+'-')) &&
      (!get('code').value || q.syllabusId === get('code').value) &&
      (!get('stage').value || q.stage === get('stage').value) &&
      (!get('difficulty').value || q.difficulty === get('difficulty').value) &&
      (!get('error').value || records[q.id]?.errorCounts?.[get('error').value]) &&
      (!get('type').value || type(q) === get('type').value || (q.written && get('type').value==='written')) && matches(q,get('state').value,now) &&
      (!query || [q.id,q.stem,q.syllabusId,q.syllabusTitle,cardByCode.get(q.syllabusId).title,...linked(q).map(t => t.title)].join(' ').toLowerCase().includes(query)))
  }
  function filter() {
    updateRows()
    select(rows.includes(selected) ? selected : rows.find(x=>!x.locked) || rows[0])
  }
  function select(q) {
    if (selected !== q) input = ''
    selected = q
    get('notice').textContent = ''
    renderList()
    draw()
  }
  function renderList() {
    get('found').textContent = rows.length+' 道题'
    root.querySelector('[data-pb="random"]').disabled = !rows.some(x=>!x.locked)
    get('list').innerHTML = rows.map(x => {
      const r = records[x.id]
      const mark = esc(r?.rating || '') || (r?.result ? r.result.right ? '✓' : '×' : r?.level ? 'P'+r.level : '')
      return `<button data-pb="select" data-id="${esc(x.id)}" aria-pressed="${selected === x}">
        <small>${short(x)} · ${stages[x.stage]} · ${esc(type(x))}　${stars.has(x.id)?'★ ':''}${mark}</small>
        <span>${esc(x.stem.slice(0,60))}</span></button>`
    }).join('')
    const active = get('list').querySelector('[aria-pressed=true]')
    if (active) {
      const list = get('list')
      if (active.offsetTop < list.scrollTop || active.offsetTop+active.offsetHeight > list.scrollTop+list.clientHeight)
        list.scrollTop = active.offsetTop - list.clientHeight/3
    }
  }
  function updateNavigation() {
    const nav = get('card').querySelector('.pb-nav')
    if (!nav) return
    const index = rows.indexOf(selected)
    nav.querySelector('[data-pb="prev"]').disabled = index <= 0
    nav.querySelector('[data-pb="next"]').disabled = index+1 >= rows.length
    nav.querySelector('small').textContent = index >= 0 ? (index+1)+' / '+rows.length
      : rows.length ? '本题已移出列表 · 还剩 '+rows.length+' 道题' : '当前列表已清空'
  }
  function pathBar(q) {
    if (q.repeatOf) return '<p>同任务复习，不计入独立首答。'+(q.locked ?
      (q.releaseAt==null ? '<button data-pb="jump" data-id="'+esc(q.repeatOf)+'">先完成 '+esc(q.repeatOf.slice(0,7))+'</button>' :
      '开放时间 '+date(q.releaseAt)+' <button data-pb="refresh">刷新</button>') : '')+'</p>'
    const p = paths.get(q.pathId)
    if (!p) return q.legacy ? '<small>已接触过这组题，保留为自由练习</small>' : ''
    const next = items.find(x=>x.id===q.nextId)
    const action = !next ? '本组已完成' : next.locked
      ? '复测开放时间　'+date(q.releaseAt)+' <button data-pb="refresh">刷新</button>'
      : next === q ? '请完成本阶段' :
        '<button data-pb="jump" data-id="'+esc(next.id)+'">去做'+stages[next.stage]+'</button>'
    return '<div class="pb-row pb-path"><strong>'+esc(p.name)+'</strong><small>初测 → 变式 → 24 小时后独立复测</small>'+action+'</div>'
  }
  function draw() {
    cancelReview?.()
    cancelReview = null
    const q = selected
    const testing = q && !q.locked && ['initial','retest'].includes(q.stage) && !records[q.id]?.result
    const study = root.querySelector('[aria-controls="pb-resources"]')
    // 翻看考纲卡时可能自动选中初测题，保留卡片导航，进入作答后再收起资料。
    const browsing = testing && !get('resources').hidden && get('syllabus').open
    study.disabled = !!testing && !browsing
    study.title = study.disabled ? '独立作答期间，提交后可查阅学习资料' : ''
    if (browsing) {
      get('card').innerHTML='<strong>'+short(q)+' · '+stages[q.stage]+'</strong> '+
        '<button data-pb="begin">收起资料并独立作答</button>'
      return
    }
    if (testing) setPanel(get('resources'),false)
    if (!q) {
      const card=cardByCode.get(get('code').value)
      get('card').textContent=card && !groups[card.code]
        ? card.title+' 暂无练习题，可在上方考纲卡复习与自查。'
        : '没有符合条件的题目，请调整筛选。'
      return
    }
    const r = records[q.id] || {level:0,hints:[]}
    if (q.locked) {
      get('card').innerHTML = '<strong>'+short(q)+' · '+stages[q.stage]+'未解锁</strong>'+pathBar(q)+
        '<p>题面在完成前序步骤并到期后显示。</p>'
      return
    }
    if (r.viewing) {
      get('card').innerHTML='<strong>'+short(q)+' · 仅查看解析</strong><h2>'+esc(q.stem)+'</h2>'+
        (r.choices || q.options).map(o=>'<p>'+esc(o.id+'　'+o.text)+'</p>').join('')+
        '<p class="pb-tip">'+esc(r.solution)+'</p><p>本次未计分，后续作答不计为独立首答。</p>'+
        '<button data-pb="retry">收起解析并练习</button>'
      return
    }
    const result = r.result
    const strategies = (result?.errorIds || []).map(id=>errors.get(id)).filter(Boolean)
      .map(m=>'<p>可能错因　'+esc(m.name)+' · '+esc(m.strategy)+'</p>').join('')
    const guided = q.stage === 'practice' || q.stage === 'variant'
    const answer = result?.input ?? input
    const pending=q.type==='判断推理' && !r.reason && !result
    const draft=drafts.get(q.id) || {text:'',verdict:''}
    const reasoning=pending ? `
      <div class="pb-row"><strong>1 / 2　先独立判断</strong>
        ${['是','否'].map(v=>'<button data-pb="verdict" data-id="'+v+'" aria-pressed="'+(v===draft.verdict)+'">'+v+'</button>').join('')}</div>
      <textarea id="pb-reason" rows="3" maxlength="300" aria-label="写出判断理由" placeholder="写一句依据，例如定义、计算或反例">${esc(draft.text)}</textarea>
      <small>提交后本轮判断将锁定。自写理由供对照，系统按判断和下一步所选理由计分。</small>` :
      r.reason ? '<p class="pb-caption">我的判断　'+esc(r.reason.verdict)+'　'+esc(r.reason.text)+'</p>'+
        (result?'':'<p>2 / 2　选择能支持正确结论的理由</p>') : ''
    const choices = (r.choices || q.options || []).map(o =>
      `<button class="pb-choice" data-pb="pick" data-id="${o.id}" aria-pressed="${answer.includes(o.id)}" ${result?'disabled':''}><b>${o.id}</b>${esc(o.text)}</button>`).join('')
    const tags = testing ? '独立作答，提交后可查看关联知识卡' : linked(q).map(t =>
      `<a href="#detail" data-open="${esc(t.id)}" aria-haspopup="dialog">#${esc(t.title)}</a>`
    ).join(' ')
    const info = result ? `<div class="pb-result ${result.right?'':'pb-wrong'}" role="status">
      <strong>${result.skipped?'已跳过':result.right?'回答正确':'回答有误'} · 本次 ${result.score} 分</strong>
      ${result.message?'<p>'+esc(result.message)+'</p>':''}
      ${strategies}
      ${r.level === 4 ? '' : '<p>解析　'+esc(r.solution)+'</p>'}</div>` : ''
    get('card').innerHTML = `
      <div class="pb-row"><strong>${short(q)}</strong><small>${stages[q.stage]} · ${q.written?'主观题':difficulties[q.difficulty]} · ${esc(type(q))} · ${q.origin==='adapted'?'考纲改编':'资料整理'}</small>
        <button data-pb="star">${stars.has(q.id)?'★ 已收藏':'☆ 收藏'}</button></div>
      <p class="pb-caption">${esc(q.module+' / '+q.syllabusId+' '+cardByCode.get(q.syllabusId).title)}</p>
      ${pathBar(q)}
      ${q.pendingReview?'<small>第四轮修订 · 待复审</small>':q.trialHold==='review'?'<small>暂未纳入优先试练</small>':''}
      ${q.previousSeen?'<small>已接触旧版题目，保留原记录。</small>':''}
      ${!q.written && !result && r.solutionSeenAt!=null && !r.first?'<small>已看过解析 · 本次不计入独立首答</small>':''}
      <h2>${esc(q.stem)}</h2>
      ${q.written ? writtenAnswer(q,references.get(q.id),r,drafts.get(q.id)) : `${reasoning}
      ${pending ? '' : choices || `<input id="pb-answer" maxlength="200" aria-label="填写答案" value="${esc(answer)}" placeholder="填写 ${q.blanks} 个非负整数，多空用逗号分隔" ${result?'disabled':''}>`}
      ${r.hints.map((h,i) => '<p class="pb-tip">P'+(i+1)+' · '+levels[i]+'　'+esc(h)+'</p>').join('')}
      ${info}
      <div class="pb-row pb-actions">
        ${result ? '<button data-pb="retry">重做</button>' :
          (pending?'<button data-pb="reason" class="pb-primary">锁定判断并查看理由</button>':'<button data-pb="submit" class="pb-primary">提交答案</button>')+
          (!pending && guided && r.level<4?'<button data-pb="hint">提示 P'+(r.level+1)+' · '+levels[r.level]+'</button>':'')+
          (q.pathId?'':'<button data-pb="view">只看解析</button><button data-pb="skip">跳过 · 计 0 分</button>')}
        <small>${r.first?'首答 '+r.first.score+' 分 · 重做不改分':'答对可得 '+(100-r.level*20)+' 分'}</small>
      </div>
      <p class="pb-caption">本考点客观题首答均分　${metric(mastery(groups[q.syllabusId],records))}</p>`}
      ${r.due?'<p class="pb-caption">安排复习 '+date(r.due)+'</p>':''}
      <div class="pb-knowledge-links" role="group" aria-label="关联知识卡">
        ${tags}
        ${testing ? '' : '<a href="#pb-syllabus" data-pb="study">查看考纲卡</a>'}
      </div>
      <div class="pb-row pb-nav"><button data-pb="prev">上一题</button>
        <small></small><button data-pb="next">下一题</button></div>`
    updateNavigation()
    if (q.written) {
      cancelReview = bindWritten(get('card'),references.get(q.id),drafts,reviewWritten,()=>save('view'))
      return
    }
    if (pending) get('reason').oninput=e=>{
      drafts.set(q.id,{...(drafts.get(q.id)||draft),text:e.target.value})
    }
    if (get('answer')) {
      get('answer').oninput = e => { input = e.target.value }
      get('answer').onkeydown = e => { if (e.key === 'Enter' && !e.isComposing && !result) save('submit') }
    }
  }
  async function save(action,rating) {
    if (busy) return
    busy = root.inert = true
    const id = selected.id
    try {
      const body = {revision:records[id]?.revision || 0,action}
      if (action==='rate') Object.assign(body,{rating,input:get('written').value})
      if (action === 'submit') body.input = input
      if (action==='reason') body.input=drafts.get(id)
      records[id] = await client.save(id,body)
      // 保留主观题草稿和输入焦点。查看失败时不展示参考答案。
      if (selected.written && action==='view') {
        get('notice').textContent=''
        return true
      }
      if (['reason','view','skip','retry','rate'].includes(action)) drafts.delete(id)
      if ((selected.pathId && action === 'submit') || selected.sameTaskId) await refresh()
      if (action === 'retry') input = ''
      const now = Date.now()
      stats(now)
      // 列表应用最新筛选，左侧仍保留本题的反馈和解析。
      updateRows(now)
      select(selected)
    } catch (e) {
      get('notice').textContent = e.message || '保存失败，请重试'
    } finally { busy = root.inert = false }
  }
  async function refresh() {
    const data = await client.load()
    records = data.records
    const changes = new Map(data.items.map(x=>[x.id,x]))
    for (const q of items) Object.assign(q,changes.get(q.id))
  }
  root.onclick = async e => {
    const button = e.target.closest('[data-pb]')
    if (!button || busy) return
    const {pb,id} = button.dataset
    if (['symbol','review','solution'].includes(pb)) return
    if (pb === 'rate') return save('rate',id)
    if (pb === 'redo-written') {
      drafts.set(selected.id,{text:''})
      draw()
      get('written').focus()
      return
    }
    if (pb === 'study') {
      e.preventDefault()
      return openCard(selected.knowledgeId)
    }
    if (pb === 'jump') return showTarget(id)
    if (pb === 'refresh') {
      busy = root.inert = true
      try { await refresh(); stats(); filter() }
      catch { get('notice').textContent = '刷新失败，请重试' }
      finally { busy = root.inert = false }
      return
    }
    if (pb === 'reload') return open()
    if (pb === 'begin') {
      setPanel(get('resources'),false)
      return draw()
    }
    if (pb === 'toggle') {
      const panel = root.querySelector('#'+button.getAttribute('aria-controls'))
      setPanel(panel,panel.hidden)
      if (panel===get('resources') && panel.hidden && get('card').querySelector('[data-pb="begin"]')) draw()
      return
    }
    if (pb === 'reset' || pb === 'topic' || pb === 'filter') {
      setPanel(get('resources'),false)
      get('syllabus').open = false
      resetFilters()
      if (pb === 'filter') get('state').value = id
      if (pb === 'topic') {
        get('code').value = id
        openCard(cardByCode.get(id).id,false)
      }
      filter()
      if (pb !== 'reset') get('state').scrollIntoView({block:'nearest'})
    } else if (pb === 'select') select(rows.find(x => x.id === id))
    else if (!selected) return
    else if (pb === 'random') {
      const available = rows.filter(q=>!q.locked)
      if (available.length) select(available[Math.floor(Math.random()*available.length)])
    }
    else if (pb === 'prev' || pb === 'next') select(rows[rows.indexOf(selected)+(pb==='prev'?-1:1)])
    else if (pb === 'star') {
      if (stars.has(selected.id)) stars.delete(selected.id)
      else stars.add(selected.id)
      filter()
      try { localStorage.setItem(key,JSON.stringify([...stars])) }
      catch { get('notice').textContent = '收藏仅保留至本次关闭' }
    } else if (pb==='verdict') {
      const draft=drafts.get(selected.id)||{text:''}
      draft.verdict=id
      drafts.set(selected.id,draft)
      for(const b of root.querySelectorAll('[data-pb=verdict]')) b.setAttribute('aria-pressed',String(b.dataset.id===id))
    } else if (pb === 'pick') {
      input = selected.type === '多选' ? (input.includes(id)?input.replace(id,''):input+id) : id
      for (const b of root.querySelectorAll('.pb-choice')) b.setAttribute('aria-pressed',String(input.includes(b.dataset.id)))
    } else save(pb)
  }
  function showTarget(target,fromBoard=false,code,stage) {
    if (stage==='initial' && !db.trialOnly) {
      resetFilters()
      setPanel(get('resources'),false)
      get('stage').value=stage
      selected=undefined
    }
    const q = items.find(x => x.id === target)
    const card = code ? [...db.courseById.values()].find(item => item.code === code)
      : db.courseById.get(q?.knowledgeId ?? target)
    if (card) {
      resetFilters()
      get('code').value=card.code
      if (fromBoard && groups[card.code]?.some(t=>pendingQuestion(t,records[t.id]))) get('state').value='pending'
      get('syllabus').open=false
      if (q) setPanel(get('resources'),false)
      openCard(card.id,!q)
      selected=q
      input=''
    }
    stats()
    filter()
  }
  async function open(target, code, stage) {
    if (busy) return
    if (items) {
      if (items.some(q => q.locked && q.releaseAt != null && q.releaseAt <= Date.now())) {
        try { await refresh() } catch { get('notice').textContent = '刷新失败，请重试';return }
      }
      showTarget(target,true,code,stage)
      return
    }
    busy = true
    root.textContent = '正在加载题库…'
    try {
      const data = await client.load()
      records = data.records
      items = data.items.sort((a,b) => a.syllabusId.localeCompare(b.syllabusId)||a.id.localeCompare(b.id))
      groups = Object.groupBy(items,q => q.syllabusId)
      setup()
      showTarget(target,true,code,stage)
    } catch {
      items = null
      root.innerHTML = '<p role="alert">题库或进度读取失败，请检查后重试。 <button data-pb="reload">重新加载</button></p>'
    } finally { busy = false }
  }
  return { open }
}
