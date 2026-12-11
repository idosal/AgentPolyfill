import { snapshotDocuments } from './serve-view.mjs';
import { setTimeout as delay } from 'node:timers/promises';

// Chrome gets 5 seconds to start, then the snapshot 6 seconds, with 2 for each screenshot.
// A snapshot that misses a limit is not taken; the broker tries once more.
const LIMITS = {launchMs:5000, deadlineMs:6000, screenshotMs:2000};

export async function captureAppSnapshot(app, server, signal, limits = {}) {
    const {launchMs, deadlineMs, screenshotMs} = {...LIMITS, ...limits};
    let browser, deadline, incomplete = false;
    const closeBrowser = () => { void browser?.close().catch(()=>{}); };
    signal?.addEventListener('abort', closeBrowser, {once:true});
    try {
        const {chromium} = await import('playwright-core');
        if (signal?.aborted) return;
        const {url, documents} = snapshotDocuments(app, server);
        browser = await chromium.launch({channel:'chrome', headless:true, chromiumSandbox:true, timeout:launchMs,
            args:['--host-resolver-rules=MAP * ~NOTFOUND', '--force-webrtc-ip-handling-policy=disable_non_proxied_udp'],
            env:Object.fromEntries(['HOME','TMPDIR','PATH','LANG'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]))});
        if (signal?.aborted) return;
        deadline = setTimeout(closeBrowser, deadlineMs);
        const context = await browser.newContext({viewport:{width:390,height:320}, deviceScaleFactor:1,
            isMobile:true, hasTouch:true, offline:true, acceptDownloads:false, serviceWorkers:'block'});
        await context.routeWebSocket('**/*', socket => { incomplete = true; socket.close(); });
        // Fulfill only the saved pages and one result replay. Never forward a request.
        await context.route('**/*', route=>{
            const request = route.request();
            const document = documents.get(request.method() + ' ' + request.url());
            if (document) return route.fulfill(document);
            incomplete = true;
            return route.abort();
        });
        const page = await context.newPage();
        page.on('pageerror', () => { incomplete = true; });
        await page.goto(url);
        await page.locator('html[data-snapshot-delivered="true"]').waitFor();
        const frame = page.locator('main > iframe');
        // Initialization delivers the data before many chart libraries finish drawing.
        // Prefer resting pixels. Continuously animated apps get a bounded first look.
        let bytes = await frame.screenshot({timeout:screenshotMs});
        for (let sample = 0; sample < 6; sample++) {
            await delay(180);
            const next = await frame.screenshot({timeout:screenshotMs});
            const stable = next.equals(bytes);
            bytes = next;
            if (stable) break;
        }
        // An app without a teardown handler can decline after the pixels are captured.
        await page.evaluate(()=>window.closeMCPView()).catch(()=>{});
        if (incomplete || bytes.length > 1024 * 1024) return;
        // An unavailable canvas or an empty document can still initialize. Inspect
        // the captured pixels in the trusted host, outside the app's realm.
        const data = bytes.toString('base64');
        const painted = await page.evaluate(async base64 => {
            const bytes = Uint8Array.from(atob(base64), char => char.charCodeAt(0));
            const image = await createImageBitmap(new Blob([bytes], {type:'image/png'}));
            const canvas = document.createElement('canvas');
            canvas.width = 80; canvas.height = 64;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(image, 0, 0, 80, 64);
            image.close();
            const {data} = ctx.getImageData(0, 0, 80, 64);
            const ref = (2*80+2)*4;
            let different = 0;
            for (let y=2; y<62; y++) for (let x=2; x<78; x++) {
                const i = (y*80+x)*4;
                if (Math.abs(data[i]-data[ref])+Math.abs(data[i+1]-data[ref+1])+Math.abs(data[i+2]-data[ref+2]) > 48) different++;
            }
            return different >= 12;
        }, data);
        if (painted && !incomplete) return {mimeType:'image/png', data};
    } catch (error) {
        if (!signal?.aborted) {
            console.error(JSON.stringify({method:'preview/snapshot',status:'unavailable',error:error.name}));
            if (!incomplete) throw error;
        }
    } finally {
        clearTimeout(deadline);
        signal?.removeEventListener('abort', closeBrowser);
        if (browser) await browser.close().catch(()=>{});
    }
}
