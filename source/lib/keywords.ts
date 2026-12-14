const dictionary: Record<string, string> = {
  螺钿首饰盒: 'mother of pearl inlay jewelry box',
  螺钿: 'mother of pearl inlay',
  首饰盒: 'jewelry box',
  漆器: 'Chinese lacquerware',
  楚式漆艺: 'Chu lacquer art',
  湘绣: 'Xiang embroidery',
  刺绣: 'Chinese embroidery',
  非遗: 'traditional Chinese craftsmanship',
  皮影: 'Chinese shadow puppetry',
  岩彩: 'mineral pigment painting',
  汉服: 'hanfu',
  陶瓷: 'Chinese ceramics',
  青花瓷: 'blue and white porcelain',
  茶文化: 'Chinese tea culture',
  茶具: 'Chinese tea set',
  书法: 'Chinese calligraphy',
  剪纸: 'Chinese paper cutting',
  竹编: 'bamboo weaving',
  榫卯: 'mortise and tenon joinery',
  手工: 'handmade',
  制作过程: 'making process',
  国风: 'Chinese aesthetic',
  文创: 'cultural creative design',
  九歌: 'Jiu Ge Songs of Chu',
  山鬼: 'Shan Gui mountain goddess',
  香囊: 'embroidered sachet',
  簪子: 'Chinese hairpin',
  首饰: 'jewelry',
  灯笼: 'Chinese lantern',
};
export function mapKeywords(input: string) {
  let remaining = input.trim();
  if (dictionary[remaining]) return { text: dictionary[remaining], complete: true };
  for (const [cn, en] of Object.entries(dictionary).sort((a, b) => b[0].length - a[0].length)) {
    remaining = remaining.replaceAll(cn, ` ${en} `);
  }
  return { text: remaining.replace(/\s+/g, ' ').trim(), complete: !/[\u3400-\u9fff]/.test(remaining) };
}
export const examples = ['螺钿首饰盒', '汉服', '陶瓷', '茶文化', '刺绣'];
