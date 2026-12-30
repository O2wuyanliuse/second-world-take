import assert from 'node:assert/strict'

function contrast() {
  const ctx = document.createElement('canvas').getContext('2d', {willReadFrequently:true})
  const roots = document.querySelector('dialog[open],#assistMenu:popover-open,#moreMenu:popover-open') || document.querySelector('#app')
  const failed = new Set()
  let total = 0
  function lum() {
    const [r,g,b] = Array.from(ctx.getImageData(0,0,1,1).data).map(v => v/255)
      .map(v => v<=0.04045 ? v/12.92 : ((v+0.055)/1.055)**2.4)
    return 0.2126*r+0.7152*g+0.0722*b
  }
  for (const el of roots.querySelectorAll('*')) {
    if (!el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) || !el.offsetWidth || el.matches(':disabled,option')) continue
    if (![...el.childNodes].some(c => c.nodeType===3 && c.nodeValue.trim()) && !el.matches('input:not([type=checkbox]),textarea,select')) continue
    if (el.closest('#hero:not(.plain)') && !el.closest('button')) continue
    const colors = []
    for (let parent=el;parent;parent=parent.parentElement) colors.unshift(getComputedStyle(parent).backgroundColor)
    ctx.clearRect(0,0,1,1)
    for (const c of colors) {
      ctx.fillStyle=c
      ctx.fillRect(0,0,1,1)
    }
    const bg = lum()
    ctx.fillStyle = getComputedStyle(el).color
    ctx.fillRect(0,0,1,1)
    const fg = lum()
    const ratio = (Math.max(fg,bg)+.05)/(Math.min(fg,bg)+.05)
    total++
    if (ratio<4.5) failed.add([el.parentElement.className,el.tagName,el.id||el.className,ratio.toFixed(2),bg.toFixed(2)].join(' '))
  }
  return [total,...failed]
}
const click = (p,name) => p.getByRole('button',{name,exact:true}).first().click()
let pending = 0
async function shot(p,scene) {
  await p.mouse.move(2,2)
  await p.waitForTimeout(90)
  const [total,...bad] = await p.evaluate(contrast)
  pending+=bad.length
  console.log(scene,total,bad)
  await p.screenshot({path:'build/'+(process.argv.includes('--ink-contrast') ? 'ink' : 'parchment')+'-'+scene+'.png'})
}

async function sources(p) {
  const manuscript = text => ({name:'潮汐.txt',mimeType:'text/plain',buffer:Buffer.from(text)})
  const story = '第一章　灯塔\n沈舟说：“今夜我守灯。”\n码头的船已经靠岸了。'
  await p.click('#materials')
  await p.setInputFiles('.materials-bar input:not([webkitdirectory])',[manuscript(story)])
  await p.waitForSelector('#buttons .primary:enabled')
  await shot(p, 'import')
  await click(p,'导入 1 份')
  await p.click('#materials')
  await p.waitForSelector('.evOpen')
  await shot(p, 'materials')
  await click(p,'整理人物与设定')
  await p.waitForSelector('.outlineRow')
  await shot(p, 'outline')
  await click(p,'核对设定与关系')
  await p.waitForSelector('.crossList')
  await click(p,'调整范围')
  await shot(p,'scope')
  await click(p,'开始核对')
  await p.waitForSelector('.crossItem')
  await shot(p,'cross')
  await click(p,'返回')
  await click(p,'返回资料库')
  await p.waitForSelector('.evOpen')
  await p.click('.evOpen')
  await p.locator('.evLine').filter({hasText:'今夜'}).click()
  await p.fill('.evSide textarea','沈舟今夜负责守灯')
  await shot(p,'reader')
  await click(p,'保存引用')
  await p.waitForSelector('.evCard')
  await shot(p,'claims')
  await click(p,'回到画布')
  await p.click('#materials')
  await p.waitForSelector('.revOpen')
  await p.click('.revOpen')
  await p.setInputFiles('.revBar input',manuscript('楔子\n' + story))
  await p.waitForSelector('.revList button')
  await shot(p,'revision')
  await p.click('#dismiss')
  await p.click('#materials')
  await p.locator('.sourceText section').first().click()
  await p.waitForSelector('.simFind')
  await p.locator('.simFind').first().click()
  await p.waitForSelector('.simArea')
  await shot(p,'similar')
  await p.click('#dismiss')
}

async function assistant(p) {
  await p.click('#assistHub')
  await shot(p,'assistant')
  await p.click('#roundtrip')
  await p.waitForSelector('.rt')
  await shot(p,'review')
  await p.click('#dismiss')
  await p.click('#assistHub')
  await p.click('#discussion')
  await p.waitForSelector('.ds')
  await shot(p,'discussion')
  await p.click('#dismiss')
  await p.click('#assistHub')
  await p.click('#assistantSetup')
  await p.waitForSelector('.setup')
  await shot(p,'setup')
  await p.click('#dismiss')
}

export async function legible(p,calls) {
  p.setDefaultTimeout(5500)
  const ink = process.argv.includes('--ink-contrast')
  await p.click('#hero .create')
  await p.fill('#fields input:not([type=file])','浅湾灯塔')
  await p.click('#buttons .primary')
  await click(p,'跳过引导')
  await p.click('#moreHub')
  await p.click('#appearance')
  await click(p,ink?'水墨':'羊皮卷')
  await shot(p,'style')
  await click(p,'保存外观')
  await p.waitForSelector('#dialog',{state:'hidden'})
  await shot(p,'empty')
  await p.click('#addNode')
  await p.selectOption('[name=kind]','人物')
  await p.fill('[name=title]','沈舟')
  if (await p.isVisible('.objectMore:not([open])')) await p.click('.objectMore>summary')
  if (await p.isVisible('.identityFields:not([open])')) await p.click('.identityFields>summary')
  await shot(p,'character')
  await p.click('#buttons .primary')
  await p.waitForSelector('.node')
  await p.click('.node b')
  await p.click('#timeline')
  await shot(p,'time')
  await p.click('#timeline')
  await p.click('#map')
  await p.waitForSelector('.mapCanvas')
  await shot(p,'map')
  await click(p,'种子生成地图')
  await p.waitForSelector('#buttons .primary:enabled',{timeout:35000})
  await shot(p,'seed')
  await click(p,'返回地图')
  await p.waitForSelector('.mapCanvas')
  await click(p,'关闭')
  await p.click('#studioHub')
  await shot(p,'studio')
  await click(p,'历史年表')
  await p.waitForSelector('.historyStart')
  await shot(p,'clock')
  await p.click('#dismiss')
  await p.click('#locate')
  await p.fill('#search','沈舟')
  await shot(p,'directory')
  await p.keyboard.press('Escape')
  await sources(p)
  await assistant(p)
  await p.click('#moreHub')
  await p.click('#workHub')
  await p.waitForSelector('.workPanel')
  await shot(p,'works')
  assert.equal(pending,0)
  console.log('PASS interface contrast and keyboard controls')
  assert.ok(!calls.some(op => /send|dshStart|toolRun/i.test(op)))
}


