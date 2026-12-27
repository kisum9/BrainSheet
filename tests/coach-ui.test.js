import test from 'node:test'
import assert from 'node:assert/strict'
import { createCatalog } from '#app/content/catalog'
import { chapterProgress, chapterProgressGuide, chapterCount, guideTopics, guidePage } from '#app/components/profile'
import { loadData, read } from '../scripts/data.mjs'

const db = createCatalog(loadData())
const questions = JSON.parse(read('data/practice.json'))
const path = id => questions.filter(q => q.pathId === id)
const stage = (id,name) => path(id).find(q => q.stage === name)
const attempt = (right,extra = {}) => ({
  first:{ submittedAt:1000, right, level:0, score:right ? 100 : 0 },
  lastSubmittedAt:1000, due:extra.due ?? null, result:{ right }, ...extra
})

const initial = (right = true,extra) => ({ [stage('path-QB00021','initial').id]:attempt(right,extra) })
const chapters = [...new Map(db.syllabusCards.map(t => [t.code.slice(0,2),t.section])).entries()]
  .sort((a,b) => a[0].localeCompare(b[0]))
  .map(([code,title]) => ({ code, title }))
const progress = records => ({ questions, records, chapters })

test('章节与总量都按题库展示，未测试均为灰色', () => {
  assert.equal(chapterCount(progress({})),10)
  const html = chapterProgress(progress({}),chapterCount(progress({})))
  assert.equal((html.match(/class="profile-topic"/g) ?? []).length,10)
  assert.equal((html.match(/data-status="untested"/g) ?? []).length,10)
  assert.match(html,/已完成 0 题/)
  assert.match(html,/共 598 题/)
  for (const title of ['命题逻辑','集合与关系','图论','树、平面图','代数结构','排列与组合','母函数','容斥原理','Polya 定理']) {
    assert.match(html,new RegExp(title))
  }
  assert.match(html,/data-chapter="polya"[\s\S]*?<b>0<\/b><span>\/ 0/)
  assert.match(html,/data-chapter="relations"[\s\S]*?<b>0<\/b><span>\/ 110/)
  assert.match(html,/data-chapter="graph-basics"[\s\S]*?<b>0<\/b><span>\/ 41/)
})

test('完成一道初测题计一题，正确的初测显示待巩固', () => {
  const html = chapterProgress(progress(initial()))
  assert.match(html,/已完成 1 题/)
  assert.match(html,/data-chapter="relations" data-status="consolidate"/)
  assert.match(html,/aria-label="集合与关系学习进度，待巩固"/)
  assert.match(html,/aria-valuenow="0.9"/)
  assert.match(html,/data-chapter="relations"[\s\S]*?<b>1<\/b><span>\/ 110/)
})

test('路径的三道题分别计入完成量', () => {
  const records = {
    ...initial(),
    [stage('path-QB00021','variant').id]:attempt(true),
    [stage('path-QB00021','retest').id]:attempt(true)
  }
  assert.match(chapterProgress(progress(records)),/已完成 3 题/)
})

test('存在未解决错误显示红色，独立复测正确显示绿色', () => {
  assert.match(chapterProgress(progress(initial(false,{ due:2000 }))),
    /data-chapter="relations" data-status="weak"/)
  const passed = {
    ...initial(),
    [stage('path-QB00021','retest').id]:attempt(true,{
      lastSubmittedAt:3000, phases:{ retest:{ attempts:1, correct:1, level:0, submittedAt:3000 } }
    })
  }
  const html = chapterProgress(progress(passed))
  assert.match(html,/data-chapter="relations" data-status="passed"/)
  assert.match(html,/aria-label="集合与关系学习进度，独立通过"/)
})

test('章节列表默认三项，需要时可渲染全部章节', () => {
  const data = progress({})
  assert.equal((chapterProgress(data).match(/class="profile-topic"/g) ?? []).length,3)
  assert.equal((chapterProgress(data,chapterCount(data)).match(/class="profile-topic"/g) ?? []).length,10)
})

test('章节随能力训练章节变化，题库没有题目的章节显示 0 题', () => {
  const sample = questions.filter(q => q.module === '命题逻辑' || q.module === '集合与关系')
  const two = chapters.filter(c => c.code === '01' || c.code === '03')
  const data = { questions:sample, records:{}, chapters:two }
  assert.equal(chapterCount(data),2)
  const html = chapterProgress(data,9)
  assert.equal((html.match(/class="profile-topic"/g) ?? []).length,2)
  assert.match(html,/共 242 题/)
  assert.doesNotMatch(html,/图论/)
})

test('学习情况默认展示八个考点，状态来自训练记录', () => {
  const html = chapterProgressGuide(db,progress({}))
  assert.equal((html.match(/class="status-guide-row"/g) ?? []).length,8)
  assert.equal(guideTopics(db,progress({})).length,51)
  assert.match(html,/<span>类型<\/span><span>状态<\/span><span>学习么<\/span>/)
  assert.doesNotMatch(html,/颜色|灰色|绿色|黄色|红色/)
  assert.match(html,/data-coach="topic" data-code="01-01">去学习<\/button>/)
  assert.doesNotMatch(html,/判定条件|独立复测正确|无有效作答记录/)
  const q = stage('path-QB00021','initial')
  const topic = db.courseById.get(q.knowledgeId)
  const rows = chapterProgressGuide(db,progress({ [q.id]:attempt(true) }))
    .split('<div class="status-guide-row">').slice(1)
  assert.ok(rows[0].includes(topic.title))
  assert.ok(rows[0].includes('status-dot consolidate'))
})

test('全部考点弹窗每页十个，页码越界收敛到最后一页', () => {
  const data = progress({})
  const first = guidePage(db,data,0)
  assert.equal(first.total,51)
  assert.equal(first.pages,6)
  assert.equal((first.html.match(/class="status-guide-row"/g) ?? []).length,10)
  assert.equal((guidePage(db,data,5).html.match(/class="status-guide-row"/g) ?? []).length,1)
  assert.equal(guidePage(db,data,9).page,5)
})

test('判定条件移入标题旁的悬浮提示', () => {
  const shell = read('src/components/shell.html')
  assert.match(shell,/<button id="guide-hint"[^>]*aria-describedby="guide-tip">!<\/button>/)
  assert.match(shell,/<button id="guide-all">查看所有考点<\/button>/)
  assert.match(shell,/<dialog id="guide-dialog"[^>]*>/)
  const tip = shell.match(/<span id="guide-tip" role="tooltip">([\s\S]*?)<\/span><\/span>/)?.[1] ?? ''
  for (const text of ['独立复测正确','初测正确或提示后正确','当前存在尚未解决的错误','无有效作答记录']) {
    assert.match(tip,new RegExp(text))
  }
})
