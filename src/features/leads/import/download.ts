import { TEMPLATE } from './plan';

export function downloadSample() {
  // The byte order mark makes Excel read the file as UTF-8.
  const url = URL.createObjectURL(new Blob(['﻿', TEMPLATE], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'leads-sample.csv';
  a.click();
  URL.revokeObjectURL(url);
}
