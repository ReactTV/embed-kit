import type { TPlayerError, TPlayerErrorReason } from "./player.types.js";

export const createPlayerError = (
  reason: TPlayerErrorReason,
  message: string,
  code = 0
): TPlayerError => ({ code, message, reason }) as TPlayerError;

export const isPlayerError = (error: unknown): error is TPlayerError =>
  typeof error === "object" && error !== null && "reason" in error;
