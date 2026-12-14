export type Platform = 'Instagram' | 'TikTok' | '小红书' | 'B站';
export type Post = {
  title: string;
  summary: string;
  url: string;
  platform: Platform;
  region: 'overseas' | 'domestic';
  proof: string;
  fetchedAt: string;
};
export type SearchData = { posts: Post[]; cached: boolean; fetchedAt: string; warnings: string[] };
export type Language = 'en' | 'ja' | 'es';
export type Purpose = 'awareness' | 'interest' | 'engagement';
export type Direction = 'culture' | 'value' | 'process';
export type Suggestion = {
  direction: Direction;
  title: string;
  text: string;
  reason: string;
  difference: string;
  referenceNotes: string[];
};
