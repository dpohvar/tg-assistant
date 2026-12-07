export async function listModels(rpc) {
  const models = [];
  const names = new Set();
  const cursors = new Set();
  let cursor;
  do {
    const result = await rpc.request('model/list', cursor === undefined ? {includeHidden:true} : {includeHidden:true,cursor});
    if (!Array.isArray(result?.data)) throw new Error('Invalid model catalog.');
    for (const model of result.data) {
      if (typeof model?.model !== 'string' || !model.model || names.has(model.model)) throw new Error('Invalid model catalog.');
      names.add(model.model);
      models.push(model);
    }
    cursor = result.nextCursor ?? undefined;
    if (cursor !== undefined) {
      if (typeof cursor !== 'string' || !cursor || cursors.has(cursor) || cursors.size >= 99) throw new Error('Invalid model catalog cursor or page limit exceeded.');
      cursors.add(cursor);
    }
  } while (cursor !== undefined);
  return models;
}

export function supportedEfforts(model) {
  return Array.isArray(model?.supportedReasoningEfforts)
    ? model.supportedReasoningEfforts.map(x => x?.reasoningEffort).filter(x => typeof x === 'string' && x.length > 0)
    : [];
}

export function selectModelPair(catalog, model, effort) {
  if (!Array.isArray(catalog) || !catalog.length) return null;
  const selected = catalog.find(x => x.model === model) ?? catalog.find(x => x.isDefault) ?? catalog[0];
  const efforts = supportedEfforts(selected);
  if (!efforts.length) return null;
  const chosen = selected.model === model && efforts.includes(effort) ? effort : efforts.includes(selected.defaultReasoningEffort) ? selected.defaultReasoningEffort : efforts[0];
  return {model:selected.model, effort:chosen};
}
