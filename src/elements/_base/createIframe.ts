export function createIframe(src: string): HTMLIFrameElement {
  const iframe = document.createElement("iframe");
  // Without this, browsers block unmuted autoplay inside a cross-origin frame.
  iframe.allow = "autoplay; encrypted-media";
  iframe.src = src;
  iframe.style.cssText = "width:100%;height:100%;overflow:hidden;border:none;";
  return iframe;
}
