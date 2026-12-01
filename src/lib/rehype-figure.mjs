export function figureFromParagraph(node) {
  if (node?.type !== "element" || node.tagName !== "p") return null;
  const children = (node.children ?? []).filter(
    (child) => !(child.type === "text" && String(child.value ?? "").trim() === "")
  );
  if (children.length !== 1) return null;
  const img = children[0];
  if (img?.type !== "element" || img.tagName !== "img") return null;
  const title = img.properties?.title;
  if (typeof title !== "string" || title.trim() === "") return null;
  const properties = { ...img.properties };
  delete properties.title;
  return {
    type: "element",
    tagName: "figure",
    properties: {},
    children: [
      { ...img, properties },
      {
        type: "element",
        tagName: "figcaption",
        properties: {},
        children: [{ type: "text", value: title }]
      }
    ]
  };
}

export const figureHastPlugin = {
  name: "slytxt-figure",
  element: {
    filter: ["p"],
    visit(node) {
      return figureFromParagraph(node) ?? undefined;
    }
  }
};

export function lazyImageNode(node) {
  if (node?.type !== "element" || node.tagName !== "img") return null;
  return {
    ...node,
    properties: { loading: "lazy", decoding: "async", ...node.properties }
  };
}

export const lazyImageHastPlugin = {
  name: "slytxt-lazy-image",
  element: {
    filter: ["img"],
    visit(node) {
      return lazyImageNode(node) ?? undefined;
    }
  }
};
