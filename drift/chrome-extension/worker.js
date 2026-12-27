importScripts('host.js');
const VIDEO_URL = /^https:\/\/www\.bilibili\.com\/(?:video\/(BV[\dA-Za-z]{10})|bangumi\/play\/(?:ep|ss)[1-9]\d{0,15})\/?(?:[?#]|$)/;
const CAPTURE_PORT = 'drift-video-preview';
const DEFAULT_TITLE = '连接直播间或跟随视频';
const LIVE_URL = /^https:\/\/live\.bilibili\.com\/([1-9]\d{0,15})\/?(?:[?#]|$)/;
const pendingLive = new Set();
let active;

function setAction(tabId, title, text = '') {
  void chrome.action.setTitle({ tabId, title: `Drift · ${title}` }).catch(() => {});
  void chrome.action.setBadgeText({ tabId, text }).catch(() => {});
}

function finish(session, title = DEFAULT_TITLE, badge = '') {
  if (active !== session) return;
  active = undefined;
  clearTimeout(session.timeout);
  session.capture?.disconnect();
  session.native?.disconnect();
  if (!session.liveRequested) setAction(session.tabId, title, badge);
  if (session.nextTab) void start(session.nextTab);
}

function send(session, payload) {
  try {
    session.native.postMessage({ ...payload, session: session.id, sequence: session.sequence++ });
  } catch {
    finish(session, '连接已断开，请点击重试', '!');
  }
}

function stop(session) {
  if (session.stopping) return;
  session.stopping = true;
  if (!session.started) {
    finish(session);
    return;
  }
  setAction(session.tabId, '正在停止');
  session.timeout = setTimeout(() => finish(session), 3000);
  send(session, { kind: 'stop' });
}

function receiveSample(session, message) {
  if (active !== session || session.stopping) return;
  if (message.kind === 'leave' || (message.kind === 'sample' && message.sample.bvid !== session.bvid)) {
    stop(session);
    return;
  }
  if (message.kind === 'invalidate') {
    send(session, { kind: 'invalidate', generation: ++session.generation });
  } else if (message.kind === 'sample' && session.generation > 0) {
    send(session, { ...message.sample, kind: 'sample', generation: session.generation });
  }
}

function readPageCid() {
  if (globalThis.driftVideoCidReader) return;
  globalThis.driftVideoCidReader = true;
  document.addEventListener('drift-video-read-cid', () => {
    let cid = window.__INITIAL_STATE__?.cid;
    const route = /^\/bangumi\/play\/(ep|ss)(\d+)\/?$/.exec(location.pathname);
    if (route) {
      let manifest;
      try { manifest = window.player?.getManifest?.(); } catch {}
      const info = window.__playinfo__?.result?.play_view_business_info;
      const episode = info?.episode_info ?? window.__INITIAL_STATE__?.epInfo;
      const current = manifest?.cid ? manifest : {
        cid: episode?.cid,
        episodeId: episode?.ep_id ?? episode?.id,
        seasonId: info?.season_info?.season_id ?? window.__INITIAL_STATE__?.mediaInfo?.season_id,
      };
      const id = route[1] === 'ep' ? current.episodeId : current.seasonId;
      cid = id && Number(id) !== Number(route[2]) ? null : Number(current.cid);
    }
    document.dispatchEvent(new CustomEvent('drift-video-cid', {
      detail: Number.isSafeInteger(cid) && cid > 0 ? cid : null,
    }));
  });
}

async function start(tab) {
  const route = VIDEO_URL.exec(tab.url ?? '');
  if (!route || tab.id === undefined) return;
  const session = active = {
    id: crypto.randomUUID(), tabId: tab.id, bvid: route[1], sequence: 0, generation: 0,
  };
  setAction(tab.id, '正在连接 Drift', '…');
  try {
    const target = { tabId: tab.id, frameIds: [0] };
    const [cidReader] = await chrome.scripting.executeScript({ target, world: 'MAIN', func: readPageCid });
    if (active !== session) return;
    const [capture] = await chrome.scripting.executeScript({ target, files: ['capture.js'] });
    if (active !== session) return;
    if (capture.frameId !== 0 || !capture.documentId || capture.documentId !== cidReader.documentId) {
      finish(session, '页面已切换，请点击重试', '!');
      return;
    }
    const native = session.native = chrome.runtime.connectNative(HOST);
    native.onDisconnect.addListener(() => {
      const error = chrome.runtime.lastError?.message;
      if (session.stopping) finish(session);
      else if (session.started) finish(session, 'Drift 已断开，请打开 Drift 后重试', '!');
      else finish(session, error ? '原生助手未注册或无法启动' : '连接已断开，请点击重试', '!');
    });
    native.onMessage.addListener(reply => {
      if (active !== session) return;
      switch (reply.kind) {
        case 'started': {
          clearTimeout(session.timeout);
          session.started = true;
          const port = session.capture = chrome.tabs.connect(tab.id, {
            name: CAPTURE_PORT, documentId: capture.documentId,
          });
          port.onMessage.addListener(message => receiveSample(session, message));
          port.onDisconnect.addListener(() => {
            void chrome.runtime.lastError;
            if (active === session) stop(session);
          });
          setAction(tab.id, '等待播放器 · 点击停止', '…');
          break;
        }
        case 'receiver-unavailable':
          finish(session, '请先启动 Drift', '!');
          break;
        case 'busy':
          finish(session, 'Drift 已在跟随另一个会话', '!');
          break;
        case 'stopped':
          finish(session);
          break;
        case 'sampled':
        case 'paused':
        case 'buffering':
        case 'seeking':
        case 'ended':
        case 'invalidated': {
          if (session.stopping) break;
          if (reply.kind === 'invalidated' || reply.danmaku?.segmentsLoaded) session.failure = undefined;
          if (reply.danmaku?.failure) session.failure = reply.danmaku.failure;
          const state = session.failure === 'part-not-found' ? '剧集或分 P 不匹配，请刷新页面后重试'
            : session.failure ? '弹幕加载失败，请检查网络和播放权限后重试'
            : reply.danmaku?.confirmed && reply.kind === 'sampled' ? '正在跟随'
            : reply.danmaku?.confirmed && reply.kind === 'paused' ? '等待播放' : '等待同步';
          if (session.status !== state) {
            session.status = state;
            setAction(tab.id, `${state} · 点击停止`, session.failure ? '!' : 'ON');
          }
          break;
        }
        default:
          finish(session, '点播协议错误，请更新扩展和 Drift 后重试', '!');
      }
    });
    session.timeout = setTimeout(() => finish(session, '连接超时，请点击重试', '!'), 5000);
    send(session, { kind: 'start', protocol: 2 });
  } catch {
    finish(session, '无法读取播放器，请刷新视频页后重试', '!');
  }
}

async function connectLive(tabId, roomId) {
  if (pendingLive.has(tabId)) return;
  pendingLive.add(tabId);
  const video = active;
  let timeout;
  setAction(tabId, '正在请求连接直播间', '…');
  try {
    const reply = await Promise.race([
      chrome.runtime.sendNativeMessage(HOST, { kind: 'connect-live', protocol: 2, roomId }),
      new Promise(resolve => { timeout = setTimeout(() => resolve({ kind: 'live-failed' }), 5000); }),
    ]);
    switch (reply?.kind) {
      case 'live-requested':
      case 'live-active':
        if (video && active === video) {
          video.liveRequested = video.tabId === tabId;
          stop(video);
        }
        setAction(tabId, reply.kind === 'live-active' ? '直播间已在连接列表中' : '已请求连接，请在 Drift 查看状态', '✓');
        break;
      case 'live-limit':
        setAction(tabId, '已达 5 个直播间上限，请先在 Drift 断开一个', '!');
        break;
      case 'live-retry':
        setAction(tabId, '请在 Drift 的直播间列表查看状态并重试', '!');
        break;
      case 'receiver-unavailable':
        setAction(tabId, '请先启动 Drift', '!');
        break;
      case 'busy':
      case 'live-failed':
        setAction(tabId, '无法发起连接，请在 Drift 查看状态', '!');
        break;
      default:
        setAction(tabId, '暂不支持直播连接，请更新 Drift 和扩展', '!');
    }
  } catch {
    setAction(tabId, '请检查 Drift 和本机助手是否已启用', '!');
  } finally {
    clearTimeout(timeout);
    pendingLive.delete(tabId);
  }
}

chrome.action.onClicked.addListener(tab => {
  if (tab.id === undefined) return;
  const roomId = Number(LIVE_URL.exec(tab.url ?? '')?.[1]);
  if (Number.isSafeInteger(roomId)) {
    return connectLive(tab.id, roomId);
  } else if (!VIDEO_URL.test(tab.url ?? '')) {
    setAction(tab.id, '请打开 B 站直播间、普通视频、番剧或影视播放页', '!');
  } else if (!active) {
    return start(tab);
  } else {
    active.nextTab = active.tabId === tab.id ? undefined : tab;
    stop(active);
  }
});
