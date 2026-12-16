/** Endereço da previsão Open-Meteo: gratuito sem chave, comercial com chave (node --test). */
const test = require('node:test');
const assert = require('node:assert');
const { urlPrevisao } = require('../openMeteo');

test('sem chave usa a API gratuita, sem apikey', () => {
  assert.strictEqual(urlPrevisao('latitude=-29.9&longitude=-51.1', ''),
    'https://api.open-meteo.com/v1/forecast?latitude=-29.9&longitude=-51.1');
});

test('com chave usa customer-api e acrescenta apikey', () => {
  assert.strictEqual(urlPrevisao('?latitude=-29.9&longitude=-51.1', 'a b&c'),
    'https://customer-api.open-meteo.com/v1/forecast?latitude=-29.9&longitude=-51.1&apikey=a%20b%26c');
});
