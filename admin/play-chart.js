(() => {
  'use strict';
  function parseRows(text) {
    const rows = [];
    let line = [], token = '', quoted = false, closed = false;
    const raw = text.replace(/^\uFEFF/, '') + '\n';
    for (let index = 0; index < raw.length; index++) {
      const character = raw[index];
      if (quoted) {
        if (character !== '"') token += character;
        else if (raw[index + 1] === '"') { token += '"'; index++; }
        else { quoted = false; closed = true; }
      } else if (character === ',' || character === '\r' || character === '\n') {
        line.push(token);
        token = '';
        closed = false;
        if (character !== ',') {
          if (line.length > 1 || line[0]) rows.push(line);
          line = [];
          if (character === '\r' && raw[index + 1] === '\n') index++;
        }
      } else if (character === '"' && !token && !closed) quoted = true;
      else if (character === '"' || closed) throw Error('format');
      else token += character;
    }
    if (quoted || rows.length < 3 || rows.length > 401) throw Error('format');
    return rows;
  }

  function parseDay(raw) {
    const months = ['janv', 'févr', 'mars', 'avr', 'mai', 'juin', 'juil', 'août', 'sept', 'oct', 'nov', 'déc'];
    const date = raw.normalize('NFC').trim().match(/^(\d{1,2})\s+([a-zéû]+)\.?\s+(\d{4})$/iu);
    if (!date) throw Error('date');
    const month = months.indexOf(date[2].toLowerCase());
    const time = Date.UTC(Number(date[3]), month, Number(date[1]));
    if (month < 0 || new Date(time).getUTCMonth() !== month) throw Error('date');
    return new Date(time).toISOString().slice(0, 10);
  }

  function parse(text) {
    const [names, ...rows] = parseRows(text);
    const header = names.map(name => name.normalize('NFC').trim().replace(/\s+/g, ' ').replace(/[’]/g, "'"));
    const column = header.indexOf("Acquisition d'appareils (Nouveaux appareils, Cumul, Quotidiennes) : Tous les pays/régions");
    if (new Set(header).size !== header.length || column < 0 || header[0] !== 'Date') throw Error('metric');
    const points = rows.map(row => {
      if (row.length !== header.length || !/^\d+$/.test(row[column]) || !Number.isSafeInteger(Number(row[column]))) throw Error('count');
      return { day: parseDay(row[0]), total: Number(row[column]) };
    }).sort((left, right) => left.day.localeCompare(right.day));
    for (let index = 1; index < points.length; index++) {
      if (Date.parse(points[index].day) - Date.parse(points[index - 1].day) !== 86400000
        || points[index].total < points[index - 1].total) throw Error('series');
    }
    return points;
  }

  window.RouteStopChart = { parse };
})();
