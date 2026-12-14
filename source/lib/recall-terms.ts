export function recallTerms(keyword: string, existing: string[]) {
  const topics: [RegExp, string[]][] = [
    [
      /螺[蛳螄丝]粉/,
      [
        'luosifen',
        'river snail rice noodles',
        'Liuzhou Guangxi noodle culture',
        'luosifen taste test review',
        'luosifen recipe cooking',
        'luosifen mukbang ASMR',
        '#luosifen',
      ],
    ],
    [
      /火锅/,
      [
        'huoguo Chinese hot pot',
        'Sichuan hotpot',
        'Chongqing hot pot culture',
        'Chinese hotpot taste test',
        'hot pot broth recipe',
        'hotpot mukbang ASMR',
        '#hotpot',
      ],
    ],
    [
      /川菜/,
      [
        'Sichuan cuisine',
        'Szechuan food',
        'Chengdu Sichuan food culture',
        'Sichuan food taste test',
        'Szechuan cooking recipe',
        'Sichuan food mukbang ASMR',
        '#sichuanfood',
      ],
    ],
    [
      /中式早餐/,
      [
        'Chinese breakfast',
        'zhongshi zaocan',
        'China breakfast street food culture',
        'Chinese breakfast taste test',
        'Chinese breakfast recipe cooking',
        'Chinese breakfast mukbang ASMR',
        '#chinesebreakfast',
      ],
    ],
    [
      /中国街头美食/,
      [
        'Chinese street food',
        'zhongguo jietou meishi',
        'China night market food culture',
        'Chinese street food review',
        'Chinese street food making',
        'Chinese street food mukbang ASMR',
        '#chinesestreetfood',
      ],
    ],
  ];
  const found = topics.find(([re]) => re.test(keyword));
  if (found) return found[1];
  if (!existing.length) return existing;
  const base = existing[0];
  return [
    ...new Set([...existing, `${base} taste test`, `${base} mukbang ASMR`, `${base} food culture`]),
  ].slice(0, 8);
}
