(() => {
  const tones = {urgent:'Prioritaires', review:'À vérifier', clear:'Sans alerte', done:'Décisions'};
  const choices = {open:'À examiner', fix:'À corriger', later:'Plus tard', correct:'Vérifiée'};
  const groups = {brand:'Enseigne', age:'Ancienneté', duplicate:'Doublon', price:'Prix', remote:'Prix',
    'price-road':'Prix', multiple:'Prix', shared:'Prix', link:'Prix', side:'Sens', lane:'Sens', reverse:'Sens', direction:'Sens'};
  const date = value => new Date(value).toLocaleDateString('fr-FR',{day:'numeric',month:'short',timeZone:'Europe/Paris'});
  const escape = value => String(value ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;')
    .replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#039;');
  const fold = value => String(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  const valid = report => report?.checked_at && Array.isArray(report.directory) && report.directory.length &&
    Array.isArray(report.findings) && report.decisions instanceof Map;

  async function load(client, previous) {
    const source = () => client.from('admin_catalog_audit');
    const {data: stamp, error} = await source().select('checked_at,attempted_at,delivery').single();
    if (error || !stamp?.checked_at) return null;
    let report = previous;
    if (report?.checked_at !== stamp.checked_at) {
      const result = await source().select('checked_at,attempted_at,delivery,coverage,directory,findings').single();
      if (result.error || !result.data?.checked_at) return null;
      report = result.data;
    } else report = {...report,...stamp};
    const decisions = new Map();
    for (let offset=0;offset<report.findings.length;offset+=50) {
      const tokens = report.findings.slice(offset,offset+50).map(item=>item.token);
      const result = await client.from('admin_catalog_reviews').select('token,decision,decided_at').in('token',tokens);
      if (result.error) return null;
      for (const row of result.data) decisions.set(row.token,row);
    }
    return {...report,decisions};
  }

  function buckets(report) {
    const byId = new Map(report.findings.map(item=>[item.id,item]));
    const sets = {urgent:[],review:[],clear:[],done:[]};
    for (const area of report.directory) {
      const finding = byId.get(area.id);
      const saved = finding && report.decisions.get(finding.token);
      const key = !finding ? 'clear' : saved && saved.decision !== 'open' ? 'done' : finding.urgent ? 'urgent' : 'review';
      sets[key].push({area,finding,saved});
    }
    sets.done.sort((first,second)=>Date.parse(second.saved.decided_at)-Date.parse(first.saved.decided_at));
    return sets;
  }

  function status(report) {
    const elapsed = Date.now()-Date.parse(report.checked_at);
    if (Date.parse(report.attempted_at)>Date.parse(report.checked_at) || elapsed>8*86400000)
      return 'Contrôle en retard · relevé du '+date(report.checked_at);
    if (report.delivery==='quota') return 'Alerte non envoyée · quota protégé';
    if (report.delivery==='queued') return 'Envoi de l’alerte à confirmer';
    return 'Contrôle du '+date(report.checked_at);
  }

  function widget(report, pending) {
    const available = valid(report);
    const sets = available && buckets(report);
    const total = available ? report.directory.length : 0;
    const link = (tab,content,style,extra='') => `<button class="${style}" type="button" data-go-view="areas" data-audit-tab="${tab}" aria-haspopup="dialog" ${extra}>${content}</button>`;
    let end = 0;
    const arcs = available && Object.keys(tones).map(key=>{
      const start=end;
      end+=100*sets[key].length/total;
      return 'var(--qa-'+key+') '+start+'% '+end+'%';
    }).join(',');
    return `<article class="dashboard-tile qa-widget">
      <div class="tile-top"><span class="tile-icon" aria-hidden="true"><svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M12 2 3 6v5q0 7 9 11 9-4 9-11V6Z"/><path d="m8 12 3 3 5-6"/></svg></span>
        <div><div class="tile-label">Qualité des aires</div><small>${available?status(report):'Contrôle indisponible'}</small></div></div>
      ${available?`<div class="qa-graph">${link(sets.urgent.length?'urgent':'review',`<span><b>${total}</b>fiches</span>`,'qa-ring','aria-label="Ouvrir le contrôle des '+total+' fiches" style="background:conic-gradient('+arcs+')"')}
        <div>${Object.entries(tones).map(([key,title])=>link(key,'<i></i>'+title+'<strong>'+sets[key].length+'</strong>','qa-count '+key)).join('')}</div>
      </div>`:'<p class="hint">Les dossiers d’accès restent disponibles.</p>'}
      ${link('access','Dossiers d’accès · '+(pending??'—')+' en attente <span aria-hidden="true">→</span>','tile-action qa-legacy')}
    </article>`;
  }

  function mapLink(area) {
    if (!Number.isFinite(area.lat) || !Number.isFinite(area.lon)) return '';
    return `<a href="https://www.openstreetmap.org/?mlat=${area.lat}&amp;mlon=${area.lon}#map=17/${area.lat}/${area.lon}" target="_blank" rel="noopener noreferrer">Carte ↗</a>`;
  }

  function card({area,finding,saved}) {
    const road = area.road || 'GPS';
    const direction = /^\d+$/.test(area.direction) ? '' : area.direction;
    const description = [area.brand,direction,(!area.road || area.name==='Aire de service') &&
      [area.lat,area.lon].map(number=>Number(number).toFixed(4)).join(', ')].filter(Boolean).join(' · ');
    const title = `<div class="qa-site"><span class="area-road">${escape(road)}</span><div><h3>${escape(area.name)}</h3>
      <small>${escape(description)}</small></div>${mapLink(area)}</div>`;
    if (!finding) return '<article class="qa-card">'+title+'</article>';
    const decided = saved && saved.decision!=='open';
    return `<article class="qa-card${finding.urgent && !decided?' qa-high':''}" data-token="${escape(finding.token)}">
      ${title}
      ${finding.checks.map(check=>`<div class="qa-check"><strong>${escape(check.title)}</strong> · ${escape(check.detail)}
        ${/^\d{7,10}$/.test(check.station)?`<a href="https://www.prix-carburants.gouv.fr/station/${check.station}" target="_blank" rel="noopener noreferrer">Station ↗</a>`:''}
        <p>${escape(check.action)}</p></div>`).join('')}
      <footer>${decided?`<strong>${choices[saved.decision]} · ${date(saved.decided_at)}</strong><button class="ghost" data-decision="open">Réexaminer</button>`:
        '<button class="qa-fix" data-decision="fix">À corriger</button><button class="ghost" data-decision="later">Plus tard</button><button data-decision="correct">C’est correct</button>'}</footer>
    </article>`;
  }

  function mount(container, report, tab, pending, access, save) {
    const available = valid(report);
    const sets = available ? buckets(report) : {};
    let active = available ? tab || (sets.urgent.length?'urgent':'review') : 'access';
    let limit = 8;
    container.innerHTML = `<section class="qa-panel">
      <div class="qa-tabs"></div>
      <div class="qa-access"></div>
      <div class="qa-auto">
        <details class="qa-info"><summary></summary><p></p></details>
        <div class="qa-filters"><input type="search" aria-label="Rechercher une aire" placeholder="Rechercher…">
          <select aria-label="Filtrer les résultats"></select></div>
        <div class="qa-message" role="status"></div>
        <div class="qa-results"></div>
      </div></section>`;
    const panel = container.querySelector('.qa-panel');
    const find = name => panel.querySelector(name);
    const search = find('input'), filter = find('select'), message = find('.qa-message');
    let busy = false;
    function list() {
      const words = fold(search.value).trim().split(/\s+/);
      const rows = sets[active].filter(({area,finding,saved})=>{
        if (filter.value && !(active==='done'?saved.decision===filter.value:
          finding?.checks.some(check=>(groups[check.code]||'Accès GPS')===filter.value))) return false;
        const text = fold([area.name,area.road,area.brand,area.direction,area.id,area.ids].join(' '));
        return words.every(word=>text.includes(word));
      });
      const empty = !sets[active].length && active==='urgent'?'Aucune alerte prioritaire sur ce relevé.':'Aucune fiche pour cette sélection.';
      find('.qa-results').innerHTML = rows.length?rows.slice(0,limit).map(card).join('')+
        (rows.length>limit?`<button class="ghost" data-more>Voir plus · ${rows.length-limit} restantes</button>`:''):'<p class="empty">'+empty+'</p>';
    }
    function render(reset=true) {
      if (available) Object.assign(sets,buckets(report));
      find('.qa-tabs').innerHTML = Object.entries({...(available?tones:{}),access:'Accès'}).map(([key,title])=>
        `<button data-tab="${key}" aria-pressed="${active===key}">${title} <b>${key==='access'?pending()??'—':sets[key].length}</b></button>`).join('');
      find('.qa-auto').hidden = active==='access';
      find('.qa-access').hidden = active!=='access';
      if (active==='access') {
        if (!available) find('.qa-tabs').insertAdjacentHTML('beforeend','<small>Contrôle automatique indisponible.</small>');
        access(find('.qa-access'));
        return;
      }
      const info = report.coverage;
      find('summary').textContent = status(report)+' · '+report.directory.length+' fiches · Voir la méthode';
      find('.qa-info p').textContent = 'Chaque dimanche : '+info.mapped+' fiches proches d’un tracé disponible, '+info.compared+
        ' enseignes comparées. © OpenStreetMap / Geofabrik au '+date(info.osmDate)+
        '. Sans alerte ne signifie pas accès garanti. Tes décisions ne changent ni les prix ni l’application.';
      const previousFilter = reset?'':filter.value;
      const options = active==='done'?['fix','later','correct']:active==='clear'?[]:
        [...new Set(sets[active].flatMap(row=>row.finding.checks.map(check=>groups[check.code]||'Accès GPS')))].sort();
      filter.innerHTML = '<option value="">Tous les motifs</option>'+options.map(key=>`<option value="${key}">${choices[key]||key}</option>`).join('');
      filter.hidden = !options.length;
      if (options.includes(previousFilter)) filter.value=previousFilter;
      if (reset) { limit=8; search.value=''; message.textContent=''; }
      list();
    }
    search.oninput=filter.onchange=()=>{limit=8; list();};
    panel.onclick=async event=>{
      const button = event.target.closest('button');
      if (!button || busy || button.closest('.qa-access')) return;
      if (button.dataset.tab) {active=button.dataset.tab; render(); return;}
      if (button.hasAttribute('data-more')) {limit+=8; list(); return;}
      const decision = button.dataset.decision;
      if (!decision) return;
      const token = button.closest('[data-token]').dataset.token;
      const issue = report.findings.find(record=>record.token===token);
      const item = report.directory.find(area=>area.id===issue?.id);
      busy=true;
      panel.setAttribute('aria-busy','true');
      button.disabled=true;
      try {
        const saved = await save(token,decision);
        render(false);
        message.textContent = item.name+' · '+choices[saved.decision]+'. ';
        if (saved.decision!=='open') message.innerHTML+='<span data-token="'+escape(token)+'"><button class="ghost" data-decision="open">Annuler</button></span>';
      } catch {
        message.textContent='Décision non enregistrée. Actualise le contrôle avant de réessayer.';
      } finally {
        busy=false;
        panel.removeAttribute('aria-busy');
        button.disabled=false;
      }
    };
    render();
  }

  window.RouteStopQuality = {widget,mount,load,buckets};
})();
