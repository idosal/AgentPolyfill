// Runs only on the temporary website validation branch against VitePress preview.
const fs = require('node:fs')
const assert = require('node:assert/strict')
const { chromium } = require('playwright-core')
const origin = 'http://127.0.0.1:4173'
const dir = 'review'
fs.mkdirSync(dir,{recursive:true})
const problems=[]
const verify = (value,message) => { if(!value) problems.push(message) }
;(async()=>{
  const browser = await chromium.launch({executablePath:process.env.CHROME})
  const page = await browser.newPage({viewport:{width:1586,height:992},reducedMotion:'reduce',colorScheme:'light',permissions:['clipboard-read','clipboard-write']})
  page.setDefaultTimeout(7000)
  page.on('pageerror',e=>problems.push(e.message))
  page.on('response', res=>{if (res.status() >= 400 && res.url().startsWith(origin+'/')) problems.push('HTTP '+res.status()+' '+res.url())})
  page.on('console',m=>{if(m.type()==='error')console.log('console',m.text())})
  const ready = async () => {
    await page.evaluate(async()=>{await document.fonts.ready;await Promise.all([...document.images].filter(i=>i.complete).map(i=>i.decode().catch(()=>{})));await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))})
  }
  // Include lightweight previews in the run log for review via the GitHub API.
  const preview = (name, data) => {
    for (const chunk of data.toString('base64').match(/.{1,4000}/g))
      console.log('Preview/' + name + ' ' + chunk)
  }
  const capture = async (name,fullPage=false) => {
    await ready()
    await page.screenshot({path:dir+'/'+name+'.png',fullPage,animations:'disabled'})
    preview(name,await page.screenshot({fullPage,animations:'disabled',type:'jpeg',quality:name==='match'?89:76}))
    if(name==='match'||name==='reference')preview(name+'-png',fs.readFileSync(dir+'/'+name+'.png'))
    console.log('capture',name)
  }
  const size=async (width,height=900) => {
    await page.setViewportSize({width,height})
    await ready()
    const measure=await page.evaluate(()=>{
      const bounds=s=>{const n=document.querySelector(s);if(n){const r=n.getBoundingClientRect();return [r.x,r.y,r.width,r.height].map(Math.round)}}
      return {overflow:document.documentElement.scrollWidth-innerWidth,title:bounds('h1'),command:bounds('#install-panel-bundle .ap-cmd'),intro:bounds('.intro p'),logo:bounds('.VPNavBarTitle .title'),sheet:bounds('.drawing img'),firstLink:bounds('.agents a')}
    })
    console.log('layout',width,JSON.stringify(measure))
    verify(measure.overflow<2,'overflow at '+page.url()+' width '+width)
    if(measure.command)verify(measure.command[1]+measure.command[3]<height,'command below fold at '+width)
  }
  const go=async path=>{await page.goto(origin+path,{waitUntil:'networkidle'});await ready()}
  try {
    await page.goto('http://127.0.0.1:4174/og/og.html')
    await size(1200,630)
    await page.screenshot({path:dir+'/og.jpg',type:'jpeg',quality:90})
    preview('og',fs.readFileSync(dir+'/og.jpg'))
    await go('/')
    await page.locator('.ap-launch .play').waitFor()
    await page.locator('.drawing img').evaluate(img=>img.decode())
    assert.equal((await page.locator('#hero-title').textContent()).trim(), 'Use the latest agentic protocols wherever your users are.')
    for (const [w,h,name] of [[1920,1080],[1586,992,'match'],[1440,900,'desktop'],[1440,760,'wide'],[1384,865],[1383,864],[1366,768],[1280,720,'laptop'],[1260,787],[1024,768,'small'],[1024,600],[960,700,'narrow'],[900,780,'mid'],[820,1080,'tablet'],[820,720,'tablet-wide'],[844,390,'landscape'],[740,375],[667,375,'landscape-se'],[568,320,'landscape-compact'],[768,960],[768,768],[600,900,'smaller'],[480,800],[430,840],[420,828,'phone'],[414,736],[393,852],[390,844,'mobile'],[390,724,'short'],[375,740,'reference'],[375,667,'se'],[360,740],[360,640],[320,568,'compact']]){
      await size(w,h)
      const fit = await page.evaluate(()=>{
        const box = s=>document.querySelector(s).getBoundingClientRect()
        return {
          clear: box('.drawing img').bottom <= box('.modes').top+1 && box('.drawing img').bottom <= box('#install-panel-bundle .ap-cmd').top+1,
          copyVisible: box('#install-panel-bundle button').bottom <= innerHeight && box('.modes').bottom <= innerHeight,
          guideBottom:Math.round(box('#install-panel-bundle a').bottom),
          setupBottom:Math.round(box('.requirements').bottom),
          graphicBottom:Math.round(box('.drawing img').bottom),
          setupTop:Math.round(box('.modes').top),
          facts:[...document.querySelectorAll('dd')].every(el=>el.getBoundingClientRect().height < 1.6 * parseFloat(getComputedStyle(el).fontSize)),
        }
      })
      const contrast = await page.locator('#install-mode-bundle').evaluate(b=>{
        const style=getComputedStyle(b)
        const lum=rgb=>rgb.match(/\d+/g).slice(0,3).map(x=>x/255).map(x=>x<=0.04045?x/12.92:Math.pow((x+.055)/1.055,2.4)).reduce((n,v,i)=>n+v*[.2126,.7152,.0722][i],0)
        const bg=lum(style.backgroundColor),fg=lum(style.color)
        const ratio=(Math.max(fg,bg)+.05)/(Math.min(fg,bg)+.05)
        const size=parseFloat(style.fontSize)
        return {size,ratio,bg:style.backgroundColor,ok:ratio>=((size>=24||size>=56/3 && +style.fontWeight>=700)?3:4.5)}
      })
      console.log('tab-contrast',w,JSON.stringify(contrast))
      verify(contrast.ok, 'selected tab contrast at '+w)
      console.log('order',w,h,JSON.stringify(fit))
      verify(fit.clear && fit.facts && fit.copyVisible,'diagram or facts do not fit at '+w+' '+JSON.stringify(fit))
      if(name)await capture(name,['desktop','mobile','compact'].includes(name))
      const agentFit=await page.evaluate(async()=>{
        document.querySelector('#install-mode-install').click()
        await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))
        const box = s=>document.querySelector(s).getBoundingClientRect()
        const res={button:Math.round(box('#install-panel-install button').bottom),control:Math.round(box('#install-panel-install select').bottom),command:Math.round(box('#install-panel-install .ap-cmd').bottom)}
        document.querySelector('#install-mode-bundle').click()
        return res
      })
      console.log('agent-place',w,h,JSON.stringify(agentFit))
      verify(agentFit.button<=h && (h<400 || agentFit.control<=h), 'agent copy or picker below fold at '+w+'x'+h)
    }
    await size(390,844)
    await page.locator('.VPNavBarHamburger').click()
    await page.locator('.VPNavScreen a[href="/compatibility"]').first().waitFor()
    await page.locator('.VPNavBarHamburger').click()
    await page.locator('#install-panel-bundle button').click()
    assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),'npx agentpolyfill add')
    await page.locator('#install-mode-bundle').focus()
    await page.keyboard.press('ArrowRight')
    await page.locator('#install-panel-install select').waitFor()
    assert.equal(await page.evaluate(()=>document.activeElement.id),'install-mode-install')
    await capture('agent-phone')
    const picker=page.locator('#install-panel-install select')
    const values=await picker.locator('option').evaluateAll(options=>options.map(o=>o.value))
    for (const id of values){
      await picker.selectOption(id)
      assert.equal(await page.locator('#install-panel-install a').getAttribute('href'),'/guide/getting-started#'+id)
      const current = await picker.locator('option:checked').innerText()
      assert.equal((await page.locator('.delivery').textContent()).trim(),'Installed in '+current)
      const code=page.locator('#install-panel-install code')
      if(await code.count()){
        await page.locator('#install-panel-install button').click()
        assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),await code.innerText())
      }
      if(id==='codex')await capture('codex')
      verify(await page.evaluate(()=>document.documentElement.scrollWidth===innerWidth),'install overflow on '+id)
    }
    console.log('Checked copy and all', values.length, 'install paths')
    await picker.selectOption('claude-code')
    await size(1440)
    await page.evaluate(()=>scrollTo(0,0))
    await capture('install')
    await page.locator('#install-panel-install button').click()
    verify((await page.evaluate(()=>navigator.clipboard.readText())).startsWith('/plugin install'),'desktop install copy')
    await page.locator('#install-mode-bundle').click()
    await page.locator('#install-panel-bundle button').click()
    assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),'npx agentpolyfill add')
    await page.locator('.VPNavBarAppearance [role=switch]').click()
    await capture('dark')
    await page.locator('.VPNavBarAppearance [role=switch]').click()
    await page.locator('.VPNavBar .DocSearch-Button').click()
    await page.locator('#localsearch-input').waitFor()
    await page.keyboard.press('Escape')
    const choices=page.locator('.choice button')
    for(let i=0;i<await choices.count();i++){
      await choices.nth(i).click()
      const panel=page.locator('#example-'+i)
      await panel.waitFor()
      if(await panel.locator('video').count()){
        await panel.locator('.play').click()
        const video=panel.locator('video')
        await video.evaluate(async v=>{await v.play();v.pause()})
        verify(await video.evaluate(v=>v.videoWidth>0),'unplayable demo '+i)
      }
      if(i>0){await panel.locator('summary').click();await panel.locator('code').waitFor()}
      if(i===2 || i===6){await panel.scrollIntoViewIfNeeded();await capture('demo'+i)}
    }
    console.log('Checked demo playback, guides and host notes for all features')
    await size(390,844)
    await go('/')
    await choices.nth(1).click()
    await page.locator('#example-1 summary').click()
    await page.locator('#example-1 .ap-cmd button').click()
    assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),'npx agentpolyfill add events')
    await page.locator('#choice-1').evaluate(btn=>btn.scrollIntoView({block:'start'}))
    await capture('demo-mobile')
    await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:undefined}))
    await page.locator('#example-1 .ap-cmd button').click()
    await page.locator('#example-1 .error').waitFor()
    assert.equal(await page.evaluate(()=>window.getSelection().toString()),'npx agentpolyfill add events')
    console.log('Checked mobile example and clipboard fallback')
    await size(1440)
    await go('/compatibility')
    await capture('matrix')
    for(const btn of await page.locator('.switch button').all()){
      await btn.click()
      for(const opt of await page.locator('.picker option').all()){
        await page.locator('.picker select').selectOption(await opt.getAttribute('value'))
        verify(await page.locator('.matrix .empty,.matrix tbody').count()===1,'matrix missing')
      }
    }
    await page.locator('.picker select').selectOption('')
    await page.locator('.switch button').nth(1).click()
    const cursor=page.locator('.matrix tbody a').filter({hasText:'Cursor IDE'})
    await cursor.click()
    await page.waitForSelector('#cursor-grok-build-and-grok-bot')
    assert(page.url().endsWith('/guide/plugin-authors#cursor-grok-build-and-grok-bot'))
    console.log('Checked matrix filters including publisher route')
    await go('/guide/plugin-authors')
    await capture('guide')
    await size(390,844)
    await capture('guide-mobile')
    await go('/compatibility')
    await size(390,844)
    await capture('matrix-mobile')
    await size(320,568)
  } catch (e) {
    console.error(e)
    problems.push(e.message)
    await capture('failure')
  } finally {
    await browser.close()
    if(problems.length) {console.error('CHECKS',problems);process.exitCode=1}
    else console.log('All browser checks passed')
  }
})()
