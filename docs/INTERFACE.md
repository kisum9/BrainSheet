# V2.0 接口约定

看板沿用同进程的 JavaScript 调用和事件，训练新增[本机进度接口](#coach)。模块间传递的字符串为纯文本，引用用英文 ID，展示用中文标题。新增可选字段保持旧调用方能正常运行。字段重命名或改变同步返回方式时，由 A 先组织兼容层及联调用例。

## 1　内容接口（C 提供，A、B、D 使用）

`loadData()` 从磁盘读取 UTF-8 JSON，合并为 `{chapters,opening,defaultPair,topics,pairs,frequency,properties,exercises}`。构建和浏览器均使用 `createCatalog(data)`，结构错误会抛出含“知识库校验失败”的异常。文件缺失或 JSON 语法错误由 Node 报错。

| 字段 | 类型和约束 | 用途 |
| --- | --- | --- |
| chapters | {id,name}[] | 决定章节顺序及 data/knowledge/ 文件名 |
| opening / defaultPair | 长度 6 的唯一 ID 数组、有效配对 ID | 基础卡目录的初始顺序和默认辨析 |
| topics[].id / legacyId | 以小写字母开头的英文、数字和短横线 ID，旧编号为唯一非负整数或 null | 客户端关联、V1 收藏兼容 |
| chapter / title | 有效章节 ID、唯一非空标题 | 筛选与问句指代 |
| definition / formula / explanation / example / pitfall | 五个非空字符串 | 定义、公式或图注、理解思路、例子、易错点 |
| diagram / check | 图解键或 formula，检验键为 symmetry、antisymmetry、transitivity 或 null | 绘图和关系输入能力 |
| pairId | 同章配对 ID 或 null | 可以是直接对比项，也可以仅作关联阅读 |
| pairs[] | {id,chapter,left,right,leftNote,rightNote,tip} | 左右项为不同的同章考点 ID，均须反向引用本配对 |
| frequency | {isMock:true,years:number[],counts:Record<string,number[]>} | 五个严格递增年份，按相同顺序保存 0–3 的整数。每个考点都必须有一行 |

示例调用可在仓库根目录执行。

```bash
node --input-type=module -e "import {loadData} from './scripts/data.mjs'; import {createCatalog} from '#app/content/catalog'; console.log(createCatalog(loadData()).byId.get('antisymmetry'))"
```

返回对象保留输入字段并补充以下只读约定。byId、groups、links 分别是考点、章节和辨析的 Map。legacy 为旧数字到新 ID 的 Map。ids 按首屏优先去重排序。heatRows(null) 返回总榜前八，heatRows(chapter) 返回该章所有条目。pairsFor(null) 返回所有辨析，指定章节则在章内筛选。

### 二元关系专题

`data/properties.json` 的 items 以考点 ID 关联五种性质。每项有 graphRule、matrixRule 两条判据和 positive、negative 两个示例。每个示例的 edges 是底集合 {1,2,3} 上的不重复有序对数组，reason 为纯文本说明。图、矩阵、关系列表共用 edges，矩阵行是起点，列是终点。

`types` 为等价关系和偏序关系提供同结构示例。`summaries` 的每项包含 id、chapter、title、members、tip。members 按列顺序引用至少两个不同的示例 ID。tip 是记忆规律。supplement 提供补充卡反自反性（irreflexivity）。

`createCatalog` 的 `db.properties` 索引五种性质，`db.examples` 合并 items 与 types，`db.summaries` 索引专题。`db.byId` 包含正式考点与补充卡，`db.entries` 另含专题，供收藏和解析使用。topics、ids、考频仍限 32 个考点。旧输入省略 properties 时无专题入口，详情沿用普通图解。

## 2　核心与渲染（A 与 B）

`createBoard(db, saved = new Set(), rng = Math.random)` 创建单个控制器，rng 的取值范围为 [0,1)。state 由核心持有，组件只读。mode 为 board、pairs、saved 之一。chapter 为 null 或章节 ID。summary 为 null 或当前专题 ID。pair 是当前辨析 ID。saved 是 Set。pool 和 visible 分别为候选队列和展示列表。看板只手动换批，每秒仅更新顶部时钟。每批数量取自 db.opening.length。createOverviewCatalog 生成的考纲速览每批 9 张，基础卡目录仍保留原 6 张配置。

| 操作 | 调用 | 结果 |
| --- | --- | --- |
| 顶栏和章节 | select(mode, chapter = null, pair = null) | 知识看板选章时 showAll 为 true，visible 按章内 topics 顺序展示全部考点。选择全部时 showAll 为 false，恢复初始速览。失配的模式、章节或配对抛错 |
| 手动换批 | rotate(true)、rotate() | 前者打乱当前屏外卡片并优先选取，后者按队列顺序将首批移至队尾。仅 board 且 chapter 为 null 的速览模式生效 |
| 查看全部知识点 | toggleAll() | 仅 board 且 chapter 为 null 时可切换 showAll。展开时 visible 按 chapters 和章内 topics 顺序列出全部匹配 ID，保留 pool。收起后恢复原队列中的整批卡片。离开 board 清除 showAll |
| 综合归纳 | setSummary(id)、setSummary(null)、paintStudy(db,state) | 从收藏进入所属章节，章内进入或返回仅切换主区，保留列表与侧栏。切换章节或模式清除 summary |
| 收藏 | toggleSaved(id)、persist(state.saved) | 切换内存状态后写存储，写入失败返回 false，不撤销当前选择 |
| 侧栏 | nextPair() | 只切换当前章节内的辨析，不影响卡片 |
| 渲染 | render(db,state)、paintGrid(db,state)、paintPair(db,state)、clock() | 首次或切换视图完整渲染，换卡、换辨析时局部渲染；每秒调用 clock() 仅更新顶部时钟 |
| 弹窗 | showDialog(db,saved,{id,year?,ai?},ask,lightAsk?) | 章节卡和对比列共用详情，year 是可选年份字符串，ai 为布尔值，ask(id,q) 同步返回本地解析结果；lightAsk({topicId,question,signal,onStart,onText}) 可选，仅在用户提交且已配置模型时流式返回 AI 轻解析。正反例和图示选择仅在当前弹窗内保留，重新打开默认正例和图矩阵对照 |

### DOM 操作契约

| 元素或属性 | 数据 | 负责人 |
| --- | --- | --- |
| data-mode、data-ch | 模式名、章节 ID，空字符串表示全部 | B 生成，A 处理 |
| data-open、data-year | 考点 ID 和可选年份，0 题可点 | B 生成，A 路由 |
| data-ai、data-save、data-pair | 前两者接受考点或专题 ID，后者接受配对 ID | B 生成，A 路由 |
| data-agent-prompt | 保留的 AI 详解弹窗空会话中的快捷提问文本 | AI 组件生成，AI 控制器发送 |
| #all-topics、#shuffle、#cycle、#full | 切换完整列表、手动换批、换辨析、切换全屏。仅看板的“全部”展示 #control，展开时隐藏 #shuffle | B 保留标识，A 绑定 |
| data-summary、data-back | 专题 ID、返回章节 | B 生成，A 路由 |
| data-example、data-figure | positive 或 negative，both、graph 或 matrix | B 在详情弹窗内处理 |
| #detail、#ask、#question、#result、#ai-light、#ai-result、data-q | 模态框、问题表单、输入框、本地文本答案、AI 轻解析区域与结果、快捷问题 | B 处理，E 验收 |

## 3　解析接口（D 提供，A 注入 B）

`answer(db, topicId, input)` 返回 `{kind, message, holds?}`。topicId 可为专题 ID，此时只检索专题内的知识点，检验具体关系需进入对应知识卡。kind 为 definition、method、example、pitfall、compare、check、invalid 或 unknown。message 为可显示中文文本。仅 check 含布尔值 holds。无效输入和资料不足均不产生真假值。

```js
const result = answer(db, 'antisymmetry', 'R={(1,2),(2,1)}')
// result.kind 为 'check'，result.holds 为 false
// result.message 指出具体冲突的两个有序对
```

关系输入可省略 R=，保留花括号，至少一对非负整数。程序接受中文圆括号和逗号。前导零按同一数字处理。超过 100 个 UTF-16 代码单元或残缺格式返回 invalid。不得将 message 作为 HTML 插入。模型只选择已知字段，用户不应把输出当作任意数学命题的判定。

## 4　构建与测试（A 与 E）

`buildPage({smoke:false})` 返回完整 HTML 文本。开启 smoke 后额外注入 tests/browser-smoke.js。页面顶部的 pre 以 data-status=passed 或 failed 报告结果。常规产物不含该脚本。开发服务提供 /、/index.html 和 /smoke，不向外暴露本地目录。

<a id="coach" name="coach"></a>

## 5　考纲练习

看板侧栏“复习计划”默认显示前 5 项，展开后可滚动查看全部，收起恢复 5 项。“学习情况”默认显示前 8 个考点，“查看所有考点”弹窗每页 10 项。下方的“章节学习进度”默认显示 3 章，可展开查看考纲全部 10 章，保留没有训练题的章节。

`syllabusPlan(cards,items,records,now,topicRows,tasks)` 按 knowledgeId 将题目归入唯一主卡，返回每卡的待训练数 pending、总数 total、优先级 priority 和可选的目标 questionId。各卡的 pending 之和等于全库“待训练”筛选量。尚未解锁的题包含在待训练数内，但不会推荐立即作答。到期或画像分低于 60 为高，有变式或待测为中，其余可练项为低。仅余预约或未解锁题显示待开放，已清空或无题时显示横线。

首页传入 practiceOverview 的 rows 和共享的 trainingTasks 结果。题目的 knowledgeId 确定主考纲卡，topicIds 与独立考频文件中的基础卡 ID 取交集。每个关联标签按五年模拟题数计算 F（该点合计除以全库最高合计再乘 100），已测权重为 F × (1 − 掌握度 / 100)。一题取最高权重，不叠加标签。未测、缺频次或全库最高为 0 时权重为空。保留到期复习和已解锁变式的选题顺序，再优先推荐有权重的薄弱练习。卡片先按训练等级排序，同级按目标题权重、模拟题数、待训练数降序，最后按考纲编号升序。悬停可核对来源，sourceId、mockTotal、weight 表示标签、五年模拟题数和权重。缺少 topicRows 的调用只使用进度。

章节进度按题号统计完成量，客观题按首次提交、主观题按自评计入。另列去重后的客观任务、初测和主观自评。客观题先合并路径，再把与路径有相同 sameTaskId 的自由题合并到该路径。完整版 598 道客观题共 508 项任务，其中初测 33 题。跳过和仅查看资料不增加任务完成量。跨卡路径的任务状态归入初测所属章节，所有涉及的考纲卡共享同一份任务证据。仅有自评的考点标为已自评，仍待客观验证。学习情况只列有训练题的考点。

看板跳转时，有目标题则打开该考点的待训练列表，无目标题则进入对应考纲卡。卡片与考点菜单按 code 联动，切换章节按考纲编号前两位筛选。

新版 `loadData(null)` 另含 syllabusCards、comparisons、paths、misconceptions、references。主观题配图在构建时以 SVG 数据地址嵌入，展开解析后显示。完整版 GET /api/practice?written=1 返回 666 道题面，无参数时保留 598 道客观题。主观题通过 PUT /api/practice/{id} 保存 action=rate、revision、input（限 2000 字符）、rating（已掌握、不熟悉、完全不会），写入最新自评和到期时间。主观题的 action=view 只保存 solutionSeenAt、lastHelpAt 和版本号，后续自评保留这些时间。客观题的 referenceIds 对应 practice-families.json 中跨题型的相同任务，查看解答或自评后再答对应客观题计为 exposed。自评不产生 first、firstAttempt 或画像分。原有 byId 和 entries 继续管理速览和收藏，新增 courseById 管理考纲卡。完整数据口径见 [DATA.md](DATA.md)。

练习视图包含 knowledgeId、topicIds、difficulty、points、stage。分组题含 pathId、nextId、locked、releaseAt、retestId。时间单位为毫秒。locked 为真时只发占位题干和空选项。服务端在写事务内校验阶段，未解锁、分组跳过或独立阶段索取提示均返回 409。离线版使用相同交互规则，完整数据在本地可见，不适合安全考试。

组内首次有效提交保存 stageAt 和 stageScore，后续订正保留原值。初测提交后开放变式，变式首次提交满 24 小时开放复测，首次复测直接记入 retest。自由练习仍按下文的时间规则划分记录。旧题组含历史作答或提示时返回 legacy 标记。首次得分和画像分开显示，画像按组计一票，最近一次有效独立复测的 independentScore 替代该组初测，旧记录缺失时回退到阶段分。历史累计正确次数、重做清空的结果、即时订正和提示后的变式均不决定当前复测通过状态。初测、复测提交前收起题内知识卡和学习资料。自由练习取最近独立成绩，缺少独立成绩时保留首分。仅看过解析后作答的 exposed 和预留同题不增加独立画像样本。

result.errorIds 为本次匹配的可能错因。记录 errorCounts 按每次提交中互异的错误编号计数，hintedAttempts 单独计提示后提交。`practiceOverview(items,records,frequency,now)` 返回 rows 和按题号去重的 items。缺考频时 total 与 priority 为 null。到期优先，其次为已解锁变式，再考虑薄弱考点和模拟权重。多卡统计请勿直接相加。

题面新增布尔字段 trial，供筛选优先试练题。每题以完整 id 独立保存。记录新增 lastSubmittedAt 与按阶段汇总的 phases，每阶段包含 attempts、correct、submittedAt 和 level。result.phase 标出本次阶段。

自由练习新增 view，查看解析但不提交，retry 收起解析。firstContactAt 记录首次练习操作，solutionSeenAt 记录首次展示完整解析，lastHelpAt 记录最近一次帮助或答案展示。maxHint 只记录主动提示最高级，displayedLevel 单独记录自动展示的完整解析。first 保存原有首分，firstAttempt 保存首次实际提交、原始规范化答案和当时是否已看过解析。旧成绩不推断为新版本的独立首答。

首次实际提交无帮助且未接触同一任务时为 independent。看过解析或同题后首次作答为 exposed，使用提示为 assisted。短时间重练按上一次正误分 repeat 和 repair，延迟无提示复测为 retest。skip 计零分且不增加实际作答计数。independentStats 以独立首答中的答对数除以有效样本数，同题只计一次。按首次作答时间保留最早的一次。22 组自动训练同题用 sameTaskId 关联，十道 repeatOf 题在保留题首交满 24 小时后开放，期间再看帮助会推迟开放。

判断推理首次加载时 options 为空。PUT /api/practice/{id} 先发 `{"action":"reason","revision":0,"input":{"verdict":"是","text":"自己的理由"}}`，revision 使用当前记录的版本号。返回 reason 和本轮随机的 choices。刷新不换序，重做重新排列。随后用更新后的 revision 提交 submit，input 为展示字母。不能使用底稿字母。结论和所选理由均正确才得分，自写文本仅留作对照。result.verdictRight、reasonRight 分开给出判断，firstAttempt.optionId 记录初次所选底稿键。错结论附加 ERR04。旧版记录按当时字母回显。

自由题即时订正、带提示答对和看解析后首答都保留 24 小时预约。到期后无提示答对可解除。对记录中能确认的旧版即时订正，读取时恢复预约，下次正常保存时写回，不改首分。历史证据不足时不推断。

QB00034、QB00092、QB00146 采用 -r3 版 ID。匹配送审 ID 按 reviewedId、previousId、id 的优先顺序。旧版本成绩保留在原键，未写入新版。QB00130 的错答 800 无法唯一确定错误类型，errorTypes.wrong 中该项为 null。

当前页面使用 #training。本机 GET /api/practice 返回 items 和 records，题面不附答案。PUT /api/practice/{id} 接收 revision、action 及提交时的 input 字符串。action 为 hint、submit、skip、view 或 retry。初始 revision 为 0，成功后使用响应的新版本，过期请求返回 409。只返回已解锁的提示和提交后的解答。SQLite 表 practice_progress 与离线键 brainsheet-practice-v1 分开保存进度。独立试练文件 dist/trial.html 使用 brainsheet-trial-v3。本机为单人共享库。旧接口 /api/progress 返回 410。

### 历史能力训练（下列 M1–M6 契约已停用）

### 题库与构建（C、A）

`data/exercises.json` 是数组。正式九题沿用[九题底稿](tasks/exercise-source.json)的稳定 ID 和选项，兼容首题 `sym-missing-back` 的历史进度，构建和运行时不引用底稿。练习与正式考点分开计数，考频仍只读 `data/exams/frequency.json`。

- `id` 为全库唯一的英文小写字母开头的稳定 ID，后续可含小写字母、数字或短横线。更换题目版本需换 ID。旧版本进度保留在存储中，读取到页面时过滤。
- `topicId` 引用带关系检验能力的考点。`stage` 用 `initial`、`variant`、`retest` 分别表示初测、变式、复测。每个考点同阶段至多一题。
- `relation` 是关系字符串，如 `{(1,2),(2,1),(2,3)}`。`options` 含三个 `{id,text,feedback}` 对象，选项 ID 在题内唯一。样例使用 A、B、C，顺序不影响 ID。错选反馈必填。`correctOptionId` 指向正确项，保留值 `skip` 表示用户明确选择“不会”。
- `hints` 为按 P1 至 P4 排列的四条非空字符串，初测和复测为空数组。`solution` 为一套标准思路。所有文字使用纯文本。构建校验结构，C、D 负责语义核对。

### 进度（A、E）

`createProgress(exercises)` 在 `#app/core/progress` 中提供异步的 `loadProgress()`、`saveProgress(record)` 和布尔值 `offline`。仅 `file:` 使用独立的 localStorage 键 `brainsheet-coach-v1`。本机页面使用同源 HTTP，失败时不切换存储。SQLite 数据库由服务启动时自动创建，默认在被忽略的 `local/brainsheet.db`，可用环境变量 `BRAINSHEET_DB` 指定测试路径。

| 请求 | 成功响应 |
| --- | --- |
| `GET /api/progress` | 200，记录数组，空库返回 `[]`，不依赖顺序 |
| `PUT /api/progress/:questionId` | 200，返回该题最终存储的单条记录，相同请求重试保留原时间 |

`saveProgress` 接收 `{questionId,maxHint,optionId?}`，将题目 ID 移入 URL，正文仅发 JSON，使用 `Content-Type: application/json`。请求和响应示例如下。

```js
const {loadProgress, saveProgress} = createProgress(db.exercises)
await loadProgress()
await saveProgress({questionId:'sym-missing-back', maxHint:0, optionId:'B'})
// 返回 {questionId:'sym-missing-back', maxHint:0, optionId:'B', submittedAt:毫秒时间戳}
```

- 变式请求提示时省略 `optionId`，首次写 `maxHint:1`，每次只允许增加一级。返回的 `optionId`、`submittedAt` 均为 null。提交必须携带已保存的最高等级，无提示时传 0。未提交的选择只留在页面内。
- 完成全部初测才开放变式。同考点变式首次提交后满 86,400,000 毫秒才开放复测，含边界。提交时间由本机服务或离线浏览器生成。服务端以写事务检查与更新每题唯一记录，不接受分数、提交时间等额外字段。
- 错误响应为 `{error:中文消息}`。400 表示无效 JSON、字段、选项或提示范围，404 表示未知题目或路径，405 表示方法不符，409 表示已锁定、尚未开放或提示进度冲突，413 表示请求体超过 4096 字节，415 表示类型不符，500 表示服务端读写失败。遇到冲突重新读取，其他失败保留操作供重试。

### 页面与计算（B、D、E）

见[画像和推荐字段约定](COACH-PARALLEL.md#contract)及 [A 的接线示例](COACH-PARALLEL.md#integration)。下表为当前九题版操作。首次挂载预读进度，不打开弹窗。

A 的 `createCoach(db,progress,paint,services)` 管理选择、忙碌、锁定、重试及恢复。B 可替换 `src/components/coach.js` 中的 `paintCoach(state)` 和已登记的 `src/styles/coach.css`。训练独立页面 `main#coach` 与 `main#dashboard` 互斥显示，顶栏共用。由 `app.js` 管理 `#training` 地址、历史、入口高亮和 `#coach-return`，返回时恢复原章节、批次、滚动位置与入口焦点。支持直接打开或刷新训练地址。答题区 `#coach-body` 的按钮由 `app.js` 委托给 `dispatch(action,value)`。

| 按钮 data-coach | data-value | 行为 |
| --- | --- | --- |
| open | 无 | 打开并读取，优先恢复已取提示的未交题，其次是到期未交复测，再取其他未交题 |
| question | questionId | 打开可用题或回看已提交题。“下一题”沿用此操作，优先进入到期未交复测 |
| choose | optionId 或 skip | 只更新选择 |
| hint / submit | 无 | 请求下一级提示或保存首答，成功后才显示提示或解析 |
| retry | 无 | 重试原请求，发生冲突时重读 |

`state` 含 `busy,error,offline,sample,total,questions,question,pending,profile,recommendations`。total 为本轮完整题数，包含尚未开放的复测。列表 `questions` 仅包含可打开的题，每项为 `{id,topicId,stage,title,submitted}`。当前题也提供 stage。`pending` 按考点给出 `{topicId,due}`。当前题可能为空，有题时提供题目 ID、考点 ID、标题、关系、选项 ID 与文字、`selected,submitted,submittedAt,maxHint,canHint,hint`。只有提交成功后才提供 `solution,result`。B 在忙碌或失败时禁用答题操作，允许返回和失败重试。

`mount(data,services)` 默认注入 D 的 `grade`、`getHint` 和 `createProfileBuilder(db.exercises)` 返回的 `buildProfile(records)`，仍支持 services 覆盖。保存后重新计算每个考点的均分、最高提示和复测状态。首页 `#coach-count` 显示已提交数与 total，训练页显示当前题得分及所属考点的训练得分。原 `answer` 保持同步。

入口默认注入 E 的推荐服务。初测全部提交后，控制器才生成 `recommendations`。B 的三行画像视图与报告待接入。

### 推荐排序（E）

`#app/core/priority` 导出同步纯函数 `recommend(profile,frequency,now)`，不读存储、不取当前时间。`profile` 为 D 的 `buildProfile(records)` 结果，`frequency` 为原始模拟考频，`now` 为毫秒时间戳，非法时抛错。返回 `{rows,items,optional}`。

- `rows` 覆盖全部训练点，每项为 `{topicId,total,priority}`。`total` 是五年模拟题数之和；考频缺失为 `null`，有效零题为 `0`。`F = 100 × total ÷ 全库最大五年合计`，`priority = F × (1 − score/100)`。分母遍历全库全部考点；未测、缺考频或全库最大值为 0 时 `priority` 为 `null`，不冒充 0。
- `items` 与 `optional` 每项为 `{topicId,questionId,stage,reason}`，`reason` 为中文纯文本并标注模拟口径。初测未完成时两组为空。先取 `due` 非空、`now >= due` 且复测未提交的考点，再取初测错误且变式未提交的薄弱项；初测正确的考点只进 `optional`。组内按未舍入的 `priority` 降序，同分按 `topicId` 升序，无分置后。`items` 最多三条，不凑满，已提交题不重复推荐。
- 页面在 `src/components/recommendations.js` 渲染右侧“待掌握知识点”。`#recommend` 容器默认展示前三项，`#recommend-toggle` 展开为全部 32 个考点并把列表限制在原高度内滚动，因此左侧知识卡高度不变。推荐项带 `data-coach="question"` 与 `data-value=questionId`，同时带 `data-open-coach` 让 `app.js` 进入独立训练页并定位到对应题目；未开放考点使用 `data-open=topicId` 打开考点详情。
- `app.js` 直接注入 `recommend`，仍允许 services 覆盖。D 的画像为未作答题目保留 questionId。入口使用同一份画像，并在挂载后调用 `dispatch('open')` 预读记录，使首页摘要在保存与刷新后一致。首页复用控制器的推荐结果。

### 复验（E）

用 Node.js 24 执行 `node --test tests/coach-progress.test.js`。测试通过 `createAppServer({filename,exercises,now})` 注入临时库、测试题和时钟，监听本机随机端口。写失败用临时库触发器模拟。另用独立数据库运行 `npm start`，从顶栏提交初测和变式，重启同一数据库后核对选择和时间。再用独立浏览器配置断网打开构建文件，检查收藏和训练独立恢复。完整九题、实际隔日复测和真实试用按[任务书](COACH-MVP.md)另验。

<a id="ai-agent" name="ai-agent"></a>

## 6　模型配置与 AI 轻解析（前端 + 可选本机代理）

右上角用户图标菜单仅包含 `data-key-open`（模型配置），该弹窗只管理模型参数，不包含聊天框；原 `data-agent-open` 通用 AI 助手入口已移除。知识点详情只保留原 `data-ai`（AI 解析）入口，不再生成 `data-topic-ai` 或额外“AI 详解”按钮。打开后保留原“AI 实时解析”页面：`ask(id,q)` 同步返回本地结果并立即显示；若已保存模型配置，`lightAsk({topicId,question,signal,onStart,onText})` 再以当前知识点上下文流式追加“AI 轻解析”到 `#ai-result`。关系校验、格式残缺、空输入和越界问题不调用模型，打开页面时也不会自动请求模型。原 AI 详解弹窗、Agent 循环与 Skill 引擎仍保留在代码中，当前界面不再提供“AI 详解”弹窗入口（全局学习与使用助手见第 8 节）；模型配置页的“AI 解析使用”标记对应最近保存的配置。相关源码在 `src/ai/`、`src/components/ai.js`、`src/components/dialog.js`、`src/core/ai-controller.js` 和 `src/styles/ai.css`，完整说明见 [AI Agent 与 SKILL 运行时](AI-AGENT.md)。

- **KeyStore**：`createKeyStore({indexedDB,fetchImpl,adapterFactory,localProxy=false,now})` 提供 `save(input)`、`get(provider)`、`list()`、`remove(provider)`。只使用 IndexedDB `brainsheet-ai` / `keys`；`save` 先调用模型列表接口验证，失败不写存储，错误文本移除 Key。`localProxy` 原样传给适配器。
- **适配器**：`createAdapter({provider,apiKey,baseUrl,model},{fetchImpl,localProxy=false})` 返回 `{listModels,streamChat}`。`streamChat({model,system,messages,tools,signal,onText,maxTokens})` 返回 `{role:'assistant',content,toolCalls}`；`maxTokens` 可选，OpenAI 兼容写入 `max_tokens`，Anthropic 用作 `max_tokens`。OpenAI 兼容厂商统一访问 `/chat/completions`，Anthropic 访问 `/v1/messages`；Key 仅放在认证请求头。`localProxy:true` 且厂商为 `alibaba-token-plan-cn`、地址仍是预设值时，请求基础地址自动改为同源 `/api/ai/alibaba-token-plan-cn`；自定义地址保持直连；`localProxy:false` 使用默认地址时返回需通过 `npm start` 的错误。
- **Skill 引擎**：`createSkillEngine({cdnUrl,fallback,fetchImpl,now,ttlMs})` 提供 `load({force})`、`refresh()`、`getSystemPrompt({context,task,skillIds}={})`、`listTools(skillIds)`、`callTool(name,args)`、`status()`。清单是 JSON 数据，支持内联 `instructions`、`url` 文本或 `mcp.url` MCP 服务；构建时 `#skills-baseline` 嵌入基线数据，`#ai-config` 保存 CDN 地址，本机服务提供 `/skills/manifest.json`。`getSystemPrompt` 可选传入已格式化的知识点上下文；`task` 为 `{heading,intro}` 可覆盖任务标题与说明；`skillIds` 非空时只注入指定 Skill（远程清单缺失时从离线基线补齐），`listTools(skillIds)` 只返回这些 Skill 的 MCP 工具。默认不传 `skillIds` 时保持原有全部 Skill 注入行为。
- **知识点上下文**：`buildTopicContext(db,id)` 支持正式考点、补充卡或专题 ID，返回 `{kind,id,title,subject,chapterId,chapterName,topic|members,comparison,summaries,relationExample,quickPrompts}` 或 `null`；`formatTopicContext(context,{mode})` 返回带 `<knowledge_point_context>` 边界与回答范围约束的纯文本，`mode` 默认“单个知识点 AI 详解”，AI 轻解析传入“单个知识点 AI 轻解析”。上下文只包含当前知识点、直接对比、易混内容和所属归纳，不读取其他章节条目。
- **AI 轻解析**：`createLightExplainer({keyStore,adapterFactory,fetchImpl,localProxy=false})` 返回 `{explain}`。`explain({question,context,signal,onStart,onText})` 读取最近保存的模型配置；未配置时返回 `null` 且不发请求；已配置时用 `formatTopicContext(context,{mode:'单个知识点 AI 轻解析'})` 构造单轮、无工具的系统提示词，流式调用所选模型并返回 `{text,provider,model}`。错误文本沿用适配器脱敏。
- **Agent**：`createAgent({keyStore,skillEngine,adapterFactory,fetchImpl,localProxy=false,maxSteps})` 的 `run({providerId,model,messages,context,task,skillIds,maxTokens,signal,onEvent})` 先强制刷新 SKILL、生成系统提示词（`context` 存在时附带当前知识点或模拟考试任务上下文），再流式调用模型、执行 MCP 工具并循环，返回 `{text,messages,steps,skills}`。事件类型为 `skills`、`delta`、`tool`（`start` / `done` / `error`）。除保留的原 AI 详解弹窗外，模拟考试编题使用 `task`、`skillIds` 与 `maxTokens` 调用同一 Agent 单例。
- **本机代理**：仅 `scripts/server.mjs` 的 `npm start` 模式提供，且只在 `127.0.0.1` 监听。`GET /api/ai/alibaba-token-plan-cn/models` 与 `POST /api/ai/alibaba-token-plan-cn/chat/completions` 分别转发到固定上游 `https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1` 的 `/models` 与 `/chat/completions`。要求 `Authorization: Bearer ...`，拒绝非本机 Host（仅 `localhost`、`127.0.0.1`、`[::1]`）、跨 `Origin`、其他路径/方法、查询参数、非 JSON 或超过 1 MiB 的对话请求（403/404/405/413/415），错误为 `{error:中文消息}`。上游状态、`Content-Type` 与响应体（含 SSE）原样透传，不复制 Cookie 等无关头；上游网络失败返回 502，等待响应头超时返回 504。代理不写请求日志、不落盘、不保存 Key。`createAppServer({...,aiProxyFetch,proxyTimeoutMs})` 可注入测试上游与超时。
- **构建**：`buildPage({smoke,exercises,skillCdn,localProxy=false})` 嵌入 `data/skills.json` 与 AI 配置（`#ai-config.localProxy`）。`scripts/server.mjs` 生成页面时传 `localProxy:true`，离线 `npm run build` 默认保持 `false`。可用 `BRAINSHEET_SKILL_CDN` 指定默认 CDN 地址。页面首屏不请求 AI 网络，IndexedDB、CDN、MCP 与模型/代理请求只在打开相关功能后发生。


<a id="mock-exam" name="mock-exam"></a>

## 7　模拟考试

模拟考试入口位于 `src/components/shell.html` 的“章节学习进度”区域“能力状态”原位置（`data-exam="open"`），弹窗为 `#exam-dialog` / `#exam-body`。控制器 `createExamController({agent,keyStore,openKeys,notify,getStorage,document,now,maxTokens,questionBank,loadSources})` 在 `src/core/exam-controller.js`，纯渲染在 `src/components/exam.js`，数据与判分在 `src/core/mock-exam.js`，样式登记在 `scripts/build.mjs` 的 `exam.css`。

- 存储：仅使用 localStorage 键 `brainsheet-mock-exams-v1`，值为试卷记录数组；不改写能力训练存储或进度接口。读取失败或写入失败时保留内存状态并提示降级。
- 记录：`{id,name,createdAt,updatedAt,status,paper,answerIndex,process,answers,lastQuestionId,declinedAt,startedAt,lastExitedAt,submittedAt,result,exits}`。`name`/`id` 格式为 `YYYY-MM-DD-NN`，序号按同一天已有最大序号递增。`status` 为 `composing`、`failed`、`ready`、`in_progress` 或 `submitted`。
- 题库素材：离线页把 `practice-data` 与 `db.references` 合并为 `questionBank`；本机服务模式通过同源 `GET /api/exam-sources?seed=<试卷编号>&count=11` 取得素材，服务端从 598 道训练题与 68 道主观题中分层选取，返回 `{sources}`。`selectExamSources(questions,{count,seed})` 最多返回 20 道，默认 11 道，包含 `id`、题型、模块、题干、选项、答案、`answerText`、解析和可选难度/分值；同一训练路径只取一题。题库存放和来源题号不进入训练进度接口。
- 编题：新建或重试时读取最近保存的模型配置（`updatedAt` 最大），把题库素材写入 `<exam_source_questions>` 任务上下文，并要求模型按 Skill 6.5 节改写题型、填写 `sourceQuestionId`。题库素材达到 11 道时，使用 `buildExamSectionPrompt` 分别生成逻辑符号、填空、计算、证明四部分，`Promise.all` 并行调用 Agent，每部分 `maxTokens` 上限 4096；返回后按固定分值 `2+2 / 2+2+2 / 4+5+7 / 4+5+5` 合并为 11 题 / 40 分。题库不足时回退到单次完整试卷请求。随后经 `agent.run({providerId,model,messages,context,task,skillIds:['tdxl-discrete-math-question-writer'],maxTokens,signal,onEvent})` 编题。同一时间只允许一个编题任务，重复点击返回提示而不增加试卷或重复请求。`process` 保存阶段提示 `stage`、内部事件、流式 `partial`、最终 `raw`、错误与取消状态；重新加载时未完成的 `composing` 记录转为可重试的 `failed`。界面的编题中视图只渲染旋转动画和面向用户的 `stage` 提示，不展示 SKILL 名称、后台工具步骤或 `partial`/`raw` 原始输出。
- 解析：`parseExamPaper(raw,{name,now})` 从纯 JSON 或代码围栏/前后说明中提取对象，返回 `{paper,answerIndex}`。题目支持 `single`、`multiple`、`integers`、`short`、`written`，每题有稳定 `id`、分值、参考答案，改编题保留可选 `sourceQuestionId`；`answerIndex[questionId]` 独立保存答案、可接受等价答案、解析与评分标准。试卷 `note` 强制包含“自编/模拟练习”口径，不包含密钥或 HTML 注入。
- 状态与评分：`ready → in_progress`（开始）、`in_progress → in_progress`（退出记录 `exits`）、`ready/in_progress → submitted`（交卷）、`submitted → ready`（重考，保留试卷与答案索引，清空作答、结果、退出记录与考试时间字段）。`ready` 阶段拒绝开始写入 `declinedAt`。`gradeExam(record,now)` 按试卷分值计分：选择与整数填空自动判分；`short` 先按接受答案自动对照，可通过 `selfScoreExamRecord(record,questionId,fraction)` 以 0、0.5、1 调整自评；`written` 未自评时状态为 `pending` 且暂不计分，自评后按 `ceil(score × 0.5)` 或 0/满分计分。结果包含总分、客观题得分、简答题与计算/证明自评得分、正确题数、待自评与未作答题号、逐题 `items`。
- 渲染契约：试题、选项、答案、解析、错误和用户输入全部转义或按文本写入；编题过程不向用户回显原始 JSON；作答页 `#exam-practice` 复用 `pb-*` / `coach-*` 样式，按钮动作使用 `data-exam-action`（`new`、`start`、`decline`、`exit`、`retake`、`delete`、`pick`、`prev`、`next`、`jump`、`submit`、`self-score`、`result`、`back`、`retry`、`cancel-compose`、`view-compose`、`close`）。右上角关闭按钮固定使用 `data-exam-action="close"`：列表视图关闭弹窗；其余子页面均返回模拟考试列表并保持弹窗打开，其中作答视图触发退出记录，确认开始视图写入 `declinedAt`。点击弹窗外空白处（事件目标为 `#exam-dialog`）不自动关闭弹窗；按 Esc 仍通过原生 `close` 事件保存退出或暂缓开始记录。已完成试卷列表卡片在“查看成绩与解析”右侧提供 `data-exam-action="retake"` 的“重考”按钮。模拟考试弹窗标题栏还提供 `data-exam-action="delete"` 的删除按钮：仅在非列表子页面显示，确认后从 `records` 中移除当前记录并写回本地存储，连带清除试卷、答案索引、编题过程、作答、成绩、退出记录和来源映射；题库、能力训练存储与进度接口不受影响。编题中删除会中止当前编题请求，列表页隐藏删除按钮。


<a id="assistant" name="assistant"></a>

## 8　全局 AI 助手浮窗

全局浮窗位于 `src/components/shell.html` 的 `#assistant-widget`，包含 `#assistant-panel`、`#assistant-toggle`、`#assistant-close`、`#assistant-messages`、`#assistant-quick`、`#assistant-key-note`、`#assistant-form`、`#assistant-input`、`#assistant-send`。样式在 `src/styles/assistant.css` 并登记于 `scripts/build.mjs`；纯解析与动作表在 `src/components/assistant.js`，控制器在 `src/core/assistant-controller.js`，由 `src/core/app.js` 在挂载末尾创建。

- `createAssistantController({agent,keyStore,openKeys,notify,actions,getContext,document})` 读取最近保存的模型配置，使用 `skillIds:['platform-learning-assistant']`、`maxTokens:1600` 调用全局 Agent；上下文为 `<assistant_context>`（当前页面、当前看板模式和可用动作标记），不读取或修改训练/模拟考试存储。
- 动作表 `ASSISTANT_ACTIONS` 仅包含 `board`、`pairs`、`training`、`recite`、`exam`、`guide`、`saved`、`profile`、`keys`。快捷按钮使用 `data-assistant-jump`；模型回答中的 `[[action:<id>]]` 由 `parseAssistantReply` 过滤并渲染为按钮，未知动作被丢弃，流式未闭合标记不显示。点击动作调用 `app.js` 提供的现有入口，`keys` 调用 `aiController.openKeys()`；模型本身不修改进度、试卷或收藏。
- 未配置模型时输入框和发送按钮禁用，`#assistant-key-note` 显示配置入口；快捷按钮仍可使用。打开浮窗不会自动请求模型，只有用户发送消息后才调用 `agent.run`；模型返回文本全部使用 `textContent` 渲染，不按 HTML 插入。错误与中止分别显示脱敏提示和“已停止回答”。
- 助手 Skill `platform-learning-assistant` 规定学习教练回答方式、平台功能地图、动作标记白名单（最多 2 个）以及不得虚构进度、真题信息或声称已代替用户操作。CDN 未包含该 Skill 时自动从离线基线补齐。
