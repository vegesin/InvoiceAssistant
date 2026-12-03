'use strict';

const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');
const { pipeline } = require('stream/promises');
const JSZip = require('jszip');
const { localDate } = require('../store/dates');
const { generatePaymentWord, generatePaymentPdf } = require('./word');
const { paymentPerPage } = require('./word/layout');
const { selectOutputMaterials } = require('./output-materials');

async function exportElectronic(store, invoiceIds, perPage = store.getSettings().wordPerPage) {
  if (store.exportingElectronic) throw new Error('正在导出电子报销包，请稍候');
  const materials = selectOutputMaterials(store, invoiceIds, true);
  const layout = { perPage: paymentPerPage(perPage) };
  const filename = '电子报销_' + localDate() + '_' + randomUUID().slice(0, 8) + '.zip';
  const directory = store.dirs.export;
  const output = path.join(directory, filename);
  const stagedZip = output + '.tmp';
  const staging = fs.mkdtempSync(path.join(store.dirs.temp, 'reimbursement-'));
  const word = path.join(staging, '付款记录.docx');
  const pdf = path.join(staging, '付款记录_打印.pdf');
  store.exportingElectronic = true;

  try {
    const images = materials.map(({ screenshot }) => screenshot.file_path);
    await generatePaymentWord(images, word, layout);
    await generatePaymentPdf(images, pdf, layout);

    const zip = new JSZip();
    const digits = Math.max(2, String(materials.length).length);
    for (const [index, { invoice }] of materials.entries()) {
      const number = String(index + 1).padStart(digits, '0');
      zip.file('发票/' + number + '_发票.pdf', fs.createReadStream(invoice.file_path));
    }
    zip.file(path.basename(word), fs.createReadStream(word));
    zip.file(path.basename(pdf), fs.createReadStream(pdf));
    await pipeline(zip.generateNodeStream({ streamFiles: true }), fs.createWriteStream(stagedZip, { flags: 'wx' }));
    const current = selectOutputMaterials(store, invoiceIds, true);
    if (current.some(({ invoice, screenshot }, index) => {
      const previous = materials[index];
      return invoice.file_path !== previous.invoice.file_path || invoice.duplicate_of !== previous.invoice.duplicate_of
        || screenshot.id !== previous.screenshot.id || screenshot.file_path !== previous.screenshot.file_path;
    })) throw new Error('导出过程中材料或付款关联发生变化，请重新导出');

    fs.renameSync(stagedZip, output);

    store.db.transaction(() => {
      const mark = store.db.prepare("UPDATE invoices SET exported_at=datetime('now','localtime') WHERE id=?");
      for (const { invoice } of materials) mark.run(invoice.id);
    });
    return { filePath: output, directory, filename };
  } finally {
    await Promise.allSettled([word, pdf, stagedZip].map(file => fs.promises.rm(file, { force: true })));
    await fs.promises.rmdir(staging).catch(() => {});
    store.exportingElectronic = false;
  }
}

module.exports = { exportElectronic };
