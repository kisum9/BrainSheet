// 仅注入单独的冒烟测试页面。恢复运行前的本机收藏。
{
  let passed = 0
  const one = selector => {
    const node = document.querySelector(selector)
    if (!node) throw new Error('找不到 ' + selector)
    return node
  }
  const check = (condition, label) => {
    if (!condition) throw new Error(label)
    passed++
  }
  const click = selector => one(selector).click()
  const cards = () => [...document.querySelectorAll('#grid h3')].map(node => node.textContent)
  const output = document.createElement('pre')
  document.body.prepend(output)
  const key = 'brainsheet-v2'
  const previous = localStorage.getItem(key)
  try {
    // 等训练题库和进度加载完成，再核对含主观题的完整统计。
    await Promise.resolve()
    for (let i=0; i<150 && !document.querySelector('#pb-search'); i++) {
      await new Promise(resolve=>setTimeout(resolve,20))
    }
    check(!!document.querySelector('#pb-search'),'训练题库初始化')
    const opening = cards()
    check(opening.length === 9 && new Set(opening).size === 9 && opening[0] === '集合运算与幂集','速览首批九张')
    check(one('#recommend-title').textContent === '复习计划' &&
      document.querySelectorAll('#recommend .recommend-item').length === 5,'复习计划默认五项')
    const sidebarInOrder = () => [...document.querySelectorAll('aside .panel')]
      .filter(panel => panel.getClientRects().length).map(panel => panel.querySelector('h2').textContent)
      .join(',') === '复习计划,学习情况,章节学习进度'
    check(sidebarInOrder(),'章节学习进度排在学习情况后，易混速辨保持隐藏')
    check(one('#profile-toggle').textContent === '查看全部 10 章' && !one('#profile-toggle').hidden,
      '看板初始化完成后按考纲显示章节数')
    const summary = one('#profile .profile-summary').textContent
    check(summary.includes('共 666 题') && summary.includes('/ 508') && summary.includes('/ 33'),
      '章节进度分别展示题量、客观任务和初测')
    const cardHeight = () => one('#grid .tile').getBoundingClientRect().height
    const beforeExpanded = cardHeight()
    click('#recommend-toggle')
    check(document.querySelectorAll('#recommend .recommend-item').length === 72 && one('#recommend-toggle').textContent === '收起' &&
      one('#recommend-toggle').getAttribute('aria-expanded') === 'true','全部待掌握')
    check(Math.abs(cardHeight() - beforeExpanded) < 1,'展开不影响知识卡高度')
    click('#recommend-toggle')
    check(document.querySelectorAll('#recommend .recommend-item').length === 5 &&
      one('#recommend-toggle').getAttribute('aria-expanded') === 'false','收起复习计划恢复五项')
    check(!document.querySelector('#play, #interval'),'无倒计时和自动轮换控件')
    click('#shuffle')
    check(cards().length === 9 && new Set(cards()).size === 9 &&
      cards().every(title=>!opening.includes(title)),'换批九张且与上批无重复')
    const batch=cards().join(',')
    check(one('#count').textContent==='共 72 个考点' && document.querySelectorAll('#filters [data-ch]').length===11,'速览考纲总数及章节')
    click('#all-topics')
    const syllabus=JSON.parse(one('#catalog').textContent).syllabusCards
    const actual=[...document.querySelectorAll('#grid h3 button')]
    check(actual.length===72 && actual.every((b,i)=>b.dataset.open===syllabus[i].id && b.textContent===syllabus[i].title),'全部卡片逐项一致')
    click('#all-topics')
    check(cards().join(',')===batch,'从完整列表返回原批次')
    for(const b of [...document.querySelectorAll('#filters [data-ch]')].slice(1)){
      const chapter=b.dataset.ch
      click('[data-ch="'+chapter+'"]')
      const titles=syllabus.filter(t=>t.code.startsWith(chapter+'-')).map(t=>t.title)
      check(titles.length && titles.join(',')===cards().join(','),'章节 '+chapter)
    }
    click('#filters [data-ch=""]')
    check(cards().join(',')===opening.join(','),'选回全部恢复首批九张')
    click('#filters [data-ch="10"]')
    click('#grid [data-open="syllabus-10-02"]')
    check(one('#detail').open && one('#dialog-title').textContent.includes('Pólya'),'考纲详情')
    click('#inside [data-ai]')
    one('#question').value='怎么判断'
    one('#ask').requestSubmit()
    check(one('#result').textContent.includes('判断思路'),'考纲卡解析')
    click('#close')
    click('[data-ch="03"]')
    check(one('#count').textContent.includes('8 个考点'),'章节筛选')
    check(document.querySelectorAll('#profile .profile-topic').length === 3 &&
      one('#profile [data-coach="open"]'),'保留默认三章与训练入口')
    check(document.querySelectorAll('#progress-guide .status-guide-row').length === 8,'学习情况默认八项')
    check(one('#progress-guide [data-coach="topic"]').dataset.code,'考点去学习入口')
    check(!document.querySelector('#heat'),'热力图已替换为考点学习情况')
    click('#profile-toggle')
    const expandedProgress = one('#profile-chart')
    const canScroll = expandedProgress.scrollHeight > expandedProgress.clientHeight
    const allVisible = document.querySelectorAll('#profile .profile-topic').length === 10
    click('#profile-toggle')
    check(allVisible && canScroll && document.querySelectorAll('#profile .profile-topic').length === 3,
      '章节进度展开滑动与收起')
    click('#guide-all')
    check(one('#guide-dialog').open &&
      document.querySelectorAll('#guide-dialog .status-guide-row').length === 10,'全部考点弹窗')
    check(!!one('#guide-dialog [data-coach="topic"]'),'弹窗内去学习入口')
    click('#guide-next')
    check(one('#guide-page').textContent.includes('第 2 / 6 页'),'考点翻页')
    click('#guide-prev')
    check(one('#guide-page').textContent.includes('第 1 / 6 页'),'考点上一页')
    click('#guide-dialog .icon')
    check(!one('#guide-dialog').open,'关闭全部考点')
    const save = '#grid [data-save="syllabus-03-05"]'
    if (one(save).getAttribute('aria-pressed') === 'true') click(save)
    click(save)
    check(JSON.parse(localStorage.getItem(key)).includes('syllabus-03-05'),'收藏持久化')
    click('#grid [data-open="syllabus-03-05"]')
    check(one('#detail').open && one('#dialog-title').textContent.includes('关系性质'),'考纲详情')
    const beforeDialog = cards().join(',')
    click('#inside [data-ai]')
    const ask = query => {
      one('#question').value = query
      one('#ask').requestSubmit()
      return one('#result').textContent
    }
    check(ask('和对称性有什么区别？').includes('反对称'),'自然语言')
    check(ask('R={(1,2),(2,1)}').includes('没有足够依据'),'范围外问题拒答')
    click('#close')
    check(cards().join(',') === beforeDialog,'关闭详情保留原批次')
    click('#user-btn')
    check(one('#user-menu').hidden === false,'账户设置下拉框')
    click('#user-menu [data-mode="saved"]')
    check(cards().includes('关系性质、合成与闭包'),'收藏页')
    click(save)
    check(!cards().includes('关系性质、合成与闭包'),'取消收藏')
    click('nav [data-mode="pairs"]')
    check(document.querySelectorAll('.pairtile').length === 8,'辨析')
    const before = one('#compare').textContent
    click('#cycle')
    check(before !== one('#compare').textContent,'侧栏切换')
    click('[data-ch="graphs"]')
    check(document.querySelectorAll('.pairtile').length === 2,'章节辨析')
    check(sidebarInOrder(),'切换辨析章节后侧栏保持不变')
    click('nav [data-mode="board"]')
    check(cards()[0] === '集合运算与幂集' && !one('#control').hidden,'返回知识速览可手动换批')
    output.textContent = 'PASS ' + passed + ' 项浏览器检查'
    output.dataset.status = 'passed'
  } catch (error) {
    output.textContent = 'FAIL ' + error.message
    output.dataset.status = 'failed'
    throw error
  } finally {
    if (previous === null) localStorage.removeItem(key)
    else localStorage.setItem(key,previous)
  }
}
