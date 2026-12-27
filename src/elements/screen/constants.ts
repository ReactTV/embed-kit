/**
 * Screen constants: the address pattern and a sample.
 * Use these in tests and test pages so the format stays in one place.
 */

/** Regex to match screen?seconds={length} addresses. */
export const REGEX_SCREEN = /^screen\?(?:.*&)?seconds=(\d+(?:\.\d+)?)(?:&|$)/;

/** Address for src attribute. */
export const SOURCE_URL = "screen?seconds=120";
