// Bind the climate row to the configured car. A service reply alone is not
// evidence that the car has started. Always render the reported state.
class CabinControls {
  constructor(find) {
    this.find = find;
    this.bar = find('.cabin-bar');
    this.dialog = find('.comfort');
    this.start = find('.cabin-start');
    this.defrost = find('.defrost');
    this.heaters = this.dialog.querySelectorAll('select');
    this.durations = this.dialog.querySelectorAll('[data-minutes]');
    find('.cabin-reading').onclick = find('.cabin-more').onclick = () => this.dialog.showModal();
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
      const action = this.defrost.getAttribute('aria-pressed') === 'true' ? 'off' : 'on';
      if (this.defrostSwitch)
        this.send('switch','turn_'+action,{entity_id:this.defrostSwitch});
      else
        this.send('xpeng','defrost_'+action,{vehicle_entity_id:this.targetId});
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
    this.bar.hidden = !config.climate;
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
    if (this.busy || !this.config.climate) return;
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
    const climate = get('climate','climate');
    const binary = get('binary_sensor','climate');
    const native = ['off','heat_cool','heat','cool','auto'].includes(climate?.state);
    const known = native || ['on','off'].includes(binary?.state);
    this.targetId = id(native ? 'climate' : 'binary_sensor','climate');
    this.active = native ? climate.state !== 'off' : binary?.state === 'on';
    const available = known && services?.climate_on && services?.climate_off;
    const temp = numeric(get('sensor','cabin_temperature'),'°C');
    const reading = temp == null ? '—' : Number(temp.toFixed(1)) + ' °C';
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
    const sw = get('switch','front_defrost');
    this.defrostSwitch = sw ? id('switch','front_defrost') : null;
    const def = sw || get('binary_sensor','defrost');
    this.defrost.hidden = !sw && !(known && def && services?.defrost_on && services?.defrost_off);
    this.defrost.disabled = this.busy || !['on','off'].includes(def?.state);
    this.defrost.setAttribute('aria-pressed',String(def?.state === 'on'));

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
