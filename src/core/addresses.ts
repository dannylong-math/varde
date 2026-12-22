/**
 * Whether an address in a comment may become a link: not what a browser would run instead of open, such as
 * `javascript:`. Browsers ignore white space and control characters in a scheme, and so must this.
 */
export function isAllowedAddress(url: string): boolean {
  // eslint-disable-next-line no-control-regex
  const scheme = /^([a-z][a-z\d+.-]*):/i.exec(url.replace(/[\u0000- ]/g, ""))?.[1]?.toLowerCase();
  return scheme === undefined || ["http", "https", "mailto"].includes(scheme);
}
