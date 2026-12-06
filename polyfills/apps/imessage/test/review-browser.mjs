import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

export async function verifyConcurrentReviews(owner, guest) {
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
        const prompt=page.locator('dialog[open]');
        assert.match(await prompt.innerText(), /"choice": 2/);
        assert.ok((await prompt.innerText()).includes('A\\u202eB\\u200bC'));
        await prompt.getByText('Decline').click();
        await prompt.locator('pre').filter({hasText:'"choice": 3'}).waitFor({timeout:5000});
        await prompt.getByText('Allow').click();
        const output=app.locator('output');
        await output.filter({hasText:'3 allowed'}).waitFor({timeout:5000});
        assert.match(await output.innerText(),/2 denied/);
        await app.getByText('Request both').click();
        for (const id of [4,5]) {
            await prompt.locator('pre').filter({hasText:'"choice": ' + id}).waitFor({timeout:5000});
            await prompt.getByText('Allow').click();
        }
        await output.filter({hasText:'5 allowed'}).waitFor({timeout:5000});
        assert.match(await output.innerText(),/4 allowed/);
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
