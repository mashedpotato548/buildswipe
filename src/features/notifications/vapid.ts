/**
 * Makes a Web Push (VAPID) key pair with the platform's own crypto, in the
 * browser of the person setting the deployment up: the private key is shown
 * to them once and never reaches our server.
 */
export type VapidPair = { publicKey: string; privateKey: string };

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function generateVapidPair(): Promise<VapidPair> {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const publicKey = toBase64Url(new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey)));
  const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  if (!jwk.d) throw new Error("The private key could not be exported.");
  return { publicKey, privateKey: jwk.d };
}
