import type { Language, Purpose, Suggestion, Post } from '../lib/types';
const copy = {
  en: [
    [
      'A little context makes a craft meaningful.',
      '[Introduce the craft and explain one verified cultural detail.]',
      '[Describe the material, its everyday use, and one benefit supported by your original text.]',
      '[Describe the actual making steps, in order. Only mention steps you can verify.]',
    ],
    [
      'Discover the story behind the craft.',
      'Which detail would you like to explore?',
      'What would you like to see next?',
    ],
  ],
  ja: [
    [
      '工芸の背景を知ると、その魅力がもっと伝わります。',
      '［工芸の名前と、確認できる文化的な背景を一つ紹介してください。］',
      '［素材、日常での使い方、原文で裏付けられる特徴を紹介してください。］',
      '［実際の制作手順を順番に紹介してください。確認できる工程のみを記載してください。］',
    ],
    [
      '工芸に込められた物語をご紹介します。',
      'どの部分が気になりますか？',
      '次はどの工程を見てみたいですか？',
    ],
  ],
  es: [
    [
      'Conocer el contexto nos acerca a la artesanía.',
      '[Presenta la técnica y un detalle cultural verificado.]',
      '[Describe el material, su uso cotidiano y una ventaja respaldada por tu texto original.]',
      '[Describe los pasos reales de elaboración en orden, sin añadir procesos no verificados.]',
    ],
    [
      'Descubre la historia detrás de esta artesanía.',
      '¿Qué detalle te gustaría conocer mejor?',
      '¿Qué paso te gustaría ver después?',
    ],
  ],
};
export function makeTemplates(language: Language, purpose: Purpose, refs: Post[]): Suggestion[] {
  const [body, cta] = copy[language];
  const end = cta[{ awareness: 0, interest: 1, engagement: 2 }[purpose]];
  return (['culture', 'value', 'process'] as const).map((direction, i) => ({
    direction,
    title: ['文化背景介绍', '产品价值介绍', '制作过程展示'][i],
    text: (i === 0 ? body[0] + '\n\n' : '') + body[i + 1] + '\n\n' + end,
    reason:
      [
        '先补充理解文化所需的背景，再引出主体。',
        '先说明用途和可核实的特点，让读者理解产品价值。',
        '按实际步骤组织表达，让读者理解制作过程。',
      ][i] + ' 当前为预设结构，未翻译或分析原文。',
    difference: '提供目标语言的写作框架；方括号内容需按中文原文补充并翻译，不是可直接发布的成稿。',
    referenceNotes: refs.length ? ['已保留参考链接；模板模式不分析参考帖。'] : [],
  }));
}
