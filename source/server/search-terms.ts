// Search-only vocabulary; the visible keyword editor and rewrite module are unchanged.
const concepts = [
  {
    match: /刺绣|embroidery/i,
    terms: [
      'hand embroidery',
      'embroidery art',
      'needlework stitching tutorial',
      '#handembroidery #embroideryart',
      'embroidery handmade textile craft',
    ],
  },
  {
    match: /螺钿.*盒|mother.?of.?pearl.*(?:box|jewel)/i,
    terms: [
      'mother of pearl jewelry box',
      'nacre inlay jewellery box',
      'shell inlay lacquer box making',
      '#motherofpearl #jewelrybox',
      'mother of pearl trinket box handmade',
    ],
  },
  {
    match: /螺钿|nacre|mother.?of.?pearl/i,
    terms: [
      'mother of pearl inlay',
      'nacre shell inlay',
      'shell inlay craftsmanship tutorial',
      '#motherofpearl #shellinlay',
      'lacquerware inlay handmade',
    ],
  },
  {
    match: /汉服|hanfu/i,
    terms: [
      'hanfu Chinese traditional clothing',
      'hanfu outfit styling',
      'hanfu dress making',
      '#hanfu #hanfufashion',
      'hanfu Chinese fashion outfit showcase',
    ],
  },
  {
    match: /陶瓷|ceramic|pottery/i,
    terms: [
      'ceramic pottery',
      'handmade ceramics',
      'pottery making process',
      '#ceramics #pottery',
      'ceramic home decor',
    ],
  },
  {
    match: /茶具|tea set/i,
    terms: [
      'Chinese tea set',
      'gongfu teaware',
      'handmade teapot making',
      '#teaware #gongfucha',
      'tea set brewing ritual',
    ],
  },
];
export function expandTerms(chinese: string, editedEnglish: string): string[] {
  const entry = concepts.find((c) => c.match.test(chinese + ' ' + editedEnglish));
  const terms = entry?.terms || [
    `${editedEnglish} handmade`,
    `${editedEnglish} craft`,
    `${editedEnglish} making process`,
    `${editedEnglish} tutorial`,
    `${editedEnglish} showcase`,
  ];
  // Explicit edits remain the first query; local alternatives add coverage, not a translation replacement.
  return [
    ...new Set(
      terms.map((t) => t.trim()).filter((t) => t.toLowerCase() !== editedEnglish.trim().toLowerCase()),
    ),
  ].slice(0, 5);
}
export function overseasQueries(cn: string, en: string) {
  const variants = expandTerms(cn, en);
  const quote = (s: string) => '"' + s.replace(/["\\]/g, ' ').trim() + '"';
  // First pass covers the user's expression and two common alternatives; second uses different process/tag expressions.
  return {
    variants,
    first: [en, ...variants.slice(0, 2)].map(quote).join(' OR '),
    second: variants.slice(2).map(quote).join(' OR '),
  };
}

// Conservative lexical relevance check: generic platform titles rely on the actual API snippet.
export function isRelevant(cn: string, en: string, title: string, summary: string) {
  const text = (title + ' ' + summary.slice(0, 500)).toLowerCase();
  if (/刺绣|embroidery/i.test(cn + ' ' + en))
    return /刺绣|苏绣|湘绣|蜀绣|粤绣|绣花|绣线|针法|embroid|needlework|stitching|suxiu/.test(text);
  if (/螺钿|nacre|mother.?of.?pearl/i.test(cn + ' ' + en))
    return /螺钿|贝母|镶嵌|mother.?of.?pearl|nacre|shell.?inlay|abalone/.test(text);
  if (/汉服|hanfu/i.test(cn + ' ' + en))
    return /汉服|漢服|hanfu|han chinese|traditional chinese (?:dress|clothing)|chinese traditional (?:dress|clothing)/.test(
      text,
    );
  return true;
}
