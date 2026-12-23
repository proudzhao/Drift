import { DanmakuOverlay } from "../components/DanmakuOverlay";
import { useVideoDanmaku } from "../hooks/useVideoDanmaku";
import "../App.css";
import "./videoDanmakuPreview.css";

const TRACKS = 5;
const STATUS = {
  disconnected: "等待 Chrome 连接",
  waiting: "等待视频同步",
  playing: "正在跟随",
  paused: "已暂停",
  buffering: "正在缓冲",
  stale: "播放样本中断",
  unavailable: "无法接收播放样本",
};

export function VideoDanmakuPreview() {
  const state = useVideoDanmaku({
    command: "start_video_danmaku_preview",
    settings: { trackCount: TRACKS, maxItems: 25, fontSize: 20, duration: 8 },
  });

  return (
    <main className="video-preview" data-status={state.status}>
      <header role="status" className="video-preview-status">
        {STATUS[state.status]}
      </header>
      <div className="video-preview-stage">
        <DanmakuOverlay
          items={state.items}
          onItemStart={state.startItem}
          onItemDone={state.removeItem}
          showEmotes={false}
          showUsername={false}
          topOffset={6}
          trackCount={TRACKS}
        />
      </div>
    </main>
  );
}
