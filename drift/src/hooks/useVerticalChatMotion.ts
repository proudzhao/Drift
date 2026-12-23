import { useLayoutEffect, useRef } from "react";
import type { VerticalChatItem } from "../types/danmaku";

export function useVerticalChatMotion(
  items: VerticalChatItem[],
  onPrune: (ids: string[]) => void,
) {
  const flowRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<() => void>(() => {});
  const pruneRef = useRef(onPrune);

  useLayoutEffect(() => {
    pruneRef.current = onPrune;
  }, [onPrune]);

  useLayoutEffect(() => {
    const flow = flowRef.current;
    const viewport = flow?.parentElement;
    if (!flow || !viewport) return;

    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    let previousTail: Element | null = null;
    let previousHead: Element | null = null;
    let previousHeight = 0;
    let previousWidth = 0;
    let offset = 0;
    let velocity = 0;
    let previousTime = 0;
    let frame: number | undefined;
    let pruneTimer: number | undefined;

    const schedulePrune = () => {
      if (pruneTimer !== undefined || flow.childElementCount < 2) return;
      pruneTimer = window.setTimeout(() => {
        pruneTimer = undefined;
        const bounds = viewport.getBoundingClientRect();
        const ids: string[] = [];
        for (const row of flow.children) {
          if (row === flow.lastElementChild) break;
          if (bounds.height > 0 && row.getBoundingClientRect().bottom > bounds.top) break;
          const id = row.getAttribute("data-message-id");
          if (id) ids.push(id);
        }
        if (ids.length) pruneRef.current(ids);
      }, 120);
    };

    const settle = () => {
      if (frame !== undefined) cancelAnimationFrame(frame);
      frame = undefined;
      velocity = 0;
      offset = 0;
      flow.style.transform = "";
      schedulePrune();
    };

    const paint = () => {
      flow.style.transform = `translate3d(0, ${offset}px, 0)`;
    };

    const advance = (time: number) => {
      frame = undefined;
      const seconds = Math.max(0, time - previousTime) / 1000;
      previousTime = time;
      const damping = 28;
      const decay = Math.exp(-damping * seconds);
      const slope = velocity + damping * offset;
      offset = (offset + slope * seconds) * decay;
      velocity = (velocity - damping * slope * seconds) * decay;
      if (offset < 0.25 || reduced?.matches) {
        settle();
        return;
      }
      paint();
      frame = requestAnimationFrame(advance);
    };

    const measure = () => {
      const { height, width } = flow.getBoundingClientRect();
      const tail = flow.lastElementChild;
      const retained = previousTail?.parentElement === flow;
      let delta = height - previousHeight;
      if (retained && previousHead !== flow.firstElementChild) {
        delta = 0;
        for (let row = previousTail?.nextElementSibling; row; row = row.nextElementSibling) {
          if (row instanceof HTMLElement) delta += row.offsetHeight;
        }
      }
      if (!retained || reduced?.matches || width !== previousWidth) {
        settle();
      } else if (delta > 0) {
        offset += delta;
        paint();
        if (frame === undefined) {
          previousTime = performance.now();
          frame = requestAnimationFrame(advance);
        }
      }
      previousWidth = width;
      previousHeight = height;
      previousHead = flow.firstElementChild;
      previousTail = tail;
      schedulePrune();
    };

    measureRef.current = measure;
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(viewport);
    observer?.observe(flow);
    reduced?.addEventListener?.("change", measure);
    window.addEventListener("resize", measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
      reduced?.removeEventListener?.("change", measure);
      window.clearTimeout(pruneTimer);
      if (frame !== undefined) cancelAnimationFrame(frame);
      flow.style.transform = "";
    };
  }, []);

  useLayoutEffect(() => {
    measureRef.current();
  }, [items]);

  return flowRef;
}
