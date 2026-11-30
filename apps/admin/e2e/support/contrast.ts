import { expect, type Locator } from "@playwright/test";

export async function expectContrast(
  locator: Locator,
  kind: "border" | "outline" | "after-outline" | "before" | "after" | "text" | "placeholder",
  minimum: number,
) {
  const ratios = await locator.evaluate((element, measured) => {
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const context = canvas.getContext("2d")!;
    const backgrounds: string[] = [];
    for (let ancestor = element.parentElement; ancestor; ancestor = ancestor.parentElement)
      backgrounds.unshift(getComputedStyle(ancestor).backgroundColor);

    function luminance(layers: readonly string[]) {
      context.clearRect(0, 0, 1, 1);
      for (const layer of layers) {
        context.fillStyle = layer;
        context.fillRect(0, 0, 1, 1);
      }
      const [red, green, blue] = Array.from(context.getImageData(0, 0, 1, 1).data, (channel) => {
        const normalized = channel / 255;
        return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
    }

    function ratio(paint: string, underneath: readonly string[]) {
      const base = luminance(underneath);
      const painted = luminance([...underneath, paint]);
      return (Math.max(base, painted) + 0.05) / (Math.min(base, painted) + 0.05);
    }

    const style = getComputedStyle(element);
    const fill = [...backgrounds, style.backgroundColor];
    if (measured === "border") {
      if (style.borderTopStyle === "none" || style.borderTopWidth === "0px") return [1];
      return [ratio(style.borderTopColor, backgrounds), ratio(style.borderTopColor, fill)];
    }
    if (measured === "outline" || measured === "after-outline") {
      const outline = measured === "outline" ? style : getComputedStyle(element, "::after");
      if (outline.outlineStyle === "none" || outline.outlineWidth === "0px") return [1];
      return [ratio(outline.outlineColor, backgrounds)];
    }
    if (measured === "before" || measured === "after") {
      const marker = getComputedStyle(element, `::${measured}`);
      if (marker.content === "none" || marker.width === "0px" || marker.height === "0px")
        return [1];
      return [ratio(marker.backgroundColor, fill)];
    }
    const color =
      measured === "placeholder" ? getComputedStyle(element, "::placeholder").color : style.color;
    return [ratio(color, fill)];
  }, kind);
  expect(
    Math.min(...ratios),
    `${kind} contrast ratios: ${ratios.join(", ")}`,
  ).toBeGreaterThanOrEqual(minimum);
}
