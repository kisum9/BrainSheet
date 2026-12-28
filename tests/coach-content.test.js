import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { verify } from '#app/ai/relations'
import { loadData } from '../scripts/data.mjs'
import { buildPage } from '../scripts/build.mjs'

const source = JSON.parse(readFileSync(new URL('../docs/tasks/exercise-source.json',import.meta.url),'utf8'))
const { exercises, topics, frequency } = loadData()
const byId = items => new Map(items.map(item => [item.id,item]))

test('兼容样本覆盖三考点的初测、变式和复测，保留首题与模拟口径', () => {
  assert.equal(exercises.length,9)
  assert.equal(byId(exercises).size,9)
  for (const topicId of ['symmetry','antisymmetry','transitivity']) {
    const questions = exercises.filter(q => q.topicId === topicId)
    assert.deepEqual(questions.map(q => q.stage).sort(),['initial','retest','variant'])
    assert.equal(new Set(questions.map(q => q.relation)).size,3)
    assert.equal(byId(topics).get(topicId).check,topicId)
  }
  assert.equal(byId(exercises).get('sym-missing-back').correctOptionId,'B')
  assert.equal(frequency.isMock,true)
  assert.equal(Object.keys(frequency.counts).length,32)
  assert.ok(exercises.every(q => !Object.hasOwn(frequency.counts,q.id)))
})

test('按 ID 对照底稿和关系检验，乱序后九题答案与 18 条错因一致', () => {
  const original = byId(source)
  const shuffled = exercises.toReversed().map(q => ({...q,options:q.options.toReversed()}))
  let wrong = 0
  for (const q of loadData(shuffled).exercises) {
    const draft = original.get(q.id)
    assert.ok(draft,q.id)
    for (const key of ['topicId','stage','relation','correctOptionId']) {
      assert.equal(q[key],draft[key],q.id+' '+key)
    }
    assert.deepEqual(byId(q.options),byId(draft.options),q.id)
    const check = verify(q.topicId,q.relation)
    assert.equal(check.kind,'check',q.id)
    for (const option of q.options) {
      if (option.id === q.correctOptionId) {
        assert.ok(option.text.startsWith(check.holds ? '满足' : '不满足'),q.id)
      } else {
        assert.ok(option.feedback.trim(),q.id+' '+option.id)
        wrong++
      }
    }
  }
  assert.equal(wrong,18)
})

test('变式独有 12 条递进提示，P4 与标准思路一致，初测和复测均无提示', () => {
  const hints = exercises.flatMap(q => q.hints)
  assert.equal(hints.length,12)
  assert.equal(new Set(hints).size,12)
  assert.equal(new Set(exercises.map(q => q.solution)).size,9)
  for (const q of exercises) {
    if (q.stage === 'variant') {
      assert.equal(q.hints.length,4)
      assert.equal(q.hints[3],q.solution)
      assert.ok(q.hints.slice(0,3).every(s => !s.includes(q.solution)))
    } else assert.deepEqual(q.hints,[])
    for (const text of [q.relation,q.solution,...q.hints,...q.options.flatMap(o => [o.text,o.feedback])]) {
      assert.doesNotMatch(text,/<[^>]+>|真题预测|测试思路/,q.id)
    }
  }
})

test('离线页仅内嵌考纲练习，旧九题不进入页面', () => {
  const html = buildPage()
  const catalog = JSON.parse(html.match(/id="catalog">([^<]+)<\/script>/)[1])
  assert.deepEqual(catalog.exercises,[])
  const bank = JSON.parse(html.match(/id="practice-data">([^<]+)<\/script>/)[1])
  assert.equal(bank.length,598)
  for (const q of exercises) assert(!html.includes(q.id))
  assert.doesNotMatch(html,/exercise-source\.json|coach-mvp\.csv/)
})

test('已提交题按当前可访问题目顺序提供上一题与下一题翻页', async () => {
  const { paintCoach } = await import('#app/components/coach')
  const root = { dataset:{}, innerHTML:'', querySelector:() => ({textContent:''}), closest:() => null }
  const count = { hidden:false, textContent:'' }
  globalThis.document = {
    activeElement:null,
    getElementById:id => id === 'coach-body' ? root : count
  }
  try {
    const questions = [
      {id:'q1',stage:'initial',title:'对称性',submitted:true},
      {id:'q2',stage:'initial',title:'反对称性',submitted:true},
      {id:'q3',stage:'initial',title:'传递性',submitted:false}
    ]
    const makeState = id => ({
      busy:false, error:'', offline:false, total:9, questions, pending:[], profile:{rows:[]},
      question:{id,stage:'initial',title:'反对称性',relation:'{}',submitted:true,maxHint:0,
        submittedAt:1000,options:[{id:'A',text:'满足'}],selected:'A',
        result:{status:'wrong',feedback:'错因'},solution:'解析'}
    })
    paintCoach(makeState('q1'))
    assert.doesNotMatch(root.innerHTML,/coach-prev/)
    assert.match(root.innerHTML,/coach-pager-pos">第 1 \/ 3 题</)
    assert.match(root.innerHTML,/class="coach-next" data-value="q2"/)
    paintCoach(makeState('q2'))
    assert.match(root.innerHTML,/class="coach-prev" data-value="q1"/)
    assert.match(root.innerHTML,/coach-pager-pos">第 2 \/ 3 题</)
    assert.match(root.innerHTML,/class="coach-next" data-value="q3"/)
    paintCoach(makeState('q3'))
    assert.match(root.innerHTML,/class="coach-prev" data-value="q2"/)
    assert.match(root.innerHTML,/coach-pager-pos">第 3 \/ 3 题</)
    assert.doesNotMatch(root.innerHTML,/coach-next/)
  } finally {
    delete globalThis.document
  }
})
