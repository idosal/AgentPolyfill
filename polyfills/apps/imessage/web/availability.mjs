// Only the operation at the head can acquire a review ticket or open a dialog.
export function reviewQueue() {
    let active = false, closed = false;
    const waiting = [];
    async function next() {
        if (active || closed || !waiting.length) return;
        active = true;
        const {request, resolve, reject} = waiting.shift();
        try { resolve(await request()); } catch (error) { reject(error); }
        finally { active = false; void next(); }
    }
    return {
        run(request) {
            if (closed || waiting.length >= 16) return Promise.reject(Error('Review queue unavailable.'));
            return new Promise((resolve,reject) => {
                waiting.push({request,resolve,reject});
                void next();
            });
        },
        close() {
            closed = true;
            for (const item of waiting.splice(0)) item.reject(Error('View closed.'));
        },
    };
}

export function changePoll(read, {schedule, status, stop}, now = Date.now) {
    let offlineSince, delay = 5000;
    return async function poll() {
        try {
            await read();
            offlineSince = undefined;
            delay = 5000;
            status(false);
        } catch (error) {
            if (error.status && ![408,425,429].includes(error.status) && error.status < 500)
                return stop('Access ended. Open the reply again to check availability.');
            offlineSince ??= now();
            if (now() - offlineSince >= 60000) return stop('Connection lost. Open this reply again to reconnect.');
            status(true);
            delay = Math.min(15000, delay * 2);
        }
        schedule(poll, delay);
    };
}
