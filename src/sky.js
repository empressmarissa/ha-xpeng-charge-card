// The garage uses solar elevation at home, independently of the dashboard theme.
// Each palette runs from night to sunrise, daylight and sunset.
const skyPalette = {
  sky1: ['#10234d','#907db4','#53abe6','#52478e'],
  sky2: ['#436394','#ffaeb1','#ade0fb','#ff8269'],
  horizon: ['#9b8eaa','#ffe8a6','#f5fbff','#ffcd70'],
  hill: ['#314c70','#b0798c','#81b6b4','#994e70'],
  pine: ['#172f49','#694b64','#396d72','#422f52'],
  wall1: ['#243e55','#65607d','#a9c5d6','#524b6e'],
  wall2: ['#51728a','#ac8587','#d8e6e9','#ac736c'],
  oak1: ['#92644e','#c38e6c','#edc590','#b9805d'],
  oak2: ['#493630','#754b45','#b68664','#6b4038'],
  trim: ['#1b2c3c','#433b50','#657987','#352d48'],
  floor1: ['#485b6c','#7a707d','#b3c5ce','#786274']
};

function smooth(low, high, value) {
  const x = Math.max(0,Math.min(1,(value-low)/(high-low)));
  return x*x*(3-2*x);
}

function blend(from, to, ratio) {
  const channel = i => {
    const a = parseInt(from.slice(i,i+2),16);
    const b = parseInt(to.slice(i,i+2),16);
    return Math.round(a+(b-a)*ratio).toString(16).padStart(2,'0');
  };
  return '#'+channel(1)+channel(3)+channel(5);
}

const weatherScenes = {
  sunny:'clear', 'clear-night':'clear', partlycloudy:'partly', cloudy:'cloudy',
  windy:'wind', 'windy-variant':'cloudy', fog:'fog', rainy:'rain', pouring:'downpour',
  lightning:'storm', 'lightning-rainy':'downpour', snowy:'snow', 'snowy-rainy':'sleet', hail:'hail'
};

function skyRenderer(scene) {
  let previous;
  return (sun, condition, dark) => {
    const valid = ['above_horizon','below_horizon'].includes(sun?.state);
    const attrs = valid ? sun.attributes : null;
    const elevation = attrs?.elevation;
    const direction = attrs?.rising ?? (Date.parse(attrs?.next_noon) < Date.parse(attrs?.next_midnight));
    const fallbackNight = valid ? sun.state === 'below_horizon' :
      condition === 'clear-night' || (condition !== 'sunny' && dark);
    const angle = Number.isFinite(elevation) ? elevation : fallbackNight ? -12 : 25;
    const key = [angle,direction,condition].join('|');
    if (previous === key) return;
    previous = key;

    const phase = angle <= -8 ? 'night' : angle >= 10 ? 'day' : direction ? 'sunrise' : 'sunset';
    const day = smooth(-6,10,angle);
    const twilight = smooth(-8,0,angle)*(1-smooth(1,10,angle));
    const weather = Object.hasOwn(weatherScenes,condition) ? weatherScenes[condition] : 'fair';
    const overcast = !['clear','partly','wind','fair'].includes(weather);
    const cover = overcast ? (weather === 'cloudy' ? .72 : .94) : 0;
    const lamps = 1-smooth(-4,8,angle);
    const set = (name,value) => scene.style.setProperty('--'+name,value);
    for (const [name,[night,dawn,noon,dusk]] of Object.entries(skyPalette)) {
      set(name,blend(blend(night,noon,day),direction ? dawn : dusk,twilight*(1-cover*.8)));
    }
    const altitude = smooth(-3,16,angle);
    const x = direction ? 124+45*altitude : 262-43*altitude;
    set('sun-x',x.toFixed(1)+'px');
    set('sun-y',(41-10*smooth(-3,1,angle)-9*altitude).toFixed(1)+'px');
    set('sunlight',smooth(-4,0,angle)*(overcast ? 0 : 1));
    set('moonlight',(1-smooth(-8,-3,angle))*(overcast ? 0 : 1));
    set('starlight',(1-smooth(-8,-1,angle))*(overcast ? 0 : 1));
    set('gold',twilight*(1-cover));
    set('lamps',lamps.toFixed(3));
    set('house',1-smooth(-2,4,angle));
    set('drizzle',weather === 'downpour' ? 1 : weather === 'rain' ? .72 : weather === 'sleet' ? .5 : 0);
    set('flurry',['snow','hail','sleet'].includes(weather) ? 1 : 0);
    set('storm-top',blend('#16243c',['storm','downpour','rain','sleet'].includes(weather) ? '#425775' : '#8298ae',day));
    set('storm-base',blend('#586780',weather === 'rain' ? '#a4b8cb' : '#d4e0ea',day));
    set('mist',blend('#9dabc2','#eef5fa',day));
    set('overcast',cover);
    set('clouds',overcast ? .8 : weather === 'partly' || weather === 'wind' ? .78 : weather === 'fair' ? .72*day : 0);
    set('cloud-light',blend('#71829c',overcast ? '#bac9dc' : '#fffdfa',day));
    scene.dataset.sky = phase;
    scene.dataset.weather = weather;
    scene.setAttribute('aria-label','Graphite grey P7+ in a garage with a Shelly charger. ' +
      'Garage view, ' + phase + (weather === 'fair' ? '' : ', '+weather));
  };
}
