export const encodings = Object.freeze({
  'big5': 'Big5（繁體中文）',
  'utf-8': 'UTF-8',
  'gb18030': 'GB18030（簡體中文）',
  'shift_jis': 'Shift_JIS（日文）',
  'euc-jp': 'EUC-JP（日文）',
  'euc-kr': 'EUC-KR（韓文）',
  'windows-1252': 'Windows-1252（西歐語系）'
});

export function siteFor(raw) {
  try {
    const url = new URL(raw);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
    url.hash = '';
    return {
      sourceUrl: /\.m?js$/i.test(url.pathname) ? url.href : null,
      documentUrl: /^[\x21-\x7e]{1,900}$/.test(url.href) ? url.href : null,
      origin: url.origin,
      permission: url.protocol + '//' + url.hostname + '/*'
    };
  } catch {
    return null;
  }
}

export function rulesFor(tabId, encoding, site, ids) {
  if (!Object.hasOwn(encodings, encoding)) throw new Error('Unknown encoding');
  const rules = ['text/html', 'text/plain'].map((mime, i) => ({
    id: ids[i],
    priority: 1,
    condition: {
      urlFilter: '|' + site.origin + '/',
      isUrlFilterCaseSensitive: true,
      tabIds: [tabId],
      resourceTypes: ['main_frame'],
      requestMethods: ['get'],
      responseHeaders: [{header:'content-type', values:[mime, mime + ';*']}],
      excludedResponseHeaders: [{header:'content-disposition', values:['attachment*',' attachment*']}]
    },
    action: {
      type: 'modifyHeaders',
      responseHeaders: [{header:'content-type', operation:'set', value:mime + '; charset=' + encoding}]
    }
  }));
  if (site.documentUrl && Number.isInteger(ids[2])) {
    const regexFilter = '^' + site.documentUrl.replace(/[.*+?^|()[\]{}\\]/g, '\\$&') + '$';
    const textTypes = [
      'text/*', 'application/javascript', 'application/x-javascript', 'application/ecmascript',
      'application/json', 'application/*+json', 'application/jsonl', 'application/ndjson',
      'application/x-ndjson', 'application/xml', 'application/*+xml', 'application/yaml',
      'application/x-yaml', 'application/csv', 'application/toml', 'application/sql'
    ];
    const values = types => types.flatMap(mime => [mime, mime + ';*']);
    rules.push({
      id: ids[2],
      priority: 1,
      condition: {
        regexFilter,
        isUrlFilterCaseSensitive: true,
        tabIds: [tabId],
        resourceTypes: ['main_frame'],
        requestMethods: ['get'],
        responseHeaders: [{header:'content-type', values:values(textTypes)}],
        excludedResponseHeaders: [
          {header:'content-disposition', values:['attachment*',' attachment*']},
          {header:'content-type', values:values(['text/html','text/plain','text/event-stream','application/xhtml+xml'])}
        ]
      },
      action: {
        type: 'modifyHeaders',
        responseHeaders: [{header:'content-type', operation:'set', value:'text/plain; charset=' + encoding}]
      }
    });
  }
  return rules;
}

export function selectedEncoding(rules, tabId, url) {
  const site = siteFor(url);
  if (!site || !Number.isInteger(tabId)) return 'default';
  const filter = site.sourceUrl && site.documentUrl
    ? '^' + site.documentUrl.replace(/[.*+?^|()[\]{}\\]/g, '\\$&') + '$'
    : null;
  const match = rules.find(({condition}) =>
    condition.tabIds?.includes(tabId) && (filter
      ? condition.regexFilter === filter
      : condition.urlFilter === '|' + site.origin + '/'));
  const value = match?.action.responseHeaders?.[0]?.value;
  const encoding = value?.split('; charset=')[1];
  return Object.hasOwn(encodings, encoding) ? encoding : 'default';
}
