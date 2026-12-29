(() => {
  const { client, mount } = window.StudioAdmin;
  const $ = selector => document.querySelector(selector);
  const recipient = $("[data-recipient]");
  const publicList = $("[data-public-list]");
  const list = $("[data-gift-list]");
  const listStatus = $("[data-list-status]");
  const retry = $("[data-retry]");
  const form = $("[data-gift-form]");
  const formTitle = $("[data-gift-form-title]");
  const cancelEdit = $("[data-edit-cancel]");
  const submit = form.querySelector('button[type="submit"]');
  const feedback = $("[data-feedback]");
  const dialog = $("[data-remove-dialog]");
  const removeCopy = $("[data-remove-copy]");
  let access = null;
  let revision = 0;
  let pending = false;
  let available = false;
  let selectedGift = null;
  let editing = null;
  let focusAfterSave = null;
  let visibleRows = [];
  const isPriority = ({ gift }) => gift.priority === true;
  const reorder = window.StudioGiftReorder.mount({
    list,
    announcement: $("[data-order-announcement]"),
    enabled: () => Boolean(access && available && !pending),
    async move(id, targetId) {
      if (!access || !available || pending) return;
      const index = visibleRows.findIndex(row => row.id === targetId);
      const source = visibleRows.find(row => row.id === id);
      if (index < 0 || !source || isPriority(source) !== isPriority(visibleRows[index])) return;
      focusAfterSave = { id, action: "reorder" };
      return save(
        () => client.rpc("reorder_studio_gift", {
          gift_id: id, recipient_name: recipient.value,
          expected_order: visibleRows.map(row => row.id), target_position: index + 1,
        }),
        "Ordre de la sélection enregistré.",
        "Le déplacement n’a pas pu être enregistré. La liste a été rechargée.",
      );
    },
  });
  const categories = new Set([...form.elements.category.options].map(option => option.value).filter(Boolean));
  const preview = window.StudioGiftPreview.mount({ client, form, productUrl, onChange: updateControls });

  function showFeedback(message = "", level = "") {
    feedback.textContent = message;
    feedback.className = ("message " + level).trimEnd();
    feedback.hidden = !message;
  }

  function updateControls() {
    submit.disabled = !access || !available || pending || preview.busy;
    recipient.disabled = pending;
    cancelEdit.disabled = pending;
    for (const field of form.querySelectorAll("input, select, textarea")) field.disabled = pending;
    for (const control of list.querySelectorAll("button, input")) {
      control.disabled = pending || !available || control.dataset.boundary === "true";
    }
  }

  function productUrl(value) {
    try {
      const url = new URL(value);
      if (url.protocol === "https:" && !url.username && !url.password) return url;
    } catch {}
    return null;
  }

  function resetForm(row = null) {
    editing = row;
    form.reset();
    if (row) {
      const gift = row.gift;
      for (const name of ["url", "title", "category", "description", "image"]) {
        form.elements[name].value = gift[name] ?? "";
      }
      form.elements.price.value = typeof gift.price === "number" ? String(gift.price) : "";
      form.elements.priority.checked = gift.priority === true;
    }
    preview.reset();
    formTitle.textContent = row ? "Modifier le cadeau" : "Ajouter un cadeau";
    submit.textContent = row ? "Enregistrer la modification" : "Valider l’ajout";
    cancelEdit.hidden = !row;
  }

  function renderGift(row, groupSize) {
    const { id, gift } = row;
    const person = gift.person;
    const item = document.createElement("li");
    item.dataset.giftId = id;
    item.dataset.priorityGroup = String(gift.priority === true);
    const detail = document.createElement("div");
    detail.className = "gift-record-detail";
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
    if (gift.description) {
      const description = document.createElement("p");
      description.className = "gift-record-description";
      description.textContent = gift.description;
      detail.append(description);
    }
    const actions = document.createElement("div");
    actions.className = "gift-record-actions";
    const priority = document.createElement("label");
    priority.className = "gift-priority-control";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = gift.priority === true;
    checkbox.dataset.action = "priority";
    checkbox.setAttribute("aria-label", "Prioritaire : " + gift.title);
    checkbox.addEventListener("change", async () => {
      if (!access || !available || pending || recipient.value !== person) return;
      const checked = checkbox.checked;
      focusAfterSave = { id, action: "priority" };
      await save(
        () => client.rpc("set_studio_gift_priority", { gift_id: id, recipient_name: person, is_priority: checked }),
        checked ? "Cadeau marqué prioritaire." : "Priorité retirée.",
        "La priorité n’a pas pu être enregistrée.",
      );
    });
    priority.append(checkbox, document.createTextNode("Prioritaire"));

    const grip = document.createElement("button");
    grip.type = "button";
    grip.className = "quiet-button gift-grip";
    grip.dataset.action = "reorder";
    grip.dataset.boundary = String(groupSize < 2);
    grip.title = "Glisser pour déplacer";
    grip.setAttribute("aria-label", "Déplacer : " + gift.title);
    grip.setAttribute("aria-describedby", "gift-reorder-help");
    grip.textContent = "⠿";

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
    actions.append(grip, priority);
    if (person === "arthur" || person === "robin") {
      const edit = document.createElement("button");
      edit.type = "button";
      edit.className = "quiet-button";
      edit.dataset.action = "edit";
      edit.textContent = "Modifier";
      edit.setAttribute("aria-label", "Modifier " + gift.title);
      edit.addEventListener("click", () => {
        if (!access || !available || pending || recipient.value !== person) return;
        showFeedback();
        resetForm(row);
        form.elements.title.focus();
      });
      actions.append(edit);
    }
    actions.append(remove);
    item.append(detail, actions);
    return item;
  }

  async function loadList() {
    if (!access) return;
    const request = ++revision;
    available = false;
    retry.hidden = true;
    reorder.cancel();
    visibleRows = [];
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
      visibleRows = rows;
      const priorityRows = rows.filter(isPriority);
      const standardRows = rows.filter(row => !isPriority(row));
      list.replaceChildren(
        ...priorityRows.map(row => renderGift(row, priorityRows.length)),
        ...standardRows.map(row => renderGift(row, standardRows.length)),
      );
      listStatus.textContent = rows.length ? "" : "Aucun cadeau sur cette liste.";
      available = true;
    } catch {
      if (request !== revision) return;
      listStatus.textContent = "Impossible de charger la liste.";
      retry.hidden = false;
    }
    updateControls();
    if (focusAfterSave) {
      const { id, action } = focusAfterSave;
      focusAfterSave = null;
      const row = [...list.children].find(item => item.dataset.giftId === id);
      (row?.querySelector(`[data-action="${action}"]:not(:disabled)`) ??
        row?.querySelector("[data-action]:not(:disabled)"))?.focus();
    }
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
    const category = form.elements.category.value;
    const description = form.elements.description.value.trim();
    if (!categories.has(category) || !description || description.length > 300) {
      showFeedback("Choisis une catégorie et renseigne un détail (300 caractères maximum).", "warning");
      (categories.has(category) ? form.elements.description : form.elements.category).focus();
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
    const original = editing?.gift;
    const person = recipient.value;
    if (original && original.person !== person) return;
    const sameProduct = original?.url === url.href;
    const checkedAt = price === null ? null : preview.checkedAt(url.href, price);
    const gift = {
      ...original,
      person,
      title,
      url: url.href,
      category,
      description,
      priority: form.elements.priority.checked,
      merchant: sameProduct ? original.merchant : url.hostname.replace(/^www\./, ""),
      currency: "EUR",
    };
    if (image) gift.image = image.href;
    else delete gift.image;

    if (!sameProduct || price !== (original?.price ?? null) || checkedAt) {
      for (const key of ["price", "priceType", "minPrice", "maxPrice", "priceSource", "priceLabel", "checkedAt", "lastAttemptAt"]) {
        delete gift[key];
      }
      gift.priceStatus = checkedAt ? "verified" : "unverified";
      if (price !== null) Object.assign(gift, { price, priceType: "fixed" });
      if (checkedAt) Object.assign(gift, { checkedAt, lastAttemptAt: checkedAt });
    }

    const row = editing;
    if (row) focusAfterSave = { id: row.id, action: "edit" };
    const saved = await save(
      () => row
        ? client.from("studio_gifts").update({ gift }).eq("id", row.id).is("removed_at", null)
          .eq("gift->>person", person).eq("gift", JSON.stringify(original)).select("id").maybeSingle()
        : client.from("studio_gifts").insert({ gift }).select("id").single(),
      row ? "Modification enregistrée." : "Cadeau ajouté à la liste publique.",
      row
        ? "La modification n’a pas pu être enregistrée. Vérifie la liste avant de réessayer."
        : "L’ajout n’a pas pu être confirmé. Vérifie la liste avant de réessayer.",
    );
    if (saved) resetForm();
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
    if (editing?.id === id && !visibleRows.some(row => row.id === id)) resetForm();
    if (access) recipient.focus();
  });

  cancelEdit.addEventListener("click", () => {
    const id = editing?.id;
    resetForm();
    const row = [...list.children].find(item => item.dataset.giftId === id);
    row?.querySelector('[data-action="edit"]')?.focus();
  });
  retry.addEventListener("click", loadList);
  recipient.addEventListener("change", () => {
    if (editing) resetForm();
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
      focusAfterSave = null;
      reorder.cancel();
      visibleRows = [];
      showFeedback();
      if (dialog.open) {
        selectedGift = null;
        dialog.close("cancel");
      }
      resetForm();
      list.replaceChildren();
      updateControls();
      if (access) loadList();
    },
  });
})();
