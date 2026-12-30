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

  window.RouteStopCatalogue = function mount(getClient, onSaved) {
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
        onSaved?.();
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

(() => {
  const reasons = {
    services_not_documented: 'Services non renseignés. Fiche conservée.',
    linked_highway_conflict: 'Autoroutes contradictoires. Nouvel accès non ajouté.',
    identity_or_motorway_unconfirmed: 'Identifiant ou accès autoroutier non confirmé.',
    incomplete_relation: 'Données cartographiques incomplètes.',
    new_identity: 'Nouvelle aire non confirmée.',
    coordinates_changed: 'Position différente.', position_changed: 'Déplacement inhabituel.',
    name_changed: 'Nom différent.', highway_changed: 'Autoroute différente.',
    access_changed: 'Accès ou sens différent.', brand_changed: 'Changement de marque.',
    empty_services: 'Liste des services vide.', missing_tenant: 'Enseigne absente de la source.',
    fuel_link_changed: 'Pompe différente.', response_unavailable: 'Réponse non reçue.'
  };
  const labels = {missing:'Contrôle en retard', unknown:'Date inconnue', stale:'Données anciennes',
    error:'Échec de collecte', partial:'Collecte partielle'};
  const date = value => new Date(value).toLocaleString('fr-FR', {
    day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit', timeZone:'Europe/Paris'
  });
  const join = parts => parts.filter(Boolean).join(' · ');
  function node(tag, text, style) {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    if (style) element.className = style;
    return element;
  }
  function button(text, action) {
    const control = node('button', text, 'ghost');
    control.type = 'button';
    control.onclick = action;
    return control;
  }
  function changes(entry) {
    const lines = [];
    for (const field of ['tenants_add','tenants_remove','services_add','services_remove']) {
      const positive = field.endsWith('_add');
      for (const label of entry.after[field].filter(value => !entry.before[field].includes(value))) {
        lines.push((positive ? 'Ajout : ' : 'Retrait : ') + label);
      }
      for (const label of entry.before[field].filter(value => !entry.after[field].includes(value))) {
        lines.push((positive ? 'Ajout annulé : ' : 'Retrait annulé : ') + label);
      }
    }
    return join(lines) || 'Correction des enseignes ou services';
  }

  window.RouteStopHealth = function setup(getClient, openData, regions) {
    const dialog = node('dialog', '', 'fr-editor fr-health');
    dialog.setAttribute('aria-labelledby', 'fr-health-title');
    const header = node('header');
    const title = node('h2','Santé des aires');
    title.id = 'fr-health-title';
    const close = button('Fermer ✕', () => dialog.close());
    header.append(title,close);
    const notice = node('p');
    notice.setAttribute('role','status');
    const content = node('div');
    dialog.append(header,notice,content);
    document.body.append(dialog);
    let version = 0;
    let pending = null;
    let saving = false;
    let operatorCheck = null;
    dialog.oncancel = event => { if (saving) event.preventDefault(); };
    function reset() {
      version++;
      pending = null;
      operatorCheck = null;
      if (dialog.open) dialog.close();
      content.replaceChildren();
      notice.textContent = '';
    }
    async function read() {
      const {data,error} = await getClient().rpc('admin_fr_health_v1');
      if (error || ![data?.reviews,data?.issues,data?.history,data?.backups].every(Array.isArray)) throw Error();
      return data;
    }
    function row(name, info, action) {
      const box = node('div','','fr-health-row');
      const text = node('div');
      text.append(node('strong',name),node('small',info));
      box.append(text);
      if (action) box.append(action);
      return box;
    }
    function group(name, expanded) {
      const panel = node('details');
      panel.open = expanded;
      panel.append(node('summary',name));
      content.append(panel);
      return panel;
    }
    async function download(backup, control) {
      const ticket = version;
      control.disabled = true;
      try {
        const {data,error} = await getClient().rpc('admin_fr_backup_v1',{p_day:backup.day});
        if (ticket !== version || !dialog.open) return;
        if (error || data?.version !== 1 || data.areas?.length !== backup.count || data.updates?.length !== backup.count) throw Error();
        const link = node('a');
        link.download = 'RouteStop-France-' + backup.day + '.json';
        link.href = URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}));
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(link.href),30000);
      } catch {
        if (ticket === version) notice.textContent = 'Copie indisponible. Recharge la page.';
      } finally { control.disabled = false; }
    }
    async function undo(entry) {
      if (saving || !window.confirm('Annuler cette correction pour ' + join([entry.name,entry.road,entry.direction]) +
        ' ?\n' + changes(entry) + '\nSeuls les enseignes et services seront rétablis.')) return;
      const ticket = version;
      saving = close.disabled = true;
      content.inert = true;
      try {
        const {data,error} = await getClient().rpc('admin_fr_restore_v1',{p_change:entry.id});
        if (ticket !== version) return;
        notice.textContent = !error && data === true ? 'Correction annulée. Historique mis à jour.'
          : 'Restauration non confirmée. Vérifie la dernière correction.';
      } catch {
        if (ticket === version) notice.textContent = 'Réponse non reçue. Vérifie l’historique avant de réessayer.';
      } finally {
        saving = close.disabled = content.inert = false;
        if (ticket === version) {
          content.replaceChildren();
          pending = null;
          mount(document.getElementById('home-view'),true);
        }
      }
    }
    function show(data, failures, restored) {
      content.replaceChildren();
      if (!restored) notice.textContent = '';
      for (const issue of failures) {
        const source = issue.source === 'fuel_prices_gov' ? 'Prix du carburant' :
          issue.source === 'service_areas_operator' ? 'Exploitants' : regions[issue.region] || 'OpenStreetMap';
        content.append(row(source,join([labels[issue.kind] || 'À contrôler', issue.dataAsOf && 'Source du ' + date(issue.dataAsOf)])));
      }
      const technical = button('Voir les dates et les zones →', () => { dialog.close(); openData(); });
      content.append(technical);
      const backup = data.backups[0];
      if (!backup?.fresh) content.append(node('p','Sauvegarde manquante ou en retard.','fr-health-alert'));
      const reviews = group('À vérifier (' + data.reviews.length + ')', data.reviews.length>0 && !restored);
      if (!data.reviews.length) reviews.append(node('p','Aucun écart signalé par les dernières collectes disponibles.'));
      for (const item of data.reviews) {
        const detail = join([reasons[item.reason] || 'À contrôler.',item.detail,item.previousRoad && 'Fiche existante : ' + item.previousRoad,
          regions[item.region],item.syncedAt && 'Fiche du ' + date(item.syncedAt),item.excluded && 'Exclue des trajets']);
        const edit = item.syncedAt && !item.excluded && ['missing_tenant','empty_services','services_not_documented'].includes(item.reason)
          ? button('Voir les services', () => {
            dialog.close();
            document.getElementById('fr-open').click();
            const search = document.getElementById('fr-search');
            search.value = item.name;
            search.dispatchEvent(new Event('input'));
          }) : null;
        reviews.append(row(join([item.name,item.road,item.direction]),detail,edit));
      }
      const history = group('Historique des corrections',restored);
      history.append(node('p','Enseignes et services · 50 dernières corrections sur 90 jours.'));
      if (!data.history.length) history.append(node('p','Aucune correction depuis l’activation du suivi.'));
      for (const entry of data.history) {
        history.append(row(join([entry.name,entry.road,entry.direction]),join([date(entry.at),changes(entry)]),
          entry.current ? button('Restaurer', () => undo(entry)) : null));
      }
      const copies = group('Sauvegardes du catalogue',false);
      copies.append(node('p','Les sept dernières copies disponibles. Le téléchargement ne modifie aucune fiche.'));
      for (const copy of data.backups) {
        copies.append(row(date(copy.at),copy.count + ' accès',button('Télécharger',event => download(copy,event.currentTarget))));
      }
      if (!dialog.open) dialog.showModal();
      dialog.scrollTop = 0;
    }
    async function mount(home, restored = false) {
      const card = home?.querySelector('.dashboard-tile[data-go-view="data"]');
      if (!card || !getClient()) return;
      const ticket = version;
      try {
        pending ??= read();
        const data = await pending;
        if (ticket !== version || !card.isConnected) return;
        const failures = data.issues.filter(item => item.kind !== 'review');
        operatorCheck = data.issues.find(item => item.kind === 'review' && item.source === 'service_areas_operator');
        const backup = data.backups[0];
        const urgent = failures.length + (backup?.fresh ? 0 : 1);
        card.classList.toggle('has-pending',urgent>0);
        card.classList.toggle('attention',!urgent && data.reviews.length>0);
        card.querySelector('.tile-label').textContent = 'Santé des aires';
        card.querySelector('.tile-value').textContent = urgent ? urgent + (urgent>1 ? ' alertes' : ' alerte') :
          data.reviews.length ? data.reviews.length + ' à vérifier' : 'À jour';
        card.querySelector('.tile-detail').textContent = join([urgent && data.reviews.length ? data.reviews.length + ' écarts à vérifier' : '',
          backup?.fresh ? backup.count + ' accès sauvegardés le ' + date(backup.at) : 'Sauvegarde à contrôler']);
        card.querySelector('.tile-action').textContent = 'Contrôler et restaurer →';
        card.onclick = event => { event.stopPropagation(); show(data,failures,false); };
        if (restored) show(data,failures,true);
      } catch {
        if (ticket !== version) return;
        pending = null;
        if (restored) notice.textContent = 'Historique indisponible. Recharge le tableau de bord.';
        card.onclick = null;
        card.querySelector('.tile-label').textContent = 'Santé des aires';
        card.querySelector('.tile-value').textContent = 'À vérifier';
        card.querySelector('.tile-detail').textContent = 'Bilan indisponible. Voir les sources.';
        card.querySelector('.tile-action').textContent = 'Voir les dates et les zones →';
      }
    }
    function reviewOnly(run) {
      return run?.source === 'service_areas_operator' && run.status === 'partial' && !!run.finishedAt &&
        Date.parse(operatorCheck?.checkedAt) === Date.parse(run.finishedAt);
    }
    return {mount,reset,reviewOnly,invalidate() { pending = null; }};
  };
})();
