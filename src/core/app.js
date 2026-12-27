import { createCatalog, createOverviewCatalog } from '#app/content/catalog'
import { loadSaved, persist, loadRecite, persistRecite } from '#app/core/storage'
import { createBoard } from '#app/core/board'
import { mountPractice } from '#app/components/practice'
import { pendingPanel } from '#app/components/recommendations'
import { chapterProgress, chapterProgressGuide, chapterCount, guidePage as guideView } from '#app/components/profile'
import { createRecite } from '#app/core/recite'
import { answer } from '#app/ai/answer'
import { icon } from '#app/components/icons'
import { showDialog } from '#app/components/dialog'
import { get, render, paintNav, paintGrid, paintPair, paintSaved, paintStudy, clock, notify } from '#app/components/dashboard'
import { renderRecite, bindReciteGestures, bindReciteDetails } from '#app/components/recite'
import { createKeyStore } from '#app/ai/keystore'
import { createSkillEngine } from '#app/ai/skills'
import { createAgent } from '#app/ai/agent'
import { createLightExplainer } from '#app/ai/light'
import { buildTopicContext } from '#app/ai/topic-context'
import { createAiController } from '#app/core/ai-controller'
import { createAccountController } from '#app/core/account-controller'
import { createExamController } from '#app/core/exam-controller'
import { createAssistantController } from '#app/core/assistant-controller'
import { createSubjectController } from '#app/core/subject-controller'
import { createSubjectModel } from '#app/core/subjects'
import { DEFAULT_SKILL_CDN, DEFAULT_SKILL_TTL_MS } from '#app/ai/config'

function embeddedJson(id) {
  const node = document.getElementById(id)
  if (!node) return null
  try {
    return JSON.parse(node.textContent)
  } catch {
    return null
  }
}

export function mount(data, services = {}) {
  const basic = createCatalog(data)
  const db = createOverviewCatalog(basic)
  const board = createBoard(db,loadSaved(db))
  const recite = createRecite(basic,loadRecite())
  const { state } = board
  const dialog = get('detail')
  const reciteDialog = get('recite-dialog')
  const reciteInside = get('recite-inside')
  const ask = (id,q) => answer(db,id,q)

  const practiceData = embeddedJson('practice-data')
  // 章节沿用能力训练使用的考纲章节，题库没有题目的章节也保留（显示 0 题）。
  const coachChapters = [...new Map(db.syllabusCards.map(t => [t.code.slice(0,2),t.section])).entries()]
    .sort((a,b) => a[0].localeCompare(b[0]))
    .map(([code,title]) => ({ code, title }))
  const guideDialog = get('guide-dialog')
  let guidePageIndex = 0
  let plan
  let progressData = { questions:practiceData ?? [], records:{}, chapters:coachChapters }
  let expanded = false
  let progressExpanded = false
  function paintGuide(page = guidePageIndex) {
    const view = guideView(db,progressData,page)
    guidePageIndex = view.page
    get('guide-list').innerHTML = view.html || '<p class="guide-empty">暂无考点</p>'
    get('guide-page').textContent = '第 ' + (view.page + 1) + ' / ' + view.pages + ' 页 · 共 ' + view.total + ' 个考点'
    get('guide-prev').disabled = view.page === 0
    get('guide-next').disabled = view.page >= view.pages - 1
  }
  function paintPending() {
    const panel = get('recommend')
    const profilePanel = get('profile')
    const progressHeight = profilePanel.querySelector('.profile-chart')?.getBoundingClientRect().height
    const chapters = chapterCount(progressData)
    profilePanel.innerHTML = chapterProgress(progressData,progressExpanded ? chapters : 3)
    profilePanel.classList.toggle('expanded',progressExpanded)
    if (progressExpanded && progressHeight !== undefined) {
      profilePanel.querySelector('.profile-chart').style.height = progressHeight + 'px'
    }
    const progressToggle = get('profile-toggle')
    progressToggle.hidden = !chapters
    progressToggle.textContent = progressExpanded ? '收起' : '查看全部 ' + chapters + ' 章'
    progressToggle.setAttribute('aria-expanded',progressExpanded)
    get('progress-guide').innerHTML = chapterProgressGuide(db,progressData)
    if (guideDialog.open) paintGuide()
    const listHeight = panel.querySelector('.recommend-list')?.getBoundingClientRect().height
    const topics = db.syllabusCards
    panel.innerHTML = pendingPanel(topics,plan,expanded ? topics.length : undefined,db.byId)
    panel.classList.toggle('expanded',expanded)
    if (expanded && listHeight !== undefined) {
      panel.querySelector('.recommend-list').style.height = listHeight + 'px'
    }
    const toggle = get('recommend-toggle')
    toggle.textContent = expanded ? '收起' : '查看全部 ' + topics.length + ' 项'
    toggle.setAttribute('aria-expanded',expanded)
  }
  get('recommend-toggle').onclick = () => {
    expanded = !expanded
    paintPending()
  }
  get('profile-toggle').onclick = () => {
    progressExpanded = !progressExpanded
    paintPending()
  }
  get('guide-all').onclick = () => {
    guidePageIndex = 0
    paintGuide()
    guideDialog.showModal()
  }
  get('guide-prev').onclick = () => paintGuide(guidePageIndex - 1)
  get('guide-next').onclick = () => paintGuide(guidePageIndex + 1)
  const practice = mountPractice(get('practice'),practiceData,db,(next,total,detail) => {
    plan = next
    if (detail) progressData = { ...detail, chapters:coachChapters }
    const count = get('coach-count')
    count.hidden = !total.count
    count.textContent = total.count+'/'+total.size
    if (!get('dashboard').hidden) paintPending()
  }, request => lightExplainer.reviewWritten(request))
  for (const el of document.querySelectorAll('[data-icon]')) {
    el.innerHTML = icon(el.dataset.icon,20)
  }

  const fetchImpl = services.fetch || ((...args) => fetch(...args))
  const aiConfig = embeddedJson('ai-config') || {}
  const localProxy = aiConfig.localProxy === true
  const skillsBaseline = embeddedJson('skills-baseline')
  const keyStore = services.keyStore || createKeyStore({ fetchImpl, localProxy })
  const skillEngine = services.skillEngine || createSkillEngine({
    cdnUrl: aiConfig.skillCdn || DEFAULT_SKILL_CDN,
    fallback: skillsBaseline,
    ttlMs: Number.isFinite(aiConfig.skillTtlMs) ? aiConfig.skillTtlMs : DEFAULT_SKILL_TTL_MS,
    fetchImpl
  })
  const agent = services.agent || createAgent({ keyStore, skillEngine, fetchImpl, localProxy })
  const lightExplainer = services.lightExplainer || createLightExplainer({ keyStore, fetchImpl, localProxy })
  const lightAsk = async ({ topicId, question, signal, onStart, onText }) => {
    const context = buildTopicContext(db, topicId)
    if (!context) return null
    return lightExplainer.explain({ question, context, signal, onStart, onText })
  }
  const account = createAccountController({ notify })
  const subjectModel = createSubjectModel(embeddedJson('subjects'))
  createSubjectController({ model:subjectModel, notify })
  const aiController = createAiController({
    keyStore,
    skillEngine,
    agent,
    buildTopicContext: id => buildTopicContext(db, id),
    notify,
    onAccountAction: action => account.handle(action)
  })
  const localExamBank = localProxy
    ? []
    : [...(Array.isArray(practiceData) ? practiceData : []),
       ...(Array.isArray(db.references) ? db.references : [])]
  const loadExamSources = localProxy
    ? async record => {
        const response = await fetchImpl('/api/exam-sources?seed=' + encodeURIComponent(record.name))
        const value = await response.json()
        if (!response.ok) throw new Error(value?.error || '题库原题读取失败')
        return Array.isArray(value?.sources) ? value.sources : []
      }
    : null
  createExamController({
    agent,
    keyStore,
    openKeys: () => aiController.openKeys(),
    notify,
    questionBank: localExamBank,
    loadSources: loadExamSources
  })

  let chapterScroll = 0
  function saveRecite() {
    if (!persistRecite(recite.snapshot())) notify('背诵进度仅保留至本次关闭')
  }
  function closeReportMenu(suppress = false) {
    if (recite.state.showReport) recite.closeReport()
    const help = reciteInside.querySelector('.recite-help-wrap')
    if (!help) return
    help.classList.remove('open')
    if (suppress && help.matches(':hover')) help.classList.add('suppressed')
    help.querySelector('[data-recite-report]')?.setAttribute('aria-expanded','false')
  }
  function paintRecite() {
    if (!reciteDialog.open) return
    reciteInside.innerHTML = renderRecite(basic,board,recite)
    bindReciteDetails(reciteInside, basic, recite.currentId())
    const help = reciteInside.querySelector('.recite-help-wrap')
    if (help) {
      const closeMenu = () => {
        closeReportMenu()
        help.classList.remove('suppressed')
      }
      help.addEventListener('mouseleave', closeMenu)
      help.addEventListener('focusout', e => {
        if (!help.contains(e.relatedTarget)) closeMenu()
      })
      help.addEventListener('mouseenter', () => {
        help.querySelector('[data-recite-report]')?.setAttribute('aria-expanded','true')
      })
    }
    bindReciteGestures(reciteInside, level => {
      try { recite.rate(level) } catch (err) { notify(err.message || '请先查看知识点'); return }
      saveRecite()
      paintRecite()
    })
  }
  function openRecite() {
    dialog.close()
    reciteDialog.showModal()
    document.body.classList.add('reciting')
    paintRecite()
  }
  reciteDialog.addEventListener('close', () => document.body.classList.remove('reciting'))

  function select(mode, chapter, pair) {
    board.select(mode,chapter,pair)
    render(db,state)
  }

  // 使用片段地址，让本机服务和单文件离线包共用浏览器历史。
  const training = get('coach')
  const entry = get('nav').querySelector('[data-coach="open"]')
  const back = get('coach-return')
  let boardScroll = 0
  history.scrollRestoration = 'manual'
  function syncPage() {
    const active = location.hash === '#training'
    if (active === !training.hidden) return
    if (active) boardScroll = window.scrollY
    get('dashboard').hidden = active
    training.hidden = !active
    document.title = active ? '能力训练 · 会了么' : '会了么'
    paintNav(active ? 'coach' : state.mode)
    if (active) {
      back.lastElementChild.textContent = {board:'返回看板',pairs:'返回易混辨析',saved:'返回我的收藏'}[state.mode]
      practice.open(history.state?.questionId,history.state?.code,history.state?.stage)
    } else paintPending()
    window.scrollTo(0,active ? 0 : boardScroll)
    const focus = active ? get('coach-title') : entry
    focus.focus({preventScroll:true})
  }
  function leaveCoach() {
    if (history.state?.fromBoard) history.back()
    else {
      history.replaceState(null,'',location.href.split('#')[0])
      syncPage()
    }
  }
  back.onclick = leaveCoach
  window.addEventListener('popstate',syncPage)
  window.addEventListener('hashchange',syncPage)

  document.addEventListener('click', e => {
    if (e.target === dialog) {
      const { left,right,top,bottom } = dialog.getBoundingClientRect()
      if (e.clientX < left || e.clientX > right || e.clientY < top || e.clientY > bottom) dialog.close()
      return
    }
    if (e.target === reciteDialog) {
      closeReportMenu(true)
      const { left,right,top,bottom } = reciteDialog.getBoundingClientRect()
      if (e.clientX < left || e.clientX > right || e.clientY < top || e.clientY < bottom) reciteDialog.close()
      return
    }
    if (e.target === guideDialog) {
      const { left,right,top,bottom } = guideDialog.getBoundingClientRect()
      if (e.clientX < left || e.clientX > right || e.clientY < top || e.clientY > bottom) guideDialog.close()
      return
    }
    if (reciteDialog.open && !e.target.closest('.recite-help-wrap')) {
      closeReportMenu(true)
    }
    const button = e.target.closest('button, #practice a[data-open]')
    if (!button) return
    if (button.matches('a[data-open]')) e.preventDefault()
    const d = button.dataset
    if (d.coach === 'open' || d.openCoach) {
      if (training.hidden) {
        if (dialog.open) dialog.close()
        history.pushState({fromBoard:true,questionId:d.value,stage:d.stage},'','#training')
        syncPage()
      }
    } else if (d.coach === 'topic') {
      if (guideDialog.open) guideDialog.close()
      if (training.hidden) {
        history.pushState({fromBoard:true,code:d.code},'','#training')
        syncPage()
      } else {
        practice.open(null,d.code)
      }
    } else if (d.mode === 'recite') {
      // 背诵是覆盖当前页面的弹窗，不能作为看板模式传入 select。
      openRecite()
    } else if (d.mode && !training.hidden) {
      if (d.mode !== state.mode) {
        select(d.mode)
        boardScroll = 0
      }
      leaveCoach()
    } else if (d.save) {
      board.toggleSaved(d.save)
      if (!persist(state.saved)) notify('收藏仅保留至本次关闭')
      paintSaved(db,state,d.save)
      if (state.mode === 'saved') render(db,state)
    } else if (d.open || d.ai) {
      showDialog(db, state.saved, { id: d.open || d.ai, year:d.year, ai:!!d.ai }, ask, lightAsk)
    } else if ('reciteReveal' in d) {
      recite.reveal()
      paintRecite()
    } else if ('recitePrev' in d) {
      recite.prev()
      saveRecite()
      paintRecite()
    } else if ('reciteNextView' in d) {
      recite.nextView()
      saveRecite()
      paintRecite()
    } else if ('reciteReport' in d) {
      const help = button.closest('.recite-help-wrap')
      const hoverVisible = !!help && help.matches(':hover') && !help.classList.contains('suppressed')
      if (recite.state.showReport || hoverVisible) {
        if (recite.state.showReport) recite.closeReport()
        help?.classList.remove('open')
        help?.classList.add('suppressed')
        button.setAttribute('aria-expanded','false')
      } else {
        if (!recite.state.showReport) recite.toggleReport()
        help?.classList.remove('suppressed')
        help?.classList.add('open')
        button.setAttribute('aria-expanded','true')
      }
    } else if ('reciteAgain' in d) {
      if (!recite.startExtraRound()) return
      saveRecite()
      paintRecite()
    } else if ('reciteClose' in d) {
      reciteDialog.close()
    } else if (d.rate) {
      if (Number(reciteInside.dataset.rateLock || 0) > Date.now()) return
      if (d.rate === 'master' && button.hidden) return
      if (!recite.state.revealed) return
      try { recite.rate(d.rate) } catch (err) { notify(err.message || '请先查看知识点'); return }
      saveRecite()
      paintRecite()
    } else if (d.mode) select(d.mode)
    else if ('ch' in d) select(state.mode,d.ch || null)
    else if (d.summary) {
      const fromSaved = state.mode === 'saved'
      chapterScroll = fromSaved ? 0 : window.scrollY
      board.setSummary(d.summary)
      if (fromSaved) render(db,state)
      else paintStudy(db,state)
      window.scrollTo(0,0)
      get('back-to-chapter').focus({preventScroll:true})
    } else if ('back' in d) {
      const id = state.summary
      board.setSummary(null)
      paintStudy(db,state)
      window.scrollTo(0,chapterScroll)
      get('study').querySelector('[data-summary="'+id+'"]').focus({preventScroll:true})
    } else if (d.pair) {
      dialog.close()
      select('pairs',db.links.get(d.pair).chapter,d.pair)
      window.scrollTo(0,0)
    }
  })

  get('all-topics').onclick = () => { board.toggleAll(); paintGrid(db,state) }
  get('shuffle').onclick = () => { board.rotate(true); paintGrid(db,state) }
  get('cycle').onclick = () => { board.nextPair(); paintPair(db,state) }
  get('full').onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch {
      notify('当前窗口不支持全屏，请用浏览器的全屏菜单')
    }
  }
  render(db,state)
  syncPage()
  if (training.hidden) {
    paintPending()
    practice.open()
  }
  const nav = get('nav')
  createAssistantController({
    agent,
    keyStore,
    openKeys: () => aiController.openKeys(),
    notify,
    getContext: () => ({
      page: location.hash === '#training' ? '能力训练' : '知识看板',
      mode: state.mode === 'pairs' ? '易混辨析' : state.mode === 'saved' ? '我的收藏' : '知识看板'
    }),
    actions: {
      board: () => nav.querySelector('[data-mode="board"]')?.click(),
      pairs: () => nav.querySelector('[data-mode="pairs"]')?.click(),
      training: () => entry?.click(),
      recite: () => nav.querySelector('[data-mode="recite"]')?.click(),
      exam: () => document.querySelector('[data-exam="open"]')?.click(),
      guide: () => get('guide-all')?.click(),
      saved: () => document.querySelector('#user-menu [data-mode="saved"]')?.click(),
      profile: () => {
        if (!training.hidden) nav.querySelector('[data-mode="board"]')?.click()
        const toggle = get('profile-toggle')
        if (toggle?.getAttribute('aria-expanded') === 'false') toggle.click()
        get('profile')?.closest?.('.panel')?.scrollIntoView?.({ block:'center', behavior:'smooth' })
      }
    }
  })
  window.setInterval(clock,1000)
}
