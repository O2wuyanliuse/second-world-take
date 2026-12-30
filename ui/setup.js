// Only fixed choices and bounded numeric versions cross into the copyable setup instructions.
// Notice acknowledgement and local preferences never confer permission to access a world.
export const noticeVersion = 6
export const settingsKey = 'swt.assistant.setup'
export const clients = {
  other:'我选择的其他工作台',codex:'Codex',harness:'DeepSeek Harness',
  workbuddy:'WorkBuddy',zcode:'ZCode',qwenGo:'千问 Go（内置模式）',doubao:'豆包',
  office:'千问办公',code:'WorkBuddy Code',chat:'豆包工作'
}
export const modes = {
  manual:'通用往返 · 我手动复制粘贴',
  tools:'工具协作 · 助手调用 SWT 工具',
  direct:'直接协作 · 从 SWT 发起任务'
}
export const sessions = {fresh:'新建专用会话',existing:'已有会话（需单独确认）'}
const places = {program:'Program Files 内的程序目录',local:'本机应用数据区的程序目录',folder:'本次解压或启动的程序目录'}

export function options(raw) {
  const pick = (list,key,fallback) => typeof key === 'string' && Object.hasOwn(list,key) ? key : fallback
  return {client:pick(clients,raw?.client,'other'),mode:pick(modes,raw?.mode,'manual'),
    session:pick(sessions,raw?.session,'fresh')}
}

export function readSettings() {
  try {
    const raw = JSON.parse(localStorage.getItem(settingsKey))
    if (!raw) return {}
    if (raw.version !== noticeVersion) return {changed:true}
    return {acknowledged:true,preferred:raw.preferred ? options(raw.preferred) : null}
  } catch { return {warning:'无法读取本机设置。请重新阅读告知，仍可使用离线功能。'} }
}

export function writeSettings(preferred) {
  const record = {version:noticeVersion,preferred:preferred ? options(preferred) : null}
  localStorage.setItem(settingsKey,JSON.stringify(record))
}

export function environment(info) {
  const platform = info?.windows64 === true ? 'Windows x64' : '系统待核对'
  const folder = places[typeof info?.location === 'string' && Object.hasOwn(places,info.location) ? info.location : 'folder']
  const format = info?.format === 23 ? ' · 格式 23' : ''
  return [platform,'SWT v1.0 RC12'+format,folder].join(' · ')
}

export function versionLabel(raw) {
  return typeof raw === 'string' && /^\d{1,5}(\.\d{1,5}){3}$/.test(raw) && raw !== '0.0.0.0' ? raw : '待核对'
}

export function routeNote(mode) {
  if (mode === 'tools') return '支持 DSH 专用会话，也可用「连接当前对话」生成独立 MCP 协作项目。请先核对所选工作台能否使用本机标准输入输出工具，不要自动写入客户端配置。'
  if (mode === 'direct') return 'DeepSeek Harness 可跟随新会话模型。Codex CLI 需另行核对模型、登录和服务可用性。其他工作台尚未联调，不要启动客户端或更改配置。'
  return '无需安装适配器。在画布里用「AI 往返」整理材料，预览并手动复制提问，再把回复粘回 SWT。'
}

export function instructions(raw,info,version) {
  const {client,mode,session} = options(raw)
  const target = clients[client]
  const manual = mode === 'manual'
  const steps = mode === 'direct' ? '只列出后续联调条件，到此停止。' : manual
    ? '用虚构示例演示复制提问、粘贴回复、核对候选。无需改动程序配置，也不需要单独购买 API 服务。'
    : '请核实双方版本和官方支持的入口。列出依赖、启动方式、项目级配置位置和最小权限。缺少接口时停在说明，不要自行创建服务或绕过限制。'
  const check = mode === 'direct' ? '本次不做实机检查，也不需要提供本机路径。' : manual
    ? '先在本地用“岚港，地点”做复制、粘贴演练，不发消息。'
    : '如双方都已支持，先用虚构节点“岚港，地点”做无模型能力检查。报告实际可用项、未验证项和失败原因。'
  return [
    '请帮我核对 SWT 和'+target+' 的协作方式。先给方案，等我确认后再做改动。',
    environment(info)+'。准确位置由我在本机指定，不要搜索我的目录。',
    '目标工作台为'+target+'，客户端文件版本'+versionLabel(version)+'。希望使用'+modes[mode]+'，'+sessions[session]+'。',
    session === 'existing' ? '不要读取旧对话。先说明原会话已有上下文的影响，等我在客户端亲自选择。' : '新会话不要继承其他对话或项目的上下文。',
    '一、核对能力\n'+routeNote(mode)+steps,
    '二、范围与确认\n只限我另行指定的单个练习项目。当前没有任何资料读取或发送授权。不要访问真实世界库、原稿、附件、其他项目和私人会话。只交回候选，不改正式设定。',
    '我会自行登录，不索要或输出任何密钥、令牌或密码。更改配置、安装依赖、授予权限、消耗额度的测试每项都先征求我同意。实际费用由外部服务决定。',
    '三、验证\n'+check+' 若需要调用模型，先停下并说明预计用量和未知费用。',
    '四、还原\n改动前列出原值并由我在本机备份。失败或取消时停用本次新增的连接，撤销新增权限，按备份还原改动项，保留其他配置。说明如何验证已还原。没有可用接口时回到手动往返。'
  ].join('\n\n')
}
