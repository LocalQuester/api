type Field = { text?: string };
type Item = { name?: Field; price?: { price?: Field } };

export async function readReceipt(image: Buffer, format: string) {
  const url = process.env.CLOVA_OCR_URL;
  const secret = process.env.CLOVA_OCR_SECRET;
  if (!url || !secret) throw new Error('ocr_not_configured');

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'X-OCR-SECRET': secret },
    signal: AbortSignal.timeout(25_000),
    body: JSON.stringify({
      version: 'V2', requestId: crypto.randomUUID(), timestamp: Date.now(),
      images: [{ format, name: 'receipt', data: image.toString('base64') }],
    }),
  });
  if (!response.ok) throw new Error('ocr_failed');
  const r = (await response.json()).images?.[0]?.receipt?.result;
  if (!r) return null;
  const date = (r.paymentInfo?.date?.text as string | undefined)?.replace(/\D/g, '');
  const time = (r.paymentInfo?.time?.text as string | undefined)?.replace(/\D/g, '');
  const confirmNum = (r.paymentInfo?.confirmNum?.text as string | undefined)?.replace(/\D/g, '');

  return {
    storeName: r.storeInfo?.name?.text as string | undefined,
    bizNum: (r.storeInfo?.bizNum?.text as string | undefined)?.replace(/\D/g, '').match(/^\d{10}$/)?.[0],
    address: (r.storeInfo?.addresses as Field[] | undefined)?.[0]?.text,
    paidAt: date && time ? date + time : confirmNum ? `${date ?? ''}A${confirmNum}` : '',
    items: ((r.subResults ?? []) as { items?: Item[] }[]).flatMap((s) => s.items ?? [])
      .map((i) => ({ name: i.name?.text ?? '', price: i.price?.price?.text })),
    total: r.totalPrice?.price?.text as string | undefined,
  };
}