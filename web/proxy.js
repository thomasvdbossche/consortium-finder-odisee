// Gedeeld wachtwoord voor de testsite. Vercel voert dit uit voor elk bestand, ook voor de data.
// Het wachtwoord staat alleen in de omgevingsvariabele APP_WACHTWOORD bij Vercel, nooit in Git.
import { createHmac, timingSafeEqual } from 'node:crypto';

const COOKIE = '__Host-toegang';
const DAGEN = 30;
const MIN = 12;

const teken = (sleutel, tekst) => createHmac('sha256', sleutel).update(tekst).digest('hex');
const gelijk = (a, b) => timingSafeEqual(Buffer.from(teken('vergelijk', a)), Buffer.from(teken('vergelijk', b)));

/** Cookie is 'vervaldatum.handtekening'. Een nieuw wachtwoord maakt alle oude cookies ongeldig. */
function geldig(cookies, wachtwoord) {
  const c = cookies.split(';').map((x) => x.trim()).find((x) => x.startsWith(COOKIE + '='));
  const [tot, handtekening] = (c || '').slice(COOKIE.length + 1).split('.');
  return Boolean(handtekening) && Number(tot) > Date.now() && gelijk(handtekening, teken(wachtwoord, `toegang.${tot}`));
}

export default async function proxy(request) {
  const wachtwoord = process.env.APP_WACHTWOORD || '';
  // Zonder degelijk wachtwoord blijft de site dicht.
  if (wachtwoord.length < MIN) return pagina(503, 'De testsite is nog niet ingesteld', `<p>De beheerder moet eerst een wachtwoord van minstens ${MIN} tekens instellen.</p>`);
  if (geldig(request.headers.get('cookie') || '', wachtwoord)) return new Response(null, { headers: { 'x-middleware-next': '1' } });

  let fout = false;
  if (request.method === 'POST') {
    const invoer = await request.formData().then((f) => String(f.get('wachtwoord') || ''), () => '');
    if (gelijk(invoer, wachtwoord)) {
      const tot = Date.now() + DAGEN * 864e5;
      // Terug naar dezelfde pagina; de browser behoudt de zoekopdracht achter de #.
      return new Response(null, { status: 303, headers: { location: '/', 'cache-control': 'no-store',
        'set-cookie': `${COOKIE}=${tot}.${teken(wachtwoord, `toegang.${tot}`)}; Path=/; Max-Age=${DAGEN * 86400}; HttpOnly; Secure; SameSite=Lax` } });
    }
    await new Promise((ok) => setTimeout(ok, 800)); // gokken vertragen
    fout = true;
  }
  return pagina(401, 'Toegang tot de testversie', `<p>De Consortiumzoeker is voorlopig alleen open voor collega’s met het wachtwoord.</p>
<form method="post"><label for="w">Wachtwoord</label>
<input id="w" name="wachtwoord" type="password" autocomplete="current-password" required autofocus${fout ? ' aria-invalid="true" aria-describedby="fout"' : ''}>
${fout ? '<p id="fout" role="alert">Dit wachtwoord klopt niet. Controleer hoofdletters en probeer opnieuw.</p>' : ''}
<button>Openen</button></form>`);
}

function pagina(status, titel, inhoud) {
  return new Response(`<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${titel} | Consortiumzoeker</title><style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:flex;flex-direction:column;background:#152E50;color:#fff;font:400 1.125rem/1.5 "Segoe UI",system-ui,sans-serif}
header,main{width:min(100% - 2.5rem,30rem);margin-inline:auto}header{padding:1.5rem 0;font-weight:700}header span{margin-left:.5rem;padding:0 .5rem;border:1px solid;border-radius:6px;font-weight:400;font-size:.9375rem;color:#A9C1DE}
main{margin-block:auto;padding-bottom:20vh}h1{margin:0 0 .75rem;font-size:2rem;line-height:1.15}p{margin:0 0 1.5rem}label{display:block;margin-bottom:.4rem;font-weight:600}
input{width:100%;min-height:52px;padding:0 1rem;border:2px solid #fff;border-radius:6px;font:inherit;color:#1A2433;background:#fff}
button{margin-top:1rem;min-height:52px;padding:0 1.75rem;border:0;border-radius:6px;background:#fff;color:#1F416B;font:inherit;font-weight:700;cursor:pointer}button:hover{background:#E6EDF5}
:focus-visible{outline:3px solid #A9C1DE;outline-offset:3px}#fout{margin:.6rem 0 0;font-weight:600}small{color:#A9C1DE;font-size:1rem}
</style></head><body><header>Consortiumzoeker <span>Testversie</span></header><main><h1>${titel}</h1>${inhoud}<p style="margin:1.75rem 0 0"><small>Dit is geen officiële dienst van Odisee.</small></p></main></body></html>`,
  { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'" } });
}
