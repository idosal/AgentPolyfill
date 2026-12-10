import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {after, before, describe, it} from 'node:test';
import {chromium} from 'playwright-core';
import {fullRequestJSON} from '../web/approval-text.mjs';

describe('approval card', () => {
    let browser, page, dialog;
    before(async () => {
        browser = await chromium.launch({channel:'chrome', headless:true, chromiumSandbox:true});
        page = await browser.newPage({offline:true});
        const base = 'https://host.invalid/';
        for (const file of ['index.html', 'approval-card.mjs', 'approval-text.mjs', 'review-fields.mjs']) {
            const body = await readFile(new URL('../web/' + file, import.meta.url));
            await page.route(base + file, route => route.fulfill({body,
                contentType:file.endsWith('.html') ? 'text/html' : 'text/javascript'}));
        }
        await page.route(base + 'host.js', route => route.fulfill({contentType:'text/javascript',body:''}));
        await page.goto(base + 'index.html');
        dialog = page.locator('dialog');
    });
    after(async () => { await browser?.close(); });

    async function render(params) {
        await page.evaluate(async input => {
            const {renderApprovalCard} = await import('./approval-card.mjs');
            const dialog = document.querySelector('dialog');
            if (dialog.open) dialog.close();
            renderApprovalCard(dialog, input.params, input.json);
            dialog.showModal();
        }, {params, json:fullRequestJSON(params)});
    }

    it('preserves context text blocks and renders their attributes and structured fields', async () => {
        const params = {content:[{type:'text',text:'one\ntwo'},{type:'text',text:'x\u202ey',annotations:{priority:1}}],
            structuredContent:{size:17,categories:['a\tb']}};
        await render(params);
        assert.equal(await dialog.getAttribute('aria-labelledby'), await dialog.locator('h2').getAttribute('id'));
        assert.equal(await dialog.locator('h2').textContent(), 'Share app data with this agent?');
        assert.deepEqual(await dialog.locator('.review-content p').allTextContents(), ['one\ntwo','x\\u202ey']);
        assert.equal(await dialog.locator('h3').textContent(), 'Structured content');
        assert.deepEqual(await dialog.locator('dt').allTextContents(), ['annotations.priority','Size','categories[0]']);
        assert.deepEqual(await dialog.locator('dd').allTextContents(), ['1','17','"a\\tb"']);
        assert.equal(await dialog.locator('summary').textContent(), 'Full request');
        assert.equal(await dialog.locator('details').evaluate(el => el.open), false);
        assert.deepEqual(await dialog.locator('button').allTextContents(), ['Decline','Share']);
        assert.equal(await dialog.locator('details pre').textContent(),
            JSON.stringify(params, null, 2).replaceAll('\u202e','\\u202e'));
        await dialog.getByRole('button',{name:'Share'}).click();
        assert.equal(await dialog.evaluate(el => el.returnValue), 'allow');
    });

    it('keeps markup inert, escapes invisible keys and preserves the complete request as text', async () => {
        const marked = 'a\u202eb\u200bc';
        const visible = 'a\\u202eb\\u200bc';
        const markup = '<img src=x onerror=alert(1)>';
        const long = 'x'.repeat(15000) + ' end';
        const params = {content:[{type:'text',text:markup}], structuredContent:{[marked]:[marked], long}};
        await render(params);
        assert.deepEqual(await dialog.locator('.review-content p').allTextContents(), [markup]);
        assert.deepEqual(await dialog.locator('dt').allTextContents(), ['["' + visible + '"][0]','Long']);
        assert.deepEqual(await dialog.locator('dd').allTextContents(), ['"' + visible + '"',long]);
        assert.equal(await dialog.locator('img, [onerror]').count(), 0);
        await dialog.locator('summary').click();
        assert.equal(await dialog.locator('details pre').textContent(),
            JSON.stringify(params, null, 2).replaceAll('\u202e','\\u202e').replaceAll('\u200b','\\u200b'));
        await dialog.getByRole('button',{name:'Decline'}).click();
        assert.equal(await dialog.evaluate(el => el.returnValue), 'decline');
    });

    it('lists exactly 32 fields and opens the full request instead of showing a partial list', async () => {
        const structuredContent = {items:Array.from({length:32}, (_, i) => i)};
        await render({structuredContent});
        assert.equal(await dialog.locator('dt').count(), 32);
        assert.equal(await dialog.locator('details').evaluate(el => el.open), false);
        structuredContent.items.push(32);
        let deep = 'last value';
        for (let i = 0; i < 13; i++) deep = {next:deep};
        for (const input of [structuredContent, deep]) {
            const params = {structuredContent:input};
            await render(params);
            assert.equal(await dialog.locator('dl').count(), 0);
            assert.equal(await dialog.locator('details').evaluate(el => el.open), true);
            assert.equal(await dialog.locator('details pre').textContent(), JSON.stringify(params, null, 2));
        }
    });

    it('says when there is no app data', async () => {
        await render({});
        assert.deepEqual(await dialog.locator('.review-content p').allTextContents(), ['No app data.']);
        await render({structuredContent:{}});
        assert.equal(await dialog.locator('.review-content pre').textContent(), '{}');
    });
});
