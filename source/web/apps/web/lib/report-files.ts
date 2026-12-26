type RecordValue = Record<string,unknown>;

function isObject(value:unknown):value is RecordValue {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// A workflow can return file metadata in presentations and the same IDs in outputs.
// Preserve arbitrary business fields named "files". Hide only confirmed file references.
export function reportFiles(run:RecordValue, received?:unknown[]) {
  const seen = new Map<string,RecordValue>();
  const ids = new Set<string>();
  const runId = run.id ?? run.run_id;
  if (Array.isArray(run.artifact_ids)) {
    for (const id of run.artifact_ids) if (typeof id === 'string' && id) ids.add(id);
  }
  const register = (file:unknown)=>{
    if (!isObject(file) || typeof file.id!=='string' || !file.id ||
        (runId && file.run_id!==runId)) return;
    ids.add(file.id);
    if (!seen.has(file.id)) seen.set(file.id,file);
  };
  if (Array.isArray(run.presentations)) {
    for (const view of run.presentations) {
      if (Array.isArray(view?.files)) view.files.forEach(register);
    }
  }
  received?.forEach(register);
  const items=received??[...seen.values()];
  const withoutIds=(value:unknown)=>{
    if(!isObject(value))return value;
    const result={...value};
    for(const key of ['files','artifact_ids']){
      const group=result[key];
      if(Array.isArray(group)&&group.length&&group.every(id=>typeof id==='string'&&ids.has(id))){
        delete result[key];
      }
    }
    return result;
  };
  return {items,withoutIds};
}
