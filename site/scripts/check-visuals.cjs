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
  page.on('pageerror',e=>{console.log('browser err',e.stack?.slice(0,650));problems.push(e.message)})
  page.on('response', res=>{if (res.status() >= 400 && res.url().startsWith(origin+'/')) problems.push('HTTP '+res.status()+' '+res.url())})
  page.on('console',m=>{if(m.type()==='error'||m.type()==='warning'){console.log('console',m.text());if(/Hydration/i.test(m.text()))problems.push('hydration')}})
  const ready = async () => {
    await page.evaluate(async()=>{await document.fonts.ready;await Promise.all([...document.images].filter(i=>i.complete).map(i=>i.decode().catch(()=>{})));await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))})
  }
  // Include lightweight previews in the run log for review via the GitHub API.
  const preview = (name, data) => {
    for (const chunk of data.toString('base64').match(/.{1,4000}/g))
      console.log('Preview/' + name + ' ' + chunk)
  }
  const capture = async (name,fullPage=false) => {
    if(!/^(match|mobile|dark|install|reference|failure|initial|pressed|codex-events|codex-apps|matrix-pinned|claude-native|select-|seated-|agent-notes|demo-mobile|desktop)/.test(name))return
    await ready()
    await page.screenshot({path:dir+'/'+name+'.png',fullPage,animations:'disabled'})
    preview(name,await page.screenshot({fullPage,animations:'disabled',type:'jpeg',quality:name==='match'?89:76}))
    if(['match','reference','install'].includes(name))preview(name+'-png',fs.readFileSync(dir+'/'+name+'.png'))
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
    if(measure.command&&measure.command[2])verify(measure.command[1]+measure.command[3]<height,'command below fold at '+width)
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
    const feature=page.locator('.try-feature select')
    const key=page.locator('.switch-key')
    const home=page.locator('.drawing')
    const heroCode=page.locator('#install-panel-bundle code')
    await size(1440,900)
    await capture('initial')
    await page.waitForTimeout(650)
    for(const pref of ['no-preference','reduce']){
      await page.emulateMedia({reducedMotion:pref})
      await page.mouse.move(1,1)
      for(const [index,phase] of ['in','out'].entries()){
        const name=(pref==='reduce'?'reduced':'normal')+'-'+phase
        const clip=await home.boundingBox()
        const frame=async n=>preview(name+'-'+n,await page.screenshot({clip,type:'jpeg',quality:85}))
        await frame(0)
        const transitions=await key.evaluate(button=>{
          button.click()
          return Promise.resolve().then(()=>{
            const cap=document.querySelector('.travel')
            const list=cap.closest('.drawing').getAnimations({subtree:true})
            for(const a of list){a.pause();a.currentTime=0}
            return list.filter(a=>a.effect.target===cap).map(a=>a.effect.getTiming().duration)
          })
        })
        console.log('motion',name,transitions)
        verify(pref==='reduce'?transitions.length===0:transitions.length===1,'motion '+name)
        for(const [index,t] of (pref==='reduce'?[.5]:[.02,.25,.45,.7,.98]).entries()){
          await page.locator('.travel').evaluate((cap,t)=>{for(const a of cap.closest('.drawing').getAnimations({subtree:true}))a.currentTime=t*(cap.closest('.drawing').classList.contains('seated')?480:350)},t)
          await frame(index+1)
        }
        await page.locator('.travel').evaluate(cap=>{for(const a of cap.closest('.drawing').getAnimations({subtree:true}))a.finish()})
        await ready()
        await frame(6)
        assert.equal(await feature.inputValue(),index?'':'apps')
        assert.equal(await heroCode.textContent(),index?'npx agentpolyfill add':'npx agentpolyfill add apps')
      }
    }
    await key.focus()
    await page.keyboard.press('Enter')
    await capture('pressed')
    await page.keyboard.press('Space')
    assert.equal(await feature.inputValue(),'')
    await feature.selectOption('events')
    await page.locator('#install-panel-bundle button').click()
    assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),'npx agentpolyfill add events')
    assert.equal(await page.locator('#choice-1').getAttribute('aria-expanded'),'true')
    await page.locator('.agents button').filter({hasText:'Codex'}).click()
    await page.evaluate(()=>scrollTo(0,0))
    await capture('codex-events')
    const installer=page.locator('#install-panel-install')
    const pick=installer.locator('select')
    assert.equal(await pick.inputValue(),'codex')
    await installer.locator('button').click()
    const payload=await page.evaluate(()=>navigator.clipboard.readText())
    assert.equal(payload.split('\n').length,2)
    assert(payload.endsWith('codex plugin add mcp-events@agent-polyfill'))
    await feature.selectOption('apps')
    await capture('codex-apps')
    assert.equal(await installer.locator('code').count(),0)
    assert((await installer.innerText()).includes('No documented'))
    await page.locator('.preview-links a').click()
    await page.locator('.matrix .pinned').waitFor()
    assert.equal(await page.locator('.picker select').inputValue(),'apps')
    assert.equal(await page.locator('.matrix .pinned th').innerText(),'Codex')
    await capture('matrix-pinned')
    await page.locator('.matrix .back a').click()
    await feature.waitFor()
    assert.equal(await pick.inputValue(),'codex')
    assert.equal(await feature.inputValue(),'apps')
    await pick.selectOption('claude-code')
    await feature.selectOption('skills')
    assert.equal(await installer.locator('code').count(),0)
    await page.evaluate(()=>scrollTo(0,0))
    await capture('claude-native')
    await page.reload({waitUntil:'networkidle'})
    await feature.waitFor()
    assert.equal(await feature.inputValue(),'skills')
    assert.equal(await pick.inputValue(),'claude-code')
    await feature.selectOption('events')
    await page.locator('.preview-links button').click()
    assert.equal(await page.evaluate(()=>document.activeElement.id),'choice-1')
    console.log('Checked active key, keyboard, contextual setup, targeted Codex commands, native and unsupported states, example and compatibility round trip')
    await go('/')
    for (const value of ['no-preference','reduce']){
      await page.emulateMedia({reducedMotion:value})
      for (const id of ['install','bundle']){
        await page.locator('#install-mode-'+id).click()
        const trace=await page.locator('.delivery-leader path').evaluate(n=>n.getAnimations().map(a=>a.effect.getTiming().duration))
        assert.deepEqual(trace,value==='reduce'?[]:[480])
        console.log('Checked delivery trace',id,value,trace)
      }
    }
    const touch=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true,reducedMotion:'no-preference'})
    touch.setDefaultTimeout(5600)
    await touch.goto(origin+'/')
    const tkey=touch.locator('.switch-key')
    await tkey.tap()
    await touch.waitForTimeout(115)
    await tkey.tap()
    await touch.waitForTimeout(600)
    assert.equal(await touch.locator('.try-feature select').inputValue(),'')
    assert.equal(await touch.locator('.travel').evaluate(n=>getComputedStyle(n).transform),'none')
    await tkey.tap()
    await touch.waitForTimeout(620)
    assert.equal(await touch.locator('.try-feature select').inputValue(),'apps')
    await touch.locator('#install-mode-install').tap()
    assert.equal(await touch.locator('#install-panel-install select').inputValue(),'claude-code')
    await touch.locator('#install-panel-install select').selectOption('codex')
    assert.equal(await touch.locator('#install-panel-install .ap-cmd').count(),0)
    await touch.close()
    console.log('Checked touch, interrupted animation, reselect and native mobile dropdown')
    const combinations=await page.evaluate(async()=>{
      const select=document.querySelector('.try-feature select')
      const set=async(el,val)=>{el.value=val;el.dispatchEvent(new Event('change'));await Promise.resolve()}
      const r=[]
      for(const o of [...select.options].slice(1)){
        await set(select,o.value)
        const code=document.querySelector('#install-panel-bundle code').textContent
        if(code!=='npx agentpolyfill add '+o.value)throw Error(code)
      }
      document.querySelector('#install-mode-install').click()
      await Promise.resolve()
      const picker=document.querySelector('#install-panel-install select')
      for(const agent of picker.options){
        await set(picker,agent.value)
        for(const o of [...select.options].slice(1)){
          await set(select,o.value)
          const command=document.querySelector('#install-panel-install code')
          const seated=document.querySelector('.drawing').classList.contains('seated')
          if (seated!==!!command)throw Error(agent.value+' '+o.value+' mismatched key')
          if(!document.querySelector('.example:not([style*="display: none"])'))throw Error('example')
          r.push([agent.value,o.value,!!command])
        }
      }
      return r.length
    })
    console.log('Checked',combinations,'agent-feature cases')
    await go('/')
    for(const [w,h] of [[320,568],[375,667],[390,844],[568,320],[844,390],[1366,768]]){
      await page.setViewportSize({width:w,height:h})
      await feature.selectOption('')
      await capture('select-'+w)
      await feature.selectOption('server-cards')
      await capture('seated-'+w)
      const fits=await page.evaluate(()=>{
        const box=s=>document.querySelector(s).getBoundingClientRect()
        const field=box('.try-feature')
        return {picker:field.left>=0&&field.right<innerWidth&&field.top>0,cmd:box('#install-panel-bundle button').bottom<=innerHeight,overflow:document.documentElement.scrollWidth-innerWidth}
      })
      console.log('preview',w,fits)
      verify(fits.picker&&fits.cmd&&fits.overflow===0,'selected feature fit at '+w)
    }
    await go('/')
    assert.equal((await page.locator('#hero-title').textContent()).trim(), 'Use the latest agentic protocols wherever your users are.')
    for (const [w,h,name] of [[1920,1080],[1586,992,'match'],[1440,900,'desktop'],[1440,760,'wide'],[1384,865],[1383,864],[1366,768],[1280,720,'laptop'],[1260,787],[1024,768,'small'],[1024,600],[960,700,'narrow'],[900,780,'mid'],[820,1080,'tablet'],[820,720,'tablet-wide'],[1080,440],[960,400],[915,360,'very-wide'],[900,360],[899,360],[896,414],[852,393],[844,390,'landscape'],[740,375],[667,375,'landscape-se'],[568,320,'landscape-compact'],[768,960],[768,768],[820,900],[720,860],[640,720],[600,720],[560,640],[560,600],[540,600],[512,620],[820,840],[670,680],[600,600],[480,640],[480,600],[450,645],[360,585],[320,550],[1000,400],[926,428],[932,430],[900,414],[851,393],[559,745],[500,750],[480,680],[479,735],[440,770],[412,915],[400,650],[360,600],[600,900,'smaller'],[480,800],[430,840],[420,828,'phone'],[414,736],[393,852],[390,844,'mobile'],[390,724,'short'],[375,740,'reference'],[375,667,'se'],[360,740],[360,640],[320,568,'compact']]){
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
          facts:box('.requirements').height>0,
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
        return res
      })
      console.log('agent-place',w,h,JSON.stringify(agentFit))
      const passed=agentFit.button<=h && agentFit.control<=h && agentFit.command<=h
      if (['landscape-compact','very-wide','compact','landscape','se','narrow'].includes(name) || !passed)await capture('agent-'+w+'-'+h)
      verify(passed, 'agent copy, command or picker below fold at '+w+'x'+h+' '+JSON.stringify(agentFit))
      const codexFit=await page.evaluate(async()=>{
        const pick=document.querySelector('#install-panel-install select')
        const set=id=>{pick.value=id; pick.dispatchEvent(new Event('change'))}
        set('codex')
        await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))
        const box = s=>document.querySelector(s).getBoundingClientRect()
        const res={button:Math.round(box('#install-panel-install button').bottom),control:Math.round(box('#install-panel-install select').bottom),overflow:document.documentElement.scrollWidth-innerWidth}
        set('claude-code')
        document.querySelector('#install-mode-bundle').click()
        return res
      })
      if(codexFit.button>h||codexFit.control>h||codexFit.overflow>0)console.log('codex miss',w,h,JSON.stringify(codexFit))
      verify(codexFit.button<=h&&codexFit.control<=h&&codexFit.overflow<=0,'codex copy below fold at '+w+'x'+h)
      await ready()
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
    await page.keyboard.press('Tab')
    const focus=await page.evaluate(()=>[document.activeElement.tagName,getComputedStyle(document.activeElement).outlineStyle])
    assert.deepEqual(focus,['SELECT','solid'])
    await capture('agent-phone')
    const picker=page.locator('#install-panel-install select')
    const values=await picker.locator('option').evaluateAll(options=>options.map(o=>o.value))
    for (const id of values){
      await picker.selectOption(id)
      assert.equal(await page.locator('#install-panel-install a').getAttribute('href'),'/guide/getting-started#'+id)
      const current = await picker.locator('option:checked').innerText()
      assert.equal((await page.locator('.delivery').textContent()).trim(),'Install in '+current)
      const code=page.locator('#install-panel-install code')
      verify(page.url().includes('?agent='+id),'missing URL '+id)
      const included=await page.locator('.legend.upper span').allTextContents()
      const labels={'claude-code':['Apps','Events','Server Cards'],codex:['Events','Skills','Server Cards','Tasks'],pi:['Apps','Events','Skills','Server Cards','Tasks']}
      if(labels[id])assert.deepEqual(included.map(item=>item.trim()),labels[id])
      else assert.equal(await page.locator('.legend.upper i').count(),0)
      if(await code.count()){
        await page.locator('#install-panel-install button').click()
        const actual=await page.evaluate(()=>navigator.clipboard.readText())
        assert.equal(actual,await code.innerText())
        if(id==='codex'){
          assert.equal(actual.split('\n').length,5)
          assert(actual.includes('codex plugin add mcp-server-cards@agent-polyfill'))
        }
      }
      if(id==='codex')await capture('codex')
      verify(await page.evaluate(()=>document.documentElement.scrollWidth===innerWidth),'install overflow on '+id)
    }
    console.log('Checked copy and all', values.length, 'install paths')
    await picker.selectOption('codex')
    await page.mouse.move(0,0)
    await page.reload({waitUntil:'networkidle'})
    await picker.waitFor()
    assert.equal(await picker.inputValue(),'codex')
    await capture('codex-before')
    await size(1440)
    await capture('codex-wide')
    const entry=page.locator('#example-1')
    await page.locator('#choice-1').click()
    await entry.locator('summary').click()
    for(const id of values) {
      await picker.selectOption(id)
      assert.equal(await entry.locator('code').count(),0)
      assert.equal(await entry.locator('.advice a').getAttribute('href'),'/guide/getting-started#'+id)
    }
    await picker.selectOption('claude-code')
    await entry.scrollIntoViewIfNeeded()
    await capture('agent-notes')
    console.log('Checked installer coverage, deep link and selected agent in examples')
    await size(1440)
    await page.evaluate(()=>scrollTo(0,0))
    await page.mouse.move(0,0)
    await capture('install')
    verify((await page.locator('#install-panel-install .note').textContent()).includes('Cards. Run'),'missing space in install note')
    await page.locator('#install-panel-install button').click()
    verify((await page.evaluate(()=>navigator.clipboard.readText())).startsWith('/plugin install'),'desktop install copy')
    await page.locator('#install-mode-bundle').click()
    assert.equal(await heroCode.textContent(),'npx agentpolyfill add events')
    await feature.selectOption('')
    await page.locator('#install-panel-bundle button').click()
    assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),'npx agentpolyfill add')
    await page.locator('.VPNavBarAppearance [role=switch]').click()
    await capture('dark')
    await page.locator('.VPNavBarAppearance [role=switch]').click()
    await page.locator('#install-mode-install').focus()
    await page.keyboard.press('Tab')
    assert.equal(await page.evaluate(()=>getComputedStyle(document.activeElement).outlineStyle),'solid')
    await page.locator('#install-mode-bundle').click()
    await page.locator('.VPNavBar .DocSearch-Button').click()
    await page.locator('#localsearch-input').waitFor()
    await page.keyboard.press('Escape')
    await go('/')
    const choices=page.locator('.choice button')
    for(let i=0;i<await choices.count();i++){
      if(await choices.nth(i).getAttribute('aria-expanded')!=='true')await choices.nth(i).click()
      const panel=page.locator('#example-'+i)
      await panel.waitFor()
      if(await panel.locator('video').count()){
        if(i===0){
          await panel.locator('video').evaluate(el=>{el.play=()=>Promise.reject(new Error('Test playback rejection'))})
          await panel.locator('.play').click()
          await panel.locator('figcaption a').waitFor()
          await panel.locator('video').evaluate(el=>{delete el.play})
          await panel.locator('.play').focus()
          await page.keyboard.press('Enter')
          await page.waitForFunction(()=>document.activeElement?.tagName==='VIDEO')
          console.log('Checked playback rejection, retry, focus recovery')
        }else await panel.locator('.play').click()
        const video=panel.locator('video')
        await video.evaluate(async v=>{await v.play();v.pause()})
        verify(await video.evaluate(v=>v.videoWidth>0),'unplayable demo '+i)
      }
      if(i>0){await panel.locator('summary').click();await panel.locator('code').waitFor()
        assert((await panel.locator('.coverage dt').allTextContents()).includes('Can bundle'))
      }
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
    await choices.nth(1).click()
    assert.equal(await choices.nth(1).getAttribute('aria-expanded'),'false')
    await size(1440)
    await page.locator('#example-1').waitFor()
    const nojs=await browser.newPage({javaScriptEnabled:false,viewport:{width:390,height:844}})
    await nojs.goto(origin+'/')
    assert.equal(await nojs.locator('.modes a').count(),2)
    assert.equal(await nojs.locator('.choice a').count(),8)
    assert.equal(await nojs.locator('.ap-cmd button').count(),0)
    assert.equal(await nojs.locator('.ap-launch video[controls]').count(),1)
    await nojs.close()
    console.log('Checked mobile collapse, clipboard fallback, and no-JS links')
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
    const portablePath=require('node:path').resolve('preview-check.html')
    renderPreview(portablePath)
    const offline=await browser.newPage({viewport:{width:1440,height:900},colorScheme:'light',reducedMotion:'reduce'})
    offline.setDefaultTimeout(4800)
    offline.on('pageerror',e=>{console.log('offline err',e.message,e.stack?.slice(0,640));const mm=e.stack?.match(/preview-check.html:(\d+):(\d+)/);if(mm){const i=Number(mm[2]);const fragment=fs.readFileSync(portablePath,'utf8').split('\n')[Number(mm[1])-1].slice(i-290,i+160);if(!fragment.includes('base64,'))console.log('Preview code',fragment)};problems.push('offline '+e.message)})
    offline.on('console',m=>{if(m.type()==='error'||m.type()==='warning')console.log('offline console',m.text().slice(0,250))})
    await offline.route('https://agentpolyfill.com/media/**', async route=>{
       const u=new URL(route.request().url());return route.fulfill({response:await offline.request.get(origin+u.pathname+u.search)})})
    const scriptText=fs.readFileSync(portablePath,'utf8')
    const position=scriptText.indexOf('.value.style.top="33px"')
    if(position!==-1)console.log('Preview marker',scriptText.slice(position-415,position+50))
    await offline.goto(require('node:url').pathToFileURL(portablePath).href)
    await offline.locator('.try-feature select').waitFor()
    const logos=await offline.locator('.agents use').evaluateAll(nodes=>nodes.map(el=>el.getBBox().width))
    assert(logos.length===6 && logos.every(w=>w>0),JSON.stringify(logos))
    await offline.locator('.switch-key').click()
    assert.equal(await offline.locator('#install-panel-bundle code').textContent(),'npx agentpolyfill add apps')
    await offline.evaluate(()=>document.fonts.ready)
    preview('offline',await offline.screenshot({type:'jpeg',quality:84}))
    await offline.locator('.agents button').filter({hasText:'Codex'}).click()
    await offline.locator('.try-feature select').selectOption('events')
    await offline.locator('.preview-links a').click()
    await offline.locator('.matrix .pinned').waitFor()
    await offline.locator('.matrix .back a').click()
    await offline.locator('.try-feature select').waitFor()
    assert.equal(await offline.locator('.try-feature select').inputValue(),'events')
    await offline.locator('.try-feature select').selectOption('tasks')
    const videosrc=await offline.locator('.ap-launch video source').last().getAttribute('src')
    assert(videosrc.startsWith('https://agentpolyfill.com/media/tasks-codex.mp4'),videosrc)
    await offline.locator('#install-panel-install a.setup-link').click()
    await offline.waitForSelector('#codex')
    assert.equal(await offline.locator('#codex').count(),1)
    await offline.goBack()
    await offline.locator('.try-feature select').waitFor()
    assert.equal(await offline.locator('.try-feature select').inputValue(),'tasks')
    await offline.setViewportSize({width:390,height:844})
    await offline.locator('#install-mode-bundle').click()
    await offline.locator('.try-feature select').selectOption('apps')
    assert.equal(await offline.locator('#install-panel-bundle code').textContent(),'npx agentpolyfill add apps')
    await offline.locator('.preview-links button').click()
    await offline.locator('#example-4 .poster').evaluate(img=>img.decode())
    assert(await offline.locator('#example-4 .poster').evaluate(img=>img.currentSrc.startsWith('data:image/')))
    await offline.close()
    fs.copyFileSync(portablePath,dir+'/AgentPolyfill-Interactive.html')
    console.log('Checked standalone preview, feature, agent, matrix, Tasks media, guide')
    await go('/?agent=codex&feature=tasks')
    await page.locator('#install-panel-install a.setup-link').click()
    await page.locator('#codex').waitFor()
    await page.goBack()
    await page.locator('.try-feature select').waitFor()
    assert.equal(await page.locator('.try-feature select').inputValue(),'tasks')
    await page.setViewportSize({width:390,height:844})
    await page.locator('#install-mode-bundle').click()
    await page.locator('.try-feature select').selectOption('apps')
    await page.locator('.preview-links button').click()
    await page.locator('#example-4 .poster').evaluate(img=>img.decode())
    console.log('Checked browser Back after jumping directly into the Codex guide')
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

// Build a private, portable copy of the tested site. No external preview host.
function renderPreview(out) {
  const fs = require('node:fs'),path=require('node:path')
  const dist=path.resolve('.vitepress/dist'),assets=dist+'/assets'
  const read=f=>fs.readFileSync(dist+'/'+f,'utf8')
  const uri=(f,type)=>'data:'+type+';base64,'+fs.readFileSync(dist+'/'+f).toString('base64')
  let html=read('index.html')
  const css=read(html.match(/href="(\/assets\/style[^"]+.css)"/)[1]).replace(/url\((\/assets\/[^)]+\.woff2)\)/g,(_,name)=>'url('+uri(name,'font/woff2')+')')+'\n'+read('vp-icons.css')
  const main=read(html.match(/<script type="module" src="([^"]+)"/)[1])
  const map=JSON.parse(read('hashmap.json'))
  const routes=Object.entries(map).flatMap(([key,v])=>['','.lean'].slice(0,key==='index.md'?2:1).map(t=>{
    const name=key+'.'+v+t+'.js'
    return JSON.stringify('/assets/'+name)+':()=>import('+JSON.stringify('./'+name)+')'
  }))
  const app='const archivedPages={'+routes.join(',')+'};window.apArchive=archivedPages;\n'+main.replace(/\bimport\((\w+)\)/,'archivedPages[$1]()')
  if(!app.includes('archivedPages['))throw Error('no page loader')
  const esbuild=require(require.resolve('esbuild',{paths:[process.cwd()]}))
  let bundled=esbuild.buildSync({bundle:true,write:false,format:'iife',platform:'browser',target:'es2022',logLevel:'silent',minify:true,stdin:{resolveDir:assets,contents:app}}).outputFiles[0].text
  // Keep the same router and translate local navigation to a file URL fragment.
  bundled=bundled.replace(/new URL\((\w+),\w+\.baseURI\)/g,'new URL($1,location.href)')
  // In this single-document bundle, going Back can unmount a guide before its
  // debounced outline has settled. Ignore a late callback on the removed marker.
  bundled=bundled.replace(/(function \w+\(\w+\)\{)(?=[^{}]{0,600}?\.classList.remove\("active"\)[^{}]{0,700}?(\w+)\.value\.style\.top="33px")/g,'$1if(!$2.value)return;')
  const posters = Object.fromEntries(fs.readdirSync(dist+'/media/p').filter(f=>f.endsWith('.webp')).map(f=>['p/'+f,uri('media/p/'+f,'image/webp')]))
  posters['tasks-codex.jpg']=uri('media/tasks-codex.jpg','image/jpeg')
  bundled=bundled.replace(/await import\((\w+)\)/g,'await window.apArchive[$1]()')
  const shell='const __apPosters='+JSON.stringify(posters)+';\n'+'(function(){const w=window; const location=new URL("https://agentpolyfill.com/"); w.__VP_SITE_DATA__.router.prefetchLinks=false; function read(){let part=w.location.hash.slice(2);location.href=location.origin+(part.startsWith("/")?part:"/")} read(); w.addEventListener("popstate",read); function route(method,state,title,url){if(url)location.href=new URL(url,location.href);try{w.history[method](state,title,"#!"+location.pathname+location.search+location.hash)}catch{}} const history={get state(){return w.history.state},pushState(...args){route("pushState",...args)},replaceState(...args){route("replaceState",...args)}};\n'
  const svg=read('agents.svg').replaceAll('<symbol id="','<symbol id="ap-logo-').replace('<svg ','<svg aria-hidden="true" style="position:absolute;width:0;height:0" ')
  html=html.replace(/<link [^>]+>/g,'').replace(/<script type="module"[^>]*><\/script>/,'')
     .replace('</head>',()=>'<style>'+css+'</style></head>')
     .replace('<body>',()=>'<body>'+svg)
     .replace('</body>',()=>'<script>'+shell+bundled.replace(/<\/script/gi,'<\\/script')+'\n})()</script></body>')
     .replaceAll('/agents.svg#','#ap-logo-')
     .replace(/\/assets\/module\.[\w.-]+\.webp/g,p=>uri(p,'image/webp'))
     .replace(/\/mark(-dark|-light)?\.svg/g,p=>uri(p,'image/svg+xml'))
     .replace(/(["'\x60])\/media\//g,'$1https://agentpolyfill.com/media/')
     .replaceAll('src:"https://agentpolyfill.com/media/tasks-codex.mp4"', 'src:"/media/tasks-codex.mp4"')
     .replaceAll('poster:"https://agentpolyfill.com/media/tasks-codex.jpg"', 'poster:"/media/tasks-codex.jpg"')
     .replace(/\("https:\/\/agentpolyfill.com\/media\/"\+(\w+)\+"\?v="\+(\w+)\)/g,'(__apPosters[$1]||"https://agentpolyfill.com/media/"+$1+"?v="+$2)')
  fs.writeFileSync(out,html)
}
