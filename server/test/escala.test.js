/** Escala DC-RS: o nível do motor (com ou sem acento) vira a cor oficial certa. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const codigo = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'src', 'services', 'escalaRS.js'), 'utf8');
const ctx = { window: {} }; vm.createContext(ctx); vm.runInContext(codigo, ctx);
const E = ctx.window.EscalaRS;

test('níveis emitidos pelo motor (sem acento) mapeiam para a cor oficial', () => {
  assert.strictEqual(E.doMotor('Critico'), 'vermelho');   // era gravado como amarelo
  assert.strictEqual(E.doMotor('Alto'), 'laranja');
  assert.strictEqual(E.doMotor('Atencao'), 'amarelo');
});
test('grafia com acento e nível desconhecido', () => {
  assert.strictEqual(E.doMotor('Crítico'), 'vermelho');
  assert.strictEqual(E.doMotor('Emergência'), 'roxo');
  assert.strictEqual(E.doMotor(undefined), 'amarelo');
});
