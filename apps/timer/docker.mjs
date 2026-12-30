import timer from './index.mjs';

const tick = () => timer.scheduled({ scheduledTime: Date.now() }, process.env).catch(error => console.error(error.message));
void tick();
setInterval(tick, 60_000);
