import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatPaise,
  parseInrToPaise,
  truncateKey,
  escapeCsvCell,
} from './ledgerMath';

test('parseInrToPaise avoids floating-point drift on decimal values', () => {
  assert.equal(parseInrToPaise('19.99'), 1999);
  assert.equal(parseInrToPaise('0.1'), 10);
  assert.equal(parseInrToPaise('0.29'), 29);
  assert.equal(parseInrToPaise('1,000.50'), 100050);
  assert.equal(parseInrToPaise('5000'), 500000);
});

test('parseInrToPaise rejects zero, negative, malformed, and sub-paise input', () => {
  assert.equal(parseInrToPaise(''), null);
  assert.equal(parseInrToPaise('0'), null);
  assert.equal(parseInrToPaise('0.00'), null);
  assert.equal(parseInrToPaise('-100'), null);
  assert.equal(parseInrToPaise('10.123'), null);
  assert.equal(parseInrToPaise('abc'), null);
  assert.equal(parseInrToPaise('10..5'), null);
});

test('formatPaise formats Indian locale currency and signed deltas accurately', () => {
  assert.equal(formatPaise(0), '₹0.00');
  assert.equal(formatPaise(500000), '₹5,000.00');
  assert.equal(formatPaise(123456789), '₹12,34,567.89');
  assert.equal(formatPaise(25050, { signed: true }), '+₹250.50');
  assert.equal(formatPaise(-25050, { signed: true }), '-₹250.50');
  assert.equal(formatPaise(0, { signed: true }), '₹0.00');
});

test('truncateKey keeps short keys intact and compacts UUIDs', () => {
  assert.equal(truncateKey('short-key'), 'short-key');
  assert.equal(
    truncateKey('550e8400-e29b-41d4-a716-446655440000'),
    '550e8400…0000'
  );
});

test('escapeCsvCell neutralizes spreadsheet formula injection and quotes commas', () => {
  assert.equal(escapeCsvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(escapeCsvCell('+cmd|calc'), "'+cmd|calc");
  assert.equal(escapeCsvCell('-100'), "'-100");
  assert.equal(escapeCsvCell('@evil'), "'@evil");
  assert.equal(escapeCsvCell('Chai, Bun'), '"Chai, Bun"');
  assert.equal(escapeCsvCell('Says "hi"'), '"Says ""hi"""');
});
