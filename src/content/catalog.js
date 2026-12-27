// JSON 只在构建与测试时由 Node 读取。浏览器和 Node 共用同一组校验与索引。
function ensure(condition, message) {
  if (!condition) throw new Error('知识库校验失败：' + message)
}

function unique(items, label) {
  const map = new Map()
  for (const item of items) {
    ensure(/^[a-z][a-z0-9-]*$/.test(item?.id ?? ''), label + ' ID 无效')
    ensure(!map.has(item.id), label + '重复 ' + item.id)
    map.set(item.id, item)
  }
  return map
}

export const vertices = [1, 2, 3]

function indexExamples(items, byId) {
  ensure(Array.isArray(items), '关系示例须为数组')
  const properties = unique(items, '关系性质')
  for (const p of items) {
    ensure(byId.get(p.id)?.chapter === 'relations', p.id + ' 需要二元关系卡片')
    const present = s => typeof s === 'string' && s.trim()
    ensure(present(p.graphRule) && present(p.matrixRule), p.id + ' 缺少图或矩阵判据')
    for (const key of ['positive','negative']) {
      const example = p[key]
      const edges = example?.edges
      ensure(present(example?.reason) && Array.isArray(edges) &&
        edges.every(e => Array.isArray(e) && e.length === 2 && e.every(x => vertices.includes(x))) &&
        new Set(edges.map(String)).size === edges.length, p.id + ' ' + key + ' 示例无效')
    }
  }
  return properties
}

function indexSummaries(data, examples) {
  ensure(Array.isArray(data), '综合归纳卡须为数组')
  const summaries = unique(data,'综合归纳卡')
  for (const group of summaries.values()) {
    ensure(group.chapter === 'relations' && [group.title,group.tip].every(s=>typeof s === 'string' && s.trim()),
      group.id + ' 缺少章节、标题或记忆规律')
    ensure(Array.isArray(group.members) && group.members.length >= 2 &&
      new Set(group.members).size === group.members.length && group.members.every(id=>examples.has(id)),
      group.id + ' 归纳成员缺失或重复')
  }
  return summaries
}

export function createCatalog(data) {
  const { chapters, topics, pairs, opening, defaultPair, frequency } = data
  // 补充卡可收藏和解析，不能进入考频排名或六卡换批。
  if (data.properties !== undefined) {
    ensure(data.properties?.supplement?.id === 'irreflexivity', 'properties.supplement 需要反自反性卡片')
  }
  const cards = data.properties ? [...topics, data.properties.supplement] : topics
  const byId = unique(cards, '考点')
  const properties = indexExamples(data.properties?.items ?? [],byId)
  if (data.properties) {
    ensure(properties.size === 5 && ['reflexivity','irreflexivity','symmetry','antisymmetry','transitivity']
      .every(id=>properties.has(id)), '须有五种关系性质')
  }
  const types = indexExamples(data.properties?.types ?? [],byId)
  const examples = new Map([...properties,...types])
  ensure(examples.size === properties.size + types.size, '关系示例重复')
  const summaries = indexSummaries(data.properties?.summaries ?? [],examples)
  // 收藏同时接受知识点、补充卡和综合归纳卡。考频和速览仍只取正式考点。
  const entries = unique([...cards,...summaries.values()],'收藏条目')
  const topicIds = new Set(topics.map(t => t.id))
  const groups = unique(chapters, '章节')
  const links = unique(pairs, '辨析')
  const legacy = new Map()
  const { counts, years } = frequency
  ensure(frequency.isMock === true, '此版本只支持明确标注的模拟数据')
  ensure(years.length === 5 && years.every((y, i) => Number.isInteger(y) &&
    (!i || y > years[i - 1])), '年份须为五个递增整数')
  ensure(Object.keys(counts).every(id => topicIds.has(id)), '考频包含未知考点')
  ensure(new Set(cards.map(t => t.title)).size === cards.length, '考点重名')
  ensure(links.has(defaultPair), '默认辨析无效')
  ensure(opening.length === 6 && new Set(opening).size === 6 &&
    opening.every(id => topicIds.has(id)), '首屏须为六个不同的有效考点')
  for (const t of cards) {
    ensure(groups.has(t.chapter), t.id + ' 所属章节缺失')
    for (const key of ['title','definition','formula','explanation','example','pitfall','diagram']) {
      ensure(typeof t[key] === 'string' && t[key].trim(), t.id + ' 缺少 ' + key)
    }
    if (t.legacyId != null) {
      ensure(Number.isInteger(t.legacyId) && t.legacyId >= 0 && !legacy.has(t.legacyId),
        t.id + ' 旧版编号重复或无效')
      legacy.set(t.legacyId, t.id)
    }
    ensure(t.pairId === null || links.get(t.pairId)?.chapter === t.chapter, t.id + ' 辨析关联错误')
    ensure(t.check === null || ['symmetry','antisymmetry','transitivity'].includes(t.check),
      t.id + ' 未知的检验类型')
    if (!topicIds.has(t.id)) continue
    const values = counts[t.id]
    ensure(Array.isArray(values) && values.length === years.length &&
      values.every(v => Number.isInteger(v) && v >= 0 && v <= 3), t.id + ' 考频数据无效')
  }
  for (const p of pairs) {
    ensure(p.left !== p.right && [p.left,p.right].every(id => byId.has(id) &&
      byId.get(id).chapter === p.chapter && byId.get(id).pairId === p.id), p.id + ' 配对无效')
    ensure([p.leftNote,p.rightNote,p.tip].every(s => typeof s === 'string' && s.trim()), p.id + ' 缺少辨析内容')
  }
  for (const ch of chapters) {
    ensure(ch.name && pairs.some(p => p.chapter === ch.id), ch.id + ' 缺少名称或辨析')
  }
  const ids = [...new Set([...opening, ...topicIds])]
  const courseById = unique(data.syllabusCards ?? [],'考纲卡')
  const visited = new Set(), active = new Set()
  function visit(id) {
    if (visited.has(id)) return
    const card = courseById.get(id)
    ensure(card && !active.has(id),id+' 缺失或存在循环依赖')
    active.add(id)
    for (const field of ['title','definition','formula','example','pitfall','explanation']) {
      ensure(card[field]?.trim(),id+' 缺少 '+field)
    }
    card.prerequisites.forEach(visit)
    active.delete(id)
    visited.add(id)
  }
  for (const id of courseById.keys()) visit(id)
  const total = t => counts[t.id].reduce((a,b) => a + b, 0)
  const rank = [...topics].sort((a,b) => total(b)-total(a) ||
    (a.legacyId ?? Infinity)-(b.legacyId ?? Infinity) || a.id.localeCompare(b.id))
  return {
    ...data, properties, examples, summaries, entries, ids, byId, groups, links, legacy, courseById,
    heatRows: chapter => chapter ? topics.filter(t => t.chapter === chapter) : rank.slice(0,8),
    pairsFor: chapter => pairs.filter(p => !chapter || p.chapter === chapter)
  }
}

// 看板使用考纲顺序。保留基础卡的原键，供收藏、背诵、易混辨析和模拟热力图读取。
export function createOverviewCatalog(base) {
  const labels = {
    '01':'命题逻辑','02':'谓词逻辑','03':'集合与关系','04':'图论基础','05':'树与平面图',
    '06':'代数系统','07':'排列组合','08':'母函数与递推','09':'容斥与计数','10':'Pólya 定理'
  }
  const diagrams = {'03-01':'symmetric-difference','04-01':'handshake','04-05':'hamilton-cycle','05-01':'tree'}
  const groups = new Map(base.groups)
  const topics = base.syllabusCards.map(t=>{
    const chapter=t.code.slice(0,2)
    ensure(t.id==='syllabus-'+t.code && !base.entries.has(t.id),t.id+' 考纲编号冲突')
    groups.set(chapter,{id:chapter,name:labels[chapter] || t.section})
    return {...t,chapter,diagram:diagrams[t.code] || 'formula'}
  })
  const chapters = [...new Set(topics.map(t=>t.chapter))].map(id=>groups.get(id))
  const courseById = new Map(topics.map(t=>[t.id,t]))
  const byId = new Map([...base.byId,...courseById])
  const ids = topics.map(t=>t.id)
  const opening = ['03-01','01-01','04-01','02-03','05-01','07-02','06-01','08-01','09-01']
    .map(code=>'syllabus-'+code)
  const queue = [...new Set([...opening.filter(id=>courseById.has(id)),...ids])]
  const summaries = new Map([...base.summaries].map(([id,g])=>[id,
    g.chapter==='relations' ? {...g,chapter:'03'} : g]))
  const entries = new Map([...base.entries,...courseById,...summaries])
  return {...base, groups,chapters,topics,byId,entries,courseById,summaries,ids:queue,
    opening:queue.slice(0,opening.length),basicChapters:base.chapters,
    pairsFor:chapter=>base.pairsFor(base.groups.has(chapter)?chapter:null)}
}
