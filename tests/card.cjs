// Run with Node and Playwright installed. All HA calls are mocked.
const {chromium} = require('playwright');
const path = require('node:path');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const out = process.env.SCREENSHOT_DIR;
if (out) fs.mkdirSync(out,{recursive:true});
(async() => {
  const b = await chromium.launch();
  try {
    const p = await b.newPage({viewport:{width:390,height:745}, reducedMotion:'reduce'});
    p.setDefaultTimeout(2800);
    const errors = [];
    p.on('pageerror',e=>errors.push(e.message));
    p.on('request',req=>errors.push(req.url().slice(0,100)));
    await p.setContent('<body style="margin:12px;background:#0e151e"><xpeng-charge-card></xpeng-charge-card>');
    await p.addScriptTag({path:path.resolve(__dirname,'../dist/xpeng-charge-card.js')});
    const config = Object.fromEntries(fs.readFileSync(path.resolve(__dirname,'../examples/card.yaml'),'utf8').trim()
      .split('\n').map(l=>l.split(': ')));
    await p.evaluate(cfg=>{
      const card = window.card = document.querySelector('xpeng-charge-card');
      const states = {};
      const calls = window.calls = [];
      const stamp = '2026-12-30T22:15:00Z';
      const hass = {
        themes:{darkMode:true}, config:{time_zone:'UTC'}, states,
        callService:async(domain,service,data)=>{
          calls.push([domain,service,data]);
          if (window.rejectCalls) throw Error('rejected');
          if (domain==='xpeng'||domain==='select'||domain==='climate') return;
          update({[data.entity_id]:data.time || (service==='turn_on'?'on':'off')});
        }
      };
      const update = window.update = patch=>{
        for(const [id,value] of Object.entries(patch)){
          const [state,unit] = Array.isArray(value)?value:[value,''];
          states[id] = {state:String(state),last_updated:stamp,attributes:{unit_of_measurement:unit}};
        }
        card.hass = hass;
      };
      card.setConfig(cfg);
      update({
        'sensor.xpeng_p7_battery':[64,'%'], 'sensor.xpeng_p7_range':[286,'km'],
        'sensor.xpeng_p7_shift_state':'P',
        'number.xpeng_p7_charge_limit':[80,'%'], 'sensor.xpeng_p7_charge_time_remaining':[72,'min'],
        'binary_sensor.xpeng_p7_doors':'off','lock.xpeng_p7_door_lock':'locked','cover.xpeng_p7_windows':'closed',
        'binary_sensor.xpeng_p7_plugged_in':'on','sensor.xpeng_p7_cabin_temperature':[18,'°C'],
        'sensor.xpeng_p7_last_data_update':stamp, 'sensor.xpeng_p7_tyre_pressure_front_left':[260,'kPa'],
        'sensor.xpeng_p7_tyre_pressure_front_right':[2.6,'bar'], 'sensor.xpeng_p7_tyre_pressure_rear_left':[270,'kPa'],
        'sensor.xpeng_p7_tyre_pressure_rear_right':[270,'kPa'],
        'switch.shelly_ev_charging':'on',
        'sensor.shelly_ev_power':[10800,'W'], 'sensor.shelly_ev_charger_state':'charger_charging',
        'sensor.shelly_ev_session_energy':[12.4,'kWh'],'sensor.shelly_ev_session_duration':[70,'min'],
        'number.shelly_ev_current_limit':[16,'A'],
        'sensor.shelly_ev_phase_a_current':[15.7,'A'],'sensor.shelly_ev_phase_b_current':[15.6,'A'],
        'sensor.shelly_ev_phase_c_current':[15.7,'A'],
        [cfg.schedule]:'on', [cfg.start_time]:'02:30:00'
      });
    },config);
    const patch = values => p.evaluate(v=>window.update(v),values);
    const text = sel => p.locator(sel).textContent();
    const snap = (sel,name) => out && p.locator(sel).screenshot({path:path.join(out,name+'.png')});
    const close = async () => {await p.keyboard.press('Escape');await p.waitForSelector('#details',{state:'hidden'});};
    assert.equal(await text('.power'),'10.8 kW');
    assert.equal(await text('.soc'),'64%');
    assert.equal(await text('.range'),'286 km');
    assert.equal(await text('.session'),'12.4 kWh added');
    assert.ok(await p.locator('svg.scene image').evaluate(el=>el.getAttribute('href').startsWith('data:image/webp;')));
    assert.equal(await text('.label'),'Charge at');
    assert.ok(await p.isVisible('.charger-pane .schedule'));
    assert.equal(await text('.energy'),'12.4 kWh');
    assert.equal(await text('.time'),'02:30');
    assert.ok(!await p.isVisible('.session'));
    assert.ok(!await p.isVisible('.cabin-bar'));
    await p.evaluate(cfg=>{
      card.ha.services={switch:{turn_on:{},turn_off:{}},xpeng:{climate_on:{},climate_off:{},defrost_on:{},defrost_off:{}}};
      card.setConfig({...cfg,climate:true});
      update({'climate.xpeng_p7_climate':'off','binary_sensor.xpeng_p7_defrost':'off'});
    },config);
    assert.equal(await text('.cabin-start'),'Heat to 21°');
    assert.ok(await p.locator('.schedule').evaluate(el=>el.getBoundingClientRect().bottom <= el.getRootNode().querySelector('.cabin-bar').getBoundingClientRect().top));
    await snap('article','garage');
    const carButton = p.locator('.art-targets [data-panel=xpeng]');
    const caption = p.locator('.access-summary');
    const scene = p.locator('.scene');
    // Solar updates must work even when none of the vehicle readings change.
    const environment = async (elevation,rising,condition,dark=true) => p.evaluate(args=>{
      const {elevation,rising,condition,dark} = args;
      card.ha.themes.darkMode = dark;
      card.ha.states['sun.sun'] = {state:elevation == null ? 'unavailable' :
        (elevation < 0 ? 'below_horizon' : 'above_horizon'),attributes:{elevation,rising}};
      update({'weather.forecast_home':condition});
    },{elevation,rising,condition,dark});
    const opacity = name => p.locator('.scene '+name).first().evaluate(n=>Number(getComputedStyle(n).opacity));
    const lamps = () => opacity('.lamplight');
    const sky = () => scene.getAttribute('data-sky');
    assert.equal(await sky(),'night');
    await environment(0,true,'sunny');
    assert.equal(await sky(),'sunrise');
    const dawn = await scene.getAttribute('style');
    assert.ok(await lamps() > 0 && await lamps() < 1);
    await environment(25,true,'partlycloudy');
    assert.equal(await sky(),'day');
    assert.equal(await lamps(),0);
    assert.equal(await opacity('.sun-disc'),1);
    await environment(0,false,'sunny');
    assert.equal(await sky(),'sunset');
    assert.notEqual(await scene.getAttribute('style'),dawn);
    await environment(-15,false,'clear-night',false);
    assert.equal(await sky(),'night');
    assert.equal(await lamps(),1);
    assert.equal(await opacity('.moon'),1);
    assert.equal(await opacity('.house'),1);
    assert.equal(await p.locator('.shell').getAttribute('data-mode'),'light');
    for (const [condition,layer] of [['fog','.fog'],['cloudy','.cloud-cover'],['rainy','.rain'],
      ['pouring','.rain'],['snowy','.snow'],['snowy-rainy','.rain'],['hail','.snow']]) {
      await environment(21,true,condition);
      assert.ok(await opacity(layer)>0);
      assert.equal(await opacity('.sun-disc'),0);
      assert.equal(await scene.evaluate(s=>s.getAnimations({subtree:true}).length),0);
    }
    await p.emulateMedia({reducedMotion:'no-preference'});
    await environment(20,true,'rainy');
    const running = () => scene.evaluate(s=>s.getAnimations({subtree:true}).map(a=>a.animationName));
    assert.ok((await running()).includes('rainfall'));
    await environment(20,true,'snowy');
    assert.ok((await running()).includes('snowfall'));
    await p.emulateMedia({reducedMotion:'reduce'});
    assert.deepEqual(await running(),[]);
    await environment(null,false,'unavailable',false);
    assert.equal(await sky(),'day');
    await environment(null,false,'unavailable');
    assert.equal(await sky(),'night');
    assert.equal(await opacity('.rain'),0);
    await p.evaluate(cfg=>{
      update({'weather.local_test':'snowy','weather.forecast_home':'rainy'});
      card.setConfig({...cfg,weather:'weather.local_test'});
    },config);
    assert.equal(await opacity('.snow'),1);
    assert.equal(await opacity('.rain'),0);
    await p.evaluate(cfg=>card.setConfig({...cfg,weather:false}),config);
    assert.equal(await opacity('.snow'),0);
    assert.equal(await opacity('.rain'),0);
    await p.evaluate(cfg=>{
      card.ha.states['sun.sun']={state:'above_horizon',attributes:{}};
      card.setConfig(cfg);
    },config);
    assert.equal(await sky(),'day');
    assert.ok(await opacity('.rain')>0);
    await environment(-16,false,'clear-night');
    await p.evaluate(cfg=>card.setConfig({...cfg,climate:true}),config);
    assert.equal(await p.evaluate(()=>calls.length),0);
    const unchangedArt = await scene.innerHTML();
    const checkAccess = async (label, warnings = []) => {
      assert.equal((await caption.locator('span:not([aria-hidden])').allTextContents()).join(' · '), label);
      assert.deepEqual(await caption.locator('.warning').allTextContents(), warnings);
      assert.equal(await carButton.getAttribute('title'), label);
      for (const button of [carButton, caption])
        assert.ok((await button.getAttribute('aria-label')).includes(label));
      assert.ok(await scene.evaluate((el,original)=>el.innerHTML===original,unchangedArt));
    };
    await checkAccess('Locked · Windows closed');
    await patch({'lock.xpeng_p7_door_lock':'unlocked'});
    await checkAccess('Unlocked · Windows closed',['Unlocked']);
    await patch({'lock.xpeng_p7_door_lock':'jammed'});
    await checkAccess('Lock jammed · Windows closed',['Lock jammed']);
    await patch({'lock.xpeng_p7_door_lock':'locked','cover.xpeng_p7_windows':'open'});
    await checkAccess('Locked · Window open',['Window open']);
    await caption.click();
    assert.match(await text('#details'),/WindowsOpen/);
    await patch({'binary_sensor.xpeng_p7_doors':'on'});
    await checkAccess('Door open · Window open',['Door open','Window open']);
    await patch({'binary_sensor.xpeng_p7_doors':'off','cover.xpeng_p7_windows':'closing'});
    await checkAccess('Locked · Windows closing',['Windows closing']);
    await patch({'lock.xpeng_p7_door_lock':'unavailable','cover.xpeng_p7_windows':'unknown'});
    await checkAccess('Lock unknown · Windows unknown');
    await patch({'binary_sensor.xpeng_p7_doors':'unknown','lock.xpeng_p7_door_lock':'locked'});
    await checkAccess('Doors unknown · Windows unknown');
    await patch({'binary_sensor.xpeng_p7_doors':'off','cover.xpeng_p7_windows':'closed'});
    await checkAccess('Locked · Windows closed');
    await close();
    await carButton.click();
    assert.equal(await p.evaluate(()=>calls.length),0);
    assert.match(await text('#details'),/1 h 12 min/);
    assert.match(await text('#details'),/Locked/);
    await p.locator('#details img').evaluate(image=>image.decode());
    await p.click('summary');
    assert.match(await text('table'),/2.6 bar/);
    assert.notEqual(await p.locator('td').first().evaluate(el=>getComputedStyle(el).color),'rgb(0, 0, 0)');
    await snap('#details','xpeng');
    await patch({'sensor.xpeng_p7_battery':'unknown','binary_sensor.xpeng_p7_doors':'on','cover.xpeng_p7_windows':'unavailable'});
    await checkAccess('Door open · Windows unknown',['Door open']);
    assert.equal(await text('.soc'),'—');
    assert.ok(await p.isVisible('table'));
    assert.match(await text('#details'),/Open/);
    assert.doesNotMatch(await text('#details'),/Locked|Closed|NaN/);
    await close();
    await patch({'sensor.xpeng_p7_battery':[64,'%']});
    await p.click('.art-targets [data-panel=shelly]');
    assert.ok(!await p.isVisible('.phase'));
    await p.click('summary');
    assert.ok(await p.isVisible('.phase'));
    assert.equal(await p.locator('.phase').count(),3);
    await snap('#details','shelly');
    assert.equal(await p.evaluate(()=>calls.length),0);
    await p.click('.schedule-link');
    await p.selectOption('[name=minute]','45');
    await p.click('.cancel');
    assert.equal(await p.evaluate(()=>calls.length),0);
    await p.click('.schedule-link');
    await p.selectOption('[name=hour]','17');
    await p.selectOption('[name=minute]','49');
    await p.click('[type=submit]');
    assert.equal(await text('.schedule-link b'),'17:49');
    await close();
    await p.click('.tap input');
    assert.equal(await text('.label'),'Timer off');
    assert.equal(await text('.badge'),'Charging');
    await p.click('.edit');
    await p.selectOption('[name=hour]','00');
    await p.selectOption('[name=minute]','00');
    await p.click('[name=enabled]');
    await p.click('[type=submit]');
    assert.deepEqual(await p.evaluate(()=>calls),[
      ['input_datetime','set_datetime',{entity_id:config.start_time,time:'17:49:00'}],
      ['automation','turn_off',{entity_id:config.schedule,stop_actions:false}],
      ['input_datetime','set_datetime',{entity_id:config.start_time,time:'00:00:00'}],
      ['automation','turn_on',{entity_id:config.schedule}]
    ]);
    await p.click('.edit');
    await patch({[config.start_time]:'10:05:00'});
    await p.click('[type=submit]');
    assert.match(await text('.note'),/Schedule changed/);
    await p.click('.cancel');
    assert.equal(await p.evaluate(()=>calls.length),4);
    await p.evaluate(()=>{window.rejectCalls=true;});
    await p.click('.tap input');
    assert.match(await text('.report'),/Could not save/);
    assert.equal(await p.isChecked('.tap input'),true);
    await patch({[config.start_time]:'unavailable'});
    assert.ok(await p.isDisabled('.edit'));
    await p.setViewportSize({width:320,height:605});
    for(const [key,expected] of Object.entries({charger_free:'Unplugged',charger_wait:'Waiting',charger_pause:'Paused',
      charger_fault:'Fault',charger_free_fault:'Fault',charger_insert:'Plugged in',charger_end:'Complete',
      unexpected:'Unknown',unavailable:'Offline'})){
      await patch({'sensor.shelly_ev_charger_state':key});
      assert.equal(await text('.badge'),expected);
      assert.ok(!await p.isVisible('.flow'));
    }
    await snap('article','offline');
    await p.evaluate(()=>{window.rejectCalls=false; calls.length=0;});
    await patch({[config.start_time]:'08:15:00','sensor.xpeng_p7_cabin_temperature':[32,'°C']});
    assert.equal(await text('.cabin-start'),'Cool to 21°');
    await p.click('.cabin-more');
    assert.ok(!await p.isVisible('[name=driver_seat_heating]'));
    await p.click('.stepper .more');
    await p.click('[data-minutes="10"]');
    await p.click('.finish');
    assert.equal(await p.evaluate(()=>calls.length),0);
    await p.click('.cabin-start');
    assert.equal(await text('.cabin-start'),'Cool to 22°');
    await patch({'climate.xpeng_p7_climate':'heat_cool','sensor.xpeng_p7_left_comfort_preon_countdown':[527,'s']});
    assert.equal(await text('.cabin-start'),'Stop · 9 min');
    await patch({'sensor.xpeng_p7_left_comfort_preon_countdown':'unavailable'});
    assert.equal(await text('.cabin-start'),'Stop');
    await p.click('.cabin-start');
    await patch({'climate.xpeng_p7_climate':'off'});
    await p.click('.defrost');
    await patch({'binary_sensor.xpeng_p7_defrost':'on'});
    assert.equal(await p.locator('.defrost').getAttribute('aria-pressed'),'true');
    await p.click('.defrost');
    assert.deepEqual(await p.evaluate(()=>calls),[
      ['xpeng','climate_on',{vehicle_entity_id:'climate.xpeng_p7_climate',temperature:22,duration:10}],
      ['xpeng','climate_off',{vehicle_entity_id:'climate.xpeng_p7_climate'}],
      ['xpeng','defrost_on',{vehicle_entity_id:'climate.xpeng_p7_climate'}],
      ['xpeng','defrost_off',{vehicle_entity_id:'climate.xpeng_p7_climate'}]
    ]);
    assert.equal(await text('.time'),'08:15');
    await patch({'climate.xpeng_p7_climate':'unavailable'});
    assert.ok(await p.isDisabled('.cabin-start'));
    await patch({'binary_sensor.xpeng_p7_climate':'off','switch.xpeng_p7_front_defrost':'off'});
    assert.ok(await p.isEnabled('.cabin-start'));
    await p.click('.defrost');
    assert.deepEqual(await p.evaluate(()=>calls.at(-1)),['switch','turn_on',{entity_id:'switch.xpeng_p7_front_defrost'}]);
    await p.evaluate(()=>{
      card.ha.states['select.xpeng_p7_driver_seat_heating']={state:'Off',attributes:{options:['Off','Heat 1']}};
      card.hass=card.ha;
    });
    await p.click('.cabin-reading');
    await p.selectOption('[name=driver_seat_heating]','Heat 1');
    assert.deepEqual(await p.evaluate(()=>calls.at(-1)),['select','select_option',{entity_id:'select.xpeng_p7_driver_seat_heating',option:'Heat 1'}]);
    await p.click('.finish');
    await p.evaluate(()=>{window.rejectCalls=true;});
    await p.click('.cabin-start');
    assert.match(await text('.cabin-bar + .climate-report'),/unconfirmed/);
    await p.evaluate(()=>{card.ha.services={};card.hass=card.ha;});
    assert.ok(await p.isDisabled('.cabin-start'));
    await p.evaluate(cfg=>card.setConfig({vehicle:cfg.vehicle,charger:cfg.charger}),config);
    assert.ok(!await p.isVisible('.cabin-bar'));
    assert.ok(await p.isVisible('.session'));
    assert.ok(!await p.isVisible('.energy'));
    assert.ok(!await p.isVisible('.schedule'));
    await p.evaluate(()=>{card.hass={...card.ha,themes:{darkMode:false}}});
    await p.click('.half[data-panel=xpeng]');
    assert.equal(await p.locator('.shell').getAttribute('data-mode'),'light');
    await snap('#details','light');
    await close();

    // Compact Xpengtk puts front defrost on the vehicle climate entity.
    // No legacy switches, binary sensors or XPENG services are required.
    const setPreset = async (preset, modes=['none','defrost'], state='off') => {
      await p.evaluate(({preset,modes,state})=>{
        card.ha.states['climate.xpeng_p7_climate'] = {
          state, attributes:{preset_modes:modes, preset_mode:preset}
        };
        card.hass=card.ha;
      },{preset,modes,state});
    };
    await p.evaluate(cfg=>{
      window.rejectCalls=false;
      calls.length=0;
      card.ha.services={climate:{set_preset_mode:{}}};
      for (const id of ['switch.xpeng_p7_front_defrost','binary_sensor.xpeng_p7_defrost','binary_sensor.xpeng_p7_climate'])
        delete card.ha.states[id];
      card.ha.states['climate.other_climate']={state:'off',attributes:{preset_modes:['none','defrost'],preset_mode:'none'}};
      card.setConfig({...cfg,climate:true});
    },config);
    const defrost = p.getByRole('button',{name:'Front defrost',exact:true});
    await setPreset('none');
    assert.ok(await defrost.isVisible(),'Show front defrost for a preset-only climate entity');
    assert.ok(await defrost.isEnabled());
    assert.equal(await defrost.getAttribute('aria-pressed'),'false');
    assert.equal(await p.evaluate(()=>calls.length),0);
    await defrost.click();
    assert.equal(await defrost.getAttribute('aria-pressed'),'false');
    await setPreset('defrost',['none','defrost'],'heat_cool');
    assert.equal(await defrost.getAttribute('aria-pressed'),'true');
    await defrost.click();
    assert.deepEqual(await p.evaluate(()=>calls),[
      ['climate','set_preset_mode',{entity_id:'climate.xpeng_p7_climate',preset_mode:'defrost'}],
      ['climate','set_preset_mode',{entity_id:'climate.xpeng_p7_climate',preset_mode:'none'}]
    ]);
    await setPreset(null);
    assert.ok(await defrost.isDisabled());
    await setPreset('none',['none','defrost'],'unavailable');
    assert.ok(await defrost.isDisabled());
    await setPreset('none',['none','rear_defrost']);
    assert.ok(!await defrost.isVisible());
    await setPreset('none');
    await patch({'switch.xpeng_p7_front_defrost':'unavailable'});
    await defrost.click();
    assert.deepEqual(await p.evaluate(()=>calls.at(-1)),['climate','set_preset_mode',{entity_id:'climate.xpeng_p7_climate',preset_mode:'defrost'}]);
    await patch({'switch.xpeng_p7_front_defrost':'on'});
    await defrost.click();
    assert.deepEqual(await p.evaluate(()=>calls.at(-1)),['switch','turn_off',{entity_id:'switch.xpeng_p7_front_defrost'}]);
    assert.equal(await p.evaluate(()=>calls.length),4);

    // The car can be parked away from home with a timed climate session running.
    await p.setViewportSize({width:390,height:745});
    await p.evaluate(()=>{
      calls.length=0;
      card.ha.themes.darkMode=true;
      card.ha.services.xpeng={climate_on:{},climate_off:{}};
      delete card.ha.states['switch.xpeng_p7_front_defrost'];
      card.ha.states['select.xpeng_p7_steering_wheel_heating']={state:'Off',attributes:{options:['Off','Heat 1']}};
      update({'device_tracker.xpeng_p7':'not_home','sensor.other_vehicle_mode':'Driving',
        'sensor.shelly_ev_charger_state':'charger_free','binary_sensor.xpeng_p7_plugged_in':'off',
        'binary_sensor.xpeng_p7_doors':'off','cover.xpeng_p7_windows':'closed',
        'sensor.shelly_ev_power':[0,'W'],'sensor.xpeng_p7_cabin_temperature':[21.5,'°C'],
        'sensor.xpeng_p7_vehicle_mode':'Parked','sensor.xpeng_p7_speed':[0,'km/h']});
    });
    await setPreset('none',['none','defrost'],'heat_cool');
    assert.equal(await text('.cabin-start'),'Stop');
    await p.click('.cabin-more');
    assert.ok(await p.isVisible('.comfort'));
    // Drive selected at zero speed, even when the last reported mode is still Parked.
    await patch({'sensor.xpeng_p7_shift_state':'D'});
    assert.ok(!await p.isVisible('.comfort'),'Close cabin settings when a drive starts');
    assert.ok(!await p.isVisible('.cabin-bar'));
    assert.ok(await p.isVisible('.cabin-status'));
    assert.match(await text('.cabin-status'),/Car in use/);
    assert.match(await text('.cabin-status'),/21.5 °C/);
    assert.ok(!await p.getByRole('button',{name:'Stop'}).isVisible());
    assert.ok(!await defrost.isVisible());
    assert.equal(await p.locator('.cabin-status :is(button,input,select)').count(),0);
    // Even a late event from the previous controls must never send a command.
    await p.evaluate(()=>{
      for (const selector of ['.cabin-reading','.cabin-more','.cabin-start','.defrost'])
        card.find(selector).click();
      for (const select of card.shadowRoot.querySelectorAll('.comfort select'))
        select.dispatchEvent(new Event('change'));
    });
    assert.ok(!await p.isVisible('.comfort'));
    assert.equal(await p.evaluate(()=>calls.length),0);
    await carButton.click();
    assert.match(await text('#details'),/21.5 °C/);
    await close();
    await p.click('.edit');
    await p.selectOption('[name=minute]','45');
    await p.click('[type=submit]');
    assert.deepEqual(await p.evaluate(()=>calls),[
      ['input_datetime','set_datetime',{entity_id:config.start_time,time:'08:45:00'}]
    ]);
    assert.ok(await p.isEnabled('.tap input'));
    assert.ok(!await p.isVisible('.report'));
    await snap('article','in-use');
    await setPreset('none');
    assert.match(await text('.cabin-status'),/Climate off/);
    assert.ok(!await p.isVisible('.cabin-bar'));
    await patch({'sensor.xpeng_p7_shift_state':'P'});
    assert.ok(await p.isVisible('.cabin-start'));
    assert.equal(await text('.cabin-start'),'Cool to 21°');
    assert.ok(await defrost.isEnabled());
    // Check the latest entity states at dispatch, even before a re-render.
    await p.evaluate(()=>{
      card.ha.states['sensor.xpeng_p7_shift_state'].state='R';
      card.find('.cabin-start').click();
      card.find('.defrost').click();
      card.ha.states['sensor.xpeng_p7_shift_state'].state='P';
    });
    assert.equal(await p.evaluate(()=>calls.length),1);
    await p.setViewportSize({width:320,height:605});
    await environment(25,true,'sunny',false);
    for (const [field,state] of [['shift_state','R'],['shift_state','N'],['shift_state','1'],
      ['speed',[2,'mph']],['vehicle_mode','Driving'],['vehicle_mode','2'],
      ['vehicle_activity','on_in_p'],['vehicle_activity','driving']]) {
      await patch({['sensor.xpeng_p7_'+field]:state});
      assert.ok(await p.isVisible('.cabin-status'),field+' '+state);
      assert.match(await text('.cabin-status'),/Car in use/);
      if (state==='R') await snap('article','in-use-light');
      await patch({'sensor.xpeng_p7_shift_state':'P','sensor.xpeng_p7_vehicle_mode':'Parked',
        'sensor.xpeng_p7_speed':0,'sensor.xpeng_p7_vehicle_activity':'awake'});
      assert.ok(await p.isVisible('.cabin-start'));
    }
    // Zero speed alone cannot distinguish parking from waiting at a red light.
    await patch({'sensor.xpeng_p7_shift_state':'unknown','sensor.xpeng_p7_vehicle_mode':'unavailable',
      'sensor.xpeng_p7_vehicle_activity':'unknown'});
    assert.ok(!await p.isVisible('.cabin-bar'));
    assert.match(await text('.cabin-status'),/Park status unknown/);
    await patch({'sensor.xpeng_p7_vehicle_mode':'Parked'});
    assert.ok(await p.isEnabled('.cabin-start'));
    assert.ok(!await p.isVisible('.cabin-status'));
    await patch({'sensor.xpeng_p7_vehicle_activity':'not_answering'});
    assert.ok(!await p.isVisible('.cabin-bar'));
    await p.evaluate(()=>{
      for (const id of ['shift_state','vehicle_mode','vehicle_activity','speed'])
        delete card.ha.states['sensor.xpeng_p7_'+id];
      card.hass=card.ha;
    });
    assert.match(await text('.cabin-status'),/Park status unknown/);
    assert.ok(!await p.isVisible('.cabin-bar'));
    await patch({'sensor.xpeng_p7_vehicle_activity':'charging'});
    assert.ok(await p.isEnabled('.cabin-start'));
    await patch({'sensor.xpeng_p7_shift_state':'D'});
    await p.evaluate(cfg=>card.setConfig(cfg),config);
    assert.ok(!await p.isVisible('.cabin-status'));
    assert.ok(!await p.isVisible('.cabin-bar'));
    // The popup controls only Shelly's switch. The time helper, automation and
    // vehicle controls are independent, even when the XPENG is away.
    const manual = p.locator('#details .charge-now');
    const shelly = () => p.click('.charger-info');
    const sw = 'switch.shelly_ev_charging';
    const stateId = 'sensor.shelly_ev_charger_state';
    const switchCalls = () => p.evaluate(()=>calls.slice());
    await p.evaluate(cfg=>{
      calls.length=0;
      card.ha.services.switch = {turn_on:{},turn_off:{}};
      card.ha.themes.darkMode = true;
      card.setConfig({...cfg,climate:true});
    },config);
    await patch({[sw]:'off',[stateId]:'charger_insert',[config.start_time]:'02:30:00',
      [config.schedule]:'on','sensor.shelly_ev_power':[0,'W'],'binary_sensor.xpeng_p7_plugged_in':'on',
      'sensor.shelly_ev_phase_a_current':[0,'A'],'sensor.shelly_ev_phase_b_current':[0,'A'],
      'sensor.shelly_ev_phase_c_current':[0,'A']});
    await p.setViewportSize({width:390,height:745});
    await shelly();
    assert.equal((await manual.innerText()).trim(),'Start charging');
    assert.ok(await manual.isEnabled());
    assert.match(await text('.charger-note'),/02:30/);
    await snap('#details','shelly-start');
    await p.click('summary');
    await manual.click();
    assert.ok(await manual.isDisabled());
    await manual.evaluate(n=>n.click());
    assert.deepEqual(await switchCalls(),[['switch','turn_on',{entity_id:sw}]]);
    assert.equal(await text('.badge'),'Plugged in');
    await patch({[stateId]:'charger_charging','sensor.shelly_ev_power':[10800,'W'],
      'sensor.shelly_ev_phase_a_current':[15.7,'A'],'sensor.shelly_ev_phase_b_current':[15.6,'A'],
      'sensor.shelly_ev_phase_c_current':[15.7,'A']});
    await p.getByRole('button',{name:'Stop charging',exact:true}).waitFor();
    assert.ok(await p.isVisible('.phase'));
    await snap('#details','shelly-stop');
    await manual.click();
    assert.ok(await manual.isDisabled());
    await patch({[stateId]:'charger_pause','sensor.shelly_ev_power':[0,'W']});
    await p.getByRole('button',{name:'Start charging',exact:true}).waitFor();
    assert.deepEqual(await switchCalls(),[['switch','turn_on',{entity_id:sw}],['switch','turn_off',{entity_id:sw}]]);
    assert.equal(await text('.schedule-link b'),'02:30');
    assert.ok(await p.isChecked('.tap input'));
    await p.click('.schedule-link');
    await p.click('.cancel');
    assert.ok(await p.isVisible('.phase'));
    await close();
    await p.setViewportSize({width:320,height:605});
    await p.evaluate(()=>{card.ha.themes.darkMode=false; update({});});
    await shelly();
    await snap('#details','shelly-light');
    assert.ok(await manual.evaluate(n=>n.clientHeight>=44));
    assert.ok(await p.locator('#details').evaluate(n=>n.scrollWidth===n.clientWidth));
    // Reject optimistic flips, unavailable switches and stale actions.
    await p.evaluate(()=>{calls.length=0; window.rejectCalls=true;});
    await manual.click();
    assert.match(await text('.charge-report'),/unconfirmed/);
    assert.ok(await manual.isEnabled());
    await p.evaluate(()=>{
      window.rejectCalls=false;
      calls.length=0;
      card.ha.states['sensor.shelly_ev_charger_state'].state='charger_free';
      card.find('.charge-now').click();
    });
    for (const status of ['charger_free','charger_fault','charger_free_fault','unexpected','unknown','unavailable']) {
      await patch({[stateId]:status});
      assert.ok(await manual.isDisabled(),status);
      await manual.evaluate(n=>n.click());
    }
    await patch({[stateId]:'charger_charging',[sw]:'off'});
    assert.ok(await manual.isDisabled());
    for (const value of ['unknown','unavailable']) {
      await patch({[stateId]:'charger_insert',[sw]:value});
      assert.ok(await manual.isDisabled());
    }
    await p.evaluate(()=>{delete card.ha.states['switch.shelly_ev_charging']; update({});});
    assert.ok(await manual.isDisabled());
    assert.ok(await p.isEnabled('.schedule-link'));
    await patch({[sw]:'on',[stateId]:'charger_wait'});
    assert.equal((await manual.innerText()).trim(),'Stop charging');
    await p.evaluate(()=>{card.ha.connected=false; update({});});
    assert.ok(await manual.isDisabled());
    await p.evaluate(()=>{card.ha.connected=true; delete card.ha.services.switch.turn_off; update({});});
    assert.ok(await manual.isDisabled());
    await p.evaluate(({sw,stateId})=>{
      card.ha.services.switch.turn_off={};
      card.ha.entities={[sw]:{device_id:'wrong'},[stateId]:{device_id:'charger'}};
      update({});
    },{sw,stateId});
    assert.ok(await manual.isDisabled());
    assert.match(await text('.charge-report'),/different device/);
    assert.deepEqual(await switchCalls(),[]);
    await close();
    await p.evaluate(()=>{delete card.ha.entities;});
    const display = {vehicle:config.vehicle,charger:config.charger};
    for (const cfg of [display,{...config,charging_switch:false}]) {
      await p.evaluate(cfg=>card.setConfig(cfg),cfg);
      await shelly();
      assert.equal(await manual.count(),0);
      await close();
    }
    await assert.rejects(p.evaluate(cfg=>card.setConfig({...cfg,charging_switch:'automation.other'}),config),/switch entity/);
    const alt = 'switch.wallbox_charge';
    await p.evaluate(cfg=>{
      card.setConfig(cfg);
      window.serviceBefore = card.ha.callService;
      card.ha.callService=async(...args)=>{calls.push(args);};
    },{...display,charging_switch:alt});
    await patch({[stateId]:'charger_end',[alt]:'off'});
    await shelly();
    assert.equal(await p.locator('.schedule-link').count(),0);
    await manual.click();
    await p.waitForFunction(()=>card.pendingCharge?.sent);
    assert.ok(await manual.isDisabled(),'Wait for Shelly to confirm the new switch state');
    assert.equal(await text('.badge'),'Complete');
    assert.deepEqual(await switchCalls(),[['switch','turn_on',{entity_id:alt}]]);
    await patch({[alt]:'on',[stateId]:'charger_charging'});
    assert.ok(await manual.isEnabled());
    assert.equal((await manual.innerText()).trim(),'Stop charging');
    // A service reply without a switch update must time out, with no retry.
    await p.clock.install();
    await manual.click();
    await p.clock.fastForward(12500);
    assert.ok(await manual.isEnabled());
    assert.match(await text('.charge-report'),/unconfirmed/);
    assert.deepEqual(await switchCalls(),[
      ['switch','turn_on',{entity_id:alt}], ['switch','turn_off',{entity_id:alt}]
    ]);
    await manual.click();
    await p.evaluate(cfg=>{card.ha.callService=window.serviceBefore;card.setConfig(cfg);},config);
    await p.clock.fastForward(12500);
    assert.ok(!await p.isVisible('#details'));
    await shelly();
    assert.ok(await manual.isEnabled());
    await close();
    await p.evaluate(cfg=>card.setConfig(cfg),{...display,charging_switch:true});
    await patch({[sw]:'off',[stateId]:'charger_insert'});
    await shelly();
    assert.ok(await manual.isEnabled());
    assert.equal(await p.locator('.schedule-link').count(),0);
    assert.equal(await p.locator('.charge-report').count(),0);
    await close();
    console.log('Passed Shelly manual charging, schedule isolation, state checks and read-only mode.');
    assert.deepEqual(errors,[]);
    console.log('Card checks passed.');
  }finally{await b.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
