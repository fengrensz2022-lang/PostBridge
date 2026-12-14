export const demo = process.env.NEXT_PUBLIC_PB_MODE === 'demo';
export const live = process.env.NEXT_PUBLIC_PB_MODE === 'live';
export const showcase = demo || live;
export const asset = (s: string) => (process.env.NEXT_PUBLIC_PB_BASE || '') + s;
export const casePath = (s: string) => asset('/case/' + s);
