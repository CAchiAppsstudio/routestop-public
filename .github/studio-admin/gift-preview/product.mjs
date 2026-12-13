import { parse } from "npm:node-html-parser@7.0.1";

const amazonHosts = new Set(["amazon.fr", "www.amazon.fr", "m.amazon.fr"]);
const amazonShortLinks = new Set(["amzn.eu", "www.amzn.eu", "amzn.to"]);
const happyBulleHosts = new Set(["happybulle.com", "www.happybulle.com"]);
const shops = new Set([
  ...amazonHosts, ...amazonShortLinks, ...happyBulleHosts,
  "apple.com", "www.apple.com",
  "atelier-amaya.com", "www.atelier-amaya.com",
  "cartecadeau.galerieslafayette.com", "galerieslafayette.com", "www.galerieslafayette.com",
  "leroymerlin.fr", "www.leroymerlin.fr",
  "maison123.com", "www.maison123.com",
  "nocibe.fr", "www.nocibe.fr",
  "zalando.fr", "www.zalando.fr",
  "zwilling.com", "www.zwilling.com",
]);
const redirects = new Set([301, 302, 303, 307, 308]);
const maxBytes = 5 * 1024 * 1024;
const dateInParis = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris", dateStyle: "short" });

function httpsUrl(value, base) {
  if (typeof value !== "string" || !value.trim() || value.length > 2000) return null;
  try {
    const url = new URL(value, base);
    if (url.protocol === "https:" && !url.username && !url.password && !url.port) return url;
  } catch {}
  return null;
}

function asinFrom(url) {
  return url.pathname.match(/\/(?:dp|gp\/product|gp\/aw\/d)\/([a-z0-9]{10})(?:\/|$)/i)?.[1].toUpperCase();
}

function happyBulleProductId(url) {
  return url.pathname.match(/^\/(?:[a-z0-9-]+\/){1,2}[a-z0-9-]+-(\d+)\.html$/i)?.[1];
}

function merchantUrl(input) {
  const url = httpsUrl(input);
  if (!url || !shops.has(url.hostname)) return null;
  url.hash = "";
  if (happyBulleHosts.has(url.hostname)) {
    if (!happyBulleProductId(url)) return null;
    for (const name of [...url.searchParams.keys()]) {
      if (name.toLowerCase().startsWith("utm_")) url.searchParams.delete(name);
    }
    return url;
  }
  if (!amazonHosts.has(url.hostname)) return url;
  const asin = asinFrom(url);
  if (!asin) return null;
  const direct = new URL("https://www.amazon.fr/dp/" + asin);
  for (const name of ["th", "smid", "m", "seller"]) {
    const value = url.searchParams.get(name);
    if (value) direct.searchParams.set(name, value);
  }
  // Without psc, Amazon can render the parent product even on a child ASIN URL.
  direct.searchParams.set("psc", "1");
  return direct;
}

function euAmount(input, requireEuro = false) {
  if (typeof input !== "number" && typeof input !== "string") return null;
  const text = String(input).trim().replace(/[\u00a0\u202f]/g, " ");
  const unit = text.match(/^(?:(€|EUR) *)?([\d ,.]+?)(?: *(€|EUR))?$/i);
  if (!unit || (requireEuro && !unit[1] && !unit[3])) return null;
  const amount = unit[2];
  let value;
  if (/^\d{1,7}(?:[.,]\d{1,2})?$/.test(amount)) {
    value = Number(amount.replace(",", "."));
  } else if (/^\d{1,3}(?:[ .]\d{3})+,\d{1,2}$/.test(amount)) {
    value = Number(amount.replace(/[ .]/g, "").replace(",", "."));
  } else {
    return null;
  }
  return value >= 0 && value <= 9999999 ? value : null;
}

function shortNfcTitle(title, source) {
  const head = title.split(/[,;，]/, 1)[0];
  if (!/\bNFC\b/i.test(head) || /\b(?:lecteur|graveur|imprimante|terminal|porte[- ]clés?|bracelet|bague)\b/i.test(head)) return "";
  const chip = title.match(/\bNTAG\s*[- ]?\s*(21[356])\b/i) ?? source.match(/\((21[356])\)\s*$/);
  const quantity = title.match(/\b(?:lot|pack) de (\d{1,5})\b/i)
    ?? title.match(/\b(\d{1,5})\s*(?:pièces?|pcs|autocollants?|cartes?|étiquettes?|tags?)\b/i);
  const isSticker = /\b(?:autocollants?|stickers?)\b/i.test(title);
  const isCard = /\bcartes?\b/i.test(title);
  const isTag = /(?:^|\s)(?:tags?|étiquettes?|puces?)(?=\s|$)/i.test(title);
  if (!isSticker && !isCard && !isTag) return "";
  const type = isSticker ? "Autocollant" : isCard ? "Carte" : "Étiquette";
  const variant = chip ? " NTAG" + chip[1] : "";
  if (quantity) {
    return quantity[1] + " " + type.toLocaleLowerCase("fr") + (quantity[1] === "1" ? "" : "s") + " NFC" + variant;
  }
  return type + " NFC" + variant;
}

function shortTitle(value) {
  if (typeof value !== "string") return "";
  const source = value.replace(/\s+/g, " ").trim().split(/\s+\|\s+/, 1)[0];
  const title = source.split(/\s+[-–—]?\s*(?:pour tous les|pour toutes les|compatible avec la plupart des|idéal pour)\s+/i, 1)[0]
    .replace(/[ ,;，–—-]+$/, "");
  const nfc = shortNfcTitle(title, source);
  if (nfc) return nfc;
  if (title.length <= 64) return title;

  const firstPart = title.split(/[,;，]\s+(?=\p{L})/u, 1)[0];
  if (firstPart.length >= 18 && firstPart.length <= 64) return firstPart;
  const limit = Array.from(title).slice(0, 65).join("");
  const words = limit.replace(/\s+\S*$/, "");
  return (words || Array.from(limit).slice(0, 64).join(""))
    .replace(/\s+(?:de|du|des|et|avec|pour|en|à|sur|la|le|les|un|une)$/i, "")
    .replace(/[ ,;，–—-]+$/, "");
}

function metadata(document, key) {
  return document.querySelector('meta[property="' + key + '"], meta[name="' + key + '"]')
    ?.getAttribute("content");
}

function imageUrl(value, base) {
  const candidates = Array.isArray(value) ? value : [value];
  for (const candidate of candidates) {
    const src = candidate?.contentUrl ?? candidate?.url ?? candidate;
    const image = httpsUrl(src, base);
    if (image) return image.href;
  }
  return "";
}

function productsFrom(value) {
  if (Array.isArray(value)) return value.flatMap(productsFrom);
  if (!value || typeof value !== "object") return [];
  if ([value["@type"]].flat().some(type => type === "Product" || type === "https://schema.org/Product")) {
    return [value];
  }
  return [value["@graph"], value.mainEntity].flatMap(productsFrom);
}

function productFrom(document, url) {
  const candidates = document.querySelectorAll('script[type="application/ld+json"]').flatMap(script => {
    try { return productsFrom(JSON.parse(script.rawText)); }
    catch { return []; }
  });
  const isCurrentPage = candidate => {
    const productPage = httpsUrl(candidate.url ?? candidate["@id"], url);
    return productPage && productPage.origin === url.origin && productPage.pathname === url.pathname;
  };
  const matches = candidates.filter(isCurrentPage);
  if (matches.length === 1) return matches[0];
  if (candidates.length === 1 && !candidates[0].url) return candidates[0];
  return null;
}

function offerPrice(offers) {
  const prices = new Set();
  for (const offer of [offers].flat()) {
    if (offer?.priceCurrency !== "EUR" ||
        /OutOfStock|SoldOut|Discontinued|PreOrder/i.test(String(offer.availability))) continue;
    const amount = euAmount(offer.price);
    if (amount !== null) prices.add(amount);
  }
  return prices.size === 1 ? [...prices][0] : null;
}

function amazonVariantMatches(document, url) {
  const selected = document.querySelector("#ASIN")?.getAttribute("value")?.toUpperCase();
  return Boolean(selected && selected === asinFrom(url));
}

function amazonSeller(url) {
  return url.searchParams.get("smid") || url.searchParams.get("m") || url.searchParams.get("seller");
}

function amazonProduct(document, url) {
  if (!amazonVariantMatches(document, url)) return null;
  const title = shortTitle(document.querySelector("#productTitle")?.textContent);
  if (!title) return null;
  const picture = document.querySelector("#landingImage, #imgBlkFront");
  const image = imageUrl([picture?.getAttribute("data-old-hires"), picture?.getAttribute("src")], url);

  const seller = amazonSeller(url);
  const sellerPage = document.querySelector("#sellerProfileTriggerId")?.getAttribute("href");
  const displayedSeller = httpsUrl(sellerPage, url)?.searchParams.get("seller");
  let price = null;
  if (!seller || seller === displayedSeller) {
    const selectors = [
      "#corePriceDisplay_desktop_feature_div .priceToPay .a-offscreen",
      "#corePriceDisplay_desktop_feature_div .a-price:not(.a-text-price) .a-offscreen",
      "#corePrice_feature_div .priceToPay .a-offscreen",
      "#corePrice_feature_div .a-price:not(.a-text-price) .a-offscreen",
      "#apex_offerDisplay_desktop .priceToPay .a-offscreen",
      "#priceblock_ourprice",
    ];
    for (const selector of selectors) {
      price = document.querySelectorAll(selector)
        .map(node => euAmount(node.textContent, true)).find(amount => amount !== null) ?? null;
      if (price !== null) break;
    }
  }
  return { title, image, price };
}

function giftMetadata(document, url, title) {
  const product = productFrom(document, url);
  const originalTitle = textDetail(product?.name || document.querySelector("#productTitle")?.textContent || metadata(document, "og:title") || title);
  const rawCategory = product?.category;
  const categoryLabel = typeof rawCategory === "string" ? rawCategory : rawCategory?.name ?? "";
  const composed = [originalTitle, categoryLabel, url.pathname].join(" ")
    .normalize("NFD").replace(/\p{M}/gu, "").replace(/[-_/]+/g, " ").toLowerCase();
  const host = url.hostname.replace(/^www\./, "");
  let category = "";
  if (/(?:carte|cheque|bon) cadeau|e carte cadeau|gift card/.test(composed) || host === "cartecadeau.galerieslafayette.com") category = "Cartes cadeaux";
  else if (/\b(livre|edition reliee|roman|album|manga|rubik|jeu[x]?|puzzle|casse tete)\b/.test(composed)) category = "Livres & jeux";
  else if (/\b(nfc|usb|chargeur|iphone|homepod|apple watch|airpods|macbook|magsafe|batterie|bluetooth|enceinte|audio|ecouteurs?|coque|casque)\b/.test(composed)
      || host === "apple.com") category = "Tech";
  else if (/\b(bijoux|bijou|pendentif|medaille|plaqu[eé] or|creoles|earcuff|sac|robe|pull|jean|vetement|parfum|cosmetique|beaute|chaussures?)\b/.test(composed)
      || ["happybulle.com","atelier-amaya.com","nocibe.fr","maison123.com","zalando.fr"].includes(host)) category = "Mode & beauté";
  else if (/\b(cuisine|maison|deco|lampe|gonfleur|pompe|pneus|gourde|sodastream|sous vide|outillage|jardin)\b/.test(composed)
      || ["leroymerlin.fr","zwilling.com"].includes(host)) category = "Maison & quotidien";

  const source = typeof product?.description === "string" ? product.description : "";
  const facts = [];
  if (happyBulleHosts.has(url.hostname)) {
    const details = (originalTitle + "\n" + source).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    if (/nacre/.test(details) && /reversible/.test(details)) facts.push("Médaille réversible en nacre");
    const gold = details.match(/plaque or\s*(\d{1,2})\s*(?:k|carats?)\b/);
    if (gold) facts.push("plaqué or " + gold[1] + " carats");
    const diameter = details.match(/diametre (?:de la )?medaille\s*:\s*(\d{1,3}(?:[.,]\d+)?)\s*mm/) ??
      details.match(/(\d{1,3}(?:[.,]\d+)?)\s*mm\b/);
    if (diameter) facts.push(diameter[1] + " mm");
    if (facts.length) {
      let description = facts.join(", ") + ".";
      const other = [];
      if (/(?:personnalisable|gravure).*verso|verso seulement/.test(details)) other.push("Gravure au verso");
      if (/chaine[^.\n]{0,80}en option/.test(details)) other.push("chaîne en option");
      if (other.length) description += " " + other.join(", ").replace(/^./, c => c.toUpperCase()) + ".";
      return { category, description };
    }
  }

  const bullets = amazonHosts.has(url.hostname) ? document.querySelectorAll("#feature-bullets .a-list-item")
    .map(node => textDetail(node.textContent))
    .filter(line => line.length >= 12 && !/cliquez|garantie|service client|satisfaction|voir plus|meilleur prix/i.test(line)) : [];
  const merchantDescription = textDetail(source || metadata(document, "og:description"));
  const paragraphs = [...new Set([...(bullets.length ? bullets.slice(0, 2) : [merchantDescription]), originalTitle])]
    .filter(line => line.length > 9);
  let description = paragraphs[0] ?? "";
  if (bullets.length > 1 && description.length + bullets[1].length < 245) {
    description = description.replace(/[. ]+$/, "") + ". " + bullets[1];
  }
  if (description.length > 260) {
    const sentences = description.split(/(?<=[.!?])\s+/).filter(line => line.length >= 15 && line.length <= 260);
    description = sentences[0] ?? description.slice(0, 260).replace(/\s+\S*$/, "").replace(/[:;,–— -]+$/, "");
  }
  return { category, description };
}

function textDetail(value) {
  return typeof value === "string"
    ? parse(value.replace(/<\/(?:li|p|div)>|<br\s*\/?>/gi, " ")).textContent.replace(/\s+/g, " ").trim()
    : "";
}

export function extractProduct(html, url) {
  return extractDocumentProduct(parse(html), url);
}

function extractDocumentProduct(document, url) {
  if (amazonHosts.has(url.hostname)) return amazonProduct(document, url);
  const product = productFrom(document, url);
  const rawTitle = product?.name || metadata(document, "og:title");
  // Keep the material and dimensions of long HappyBulle product names.
  const title = shortTitle(happyBulleHosts.has(url.hostname) && typeof rawTitle === "string"
    ? rawTitle.replace(/\s+(?:personnalisé(?:e)?|gravé(?:e)?)(?=\s|$)/gi, "")
    : rawTitle);
  const image = imageUrl([
    ...(Array.isArray(product?.image) ? product.image : [product?.image]),
    metadata(document, "og:image:secure_url"),
    metadata(document, "og:image"),
  ], url);
  const currency = metadata(document, "product:price:currency");
  const price = product?.offers
    ? offerPrice(product.offers)
    : currency === "EUR" ? euAmount(metadata(document, "product:price:amount")) : null;
  return title || image || price !== null ? { title, image, price } : null;
}

async function readPage(response) {
  if (!response.ok || !response.headers.get("content-type")?.includes("text/html") ||
      Number(response.headers.get("content-length")) > maxBytes || !response.body) return null;
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const parts = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) return null;
      parts.push(decoder.decode(value, { stream: true }));
    }
    return parts.join("") + decoder.decode();
  } finally {
    await reader.cancel().catch(() => {});
  }
}

export async function giftPreview(input, fetchPage = fetch) {
  let url = merchantUrl(input);
  if (!url) return { status: "unsupported" };
  const isAmazon = amazonHosts.has(url.hostname);
  let preferredAsin = isAmazon ? asinFrom(url) : null;
  let preferredSeller = isAmazon ? amazonSeller(url) : null;
  const preferredHappyBulleId = happyBulleHosts.has(url.hostname) ? happyBulleProductId(url) : null;
  const signal = AbortSignal.timeout(10000);
  let retriedVariant = false;
  for (let count = 0; count < 5; count++) {
    const response = await fetchPage(url, {
      method: "GET", redirect: "manual", signal,
      headers: {
        Accept: "text/html",
        "Accept-Language": "fr-FR,fr;q=0.9",
        "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36",
      },
    });
    if (redirects.has(response.status)) {
      await response.body?.cancel();
      const redirect = httpsUrl(response.headers.get("location"), url);
      url = redirect && merchantUrl(redirect.href);
      if (!url || (preferredAsin && (!amazonHosts.has(url.hostname) || asinFrom(url) !== preferredAsin))) {
        return { status: "unavailable" };
      }
      if (preferredHappyBulleId && (!happyBulleHosts.has(url.hostname) || happyBulleProductId(url) !== preferredHappyBulleId)) {
        return { status: "unavailable" };
      }
      if (!preferredAsin && amazonHosts.has(url.hostname)) {
        // A short link first reveals the variant and seller in its destination.
        preferredAsin = asinFrom(url);
        preferredSeller = amazonSeller(url);
      }
      if (preferredSeller) url.searchParams.set("smid", preferredSeller);
      if (retriedVariant) url.searchParams.set("th", "1");
      continue;
    }
    const html = await readPage(response);
    if (!html) {
      if (!response.body?.locked) await response.body?.cancel().catch(() => {});
      return { status: "unavailable" };
    }
    const document = parse(html);
    if (amazonHosts.has(url.hostname) && !retriedVariant &&
        url.searchParams.get("th") !== "1" && !amazonVariantMatches(document, url)) {
      retriedVariant = true;
      url.searchParams.set("th", "1");
      continue;
    }
    const product = extractDocumentProduct(document, url);
    if (!product) return { status: "unavailable" };
    return {
      status: "ready",
      ...product,
      ...(preferredAsin ? { url: url.href } : {}),
      ...giftMetadata(document, url, product.title),
      checkedAt: product.price === null ? null : dateInParis.format(new Date()),
    };
  }
  return { status: "unavailable" };
}
