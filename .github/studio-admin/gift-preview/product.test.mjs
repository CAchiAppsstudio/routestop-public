import { strict as assert } from "node:assert";
import { extractProduct, giftPreview } from "./product.mjs";

const amazonUrl = "https://www.amazon.fr/dp/B0HB4PS5CX";
const photo = "https://m.media-amazon.com/images/I/product.jpg";
const html = `
  <input id="ASIN" value="B0HB4PS5CX">
  <span id="productTitle"> 60 autocollants NFC &amp; étiquettes </span>
  <img id="landingImage" data-old-hires="${photo}">
  <span class="a-price"><span class="a-offscreen">65,49 €</span></span>
  <div id="corePriceDisplay_desktop_feature_div">
    <span class="a-price a-text-price"><span class="a-offscreen">12,33 €</span></span>
    <span class="a-price priceToPay"><span class="a-offscreen">8,49&nbsp;€</span></span>
  </div>`;

Deno.test("Amazon imports the exact variant's current price and main photo", () => {
  assert.deepEqual(extractProduct(html, new URL(amazonUrl)), {
    title: "60 autocollants NFC", image: photo, price: 8.49,
  });
  assert.equal(extractProduct(html.replace('value="B0HB4PS5CX"', 'value="B09NNKRZ97"'), new URL(amazonUrl)), null);
  assert.equal(extractProduct(html.replace('id="ASIN"', 'id="unknown"'), new URL(amazonUrl)), null);
  assert.equal(extractProduct(html, new URL(amazonUrl + "?smid=SPECIFIC")).price, null);
});

Deno.test("Long titles retain the product, quantity and important variant", () => {
  const imported = title => extractProduct(html.replace(" 60 autocollants NFC &amp; étiquettes ", title), new URL(amazonUrl)).title;
  assert.equal(
    imported("Lot de 50 NFC Tag Ntag215 Carte NFC Programmable Autocollant NFC Puce NFC Programmable 504 octets，pour Tous les Smartphones et Appareils Compatibles NFC 50pcs"),
    "50 autocollants NFC NTAG215",
  );
  assert.equal(
    imported("60 Pièces Tag NFC, NFC Autocollants, Puce NFC programmable, Pour tous les téléphones et appareils compatibles NFC (213)"),
    "60 autocollants NFC NTAG213",
  );
  assert.equal(
    imported("Anker Chargeur universel 100 W, compact, GaN, USB-C, Charge rapide avec câble et prises internationales"),
    "Anker Chargeur universel 100 W",
  );
  assert.equal(
    imported("Lecteur de carte NFC ACR122U, lecteur USB programmable pour tous les autocollants NTAG215"),
    "Lecteur de carte NFC ACR122U, lecteur USB programmable",
  );
  assert.equal(imported("Porte-clés NFC NTAG215"), "Porte-clés NFC NTAG215");
  assert.ok(imported("Pochette de voyage imperméable pour appareil photo avec compartiments réglables").length <= 64);
});

Deno.test("Regular shops import only an unambiguous euro offer", () => {
  const url = new URL("https://www.zwilling.com/fr/cadeau");
  const parse = offers => extractProduct(`
    <meta property="og:image" content="/gift.jpg">
    <script type="application/ld+json">${JSON.stringify({
      "@type": "Product", url: url.href, name: "Cadeau", offers,
    })}</script>`, url);
  const cheap = { price: "14.95", priceCurrency: "EUR" };
  const unavailable = { price: "17.00", priceCurrency: "EUR", availability: "https://schema.org/OutOfStock" };
  assert.deepEqual(parse([cheap, unavailable]), { title: "Cadeau", image: "https://www.zwilling.com/gift.jpg", price: 14.95 });
  assert.equal(parse([cheap, { ...cheap, price: "20" }]).price, null);
  assert.equal(parse([{ ...cheap, priceCurrency: "USD" }]).price, null);
});

Deno.test("Fetch uses a clean Amazon product link and preserves the selected seller", async () => {
  const result = await giftPreview(
    "https://www.amazon.fr/p/dp/B0HB4PS5CX/ref=sr_1?tag=unneeded&smid=SPECIFIC&th=1",
    async (url, options) => {
      assert.equal(url.href, amazonUrl + "?th=1&smid=SPECIFIC&psc=1");
      assert.equal(options.redirect, "manual");
      return new Response(html.replace("<img id", '<a id="sellerProfileTriggerId" href="/seller?seller=SPECIFIC"></a><img id'), {
        headers: { "Content-Type": "text/html" },
      });
    },
  );
  assert.equal(result.status, "ready");
  assert.equal(result.price, 8.49);
  assert.match(result.checkedAt, /^\d{4}-\d{2}-\d{2}$/);
});

Deno.test("An Amazon share link requests the selected variant immediately", async () => {
  const url = "https://www.amazon.fr/dp/B0FPF54XKL";
  const variant = html.replaceAll("B0HB4PS5CX", "B0FPF54XKL")
    .replace(" 60 autocollants NFC &amp; étiquettes ", "Gonfleur SFGSUP rectangulaire")
    .replace("8,49", "19,28");
  const calls = [];
  const result = await giftPreview(url + "?ref=cm_sw_r_cso_sms_apin_dp_XX&social_share=XX&newPreview=2", async page => {
    calls.push(page.href);
    const markup = page.searchParams.get("psc") === "1"
      ? variant : variant.replace('value="B0FPF54XKL"', 'value="B0HF393VXD"');
    return new Response(markup, { headers: { "Content-Type": "text/html" } });
  });
  assert.deepEqual(calls, [url + "?psc=1"]);
  assert.equal(result.status, "ready");
  assert.equal(result.url, url + "?psc=1");
  assert.equal(result.title, "Gonfleur SFGSUP rectangulaire");
  assert.equal(result.price, 19.28);
  assert.equal(result.image, photo);
});

Deno.test("An Amazon parent page triggers at most one retry for the selected variant", async () => {
  const url = "https://www.amazon.fr/dp/B0FPF54XKL";
  const variant = html.replaceAll("B0HB4PS5CX", "B0FPF54XKL")
    .replace(" 60 autocollants NFC &amp; étiquettes ", "Gonfleur SFGSUP rectangulaire")
    .replace("8,49", "19,99");
  const parent = variant.replace('value="B0FPF54XKL"', 'value="B0HF393VXD"');
  for (const resolves of [true, false]) {
    const requested = [];
    const result = await giftPreview(url + "?ref=shared", async page => {
      requested.push(page.href);
      const content = resolves && page.searchParams.get("th") === "1" ? variant : parent;
      return new Response(content, { headers: { "Content-Type": "text/html" } });
    });
    assert.deepEqual(requested, [url + "?psc=1", url + "?psc=1&th=1"]);
    assert.equal(result.status, resolves ? "ready" : "unavailable");
    if (resolves) {
      assert.equal(result.title, "Gonfleur SFGSUP rectangulaire");
      assert.equal(result.price, 19.99);
      assert.equal(result.image, photo);
    }
  }
});

Deno.test("A shortened Amazon link pins the first product ASIN and rejects sibling redirects", async () => {
  const calls = [];
  const result = await giftPreview("https://amzn.eu/d/share", async url => {
    calls.push(url.href);
    const destination = calls.length === 1
      ? amazonUrl + "?social_share=XX"
      : "https://www.amazon.fr/dp/B0HF393VXD";
    return new Response(null, { status: 302, headers: { Location: destination } });
  });
  assert.deepEqual(calls, ["https://amzn.eu/d/share", amazonUrl + "?psc=1"]);
  assert.equal(result.status, "unavailable");
});

Deno.test("Unsupported destinations and unsafe redirects are never fetched", async () => {
  const notCalled = () => assert.fail("Unexpected merchant request");
  assert.equal((await giftPreview("https://example.com/gift", notCalled)).status, "unsupported");
  assert.equal((await giftPreview("https://www.amazon.fr:8443/dp/B0HB4PS5CX", notCalled)).status, "unsupported");
  let calls = 0;
  const result = await giftPreview(amazonUrl, async () => {
    calls++;
    return new Response(null, { status: 302, headers: { Location: "https://example.com/redirect" } });
  });
  assert.equal(result.status, "unavailable");
  assert.equal(calls, 1);
});

Deno.test("HappyBulle imports a shared product URL and keeps the selected item", async () => {
  const clean = "https://www.happybulle.com/bijoux-graves/medaille-nacre-47904.html";
  const shared = clean + "?utm_source=happybulle.com&utm_medium=share&utm_id=47904";
  const page = `<script type="application/ld+json">${JSON.stringify({
    "@type": "Product",
    name: "Médaille en nacre",
    image: ["https://www.happybulle.com/medaille.jpg"],
    offers: { price: 47, priceCurrency: "EUR", url: clean },
  })}</script>`;
  const result = await giftPreview(shared, async (url, options) => {
    assert.equal(url.href, clean);
    assert.equal(options.redirect, "manual");
    return new Response(page, { headers: { "Content-Type": "text/html" } });
  });
  assert.equal(result.status, "ready");
  assert.equal(result.title, "Médaille en nacre");
  assert.equal(result.category, "Mode & beauté");
  assert.ok(result.description.includes("nacre"));
  assert.equal(result.price, 47);
  assert.equal(result.image, "https://www.happybulle.com/medaille.jpg");

  let calls = 0;
  const wrongItem = await giftPreview(shared, async () => {
    calls++;
    return new Response(null, { status: 302, headers: { Location: clean.replace("47904", "47905") } });
  });
  assert.equal(wrongItem.status, "unavailable");
  assert.equal(calls, 1);
  assert.equal((await giftPreview("https://www.happybulle.com/", () => assert.fail())).status, "unsupported");
});
