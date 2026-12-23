import { useState } from "react";
import {
  Beaker, Dice5, Eraser, Gift, MessageSquareText, Play, RotateCcw, Send, Ship, Square, Star, X,
} from "lucide-react";
import {
  MOCK_KINDS, mockGifts, mockGuards, mockScenes, randomMockName, randomMockText,
  superChatColorForPrice, weightSum, type ManualMock, type MockAction, type MockSettings, type MockState,
} from "../data/mockDanmaku";
import type { LiveMessageKind } from "../types/danmaku";
import { GiftImage } from "./GiftImage";
import { IconButton } from "./ui";
import captain from "../assets/guard/captain.webp";
import prefect from "../assets/guard/prefect.webp";
import governor from "../assets/guard/governor.webp";

const ships = { 1: governor, 2: prefect, 3: captain };
const icons = { danmaku: MessageSquareText, gift: Gift, super_chat: Star, guard: Ship };
const labels = { danmaku: "弹幕", gift: "礼物", super_chat: "SC", guard: "上舰" };
const colors = { danmaku: "#1598a2", gift: "#e8993d", super_chat: "#eb6784", guard: "#916cd7" };
const clock = (seconds: number) => [Math.floor(seconds / 60), seconds % 60]
  .map(value => String(value).padStart(2, "0")).join(":");

export type MockDanmakuPanelProps = {
  state: MockState;
  onAction: (action: MockAction) => void;
  onClose?: () => void;
};

function MockNumber({ label, value, rate = false, onChange }: {
  label: string; value: number; rate?: boolean; onChange: (value: number) => void;
}) {
  const [draft, setDraft] = useState<string>();
  const min = rate ? 1 : 0;
  const max = rate ? 200 : 9999;
  return <input type="number" aria-label={label} min={min} max={max} step={rate ? 1 : "any"}
    value={draft ?? value} onBlur={() => setDraft(undefined)} onChange={event => {
      setDraft(event.target.value);
      const number = event.target.valueAsNumber;
      if (Number.isFinite(number)) onChange(Math.min(max, Math.max(min, rate ? Math.round(number) : number)));
    }} />;
}

function Automatic({ state, onAction }: MockDanmakuPanelProps) {
  const [settings, setSettings] = useState(state.settings);
  const { rate, weights, duration, scene } = settings;
  const sum = weightSum(weights);
  const share = (kind: LiveMessageKind) => sum ? weights[kind] * 100 / sum : 0;
  function change(patch: Partial<MockSettings>) {
    const next = { ...settings, ...patch };
    setSettings(next);
    onAction({ settings: next });
  }
  const changeRate = (value: number) => change({ scene: "自定义", rate: value });
  const ActionIcon = state.active ? Square : Play;
  return <>
    <label className="mock-line">模拟场景
      <select value={scene} onChange={event => {
        const selected = mockScenes.find(item => item.scene === event.target.value);
        change(selected ? { ...selected, duration } : { scene: "自定义" });
      }}>
        {mockScenes.map(item => <option key={item.scene}>{item.scene}</option>)}
        <option>自定义</option>
      </select>
    </label>
    <div>
      <div className="mock-line">消息配比 <small>{sum ? "按权重随机分配" : "至少一项权重大于 0"}</small></div>
      <div className="mock-meter" aria-hidden>{MOCK_KINDS.map(kind =>
        <span key={kind} style={{ background: colors[kind], width: `${share(kind)}%` }} />)}</div>
      <div className="mock-options mock-weights">{MOCK_KINDS.map(kind => {
        const name = kind === "danmaku" ? "普通弹幕" : labels[kind];
        const percentage = share(kind);
        return <label key={kind}>
          <span><i style={{ background: colors[kind] }} />{name}</span>
          <MockNumber label={`${name}权重`} value={weights[kind]}
            onChange={value => change({ scene: "自定义", weights: { ...weights, [kind]: value } })} />
          <small>{percentage > 0 && percentage < 0.1 ? "<0.1" : Number(percentage.toFixed(1))}%</small>
        </label>;
      })}</div>
    </div>
    <div className="mock-line mock-divider">发送速率
      <input type="range" min={1} max={200} aria-label="Mock 弹幕速率" value={rate} onChange={event => changeRate(Number(event.target.value))} />
      <MockNumber label="每秒条数" value={rate} rate onChange={changeRate} />
      <small>条/秒</small>
    </div>
    <div className="mock-line">运行时长<div className="mock-options">
      {[0, 30, 60, 300].map((seconds, index) => <button key={seconds} aria-pressed={duration === seconds}
        onClick={() => change({ duration: seconds })}>{["持续", "30 秒", "1 分钟", "5 分钟"][index]}</button>)}
    </div></div>
    <footer className="mock-line mock-divider">
      <small>已生成 {state.totalGenerated.toLocaleString()} 条</small><small>{clock(state.elapsed)}</small>
      <button className="mock-plain ml-auto" onClick={() => onAction("clear")}><Eraser size={15} />清屏</button>
      <button className="mock-primary" disabled={!state.active && !sum} aria-label={state.active ? "停止 Mock" : "启动 Mock"}
        onClick={() => onAction(state.active ? "stop" : "start")}><ActionIcon size={15} />{state.active ? "停止模拟" : "开始模拟"}</button>
    </footer>
  </>;
}

function Manual({ state, onAction }: MockDanmakuPanelProps) {
  const [kind, setKind] = useState<LiveMessageKind>("danmaku");
  const [name, setName] = useState("月光来信");
  const [text, setText] = useState("好想在这里露营，等一场日落！");
  const [color, setColor] = useState("#ffffff");
  const [price, setPrice] = useState("100");
  const [duration, setDuration] = useState(0);
  const [message, setMessage] = useState("感谢分享这么美的风景！");
  const [level, setLevel] = useState<1 | 2 | 3>(3);
  const [query, setQuery] = useState("");
  const [giftId, setGiftId] = useState(mockGifts[0].giftId);
  const [count, setCount] = useState("1");
  const [last, setLast] = useState<ManualMock>();
  const visible = mockGifts.filter(gift => gift.giftName.toLowerCase().includes(query.trim().toLowerCase()));
  const gift = visible.find(item => item.giftId === giftId) ?? visible[0];
  const valid = {
    danmaku: !!text.trim(), gift: gift && Number.isInteger(+count) && +count >= 1 && +count <= 9999,
    super_chat: !!message.trim() && Number.isInteger(+price) && +price >= 1 && +price <= 999999, guard: true,
  };
  function send() {
    const user = name.trim() || randomMockName();
    const manual: ManualMock = kind === "danmaku" ? { kind, user, text, color }
      : kind === "gift" ? { kind, user, giftId: gift.giftId, count: +count }
      : kind === "super_chat" ? { kind, user, text: message, price: +price, duration }
      : { kind, user, level };
    setLast(manual);
    onAction({ manual });
  }
  return <>
    <div className="mock-options mock-types">{MOCK_KINDS.map(type => {
      const Icon = icons[type];
      return <button key={type} aria-pressed={kind === type} onClick={() => setKind(type)}><Icon size={15} />{labels[type]}</button>;
    })}</div>
    <div className="mock-line"><label htmlFor="mock-user">发送者</label>
      <input id="mock-user" value={name} maxLength={16} placeholder="随机昵称" onChange={event => setName(event.target.value)} />
      <button className="mock-plain" onClick={() => setName(randomMockName())}><Dice5 size={15} />随机</button>
    </div>
    {kind === "danmaku" && <>
      <div className="mock-line"><label htmlFor="mock-text">弹幕内容</label>
        <label className="mock-line"><small>文字颜色</small><input type="color" value={color} onChange={event => setColor(event.target.value)} /></label>
      </div>
      <textarea id="mock-text" value={text} maxLength={240} onChange={event => setText(event.target.value)} />
      <div className="mock-line"><small>随机生成</small><div className="mock-options">
        {["短句", "中句", "超长", "表情"].map(type => <button key={type} onClick={() => setText(randomMockText(type))}>{type}</button>)}
      </div></div>
      <div className="mock-example" style={{ color }}><span>{name || "随机昵称"}：{text}</span></div>
    </>}
    {kind === "gift" && <>
      <div className="mock-line"><input type="search" placeholder="搜索礼物" aria-label="搜索礼物" value={query} onChange={event => setQuery(event.target.value)} />
        <button className="mock-plain" onClick={() => {
          const choices = mockGifts.filter(item => item !== gift);
          setQuery(""); setGiftId(choices[Math.floor(Math.random() * choices.length)].giftId);
        }}><Dice5 size={15} />随机</button></div>
      <div className="mock-gifts">{visible.map(item => <button key={item.giftId} aria-pressed={gift === item} onClick={() => setGiftId(item.giftId)}>
        <GiftImage id={item.giftId} />{item.giftName}
      </button>)}{!visible.length && <small className="col-span-full">没有匹配的礼物</small>}</div>
      <div className="mock-line"><label htmlFor="mock-count">数量</label><input id="mock-count" type="number" min={1} max={9999} value={count} onChange={event => setCount(event.target.value)} />
        <div className="mock-options">{[1, 10, 66, 99, 520].map(value => <button key={value} aria-pressed={+count === value} onClick={() => setCount(String(value))}>×{value}</button>)}</div>
      </div>
    </>}
    {kind === "super_chat" && <>
      <div className="mock-line"><label htmlFor="mock-price">金额 (¥)</label>
        <input id="mock-price" type="number" min={1} max={999999} value={price} onChange={event => setPrice(event.target.value)} />
        <label htmlFor="mock-time" title="模拟消息的时长字段，不改变弹幕滚动速度">SC 时长</label><select id="mock-time" value={duration} onChange={event => setDuration(+event.target.value)}>
          {[0, 5, 10, 30, 60].map(value => <option key={value} value={value}>{value ? `${value} 秒` : "自动"}</option>)}
        </select>
      </div>
      <div className="mock-options mock-prices">{[30, 50, 100, 500, 1000, 2000].map(value =>
        <button key={value} aria-pressed={+price === value} onClick={() => setPrice(String(value))}>¥{value}</button>)}</div>
      <textarea aria-label="SC 留言" maxLength={120} value={message} onChange={event => setMessage(event.target.value)} />
      <div className="mock-example" style={{ background: superChatColorForPrice(+price), color: +price < 30 || (+price >= 100 && +price < 1000) ? "#172535" : "white" }}>
        <b>¥{price || "—"}</b><span>{name || "随机昵称"}：{message}</span>
      </div>
    </>}
    {kind === "guard" && <>
      <strong>大航海等级</strong>
      <div className="mock-options mock-ships">{mockGuards.map(guard =>
        <button key={guard.level} aria-pressed={level === guard.level} onClick={() => setLevel(guard.level)}>
          <img src={ships[guard.level]} alt="" draggable={false} />{guard.name}
        </button>)}</div>
      <div className="mock-line"><small className="truncate">{name || "随机昵称"} 开通了{mockGuards.find(guard => guard.level === level)?.name}</small>
        {state.queuedGuards > 0 && <small>排队 {state.queuedGuards} 条</small>}</div>
    </>}
    <footer className="mock-line mock-divider">
      <button className="mock-plain" onClick={() => onAction("clear")}><Eraser size={15} />清屏</button>
      <button className="mock-plain" disabled={!last} onClick={() => last && onAction({ manual: last })}><RotateCcw size={15} />重复上次</button>
      <button className="mock-primary ml-auto" disabled={!valid[kind]} onClick={send}><Send size={15} />{kind === "guard" ? "模拟上舰" : `发送${kind === "super_chat" ? " SC" : labels[kind]}`}</button>
    </footer>
  </>;
}

export function MockDanmakuPanel(props: MockDanmakuPanelProps) {
  const { state, onClose } = props;
  const [manual, setManual] = useState(false);
  return <section aria-label="Mock 弹幕控制" className="drift-theme-transition overlay-mock-panel pointer-events-auto z-[2] select-none text-[var(--drift-ui-ink)]">
    <header className="overlay-drawer-header gap-2">
      <strong className="flex items-center gap-2"><Beaker size={16} />Mock 弹幕</strong>
      <small className="ml-auto" role="status">{state.blocked ?? (state.active ? "模拟中" : "已停止")}</small>
      {onClose && <IconButton aria-label="关闭 Mock 弹幕" size="sm" onClick={onClose}><X size={15} /></IconButton>}
    </header>
    <div className="mock-options mock-tabs">
      <button aria-pressed={!manual} onClick={() => setManual(false)}>自动模拟</button>
      <button aria-pressed={manual} onClick={() => setManual(true)}>手动发送</button>
    </div>
    <fieldset hidden={manual} disabled={!!state.blocked}><Automatic {...props} /></fieldset>
    <fieldset hidden={!manual} disabled={!!state.blocked}><Manual {...props} /></fieldset>
  </section>;
}
