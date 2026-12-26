import { createPlayerError } from "./createPlayerError.js";

export interface LoadScriptOptions {
  /** Skips loading when the page already has the SDK. */
  isLoaded: () => boolean;
  /** For SDKs that signal readiness through a global callback instead of the script's load event. */
  ready?: () => Promise<void>;
  errorMessage: string;
}

/** Some blockers answer with an empty script, so neither an error nor the ready callback comes. */
const LOAD_TIMEOUT_MS = 20_000;

const pendingScripts = new Map<string, Promise<void>>();

/** Loads an SDK script once, however many players ask for it. A failed load can be tried again. */
export function loadScript(
  url: string,
  { isLoaded, ready, errorMessage }: LoadScriptOptions
): Promise<void> {
  if (isLoaded()) return Promise.resolve();

  const pending = pendingScripts.get(url);
  if (pending) return pending;

  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const loading = new Promise<void>((resolve, reject) => {
    const fail = () => reject(createPlayerError("network", errorMessage));
    timeoutId = setTimeout(fail, LOAD_TIMEOUT_MS);

    const script = document.createElement("script");
    script.src = url;
    script.async = true;
    script.onerror = fail;
    if (ready) {
      ready().then(resolve, fail);
    } else {
      script.onload = () => (isLoaded() ? resolve() : fail());
    }
    document.head.appendChild(script);
  }).finally(() => {
    clearTimeout(timeoutId);
    pendingScripts.delete(url);
  });

  pendingScripts.set(url, loading);
  return loading;
}
