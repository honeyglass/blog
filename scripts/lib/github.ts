/**
 * The GitHub repository a git remote URL names, as `owner/name`, or undefined.
 *
 * The URL forms git reads for a remote on a host: scp-like `[user@]host:owner/name`,
 * `ssh://[user@]host[:port]/owner/name` and `https://host/owner/name`, each with or without
 * `.git`. The host is not checked: an ssh host alias from ~/.ssh/config stands for
 * github.com as well, and the caller asks github.com itself. Owner and name are held to the
 * characters GitHub allows, so nothing else reaches the path of an API request.
 */
export function repositoryOf(url: string): string | undefined {
  const path =
    url.match(/^(?:ssh|https):\/\/[^/]+\/(.+)$/)?.[1] ?? url.match(/^[^/:]+:(?!\/)(.+)$/)?.[1];
  const match = path
    ?.replace(/\.git$/, '')
    .match(/^([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([A-Za-z0-9._-]{1,100})$/);
  if (!match || match[2] === '.' || match[2] === '..') return undefined;
  return `${match[1]}/${match[2]}`;
}
