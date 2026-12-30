// Home Assistant installs one module. Embed the artwork so it works offline.
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';

const file = name => new URL(name, import.meta.url);
const read = name => readFileSync(file(name), 'utf8');
const image = name => 'data:image/webp;base64,' + readFileSync(file('assets/' + name)).toString('base64');

const manifest = JSON.parse(read('../hacs.json'));
const markup = read('card.html').replace('assets/profile.webp', () => image('profile.webp'));
const template = '<style>' + read('card.css') + '</style>' + markup;
const module = read('card.js')
  .replace('/* SKY */', () => read('sky.js'))
  .replace('/* CLIMATE */', () => read('climate.js'))
  .replace('/* PANELS */', () => read('panels.js'))
  .replace('/* STUDIO */', () => JSON.stringify(image('studio.webp')))
  .replace('/* CARD */', () => JSON.stringify(template));

mkdirSync(file('../dist/'), { recursive: true });
writeFileSync(file('../dist/' + manifest.filename), module);
