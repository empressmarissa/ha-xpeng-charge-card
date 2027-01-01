// Views render only formatted numbers and the controlled labels in our model.
function garagePanels(icon) {
  function metric(symbol, text, value) {
    return '<div class="metric"><span>' + icon(symbol) + text + '</span><b>' + value + '</b></div>';
  }

  function more(symbol, name, content) {
    return '<details><summary>' + icon(symbol) + name + icon('down') + '</summary>' + content + '</details>';
  }

  function vehicle(v) {
    const { level, range, target, remaining, tyres, doors, windows, cabin, updated } = v;
    const doorIcon = {Locked:'lock', Unlocked:'unlocked', Open:'attention', Jammed:'attention'}[doors] || 'access-unknown';
    const windowIcon = windows === 'Closed' ? 'windows' : windows === '—' ? 'access-unknown' : 'window-open';
    const info = remaining ? '<span>' + icon('clock') + remaining + ' left</span>' :
      (target != null && level != null && level >= target ? '<span>Target reached</span>' : '');
    const tyreData = '<table aria-label="Tyre pressure in bar"><thead><tr><th>Axle</th><th>Left</th><th>Right</th></tr></thead><tbody>' +
      ['Front','Rear'].map((axle, i) => '<tr><th>' + axle + '</th>' +
        tyres.slice(2*i, 2*i+2).map(p => '<td>' + (p == null ? '—' : p + ' bar') + '</td>').join('') +
        '</tr>').join('') + '</tbody></table>';
    return `
      <div class="vehicle-hero">
        <div><b>${level == null ? '—' : level + '<small>%</small>'}</b><span>${range == null ? 'Range unknown' : range + ' km'}</span></div>
        <img alt="Graphite grey XPENG P7+">
      </div>
      ${level != null ? `<div class="limit"><span style="width:${level}%"></span>${target != null ? '<i style="left:' + target + '%"></i>' : ''}</div>` : ''}
      <div class="line goal"><span>${target == null ? '' : icon('flag') + 'Target ' + target + '%'}</span>${info}</div>
      <div class="metrics">
        ${metric(doorIcon, 'Doors', doors)}
        ${metric(windowIcon, 'Windows', windows)}
        ${metric('temp', 'Cabin', cabin)}
      </div>
      ${tyres.some(p=>p!=null) ? more('wheel', 'Tyre pressures', tyreData) : ''}
      <div class="updated">${updated}</div>`;
  }

  function chargeButton(control, pending) {
    if (!control) return '';
    const action = pending ? '' : control.service;
    const label = pending ? (pending.target === 'on' ? 'Starting…' : 'Stopping…') : control.label || 'Unavailable';
    const glyph = action === 'turn_off' ? icon('stop') : action === 'turn_on' ? icon('bolt') : '';
    return `<button type="button" class="charge-now" data-service="${action || ''}" ${action ? '' : 'disabled'}>
      ${glyph}${label}</button>`;
  }

  function charger(c, pending, message) {
    const report = message || (!pending && c.control?.reason);
    const { label, symbol, power, energy, duration, current, limit, description, schedule, updated } = c;
    const phaseRows = current.map((amps, i) => `
      <div class="phase">
        <span>L${i + 1}</span><div>${limit && amps != null ? '<i style="width:' + Math.min(100, amps / limit * 100) + '%"></i>' : ''}</div>
        <b>${amps == null ? '—' : amps.toFixed(1) + ' A'}</b>
      </div>`).join('');
    return `
      <div class="power-hero">
        <div class="unit-art" aria-hidden="true"><i></i>${icon('bolt')}</div>
        <div><span class="state">${icon(symbol)}${label}</span>
          <b>${power == null ? '—' : power + '<small> kW</small>'}</b>
          ${chargeButton(c.control, pending)}
        </div>
      </div>
      ${report ? '<p class="charge-report" role="status">' + report + '</p>' : ''}
      ${description ? '<p class="charger-note">' + description + '</p>' : ''}
      ${energy != null || duration ? `
        <div class="metrics session-data">
          ${energy != null ? metric('bolt', 'Session energy', energy + ' kWh') : ''}
          ${duration ? metric('clock', 'Duration', duration) : ''}
        </div>` : ''}
      ${current.some(amps=>amps!=null) ? more('waves', 'Current by phase', '<div class="phases">' + phaseRows +
        (limit ? '<p>Current limit per phase <b>' + limit + ' A</b></p>' : '') + '</div>') : ''}
      ${schedule ? `<button class="schedule-link" aria-haspopup="dialog">
        ${icon('clock')}Charging schedule <b>${schedule}</b>${icon('next')}
      </button>` : ''}
      <div class="updated">${updated}</div>`;
  }
  return { vehicle, charger };
}
