export type RunAsset = {kind: 'workflow' | 'agent'; id: string};

export type RunFilters = { query: string; status: string };
export function runFilters(search: string): RunFilters {
  const params = new URLSearchParams(search);
  return {query: (params.get('find') || '').slice(0, 96), status: (params.get('status') || '').slice(0, 48)};
}

export function runHref(asset?: RunAsset, run?: string, listPage = 1, filters?: RunFilters) {
  const search = new URLSearchParams({page: 'runs'});
  if (asset) search.set(asset.kind, asset.id);
  if (run) search.set('run', run);
  if (filters?.query) search.set('find', filters.query);
  if (filters?.status) search.set('status', filters.status);
  if (listPage > 1) search.set('runPage', String(listPage));
  return '?' + search.toString();
}

export function runListPage(search: string) {
  const value = Number(new URLSearchParams(search).get('runPage'));
  return Number.isSafeInteger(value) && value > 0 ? value : 1;
}

export function selectedRunAsset(search: string): RunAsset | undefined {
  const params = new URLSearchParams(search);
  const workflow = params.get('workflow');
  const agent = params.get('agent');
  if (workflow && !agent) return {kind: 'workflow', id: workflow};
  if (agent && !workflow) return {kind: 'agent', id: agent};
}

export function runInScope(run: any, asset: RunAsset) {
  if (run.source_asset?.id) {
    return run.source_asset.kind === asset.kind && run.source_asset.id === asset.id;
  }
  const request = run.request || {};
  return asset.kind === 'workflow'
    ? request.workflow_id === asset.id || request.workflow?.id === asset.id
    : request.agent_id === asset.id || request.draft_agent_id === asset.id;
}

export function approvalHref(id: string, search: string) {
  const url = new URLSearchParams(runHref(selectedRunAsset(search),id,runListPage(search),runFilters(search)));
  url.set('page','approvals');
  return '?' + url.toString();
}
