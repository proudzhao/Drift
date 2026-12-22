(() => {
  if (globalThis.driftVideoCaptureInstalled || window.top !== window ||
      location.origin !== 'https://www.bilibili.com') return;
  globalThis.driftVideoCaptureInstalled = true;

  const events = ['timeupdate', 'playing', 'pause', 'waiting', 'seeking', 'seeked', 'ratechange',
    'ended', 'loadedmetadata', 'emptied', 'durationchange'];

  function identity() {
    const mediaId = /^\/bangumi\/play\/((?:ep|ss)[1-9]\d{0,15})\/?$/.exec(location.pathname)?.[1];
    if (mediaId && Number.isSafeInteger(Number(mediaId.slice(2)))) return { mediaId, page: 1 };
    const bvid = /^\/video\/(BV[\dA-Za-z]{10})(?:\/|$)/.exec(location.pathname)?.[1];
    const page = Number(new URLSearchParams(location.search).get('p') ?? '1');
    if (bvid && Number.isSafeInteger(page) && page > 0 && page <= 0xffffffff) return { bvid, page };
  }

  function readCid() {
    let cid = null;
    const receive = ({ detail }) => {
      if (Number.isSafeInteger(detail) && detail > 0) cid = detail;
    };
    document.addEventListener('drift-video-cid', receive, { once: true });
    document.dispatchEvent(new Event('drift-video-read-cid'));
    document.removeEventListener('drift-video-cid', receive);
    return cid;
  }

  chrome.runtime.onConnect.addListener(port => {
    if (port.name !== 'drift-video-preview') return;
    const initial = identity();
    let player;
    let previousPage;
    let previousRoute;
    let previousCid;
    let lastSent = -Infinity;
    let needsInvalidate = true;
    let left = false;

    function sample(event) {
      if (left) return;
      const video = identity();
      if (!initial || !video || video.bvid !== initial.bvid) {
        left = true;
        port.postMessage({ kind: 'leave' });
        return;
      }
      const now = performance.now();
      if (event === 'timeupdate' && now - lastSent < 100) return;
      const cid = player ? readCid() : null;
      if (needsInvalidate || video.page !== previousPage || video.mediaId !== previousRoute ||
          (previousCid && cid !== previousCid) || event === 'emptied') {
        port.postMessage({ kind: 'invalidate' });
        needsInvalidate = false;
        previousPage = video.page;
        previousRoute = video.mediaId;
        previousCid = cid;
      }
      if (!player || event === 'emptied') return;
      if (cid) previousCid = cid;
      lastSent = now;
      const { currentTime, playbackRate, paused, seeking, ended, readyState } = player;
      port.postMessage({ kind: 'sample', sample: {
        ...video, positionMs: Math.round(currentTime * 1000), playbackRate, seeking,
        identity: { cid, ready: readyState >= 2 },
        state: ended ? 'ended' : paused ? 'paused' : readyState < 3 ? 'buffering' : 'playing',
      } });
    }

    const onMedia = event => sample(event.type);
    function inspect() {
      const players = [...document.querySelectorAll('video')].filter(el => el.getClientRects().length);
      const next = players.length === 1 ? players[0] : undefined;
      if (next !== player) {
        for (const event of events) player?.removeEventListener(event, onMedia);
        player = next;
        for (const event of events) player?.addEventListener(event, onMedia);
        needsInvalidate = true;
      }
      const video = identity();
      if (needsInvalidate || !video || video.bvid !== initial?.bvid || video.page !== previousPage ||
          video.mediaId !== previousRoute || (video.mediaId && player && readCid() !== previousCid)) {
        sample('element');
      }
    }

    const interval = setInterval(inspect, 200);
    document.addEventListener('visibilitychange', onMedia);
    port.onDisconnect.addListener(() => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onMedia);
      for (const event of events) player?.removeEventListener(event, onMedia);
    });
    inspect();
  });
})();
