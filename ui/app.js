// The entry point wires the desktop host, workspace and feature controllers.
import { initStudio } from './studio.js'
import { initUI, notice, $ } from './ui.js'
import { createDesktopBridge } from './desktopBridge.js'
import { Workspace } from './workspace.js'
import { WorldFiles } from './worldFiles.js'
import { EditorCommands } from './editorCommands.js'
import { bindMenu, context } from './canvasMenu.js'
import { render, initCanvas, freeSpot, sizeOf, discussionSpot, fit, dropTarget, centerOn, focusImpact, locateWorkNode,onlyRelated,followEvent } from './canvas.js'
import { initImages } from './images.js'
import { openMap } from './mapView.js'
import { initAssistantMenu } from './assistantMenu.js'
import { openWorks } from './works.js'
import { initTimeDock } from './timeDock.js'
import { initOnboarding } from './onboarding.js'
import { initMaterials } from './materials.js'
import { initRoundTrip } from './roundtripView.js'
import { initDiscussion } from './discussionView.js'
import { initLiveLink } from './liveLink.js'
import { initAssistantSetup } from './setupView.js'
import { openBranch, startBatch } from './branchView.js'
import { connectInputs, inputHistory } from './connections.js'

function connect(host) {
  initUI()
  const bridge = createDesktopBridge(host,reply => workspace.flushClose(reply))
  const {rpc} = bridge
  const warn = e => notice('操作未完成 · ' + e.message,true)
  const onboarding = initOnboarding()
  const workspace = new Workspace({rpc,warn,render,fit,onboarding})
  const current = () => workspace.active
  const {commit,dirty} = workspace.session
  const editor = new EditorCommands(workspace)
  const addNode = editor.addNode.bind(editor)
  const editNode = editor.editNode.bind(editor)
  workspace.workCanvas={freeSpot,locate:locateWorkNode,edit:editNode}
  const branchApi = {current,commit,addNode,centerOn,editNode,focusImpact}

  new WorldFiles(workspace).bind()
  const reviewCandidate = initRoundTrip({current,rpc,commit})
  const agentApi={rpc,current,session:workspace.session,reviewCandidate,addNode,freeSpot,sizeOf,fit,workspace}
  initAssistantSetup(agentApi)
  initLiveLink(agentApi)
  const materials={current,rpc,commit,addNode,freeSpot,fit,pin:(kind,id)=>workspace.studio.pin(kind,id)}
  initMaterials(materials)
  initDiscussion({current,rpc,commit,discussionSpot,addNode,centerOn})
  initImages({current,target:dropTarget,rpc,commit,addNode,freeSpot,fit,refresh:w => workspace.openWorld(w)})
  initAssistantMenu(current)
  $('workHub').onclick = () => openWorks(workspace)
  const mapApi = {current,rpc,session:workspace.session,commit,enter:id=>editor.enter(id),reviewCandidate}
  const studio=initStudio({workspace,current,rpc,commit,fit,editNode,locate:locateWorkNode,onlyRelated,followEvent})
  workspace.studio=studio
  studio.source=materials.materials
  mapApi.pin=studio.pin
  const time = initTimeDock({...mapApi,addNode,freeSpot,centerOn,locate:locateWorkNode,paintSheets:studio.paintSheets,followEvent,
    remove:id=>editor.removeNodes(new Set([id])),
    map:(id,version)=>openMap(mapApi,version,id)})
  Object.assign(mapApi,{time,centerOn})
  editor.time = time
  studio.time=time
  $('map').onclick = () => openMap(mapApi)
  $('roadSelected').onclick=()=>{
    const {view,graph}=current()
    const ids=[view.selected,...view.others].filter(id=>graph.nodes.some(n=>n.id===id))
    const target=graph.maps.findLast(m=>ids.every(id=>m.features.some(f=>f.node===id&&f.type==='point')))
    if(!target)return notice('请先在同一张地图上为所选对象放置点位。')
    openMap(mapApi,target.id,null,ids)
  }
  initCanvas({
    dirty,time,studio,node:editNode,edge:edge => editor.editEdge(edge),
    work:(work,setting)=>openWorks(workspace,null,{work,setting}),
    context:(e,node) => context(e,node,editor,branchApi),
    fold:(group,collapsed) => editor.fold(group,collapsed),
    summary:links => editor.summary(links),
    enter:id => editor.enter(id),
    promote:ids => editor.promote(ids),
    move:(positions,detach) => editor.move(positions,detach),
    group:(ids,mode) => editor.group(ids,mode),
    history:records => inputHistory(records,current().graph),
    branch:id => openBranch(branchApi,id),
    batch:(nodes,links) => startBatch(branchApi,nodes,links),
    combine:(nodes,links,target,point) => connectInputs(current(),nodes,links,target,point,commit,addNode,
      prepared => startBatch(branchApi,nodes,links,point,prepared))
  })
  workspace.bind()
  editor.bind()
  bindMenu(editor,workspace)
  workspace.home().then(bridge.ready)
  return workspace.newWorld.bind(workspace)
}
export const createWorld = connect(window.chrome.webview)
