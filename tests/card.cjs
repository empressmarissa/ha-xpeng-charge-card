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
        'number.xpeng_p7_charge_limit':[80,'%'], 'sensor.xpeng_p7_charge_time_remaining':[72,'min'],
        'binary_sensor.xpeng_p7_doors':'off','lock.xpeng_p7_door_lock':'locked','cover.xpeng_p7_windows':'closed',
        'binary_sensor.xpeng_p7_plugged_in':'on','sensor.xpeng_p7_cabin_temperature':[18,'°C'],
        'sensor.xpeng_p7_last_data_update':stamp, 'sensor.xpeng_p7_tyre_pressure_front_left':[260,'kPa'],
        'sensor.xpeng_p7_tyre_pressure_front_right':[2.6,'bar'], 'sensor.xpeng_p7_tyre_pressure_rear_left':[270,'kPa'],
        'sensor.xpeng_p7_tyre_pressure_rear_right':[270,'kPa'],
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
    assert.equal(await text('.label'),'Scheduled start');
    await snap('article','garage');
    await p.click('.half[data-panel=xpeng]');
    assert.match(await text('#details'),/1 h 12 min/);
    assert.match(await text('#details'),/Locked/);
    await p.locator('#details img').evaluate(image=>image.decode());
    await p.click('summary');
    assert.match(await text('table'),/2.6 bar/);
    assert.notEqual(await p.locator('td').first().evaluate(el=>getComputedStyle(el).color),'rgb(0, 0, 0)');
    await snap('#details','xpeng');
    await patch({'sensor.xpeng_p7_battery':'unknown','binary_sensor.xpeng_p7_doors':'on','cover.xpeng_p7_windows':'unavailable'});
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
    assert.equal(await text('.label'),'Schedule off');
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
    await p.evaluate(()=>card.setConfig({}));
    assert.ok(!await p.isVisible('.schedule'));
    await p.evaluate(()=>{card.hass={...card.ha,themes:{darkMode:false}}});
    await p.click('.half[data-panel=xpeng]');
    assert.equal(await p.locator('.shell').getAttribute('data-mode'),'light');
    await snap('#details','light');
    await close();
    assert.deepEqual(errors,[]);
    console.log('Card checks passed.');
  }finally{await b.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
