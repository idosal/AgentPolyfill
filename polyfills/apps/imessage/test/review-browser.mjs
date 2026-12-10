import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

export async function verifyDirectCalls(owner, guest) {
    const browser=await chromium.launch({channel:'chrome',headless:true,chromiumSandbox:true});
    try {
        const shared = await browser.newPage();
        await shared.goto(guest.href);
        await shared.getByRole('button',{name:'Open app'}).click();
        // This fixture enables its button only after it receives the saved result.
        await shared.frameLocator('main > iframe').frameLocator('iframe').locator('button:enabled').waitFor({timeout:5000});
        await shared.close();
        const page=await browser.newPage({viewport:{width:390,height:650}});
        await page.clock.install();
        await page.goto(owner.href);
        const app=page.frameLocator('main > iframe').frameLocator('iframe');
        await app.getByText('Request both').click({timeout:5000});
        const output=app.locator('output');
        await output.filter({hasText:'3 allowed'}).waitFor({timeout:5000});
        assert.match(await output.innerText(),/2 allowed/);
        await app.getByText('Request both').click();
        await output.filter({hasText:'5 allowed'}).waitFor({timeout:5000});
        assert.match(await output.innerText(),/4 allowed/);
        assert.equal(await page.locator('dialog[open]').count(), 0);
        await page.route('**/changes',route=>route.abort());
        await page.clock.fastForward(5000);
        await page.getByRole('status').filter({hasText:'Reconnecting'}).waitFor({timeout:3000});
        assert.match(await output.innerText(),/3 allowed/);
        await page.unroute('**/changes');
        await page.clock.fastForward(10000);
        await page.locator('#connection').waitFor({state:'hidden',timeout:3000});
        assert.match(await output.innerText(),/3 allowed/);
    } finally { await browser.close(); }
}
