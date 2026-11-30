(() => {
  const { client, mount } = window.StudioAdmin;
  const $ = selector => document.querySelector(selector);
  const recipient = $("[data-recipient]");
  const publicList = $("[data-public-list]");
  const list = $("[data-gift-list]");
  const listStatus = $("[data-list-status]");
  const retry = $("[data-retry]");
  const form = $("[data-gift-form]");
  const submit = form.querySelector('button[type="submit"]');
  const feedback = $("[data-feedback]");
  const dialog = $("[data-remove-dialog]");
  const removeCopy = $("[data-remove-copy]");
  let access = null;
  let revision = 0;
  let pending = false;
  let available = false;
  let selectedGift = null;
  const preview = window.StudioGiftPreview.mount({ client, form, productUrl, onChange: updateControls });

  function showFeedback(message = "", level = "") {
    feedback.textContent = message;
    feedback.className = ("message " + level).trimEnd();
    feedback.hidden = !message;
  }

  function updateControls() {
    submit.disabled = !access || !available || pending || preview.busy;
    recipient.disabled = pending;
    for (const field of form.querySelectorAll("input")) field.disabled = pending;
    for (const button of list.querySelectorAll("button")) button.disabled = pending;
  }

  function productUrl(value) {
    try {
      const url = new URL(value);
      if (url.protocol === "https:" && !url.username && !url.password) return url;
    } catch {}
    return null;
  }

  function renderGift({ id, gift }) {
    const item = document.createElement("li");
    const detail = document.createElement("div");
    const heading = document.createElement("h3");
    const view = document.createElement("a");
    const product = productUrl(gift.url);
    view.href = product?.href ?? publicList.href;
    view.target = "_blank";
    view.rel = "noopener noreferrer";
    view.textContent = gift.title;
    heading.append(view);
    const category = document.createElement("p");
    category.className = "helper";
    category.textContent = [gift.category, gift.merchant].filter(Boolean).join(" · ");
    detail.append(heading, category);
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "quiet-button";
    remove.textContent = "Retirer";
    remove.setAttribute("aria-label", "Retirer " + gift.title);
    remove.addEventListener("click", () => {
      selectedGift = id;
      removeCopy.textContent = "« " + gift.title + " » sera retiré de la liste publique.";
      dialog.returnValue = "cancel";
      dialog.showModal();
    });
    item.append(detail, remove);
    return item;
  }

  async function loadList() {
    if (!access) return;
    const request = ++revision;
    available = false;
    retry.hidden = true;
    list.replaceChildren();
    listStatus.textContent = "Chargement des cadeaux…";
    updateControls();
    const person = recipient.value;
    const url = new URL(publicList.href);
    url.searchParams.set("pour", person);
    publicList.href = url.href;

    try {
      const rows = [];
      const pageSize = 200;
      for (let start = 0; ; start += pageSize) {
        const { data, error } = await client.from("studio_gifts")
          .select("id,gift").is("removed_at", null).eq("gift->>person", person)
          .order("sort_order").order("id").range(start, start + pageSize - 1);
        if (request !== revision) return;
        if (error) throw error;
        rows.push(...data);
        if (data.length < pageSize) break;
      }
      list.replaceChildren(...rows.map(renderGift));
      listStatus.textContent = rows.length ? "" : "Aucun cadeau sur cette liste.";
      available = true;
    } catch {
      if (request !== revision) return;
      listStatus.textContent = "Impossible de charger la liste.";
      retry.hidden = false;
    }
    updateControls();
  }

  async function save(change, successMessage, failureMessage) {
    const session = access;
    pending = true;
    updateControls();
    showFeedback("Enregistrement…");
    try {
      const { data, error } = await change();
      if (session !== access) return;
      if (error) throw error;
      if (!data) throw new Error("no_change");
      showFeedback(successMessage, "success");
      return true;
    } catch (error) {
      if (session !== access) return;
      showFeedback(error.code === "23505" ? "Ce lien figure déjà sur cette liste." : failureMessage, "warning");
      return false;
    } finally {
      if (session === access) {
        pending = false;
        await loadList();
      }
    }
  }

  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (!access || !available || pending || preview.busy) return;
    const title = form.elements.title.value.trim();
    const url = productUrl(form.elements.url.value.trim());
    if (!title || !url) {
      showFeedback("Indique un nom de cadeau et un lien qui commence par https://.", "warning");
      (title ? form.elements.url : form.elements.title).focus();
      return;
    }
    const priceEntry = form.elements.price.value.trim();
    const price = priceEntry ? window.StudioGiftPreview.amount(priceEntry) : null;
    if (priceEntry && price === null) {
      showFeedback("Indique un montant en euros, par exemple 8,49.", "warning");
      form.elements.price.focus();
      return;
    }
    const imageEntry = form.elements.image.value.trim();
    const image = productUrl(imageEntry);
    if (imageEntry && (!image || image.port)) {
      showFeedback("Indique un lien de photo qui commence par https://.", "warning");
      form.elements.image.focus();
      return;
    }
    const checkedAt = price === null ? null : preview.checkedAt(url.href, price);
    const gift = {
      person: recipient.value,
      title,
      url: url.href,
      category: form.elements.category.value.trim() || "Autres idées",
      description: form.elements.description.value.trim(),
      merchant: url.hostname.replace(/^www\./, ""),
      priceStatus: checkedAt ? "verified" : "unverified",
      currency: "EUR",
      ...(price === null ? {} : { price, priceType: "fixed" }),
      ...(image ? { image: image.href } : {}),
      ...(checkedAt ? { checkedAt, lastAttemptAt: checkedAt } : {}),
    };
    const saved = await save(
      () => client.from("studio_gifts").insert({ gift }).select("id").single(),
      "Cadeau ajouté à la liste publique.",
      "L’ajout n’a pas pu être confirmé. Vérifie la liste avant de réessayer.",
    );
    if (saved) {
      form.reset();
      preview.reset();
    }
  });

  dialog.addEventListener("close", async () => {
    const id = selectedGift;
    selectedGift = null;
    if (dialog.returnValue !== "remove" || !id || !access || pending) return;
    await save(
      () => client.from("studio_gifts").update({ removed_at: new Date().toISOString() })
        .eq("id", id).is("removed_at", null).select("id").maybeSingle(),
      "Cadeau retiré de la liste publique.",
      "Le retrait n’a pas pu être confirmé. Vérifie la liste avant de réessayer.",
    );
    if (access) recipient.focus();
  });

  retry.addEventListener("click", loadList);
  recipient.addEventListener("change", () => {
    showFeedback();
    loadList();
  });

  mount({
    giftList: true,
    onAccess(next) {
      if (next?.userId && next.userId === access?.userId) return;
      access = next;
      revision++;
      available = false;
      pending = false;
      showFeedback();
      if (dialog.open) {
        selectedGift = null;
        dialog.close("cancel");
      }
      form.reset();
      preview.reset();
      list.replaceChildren();
      updateControls();
      if (access) loadList();
    },
  });
})();
