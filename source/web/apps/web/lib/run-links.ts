export type RunAsset = {kind: 'workflow' | 'agent'; id: string};

export function runHref(asset?: RunAsset, run?: string) {
  const search = new URLSearchParams({page: 'runs'});
  if (asset) search.set(asset.kind, asset.id);
  if (run) search.set('run', run);
  return '?' + search.toString();
}

export function selectedRunAsset(search: string): RunAsset | undefined {
  const params = new URLSearchParams(search);
  const workflow = params.get('workflow');
  const agent = params.get('agent');
  if (workflow && !agent) return {kind: 'workflow', id: workflow};
  if (agent && !workflow) return {kind: 'agent', id: agent};
}

export function runInScope(run: any, asset: RunAsset) {
  const request = run.request || {};
  return asset.kind === 'workflow'
    ? request.workflow_id === asset.id || request.workflow?.id === asset.id
    : request.agent_id === asset.id || request.draft_agent_id === asset.id;
}
