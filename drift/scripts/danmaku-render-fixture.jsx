import { Profiler, useLayoutEffect } from 'react';
import { createRoot } from 'react-dom/profiling';
import { DanmakuOverlay } from '../src/components/DanmakuOverlay';
import { useDanmakuRuntime } from '../src/hooks/useDanmakuRuntime';
import { DEFAULT_APP_CONFIG } from '../src/types/config';

const stage = { width: 1136, height: 206, topOffset: 16 };
const session = { sessionId: 'bench', roomId: 6, requestedRoomId: 6, status: 'connected' };
const roomSessions = [session];
const arrivals = new Map();
const delays = [];
let runtime;
let renderMs = 0;
let scStarted = 0;

function onStart(id, right) {
  runtime.startDanmakuItem(id, right);
  const item = runtime.items.find(item => item.id === id);
  if (item.kind === 'super_chat') scStarted++;
  delays.push(performance.now() - arrivals.get(item.user));
}

function Demo({ config, ready }) {
  const current = useDanmakuRuntime({ stage, roomSessions, config, windowLabel: 'main' });
  useLayoutEffect(() => {
    runtime = current;
    ready();
  });
  return <DanmakuOverlay items={current.items} onItemStart={onStart}
    onItemDone={current.removeDanmakuItem} trackCount={5} showEmotes showUsername />;
}

window.mountBench = density => new Promise(ready => {
  const config = {
    ...DEFAULT_APP_CONFIG,
    appearance: { ...DEFAULT_APP_CONFIG.appearance, density, scrollDuration: 6, showUsername: true },
  };
  createRoot(document.getElementById('root')).render(
    <Profiler id="bench" onRender={(_, phase, duration) => { if (phase !== 'mount') renderMs += duration; }}>
      <Demo config={config} ready={ready} />
    </Profiler>,
  );
});

function percentile(samples, fraction) {
  const sorted = [...samples].sort((first, second) => first - second);
  return Number(sorted[Math.ceil(fraction * sorted.length) - 1]?.toFixed(2));
}

window.runBench = async rate => {
  const frames = [];
  let previous = await new Promise(requestAnimationFrame);
  let frame;
  function tick(now) {
    frames.push(now - previous);
    previous = now;
    frame = requestAnimationFrame(tick);
  }
  frame = requestAnimationFrame(tick);
  const start = performance.now();
  function send() {
    const now = performance.now();
    const due = Math.min(rate * 10, 1 + Math.floor((now - start) * rate / 1000));
    const messages = [];
    while (arrivals.size < due) {
      const index = arrivals.size;
      const user = `用户${String(index).padStart(4, '0')}`;
      arrivals.set(user, now);
      messages.push({
        roomId: session.roomId, id: String(index), user,
        kind: index === 0 ? 'super_chat' : 'danmaku',
        superChatPrice: index === 0 ? 100 : undefined,
        text: index % 2 ? '短句' : 'Hello 世界🎉 中英混排的长弹幕',
      });
    }
    if (messages.length) runtime.enqueueLiveBatch({ ...session, activeSourceCount: 2, fanMedalName: '粉丝牌', messages });
  }
  send();
  const timer = setInterval(send, 1000 / rate);
  await new Promise(resolve => setTimeout(resolve, 10000));
  clearInterval(timer);
  cancelAnimationFrame(frame);
  return {
    sent: arrivals.size, started: delays.length, scStarted,
    entryP50Ms: percentile(delays, 0.5), entryP95Ms: percentile(delays, 0.95),
    frames: frames.length, frameP95Ms: percentile(frames, 0.95),
    over34Ms: frames.filter(duration => duration > 34).length,
    renderMs: Number(renderMs.toFixed(2)),
  };
};
