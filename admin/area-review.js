(() => {
  const catalog = window.RouteStopAreaReviewData;
  const categories = {
    access: 'Accès et retour',
    position: 'Position des pompes',
    identity: 'Station et prix',
  };

  function escapeHtml(value) {
    return String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#039;');
  }

  function normalize(value) {
    return String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  }

  function matches(record, search = '', category = 'all') {
    const text = normalize([record.name, record.road, record.id, record.title, record.problem].join(' '));
    return (category === 'all' || record.category === category)
      && normalize(search).trim().split(/\s+/).every((word) => text.includes(word));
  }

  function renderSource(source) {
    if (!/^https:\/\//.test(source.url)) return '';
    return `<li><a href="${escapeHtml(source.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(source.label)} <span aria-label="nouvel onglet">↗</span></a>${source.note ? `<p class="hint">${escapeHtml(source.note)}</p>` : ''}</li>`;
  }

  function renderCard(record) {
    return `<article class="area-review-card" data-area-review-id="${escapeHtml(record.id)}">
      <header class="area-review-card-head">
        <div><p class="area-review-meta"><span class="area-road">${escapeHtml(record.road)}</span> ${escapeHtml(categories[record.category])}</p><h3>${escapeHtml(record.name)}</h3></div>
        <span class="pill warning">En attente</span>
      </header>
      <div class="area-review-columns">
        <div><h4>${escapeHtml(record.title)}</h4><p>${escapeHtml(record.problem)}</p></div>
        <div class="area-review-recommendation"><p class="eyebrow">Ce qu’on garde pour l’instant</p><p>${escapeHtml(record.recommendation)}</p></div>
      </div>
      <details class="area-review-evidence">
        <summary>Ce qu’il faudrait confirmer et les sources</summary>
        <div class="area-review-evidence-body">
          <h4>Pour lever le doute, si on souhaite aller plus loin</h4><p>${escapeHtml(record.next)}</p>
          <h4>Constat du dossier du 18 octobre 2026</h4><p>${escapeHtml(record.reason)}</p>
          ${record.caution ? `<p class="area-review-caution">${escapeHtml(record.caution)}</p>` : ''}
          <ul>${record.sources.map(renderSource).join('')}</ul>
          <p class="hint">Une carte ou une brochure seule peut être incomplète. L’absence de preuve ne signifie pas que l’accès est interdit.</p>
        </div>
      </details>
      <button type="button" data-verify-area="${escapeHtml(record.id)}">J’ai vérifié : c’est correct</button>
    </article>`;
  }

  function render() {
    if (!catalog || !Array.isArray(catalog.pending) || !Array.isArray(catalog.confirmed)) {
      return '<div class="error-block">Le dossier des aires n’a pas pu être chargé. Recharge la page. Aucune donnée de l’application n’a été modifiée.</div>';
    }
    return `<div class="area-review">
      <details class="small-help area-review-context">
        <summary>Critères et date de vérification</summary>
      <section class="area-review-intro">
        <p class="eyebrow">Accès aux pompes depuis les deux sens</p>
        <h3>On garde ce qui est sûr.<br>Le reste peut attendre.</h3>
        <p>Pas besoin de tout vérifier maintenant. Cette liste explique les doutes, sans ajouter d’accès incertain ni modifier les prix dans l’application.</p>
        <div class="area-review-counts">
          <div><strong data-pending-total></strong><span>dossiers en attente</span></div>
          <div><strong>${catalog.confirmed.length}</strong><span>dossiers retenus, inchangés</span></div>
          <p>Sur les ${catalog.pending.length + catalog.confirmed.length} cas étudiés.<br>Ce n’est pas le nombre total d’aires de RouteStop.</p>
        </div>
        <p class="area-review-date">Sources examinées le 18/10/2026 · Liste préparée le 27/10/2026 · Pas de vérification en temps réel</p>
      </section>
      <div class="area-review-rules">
        <p><strong>Pas de prix ?</strong> Cela ne veut pas dire « pas de station-service ».</p>
        <p><strong>Un pont ?</strong> Il faut aussi pouvoir atteindre les pompes et repartir dans le bon sens, sans sortir de l’autoroute.</p>
      </div>

      </details>
      <details class="area-review-confirmed" data-verified-section>
        <summary>Aires vérifiées (<span data-verified-count></span>)</summary>
        <div data-verified-list></div>
      </details>
      <h3>Aires à vérifier</h3>
      <div class="area-review-filters">
        <label>Rechercher une aire<input data-area-review-search type="search" placeholder="Chavanon, A29, Esso…" /></label>
        <label>Point à vérifier<select data-area-review-category><option value="all">Tous les points</option>${Object.entries(categories).map(([key, label]) => `<option value="${key}">${label}</option>`).join('')}</select></label>
      </div>
      <p class="hint" data-area-review-count></p>
      <p data-review-message role="status" aria-live="polite"></p>
      <div class="area-review-list" data-area-review-list></div>
      <details class="area-review-confirmed">
        <summary>Voir les ${catalog.confirmed.length} dossiers déjà retenus — rien à refaire</summary>
        <p>Ces dossiers correspondent à la liste de référence de l’application, pas à une mesure de la version installée sur chaque téléphone. Aucune nouvelle validation n’est effectuée ici.</p>
        <ul>${catalog.confirmed.map(record => `<li><span class="area-road">${escapeHtml(record.road)}</span> ${escapeHtml(record.name)}</li>`).join('')}</ul>
      </details>
      <p class="hint area-review-scope"><strong>Périmètre :</strong> ${escapeHtml(catalog.profile)} Une vérification est enregistrée dans l’admin. Elle ne modifie ni les accès ni les prix dans l’application.</p>
    </div>`;
  }

  function mount(container, checks, saveCheck) {
    container.innerHTML = render();
    const search = container.querySelector('[data-area-review-search]');
    const category = container.querySelector('[data-area-review-category]');
    if (!search || !category) return;
    const list = container.querySelector('[data-area-review-list]');
    const message = container.querySelector('[data-review-message]');
    const dateFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeZone: 'Europe/Paris' });
    const busy = new Set();
    const update = () => {
      const pending = catalog.pending.filter(record => !checks.has(record.id));
      const verified = catalog.pending.filter(record => checks.has(record.id)).sort((first, second) =>
        Date.parse(checks.get(second.id)) - Date.parse(checks.get(first.id)));
      const records = pending.filter(record => matches(record, search.value, category.value));
      list.innerHTML = records.length
        ? records.map(renderCard).join('')
        : `<div class="empty">${pending.length ? 'Aucun dossier pour ces filtres.' : 'Toutes les aires de cette liste ont été vérifiées.'}</div>`;
      list.querySelectorAll('[data-verify-area]').forEach(button => { button.disabled = busy.has(button.dataset.verifyArea); });
      container.querySelector('[data-area-review-count]').textContent = `${records.length} sur ${pending.length} à vérifier`;
      container.querySelector('[data-pending-total]').textContent = pending.length;
      container.querySelector('[data-verified-count]').textContent = verified.length;
      container.querySelector('[data-verified-list]').innerHTML = verified.length ? `<ul>${verified.map(record =>
        `<li><span class="area-road">${escapeHtml(record.road)}</span> <strong>${escapeHtml(record.name)}</strong><br>Vérifiée le <time datetime="${escapeHtml(checks.get(record.id))}">${dateFormat.format(new Date(checks.get(record.id)))}</time></li>`
      ).join('')}</ul>` : '<p>Aucune aire vérifiée pour le moment.</p>';
    };
    list.addEventListener('click', async event => {
      const button = event.target.closest('[data-verify-area]');
      if (!button || button.disabled) return;
      const id = button.dataset.verifyArea;
      busy.add(id);
      button.disabled = true;
      message.textContent = 'Enregistrement…';
      try {
        const row = await saveCheck(id);
        checks.set(id, row.verified_at);
        if (!container.contains(list)) return;
        const name = catalog.pending.find(record => record.id === id).name;
        message.textContent = `${name} figure maintenant dans « Aires vérifiées ».`;
        update();
        container.querySelector('[data-verified-section] summary').focus({ preventScroll: true });
      } catch {
        if (!container.contains(list)) return;
        message.textContent = 'Enregistrement non confirmé. Tu peux réessayer sans créer de doublon.';
      } finally {
        busy.delete(id);
        const remaining = list.querySelector(`[data-verify-area="${CSS.escape(id)}"]`);
        if (remaining) remaining.disabled = false;
      }
    });
    search.addEventListener('input', update);
    category.addEventListener('change', update);
    update();
  }

  window.RouteStopAreaReview = { render, mount, matches };
})();
