'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const elementos = Object.create(null);
let erroLocalStorage = true;
let blobExportado = null;
let nomeExportado = null;
let numeroBlob = 0;
let valorArmazenado = '';

function elemento(id) {
  if (!elementos[id]) {
    const listeners = {};
    elementos[id] = {
      id,
      hidden: false,
      textContent: '',
      className: '',
      addEventListener(evento, callback) { listeners[evento] = callback; },
      click() {
        if (listeners.click) listeners.click.call(this, { target: this });
      }
    };
  }
  return elementos[id];
}

const document = {
  getElementById: elemento,
  addEventListener() {},
  querySelectorAll() { return []; },
  body: { appendChild() {} },
  createElement(tag) {
    assert.strictEqual(tag, 'a');
    return {
      set href(valor) { this._href = valor; },
      get href() { return this._href; },
      set download(valor) { nomeExportado = valor; },
      click() {},
      remove() {}
    };
  }
};
const localStorage = {
  get length() { return valorArmazenado ? 1 : 0; },
  key(indice) { return indice === 0 && valorArmazenado ? 'teste' : null; },
  getItem(chave) { return chave === 'teste' ? valorArmazenado : null; },
  setItem() {
    if (erroLocalStorage) throw new Error('QuotaExceededError');
  }
};
const URL = {
  createObjectURL(blob) {
    blobExportado = blob;
    return 'blob:teste-' + (++numeroBlob);
  },
  revokeObjectURL() {}
};
const contexto = vm.createContext({
  document, localStorage, URL, Blob, console, setTimeout, clearTimeout,
  window: {}
});
const appJs = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
vm.runInContext(appJs, contexto, { filename: 'app.js' });

(async function testarFalhaDeSalvamento() {
  vm.runInContext("S = estadoInicial(); S.controleAtual = 'marcos';", contexto);
  vm.runInContext('ligarIndicadorSalvamento();', contexto);
  const jsonEsperado = vm.runInContext('exportarJSON(S)', contexto);

  assert.strictEqual(vm.runInContext('salvarEstado(S)', contexto), false);
  assert.strictEqual(elemento('save-error-banner').hidden, false,
    'o banner deve aparecer quando localStorage falha');
  assert.match(elemento('save-error-message').textContent,
    /Não foi possível gravar os dados neste navegador/);
  assert.match(elemento('save-status').textContent, /Erro ao salvar/,
    'o indicador deve preservar o estado de erro');

  elemento('save-error-export').click();
  assert.ok(blobExportado, 'Exportar agora deve iniciar um download');
  assert.match(nomeExportado, /^czz-financeiro-backup-.*\.json$/);
  assert.deepStrictEqual(JSON.parse(await blobExportado.text()), JSON.parse(jsonEsperado),
    'o arquivo deve conter o estado atual, não um estado anterior');

  erroLocalStorage = false;
  elemento('save-error-retry').click();
  assert.strictEqual(elemento('save-error-banner').hidden, true,
    'o erro só deve desaparecer depois de um salvamento bem-sucedido');
  assert.match(elemento('save-status').textContent, /Salvo às/);

  valorArmazenado = 'x'.repeat(2100000);
  vm.runInContext('atualizarMedidorArmazenamento()', contexto);
  assert.strictEqual(elemento('local-storage-warning').hidden, false,
    'o aviso deve aparecer quando o uso excede 80% da estimativa');
  assert.strictEqual(elemento('local-storage-meter').value, 80);
  console.log('RESULTADO: falha de salvamento visível, exportável e recuperável.');
})().catch(e => {
  console.error('ERRO FATAL:', e);
  process.exit(1);
});
