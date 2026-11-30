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
    title: "60 autocollants NFC & étiquettes", image: photo, price: 8.49,
  });
  assert.equal(extractProduct(html.replace('value="B0HB4PS5CX"', 'value="B09NNKRZ97"'), new URL(amazonUrl)), null);
  assert.equal(extractProduct(html, new URL(amazonUrl + "?smid=SPECIFIC")).price, null);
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
      assert.equal(url.href, amazonUrl + "?th=1&smid=SPECIFIC");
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
