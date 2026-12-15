const test = require('node:test');
const assert = require('node:assert/strict');
const source = require('node:fs').readFileSync(require.resolve('../bag.module.js'), 'utf8');

test('El monedero conserva objetos, calcula el saldo y solo registra movimientos guardados', () => {
  const elements = {};
  const error = {};
  const document = {
    querySelectorAll: () => [],
    querySelector(id) {
      return elements[id] ||= { focus() {}, querySelector: () => null, querySelectorAll: () => [] };
    }
  };
  const form = document.querySelector('#walletForm');
  form.elements = { amount: {}, concept: {} };
  form.querySelector = () => error;
  const window = { dispatchEvent() {}, getScopedStorageKey: key => 'player1:' + key };
  const key = 'player1:pcdetote_bag_v1';
  const data = { [key]: JSON.stringify({ pockets: { medicine: { potion: { qty: 2, nameEs: 'Poción' } } } }) };
  let full = false;
  const localStorage = {
    getItem: k => data[k],
    setItem(k, v) {
      if (full) throw Error('Storage full');
      data[k] = v;
    }
  };
  new Function('window', 'document', 'localStorage', 'CustomEvent', source)(window, document, localStorage, class {});
  const bag = window.Bag;
  bag.init();
  let changes = 0;
  bag.onChange(() => changes++);
  elements['#bagWallet'].onclick();
  const html = () => elements['#bagContent'].innerHTML;
  function submit(value, amount, name = '') {
    form.elements.amount.value = amount;
    form.elements.concept.value = name;
    form.onsubmit({ preventDefault() {}, submitter: { value } });
  }
  assert.equal(bag.getState().wallet.length, 0);
  submit('add', '200', '<Premio>');
  submit('subtract', '250', 'Compra');
  bag.loadFromStorage();
  assert.equal(changes, 2);
  assert.equal(bag.getState().pockets.medicine.potion.qty, 2);
  assert.ok(html().includes('-50 ₽'));
  assert.ok(html().includes('&lt;Premio&gt;'));
  assert.ok(html().indexOf('Compra') < html().indexOf('&lt;Premio&gt;'));
  for (const bad of ['0', '-1', '1.5', '99999999999999999999']) submit('add', bad);
  full = true;
  submit('add', '25');
  assert.equal(changes, 2);
  assert.equal(bag.getState().wallet.length, 2);
  assert.ok(error.textContent.includes('guardar'));
  full = false;
  elements['#walletBack'].onclick();
  assert.ok(elements['#bagWallet'].textContent.includes('-50 ₽'));
});
