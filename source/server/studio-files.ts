import type { Bucket } from './studio-store';

export async function fileResponse(request: Request, bucket: Bucket, key: string, type: string) {
  const head = await bucket.head(key);
  if (!head) return Response.json({ error: '文件未找到' }, { status: 404 });
  const { size } = head;
  const range = request.headers.get('range');
  let offset = 0,
    length = size;
  if (range !== null) {
    const invalid = () =>
      new Response(null, {
        status: 416,
        headers: { 'Content-Range': 'bytes */' + size, 'Accept-Ranges': 'bytes' },
      });
    const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (!m || (!m[1] && !m[2])) return invalid();
    offset = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
    const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
    if (offset >= size || end < offset) return invalid();
    length = end - offset + 1;
  }
  const f = length ? await bucket.get(key, { range: { offset, length } }) : null;
  if (length && !f) return Response.json({ error: '文件未找到' }, { status: 404 });
  return new Response(request.method === 'HEAD' ? null : (f?.body ?? null), {
    status: range ? 206 : 200,
    headers: {
      'Content-Type': type,
      'Content-Length': String(length),
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      ...(range ? { 'Content-Range': `bytes ${offset}-${offset + length - 1}/${size}` } : {}),
    },
  });
}
