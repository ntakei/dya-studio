/**
 * Base-path aware routing helpers.
 *
 * The app can be served under a non-root path prefix (the GitHub Pages
 * build is served from `/dya-studio/`), while every in-app route constant
 * (`RELEASE_NOTES_PATH`, the tab paths, ...) is written root-relative.
 * Reads of the current location must strip the prefix before comparing
 * against those constants, and history writes must add it back; otherwise
 * a deep link lands on the wrong page and an in-app URL loses the prefix
 * and 404s on reload.
 *
 * When the app is served from the root (local dev, production, Electron)
 * `APP_BASE_PATH` is `""` and every helper here is the identity.
 */
import { APP_BASE_PATH } from "./viteEnv";

/** Remove the serving prefix from a `window.location.pathname`. */
export function stripBasePath(
  pathname: string,
  base: string = APP_BASE_PATH,
): string {
  if (!base) return pathname;
  if (pathname === base) return "/";
  if (pathname.startsWith(`${base}/`)) return pathname.slice(base.length);
  return pathname;
}

/** Add the serving prefix to an app-relative path (query/hash preserved). */
export function withBasePath(path: string, base: string = APP_BASE_PATH): string {
  if (!base) return path;
  const suffixIndex = path.search(/[?#]/);
  const pathname = suffixIndex === -1 ? path : path.slice(0, suffixIndex);
  const suffix = suffixIndex === -1 ? "" : path.slice(suffixIndex);
  if (pathname === base || pathname.startsWith(`${base}/`)) return path;
  return `${base}${pathname}${suffix}`;
}

/** The current pathname with the serving prefix removed. */
export function currentAppPathname(): string {
  return stripBasePath(window.location.pathname);
}
