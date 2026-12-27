/** CSV voor Excel met Belgische instellingen: puntkomma, BOM en Windows-regeleinden. */
export function csv(kolommen, rijen) {
  const cel = (v) => {
    let s = v == null ? '' : typeof v === 'number' ? String(v).replace('.', ',') : String(v).replace(/\s+/g, ' ');
    if (typeof v !== 'number' && /^[=+\-@]/.test(s)) s = "'" + s; // tekst uit de data nooit als formule laten uitvoeren
    return /[;"]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '\ufeff' + [kolommen, ...rijen].map((r) => r.map(cel).join(';')).join('\r\n') + '\r\n';
}

export function download(naam, inhoud) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([inhoud], { type: 'text/csv;charset=utf-8' }));
  a.download = naam;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
