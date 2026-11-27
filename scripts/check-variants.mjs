const BASE = process.env.BASE ?? "http://localhost:3200";
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
const gif = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");
const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypisom"), Buffer.from([0, 0, 2, 0]), Buffer.from("isomiso2mp41")]);

(async () => {
  const created = await (await fetch(`${BASE}/api/rooms`, { method: "POST" })).json();
  const f = new FormData();
  f.append("code", created.room.code);
  f.append("image", new Blob([png], { type: "image/png" }), "a.png");
  f.append("video", new Blob([mp4], { type: "video/mp4" }), "b.mp4");
  for (let i = 1; i <= 2; i += 1) f.append(`variant:shot-${i}`, new Blob([png], { type: "image/jpeg" }), "s.jpg");
  f.append("variant:gif", new Blob([gif], { type: "image/gif" }), "g.gif");
  f.append("variant:video-6s", new Blob([mp4], { type: "video/mp4" }), "6s.mp4");
  f.append("variant:video-slideshow", new Blob([mp4], { type: "video/mp4" }), "s.mp4");
  const up = await (await fetch(`${BASE}/api/output`, { method: "POST", body: f })).json();
  console.log("variants:", up.variants.map((v) => `${v.id}:${v.kind}:${v.filename.split(".").pop()}`).join(", "));
  const html = await (await fetch(`${BASE}/share/${up.token}`)).text();
  const order = [
    ...html.matchAll(
      />(Foto \d|GIF animasi|Hasil dengan frame|Boomerang|Video 6 detik|Video transisi 8 detik)</g,
    ),
  ].map((m) => m[1]);
  console.log("order:", order.join(" | "));
  const og = html.match(/property="og:image" content="([^"]+)"/);
  console.log("og:image:", og ? og[1] : "(none)");
  for (const v of up.variants) {
    const key = v.id === "frame" ? "image" : v.id === "boomerang" ? "video" : v.id;
    const res = await fetch(`${BASE}/api/output/${up.token}?asset=${encodeURIComponent(key)}`);
    console.log(
      `asset ${key} (${v.id}): ${res.status} ${res.headers.get("content-type")} ${res.headers.get("content-disposition")}`,
    );
  }
  const missing = await fetch(`${BASE}/api/output/${up.token}?asset=tidak-ada`);
  console.log("unknown asset:", missing.status);
})();
