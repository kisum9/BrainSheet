import { trainingTasks } from '#app/content/training'
import { escapeHtml as esc } from '#app/components/html'

// 章节顺序固定为产品目录顺序，总量来自题库实际题目。
const chapterIds = {
  '图论基础':'graph-basics',
  '代数系统':'algebra',
  '命题逻辑':'propositional',
  '集合与关系':'relations',
  '树与平面图':'trees',
  '排列组合':'combinatorics',
  '谓词逻辑':'predicate',
  '母函数与递推':'recurrence',
  '容斥与计数':'inclusion'
}
const statusMeta = {
  passed:{ label:'独立通过', color:'绿色' },
  consolidate:{ label:'待巩固', color:'黄色' },
  weak:{ label:'重点突破', color:'红色' },
  rated:{ label:'已自评', color:'灰色' },
  untested:{ label:'尚未测试', color:'灰色' }
}
const round = value => Number(value.toFixed(1))

function chapterStatus(statuses) {
  if (!statuses.length) return 'untested'
  if (statuses.includes('weak')) return 'weak'
  if (statuses.includes('consolidate')) return 'consolidate'
  return 'passed'
}

function chapterRows(progress) {
  const questions = progress?.questions ?? []
  const records = progress?.records ?? {}
  const rows = new Map(Object.entries(chapterIds).map(([title,id]) =>
    [id,{ id, title, total:0, done:0, statuses:[] }]))
  const tasks = progress?.tasks ?? trainingTasks(questions,records)
  for (const task of new Set(tasks.values())) {
    const row = rows.get(chapterIds[task.module])
    if (!row) continue
    row.total++
    if (task.done) row.done++
    if (task.status!=='untested') row.statuses.push(task.status)
  }
  return [...rows.values()].map(row => ({
    ...row,
    percent:row.total ? round(row.done / row.total * 100) : 0,
    status:chapterStatus(row.statuses)
  }))
}

// 完成量只统计真实提交的训练任务；复测和变式不会重复增加初测进度。
export function chapterProgress(progress, limit = 9) {
  const rows = chapterRows(progress)
  const done = rows.reduce((sum,row) => sum + row.done,0)
  const total = rows.reduce((sum,row) => sum + row.total,0)
  const questions = progress?.questions ?? []
  const initial = questions.filter(q=>q.stage==='initial')
  const diagnosed = initial.filter(q=>progress.records[q.id]?.first?.submittedAt!=null).length
  const rated = questions.filter(q=>q.written && progress.records[q.id]?.rating).length
  const start = initial.length && !diagnosed
  const topics = rows.slice(0,limit).map(row =>
    '<article class="profile-topic" data-chapter="' + esc(row.id) + '" data-status="' + row.status + '">' +
    '<div class="profile-line"><strong class="profile-name">' + esc(row.title) + '</strong>' +
    '<div class="profile-track ' + row.status + '" role="progressbar" aria-label="' +
    esc(row.title) + '学习进度，' + statusMeta[row.status].label + '" ' +
    'aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + row.percent + '">' +
    '<i class="' + row.status + '" style="width:' + row.percent + '%"></i></div>' +
    '<div class="profile-value"><span class="profile-label">学习进度</span>' +
    '<b>' + row.done + '</b><span>/ ' + row.total + '</span></div></div></article>'
  ).join('')
  return '<div class="profile-summary"><strong>客观任务 ' + done + ' / ' + total + '</strong>' +
    '<span>' + (initial.length ? '初测 ' + diagnosed + ' / ' + initial.length : '自由练习') +
    (rated ? ' · 已自评 ' + rated + ' 题' : '') + '</span></div>' +
    '<div class="profile-chart" id="profile-chart" aria-label="章节学习进度">' + topics + '</div>' +
    '<button class="profile-entry" data-coach="open"' + (start ? ' data-stage="initial"' : '') + '>' +
    (start ? '开始初测' : done ? '继续训练' : '开始训练') + '</button>'
}

const statusRank = { weak:0, consolidate:1, passed:2, rated:3, untested:4 }

// 考点取自能力训练的题库，按考纲顺序排列，需要关注的状态排在前面。
export function guideTopics(db, progress) {
  const records = progress?.records ?? {}
  const tasks = progress?.tasks ?? trainingTasks(progress?.questions ?? [],records)
  const order = new Map([...db.courseById.keys()].map((id,index) => [id,index]))
  const groups = new Map()
  for (const q of progress?.questions ?? []) {
    if (!groups.has(q.knowledgeId)) groups.set(q.knowledgeId,[])
    groups.get(q.knowledgeId).push(q)
  }
  return [...groups].map(([id,list]) => ({
    id,
    title:db.courseById.get(id)?.title ?? id,
    code:db.courseById.get(id)?.code ?? '',
    status:topicStatus(list,tasks,records),
    order:order.get(id) ?? Number.MAX_SAFE_INTEGER
  })).sort((a,b) => statusRank[a.status] - statusRank[b.status] || a.order - b.order)
}

function topicStatus(list,tasks,records) {
  const statuses = list.map(q=>tasks.get(q.id)?.status).filter(s=>s && s!=='untested')
  if (!statuses.length && list.some(q=>q.written && records[q.id]?.rating)) return 'rated'
  return chapterStatus(statuses)
}

function guideRow(topic) {
  const meta = statusMeta[topic.status]
  return '<div class="status-guide-row"><span title="' + esc(topic.title) + '">' +
    esc(topic.title) + '</span><span><i class="status-dot ' + topic.status + '"></i>' +
    meta.label + '</span>' +
    '<button class="guide-go" data-coach="topic" data-code="' + esc(topic.code) + '">去学习</button></div>'
}

const guideHead = '<div class="status-guide-head"><span>类型</span><span>状态</span>' +
  '<span>学习么</span></div>'

export function chapterProgressGuide(db, progress, limit = 4) {
  const rows = guideTopics(db,progress).slice(0,limit).map(guideRow).join('')
  return '<div class="status-guide">' + guideHead +
    (rows || '<p class="guide-empty">训练题库载入后显示考点</p>') + '</div>'
}

// 弹窗每页 10 个考点，页码越界时收敛到有效范围。
export function guidePage(db, progress, page = 0, size = 10) {
  const topics = guideTopics(db,progress)
  const pages = Math.max(1,Math.ceil(topics.length / size))
  const current = Math.min(Math.max(page,0),pages - 1)
  return {
    html:guideHead + topics.slice(current * size,current * size + size).map(guideRow).join(''),
    page:current,
    pages,
    total:topics.length
  }
}
