const systemStack = 'Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';

export function danmakuFont(family = "system") {
  if (!family || family === "system") return systemStack;
  return `${JSON.stringify(family)}, ${systemStack}`;
}

export function danmakuColor(value: string) {
  return /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : "#ffffff";
}
