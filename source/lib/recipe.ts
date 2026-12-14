import { z } from 'zod';
import { editPlanSchema, type Asset, type EditPlan } from './studio';

const format = z.object({
  version: z.literal(1),
  plan: editPlanSchema,
  assets: z
    .array(
      z.object({
        id: z.string().uuid(),
        name: z.string().min(1).max(200),
        size: z.number().int().positive(),
      }),
    )
    .max(20),
});

export function exportRecipe(plan: EditPlan, assets: Asset[]) {
  const used = new Set(plan.segments.map((s) => s.assetId));
  const data = format.parse({
    version: 1,
    plan,
    assets: assets.filter((a) => used.has(a.id)).map(({ id, name, size }) => ({ id, name, size })),
  });
  if (data.plan.voiceover) delete data.plan.voiceover.audioId;
  return JSON.stringify(data, null, 2);
}

export function importRecipe(input: unknown, assets: Asset[]): EditPlan {
  const data = format.safeParse(input);
  if (!data.success) throw Error('请导入 PostBridge 导出的剪辑方案 JSON。');
  const { plan, assets: originals } = data.data;
  if (plan.voiceover) delete plan.voiceover.audioId;
  for (const shot of plan.segments) {
    const ref = originals.find((a) => a.id === shot.assetId);
    if (!ref) throw Error('方案缺少原片信息。');
    const matches = assets.filter((a) => a.name === ref.name && a.size === ref.size);
    if (matches.length !== 1) throw Error('请确认已上传唯一且未修改的原片 ' + ref.name);
    if (!matches[0].duration || shot.end > matches[0].duration + 0.01)
      throw Error('请检查原片时长或等待检测完成 ' + ref.name);
    shot.assetId = matches[0].id;
  }
  return plan;
}
