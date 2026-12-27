function shuffle(list, rng) {
  const copy = [...list]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

// 所有状态改变均经此模块。视图不直接写队列或收藏。
export function createBoard(db, saved = new Set(), rng = Math.random) {
  const state = {
    mode: 'board', chapter: null, pair: db.defaultPair, saved,
    pool: [], visible: [], showAll: false,
    summary: null
  }

  // 全部知识点沿用章节目录和各章内容文件的顺序，不改动速览队列。
  function updateVisible() {
    if (state.showAll) {
      const chapters = state.chapter ? [state.chapter] : db.chapters.map(ch => ch.id)
      state.visible = chapters.flatMap(ch => db.topics.filter(t => t.chapter === ch).map(t => t.id))
    } else {
      state.visible = state.mode === 'saved' ? [...state.pool] : state.pool.slice(0, db.opening.length)
    }
  }

  function toggleAll() {
    if (state.mode !== 'board' || state.chapter) return
    state.showAll = !state.showAll
    updateVisible()
  }

  function resetList() {
    const ids = state.mode === 'saved' ? [...state.saved] : db.ids
    state.pool = ids.filter(id => !state.chapter || db.entries.get(id).chapter === state.chapter)
    updateVisible()
  }

  function select(mode, chapter = null, pair = null) {
    if (!['board','pairs','saved'].includes(mode) || (chapter && !db.groups.has(chapter))) {
      throw new Error('未知视图或章节')
    }
    const choices = db.pairsFor(chapter)
    if (pair && !choices.some(p => p.id === pair)) throw new Error('辨析与章节不匹配')
    state.mode = mode
    state.summary = null
    state.showAll = mode === 'board' && chapter !== null
    state.chapter = chapter
    state.pair = pair ?? (chapter ? choices[0].id : db.defaultPair)
    resetList()
  }

  function nextPair() {
    const list = db.pairsFor(state.chapter)
    const i = list.findIndex(p => p.id === state.pair)
    state.pair = list[(i + 1) % list.length].id
  }

  function rotate(random = false) {
    if (state.mode !== 'board' || state.showAll) return
    const rest = state.pool.slice(state.visible.length)
    state.pool = random
      ? [...shuffle(rest, rng), ...shuffle(state.visible, rng)]
      : [...rest, ...state.visible]
    updateVisible()
  }

  function setSummary(id) {
    if (id !== null) {
      const group = db.summaries.get(id)
      if (!group) throw new Error('未知综合归纳卡')
      if (state.mode !== 'board' || state.chapter !== group.chapter) select('board',group.chapter)
    }
    state.summary = id
  }

  function toggleSaved(id) {
    if (!db.entries.has(id)) throw new Error('未知收藏条目')
    if (saved.has(id)) saved.delete(id)
    else saved.add(id)
    if (state.mode === 'saved') resetList()
  }

  resetList()
  return { state, select, nextPair, rotate, toggleAll, toggleSaved, setSummary }
}
