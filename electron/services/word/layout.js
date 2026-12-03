'use strict';

function paymentPerPage(value = 3) {
  const perPage = Number(value);
  if (![2, 3, 4].includes(perPage)) throw new Error('每页只能放 2、3 或 4 张付款截图');
  return perPage;
}

module.exports = { paymentPerPage };
