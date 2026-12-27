import { escapeHtml as esc } from '#app/components/html'

// 加载进度前仍可进入对应考纲卡，题数不填虚构的零。
export function pendingPanel(cards, plan, limit=5, byId) {
  const entries=plan ?? cards.map(card=>({card,action:'看考点'}))
  const list=entries.slice(0,limit).map(({card,pending,priority,questionId,action,sourceId,mockTotal,weight},index)=>{
    const meta=pending==null?'正在读取训练进度':'待训练题 '+pending+'，优先级 '+priority
    const reason=questionId ? mockTotal==null ? ' · 暂无模拟考频' :
      ' · '+(byId?.get(sourceId)?.title ?? sourceId)+' 五年模拟 '+mockTotal+' 题'+(weight==null?'（未计算权重）':' · 权重 '+weight.toFixed(1)) : ''
    return '<button class="recommend-item" data-open-coach="1" data-card="'+esc(card.id)+
      '" data-value="'+esc(questionId || card.id)+'" title="'+esc(card.code+' · '+card.title+reason)+'">'+
      '<span class="recommend-rank">'+(index+1)+'</span>'+
      '<span class="recommend-copy"><strong>'+esc(card.title)+'</strong><small>'+esc(meta)+'</small></span>'+
      '<span class="recommend-action">'+action+'</span></button>'
  })
  return '<div class="recommend-list">'+list.join('')+'</div>'+
    '<p class="recommend-note">到期、薄弱优先。同级参考模拟考频和掌握度，悬停查看依据。</p>'
}
