import { escapeHtml as esc } from '#app/components/html'
import { icon } from '#app/components/icons'

const stages = { initial:'初测', variant:'变式', retest:'复测' }
const hints = ['条件提醒','方法','关键步骤','完整解析']
const labels = {correct:'回答正确',wrong:'回答错误',skip:'不会',invalid:'无法判分'}
const date = time => esc(new Date(time).toLocaleString('zh-CN'))

function questionMenu(state, completed) {
  const groups = Object.entries(stages).map(([stage,label]) => {
    const group = state.questions.filter(item => item.stage === stage)
    if (!group.length && state.sample) return ''
    const buttons = group.map(item => {
      const result = state.profile?.rows?.find(r => r.topicId === item.topicId)?.[stage]
      const mark = result?.optionId === 'skip' ? ' ?' :
        result?.correct === true ? ' ✓' : result?.correct === false ? ' ×' : ''
      return '<button data-coach="question" data-value="'+esc(item.id)+'" aria-pressed="'+(item.id === state.question?.id)+'">' +
        esc(item.title)+mark+'</button>'
    })
    let note = ''
    if (stage === 'initial' && state.profile?.allCorrect) note = '本次初测均答对'
    if (stage === 'variant' && !group.length) note = '完成全部初测后开放，可逐级查看提示。'
    if (stage === 'retest' && state.pending.length) {
      note = '下次开放 '+date(Math.min(...state.pending.map(item => item.due)))
    } else if (stage === 'retest' && !group.length) note = '各考点完成变式 24 小时后开放。'
    return '<section class="coach-stage"><h3>'+label+'<small>'+
      (group.length ? '已提交 '+group.filter(item => item.submitted).length : '未开放')+'</small></h3>'+
      (buttons.length ? '<div>'+buttons.join('')+'</div>' : '')+
      (note ? '<p>'+note+'</p>' : '')+'</section>'
  }).join('')
  return '<section class="coach-progress"><h2>训练进度<span>'+completed+' / '+state.total+'</span></h2>'+
    '<progress aria-label="已提交题数" value="'+completed+'" max="'+state.total+'"></progress>'+groups+
    '<p class="coach-storage">'+(state.offline ? '进度仅保存在当前浏览器（离线）' : '进度仅保存在本机 SQLite')+'</p></section>'
}

function scoreNote(row, stage) {
  const result = row?.[stage]
  if (result?.score == null) return ''
  const note = ['本题 '+result.score+' 分', '训练得分 '+Number(row.score.toFixed(1))+' 分']
  if (result.maxHint) note.push('使用 P'+result.maxHint)
  if (row.retest?.submittedAt != null) note.push(row.retest.correct ? '复测通过' : '待加强')
  const due = row.due != null && row.retest?.submittedAt == null
    ? '<br>复测开放时间 '+date(row.due) : ''
  return '<p class="coach-score">'+esc(note.join(' · '))+due+'</p>'
}

function pager(state, q) {
  const list = state.questions
  const index = list.findIndex(item => item.id === q?.id)
  if (index < 0) return ''
  const prev = index > 0
    ? '<button data-coach="question" class="coach-prev" data-value="'+esc(list[index-1].id)+'">'+icon('back')+'上一题</button>'
    : ''
  const next = index < list.length - 1
    ? '<button data-coach="question" class="coach-next" data-value="'+esc(list[index+1].id)+'">下一题'+icon('back')+'</button>'
    : ''
  const position = '<span class="coach-pager-pos">第 '+(index+1)+' / '+list.length+' 题</span>'
  return prev || next ? '<div class="coach-actions coach-pager">'+prev+position+next+'</div>' : ''
}

function actions(state, q) {
  if (!q.submitted) {
    const hint = q.canHint ? '<button data-coach="hint">'+icon('logic')+'P'+(q.maxHint+1)+' · '+hints[q.maxHint]+'</button>' : ''
    return (q.hint ? '<p class="coach-hint" role="status" tabindex="-1">P'+q.maxHint+' · '+esc(q.hint)+'</p>' : '')+
      '<div class="coach-actions">'+hint+'<button data-coach="submit"'+(q.selected ? '' : ' disabled')+'>提交答案</button></div>'
  }
  const row = state.profile?.rows?.find(r => r.topicId === q.topicId)
  return '<div class="coach-review" tabindex="-1"><h3 class="coach-result">'+(labels[q.result?.status] ?? '已提交')+
    '<small>'+date(q.submittedAt)+'</small></h3>'+scoreNote(row,q.stage)+
    (q.result?.feedback ? '<p class="coach-feedback"></p>' : '')+'<p class="coach-solution"></p>'+
    pager(state,q)+'</div>'
}

function exercise(state, q) {
  if (!q) return ''
  const choices = [...q.options,{id:'skip',text:'不会'}].map(o =>
    '<button data-coach="choose" data-value="'+esc(o.id)+'" aria-pressed="'+(q.selected === o.id)+'"' +
    (q.submitted ? ' disabled' : '')+'><span>'+(o.id === 'skip' ? '?' : esc(o.id))+'</span>'+esc(o.text)+'</button>')
  return '<section class="coach-exercise"><div class="coach-meta"><strong>'+stages[q.stage]+'</strong>'+esc(q.title)+
    '<small>自编练习 · 单选</small></div>'+
    '<h2 tabindex="-1">关系 R 是否满足'+esc(q.title)+'？</h2>'+
    '<p class="coach-relation">R = '+esc(q.relation)+'</p>'+choices.join('')+actions(state,q)+'</section>'
}

export function paintCoach(state) {
  const root = document.getElementById('coach-body')
  const focused = document.activeElement
  // 保存期间会重新渲染两次。仅在用户仍停留在答题区时恢复焦点。
  const action = focused === document.body ? root.dataset.pendingFocus : focused?.dataset.coach
  if (state.busy && root.contains(focused) && action) root.dataset.pendingFocus = action
  else delete root.dataset.pendingFocus
  const q = state.question
  const count = document.getElementById('coach-count')
  const completed = state.questions.filter(item => item.submitted).length
  count.hidden = completed === 0
  count.textContent = completed+'/'+state.total
  root.innerHTML = '<fieldset data-result="'+esc(q?.result?.status ?? '')+'" '+(state.busy || state.error ? 'disabled' : '')+'>'+
    exercise(state,q)+questionMenu(state,completed)+'</fieldset>'+
    (state.busy ? '<p role="status">正在处理进度…</p>' : '')+
    (state.error ? '<p role="alert">'+esc(state.error)+' <button data-coach="retry">重试</button></p>' : '')
  if (q?.submitted) {
    root.querySelector('.coach-solution').textContent = q.solution
    if (q.result?.feedback) root.querySelector('.coach-feedback').textContent = q.result.feedback
  }
  if (state.busy || root.closest('[hidden]')) return
  if (state.error) {
    root.querySelector('[data-coach="retry"]').focus()
  } else if (action === 'question') {
    root.querySelector('.coach-exercise h2')?.focus({preventScroll:true})
    window.scrollTo(0,0)
  } else if (action === 'choose') {
    root.querySelector('[data-coach="choose"][aria-pressed="true"]')?.focus({preventScroll:true})
  } else if (['submit','hint','retry'].includes(action)) {
    const focus = root.querySelector('.coach-review, .coach-hint') ?? root.querySelector('[data-coach="choose"]')
    focus?.focus({preventScroll:true})
    focus?.scrollIntoView({block:'nearest'})
  }
}
