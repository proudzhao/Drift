import type { DanmakuItem, LiveMessage, LiveMessageKind } from "../types/danmaku";

export const MOCK_KINDS: readonly LiveMessageKind[] = [
  "danmaku", "gift", "super_chat", "guard",
];

export type MockSettings = {
  scene: string;
  weights: Record<LiveMessageKind, number>;
  rate: number;
  duration: number;
};

function scene(name: string, rate: number, danmaku: number, gift = 0, super_chat = 0, guard = 0): MockSettings {
  return { scene: name, rate, weights: { danmaku, gift, super_chat, guard }, duration: 0 };
}

export const mockScenes = [
  scene("日常直播", 5, 97, 2.5, 0.4, 0.1),
  scene("热门直播", 20, 94, 5, 0.8, 0.2),
  scene("互动专场", 10, 75, 20, 4, 1),
  scene("纯文字", 10, 100),
  scene("压力测试", 100, 100),
];

export function validMockSettings({ rate, duration, weights }: MockSettings) {
  return Number.isInteger(rate) && rate >= 1 && rate <= 200 && [0, 30, 60, 300].includes(duration)
    && MOCK_KINDS.every(kind => Number.isFinite(weights?.[kind]) && weights[kind] >= 0 && weights[kind] <= 9999);
}

export function weightSum(weights: MockSettings["weights"]) {
  return MOCK_KINDS.reduce((sum, kind) => sum + weights[kind], 0);
}

export function randomKind(weights: MockSettings["weights"]) {
  let roll = Math.random() * weightSum(weights);
  return MOCK_KINDS.find(kind => (roll -= weights[kind]) < 0);
}

export type ManualMock = { user: string } & (
  | { kind: "danmaku"; text: string; color: string }
  | { kind: "gift"; giftId: number; count: number }
  | { kind: "super_chat"; text: string; price: number; duration: number }
  | { kind: "guard"; level: 1 | 2 | 3 }
);

export type MockAction = "start" | "stop" | "clear" | { settings: MockSettings } | { manual: ManualMock };
export type MockState = {
  active: boolean;
  settings: MockSettings;
  elapsed: number;
  totalGenerated: number;
  blocked?: string;
  queuedGuards: number;
};

export const initialMock: MockState = {
  active: false, settings: mockScenes[0], elapsed: 0, totalGenerated: 0, queuedGuards: 0,
};

type MockSegmentedMessage = {
  text: string;
  segments: NonNullable<LiveMessage["segments"]>;
};

function makeMockEmoteDataUrl(fill: string, accent: string, label: string) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="${fill}"/><circle cx="22" cy="25" r="5" fill="#202124"/><circle cx="42" cy="25" r="5" fill="#202124"/><path d="M20 41c7 7 17 7 24 0" fill="none" stroke="#202124" stroke-width="5" stroke-linecap="round"/><circle cx="50" cy="14" r="8" fill="${accent}"/><text x="32" y="57" text-anchor="middle" font-size="10" font-family="Arial, sans-serif" fill="#202124">${label}</text></svg>`;
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

const mockEmoteMessages: MockSegmentedMessage[] = [
  {
    text: "这个表情刚好[星星]",
    segments: [
      { type: "text", text: "这个表情刚好" },
      {
        type: "emote",
        text: "[星星]",
        url: makeMockEmoteDataUrl("#ffe27a", "#7bc7ff", "STAR"),
        width: 64,
        height: 64,
      },
    ],
  },
  {
    text: "[看病]",
    segments: [
      {
        type: "emote",
        text: "[看病]",
        url: makeMockEmoteDataUrl("#b8f3d4", "#ff8ea3", "OK"),
        width: 64,
        height: 64,
        isLarge: true,
      },
    ],
  },
  {
    text: "主播状态[点赞]太好了",
    segments: [
      { type: "text", text: "主播状态" },
      {
        type: "emote",
        text: "[点赞]",
        url: makeMockEmoteDataUrl("#b9d7ff", "#ffd166", "LIKE"),
        width: 64,
        height: 64,
      },
      { type: "text", text: "太好了" },
    ],
  },
];

const sampleTexts = [
  "主播刚才那句可以截图当壁纸",
  "前排路过，顺手把咖啡续上",
  "这条弹幕正在优雅地横穿屏幕",
  "有人看到我的消息吗，看到扣个 1",
  "今天的弹幕氛围很松弛",
  "别急，我已经在认真假装懂了",
  "这速度刚好，不晃眼",
  "Command+Option+K 切换编辑模式",
  "如果这条飘完不再回来，就说明它长大了",
  "弹幕从右边来，带着一点点仪式感",
  "我宣布这里是桌面观赛最佳位置",
  "主播讲重点了，手里的零食先暂停",
  "星瞳一开口，屏幕都亮了一点",
  "瞳宝今天这个状态也太灵了",
  "舞台感来了，桌面弹幕也跟着起飞",
  "这段可以循环看十遍",
  "星瞳的表情管理一直很在线",
  "前排递荧光棒，氛围组集合",
  "刚切进来就被可爱到了",
  "瞳门！",
  "歌声一出来，工作都暂停三分钟",
  "今天也是被星瞳治愈的一天",
];

const mockUsers = [
  "吃瓜群众007",
  "弹幕小能手",
  "路过的一只",
  "前排围观专业户",
  "屏幕清洁工",
  "深夜摸鱼人",
  "哈哈哈怪",
  "精准吐槽官",
  "社恐患者",
  "暴躁老哥在线",
  "课代表来了",
  "显微镜女孩",
  "哲学の路人",
  "今天也很元气",
  "退休弹幕员",
];

const shortTexts = [
  "哈哈哈",
  "来了来了",
  "？？？",
  "好活",
  "草",
  "打卡",
  "前排",
  "笑死",
  "真实",
  "确实",
  "6",
  "可以",
  "哇",
  "妙啊",
  "牛",
];

const mediumTexts = [
  "这个操作太秀了吧",
  "主播今天状态好好",
  "有人解释一下发生什么了吗",
  "刚刚那波我没看清",
  "弹幕飘过一下",
  "今天直播间氛围真不错",
  "这段笑死我了",
];

const longTexts = [
  "我觉得这个游戏的音乐可以再优化一下，但整体玩法真的很不错，上头的很",
  "刚下班回家就打开直播间，就是想听听主播的声音放松一下，弹幕飘起来很有氛围感",
  "有人分享一下最近有什么好玩的游戏吗，想周末和朋友一起玩，弹幕推荐一下",
  "主播刚才讲的那个操作思路让我突然想通了一个困扰很久的问题，太感谢了",
  "做菜的教程看再多也不如自己动手试试，主播真的适合当老师好好好",
];

export const mockGifts = [
  { giftId: 34016, giftName: "小花花" },
  { giftId: 34391, giftName: "人气票" },
  { giftId: 31212, giftName: "打call" },
  { giftId: 30758, giftName: "这个好诶" },
  { giftId: 31039, giftName: "牛哇牛哇" },
  { giftId: 34021, giftName: "小电视飞船" },
  { giftId: 34980, giftName: "告白气球" },
];
export const mockGuards = [
  { level: 3, name: "舰长" },
  { level: 2, name: "提督" },
  { level: 1, name: "总督" },
] as const;
const mockSuperChats = [
  {
    text: "这条 SC 想让弹幕稍微醒目一点",
    price: 30,
    duration: 60,
  },
  {
    text: "主播刚才那段太精彩了",
    price: 50,
    duration: 90,
  },
  {
    text: "前排支持一下，继续加油",
    price: 10,
    duration: 45,
  },
  { text: "点一首今晚的安可曲！", price: 100, duration: 120 },
  { text: "一周年快乐，下次直播见！", price: 500, duration: 300 },
  { text: "感谢这一年的陪伴，祝新巡演顺利！", price: 1000, duration: 600 },
] as const;

let mockSeq = 0;

function pick<T>(list: readonly T[]): T {
  return list[Math.floor(Math.random() * list.length)];
}

function cloneSegments(segments: NonNullable<LiveMessage["segments"]>) {
  return segments.map((segment) => ({ ...segment }));
}

function buildMockEmoteMessage(id: string, user: string): LiveMessage {
  const sample = pick(mockEmoteMessages);
  return {
    id,
    kind: "danmaku",
    user,
    text: sample.text,
    segments: cloneSegments(sample.segments),
  };
}

function buildMockSuperChatMessage(id: string, user: string): LiveMessage {
  const sample = pick(mockSuperChats);
  return {
    id,
    kind: "super_chat",
    user,
    text: sample.text,
    superChatPrice: sample.price,
    superChatDuration: sample.duration,
    superChatColor: superChatColorForPrice(sample.price),
  };
}

export function superChatColorForPrice(price: number) {
  if (price >= 2000) return "#ab1932";
  if (price >= 1000) return "#e54d4d";
  if (price >= 500) return "#e09544";
  if (price >= 100) return "#e2b52b";
  if (price >= 50) return "#437d9e";
  if (price >= 30) return "#2a60b3";
  return "#eff6ff";
}

export const randomMockName = () => pick(mockUsers);
export function randomMockText(type: string) {
  if (type === "表情") return pick(mockEmoteMessages).text;
  if (type === "超长") return longTexts.join("，");
  return type === "短句" ? pick(shortTexts) : pick(mediumTexts);
}

export function manualMockMessage(input: ManualMock): LiveMessage | undefined {
  const user = input.user.trim() || randomMockName();
  const id = `mock-manual-${Date.now()}-${++mockSeq}`;
  const { kind } = input;
  if (kind === "gift") {
    const gift = mockGifts.find(entry => entry.giftId === input.giftId);
    if (!gift || !Number.isInteger(input.count) || input.count < 1 || input.count > 9999) return;
    return { id, user, kind, ...gift, giftCount: input.count, text: `${user} 送出 ${gift.giftName} x${input.count}` };
  }
  if (kind === "guard") {
    const guard = mockGuards.find(entry => entry.level === input.level);
    if (!guard) return;
    return { id, user, kind, guardLevel: guard.level, guardName: guard.name, text: `${user} 开通 ${guard.name}` };
  }
  const text = input.text.trim();
  if (!text) return;
  if (kind === "super_chat") {
    const { price, duration } = input;
    if (!Number.isInteger(price) || price < 1 || price > 999999) return;
    const sample = mockSuperChats.filter(item => item.price <= price).sort((left, right) => right.price - left.price)[0];
    return { id, user, kind, text, superChatPrice: price, superChatColor: superChatColorForPrice(price),
      superChatDuration: duration || sample?.duration || 45 };
  }
  const emote = mockEmoteMessages.find(entry => entry.text === text);
  return { id, user, kind, text, textColor: input.color, segments: emote && cloneSegments(emote.segments) };
}

export function generateMockMessage(kind: LiveMessageKind, textOnly = false): LiveMessage {
  mockSeq += 1;

  const user = pick(mockUsers);
  if (kind === "super_chat") {
    return buildMockSuperChatMessage(
      `mock-super-chat-${Date.now()}-${mockSeq}`,
      user,
    );
  }

  if (kind === "guard") {
    const guard = pick(mockGuards);
    return {
      id: `mock-guard-${Date.now()}-${mockSeq}`,
      kind: "guard",
      user,
      text: `${user} 开通 ${guard.name}`,
      guardLevel: guard.level,
      guardName: guard.name,
    };
  }

  if (kind === "gift") {
    const { giftId, giftName } = pick(mockGifts);
    const giftCount = 1 + Math.floor(Math.random() * 5);
    return {
      id: `mock-gift-${Date.now()}-${mockSeq}`,
      kind: "gift",
      user,
      text: `${user} 送出 ${giftName} x${giftCount}`,
      giftId,
      giftName,
      giftCount,
    };
  }

  const roll = Math.random();
  if (!textOnly && roll >= 0.88) {
    return buildMockEmoteMessage(`mock-emote-${Date.now()}-${mockSeq}`, user);
  }

  let text: string;
  if (roll < 0.35) {
    text = pick(shortTexts);
  } else if (roll < 0.75) {
    text = pick(mediumTexts);
  } else {
    text = pick(longTexts);
  }

  return {
    id: `mock-${Date.now()}-${mockSeq}`,
    kind: "danmaku",
    user,
    text,
  };
}

export function createMockDanmakuItems(): DanmakuItem[] {
  const items: DanmakuItem[] = sampleTexts.map((text, index) => ({
    id: `mock-${index}`,
    kind: "danmaku",
    text,
    track: index % 5,
    duration: 12 + (index % 3) * 2,
    delay: index * 1.3,
    createdAt: Date.now(),
  }));
  const emotePreview = mockEmoteMessages[0];
  return [
    ...items,
    {
      id: "mock-emote-preview",
      kind: "danmaku",
      user: "表情用户",
      text: emotePreview.text,
      segments: cloneSegments(emotePreview.segments),
      track: 0,
      duration: 13,
      delay: 1.1,
      createdAt: Date.now(),
    },
    {
      id: "mock-gift-preview",
      kind: "gift",
      user: "送礼用户",
      text: "送礼用户 送出 小花花 x3",
      giftId: 34016,
      giftName: "小花花",
      giftCount: 3,
      track: 1,
      duration: 14,
      delay: 2.4,
      createdAt: Date.now(),
    },
    {
      id: "mock-guard-preview",
      kind: "guard",
      user: "上舰用户",
      text: "上舰用户 开通 舰长",
      track: 2,
      duration: 15,
      delay: 4.2,
      createdAt: Date.now(),
    },
    {
      id: "mock-super-chat-preview",
      kind: "super_chat",
      user: "SC 用户",
      text: "Mock 醒目留言基础样例",
      superChatPrice: 30,
      superChatDuration: 60,
      superChatColor: "#2a60b3",
      track: 3,
      duration: 15,
      delay: 5.5,
      createdAt: Date.now(),
    },
  ];
}

export function createFollowedUserPreviewItems(): DanmakuItem[] {
  const base = {
    duration: 18,
    delay: 0,
    createdAt: 1,
    followedUser: true,
  } as const;

  return [
    {
      ...base,
      id: "follow-danmaku",
      kind: "danmaku",
      user: "关注用户A",
      text: "普通弹幕",
      track: 0,
    },
    {
      ...base,
      id: "follow-sc",
      kind: "super_chat",
      user: "关注用户B",
      text: "醒目留言",
      track: 1,
      superChatPrice: 100,
      superChatColor: "#e2b52b",
    },
    {
      ...base,
      id: "follow-gift",
      kind: "gift",
      user: "关注用户C",
      text: "关注用户C 送出 小花 x2",
      track: 2,
    },
    {
      ...base,
      id: "follow-guard",
      kind: "guard",
      user: "关注用户D",
      text: "关注用户D 开通 舰长",
      track: 3,
    },
    {
      ...base,
      id: "follow-self",
      kind: "danmaku",
      user: "本人关注",
      text: "本人、关注和普通高亮组合",
      track: 4,
      isSelf: true,
      highlighted: true,
    },
  ];
}
