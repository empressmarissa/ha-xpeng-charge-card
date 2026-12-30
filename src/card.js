// Home Assistant dashboard resource. Only schedule controls can call services.
(() => {
'use strict';
const CARD = /* CARD */;
const STUDIO = /* STUDIO */;
/* PANELS */
const icon = name => '<svg aria-hidden="true"><use href="#'+name+'"/></svg>';
const views = garagePanels(icon);
const stateLabels = {
  charger_free: ['unplugged', 'Unplugged', 'unplug', 'Cable disconnected'],
  charger_insert: ['plugged', 'Plugged in', 'plug', 'Connected to the car'],
  charger_charging: ['charging', 'Charging', 'bolt', 'Charging'],
  charger_end: ['complete', 'Complete', 'done', 'Session complete'],
  charger_wait: ['paused', 'Waiting', 'clock', 'Paused by the car'],
  charger_pause: ['paused', 'Paused', 'clock', 'Paused by Shelly'],
  charger_fault: ['fault', 'Fault', 'offline', 'Charging error'],
  charger_free_fault: ['fault', 'Fault', 'offline', 'Plug release failed'],
  unavailable: ['offline', 'Offline', 'offline', 'Charger unavailable']
};
const missing = value => value == null || ['', 'unknown','unavailable'].includes(value);
const clampPercent = value => value != null && value >= 0 && value <= 100 ? Math.round(value) : null;

function numeric(entity, unit) {
  if (missing(entity?.state)) return null;
  let n = Number(entity.state);
  if (!Number.isFinite(n)) return null;
  const from = entity.attributes?.unit_of_measurement;
  if (from && from !== unit) {
    const convert = {
      'W:kW': v => v/1000, 'Wh:kWh': v => v/1000, 's:min': v => v/60, 'h:min': v => v*60,
      'kPa:bar': v => v/100, 'Pa:bar': v => v/100000, 'psi:bar': v => v/14.50377,
      'hPa:bar': v => v/1000, 'mbar:bar': v => v/1000,
      '°F:°C': v => (v-32)*5/9, 'mi:km': v => v*1.609344
    }[from + ':' + unit];
    if (!convert) return null;
    n = convert(n);
  }
  return n < 0 && unit !== '°C' ? null : n;
}

function duration(minutes) {
  if (minutes == null) return null;
  const m = Math.round(minutes);
  return m >= 60 ? Math.floor(m/60) + ' h' + (m%60 ? ' ' + m%60 + ' min' : '') : m + ' min';
}
let lastZone, dateFormat;
function updated(prefix, value, zone) {
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return prefix + ' · Update time unknown';
  if (!dateFormat || zone !== lastZone) {
    dateFormat = new Intl.DateTimeFormat('en-GB', {
      day:'numeric', month:'short', hour:'2-digit', minute:'2-digit', timeZone:zone
    });
    lastZone = zone;
  }
  return prefix + ' · ' + dateFormat.format(ms);
}
function getModel(hass, config) {
  const entities = hass.states;
  const car = (field, domain='sensor') => entities[domain+'.'+config.vehicle+'_'+field];
  const ev = (field, domain='sensor') => entities[domain+'.'+config.charger+'_'+field];
  const zone = hass.config?.time_zone;
  const chargerState = ev('charger_state')?.state;
  const [mode, label, symbol, note] = Object.hasOwn(stateLabels, chargerState)
    ? stateLabels[chargerState] : ['unknown','Unknown','offline','State unavailable'];
  const hasSession = ['charging','complete','paused'].includes(mode);
  const offline = mode === 'offline';
  const power = offline ? null : numeric(ev('power'),'kW')?.toFixed(1);
  const energy = hasSession ? numeric(ev('session_energy'),'kWh')?.toFixed(1) : null;
  const elapsed = hasSession ? duration(numeric(ev('session_duration'),'min')) : null;
  const current = offline ? [] : ['a','b','c'].map(phase => numeric(ev('phase_'+phase+'_current'),'A'));
  const limit = numeric(ev('current_limit','number'),'A');
  const level = clampPercent(numeric(car('battery'),'%'));
  const target = clampPercent(numeric(car('charge_limit','number'),'%'));
  const range = numeric(car('range'),'km')?.toFixed(0);
  const minutes = numeric(car('charge_time_remaining'),'min');
  const chargingCar = car('plugged_in','binary_sensor')?.state !== 'off' && mode === 'charging';
  const open = car('doors','binary_sensor')?.state;
  const locked = car('door_lock','lock')?.state;
  const windows = car('windows','cover')?.state;
  const cabin = numeric(car('cabin_temperature'),'°C');
  const tyres = ['front_left','front_right','rear_left','rear_right'].map(side => {
    const bar = numeric(car('tyre_pressure_'+side),'bar');
    return bar > 0 ? Number(bar.toFixed(2)) : null;
  });
  const timestamp = car('last_data_update')?.state;
  const rawTime = entities[config.start_time];
  const validTime = rawTime?.attributes?.has_date !== true && rawTime?.attributes?.has_time !== false
    && /^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(rawTime?.state);
  const toggle = entities[config.schedule]?.state;
  const enabled = toggle === 'on';
  const time = validTime ? rawTime.state.slice(0,5) : null;
  const available = !!time && ['on','off'].includes(toggle);
  const scheduled = config.start_time && config.schedule;
  const description = mode === 'plugged' && available && enabled ? 'Scheduled start at ' + time :
    (mode === 'paused' || (!energy && !elapsed) ? note : '');
  return {
    mode, time, enabled, available, scheduled,
    session: mode !== 'paused' && energy ? energy + ' kWh added' : note,
    vehicle: {
      level, range, target, tyres,
      remaining: chargingCar && minutes > 0 ? duration(minutes) : null,
      cabin: cabin == null ? '—' : Number(cabin.toFixed(1)) + ' °C',
      doors: open === 'on' ? 'Open' : locked === 'unlocked' ? 'Unlocked' :
        (open === 'off' && locked === 'locked' ? 'Locked' : open === 'off' ? 'Closed' : '—'),
      windows: windows === 'closed' ? 'Closed' : windows === 'open' ? 'Open' : '—',
      updated: updated('Vehicle update', timestamp, zone)
    },
    charger: {
      label, symbol, power, energy, duration: elapsed, current, limit, description,
      schedule: available ? (enabled ? time : 'Off') : null,
      updated: offline ? 'Shelly is offline' : updated('Power update', ev('power')?.last_updated, zone)
    }
  };
}

class XpengChargeCard extends HTMLElement {
  constructor() {
    super();
    const root = this.attachShadow({mode:'open'});
    root.innerHTML = CARD;
    const find = this.find = selector => root.querySelector(selector);
    this.shell = find('.shell');
    this.details = find('#details');
    this.editor = find('#timing').closest('dialog');
    this.form = find('#timing');
    this.toggle = find('.tap input');
    this.media = window.matchMedia('(prefers-color-scheme: dark)');
    this.syncTheme = () => {
      const explicit = this.ha?.themes?.darkMode;
      const mode = (explicit ?? this.media.matches) ? 'dark' : 'light';
      if (mode !== this.shell.dataset.mode) this.shell.dataset.mode = mode;
    };
    for (const btn of root.querySelectorAll('[data-panel]')) {
      btn.onclick = () => {
        this.panel = btn.dataset.panel;
        this.visiblePanel = null;
        this.panelHTML = '';
        this.renderDetail();
        this.details.showModal();
        this.details.scrollTop = 0;
      };
    }
    for (const modal of [this.details, this.editor]) {
      modal.querySelector('.dismiss').onclick = () => modal.close();
      modal.onclick = e => { if (!this.busy && e.target === modal) modal.close(); };
    }
    find('#detail-body').onclick = event => {
      if (event.target.closest('.schedule-link')) this.editTime();
    };
    find('.edit').onclick = () => this.editTime();
    find('.cancel').onclick = () => this.editor.close();
    for (const [select,count] of [[this.form.elements.hour,24],[this.form.elements.minute,60]]) {
      for (let i=0; i<count; i++) {
        const n = String(i).padStart(2,'0');
        select.add(new Option(n,n));
      }
    }
    this.form.onsubmit = event => {
      event.preventDefault();
      const f = this.form.elements;
      this.save(f.hour.value+':'+f.minute.value, f.enabled.checked, this.beforeEdit);
    };
    this.toggle.onchange = () => {
      const requested = this.toggle.checked;
      this.toggle.checked = this.model.enabled;
      this.save(this.model.time, requested, this.model);
    };
  }
  connectedCallback() {
    this.syncTheme();
    this.media.addEventListener('change',this.syncTheme);
  }
  disconnectedCallback() {
    this.media.removeEventListener('change',this.syncTheme);
    this.details.close();
    this.editor.close();
  }
  setConfig(config) {
    const {vehicle='xpeng', charger='shelly_ev', start_time, schedule} = config;
    if (![vehicle,charger].every(p => /^[a-z0-9_]+$/.test(p)))
      throw new Error('Use entity prefixes without the domain.');
    if ((start_time || schedule) && (!/^input_datetime\.[a-z0-9_]+$/.test(start_time) ||
        !/^automation\.[a-z0-9_]+$/.test(schedule)))
      throw new Error('Set both start_time and schedule or omit both for display only.');
    this.config = {vehicle, charger, start_time, schedule};
    this.editor.close();
    this.details.close();
    this.signature = '';
    this.render();
  }
  getCardSize() { return 6; }
  set hass(hass) {
    this.ha = hass;
    this.syncTheme();
    this.render();
  }
  render(force = false) {
    if (!this.config || !this.ha) return;
    const m = getModel(this.ha,this.config);
    const signature = JSON.stringify(m);
    if (!force && signature === this.signature) return;
    this.signature = signature;
    this.model = m;
    const { level, range } = m.vehicle;
    const { power, label, symbol } = m.charger;
    const find = this.find;
    this.shell.dataset.state = m.mode;
    this.shell.dataset.scheduled = String(m.enabled && m.available);
    this.shell.toggleAttribute('data-missing',level == null);
    this.shell.style.setProperty('--level',(level ?? 0)+'%');
    find('.soc').innerHTML = level == null ? '—' : level+'<small>%</small>';
    find('.range').textContent = range == null ? '—' : range+' km';
    find('.meter').setAttribute('aria-label',level == null ? 'Battery unknown' : 'Battery '+level+'%');
    find('.power').innerHTML = power == null ? '—' : power+'<small> kW</small>';
    find('.badge').innerHTML = icon(symbol)+label;
    find('.session').textContent = m.session;
    find('.schedule').hidden = !m.scheduled;
    find('.label').textContent = !m.available ? 'Schedule unavailable' : (m.enabled ? 'Scheduled start' : 'Schedule off');
    find('.time').textContent = m.time || '—';
    this.toggle.checked = m.available && m.enabled;
    this.toggle.disabled = this.busy || !m.available;
    find('.edit').disabled = this.busy || !m.available;
    if (this.details.open) this.renderDetail();
  }
  renderDetail() {
    const vehicle = this.panel === 'xpeng';
    const html = vehicle ? views.vehicle(this.model.vehicle) : views.charger(this.model.charger);
    if (html === this.panelHTML) return;
    this.panelHTML = html;
    const body = this.find('#detail-body');
    const expanded = this.visiblePanel === this.panel && !!body.querySelector('details[open]');
    this.visiblePanel = this.panel;
    const selected = this.shadowRoot.activeElement;
    const focus = selected?.closest('summary,.schedule-link');
    this.find('#detail-heading').innerHTML = vehicle ? icon('xpeng')+'XPENG P7+' : icon('cable')+'Shelly charger';
    const image = body.querySelector('img') || new Image();
    // Never initiate an external image request, even during a reading update.
    body.innerHTML = html;
    if (vehicle) {
      if (!image.hasAttribute('src')) image.src = STUDIO;
      image.alt = 'Graphite grey XPENG P7+';
      body.querySelector('img').replaceWith(image);
    }
    if (expanded && body.querySelector('details')) body.querySelector('details').open = true;
    if (focus && !this.editor.open)
      body.querySelector(focus.matches('summary') ? 'summary' : '.schedule-link')?.focus({preventScroll:true});
  }
  editTime() {
    if (this.busy || !this.model.available) return;
    this.beforeEdit = this.model;
    const f = this.form.elements;
    [f.hour.value, f.minute.value] = this.model.time.split(':');
    f.enabled.checked = this.model.enabled;
    this.find('.note').classList.remove('error');
    this.find('.note').textContent = 'Uses Home Assistant time. The switch controls the scheduled start only.';
    this.editor.showModal();
    f.hour.focus();
  }

  async save(time, enabled, original) {
    if (this.busy || !original) return;
    if (!this.model.available) {
      this.find('.note').textContent = 'The schedule is unavailable. Reopen when it reconnects.';
      return;
    }
    const config = this.config;
    const report = this.find('.report');
    const note = this.find('.note');
    const fields = this.form.querySelectorAll('input,button,select');
    report.hidden = true;
    this.busy = true;
    for (const field of fields) field.disabled = true;
    this.editor.oncancel = e => e.preventDefault();
    this.render(true);
    let steps = 0;
    try {
      if (original.time !== this.model.time || original.enabled !== this.model.enabled) {
        throw new Error('Schedule changed. Close and reopen to review it.');
      }
      const setEnabled = async on => {
        await this.ha.callService('automation', on ? 'turn_on' : 'turn_off',
          {entity_id:config.schedule, ...(!on ? {stop_actions:false} : {})});
        steps++;
      };
      // Stop future triggers before changing a disabled schedule. When enabling,
      // write the requested time before allowing the automation to run.
      if (!enabled && original.enabled) await setEnabled(false);
      if (original.time !== time && config === this.config) {
        await this.ha.callService('input_datetime','set_datetime',
          {entity_id:config.start_time, time:time+':00'});
        steps++;
      }
      if (enabled && !original.enabled && config === this.config) await setEnabled(true);
      this.editor.close();
    } catch (error) {
      const message = steps ? 'Only part of the schedule was saved. Check both settings in Home Assistant.' :
        (error?.message === 'Schedule changed. Close and reopen to review it.' ? error.message :
          'Could not save. Check the schedule and permissions in Home Assistant.');
      report.textContent = message;
      report.hidden = false;
      note.classList.add('error');
      note.textContent = message;
    } finally {
      this.busy = false;
      this.editor.oncancel = null;
      for (const field of fields) field.disabled = false;
      this.render(true);
    }
  }
}

if (!customElements.get('xpeng-charge-card')) {
  customElements.define('xpeng-charge-card',XpengChargeCard);
  (window.customCards ||= []).push({
    type:'xpeng-charge-card', name:'XPENG Garage', description:'P7+ and Shelly charging with scheduled start'
  });
}
})();
