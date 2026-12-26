export const defineEmbedElement = (tagName: string, element: CustomElementConstructor): void => {
  if (!customElements.get(tagName)) customElements.define(tagName, element);
};
