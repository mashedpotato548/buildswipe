/**
 * "303 See Other" to a path of this application, for Route Handlers that
 * answer a form POST. The Location is deliberately relative: the browser
 * resolves it against the address it used, so it stays correct behind a
 * reverse proxy or a preview URL that the server knows nothing about.
 */
export function seeOther(path: `/${string}`): Response {
  return new Response(null, { status: 303, headers: { Location: path } });
}
