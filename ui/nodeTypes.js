// Field keys are stable across label changes. Free text here never creates world facts or links.
const forms = {
  设定: {
    title:'设定名称', art:'设定示意与参考图', body:'设定详述', hint:'说明这条设定如何运作、从何而来，以及它对世界的影响…',
    fields:[
      ['settingType','设定类别','例如，魔法体系、风俗、律法'],
      ['scope','适用范围','适用的对象、时间或地域'],
      ['rule','核心规则','通常会发生什么？','wide'],
      ['exception','限制与例外','何时失效，需要付出什么代价？','wide']
    ], summary:['rule','settingType','scope']
  },
  人物: {
    title:'人物名称', art:'人物立绘与参考图', body:'人物小传', hint:'记录人物的来历、经历与转折…',
    fields:[
      ['identity','身份与职业','例如，灯塔守望人'],
      ['affiliation','所属势力','组织、家族或阵营'],
      ['aliases','别名','多个名字用逗号分隔']
    ], summary:['identity','affiliation']
  },
  地点: {
    title:'地点名称', art:'地图、场景与参考图', body:'地点沿革与见闻', hint:'记录这里的来历、日常景象、重要变迁与传闻…',
    fields:[
      ['placeType','地点类型','例如，港口、遗迹、城邦'],
      ['region','所在区域与方位','位于哪里，与何处相邻？'],
      ['ruler','管辖势力','谁在管理这里？'],
      ['landmarks','地标与资源','醒目的建筑、物产或交通要道'],
      ['terrain','地貌与环境','地形、气候、生态与居住条件','wide']
    ], summary:['placeType','region','terrain','landmarks']
  },
  组织: {
    title:'组织名称', art:'徽记与参考图', body:'组织沿革与运作', hint:'描述组织的起源、权力结构、内部矛盾与对外关系…',
    fields:[
      ['orgType','组织性质','例如，议会、商会、教团'],
      ['base','总部与活动范围','根据地或势力范围'],
      ['leader','负责人','领袖、代表或决策机构'],
      ['members','核心成员','主要成员与分工'],
      ['mission','宗旨与目标','共同信念、当前诉求与行动方向','wide']
    ], summary:['mission','orgType','leader','base']
  },
  事件: {
    title:'事件名称', art:'现场与参考图', body:'事件经过', hint:'按发生顺序记录关键行动、转折与各方反应…',
    fields:[
      ['when','发生时间','世界历、年代或相对时间'],
      ['where','发生地点','事件发生的场所或区域'],
      ['participants','参与人物与势力','谁参与了这件事？','full'],
      ['cause','起因','导火索与背景','half'],
      ['impact','结果与影响','直接后果与后续变化','half']
    ], summary:['when','where','impact','participants']
  },
  灵感: {
    title:'灵感标题', art:'灵感素材与参考图', body:'灵感展开', hint:'写下最初的画面、对白、联想和可以继续尝试的方向…',
    fields:[
      ['spark','灵感来源','触发想法的场景、作品或片段'],
      ['ideaStage','整理状态',['待整理','构思中','已采用','暂存']],
      ['useFor','可用场景','角色、情节或世界设定'],
      ['keywords','关键词','用逗号分隔，便于查找'],
      ['ideaCore','核心想法','用一句话记下最打动你的部分','wide']
    ], summary:['ideaStage','ideaCore','useFor','keywords']
  },
  问题: {
    title:'问题内容', art:'线索与参考图', body:'推敲过程与结论', hint:'记录候选解释、支持或反对的理由、待验证的部分和最终结论…',
    fields:[
      ['questionState','处理状态',['待解答','待核实','已有答案','暂时搁置']],
      ['priority','优先级',['高','中','低']],
      ['background','问题背景','为什么需要回答这个问题？','wide'],
      ['clues','已知线索与疑点','已有依据、限制条件或矛盾之处','wide']
    ], summary:['questionState','priority','background','clues']
  },
  图片: {
    title:'图片名称', art:'图片列表', body:'画面描述与备注', hint:'记录构图、色彩、关键细节，以及这组图的使用说明…',
    fields:[
      ['imageUse','图片用途','立绘、场景、道具或氛围参考'],
      ['credit','作者与出处','作者、作品或来源地址'],
      ['imageTags','图像关键词','主体、风格、色彩'],
      ['rights','使用范围','授权情况或使用限制']
    ], summary:['imageUse','imageTags','credit']
  }
}

export const types = Object.keys(forms)
export function definition(kind) {
  return Object.hasOwn(forms, kind) ? forms[kind] :
    { title:'标题', art:'参考图', body:'正文', hint:'', fields:[], summary:[] }
}

export function cardSummary(node) {
  if (node.kind === '人物' && node.traits?.trim()) return node.traits
  const spec = definition(node.kind)
  const parts = spec.summary.map(key => node.details?.[key]?.trim()).filter(Boolean)
  const fallback = spec.fields.find(([key]) => node.details?.[key]?.trim())
  return parts.slice(0, 2).join(' · ') || node.body || (fallback ? node.details[fallback[0]] : '')
}

export function searchableText(node) {
  const values = definition(node.kind).fields.map(([key]) => node.details?.[key])
  return [node.title, node.kind, node.body, node.kind === '人物' && node.traits, ...values].filter(Boolean)
}
