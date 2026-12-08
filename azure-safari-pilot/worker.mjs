const url = 'https://api.cognitive.microsofttranslator.com/translate?api-version=3.0&from=ja&to=ru';

export default {
  async fetch(request, env) {
    if (request.method !== 'POST' || new URL(request.url).pathname !== '/translate') {
      return new Response(null, { status: 404 });
    }
    if (!env.PILOT_TOKEN || request.headers.get('Authorization') !== 'Bearer ' + env.PILOT_TOKEN) {
      return Response.json({ error: { code: 401 } }, { status: 401 });
    }
    if (!(await env.REQUEST_LIMITER.limit({ key: 'family-pilot' })).success) {
      return Response.json({ error: { code: 429 } }, { status: 429, headers: { 'Retry-After': '60' } });
    }
    const bytes = Number(request.headers.get('Content-Length'));
    if (!bytes || bytes > 32000) return new Response(null, {status: 413});
    const rows = await request.json().catch(() => null);
    if (!Array.isArray(rows) || !rows.length || rows.length > 20 ||
        rows.some(item => typeof item?.Text !== 'string' || !item.Text.trim()) ||
        rows.reduce((sum, item) => sum + item.Text.length, 0) > 8000) {
      return Response.json({ error: { code: 400 } }, {status: 400});
    }
    const result = await fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json',
        'Ocp-Apim-Subscription-Key': env.AZURE_TRANSLATOR_KEY,
        'Ocp-Apim-Subscription-Region': 'northeurope' },
      body: JSON.stringify(rows.map(({Text}) => ({Text})))
    });
    const headers = new Headers({'Content-Type':'application/json','Cache-Control':'no-store'});
    for (const name of ['Retry-After','X-metered-usage']) {
      if (result.headers.has(name)) headers.set(name, result.headers.get(name));
    }
    return new Response(result.body, {status:result.status, headers});
  }
};
