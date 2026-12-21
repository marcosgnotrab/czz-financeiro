'use strict';
const fs = require('fs');
const path = require('path');

const raiz = path.join(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(raiz, 'manifest.json'), 'utf8'));
const html = fs.readFileSync(path.join(raiz, 'index.html'), 'utf8');
const sw = fs.readFileSync(path.join(raiz, 'sw.js'), 'utf8');

let failures = 0;
function check(label, condition) {
  console.log((condition ? '  OK  ' : 'FALHA ') + label);
  if (!condition) failures++;
}
function checkPng(name, width, height, opaque) {
  const file = path.join(raiz, name);
  check('ícone existe: ' + name, fs.existsSync(file));
  if (!fs.existsSync(file)) return;
  const png = fs.readFileSync(file);
  check('dimensões PNG conferem: ' + name,
    png.toString('hex', 0, 8) === '89504e470d0a1a0a' &&
    png.readUInt32BE(16) === width && png.readUInt32BE(20) === height);
  if (opaque) check('PNG sem transparência: ' + name, png[25] === 2);
}

console.log('=== Manifesto e arquivos de ícone ===');
manifest.icons.forEach(icon => {
  if (icon.type === 'image/png') {
    const [width, height] = icon.sizes.split('x').map(Number);
    checkPng(icon.src, width, height, icon.purpose === 'maskable');
  } else {
    check('ícone existe: ' + icon.src, fs.existsSync(path.join(raiz, icon.src)));
  }
});
checkPng('apple-touch-icon.png', 180, 180, true);
check('ícone PNG 192 any',
  manifest.icons.some(icon => icon.src === 'icon-192.png' &&
    icon.sizes === '192x192' && icon.purpose === 'any'));
check('ícone PNG 512 any',
  manifest.icons.some(icon => icon.src === 'icon-512.png' &&
    icon.sizes === '512x512' && icon.purpose === 'any'));
check('ícone PNG 512 maskable',
  manifest.icons.some(icon => icon.src === 'icon-maskable-512.png' &&
    icon.sizes === '512x512' && icon.purpose === 'maskable'));
check('SVG mantido como ícone adicional',
  manifest.icons.some(icon => icon.src === 'icon.svg' && icon.type === 'image/svg+xml'));

console.log('=== Suporte de instalação Apple e Android ===');
[
  '<link rel="apple-touch-icon" href="apple-touch-icon.png">',
  '<meta name="apple-mobile-web-app-capable" content="yes">',
  '<meta name="apple-mobile-web-app-status-bar-style" content="default">',
  '<meta name="apple-mobile-web-app-title" content="CZZ Financeiro">',
  '<meta name="mobile-web-app-capable" content="yes">'
].forEach(tag => check('index.html contém ' + tag, html.includes(tag)));
check('service worker inclui todos os ícones no cache',
  ['icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png']
    .every(icon => sw.includes("'./" + icon + "'")));
check('versão do cache foi atualizada',
  sw.includes("var CACHE_VERSION = 'czz-financeiro-v4-20261220'"));

if (failures) {
  console.error('FALHA: ' + failures + ' verificação(ões).');
  process.exitCode = 1;
} else {
  console.log('Todas as verificações PWA passaram.');
}
