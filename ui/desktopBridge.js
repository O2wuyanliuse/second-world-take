// Transport and receipt matching only. Application code owns close/flush policy.
export function createDesktopBridge(host,flushClose) {
  const pending = new Map()
  let token = 0
  function rpc(op, input = {}, file = null) {
    return new Promise((resolve, reject) => {
      const message = { op, token:++token, ...input }
      if (input.documents?.length && JSON.stringify(message).length > 63000000)
        throw new Error('本批资料连同正文过大，请减少勾选项，分批导入。')
      if (input.uploads?.length && JSON.stringify(message).length > 63000000)
        throw new Error('本次图片数据过大，请移除部分新图片，分次添加。')
      if ((op === 'markdown' || op === 'contextJson') && JSON.stringify(message).length > 63000000)
        throw new Error('导出内容过大，请选择较少的节点分次导出。')
      if ((input.graph || input.review) && !input.documents?.length && !input.uploads?.length &&
          JSON.stringify(message).length > 63000000) throw Error('本次修改过大，请减少内容并分批提交。')
      if (file) {
        if (!host.postMessageWithAdditionalObjects)
          throw new Error('当前运行环境不支持拖放备份，请在首页点「从备份恢复」。')
        host.postMessageWithAdditionalObjects(message,[file])
      } else host.postMessage(message)
      pending.set(message.token, { resolve, reject })
    })
  }

  host.addEventListener('message', e => {
    if (e.data === 'flush') return flushClose(op => host.postMessage({op}))
    const { token, error, result } = e.data
    const job = pending.get(token)
    if (!job) return
    pending.delete(token)
    if (error) job.reject(new Error(error))
    else job.resolve(result)
  })

  return {rpc,ready:() => host.postMessage({op:'ready'})}
}
