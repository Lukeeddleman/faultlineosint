// X returns the short-lived code here. Only the Windows app has the PKCE verifier.
module.exports = (req, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  const params = new URL(req.url, "https://www.faultlineosint.org").searchParams;
  const state = params.get("state");
  const code = params.get("code");
  if (req.method !== "GET" || !/^[A-Za-z0-9_-]{43}$/.test(state || "") ||
      (!code && !params.has("error")) || code?.length > 2048) {
    res.writeHead(400);
    return res.end("Invalid sign-in response.");
  }
  const target = new URL("http://127.0.0.1:4318/callback");
  target.searchParams.set("state", state);
  if (code && !params.has("error")) target.searchParams.set("code", code);
  res.writeHead(303, { Location: target.href });
  res.end();
};
