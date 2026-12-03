export function receiptUrl(reference) {
  if (/^https:\/\//i.test(reference)) {
    try {
      const url = new URL(reference);
      return url.protocol === 'https:' ? url.href : null;
    } catch {
      return null;
    }
  }
  const cid = reference.replace(/^ipfs:\/\//i, '');
  if (/^(?:bafy[a-z2-7]+|Qm[1-9A-HJ-NP-Za-km-z]{44})$/i.test(cid)) {
    return 'https://ipfs.io/ipfs/' + cid;
  }
  return null;
}
