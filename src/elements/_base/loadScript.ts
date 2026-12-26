export interface LoadScriptOptions {
  /** Skips loading when the page already has the SDK. */
  isLoaded: () => boolean;
  /** For SDKs that signal readiness through a global callback instead of the script's load event. */
  ready?: () => Promise<void>;
  errorMessage: string;
}

const pendingScripts = new Map<string, Promise<void>>();

/** Loads an SDK script once, however many players ask for it. A failed load can be tried again. */
export function loadScript(
  url: string,
  { isLoaded, ready, errorMessage }: LoadScriptOptions
): Promise<void> {
  if (isLoaded()) return Promise.resolve();

  const pending = pendingScripts.get(url);
  if (pending) return pending;

  const loading = new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = url;
    script.async = true;
    script.onerror = () => reject(new Error(errorMessage));
    if (ready) {
      ready().then(resolve, reject);
    } else {
      script.onload = () => resolve();
    }
    document.head.appendChild(script);
  }).finally(() => pendingScripts.delete(url));

  pendingScripts.set(url, loading);
  return loading;
}
