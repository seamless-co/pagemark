const FOLLOWED = new Set(["http:", "https:", "mailto:", "tel:"]);

/**
 * NOTE: the address a link in a file may lead to, or null for one no viewer should follow. A file is not to be
 * trusted with where it sends a reader: an address may run a script in the page that shows it, or open a file on the
 * reader's machine. Only web, mail and telephone addresses pass, and one written without its scheme, as
 * "www.example.com", is taken for a web address.
 */
export function safeLinkUrl(raw: string): string | null {
  const address = raw.replace(/\p{Cc}/gu, "").trim();
  if (address === "") return null;
  try {
    const url = new URL(/^www\./i.test(address) ? `http://${address}` : address);
    return FOLLOWED.has(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}
