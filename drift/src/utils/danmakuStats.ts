import type { LiveMessage, LiveMessageKind } from "../types/danmaku";
import { StatsTrend } from "./statsTrend";

const RANK_LIMIT = 10;
const MAX_USERS = 50_000;
const MAX_WORDS = 12_000;
const MAX_PHRASES = 12_000;
const MAX_OCCURRENCES = 60_000;
const MAX_GIFTS = 2_000;
const RECENT_LIMIT = 10;

const STOP_WORDS = new Set([
  "一个",
  "一下",
  "不是",
  "今天",
  "什么",
  "可以",
  "哈哈",
  "哈哈哈",
  "就是",
  "我们",
  "这个",
  "真的",
  "主播",
  "弹幕",
  "那个",
  "你们",
  "他们",
]);

type GuardLevel = NonNullable<LiveMessage["guardLevel"]>;
export type Viewer = { key: string | number; messages: number; gifts: number; amount: number; guards: number };
type RankItem = { name: string; count: number; giftId?: number; viewer?: Viewer };
type Ranked = RankItem & { key: string | number };
type Recent = { user: string; timestamp: number; roomId?: number };
type Chat = Recent & { price?: number; text: string };
type Guard = Recent & { level?: GuardLevel };
type Phrase = { text: string; count: number; users: Map<string | number, number> };
type Bucket = { messages: number; words: Map<string, number>; phrases: [Phrase, string | number][] };
export type StatsMessage = LiveMessage & { sourceRoomId?: number };

class Ranking {
  constructor(private limit = MAX_USERS) {}

  entries = new Map<string | number, Ranked>();
  leaders: Ranked[] = [];
  limited = false;

  add(key: string | number, name: string, amount: number, giftId?: number) {
    let item = this.entries.get(key);
    if (!item) {
      if (this.entries.size >= this.limit) {
        this.limited = true;
        return;
      }
      item = { key, name, count: 0, giftId };
      this.entries.set(key, item);
    }
    item.name = name;
    item.count += amount;
    const last = this.leaders[RANK_LIMIT - 1];
    if (last && item !== last && item.count <= last.count) return;
    if (!this.leaders.includes(item)) this.leaders.push(item);
    this.leaders.sort((left, right) => right.count - left.count);
    if (this.leaders.length > RANK_LIMIT) this.leaders.pop();
  }

  snapshot(stats?: StatsState): RankItem[] {
    return this.leaders.map(({ key, name, count, giftId }) => {
      if (!stats) return { name, count, giftId };
      const amount = (rank: Ranking) => rank.entries.get(key)?.count ?? 0;
      return { name, count, viewer: { key, messages: amount(stats.speakers), gifts: amount(stats.giftUsers),
        amount: amount(stats.scUsers), guards: amount(stats.guards[1]) + amount(stats.guards[2]) + amount(stats.guards[3]) } };
    });
  }
}

export const PRICE_TIERS = [0, 50, 100, 500, 1000, 2000];

function createStatsState(startedAt: number) {
  return {
    startedAt,
    trend: new StatsTrend(startedAt),
    roomLabel: undefined as string | undefined,
    totalMessages: 0,
    kindCounts: { danmaku: 0, gift: 0, guard: 0, super_chat: 0 } as Record<LiveMessageKind, number>,
    speakers: new Ranking(),
    medalSpeakers: new Set<string | number>(),
    knownMedals: new Set<string | number>(),
    sc: { amount: 0, priced: 0, highest: 0, tiers: PRICE_TIERS.map(() => 0) },
    scUsers: new Ranking(),
    recentSC: [] as Chat[],
    highestSC: undefined as Chat | undefined,
    giftCount: 0,
    recentGifts: [] as (Recent & { name: string; count: number })[],
    gifts: new Ranking(MAX_GIFTS),
    giftUsers: new Ranking(),
    guards: { 1: new Ranking(), 2: new Ranking(), 3: new Ranking() },
    guardCounts: { 1: 0, 2: 0, 3: 0 },
    recentGuards: [] as Guard[],
    highestGuard: undefined as Guard | undefined,
    buckets: new Map<number, Bucket>(),
    words: new Map<string, number>(),
    phrases: new Map<string, Phrase>(),
    occurrences: 0,
    repeats: [] as { name: string; count: number; users: number }[],
    repeatsDirty: false,
    topWords: [] as { word: string; count: number }[],
    wordsDirty: false,
    wordsLimited: false,
    mockCount: 0,
  };
}

type StatsState = ReturnType<typeof createStatsState>;
export type DanmakuStatsSnapshot = ReturnType<typeof snapshot>;
export type ScopedStatsState = { all: StatsState; byRoom: Record<number, StatsState> };
export type ScopedStatsSnapshots = { all: DanmakuStatsSnapshot; byRoom: Record<number, DanmakuStatsSnapshot> };

export function createScopedStatsState(now = Date.now()): ScopedStatsState {
  return { all: createStatsState(now), byRoom: {} };
}

export function createEmptyStatsSnapshot(now = Date.now()) {
  return snapshot(createStatsState(now), now);
}

export function createEmptyScopedStatsSnapshots(now = Date.now()): ScopedStatsSnapshots {
  return { all: createEmptyStatsSnapshot(now), byRoom: {} };
}

function expire(state: StatsState, second: number) {
  for (const [time, bucket] of state.buckets) {
    if (time > second - 300 && time <= second) break;
    state.buckets.delete(time);
    for (const [phrase, key] of bucket.phrases) {
      state.occurrences--;
      const remaining = phrase.users.get(key)! - 1;
      if (remaining) phrase.users.set(key, remaining);
      else phrase.users.delete(key);
      if (--phrase.count === 0) state.phrases.delete(phrase.text);
      state.repeatsDirty = true;
    }
    for (const [word, count] of bucket.words) {
      const remaining = (state.words.get(word) ?? 0) - count;
      if (remaining > 0) state.words.set(word, remaining);
      else state.words.delete(word);
      state.wordsDirty = true;
    }
  }
}

function recordPhrase(state: StatsState, bucket: Bucket, text: string, key: string | number) {
  if (!text) return;
  let phrase = state.phrases.get(text);
  if ((!phrase && state.phrases.size >= MAX_PHRASES) || state.occurrences >= MAX_OCCURRENCES) {
    state.wordsLimited = true;
    return;
  }
  if (!phrase) {
    phrase = { text, count: 0, users: new Map() };
    state.phrases.set(text, phrase);
  }
  phrase.count++;
  phrase.users.set(key, (phrase.users.get(key) ?? 0) + 1);
  bucket.phrases.push([phrase, key]);
  state.occurrences++;
  state.repeatsDirty = true;
}

function append(state: StatsState, message: StatsMessage, tokens: string[], text: string, timestamp: number) {
  const { kind, sourceRoomId: roomId, senderUid, guardLevel, superChatPrice: price } = message;
  const user = message.user.trim() || "未知用户";
  const key = senderUid && senderUid > 0 ? senderUid : user;
  const second = Math.floor(timestamp / 1000);
  let bucket = state.buckets.get(second);
  if (!bucket) {
    expire(state, second);
    bucket = { messages: 0, words: new Map(), phrases: [] };
    state.buckets.set(second, bucket);
  }
  bucket.messages++;
  state.totalMessages++;
  state.kindCounts[kind]++;
  if (roomId === undefined) state.mockCount++;
  if (kind === "danmaku") {
    state.trend.addMessage(timestamp);
    recordPhrase(state, bucket, text, key);
    state.speakers.add(key, user, 1);
    if (state.speakers.entries.has(key)) {
      if (message.currentRoomFanMedal === "yes" || message.currentRoomFanMedalLevel) {
        state.medalSpeakers.add(key);
        state.knownMedals.add(key);
      } else if (message.currentRoomFanMedal === "no") state.knownMedals.add(key);
    }
    for (const word of tokens) {
      if (state.words.size >= MAX_WORDS && !state.words.has(word)) {
        state.wordsLimited = true;
        continue;
      }
      bucket.words.set(word, (bucket.words.get(word) ?? 0) + 1);
      state.words.set(word, (state.words.get(word) ?? 0) + 1);
      state.wordsDirty = true;
    }
  } else if (kind === "super_chat") {
    const validPrice = price !== undefined && Number.isSafeInteger(price) && price > 0;
    if (validPrice) {
      state.sc.amount += price;
      state.sc.priced++;
      state.sc.highest = Math.max(state.sc.highest, price);
      const tier = PRICE_TIERS.filter(min => price >= min).length - 1;
      state.sc.tiers[tier]++;
      state.scUsers.add(key, user, price);
    }
    const chat = { user, timestamp, roomId, price: validPrice ? price : undefined, text: message.text.slice(0, 200) };
    if (validPrice && price > (state.highestSC?.price ?? 0)) state.highestSC = chat;
    state.recentSC.unshift(chat);
    if (state.recentSC.length > RECENT_LIMIT) state.recentSC.pop();
  } else if (kind === "gift") {
    const { giftCount, giftId } = message;
    const count = giftCount && Number.isSafeInteger(giftCount) && giftCount > 0 ? giftCount : 1;
    const name = message.giftName?.trim() || "未知礼物";
    state.giftCount += count;
    state.recentGifts.unshift({ user, timestamp, roomId, name, count });
    if (state.recentGifts.length > RECENT_LIMIT) state.recentGifts.pop();
    state.giftUsers.add(key, user, count);
    state.gifts.add(giftId || name, name, count, giftId);
  } else if (kind === "guard") {
    if (guardLevel && state.guards[guardLevel]) {
      state.guardCounts[guardLevel]++;
      state.guards[guardLevel].add(key, user, 1);
    }
    const guard = { user, timestamp, roomId, level: guardLevel };
    if (guardLevel && state.guards[guardLevel] && guardLevel < (state.highestGuard?.level ?? 4)) state.highestGuard = guard;
    state.recentGuards.unshift(guard);
    if (state.recentGuards.length > RECENT_LIMIT) state.recentGuards.pop();
  }
}

export function appendScopedStats(states: ScopedStatsState, messages: StatsMessage[], now = Date.now()) {
  for (const message of messages) {
    const tokens = message.kind === "danmaku" ? tokenize(message.text) : [];
    const text = message.kind === "danmaku" ? message.text.trim().replace(/\s+/gu, " ") : "";
    append(states.all, message, tokens, text, now);
    const room = message.sourceRoomId;
    if (room !== undefined) {
      const state = states.byRoom[room] ??= createStatsState(states.all.startedAt);
      append(state, message, tokens, text, now);
    }
  }
}

export type OnlineSample = { roomId: number; count: number; label?: string };

export function updateScopedOnline(states: ScopedStatsState, counts: OnlineSample[], now = Date.now()) {
  const current = new Map(counts.map(item => [item.roomId, item]));
  let total = 0;
  for (const { roomId, count, label } of current.values()) {
    const room = states.byRoom[roomId] ??= createStatsState(states.all.startedAt);
    if (label) room.roomLabel = label;
    total += count;
  }
  for (const [roomId, room] of Object.entries(states.byRoom)) {
    room.trend.setOnline(now, current.get(Number(roomId))?.count ?? null);
  }
  states.all.trend.setOnline(now, current.size ? total : null);
}

function keepLeader<Item extends { count: number }>(best: Item[], item: Item) {
  if (best.length >= RANK_LIMIT && item.count <= best[RANK_LIMIT - 1].count) return;
  best.push(item);
  best.sort((left, right) => right.count - left.count);
  if (best.length > RANK_LIMIT) best.pop();
}

function snapshot(state: StatsState, updatedAt: number) {
  const second = Math.floor(updatedAt / 1000);
  expire(state, second);
  let lastMinuteMessages = 0;
  let lastFiveMinuteMessages = 0;
  const changes = new Map<string, number>();
  for (const [time, bucket] of state.buckets) {
    if (time > second - 60) lastMinuteMessages += bucket.messages;
    lastFiveMinuteMessages += bucket.messages;
    if (time > second - 120) {
      const direction = time > second - 60 ? 1 : -1;
      for (const [word, count] of bucket.words) {
        changes.set(word, (changes.get(word) ?? 0) + direction * count);
      }
    }
  }
  const rising: RankItem[] = [];
  for (const [name, count] of changes) {
    if (count >= 2) keepLeader(rising, { name, count });
  }
  if (state.repeatsDirty) {
    state.repeats = [];
    for (const phrase of state.phrases.values()) {
      if (phrase.count >= 2) keepLeader(state.repeats, { name: phrase.text, count: phrase.count, users: phrase.users.size });
    }
    state.repeatsDirty = false;
  }
  if (state.wordsDirty) {
    const best: typeof state.topWords = [];
    for (const [word, count] of state.words) {
      keepLeader(best, { word, count });
    }
    state.topWords = best;
    state.wordsDirty = false;
  }
  const guard = (level: GuardLevel) => ({ count: state.guardCounts[level], users: state.guards[level].entries.size });
  return {
    startedAt: state.startedAt, updatedAt, totalMessages: state.totalMessages, mockCount: state.mockCount,
    trend: state.trend.snapshot(updatedAt), roomLabel: state.roomLabel, repeats: state.repeats, rising,
    lastMinuteMessages, lastFiveMinuteMessages, kindCounts: { ...state.kindCounts },
    speakers: state.speakers.entries.size, medalSpeakers: state.medalSpeakers.size, knownMedals: state.knownMedals.size,
    topUsers: state.speakers.snapshot(state), topWords: state.topWords,
    highestSC: state.highestSC, highestGuard: state.highestGuard,
    sc: { ...state.sc, tiers: [...state.sc.tiers], users: state.scUsers.entries.size,
      leaders: state.scUsers.snapshot(state), recent: [...state.recentSC] },
    gifts: { count: state.giftCount, types: state.gifts.entries.size, users: state.giftUsers.entries.size,
      popular: state.gifts.snapshot(), leaders: state.giftUsers.snapshot(state), recent: [...state.recentGifts] },
    guards: { 1: guard(1), 2: guard(2), 3: guard(3), recent: [...state.recentGuards] },
    limited: state.wordsLimited || [state.speakers, state.scUsers, state.giftUsers, state.gifts,
      ...Object.values(state.guards)].some(rank => rank.limited),
  };
}

export function buildScopedStatsSnapshots(states: ScopedStatsState, now = Date.now()): ScopedStatsSnapshots {
  return {
    all: snapshot(states.all, now),
    byRoom: Object.fromEntries(Object.entries(states.byRoom).map(([room, state]) => [room, snapshot(state, now)])),
  };
}

export function tokenize(text: string) {
  const normalized = text
    .replace(/https?:\/\/\S+/gi, " ")
    .replace(/[^\p{Script=Han}\p{Letter}\p{Number}]+/gu, " ");
  const words: string[] = [];

  for (const match of normalized.matchAll(/[\p{Script=Han}]+|[\p{Letter}\p{Number}]{2,}/gu)) {
    const token = match[0].trim().toLowerCase();
    if (!token || /^\d+$/.test(token)) continue;
    if (/^[\p{Script=Han}]+$/u.test(token)) {
      words.push(...splitChineseToken(token));
    } else if (!STOP_WORDS.has(token)) {
      words.push(token);
    }
  }

  return words;
}

function splitChineseToken(token: string) {
  if (token.length <= 4) {
    return STOP_WORDS.has(token) ? [] : [token];
  }

  const words: string[] = [];
  for (let index = 0; index + 1 < token.length; index += 2) {
    const word = token.slice(index, index + 2);
    if (!STOP_WORDS.has(word) && !/^\d+$/.test(word)) {
      words.push(word);
    }
  }
  return words;
}
