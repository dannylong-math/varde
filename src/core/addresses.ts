/**
 * What stands before the colon of a full address, such as `https`. Browsers ignore white space and control characters
 * in it, and so must this.
 */
export const schemeOf = (url: string): string | undefined =>
  // eslint-disable-next-line no-control-regex
  /^([a-z][a-z\d+.-]*):/i.exec(url.replace(/[\u0000- ]/g, ""))?.[1]?.toLowerCase();

/**
 * Whether an address in a comment may become a link: not what a browser would run instead of open, such as
 * `javascript:`.
 */
export function isAllowedAddress(url: string): boolean {
  const scheme = schemeOf(url);
  return scheme === undefined || ["http", "https", "mailto"].includes(scheme);
}
