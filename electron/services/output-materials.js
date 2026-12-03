'use strict';

const fs = require('fs');
const path = require('path');
const { getMaterial, id, paymentImages } = require('./materials');

function selectOutputMaterials(store, invoiceIds, withPayments) {
  if (!Array.isArray(invoiceIds) || !invoiceIds.length) throw new Error('请先选择发票');
  const ids = invoiceIds.map(id);
  if (new Set(ids).size !== ids.length) throw new Error('发票不能重复选择');

  const materials = withPayments
    ? paymentImages(store, ids)
    : ids.map(invoiceId => ({ invoice: getMaterial(store, 'invoice', invoiceId) }));
  for (const { invoice, screenshot } of materials) {
    if (path.extname(invoice.file_path).toLowerCase() !== '.pdf') throw new Error('该发票只有 OFD，请补充对应 PDF');
    if (!fs.existsSync(invoice.file_path)) throw new Error('发票原件缺失，请重新导入');
    if (screenshot) {
      if (!fs.existsSync(screenshot.file_path)) throw new Error('付款截图缺失，请重新导入');
      if (screenshot.payment_state !== 'ok') throw new Error('付款截图状态异常，请核对');
    }
  }
  return materials;
}

module.exports = { selectOutputMaterials };
