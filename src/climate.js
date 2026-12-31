// Prefer a working dedicated switch. Compact Xpengtk exposes front defrost
// through the car's climate presets and may omit both legacy entities.
function frontDefrost(hass, vehicle, climateId, targetId) {
  const switchId = 'switch.'+vehicle+'_front_defrost';
  const sw = hass.states[switchId];
  if (['on','off'].includes(sw?.state)) {
    const active = sw.state === 'on';
    return {active, command:['switch',active ? 'turn_off' : 'turn_on',{entity_id:switchId}]};
  }

  const climate = hass.states[climateId];
  const modes = climate?.attributes?.preset_modes;
  const preset = climate?.attributes?.preset_mode;
  const supported = Array.isArray(modes) && modes.includes('defrost') && modes.includes('none');
  if (supported && !missing(climate.state) && ['none','defrost'].includes(preset)) {
    const active = preset === 'defrost';
    return {active, command:['climate','set_preset_mode',{
      entity_id:climateId, preset_mode:active ? 'none' : 'defrost'
    }]};
  }

  const sensor = hass.states['binary_sensor.'+vehicle+'_defrost'];
  const services = hass.services?.xpeng;
  const legacy = targetId && sensor && services?.defrost_on && services?.defrost_off;
  if (legacy && ['on','off'].includes(sensor.state)) {
    const active = sensor.state === 'on';
    return {active, command:['xpeng',active ? 'defrost_off' : 'defrost_on',{vehicle_entity_id:targetId}]};
  }

  // Keep the control visible but disabled when its state is unconfirmed.
  return sw || supported || legacy ? {active:false, command:null} : null;
}

// Movement takes priority over a lingering Park reading. A stopped car can
// still be in gear, and a parked one may be away from home.
function cabinRestriction(hass, vehicle) {
  const read = key => String(hass.states['sensor.'+vehicle+'_'+key]?.state ?? '').trim().toLowerCase();
  const gear = read('shift_state');
  const mode = read('vehicle_mode');
  const activity = read('vehicle_activity');
  const speed = Math.abs(Number(read('speed')));
  if (speed > 0 || ['d','r','n','drive','reverse','neutral','0','1','2'].includes(gear) ||
      ['driving','2'].includes(mode) || ['driving','on_in_p'].includes(activity)) {
    return 'Car in use';
  }
  const parked = ['p','park','3','4'].includes(gear) || ['parked','0'].includes(mode) ||
    ['asleep','charging'].includes(activity);
  if (!parked || ['not_answering','not_ready'].includes(activity)) return 'Park status unknown';
  return '';
}

// Bind the climate row to the configured car. A service reply alone is not
// evidence that the car has started. Always render the reported state.
class CabinControls {
  constructor(find) {
    this.find = find;
    this.bar = find('.cabin-bar');
    this.status = find('.cabin-status');
    this.dialog = find('.comfort');
    this.start = find('.cabin-start');
    this.defrost = find('.defrost');
    this.heaters = this.dialog.querySelectorAll('select');
    this.durations = this.dialog.querySelectorAll('[data-minutes]');
    find('.cabin-reading').onclick = find('.cabin-more').onclick = () => {
      if (!this.bar.hidden) this.dialog.showModal();
    };
    find('.comfort .dismiss').onclick = find('.finish').onclick = () => this.dialog.close();
    find('.stepper .less').onclick = () => this.changeTarget(-1);
    find('.stepper .more').onclick = () => this.changeTarget(1);
    for (const button of this.durations) {
      button.onclick = () => {
        this.minutes = Number(button.dataset.minutes);
        this.render();
      };
    }
    this.start.onclick = () => {
      const params = this.active ? {} : { temperature:this.target, duration:this.minutes };
      this.send('xpeng', this.active ? 'climate_off' : 'climate_on',
        { vehicle_entity_id:this.targetId, ...params });
    };
    this.defrost.onclick = () => {
      if (this.defrostCommand) this.send(...this.defrostCommand);
    };
    for (const select of this.heaters) {
      select.onchange = () => this.send('select','select_option',{
        entity_id:'select.'+this.config.vehicle+'_'+select.name, option:select.value
      });
    }
  }

  configure(config) {
    this.dialog.close();
    this.config = config;
    this.bar.hidden = true;
    this.status.hidden = true;
    this.target = 21;
    this.minutes = 15;
    this.busy = false;
    this.message('');
  }

  changeTarget(step) {
    this.target = Math.max(16,Math.min(32,this.target + step));
    this.render();
  }

  message(text) {
    for (const node of [this.find('.cabin-bar + .climate-report'),this.find('.comfort .climate-report')]) {
      node.textContent = text;
      node.hidden = !text;
    }
  }

  async send(domain,service,data) {
    if (this.busy || !this.config.climate || this.bar.hidden || cabinRestriction(this.hass,this.config.vehicle)) return;
    const config = this.config;
    this.busy = true;
    this.message('');
    this.render();
    try {
      await this.hass.callService(domain,service,data);
    } catch {
      if (config === this.config) this.message('Command unconfirmed. Check the car and XPENG permissions.');
    } finally {
      if (config === this.config) {
        this.busy = false;
        this.render();
      }
    }
  }

  render(hass = this.hass) {
    if (!this.config?.climate || !hass) return;
    this.hass = hass;
    const id = (domain,field) => domain+'.'+this.config.vehicle+'_'+field;
    const get = (domain,field) => hass.states[id(domain,field)];
    const services = hass.services?.xpeng;
    const climateId = id('climate','climate');
    const climate = hass.states[climateId];
    const binary = get('binary_sensor','climate');
    const native = ['off','heat_cool','heat','cool','auto'].includes(climate?.state);
    const known = native || ['on','off'].includes(binary?.state);
    this.targetId = native ? climateId : id('binary_sensor','climate');
    this.active = native ? climate.state !== 'off' : binary?.state === 'on';
    const available = known && services?.climate_on && services?.climate_off;
    const temp = numeric(get('sensor','cabin_temperature'),'°C');
    const reading = temp == null ? '—' : Number(temp.toFixed(1)) + ' °C';
    const restriction = cabinRestriction(hass,this.config.vehicle);
    this.bar.hidden = !!restriction;
    this.status.hidden = !restriction;
    if (restriction) {
      if (this.dialog.open) this.dialog.close();
      this.defrostCommand = null;
      this.message('');
      const state = known ? (this.active ? 'Climate on' : 'Climate off') : 'Climate unknown';
      for (const [selector,value] of [['b',restriction],['small',state],['strong',reading]]) {
        const node = this.status.querySelector(selector);
        if (node.textContent !== value) node.textContent = value;
      }
      return;
    }
    const timer = get('sensor','left_comfort_preon_countdown');
    const seconds = timer?.attributes?.active === false ? null : numeric(timer,'s');
    const suffix = seconds > 0 ? ' · '+Math.ceil(seconds/60)+' min' : '';
    let mode = temp == null || temp === this.target ? 'hold' : temp < this.target ? 'warm' : 'cool';
    let label = (temp == null ? 'Set ' : {warm:'Heat to ',cool:'Cool to ',hold:'Hold '}[mode]) + this.target+'°';
    if (this.active) { mode = 'on'; label = 'Stop'+suffix; }
    if (!available) { mode = 'unknown'; label = 'Unavailable'; }
    if (this.busy) label = 'Sending…';
    const find = this.find;
    find('.cabin-reading b').textContent = reading;
    const markup = (mode === 'unknown' || this.busy ? '' : icon(mode === 'on' ? 'stop' : mode)) + label;
    if (this.markup !== markup) {
      this.markup = markup;
      this.start.innerHTML = markup;
    }
    this.start.dataset.mode = mode;
    this.start.disabled = this.busy || !available;
    this.start.title = !available ? 'Timed XPENG climate control unavailable' :
      this.active ? 'Stop cabin climate' : 'Start cabin climate for '+this.minutes+' minutes';

    const defrost = frontDefrost(hass,this.config.vehicle,climateId,known ? this.targetId : null);
    this.defrostCommand = defrost?.command;
    this.defrost.hidden = !defrost;
    this.defrost.disabled = this.busy || !this.defrostCommand;
    this.defrost.title = this.defrostCommand ? 'Front defrost' : 'Front defrost status unavailable';
    this.defrost.setAttribute('aria-pressed',String(!!defrost?.active));

    find('.stepper .target').textContent = this.target+'°';
    find('.stepper .less').disabled = this.target <= 16;
    find('.stepper .more').disabled = this.target >= 32;
    for (const btn of this.durations) btn.setAttribute('aria-pressed',String(Number(btn.dataset.minutes) === this.minutes));
    let anyHeat = false;
    for (const select of this.heaters) {
      const entity = get('select',select.name);
      const options = entity?.attributes?.options;
      const supported = Array.isArray(options) && options.length > 0;
      select.closest('label').hidden = !supported;
      if (!supported) continue;
      anyHeat = true;
      const key = JSON.stringify(options);
      if (select.dataset.options !== key) {
        select.replaceChildren(...options.map(value=>new Option(value,value)));
        select.dataset.options = key;
      }
      select.value = entity.state;
      select.disabled = this.busy || !options.includes(entity.state);
    }
    find('.live-hint').hidden = !anyHeat;
  }
}
