// Drive the public launcher before choosing an assistant task.
export async function assistantTask(page,action) {
  if (!await page.isVisible('#assistMenu')) await page.click('#assistHub')
  await page.click('#assistMenu #'+action)
  await page.waitForSelector('#assistMenu',{state:'hidden'})
}

export async function moreAction(page, id) {
  await page.click('#moreHub')
  await page.click('#moreMenu #' + id)
  await page.waitForSelector('#moreMenu', {state:'hidden'})
}
