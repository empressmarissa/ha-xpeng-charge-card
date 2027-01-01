// Home Assistant dashboard resource. Scheduling and cabin controls are optional.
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

// The Shelly charging switch authorizes the session. The power and status
// sensors still describe what the car is actually doing.
function chargeControl(hass, config) {
  const id = config.charging_switch;
  if (!id) return null;
  const sensor = 'sensor.'+config.charger+'_charger_state';
  const state = hass.states[sensor]?.state;
  const value = hass.states[id]?.state;
  const device = hass.entities?.[sensor]?.device_id;
  const target = hass.entities?.[id]?.device_id;
  if (device && target && device !== target) {
    return {reason:'The charging switch belongs to a different device.'};
  }
  if (!['charger_insert','charger_pause','charger_wait','charger_end','charger_charging'].includes(state)) {
    return {value, label:state === 'charger_free' ? 'Start charging' : 'Unavailable'};
  }
  if (!['on','off'].includes(value)) {
    return {reason:'Check the Shelly charging switch in Home Assistant.'};
  }
  // The switch and the state sensor may update in separate HA events.
  if (state === 'charger_charging' && value === 'off') {
    return {value, conflict:true, reason:'Shelly reports charging while its switch is off. Check the charger.'};
  }
  const service = value === 'on' ? 'turn_off' : 'turn_on';
  const label = value === 'on' ? 'Stop charging' : 'Start charging';
  if (hass.connected === false || typeof hass.callService !== 'function' ||
      (hass.services && !hass.services.switch?.[service])) {
    return {value, label, reason:'Charging controls are unavailable in Home Assistant.'};
  }
  return {value, label, service};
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
  // A closed door alone does not confirm that the car is locked.
  const doors = open === 'on' ? 'Open' : locked === 'jammed' ? 'Jammed' :
    locked === 'unlocked' ? 'Unlocked' : open !== 'off' ? '—' :
    locked === 'locked' ? 'Locked' : 'Closed';
  const windowState = ['closed','open','opening','closing'].includes(windows)
    ? windows[0].toUpperCase() + windows.slice(1) : '—';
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
  const description = mode === 'plugged' && available && enabled ? 'Charging scheduled for ' + time :
    (mode === 'paused' || (!energy && !elapsed) ? note : '');
  return {
    mode, time, enabled, available, scheduled,
    session: mode !== 'paused' && energy ? energy + ' kWh added' : note,
    vehicle: {
      level, range, target, tyres,
      remaining: chargingCar && minutes > 0 ? duration(minutes) : null,
      cabin: cabin == null ? '—' : Number(cabin.toFixed(1)) + ' °C',
      doors, windows: windowState,
      updated: updated('Vehicle update', timestamp, zone)
    },
    charger: {
      control: chargeControl(hass, config),
      label, symbol, power, energy, duration: elapsed, current, limit, description,
      schedule: available ? (enabled ? time : 'Off') : null,
      updated: offline ? 'Shelly is offline' : updated('Power update', ev('power')?.last_updated, zone)
    }
  };
}

/* SKY */
/* CLIMATE */

class XpengChargeCard extends HTMLElement {
  constructor() {
    super();
    const root = this.attachShadow({mode:'open'});
    root.innerHTML = CARD;
    const find = this.find = selector => root.querySelector(selector);
    this.shell = find('.shell');
    this.cabin = new CabinControls(find);
    this.updateSky = skyRenderer(find('.scene'));
    this.details = find('#details');
    this.editor = find('#timing').closest('dialog');
    this.form = find('#timing');
    this.toggle = find('.tap input');
    this.media = window.matchMedia('(prefers-color-scheme: dark)');
    this.syncTheme = () => {
      const explicit = this.ha?.themes?.darkMode;
      const mode = (explicit ?? this.media.matches) ? 'dark' : 'light';
      if (mode !== this.shell.dataset.mode) this.shell.dataset.mode = mode;
      if (this.ha && this.config) {
        const {states} = this.ha;
        const weather = this.config.weather;
        this.updateSky(states['sun.sun'], weather && states[weather]?.state, mode === 'dark');
      }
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
      const button = event.target.closest('.charge-now');
      if (button && !button.disabled) this.changeCharging(button.dataset.service);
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
    this.clearCharge();
    this.cabin.dialog.close();
    this.details.close();
    this.editor.close();
  }
  setConfig(config) {
    const {vehicle='xpeng', charger='shelly_ev', start_time, schedule} = config;
    if (![vehicle,charger].every(p => /^[a-z0-9_]+$/.test(p)))
      throw new Error('Use entity prefixes without the domain.');
    if ((start_time || schedule) && (!/^input_datetime\.[a-z0-9_]+$/.test(start_time) ||
        !/^automation\.[a-z0-9_]+$/.test(schedule)))
      throw new Error('Set both start_time and schedule or omit both.');
    const {weather = 'weather.forecast_home'} = config;
    if (weather !== false && (typeof weather !== 'string' || !/^weather\.[a-z0-9_]+$/.test(weather)))
      throw new Error('Use a weather entity ID or set weather to false.');
    // Preserve display-only configurations. Scheduled cards already control
    // this charger and can use the integration's standard switch name.
    const manual = config.charging_switch ?? !!schedule;
    if (typeof manual !== 'boolean' && (typeof manual !== 'string' || !/^switch\.[a-z0-9_]+$/.test(manual)))
      throw new Error('Use a charging switch entity ID or set charging_switch to true or false.');
    const charging_switch = manual === true ? 'switch.'+charger+'_charging' : manual;
    this.clearCharge();
    this.config = {vehicle, charger, charging_switch, start_time, schedule, weather, climate:config.climate === true};
    this.syncTheme();
    this.cabin.configure(this.config);
    this.editor.close();
    this.details.close();
    this.signature = '';
    this.render();
  }
  getCardSize() { return this.config?.climate ? 7 : 6; }
  set hass(hass) {
    this.ha = hass;
    this.syncTheme();
    this.render();
  }
  render(force = false) {
    if (!this.config || !this.ha) return;
    this.cabin.render(this.ha);
    const m = getModel(this.ha,this.config);
    const control = m.charger.control;
    if (this.pendingCharge?.sent && control?.value === this.pendingCharge.target && !control.conflict) this.clearCharge();
    if (this.chargeMessage && control?.value !== this.model?.charger.control?.value) this.chargeMessage = '';
    const signature = JSON.stringify(m);
    if (!force && signature === this.signature) return;
    this.signature = signature;
    this.model = m;
    const { level, range, doors, windows } = m.vehicle;
    const { power, label, symbol, energy } = m.charger;
    const find = this.find;
    const doorLabel = {Open:'Door open', Closed:'Lock unknown', Jammed:'Lock jammed', '—':'Doors unknown'}[doors] || doors;
    const windowLabel = windows === 'Open' ? 'Window open' :
      windows === '—' ? 'Windows unknown' : 'Windows ' + windows.toLowerCase();
    const doorStatus = find('.door-status');
    const windowStatus = find('.window-status');
    doorStatus.textContent = doorLabel;
    doorStatus.classList.toggle('warning',['Open','Unlocked','Jammed'].includes(doors));
    windowStatus.textContent = windowLabel;
    windowStatus.classList.toggle('warning',windows !== 'Closed' && windows !== '—');
    const status = doorLabel + ' · ' + windowLabel;
    const vehicleButton = find('.art-targets [data-panel=xpeng]');
    vehicleButton.title = status;
    vehicleButton.setAttribute('aria-label','View XPENG vehicle details. ' + status);
    find('.access-summary').setAttribute('aria-label',status + '. View XPENG vehicle details');
    this.shell.dataset.state = m.mode;
    this.shell.dataset.scheduled = String(m.enabled && m.available);
    this.shell.toggleAttribute('data-missing',level == null);
    this.shell.style.setProperty('--level',(level ?? 0)+'%');
    find('.soc').innerHTML = level == null ? '—' : level+'<small>%</small>';
    find('.range').textContent = range == null ? '—' : range+' km';
    find('.meter').setAttribute('aria-label',level == null ? 'Battery unknown' : 'Battery '+level+'%');
    find('.power').innerHTML = power == null ? '—' : power+'<small> kW</small>';
    find('.badge').innerHTML = icon(symbol)+label;
    find('.energy').hidden = !m.scheduled || energy == null;
    find('.energy').textContent = energy == null ? '' : energy + ' kWh';
    find('.session').hidden = !!m.scheduled;
    find('.session').textContent = m.session;
    find('.schedule').hidden = !m.scheduled;
    find('.label').textContent = !m.available ? 'Timer unavailable' : (m.enabled ? 'Charge at' : 'Timer off');
    find('.stamp').hidden = !m.available;
    find('.time').textContent = m.time || '—';
    find('.edit').setAttribute('aria-label',m.available
      ? 'Edit charging schedule, ' + m.time + (m.enabled ? ', enabled' : ', off')
      : 'Charging schedule unavailable');
    this.toggle.checked = m.available && m.enabled;
    this.toggle.disabled = this.busy || !m.available;
    find('.edit').disabled = this.busy || !m.available;
    if (this.details.open) this.renderDetail();
  }
  clearCharge(message = '') {
    clearTimeout(this.pendingCharge?.timer);
    this.pendingCharge = null;
    this.chargeMessage = message;
  }

  async changeCharging(service) {
    if (!this.details.open || this.panel !== 'shelly' || this.editor.open || this.pendingCharge ||
        !service || service !== chargeControl(this.ha, this.config)?.service) return;
    const id = this.config.charging_switch;
    const pending = this.pendingCharge = {target:service === 'turn_on' ? 'on' : 'off'};
    this.chargeMessage = '';
    this.renderDetail();
    const failed = () => {
      if (this.pendingCharge !== pending) return;
      this.clearCharge('Command unconfirmed. Check the Shelly charging switch in Home Assistant.');
      if (this.details.open) this.renderDetail();
    };
    pending.timer = setTimeout(failed, 12000);
    try {
      await this.ha.callService('switch', service, {entity_id:id});
      // A successful call can precede the switch update. Give a second tap
      // time to land on the disabled button before offering the reverse action.
      setTimeout(() => {
        if (this.pendingCharge !== pending) return;
        pending.sent = true;
        this.render(true);
      }, 600);
    } catch {
      failed();
    }
  }

  renderDetail() {
    const vehicle = this.panel === 'xpeng';
    const html = vehicle ? views.vehicle(this.model.vehicle) : views.charger(this.model.charger, this.pendingCharge, this.chargeMessage);
    if (html === this.panelHTML) return;
    this.panelHTML = html;
    const body = this.find('#detail-body');
    const expanded = this.visiblePanel === this.panel && !!body.querySelector('details[open]');
    this.visiblePanel = this.panel;
    const selected = this.shadowRoot.activeElement;
    const focus = selected?.closest('summary,.schedule-link,.charge-now');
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
      body.querySelector(focus.matches('summary') ? 'summary' :
        focus.matches('.charge-now') ? '.charge-now' : '.schedule-link')?.focus({preventScroll:true});
  }
  editTime() {
    if (this.busy || !this.model.available) return;
    this.beforeEdit = this.model;
    const f = this.form.elements;
    [f.hour.value, f.minute.value] = this.model.time.split(':');
    f.enabled.checked = this.model.enabled;
    this.find('.note').classList.remove('error');
    this.find('.note').textContent = 'Charging starts at this time in Home Assistant. Turning the schedule off leaves a running charge alone.';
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
    type:'xpeng-charge-card', name:'XPENG Garage', description:'P7+ and Shelly charger with scheduled charging'
  });
}
})();
