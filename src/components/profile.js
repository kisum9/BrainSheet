import { trainingTasks } from '#app/content/training'
import { escapeHtml as esc } from '#app/components/html'

// 章节来自能力训练使用的考纲章节（10 章），题库题目按考纲编号归档。
const chapterIds = {
  '01':'propositional',
  '02':'predicate',
  '03':'relations',
  '04':'graph-basics',
  '05':'trees',
  '06':'algebra',
  '07':'combinatorics',
  '08':'recurrence',
  '09':'inclusion',
  '10':'polya'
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

function chapterList(progress) {
  const questions = progress?.questions ?? []
  const records = progress?.records ?? {}
  const chapters = progress?.chapters?.length
    ? progress.chapters
    : [...new Set(questions.map(q => q.module))].map(title => ({ code:null, title }))
  const rows = chapters.map(({ code, title }) => ({
    id:chapterIds[code] ?? chapterIds[title] ?? code ?? title,
    code, title, total:0, done:0, statuses:[]
  }))
  const byCode = new Map(rows.filter(r => r.code).map(r => [r.code,r]))
  const rowOf = q => byCode.get(String(q.syllabusId ?? '').slice(0,2)) ?? rows.find(r => r.title === q.module)
  for (const q of questions) {
    const row = rowOf(q)
    if (!row) continue
    row.total++
    const record = records[q.id]
    if (record?.first?.submittedAt != null || record?.rating) row.done++
  }
  for (const task of tasks(questions)) {
    const row = rowOf(task.questions[0])
    if (!row) continue
    const status = taskStatus(task, records)
    if (status !== 'untested') row.statuses.push(status)
  }
  return rows.map(row => ({
    ...row,
    percent:row.total ? round(row.done / row.total * 100) : 0,
    status:chapterStatus(row.statuses)
  }))
}

export function chapterCount(progress) {
  return chapterList(progress).length
}

// 完成量按已提交的题目计，未作答的题不加进度。
export function chapterProgress(progress, limit = 3) {
  const rows = chapterList(progress)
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
  return '<div class="profile-summary"><strong>已完成 ' + done + ' 题</strong>' +
    '<span>共 ' + total + ' 题 · 首次提交后计入进度</span></div>' +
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
