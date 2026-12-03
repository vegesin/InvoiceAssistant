const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const JSZip = require('jszip');
const { PDFDocument } = require('pdf-lib');
const { fixture } = require('./helpers.cjs');
const { invoice, payment } = require('./doc-fixtures.cjs');
const { exportElectronic } = require('../electron/services/electronic-export');
const { bindPayment, getMaterial } = require('../electron/services/materials');

test('电子报销 ZIP 保留原发票、匹配付款顺序并按每页四张分页', async t => {
  const { store, directory } = await fixture(t);
  const originals = new Map();
  for (let index = 1; index <= 5; index++) {
    const amount = index * 10;
    const pdf = await invoice(path.join(directory, index + '.pdf'), { amount });
    const screenshot = await payment(path.join(directory, index + '.png'), { amount });
    const id = store.addInvoice({ file_path: pdf, amount });
    bindPayment(store, id, store.addScreenshot({ file_path: screenshot, amount }));
    originals.set(id, pdf);
  }
  const ids = [...originals.keys()].reverse();
  const result = await exportElectronic(store, ids, 4);
  assert.equal(path.dirname(result.filePath), store.dirs.export);
  const zip = await JSZip.loadAsync(fs.readFileSync(result.filePath), { checkCRC32: true });
  assert.equal(Object.values(zip.files).filter(file => !file.dir).length, 7);
  for (const [index, id] of ids.entries()) {
    const entry = zip.file('发票/0' + (index + 1) + '_发票.pdf');
    assert.deepEqual(await entry.async('nodebuffer'), fs.readFileSync(originals.get(id)));
    const record = getMaterial(store, 'invoice', id);
    assert.ok(record.exported_at);
    assert.equal(record.printed_at, null);
  }

  const docx = await JSZip.loadAsync(await zip.file('付款记录.docx').async('nodebuffer'));
  const document = await docx.file('word/document.xml').async('text');
  const tables = document.match(/<w:tbl>[\s\S]*?<\/w:tbl>/g);
  assert.deepEqual(tables.map(table => (table.match(/<w:drawing>/g) || []).length), [4, 1]);
  const pdf = await PDFDocument.load(await zip.file('付款记录_打印.pdf').async('nodebuffer'));
  assert.equal(pdf.getPageCount(), 2);
  assert.ok(pdf.getPages().every(page => page.getWidth() > page.getHeight()));
  assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM print_batches').get().n, 0);
  assert.deepEqual(fs.readdirSync(store.dirs.temp), []);
});

test('缺少配对或导出中解除关联时不会留下报销 ZIP 或标记', async t => {
  const { store, directory } = await fixture(t);
  const pdf = await invoice(path.join(directory, 'invoice.pdf'));
  const screenshot = await payment(path.join(directory, 'payment.png'));
  const id = store.addInvoice({ file_path: pdf, amount: 10 });
  await assert.rejects(exportElectronic(store, [id], 4), /尚未关联/);
  bindPayment(store, id, store.addScreenshot({ file_path: screenshot, amount: 10 }));

  const exporting = exportElectronic(store, [id], 4);
  await assert.rejects(exportElectronic(store, [id], 4), /正在导出/);
  bindPayment(store, id, null);
  await assert.rejects(exporting, /尚未关联/);
  assert.equal(getMaterial(store, 'invoice', id).exported_at, null);
  assert.deepEqual(fs.readdirSync(store.dirs.export), []);
  assert.deepEqual(fs.readdirSync(store.dirs.temp), []);
});
