import { test } from 'node:test';
import assert from 'node:assert/strict';
import { receiptUrl } from './recibo.js';

test('abre apenas links HTTPS e identificadores IPFS reconhecíveis', () => {
  assert.equal(receiptUrl('https://example.org/nota.pdf'), 'https://example.org/nota.pdf');
  assert.equal(receiptUrl('ipfs://bafybeigdyrzt5sfp7udm7hu76uhy26nf3efu6ludb73gzyr44kp44w2c4e'), 'https://ipfs.io/ipfs/bafybeigdyrzt5sfp7udm7hu76uhy26nf3efu6ludb73gzyr44kp44w2c4e');
  assert.equal(receiptUrl('javascript:alert(1)'), null);
  assert.equal(receiptUrl('cid-comprovante-teste'), null);
});
