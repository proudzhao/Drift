const MINUTE = 60_000;
const MAX_POINTS = 120;
type Point = [danmaku: number, online: number | null];
type Group = { messages: number; viewers: number; known: number };

export class StatsTrend {
  private minute = 0;
  private messages = 0;
  private online: number | null = null;
  private peakOnline: number | null = null;
  private peakMinute = 0;
  private peakCount = 0;
  private recent: Point[] = [];
  private stride = 1;
  private groups: Group[] = [];

  constructor(private startedAt: number) {}

  addMessage(now: number) {
    this.advance(now);
    this.messages++;
    if (this.messages > this.peakCount) {
      this.peakCount = this.messages;
      this.peakMinute = this.minute;
    }
  }

  setOnline(now: number, count: number | null) {
    if (this.online === count) return;
    this.advance(now);
    this.online = count;
    if (count !== null) this.peakOnline = Math.max(this.peakOnline ?? 0, count);
  }

  private advance(now: number) {
    const target = Math.floor((now - this.startedAt) / MINUTE);
    if (target <= this.minute) return;
    while (target >= MAX_POINTS * this.stride) {
      const merged: Group[] = [];
      for (let index = 0; index < this.groups.length; index += 2) {
        const left = this.groups[index];
        const right = this.groups[index + 1];
        merged.push({ messages: left.messages + (right?.messages ?? 0),
          viewers: left.viewers + (right?.viewers ?? 0), known: left.known + (right?.known ?? 0) });
      }
      this.groups = merged;
      this.stride *= 2;
    }
    for (let index = Math.max(this.minute, target - 59); index < target; index++) {
      this.recent.push([index === this.minute ? this.messages : 0, this.online]);
    }
    if (this.recent.length > 59) this.recent = this.recent.slice(-59);
    while (this.minute < target) {
      const index = Math.floor(this.minute / this.stride);
      const end = Math.min(target, (index + 1) * this.stride);
      const group = this.groups[index] ??= { messages: 0, viewers: 0, known: 0 };
      group.messages += this.messages;
      if (this.online !== null) {
        group.viewers += this.online * (end - this.minute);
        group.known += end - this.minute;
      }
      this.minute = end;
      this.messages = 0;
    }
  }

  snapshot(now: number) {
    this.advance(now);
    const recent: Point[] = [...this.recent, [this.messages, this.online]];
    const session: Point[] = [];
    if (this.minute >= 60) {
      const last = Math.floor(this.minute / this.stride);
      for (let index = 0; index <= last; index++) {
        const group = this.groups[index];
        const duration = index === last ? this.minute % this.stride + 1 : this.stride;
        const current = index === last ? this.online : null;
        const known = (group?.known ?? 0) + Number(current !== null);
        session.push([
          ((group?.messages ?? 0) + (index === last ? this.messages : 0)) / duration,
          known ? ((group?.viewers ?? 0) + (current ?? 0)) / known : null,
        ]);
      }
    }
    return { recent, session, stride: this.stride, minute: this.minute, peakOnline: this.peakOnline,
      peakCount: this.peakCount, peakAt: this.startedAt + this.peakMinute * MINUTE };
  }
}
