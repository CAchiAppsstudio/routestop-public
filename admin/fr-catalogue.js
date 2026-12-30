(() => {
  const clean = text => String(text ?? '').trim().replace(/\s+/g, ' ');
  const key = text => clean(text).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const unique = labels => [...new Map(labels.map(label => [key(label), label])).values()];
  const services = ['Boutique', 'Restauration', 'Café', 'WC', 'Wi-Fi', 'Douche', 'Gonflage', 'Aire de jeux',
    'Hôtel', 'DAB', 'Lavage', 'Espace bébé', 'Camping-car', 'À emporter', 'Restauration par passerelle',
    'Distributeur de collations', 'Distributeur de boissons'];
  const identity = row => [row.name, row.highway, row.direction, row.operator_source, row.lat, row.lon];
  function merge(base = [], added = [], removed = []) {
    const excluded = new Set(removed.map(key));
    return unique([...base.filter(item => !excluded.has(key(item))), ...added]);
  }

  window.RouteStopCatalogue = function mount(getClient) {
    const dialog = document.createElement('dialog');
    dialog.className = 'fr-editor';
    dialog.setAttribute('aria-labelledby', 'fr-title');
    dialog.innerHTML = `
      <header><h2 id="fr-title">Modifier une aire</h2><button class="ghost" type="button" id="fr-close">Fermer ✕</button></header>
      <label for="fr-search">Nom de l’aire ou autoroute</label>
      <input id="fr-search" placeholder="Par exemple : Dijon Brognon" autocomplete="off" type="search" autofocus>
      <p class="hint" id="fr-status" role="status"></p>
      <div id="fr-results"></div>
      <section id="fr-edit" hidden>
        <button type="button" class="ghost" id="fr-back">← Résultats</button>
        <h3 id="fr-name"></h3><p id="fr-side"></p>
        <div id="fr-fields"></div>
        <div id="fr-confirm" hidden>
          <strong id="fr-summary"></strong>
          <p>Cette correction concerne uniquement cette fiche. Elle sera visible au prochain chargement.</p>
          <button type="button" class="ghost" id="fr-cancel">Annuler</button>
          <button type="button" id="fr-save">Confirmer</button>
        </div>
      </section>`;
    document.body.append(dialog);
    const el = name => dialog.querySelector('#fr-' + name);
    const say = message => { el('status').textContent = message; };
    let areas = [], selection, pending, sequence = 0, saving = false;
    const label = row => [row.highway, row.name].filter(Boolean).join(' · ');
    const side = row => {
      const explicit = row.direction && !/^\d+$/.test(row.direction);
      const direction = explicit ? row.direction : 'Sens non précisé';
      return [direction, row.brand, row.lat.toFixed(5) + ', ' + row.lon.toFixed(5)].filter(Boolean).join(' · ');
    };
    function clear() {
      sequence++;
      pending = null;
      selection = null;
      el('confirm').hidden = true;
      el('edit').hidden = true;
      el('fields').replaceChildren();
      el('results').replaceChildren();
    }
    function search() {
      if (saving || !areas.length) return;
      clear();
      const words = key(el('search').value).split(/[^a-z0-9]+/).filter(Boolean);
      if (!words.length) { say('Recherche par nom ou numéro d’autoroute.'); return; }
      const matches = areas.filter(row => words.every(word => row.index.includes(word)));
      say(matches.length > 20 ? 'Précise ta recherche pour voir les autres résultats.' :
        matches.length ? 'Vérifie le sens avant de choisir.' : 'Aucune aire trouvée.');
      for (const row of matches.slice(0, 20)) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'ghost fr-row';
        button.textContent = label(row);
        const info = document.createElement('small');
        info.textContent = side(row);
        button.append(info);
        button.onclick = () => select(row);
        el('results').append(button);
      }
    }
    function propose(kind, value, present) {
      if (saving || !selection) return;
      const name = clean(value);
      if (!name || name.length > 90 || /[<>,;]/.test(name)) { say('Indique un seul nom valide.'); return; }
      if (present && selection[kind].some(item => key(item) === key(name))) { say('Déjà présent sur cette aire.'); return; }
      pending = {kind, name, present};
      el('fields').hidden = true;
      el('summary').textContent = (present ? 'Ajouter « ' : 'Retirer « ') + name + ' » ?';
      el('confirm').hidden = false;
      el('cancel').focus();
    }
    function group(kind, title) {
      const panel = document.createElement('section');
      const heading = document.createElement('h4');
      heading.textContent = title;
      panel.append(heading);
      const chips = document.createElement('div');
      chips.className = 'fr-pills';
      for (const value of selection[kind]) {
        if (kind === 'service' && !services.includes(value)) continue;
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.textContent = value + ' ×';
        chip.setAttribute('aria-label', 'Retirer ' + value);
        chip.onclick = () => propose(kind, value, false);
        chips.append(chip);
      }
      const input = document.createElement(kind === 'tenant' ? 'input' : 'select');
      input.id = 'fr-' + kind;
      input.setAttribute('aria-label', title);
      if (kind === 'tenant') {
        input.maxLength = 90;
        input.placeholder = 'Ex. : Burger King';
        const list = document.createElement('datalist');
        list.id = 'fr-suggestions';
        for (const name of unique(areas.flatMap(area => area.tenants || [])).sort()) list.append(new Option(name,name));
        input.setAttribute('list', list.id);
        panel.append(list);
      } else {
        input.append(new Option('Choisir un service', ''));
        for (const name of services) if (!selection.service.includes(name)) input.append(new Option(name,name));
      }
      const add = document.createElement('button');
      add.type = 'button';
      add.textContent = 'Ajouter';
      add.onclick = () => propose(kind, input.value, true);
      const line = document.createElement('div');
      line.className = 'fr-line';
      line.append(input, add);
      panel.append(chips, line);
      el('fields').append(panel);
    }
    async function select(row, saved = false) {
      clear();
      const ticket = sequence;
      say('Lecture de la fiche…');
      try {
        const { data, error } = await getClient().rpc('get_fr_station_updates_v1', {p_station_ids: [row.area_id]});
        if (ticket !== sequence) return;
        const update = data?.rows?.[0];
        if (error || data?.version !== 1 || data.rows?.length !== 1 || update?.station_id !== row.area_id) throw Error();
        const base = update.commerce ?? {};
        const manual = update.manual ?? {};
        if (manual.hidden || manual.is_active === false || (manual.station_id && manual.station_id !== row.area_id)) throw Error();
        selection = {row, stamp: manual.updated_at ?? null,
          tenant: merge(merge(row.tenants ?? [],base.tenants,base.removeTenants),manual.tenants_add,manual.tenants_remove),
          service: merge(merge(row.services ?? [],base.services,base.removeServices),manual.services_add,manual.services_remove)};
        el('name').textContent = label(row);
        el('side').textContent = side(row);
        el('edit').hidden = false;
        el('fields').hidden = false;
        group('tenant','Restaurants, cafés et boutiques');
        group('service','Services');
        say(saved ? 'Correction enregistrée et fiche rechargée.' : 'Vérifie l’aire et le sens. Appuie sur × pour retirer un élément.');
      } catch {
        if (sequence === ticket) say(saved ? 'Enregistré. Rouvre la fiche pour la relire.' : 'Fiche indisponible. Ferme puis réessaie.');
      }
    }
    function lock(active) {
      saving = active;
      for (const name of ['search','back','close','cancel','save']) el(name).disabled = active;
    }
    el('save').onclick = async () => {
      if (!selection || !pending || saving) return;
      const {row,stamp} = selection;
      const ticket = sequence;
      lock(true);
      say('Enregistrement…');
      try {
        const { data, error } = await getClient().rpc('admin_set_fr_label_v1', {
          p_area_id:row.area_id, p_identity:identity(row), p_expected_at:stamp, p_kind:pending.kind,
          p_label:pending.name, p_present:pending.present
        });
        if (ticket !== sequence) return;
        if (error || !data) throw Error();
        await select(row, true);
      } catch {
        if (sequence === ticket) {
          clear();
          say('Enregistrement non confirmé. Rouvre la fiche avant de recommencer.');
        }
      } finally { lock(false); }
    };
    el('cancel').onclick = () => { pending = null; el('confirm').hidden = true; el('fields').hidden = false; };
    el('back').onclick = search;
    el('search').oninput = search;
    el('close').onclick = () => dialog.close();
    dialog.oncancel = event => { if (saving) event.preventDefault(); };
    dialog.onclose = () => { clear(); areas = []; el('search').value = ''; };
    document.getElementById('fr-open').onclick = async () => {
      if (dialog.open || !getClient()) return;
      clear();
      const ticket = sequence;
      dialog.showModal();
      say('Chargement du catalogue français…');
      try {
        const {data,error} = await getClient().rpc('get_service_area_snapshots', {p_south:41,p_west:-6,p_north:55,p_east:11});
        if (ticket !== sequence) return;
        if (error || !data?.length) throw Error();
        areas = data.map(row => ({...row,index:key(label(row)+' '+(row.direction || ''))}));
        search();
      } catch { if (ticket === sequence) say('Catalogue indisponible. Ferme puis réessaie.'); }
    };
    return () => { if (dialog.open) dialog.close(); clear(); areas = []; };
  };
})();
