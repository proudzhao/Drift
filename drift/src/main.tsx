import React from "react";
import ReactDOM from "react-dom/client";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import App from "./App";
import { EditDockWindow } from "./components/EditDockWindow";

const videoPreview =
  import.meta.env.DEV &&
  isTauri() &&
  getCurrentWebviewWindow().label === "video-danmaku-preview";
const VideoPreview = videoPreview
  ? React.lazy(async () => {
      const { VideoDanmakuPreview } = await import("./preview/VideoDanmakuPreview");
      return { default: VideoDanmakuPreview };
    })
  : null;

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    {isTauri() && getCurrentWebviewWindow().label === "edit-dock" ? <EditDockWindow /> : VideoPreview ? (
      <React.Suspense fallback={null}>
        <VideoPreview />
      </React.Suspense>
    ) : (
      <App />
    )}
  </React.StrictMode>,
);
