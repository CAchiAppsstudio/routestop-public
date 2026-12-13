(() => {
  function amount(value) {
    const normalized = value.trim().replace(",", ".");
    return /^\d{1,7}(?:\.\d{1,2})?$/.test(normalized) && Number(normalized) <= 9999999
      ? Number(normalized) : null;
  }

  function mount({ client, form, productUrl, onChange }) {
    const fields = form.elements;
    const status = form.querySelector("#gift-import-status");
    const retry = form.querySelector("[data-lookup]");
    const image = form.querySelector("[data-image-preview]");
    const imageStatus = form.querySelector("#gift-image-status");
    const importedFields = ["title", "price", "image", "category", "description"];
    const requiredFields = ["title", "category", "description"];
    const categories = new Set([...fields.category.options].map(option => option.value).filter(Boolean));
    const initialMessage = "Colle un lien marchand : je propose la catégorie et le détail avec le reste de la fiche.";
    let timer;
    let controller;
    let currentUrl = "";
    let imported = {};
    let verified = null;
    let busy = false;

    function setBusy(next) {
      busy = next;
      status.textContent = next ? "Récupération de la fiche…" : status.textContent;
      onChange();
    }

    function showImage() {
      const photo = productUrl(fields.image.value.trim());
      imageStatus.hidden = true;
      image.hidden = true;
      image.removeAttribute("src");
      if (photo && !photo.port) image.src = photo.href;
    }

    image.addEventListener("load", () => {
      image.hidden = false;
      imageStatus.hidden = true;
    });
    image.addEventListener("error", () => {
      if (!image.hasAttribute("src")) return;
      image.hidden = true;
      imageStatus.textContent = "Cette photo ne se charge pas. Tu peux remplacer son lien.";
      imageStatus.hidden = false;
    });
    fields.image.addEventListener("change", showImage);

    function cancel() {
      clearTimeout(timer);
      controller?.abort();
      controller = null;
    }

    async function lookup() {
      const url = currentUrl;
      if (!url || !client) return;
      cancel();
      const request = new AbortController();
      const timeout = setTimeout(() => request.abort(), 20000);
      controller = request;
      retry.hidden = true;
      setBusy(true);
      try {
        const { data, error } = await client.functions.invoke("studio-gift-preview", {
          body: { url }, signal: request.signal,
        });
        if (request !== controller) return;
        if (error) throw error;
        if (data?.status === "unsupported") {
          status.textContent = "L’import est indisponible pour cette boutique. Tu peux remplir la fiche à la main.";
          return;
        }
        if (data?.status !== "ready") throw new Error("unavailable");

        const importedUrl = typeof data.url === "string" ? productUrl(data.url) : null;
        if (importedUrl) {
          currentUrl = importedUrl.href;
          fields.url.value = currentUrl;
        }

        const price = typeof data.price === "number" && Number.isFinite(data.price) ? data.price : null;
        const values = {
          title: data.title || "",
          price: price === null ? "" : String(price).replace(".", ","),
          image: data.image || "",
          category: categories.has(data.category) ? data.category : "",
          description: typeof data.description === "string" ? data.description.slice(0, 300) : "",
        };
        for (const field of importedFields) {
          if (values[field] && (!fields[field].value || fields[field].value === imported[field])) {
            fields[field].value = values[field];
            imported[field] = values[field];
          }
        }
        verified = price !== null && /^\d{4}-\d{2}-\d{2}$/.test(data.checkedAt)
          ? { url: currentUrl, price, date: data.checkedAt } : null;
        showImage();
        status.textContent = requiredFields.every(field => fields[field].value.trim())
          ? "Fiche préremplie. Tu peux corriger les informations avant de valider."
          : "Le marchand ne donne pas assez d’informations pour préremplir toute la fiche.";
      } catch {
        if (request !== controller) return;
        status.textContent = "Impossible de récupérer la fiche pour le moment. Tu peux la remplir à la main.";
        retry.hidden = false;
      } finally {
        clearTimeout(timeout);
        if (request === controller) {
          controller = null;
          setBusy(false);
        }
      }
    }

    fields.url.addEventListener("input", () => {
      const value = fields.url.value.trim();
      const nextUrl = productUrl(value)?.href ?? "";
      if (nextUrl && nextUrl === currentUrl) return;
      cancel();
      currentUrl = nextUrl;
      verified = null;
      for (const field of importedFields) {
        if (fields[field].value === imported[field]) fields[field].value = "";
      }
      imported = {};
      showImage();
      retry.hidden = true;
      status.textContent = value ? "Colle le lien complet du produit en https://." : initialMessage;
      setBusy(Boolean(currentUrl));
      if (currentUrl) timer = setTimeout(lookup, 350);
    });
    retry.addEventListener("click", lookup);

    return {
      get busy() { return busy; },
      checkedAt(url, price) {
        return verified?.url === url && verified.price === price ? verified.date : null;
      },
      reset() {
        cancel();
        currentUrl = "";
        imported = {};
        verified = null;
        retry.hidden = true;
        status.textContent = initialMessage;
        showImage();
        setBusy(false);
      },
    };
  }

  window.StudioGiftPreview = { amount, mount };
})();
